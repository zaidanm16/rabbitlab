#!/usr/bin/env python3
"""Generate checked-in LKE resources. The topology and catalog remain shared inputs."""
import argparse
import json
import re
import subprocess
from pathlib import Path

ROOT=Path(__file__).resolve().parents[1]
BASE=ROOT/"platform/lke"
NS="rabbitlab"
SERVICES=("order","inventory","payment","provider","notification","audit")
IMAGES=("node","go","payment","store","migrations")
WORKLOADS={
 "order-api":("node","order",None),
 "order-worker":("node","order","order"),
 "order-relay":("node","order","order"),
 "inventory":("go","inventory","inventory"),
 "payment":("payment","payment","payment"),
 "provider":("payment","provider",None),
 "audit":("go","audit","audit"),
 "notification-api":("node","notification",None),
 "notification-worker":("node","notification","notification"),
 "store":("store",None,None),
 "kong":("kong",None,None),
}
CONSUMERS={"order-worker","inventory","payment","audit","notification-worker"}
PUBLISHERS={"order-relay","inventory","payment","audit","notification-worker"}
HTTP={"order-api","inventory","payment","provider","audit","notification-api","store","kong"}
APP_PORT=8080
SEC={"allowPrivilegeEscalation":False,"readOnlyRootFilesystem":True,"capabilities":{"drop":["ALL"]}}
IMAGES=json.loads((ROOT/"gitops/images.json").read_text())

def obj(kind,name,spec=None,api="v1",namespace=NS,**other):
    metadata={"name":name}
    if namespace: metadata["namespace"]=namespace
    return {"apiVersion":api,"kind":kind,"metadata":metadata,**({"spec":spec} if spec is not None else {}),**other}

def env(name,value): return {"name":name,"value":value}
def secret(name,source,key): return {"name":name,"valueFrom":{"secretKeyRef":{"name":source,"key":key}}}
def config(name,source,key): return {"name":name,"valueFrom":{"configMapKeyRef":{"name":source,"key":key}}}

def probe(path,delay=2):
    return {"httpGet":{"path":path,"port":APP_PORT},"periodSeconds":delay,"timeoutSeconds":2,"failureThreshold":3}

def selector(name):
    return {"app.kubernetes.io/name":name}

