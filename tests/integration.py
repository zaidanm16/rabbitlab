#!/usr/bin/env python3
"""Functional API integration and PostgreSQL invariants for the disposable local profile."""
import concurrent.futures
import http.cookiejar
import json
import os
import subprocess
import time
import urllib.error
import urllib.request
import uuid

BASE = os.environ["LAB_URL"]
OPERATOR = os.environ["OPERATOR_TOKEN"]

def client(demo=None):
    opener=urllib.request.build_opener(urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar()))
    status,_=request(opener,"/session",{"demo":demo} if demo else {},operator=bool(demo))
    assert status==200,status
    return opener

def request(opener,path,body=None,key=None,operator=False):
    headers={"Origin":BASE}
    if operator: headers["Authorization"]="Bearer "+OPERATOR
    if key: headers["Idempotency-Key"]=key
    data=None
    if body is not None: data=json.dumps(body).encode();headers["Content-Type"]="application/json"
    req=urllib.request.Request(BASE+"/api/v1"+path,data=data,headers=headers)
    try:
        with opener.open(req,timeout=10) as res: return res.status,json.load(res)
    except urllib.error.HTTPError as error: return error.code,error.read().decode()

def checkout(opener,items,mode=None,key=None):
    body={"items":[{"sku":sku,"quantity":count} for sku,count in items]}
    if mode: body["mode"]=mode
    result=request(opener,"/orders",body,key or str(uuid.uuid4()),operator=bool(mode))
    assert result[0]==202,result
    return result[1]["id"],body

def wait(opener,order,status,notification=None,deadline=50):
    end=time.monotonic()+deadline
    while time.monotonic()<end:
        code,body=request(opener,"/orders/"+order)
        assert code==200,(code,body)
        if body["status"]==status and (notification is None or body["notification"]==notification): return body
        time.sleep(.3)
    raise AssertionError((order,status,body))

def sql(db,statement):
    container=os.getenv("LAB_PG_CONTAINER")
    if not container: raise RuntimeError("SQL checks require disposable container")
    return subprocess.check_output(["docker","exec",container,"psql","-XAt","-U","lab","-d",db,"-c",statement],text=True).strip()

def stock(sku):
    return sql("inventory",f"SELECT on_hand||'/'||reserved FROM stock WHERE sku='{sku}'")

def main():
    a,b=client(1),client(2)
    assert request(urllib.request.build_opener(),"/orders")[0]==401
    assert stock("KEI-75")=="10/0"
    decline,_=checkout(a,[("KEI-75",2)],"decline")
    failed=wait(a,decline,"CANCELLED","DELIVERED")
    assert failed["reason"]=="decline" and stock("KEI-75")=="10/0"
    assert {"payment.declined.v1","inventory.released.v1","order.cancelled.v1"} <= {row["event_type"] for row in failed["history"]}
    assert sql("provider",f"SELECT status FROM provider_results WHERE reference='{decline}'")=="declined"
    print("LULUS decline: stok 10 → 10, sink idempoten")
    key=str(uuid.uuid4())
    success,body=checkout(a,[("KEI-75",1),("KEI-75",1)],key=key)
    assert request(a,"/orders",{"items":[{"sku":"KEI-75","quantity":2}]},key)==(202,{"id":success})
    assert request(a,"/orders",{"items":[{"sku":"KEI-75","quantity":1}]},key)[0]==409
    assert request(b,"/orders/"+success)[0]==404
    blocked=str(uuid.uuid4())
    sql("order",f"""INSERT INTO outbox(id,exchange,routing,body,created_at,available_at)
         VALUES('{blocked}','lab.invalid','unused','{{}}',now()-interval '180 seconds',now()+interval '1 hour')""")
    try:
        assert request(a,"/orders",{"items":[{"sku":"KEI-75","quantity":1}]},str(uuid.uuid4()))[0]==503
        assert request(a,"/orders",{"items":[{"sku":"KEI-75","quantity":2}]},key)==(202,{"id":success})
    finally:
        sql("order",f"DELETE FROM outbox WHERE id='{blocked}'")
    print("LULUS batas admission: outbox tua menahan checkout baru, retry key lama tetap aktif")
    completed=wait(a,success,"COMPLETED","DELIVERED")
    assert stock("KEI-75")=="8/0" and completed["total"]==1598000
    assert sql("inventory",f"SELECT count(*) FROM stock_ledger WHERE order_id='{success}' AND operation='COMMITTED'")=="1"
    assert sql("provider",f"SELECT count(*) FROM provider_results WHERE reference='{success}' AND status='captured'")=="1"
    assert sql("notification",f"SELECT count(*) FROM test_inbox WHERE order_id='{success}'")=="1"
    assert len([e for e in completed["history"] if e["event_type"]=="order.completed.v1"])==1
    assert request(a,"/orders/"+success+"/inbox")[1][0]["message"]=="Pesanan selesai."
    print("LULUS success: stok 10 → 8, jumlah Rp1.598.000, 202 ulang, 409 konflik, 404 isolasi")
    drop,_=checkout(a,[("ORBIT-MINI",1)],"drop")
    wait(a,drop,"COMPLETED","DELIVERED")
    assert sql("provider",f"SELECT count(*) FROM provider_results WHERE reference='{drop}' AND status='captured'")=="1"
    assert sql("payment",f"SELECT attempts>=2 FROM intents WHERE order_id='{drop}'")=="t"
    print("LULUS response loss: rekonsiliasi GET menemukan satu pembayaran")
    before=stock("ORBIT-MINI")
    rejected,_=checkout(a,[("ORBIT-MINI",1),("LOOP-STUDIO",20)])
    failed=wait(a,rejected,"CANCELLED")
    assert failed["reason"]=="stock" and stock("ORBIT-MINI")==before
    assert sql("provider",f"SELECT count(*) FROM provider_results WHERE reference='{rejected}'")=="0"
    print("LULUS multi-SKU: stok yang cukup tidak ikut tertahan")
    sql("inventory","UPDATE stock SET on_hand=1 WHERE sku='LOOP-STUDIO' AND reserved=0")
    with concurrent.futures.ThreadPoolExecutor(max_workers=10) as pool:
        orders=list(pool.map(lambda _:checkout(client(),[("LOOP-STUDIO",1)]),range(20)))
    ids=",".join("'"+order[0]+"'" for order in orders)
    end=time.monotonic()+45
    while time.monotonic()<end:
        count=sql("order",f"SELECT count(*) FROM orders WHERE id IN ({ids}) AND status IN ('COMPLETED','CANCELLED')")
        if count=="20": break
        time.sleep(.5)
    assert count=="20",count
    assert sql("order",f"SELECT count(*) FROM orders WHERE id IN ({ids}) AND status='COMPLETED'")=="1"
    assert sql("provider",f"SELECT count(*) FROM provider_results WHERE reference IN ({ids})")=="1"
    assert stock("LOOP-STUDIO")=="0/0"
    print("LULUS last item: 20 checkout, satu sukses, 0/0 tersisa")
    if os.getenv("LAB_AUDIT_URL"):
        req=urllib.request.Request(os.environ["LAB_AUDIT_URL"]+"?order="+success,headers={"Authorization":"Bearer "+OPERATOR})
        with urllib.request.urlopen(req) as result:
            events=json.load(result)["items"]
            assert {"order.created.v1","payment.captured.v1","inventory.committed.v1","order.completed.v1"} <= {row["event_type"] for row in events}
        print("LULUS audit: event bisnis ditemukan dengan satu ID")
if __name__=="__main__": main()
