#!/usr/bin/env python3
"""Estimate requests from pinned renders and modeled operator-generated workloads."""
import argparse
import re
from pathlib import Path

import yaml

ROOT=Path(__file__).resolve().parents[1]
def documents(path):
    return list(filter(None,yaml.safe_load_all(path.read_text())))
def cpu(raw):
    raw=str(raw)
    return float(raw[:-1]) if raw.endswith("m") else 1000*float(raw)
def memory(raw):
    raw=str(raw)
    value,unit=re.fullmatch(r"(\d+(?:\.\d+)?)([A-Za-z]*)",raw).groups()
    return float(value)*{"":1/1048576,"Ki":1/1024,"Mi":1,"Gi":1024,"M":10**6/2**20,"G":10**9/2**20}[unit]
def pod_requests(pod):
    requests=[item.get("resources",{}).get("requests",{}) for item in pod.get("containers",[])]
    init=[item.get("resources",{}).get("requests",{}) for item in pod.get("initContainers",[])]
    return (
        max(sum(cpu(device.get("cpu",0)) for device in requests),max([cpu(device.get("cpu",0)) for device in init],default=0)),
        max(sum(memory(device.get("memory",0)) for device in requests),max([memory(device.get("memory",0)) for device in init],default=0)),
    )
def main():
    parser=argparse.ArgumentParser()
    parser.add_argument("--cpu",type=float,default=3800,help="allocatable mCPU per node")
    parser.add_argument("--memory",type=float,default=7000,help="allocatable MiB per node")
    parser.add_argument("--system-cpu",type=float,default=350,help="requests sistem per node")
    parser.add_argument("--system-memory",type=float,default=800,help="requests sistem per node")
    args=parser.parse_args()
    upstream=list((ROOT/".versions/rendered").glob("*.yaml"))
    if not upstream:raise SystemExit("Render upstream terlebih dahulu")
    groups=[]
    for manifest in upstream+[ROOT/"platform/lke/apps/workloads.yaml",ROOT/"platform/lke/migrations/jobs.yaml"]:
        for obj in documents(manifest):
            kind=obj["kind"]
            if kind not in ("Deployment","StatefulSet","DaemonSet","Job"):continue
            spec=obj["spec"]
            pod=spec["template"]["spec"]
            req=pod_requests(pod)
            name=obj["metadata"]["name"]
            replicas=3 if name=="inventory" else spec.get("replicas",1)
            replicas=3 if kind=="DaemonSet" else replicas
            steady=0 if kind=="Job" else replicas
            surge=1 if kind in ("Deployment","Job") else 0
            groups.append((name,req,steady,surge,name=="vault",kind=="DaemonSet"))
    for file,name in [("broker.yaml","broker"),("postgres.yaml","postgres")]:
        spec=documents(ROOT/"platform/lke/state"/file)[0]["spec"]
        res=spec["resources"]["requests"]
        groups.append((name,(cpu(res["cpu"]),memory(res["memory"])),3,0,True,False))
    groups.append(("ngf-data-plane",(80,96),2,1,False,False))
    print("name\tmCPU/pod\tMiB/pod\tsteady\tsurge")
    for name,req,steady,surge,_,_ in groups:
        print(f"{name}\t{req[0]:.0f}\t{req[1]:.0f}\t{steady}\t{surge}")
    print("\nworkers\tmode\tmCPU request incl system\tMiB request incl system\tmCPU allocatable\tMiB allocatable\tmCPU headroom\tMiB headroom")
    for nodes in (3,2):
        for scenario in ("steady","surge"):
            total=[nodes*args.system_cpu,nodes*args.system_memory]
            for _,req,steady,surge,strict,daemon in groups:
                copies=(min(steady,nodes) if strict or daemon else steady)+(surge if scenario=="surge" else 0)
                for idx in (0,1):total[idx]+=req[idx]*copies
            capacity=[nodes*args.cpu,nodes*args.memory]
            print(f"{nodes}\t{scenario}\t{total[0]:.0f}\t{total[1]:.0f}\t{capacity[0]:.0f}\t{capacity[1]:.0f}\t{capacity[0]-total[0]:.0f}\t{capacity[1]-total[1]:.0f}")
    print("Estimasi agregat. Cek fit satu pod, sebaran aktual, CSI, Webhook serta sidecar di cluster.")
if __name__=="__main__":main()
