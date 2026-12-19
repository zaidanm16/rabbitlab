#!/usr/bin/env python3
"""Configure a manually initialized, unsealed Vault over its verified private tunnel."""
import json
import os
import secrets
import subprocess
from pathlib import Path

ROOT=Path(__file__).resolve().parents[1]

def call(args,payload=None,capture=True):
    data=None if payload is None else json.dumps(payload)
    return subprocess.run(["vault",*args],input=data,text=True,check=True,capture_output=capture).stdout

def put(path,data):
    call(["write",path,"-"],data)

def ensure(name,data):
    lookup=subprocess.run(["vault","kv","get","-mount=kv","-format=json","rabbitlab/"+name],capture_output=True,text=True)
    if lookup.returncode==0:return
    error=lookup.stderr.lower()
    if "no value found" not in error and "no data found" not in error:
        raise SystemExit("Vault secret read failed for "+name)
    put("kv/data/rabbitlab/"+name,{"options":{"cas":0},"data":data})

def main():
    if not os.environ.get("VAULT_ADDR","").startswith("https://"):
        raise SystemExit("Vault requires HTTPS")
    if not os.environ.get("VAULT_TOKEN"):
        raise SystemExit("Load VAULT_TOKEN locally")
    auth=json.loads(call(["auth","list","-format=json"]))
    if "kubernetes/" not in auth:call(["auth","enable","kubernetes"])
    mounts=json.loads(call(["secrets","list","-format=json"]))
    if "kv/" not in mounts:call(["secrets","enable","-path=kv","kv-v2"])
    audits=json.loads(call(["audit","list","-format=json"]))
    if "file/" not in audits:call(["audit","enable","-path=file","file","file_path=/dev/stdout"])
    put("auth/kubernetes/config",{"kubernetes_host":"https://kubernetes.default.svc:443","disable_local_ca_jwt":False})
    backup_policy='path "sys/storage/raft/snapshot" { capabilities = ["read"] }'
    subprocess.run(["vault","policy","write","backup-snapshot","-"],input=backup_policy,text=True,check=True,stdout=subprocess.DEVNULL)
    put("auth/kubernetes/role/backup-snapshot",{
        "bound_service_account_names":["backup-vault"],"bound_service_account_namespaces":["rabbitlab"],
        "audience":"vault","token_policies":["backup-snapshot"],"token_ttl":"10m","token_max_ttl":"20m",
    })
    values={"order-auth":{"session":secrets.token_hex(32),"operator":secrets.token_hex(32)}}
    for svc in ("order","inventory","payment","provider","notification","audit"):
        database=[(f"db-{svc}",f"{svc}_runtime"),(f"db-{svc}-migration",f"{svc}_migration")]
        if svc=="audit":database.append(("db-audit-read","audit_read"))
        for key,user in database:
            password=secrets.token_hex(24)
            values[key]={"username":user,"password":password,"url":f"postgres://{user}:{password}@postgres-rw.rabbitlab.svc:5432/{svc}?sslmode=verify-full&sslrootcert=/db-ca/ca.crt"}
    for svc in ("order","inventory","payment","notification","audit","keda"):
        names=["amqp-keda"] if svc=="keda" else [f"amqp-{svc}-consumer",f"amqp-{svc}-publisher"]
        for name in names:
            password=secrets.token_hex(24)
            values[name]={"username":name,"password":password,
                         "url":f"amqps://{name}:{password}@broker.rabbitlab.svc:5671/commerce?heartbeat=15","tls":"enable"}
    for name,data in values.items():
        policy=f'path "kv/data/rabbitlab/{name}" {{ capabilities = ["read"] }}'
        subprocess.run(["vault","policy","write",name,"-"],input=policy,text=True,check=True,stdout=subprocess.DEVNULL)
        put(f"auth/kubernetes/role/{name}",{
            "bound_service_account_names":["vault-sync"],"bound_service_account_namespaces":["rabbitlab"],
            "audience":"vault","token_policies":[name],"token_ttl":"10m","token_max_ttl":"20m",
        })
        ensure(name,data)
        print("Configured",name)
if __name__=="__main__":main()
