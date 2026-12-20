#!/usr/bin/env python3
"""Fetch verified upstream artifacts, pin image manifests, render and validate CRDs."""
import argparse
import concurrent.futures
import hashlib
import json
import re
import subprocess
import urllib.request
from pathlib import Path

import yaml
from capacity import cpu, memory

ROOT=Path(__file__).resolve().parents[1]
CACHE=ROOT/".versions"
LOCK=ROOT/"platform/upstream.lock.json"
PACKAGES=json.loads((ROOT/"platform/packages.json").read_text())
ARCH="amd64"
IMAGE=f"sha256:[0-9a-f]{{64}}"

def cli(*args):
    return subprocess.check_output(args,cwd=ROOT,text=True)

def digest(data):
    return hashlib.sha256(data).hexdigest()

def chart(item):
    args=["helm","pull",item["chart"],"--version",item["version"]]
    if "repo" in item: args+=["--repo",item["repo"]]
    artifact=CACHE/"charts"/(item["chart"].split("/")[-1]+"-"+item["version"].lstrip("v")+".tgz")
    args+=["--destination",str(artifact.parent)]
    if not artifact.exists():
        output=subprocess.run(args,cwd=ROOT,check=True,text=True,capture_output=True)
        if "ociDigest" in item and item["ociDigest"] not in output.stderr+output.stdout:
            raise SystemExit(f"OCI chart digest mismatch: {item['name']}")
    if not artifact.exists():
        choices=list(artifact.parent.glob(item["chart"].split("/")[-1]+"-*"+item["version"]+".tgz"))
        if len(choices)!=1:raise SystemExit(f"Chart artifact missing: {artifact.name}")
        artifact=choices[0]
    metadata=yaml.safe_load(cli("helm","show","chart",str(artifact)))
    if str(metadata.get("appVersion"))!=item["appVersion"]:
        raise SystemExit(f"appVersion {item['name']} obtained {metadata.get('appVersion')}, expected {item['appVersion']}")
    args=["helm","template",item["name"],str(artifact),"--include-crds","--skip-tests","--namespace",item["namespace"],
          "--kube-version",PACKAGES["kubernetesRenderVersion"]]
    if "values" in item:args+=["-f",str(ROOT/"platform/values"/(item["values"]+".yaml"))]
    return cli(*args),digest(artifact.read_bytes())

def manifest(item):
    path=CACHE/"source"/(item["name"]+".yaml")
    if not path.exists():
        with urllib.request.urlopen(item["url"],timeout=40) as result:
            path.write_bytes(result.read())
    sha=digest(path.read_bytes())
    if sha!=item["sha256"]:raise SystemExit(f"Upstream manifest checksum mismatch: {item['name']}")
    return path.read_text(),sha

def image_refs(value):
    if isinstance(value,list):
        for child in value: yield from image_refs(child)
    elif isinstance(value,dict):
        for key,child in value.items():
            if key in ("image","imageName") and isinstance(child,str) and child:
                yield child
            elif key=="value" and isinstance(child,str) and re.fullmatch(r"[-./\w]+:[\w.\-]+",child) and (
                value.get("name","").endswith("_IMAGE") or value.get("name","") in ("RELATED_IMAGE_NGINX","RELATED_IMAGE_NGINX_PLUS")):
                yield child
            else:yield from image_refs(child)

def image_digest(ref):
    if "@" in ref:return ref.split("@")[-1]
    raw=json.loads(cli("docker","manifest","inspect","--verbose",ref))
    for item in (raw if isinstance(raw,list) else [raw]):
        desc=item.get("Descriptor",{})
        platform=desc.get("platform",{})
        if platform.get("architecture")==ARCH and platform.get("os")=="linux" and re.fullmatch(IMAGE,desc.get("digest","")):
            return desc["digest"]
    raise ValueError(f"Image manifest missing linux/{ARCH}: {ref}")

def replace_images(value, mapping):
    if isinstance(value,list):return [replace_images(item,mapping) for item in value]
    if isinstance(value,dict):
        return {k:(v+"@"+mapping[v] if k in ("image","imageName","value") and isinstance(v,str) and v in mapping and "@" not in v
                   else replace_images(v,mapping)) for k,v in value.items()}
    return value