def deployment(name, image, db, bus):
    labels=selector(name)
    container={"name":name,"image":"rabbitlab.local/"+image,"imagePullPolicy":"IfNotPresent","securityContext":SEC,
      "resources":{"requests":{"cpu":"80m" if name!="kong" else "150m","memory":"96Mi" if image not in ("node","kong") else "160Mi","ephemeral-storage":"32Mi"},
                   "limits":{"cpu":"500m" if name!="kong" else "1","memory":"256Mi" if name!="kong" else "512Mi","ephemeral-storage":"128Mi"}},
      "volumeMounts":[{"name":"tmp","mountPath":"/tmp"}],"env":[env("ROLE",name)]}
    volumes=[{"name":"tmp","emptyDir":{"sizeLimit":"64Mi"}}]
    if name in HTTP:
        container["ports"]=[{"name":"http","containerPort":APP_PORT}]
        check="/readyz" if name not in ("store","kong") else "/healthz"
        container["readinessProbe"]=probe(check)
        container["livenessProbe"]=probe("/healthz",15)
        container["startupProbe"]={**probe("/healthz"),"failureThreshold":40}
    if image in ("node","go","payment"):
        container["env"].extend([env("OTEL_EXPORTER_OTLP_ENDPOINT","http://alloy.observability.svc:4318"),env("METRICS_PORT","9090")])
        container.setdefault("ports",[]).append({"name":"metrics","containerPort":9090})
    if image=="node" and name not in HTTP:
        for key,path,duration in [("readinessProbe","/readyz",3),("livenessProbe","/healthz",10),("startupProbe","/healthz",2)]:
            container[key]=probe(path,duration)
            container[key]["httpGet"]["port"]="metrics"
        container["startupProbe"]["failureThreshold"]=40
    if db:
        container["env"] += [secret("DATABASE_URL",f"db-{db}","url")]
        volumes.append({"name":"db-ca","secret":{"secretName":"postgres-ca","items":[{"key":"ca.crt","path":"ca.crt"}]}})
        container["volumeMounts"].append({"name":"db-ca","mountPath":"/db-ca","readOnly":True})
    if name in CONSUMERS:
        container["env"] += [secret("AMQP_URL",f"amqp-{bus}-consumer","url")]
    if name in PUBLISHERS:
        container["env"] += [secret("AMQP_PUBLISH_URL",f"amqp-{bus}-publisher","url")]
    if bus:
        volumes.append({"name":"ca","configMap":{"name":"rabbitlab-trust"}})
        container["volumeMounts"].append({"name":"ca","mountPath":"/trust","readOnly":True})
        container["env"] += [env("AMQP_CA_FILE","/trust/ca.crt"),env("SSL_CERT_FILE","/trust/ca.crt")]
    if name=="order-api":
        container["env"] += [secret("SESSION_SECRET","order-auth","session"),secret("OPERATOR_TOKEN","order-auth","operator"),
          env("PUBLIC_ORIGIN","https://lab.jai-dev.work:18443"),env("OUTBOX_MAX_PENDING","1000"),env("OUTBOX_MAX_AGE_SECONDS","120"),env("ORDER_DB_MAX_BYTES","1073741824"),env("INVENTORY_URL","http://rabbitlab-nginx.rabbitlab.svc:80"),
          env("NOTIFICATION_URL","http://rabbitlab-nginx.rabbitlab.svc:80")]
    if name=="audit":
        container["env"] += [secret("AUDIT_READ_DATABASE_URL","db-audit-read","url"),secret("OPERATOR_TOKEN","order-auth","operator")]
    if name=="payment": container["env"] += [env("PROVIDER_URL","http://rabbitlab-nginx.rabbitlab.svc:80")]
    if name=="kong":
        container["image"]="kong:3.9.1@sha256:9f749b03265c67476119cbaae3966bb61beb3c1e474d9ba5aa2c1d6d4c28a66f"
        container["env"] += [env("KONG_DATABASE","off"),env("KONG_DECLARATIVE_CONFIG","/config/kong.yml"),env("KONG_PREFIX","/tmp/kong"),
          env("KONG_PROXY_LISTEN","0.0.0.0:8080"),env("KONG_ADMIN_LISTEN","off"),env("KONG_STATUS_LISTEN","0.0.0.0:8100"),
          env("KONG_PROXY_ACCESS_LOG","/dev/stdout"),env("KONG_PROXY_ERROR_LOG","/dev/stderr")]
        container["volumeMounts"].append({"name":"kong","mountPath":"/config","readOnly":True})
        volumes.append({"name":"kong","configMap":{"name":"kong-declarative"}})
        for key,path in [("readinessProbe","/status/ready"),("livenessProbe","/status"),("startupProbe","/status")]:
            container[key]["httpGet"]={"path":path,"port":8100}
    pod={"automountServiceAccountToken":False,"serviceAccountName":name,"terminationGracePeriodSeconds":30,
         "enableServiceLinks":False,"securityContext":{"runAsNonRoot":True,"runAsUser":1000 if image=="node" else 10001,
          "fsGroup":1000 if image=="node" else 10001,"seccompProfile":{"type":"RuntimeDefault"}},"containers":[container],"volumes":volumes}
    replicas=2 if name in ("store","order-api","kong") else 1
    if replicas>1:
        pod["topologySpreadConstraints"]=[{"maxSkew":1,"topologyKey":"kubernetes.io/hostname","whenUnsatisfiable":"ScheduleAnyway","labelSelector":{"matchLabels":labels}}]
    spec={"selector":{"matchLabels":labels},"strategy":{"type":"RollingUpdate","rollingUpdate":{"maxSurge":1,"maxUnavailable":0}},
          "template":{"metadata":{"labels":labels},"spec":pod}}
    if name!="inventory": spec["replicas"]=replicas
    yield obj("ServiceAccount",name,automountServiceAccountToken=False)
    yield obj("Deployment",name,spec,"apps/v1")
    if name in HTTP: yield obj("Service",name,{"type":"ClusterIP","selector":labels,"ports":[{"name":"http","port":APP_PORT,"targetPort":"http"}]})
    if replicas>1: yield obj("PodDisruptionBudget",name,{"minAvailable":1,"selector":{"matchLabels":labels}},"policy/v1")

