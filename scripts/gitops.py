#!/usr/bin/env python3
"""Generate Argo CD Applications referencing one reviewed commit and one digest set."""
import argparse
import json
import re
from pathlib import Path

PHASES=("access","state","topology","migrations","apps","edge")

def main():
    parser=argparse.ArgumentParser()
    parser.add_argument("phase",choices=("project",*PHASES))
    parser.add_argument("--repo",required=True)
    parser.add_argument("--revision",required=True)
    parser.add_argument("--images",type=Path)
    args=parser.parse_args()
    if not re.fullmatch(r"https://github.com/[\w.-]+/[\w.-]+\.git",args.repo) or not re.fullmatch(r"[a-f0-9]{40}",args.revision):
        raise SystemExit("Set explicit HTTPS GitHub repository and reviewed 40-character commit")
    namespace="argocd"
    meta={"name":"rabbitlab" if args.phase=="project" else f"rabbitlab-{args.phase}","namespace":namespace}
    if args.phase=="project":
        spec={"sourceRepos":[args.repo],"destinations":[{"server":"https://kubernetes.default.svc","namespace":"rabbitlab"}],
              "clusterResourceWhitelist":[],"namespaceResourceWhitelist":[
                {"group":group,"kind":kind} for group,kinds in {
                    "":["ConfigMap","ServiceAccount","Service"],
                    "apps":["Deployment"],"batch":["Job"],"policy":["PodDisruptionBudget"],"networking.k8s.io":["NetworkPolicy"],
                    "rabbitmq.com":["RabbitmqCluster","Vhost","User","Permission","TopicPermission","Exchange","Queue","Binding","Policy"],
                    "postgresql.cnpg.io":["Cluster","Database"],"secrets.hashicorp.com":["VaultConnection","VaultAuth","VaultStaticSecret"],
                    "keda.sh":["ScaledObject","TriggerAuthentication"],"gateway.nginx.org":["NginxProxy"],
                    "gateway.networking.k8s.io":["Gateway","HTTPRoute"],
                }.items() for kind in kinds]}
        resource={"apiVersion":"argoproj.io/v1alpha1","kind":"AppProject","metadata":meta,"spec":spec}
    else:
        source={"repoURL":args.repo,"targetRevision":args.revision,"path":f"platform/lke/{args.phase}"}
        if args.phase in ("apps","migrations"):
            if args.images is None:raise SystemExit("Pin image belum lengkap: --images wajib")
            images=json.loads(args.images.read_text())
            for name in ("node","go","payment","store","migrations"):
                if not re.fullmatch(r"ghcr\.io/[a-z0-9._/-]+@sha256:[0-9a-f]{64}",images.get(name,"")):
                    raise SystemExit(f"Pin image invalid/missing: {name}")
            source["kustomize"]={"images":[f"rabbitlab.local/{k}={v}" for k,v in sorted(images.items())]}
        spec={"project":"rabbitlab","source":source,"destination":{"server":"https://kubernetes.default.svc","namespace":"rabbitlab"},
              "syncPolicy":{"retry":{"limit":4,"backoff":{"duration":"5s","factor":2,"maxDuration":"60s"}},
                            "syncOptions":["ServerSideApply=true","RespectIgnoreDifferences=true","PruneLast=true"]}}
        if args.phase=="apps":
            spec["ignoreDifferences"]=[{"group":"apps","kind":"Deployment","name":"inventory","jsonPointers":["/spec/replicas"]}]
        resource={"apiVersion":"argoproj.io/v1alpha1","kind":"Application","metadata":meta,"spec":spec}
    print(json.dumps(resource,indent=2))
if __name__=="__main__":main()
