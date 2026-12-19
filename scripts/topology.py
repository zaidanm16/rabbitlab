#!/usr/bin/env python3
"""Render the topology from one subscription contract for local use and LKE."""
import argparse
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
TOPOLOGY = json.loads((ROOT / "contracts/topology.json").read_text())
VHOST = "commerce"
EXCHANGE = TOPOLOGY["exchange"]
COMMON_POLICY = {
    "dead-letter-strategy": "at-least-once", "overflow": "reject-publish",
    "max-length-bytes": 67108864, "delivery-limit": 12,
}

def build():
    exchanges = [(EXCHANGE, "topic")]
    queues = []
    bindings = []
    policies = []

    def queue(name, definition):
        queues.append(name)
        if definition:
            policies.append((name, definition))

    for name, keys in TOPOLOGY["subscriptions"].items():
        live = f"commerce.{name}.v1"
        control = f"commerce.{name}.control"
        exchanges.append((control, "direct"))
        queue(live, {**COMMON_POLICY, "dead-letter-exchange": control, "dead-letter-routing-key": "dead"})
        bindings.extend((EXCHANGE, live, key) for key in keys)
        bindings.append((control, live, "deliver"))
        dead = f"commerce.{name}.dead.v1"
        queue(dead, {"overflow": "reject-publish", "max-length-bytes": 134217728})
        bindings.append((control, dead, "dead"))
        for sec in (5, 30, 120):
            retry = f"commerce.{name}.retry-{sec}.v1"
            queue(retry, {**COMMON_POLICY, "message-ttl": sec * 1000,
                          "dead-letter-exchange": control, "dead-letter-routing-key": "deliver"})
            bindings.append((control, retry, f"retry.{sec}"))
    return exchanges, queues, bindings, policies

def pattern(name):
    return "^" + name.replace(".", r"\.") + "$"

def definitions(group):
    exchanges,queues,bindings,policies=group
    return {
        "vhosts":[{"name":VHOST}],
        "exchanges":[{"name":n,"vhost":VHOST,"type":kind,"durable":True,"auto_delete":False,"internal":False,"arguments":{}} for n,kind in exchanges],
        "queues":[{"name":n,"vhost":VHOST,"durable":True,"auto_delete":False,"arguments":{"x-queue-type":"quorum",**({"x-delivery-limit":-1} if ".dead." in n else {})}} for n in queues],
        "bindings":[{"source":src,"vhost":VHOST,"destination":dst,"destination_type":"queue","routing_key":key,"arguments":{}} for src,dst,key in bindings],
        "policies":[{"name":n,"vhost":VHOST,"pattern":pattern(n),"apply-to":"quorum_queues","priority":10,"definition":policy} for n,policy in policies],
    }

def resources(group):
    exchanges,queues,bindings,policies=group
    def cr(kind,resource,**spec):
        return {"apiVersion":"rabbitmq.com/v1beta1","kind":kind,"metadata":{"name":resource.replace(".","-"),"namespace":"rabbitlab"},
                "spec":{**spec,"rabbitmqClusterReference":{"name":"broker"}}}
    yield cr("Vhost",VHOST,name=VHOST)
    for n,kind in exchanges:
        yield cr("Exchange",n,name=n,vhost=VHOST,type=kind,durable=True)
    for n in queues:
        yield cr("Queue",n,name=n,vhost=VHOST,type="quorum",durable=True,arguments={"x-quorum-initial-group-size":3,**({"x-delivery-limit":-1} if ".dead." in n else {})})
    for idx,(src,dst,key) in enumerate(bindings):
        yield cr("Binding",f"binding-{idx:02}",vhost=VHOST,source=src,destination=dst,destinationType="queue",routingKey=key)
    for n,policy in policies:
        yield cr("Policy",n,vhost=VHOST,name=n,pattern=pattern(n),applyTo="quorum_queues",priority=10,definition=policy)
    for name in TOPOLOGY["subscriptions"]:
        for action in ("consumer","publisher"):
            user=f"amqp-{name}-{action}"
            yield cr("User",user,importCredentialsSecret={"name":user})
            if action=="consumer":
                permissions={"configure":"^$","write":"^$","read":pattern(f"commerce.{name}.v1")}
            else:
                allowed=[f"commerce.{name}.control"]
                if name!="audit":
                    allowed.append(EXCHANGE)
                permissions={"configure":"^$","read":"^$","write":"^(?:"+"|".join(n.replace(".",r"\.") for n in allowed)+")$"}
            yield cr("Permission",user,vhost=VHOST,userReference={"name":user},permissions=permissions)
            if action=="publisher" and name!="audit":
                key_pattern=rf"^{name}\.[a-z_]+\.v1$"
                yield cr("TopicPermission",user,vhost=VHOST,userReference={"name":user},
                         permissions={"exchange":EXCHANGE,"write":key_pattern,"read":"^$"})
    yield cr("User","amqp-keda",importCredentialsSecret={"name":"amqp-keda"})
    yield cr("Permission","amqp-keda",vhost=VHOST,userReference={"name":"amqp-keda"},
             permissions={"configure":pattern("commerce.inventory.v1"),"write":"^$","read":pattern("commerce.inventory.v1")})

if __name__=="__main__":
    parser=argparse.ArgumentParser()
    parser.add_argument("mode",choices=("local","lke"))
    mode=parser.parse_args().mode
    if mode=="local":
        print(json.dumps(definitions(build()),indent=2))
    else:
        for resource in resources(build()):
            print("---")
            print(json.dumps(resource))