def database():
    roles=[]
    for service in SERVICES:
        for role,suffix in ((f"{service}_migration","-migration"),(f"{service}_runtime","")):
            roles.append({"name":role,"login":True,"connectionLimit":20,"ensure":"present","passwordSecret":{"name":f"db-{service}{suffix}"}})
    roles.append({"name":"audit_read","login":True,"connectionLimit":10,"ensure":"present","passwordSecret":{"name":"db-audit-read"}})
    yield obj("Cluster","postgres",{
      "instances":3,"imageName":"ghcr.io/cloudnative-pg/postgresql:17@sha256:3751df220f3dd3a01c07b532336a6ba63138cea302b9c2fea335de5ef375b1dc",
      "storage":{"storageClass":"linode-block-storage","size":"10Gi"},
      "resources":{"requests":{"cpu":"280m","memory":"512Mi"},"limits":{"cpu":"1","memory":"1Gi"}},
      "affinity":{"enablePodAntiAffinity":True,"topologyKey":"kubernetes.io/hostname","podAntiAffinityType":"required"},
      "postgresql":{"parameters":{"max_connections":"140","shared_buffers":"256MB","wal_keep_size":"256MB","password_encryption":"scram-sha-256"},
          "pg_hba":[f"hostssl {svc} {svc}_runtime,{svc}_migration"+(",audit_read" if svc=="audit" else "")+" all scram-sha-256" for svc in SERVICES]+
                   [f"host {svc} all all reject" for svc in SERVICES]},
      "managed":{"roles":roles}
    },"postgresql.cnpg.io/v1")
    for svc in SERVICES:
        yield obj("Database",svc,{"cluster":{"name":"postgres"},"name":svc,"owner":svc+"_migration","databaseReclaimPolicy":"retain"},
                  "postgresql.cnpg.io/v1")

def access():
    yield obj("ServiceAccount","vault-sync",automountServiceAccountToken=False)
    yield obj("VaultConnection","vault",{"address":"https://vault-active.rabbitlab-vault.svc:8200","caCertSecretRef":"vault-ca","tlsServerName":"vault-active.rabbitlab-vault.svc","skipTLSVerify":False},"secrets.hashicorp.com/v1beta1")
    groups={"order-auth":"Opaque","amqp-keda":"Opaque","db-audit-read":"kubernetes.io/basic-auth"}
    for svc in SERVICES:
        groups[f"db-{svc}"]="kubernetes.io/basic-auth"
        groups[f"db-{svc}-migration"]="kubernetes.io/basic-auth"
    for svc in ("order","inventory","payment","notification","audit"):
        groups[f"amqp-{svc}-consumer"]="Opaque"
        groups[f"amqp-{svc}-publisher"]="Opaque"
    for name,kind in groups.items():
        yield obj("VaultAuth",name,{"vaultConnectionRef":"vault","method":"kubernetes","mount":"kubernetes",
          "kubernetes":{"role":name,"serviceAccount":"vault-sync","audiences":["vault"],"tokenExpirationSeconds":600}},"secrets.hashicorp.com/v1beta1")
        destination={"create":True,"name":name,"type":kind}
        if name.startswith("db-"): destination["labels"]={"cnpg.io/reload":"true"}
        elif name.startswith("amqp-"): destination["labels"]={"rabbitmq.com/topology-operator":"true"}
        yield obj("VaultStaticSecret",name,{"type":"kv-v2","mount":"kv","path":"rabbitlab/"+name,"refreshAfter":"60s",
          "vaultAuthRef":name,"destination":destination},"secrets.hashicorp.com/v1beta1")

def migrations():
    version=IMAGES["migrations"].split("@sha256:",1)[1][:8]
    yield obj("ServiceAccount","migration",automountServiceAccountToken=False)
    for svc in SERVICES:
        variables=[env("PGHOST","postgres-rw.rabbitlab.svc"),env("PGUSER",svc+"_migration"),env("PGDATABASE",svc),env("PGSSLMODE","verify-full"),env("PGSSLROOTCERT","/db-ca/ca.crt"),
                   env("RUNTIME_ROLE",svc+"_runtime"),secret("PGPASSWORD",f"db-{svc}-migration","password")]
        yield obj("Job",f"migrate-{svc}-{version}",{
          "backoffLimit":4,"activeDeadlineSeconds":400,
          "template":{"metadata":{"labels":selector("migration")},"spec":{
            "automountServiceAccountToken":False,"serviceAccountName":"migration","restartPolicy":"Never",
            "securityContext":{"runAsNonRoot":True,"runAsUser":10001,"seccompProfile":{"type":"RuntimeDefault"}},
            "volumes":[{"name":"db-ca","secret":{"secretName":"postgres-ca","items":[{"key":"ca.crt","path":"ca.crt"}]}}],
            "containers":[{"name":"migrate","image":"rabbitlab.local/migrations",
              "volumeMounts":[{"name":"db-ca","mountPath":"/db-ca","readOnly":True}],
              "args":[svc],"env":variables,"securityContext":SEC,"resources":{"requests":{"cpu":"50m","memory":"48Mi"},"limits":{"cpu":"300m","memory":"128Mi"}}}]
          }}
        },"batch/v1")

