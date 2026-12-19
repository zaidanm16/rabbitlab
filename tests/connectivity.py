#!/usr/bin/env python3
"""Fault recovery on containers created by scripts/local.py only."""
import os
import re
import subprocess
import time
from integration import checkout,client,request,sql,wait

def command(*args):
    return subprocess.check_output(["docker",*args],text=True).strip()

def checked_container(env,suffix):
    name=os.environ[env]
    if not re.fullmatch(r"rabbitlab-[a-z0-9_-]+-"+suffix,name):raise SystemExit("Invalid disposable container name")
    label=command("inspect","--format",'{{index .Config.Labels "rabbitlab.run"}}',name)
    if label!=name.rsplit("-",1)[0]:raise SystemExit("Container label does not match run")
    return name

def main():
    broker=checked_container("LAB_AMQP_CONTAINER","broker")
    db=checked_container("LAB_PG_CONTAINER","db")
    owner=client(1)
    command("pause",broker)
    try:
        order,_=checkout(owner,[("ORBIT-MINI",1)])
        assert sql("order",f"SELECT sent_at IS NULL FROM outbox WHERE routing='order.created.v1' AND body->>'subject'='{order}'")=="t"
    finally:command("unpause",broker)
    wait(owner,order,"COMPLETED","DELIVERED")
    print("LULUS broker tidak tersedia: API 202, outbox tersimpan, lalu selesai setelah broker pulih",flush=True)
    command("exec",broker,"rabbitmqctl","close_all_connections","-p","commerce","integration reconnect")
    again,_=checkout(owner,[("ORBIT-MINI",1)])
    wait(owner,again,"COMPLETED","DELIVERED")
    print("LULUS pemutusan koneksi AMQP: ketiga client kembali memproses pesanan",flush=True)
    command("pause",db)
    try:
        try:
            code,_=request(owner,"/orders/"+again)
            assert code>=500,code
        except (TimeoutError,ConnectionError):
            pass
    finally:command("unpause",db)
    wait(owner,again,"COMPLETED","DELIVERED")
    final,_=checkout(owner,[("ORBIT-MINI",1)])
    wait(owner,final,"COMPLETED","DELIVERED")
    print("LULUS database tidak tersedia: detail gagal sementara, lalu pulih dan checkout baru selesai",flush=True)

if __name__=="__main__":main()
