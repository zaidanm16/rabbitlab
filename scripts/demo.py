#!/usr/bin/env python3
"""Checkout demo through the same-origin API at an explicit private base URL."""
import argparse
import http.cookiejar
import json
import os
import ssl
import time
import urllib.error
import urllib.request
import uuid

def main():
    parser=argparse.ArgumentParser()
    parser.add_argument("--url",default=os.getenv("LAB_URL","http://127.0.0.1:54173"))
    parser.add_argument("--sku",default="KEI-75")
    parser.add_argument("--quantity",type=int,default=2)
    parser.add_argument("--order")
    parser.add_argument("--mode",choices=("decline","slow","unavailable","drop","notification-delay"))
    parser.add_argument("--demo-account",type=int,choices=(1,2))
    args=parser.parse_args()
    if args.url not in ("http://127.0.0.1:54173","https://lab.jai-dev.work:18443"):raise SystemExit("Endpoint harus RabbitLab privat")
    trust=ssl.create_default_context()
    if os.getenv("LAB_CA_CERT"):trust.load_verify_locations(cafile=os.getenv("LAB_CA_CERT"))
    opener=urllib.request.build_opener(urllib.request.ProxyHandler({}),urllib.request.HTTPSHandler(context=trust),
            urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar()))
    operator=os.getenv("OPERATOR_TOKEN")
    def req(path,body=None,key=None):
        headers={"Origin":args.url}
        if body is not None:headers["Content-Type"]="application/json"
        if key:headers["Idempotency-Key"]=key
        if operator:headers["Authorization"]="Bearer "+operator
        call=urllib.request.Request(args.url+"/api/v1"+path,
              data=json.dumps(body).encode() if body is not None else None,headers=headers)
        try:
            with opener.open(call,timeout=10) as response:
                return response.status,dict(response.headers),json.load(response)
        except urllib.error.HTTPError as error:
            return error.code,{},json.loads(error.read())
    if (args.mode or args.demo_account) and not operator:raise SystemExit("Baca OPERATOR_TOKEN secara lokal sebelum menjalankan mode operator")
    status,_,_=req("/session",{"demo":args.demo_account} if args.demo_account else {})
    if status!=200:raise SystemExit(f"Sesi gagal HTTP {status}")
    order=args.order
    if order is None:
        _,_,catalog=req("/catalog")
        product=next((item for item in catalog if item["sku"]==args.sku),None)
        if product is None:raise SystemExit("SKU tidak ditemukan")
        print(json.dumps({"catalog":product},ensure_ascii=False))
        key=str(uuid.uuid4())
        items=[{"sku":args.sku,"quantity":args.quantity}]
        body={"items":items,**({"mode":args.mode} if args.mode else {})}
        status,headers,result=req("/orders",body,key)
        if status!=202:raise SystemExit(f"Checkout HTTP {status}: {result}")
        order=result["id"]
        print("Pertama",status,headers.get("location",headers.get("Location")),result,flush=True)
        code,_,repeated=req("/orders",body,key)
        if code!=202 or repeated!=result:raise SystemExit("Idempotency replay tidak cocok")
        print("Ulang",code,repeated,flush=True)
        conflict={**body,"items":[{"sku":args.sku,"quantity":1 if args.quantity!=1 else 2}]}
        code,_,changed=req("/orders",conflict,key)
        if code!=409:raise SystemExit("Payload konflik tidak ditolak")
        print("Konflik",code,changed,flush=True)
    end=time.monotonic()+75
    previous=None
    while time.monotonic()<end:
        code,_,result=req("/orders/"+order)
        if code!=200:raise SystemExit(f"Detail HTTP {code}: {result}")
        facts=[e["event_type"] for e in result["history"]]
        state=(result["status"],result["notification"],facts)
        if state!=previous:
            print(json.dumps({"order":order,"status":state[0],"notification":state[1],"event_types":state[2],"total":result["total"]}),flush=True)
        previous=state
        if result["status"] in ("COMPLETED","CANCELLED") and result["notification"]=="DELIVERED":
            print(json.dumps({"inbox":req("/orders/"+order+"/inbox")[2]},ensure_ascii=False))
            return
        time.sleep(1)
    raise SystemExit(f"Deadline demo. Lanjutkan dengan akun demo yang sama dan --order {order}")
if __name__=="__main__":main()