def policy(name,pods,ingress=None,egress=None):
    spec={"podSelector":{"matchLabels":pods},"policyTypes":[]}
    if ingress is not None: spec["policyTypes"].append("Ingress");spec["ingress"]=ingress
    if egress is not None: spec["policyTypes"].append("Egress");spec["egress"]=egress
    return obj("NetworkPolicy",name,spec,"networking.k8s.io/v1")

def peer(name=None,namespace=None,key="app.kubernetes.io/name"):
    match={}
    if name: match["podSelector"]={"matchLabels":{key:name}}
    if namespace: match["namespaceSelector"]={"matchLabels":{"kubernetes.io/metadata.name":namespace}}
    return match

def ports(*numbers):return [{"port":n,"protocol":"TCP"} for n in numbers]
def inbound(peers,*numbers):return {"from":peers,"ports":ports(*numbers)}
def outbound(peers,*numbers):return {"to":peers,"ports":ports(*numbers)}

def network():
    yield policy("default-deny",{},[],[])
    yield policy("dns",{},egress=[{"to":[peer("kube-dns","kube-system","k8s-app")],"ports":[{"port":53,"protocol":"UDP"},{"port":53,"protocol":"TCP"}]}])
    db=peer("postgres",key="cnpg.io/cluster")
    broker=peer("broker")
    mesh=peer("rabbitlab",key="gateway.networking.k8s.io/gateway-name")
    for name,(_,database_name,bus) in WORKLOADS.items():
        ingress=[]
        egress=[]
        if name not in ("store","kong"):ingress.append(inbound([peer(namespace="observability")],9090))
        if database_name:egress.append(outbound([db],5432))
        if name not in ("kong","store"): egress.append(outbound([peer(namespace="observability")],4318))
        if bus:egress.append(outbound([broker],5671))
        if name in ("store","kong"): ingress.append(inbound([mesh],8080))
        if name in ("kong","order-api","payment"): egress.append(outbound([mesh],80))
        if name=="order-api": ingress.append(inbound([mesh],8080))
        if name in ("inventory","notification-api","provider"): ingress.append(inbound([mesh],8080))
        if name=="audit": ingress.append(inbound([peer(namespace="observability")],8080))
        yield policy("net-"+name,selector(name),ingress,egress)
    yield policy("ngf-data-plane",{"gateway.networking.k8s.io/gateway-name":"rabbitlab"},
      [inbound([peer(namespace="nginx-gateway")],443),inbound([peer(namespace="rabbitlab")],80)],
      [outbound([peer("store"),peer("kong"),peer("order-api"),peer("inventory"),peer("notification-api"),peer("provider")],8080),
       outbound([broker],15671),
       outbound([peer(namespace="nginx-gateway")],443,8443)])
    yield policy("migration",selector("migration"),[],[outbound([db],5432)])
    db_clients=[peer(name) for name,(_,database_name,_) in WORKLOADS.items() if database_name]+[peer("migration")]
    yield policy("postgres",{"cnpg.io/cluster":"postgres"},
      [inbound(db_clients+[db,peer(namespace="cnpg-system"),peer(namespace="observability"),peer("backup")],5432,8000,9187)],
      [outbound([db],5432,8000),{"ports":ports(443,6443)}])
    broker_clients=[peer(name) for name in sorted(CONSUMERS|PUBLISHERS)]
    yield policy("broker",selector("broker"),
      [inbound(broker_clients+[peer(namespace="keda")],5671),inbound([mesh],15671),inbound([peer("backup")],15671),
       inbound([broker],4369,25672),inbound([peer(namespace="rabbitmq-system")],15671),
       inbound([peer(namespace="observability")],15691,15692)],
      [outbound([broker],4369,25672),{"ports":ports(443,6443)}])
    yield policy("net-backup",selector("backup"),[],
      [outbound([db],5432),outbound([broker],5671,15671),outbound([peer(namespace="rabbitlab-vault")],8200)])