def run(mode):
    for child in ("charts","source","rendered"):(CACHE/child).mkdir(parents=True,exist_ok=True)
    upstream={}
    rendered={}
    with concurrent.futures.ThreadPoolExecutor(max_workers=6) as pool:
        pending={pool.submit(chart,item):item["name"] for item in PACKAGES["charts"]}
        pending.update({pool.submit(manifest,item):item["name"] for item in PACKAGES["manifests"]})
        for job in concurrent.futures.as_completed(pending):
            name=pending[job]
            rendered[name],upstream[name]=job.result()
    sources={name:list(filter(None,yaml.safe_load_all(text))) for name,text in rendered.items()}
    # Helm leaves the namespace to the install client for many objects.
    cluster_scoped={
      "Namespace","CustomResourceDefinition","ClusterRole","ClusterRoleBinding","MutatingWebhookConfiguration",
      "ValidatingWebhookConfiguration","ValidatingAdmissionPolicy","ValidatingAdmissionPolicyBinding","APIService",
      "GatewayClass","ClusterIssuer","PriorityClass","StorageClass"
    }
    for item in PACKAGES["charts"]:
        for doc in sources[item["name"]]:
            if doc["kind"] not in cluster_scoped:
                doc["metadata"].setdefault("namespace",item["namespace"])
    for resources in sources.values():
        for resource in resources:
            if resource["kind"] not in ("DaemonSet","Deployment","StatefulSet","Job"):
                continue
            pod=resource["spec"]["template"]["spec"]
            for container in pod.get("containers",[])+pod.get("initContainers",[]):
                resources=container.setdefault("resources",{})
                requests=resources.setdefault("requests",{})
                limits=resources.setdefault("limits",{})
                for key,value in {"cpu":"70m","memory":"96Mi","ephemeral-storage":"32Mi"}.items():
                    requests.setdefault(key,limits.get(key,value))
                for key,value in {"cpu":"600m","memory":"384Mi","ephemeral-storage":"1Gi"}.items():
                    quantity=cpu if key=="cpu" else memory
                    limits.setdefault(key,value if quantity(value)>=quantity(requests[key]) else requests[key])
    for resource in sources["ngf"]:
        if resource["kind"]=="NginxProxy":
            resource["spec"]["kubernetes"]["deployment"]["container"]["image"]={
                "repository":"ghcr.io/nginx/nginx-gateway-fabric/nginx",
                "tag":"2.9.2@sha256:e1fae437a8c1d4a16000c2566550aef70d10119e2ae5c3d2647321699f832f32",
                "pullPolicy":"IfNotPresent"}
    for resource in sources["rabbitmq-topology"]:
        if resource["kind"]=="Deployment" and resource["metadata"]["name"]=="messaging-topology-operator":
            pod=resource["spec"]["template"]["spec"]
            pod.setdefault("volumes",[]).append({"name":"rabbitlab-ca","configMap":{"name":"rabbitlab-trust"}})
            manager=next(item for item in pod["containers"] if item["name"]=="manager")
            manager.setdefault("volumeMounts",[]).append({"name":"rabbitlab-ca","mountPath":"/etc/ssl/certs/rabbitlab-ca.crt",
                                                          "subPath":"ca.crt","readOnly":True})
    for resource in sources["vso"]:
        if resource["kind"] not in ("Deployment","StatefulSet","DaemonSet","Job","CronJob"):
            continue
        pod=(resource["spec"]["jobTemplate"]["spec"]["template"]["spec"]
             if resource["kind"]=="CronJob" else resource["spec"]["template"]["spec"])
        pod.setdefault("securityContext",{}).setdefault("seccompProfile",{"type":"RuntimeDefault"})
        for container in pod.get("containers",[])+pod.get("initContainers",[]):
            container.setdefault("securityContext",{}).setdefault("capabilities",{}).setdefault("drop",["ALL"])
    images=set(ref for value in sources.values() for ref in image_refs(value))
    if mode=="resolve":
        with concurrent.futures.ThreadPoolExecutor(max_workers=6) as pool:
            mapped=dict(zip(sorted(images),pool.map(image_digest,sorted(images))))
        LOCK.write_text(json.dumps({"architecture":ARCH,"artifacts":upstream,"images":mapped},sort_keys=True,indent=2)+"\n")
    if not LOCK.exists():raise SystemExit("Pin belum lengkap. Jalankan task resolve dan review lock.")
    lock=json.loads(LOCK.read_text())
    if lock["architecture"]!=ARCH or lock["artifacts"]!=upstream:
        raise SystemExit("Chart/manifest tidak cocok dengan lock. Review checksum sebelum promosi.")
    missing=images-set(lock["images"])
    if missing:raise SystemExit("Image belum dikunci: "+", ".join(sorted(missing)))
    for name,value in sources.items():
        target=CACHE/"rendered"/(name+".yaml")
        target.write_text(yaml.safe_dump_all(replace_images(value,lock["images"]),sort_keys=False))
    print(f"Render pinned: {len(sources)} packages, {len(images)} image references")
    return sources

if __name__=="__main__":
    parser=argparse.ArgumentParser()
    parser.add_argument("mode",choices=("resolve","render"))
    run(parser.parse_args().mode)
