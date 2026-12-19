#!/usr/bin/env python3
"""Isolated VictoriaMetrics/vmalert verification with the production rule expression."""
import json
from pathlib import Path
import subprocess
import tempfile
import time
import urllib.request
import uuid

import yaml
ROOT=Path(__file__).resolve().parents[1]
LOCK=json.loads((ROOT/"platform/upstream.lock.json").read_text())
def image(name):
    ref=next(ref for ref in LOCK["images"] if ref.startswith("victoriametrics/"+name+":"))
    return ref+"@"+LOCK["images"][ref]
def docker(*args):
    return subprocess.check_output(["docker",*args],text=True).strip()
def request(url,body=None):
    data=body.encode() if body is not None else None
    with urllib.request.urlopen(urllib.request.Request(url,data),timeout=4) as res:
        return res.read()
def ready(url):
    for _ in range(30):
        try:request(url);return
        except OSError:time.sleep(.5)
    raise AssertionError(f"Service unavailable: {url}")
def main():
    run="rabbitlab-alert-"+uuid.uuid4().hex[:8]
    names=[]
    values=yaml.safe_load((ROOT/"platform/values/alerts.yaml").read_text())
    rule=values["server"]["config"]["alerts"]["groups"][0]["rules"][0]
    assert rule["alert"]=="RabbitLabDeadLetter"
    with tempfile.TemporaryDirectory(prefix=run) as directory:
        rule_path=Path(directory)/"rules.yaml"
        rule_path.write_text(yaml.safe_dump({"groups":[{"name":"lab","interval":"2s","rules":[rule]}]}))
        docker("network","create","--label","rabbitlab.run="+run,run)
        try:
            vm,alert=run+"-metrics",run+"-alert"
            docker("run","--rm","-d","--name",vm,"--network",run,"--label","rabbitlab.run="+run,
                   "-p","127.0.0.1::8428",image("victoria-metrics"),"-retentionPeriod=1d")
            names.append(vm)
            metrics="http://"+docker("port",vm,"8428/tcp").splitlines()[0]
            ready(metrics+"/health")
            docker("run","--rm","-d","--name",alert,"--network",run,"--label","rabbitlab.run="+run,
                   "-p","127.0.0.1::8880","-v",str(rule_path)+":/rules.yaml:ro",image("vmalert"),
                   "-rule=/rules.yaml","-datasource.url=http://"+vm+":8428","-notifier.blackhole","-rule.evalDelay=0s","-datasource.queryStep=30s")
            names.append(alert)
            alerts="http://"+docker("port",alert,"8880/tcp").splitlines()[0]
            ready(alerts+"/health")
            def state(expected,value,seconds):
                end=time.monotonic()+seconds
                while time.monotonic()<end:
                    request(metrics+"/api/v1/import/prometheus",f'rabbitmq_queue_messages_ready{{queue="commerce.inventory.dead.v1"}} {value}\n')
                    found=json.loads(request(alerts+"/api/v1/alerts"))["data"]["alerts"]
                    if any(item["state"]=="firing" for item in found)==expected:
                        return
                    time.sleep(2)
                raise AssertionError(found)
            state(True,2,125)
            state(False,0,60)
            print("LULUS vmalert RabbitLabDeadLetter pending → firing → resolved, notifier blackhole",flush=True)
        finally:
            for name in reversed(names):
                subprocess.run(["docker","stop","--time","3",name],stdout=subprocess.DEVNULL,check=False)
            subprocess.run(["docker","network","rm",run],stdout=subprocess.DEVNULL,check=False)
if __name__=="__main__":main()
