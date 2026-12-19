#!/usr/bin/env python3
"""Exercise routing and broker metrics using the local disposable RabbitMQ only."""
import base64
import json
import os
import subprocess
import time
import urllib.request
import uuid

from integration import client,checkout,wait,sql,stock

API=os.environ["LAB_RABBIT_MANAGEMENT"]
assert API.startswith("http://127.0.0.1:")
AUTH=base64.b64encode(("lab:"+os.environ["LAB_RABBIT_PASSWORD"]).encode()).decode()
def broker(path,body=None,method=None):
    payload=None if body is None else json.dumps(body).encode()
    request=urllib.request.Request(API+path,payload,method=method,headers={"Authorization":"Basic "+AUTH,"Content-Type":"application/json"})
    with urllib.request.urlopen(request,timeout=5) as response:
        raw=response.read()
        return json.loads(raw) if raw else None
def wait_until(predicate,seconds=30):
    end=time.monotonic()+seconds
    while time.monotonic()<end:
        if predicate():return
        time.sleep(.25)
    raise AssertionError("Deadline reached")

def publish(exchange,key,body,evt_id,order):
    result=broker(f"/exchanges/commerce/{exchange}/publish",{
        "properties":{"content_type":"application/cloudevents+json","message_id":evt_id,"correlation_id":order,"delivery_mode":2},
        "routing_key":key,"payload":body,"payload_encoding":"string",
    })
    assert result["routed"],result

def main():
    owner=client(1)
    # Remove only the notification route in this isolated broker. Audit remains bound with #.
    path="/bindings/commerce/e/commerce.events/q/commerce.notification.v1"
    bind=[row for row in broker(path) if row["routing_key"]=="order.completed.v1"]
    assert len(bind)==1
    reference=bind[0]["properties_key"]
    broker(path+"/"+urllib.parse.quote(reference,safe=""),method="DELETE")
    try:
        order,_=checkout(owner,[("ORBIT-MINI",1)])
        evidence=wait(owner,order,"COMPLETED")
        wait_until(lambda:sql("audit",f"SELECT count(*) FROM audit_events WHERE order_id='{order}' AND event_type='order.completed.v1'")=="1")
        assert evidence["notification"]=="PENDING"
        assert sql("notification",f"SELECT count(*) FROM delivery_jobs WHERE order_id='{order}'")=="0"
    finally:
        broker(path,{"routing_key":"order.completed.v1","arguments":{}})
    body=sql("order",f"SELECT body::text FROM outbox WHERE body->>'subject'='{order}' AND routing='order.completed.v1'")
    event=json.loads(body)
    publish("commerce.notification.control","deliver",body,event["id"],order)
    wait(owner,order,"COMPLETED","DELIVERED")
    publish("commerce.notification.control","deliver",body,event["id"],order)
    event["id"]=str(uuid.uuid4())
    publish("commerce.notification.control","deliver",json.dumps(event),event["id"],order)
    time.sleep(1)
    assert sql("notification",f"SELECT count(*) FROM test_inbox WHERE order_id='{order}'")=="1"
    assert sql("audit",f"SELECT count(*) FROM audit_events WHERE order_id='{order}' AND event_type='order.completed.v1'")=="1"
    print("LULUS binding hilang + audit wildcard, perbaikan, replay terarah dua kali, sink satu pesan")
    raw=sql("order",f"SELECT body::text FROM outbox WHERE body->>'subject'='{order}' AND routing='order.completed.v1'")
    terminal=json.loads(raw)
    def redrive(*args):
        invocation=["node","apps/node/src/redrive.ts","--to","notification","--id",terminal["id"],*args]
        env=os.environ|{"AMQP_REDRIVE_URL":os.environ["AMQP_URL"],"LAB_REDRIVE_TARGET":"notification"}
        lines=subprocess.check_output(invocation,env=env,text=True).splitlines()
        return json.loads(lines[-1])
    for _ in range(2):
        publish("commerce.notification.control","dead",raw,terminal["id"],order)
        wait_until(lambda:broker("/queues/commerce/commerce.notification.dead.v1")["messages"]>0)
        assert redrive()["matched"]==1
        result=redrive("--apply","--operator","local-test","--reason","controlled replay")
        assert result["matched"]==1,result
        wait_until(lambda:broker("/queues/commerce/commerce.notification.dead.v1")["messages"]==0)
    assert sql("notification",f"SELECT count(*) FROM test_inbox WHERE order_id='{order}'")=="1"
    print("LULUS CLI redrive: dry-run dan confirm dua kali, sink tetap satu")
    bad,subject=str(uuid.uuid4()),str(uuid.uuid4())
    publish("commerce.inventory.control","deliver","{invalid",bad,subject)
    wait_until(lambda:broker("/queues/commerce/commerce.inventory.dead.v1")["messages"]>=1)
    assert sql("inventory",f"SELECT count(*) FROM inbox WHERE event_id='{bad}'")=="0"
    with urllib.request.urlopen(os.environ["LAB_RABBIT_METRICS"],timeout=5) as response: metrics=response.read().decode()
    for metric in ("rabbitmq_queue_messages_ready","rabbitmq_queue_messages_unacked","rabbitmq_disk_space_available_bytes","rabbitmq_process_resident_memory_bytes"):
        assert metric in metrics,metric
    print("LULUS poison payload → DLQ inventory, sampel metrik broker aktual")
    dlq="/queues/commerce/commerce.inventory.dead.v1"
    route="/bindings/commerce/e/commerce.inventory.control/q/commerce.inventory.dead.v1"
    binding=next(row for row in broker(route) if row["routing_key"]=="dead")
    present=broker(dlq)["messages"]
    broker(route+"/"+urllib.parse.quote(binding["properties_key"],safe=""),method="DELETE")
    try:
        publish("commerce.inventory.control","deliver","{invalid",str(uuid.uuid4()),subject)
        time.sleep(4)
        assert broker(dlq)["messages"]==present
    finally:
        broker(route,{"routing_key":"dead","arguments":{}})
    wait_until(lambda:broker(dlq)["messages"]>present,seconds=45)
    print("LULUS DLX tanpa binding menahan poison hingga tujuan dipulihkan")
    captured=json.loads(sql("payment",f"SELECT body::text FROM outbox WHERE routing='payment.captured.v1' AND body->>'subject'='{order}'"))
    captured["type"]="payment.declined.v1"
    captured["id"]=str(uuid.uuid4())
    publish("commerce.order.control","deliver",json.dumps(captured),captured["id"],order)
    wait_until(lambda:sql("order",f"SELECT count(*) FROM order_conflicts WHERE event_id='{captured['id']}'")=="1")
    assert wait(owner,order,"COMPLETED")["status"]=="COMPLETED"
    print("LULUS konflik terminal: fakta berlawanan dikarantina tanpa mengubah COMPLETED")
if __name__=="__main__":main()