def write(folder,name,content,check):
    path=BASE/folder/name
    if check:
        if not path.exists() or path.read_text()!=content: raise SystemExit(f"Generated file drift: {path.relative_to(ROOT)}")
    else: path.write_text(content)
YAML_BOOLS={"y","yes","n","no","true","false","on","off","null","~"}
YAML_NUMBER=re.compile(r"^[+-]?(?:(?:\d[\d_]*(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?|0[xX][0-9a-fA-F_]+|0[oO][0-7_]+|0[bB][01_]+)$")
def yaml_scalar(value):
    if value is True: return "true"
    if value is False: return "false"
    if value is None: return "null"
    if isinstance(value,(int,float)): return str(value)
    text=str(value)
    plain=(text==text.strip() and bool(re.fullmatch(r"[A-Za-z0-9_./@+][A-Za-z0-9_ ./@:+-]*",text))
           and ": " not in text and " #" not in text and not text.endswith(":")
           and text.lower() not in YAML_BOOLS and not YAML_NUMBER.match(text))
    return text if plain else json.dumps(text,ensure_ascii=False)
def yaml_lines(value,indent=0):
    pad="  "*indent
    lines=[]
    if isinstance(value,dict):
        if not value: return [pad+"{}"]
        for key in sorted(value):
            item=value[key]; name=yaml_scalar(key)
            if isinstance(item,dict):
                if not item: lines.append(f"{pad}{name}: {{}}")
                else: lines.append(f"{pad}{name}:"); lines.extend(yaml_lines(item,indent+1))
            elif isinstance(item,list):
                if not item: lines.append(f"{pad}{name}: []")
                else: lines.append(f"{pad}{name}:"); lines.extend(yaml_lines(item,indent+1))
            else: lines.append(f"{pad}{name}: {yaml_scalar(item)}")
    elif isinstance(value,list):
        if not value: return [pad+"[]"]
        for item in value:
            if isinstance(item,dict) and item:
                sub=yaml_lines(item,indent+1)
                lines.append(f"{pad}- {sub[0][len(pad)+2:]}")
                lines.extend(sub[1:])
            elif isinstance(item,list) and item:
                lines.append(f"{pad}-"); lines.extend(yaml_lines(item,indent+1))
            elif isinstance(item,dict): lines.append(f"{pad}- {{}}")
            elif isinstance(item,list): lines.append(f"{pad}- []")
            else: lines.append(f"{pad}- {yaml_scalar(item)}")
    else: return [pad+yaml_scalar(value)]
    return lines
def serial(documents):
    return "".join("---\n"+"\n".join(yaml_lines(doc))+"\n" for doc in documents)
def kustomization(files,folder):
    text="apiVersion: kustomize.config.k8s.io/v1beta1\nkind: Kustomization\nresources:\n"+"".join("  - "+file+"\n" for file in files)
    targets={"apps":("node","go","payment","store"),"migrations":("migrations",),"backup":("node",)}.get(folder,())
    if targets:
        text+="images:\n"
        for key in targets:
            ref=IMAGES[key]
            repo,digest=ref.split("@sha256:",1)
            if not repo.startswith("ghcr.io/") or len(digest)!=64:
                raise SystemExit(f"Image pin invalid: {key}")
            text+=f"  - name: rabbitlab.local/{key}\n    newName: {repo}\n    digest: sha256:{digest}\n"
    return text
def main():
    parser=argparse.ArgumentParser()
    parser.add_argument("--check",action="store_true")
    check=parser.parse_args().check
    resources={
      "certificates":{"certificates.yaml":None,"issuers.yaml":None},
      "access":{"vault-sync.yaml":serial(access())},
      "state":{"broker.yaml":None,"broker-pdb.yaml":None,"postgres.yaml":serial(database())},
      "topology":{"rabbitmq.yaml":subprocess.check_output(["python3",str(ROOT/"scripts/topology.py"),"lke"],text=True)},
      "migrations":{"jobs.yaml":serial(migrations())},
      "apps":{"workloads.yaml":serial(obj for args in WORKLOADS.items() for obj in deployment(args[0],*args[1])),
              "network.yaml":serial(network()),"kong-config.yaml":None,"keda.yaml":None},
      "edge":{"gateway.yaml":None},
      "backup":{"backup.yaml":None},
    }
    for folder,files in resources.items():
        for file,content in files.items():
            if content is not None:write(folder,file,content,check)
        write(folder,"kustomization.yaml",kustomization(list(files),folder),check)
if __name__=="__main__":main()
