#!/usr/bin/env python3
"""Round-trip six databases into an isolated set with workers still pointed at source."""
import hashlib
import os
from pathlib import Path
import subprocess
import tempfile
import time
from integration import sql

checks={
 "order":"SELECT id,status,total,notification FROM orders ORDER BY id",
 "inventory":"SELECT sku,on_hand,reserved FROM stock ORDER BY sku",
 "payment":"SELECT order_id,reference,amount,status FROM intents ORDER BY order_id",
 "provider":"SELECT reference,amount,status FROM provider_results ORDER BY reference",
 "notification":"SELECT order_id,kind,message FROM test_inbox ORDER BY order_id,kind",
 "audit":"SELECT source,event_id,order_id,event_type FROM audit_events ORDER BY sequence",
}
def main():
    container=os.environ["LAB_PG_CONTAINER"]
    started=time.monotonic()
    source={name:sql(name,check) for name,check in checks.items()}
    with tempfile.TemporaryDirectory(prefix="rabbitlab-restore-") as folder:
        for name,check in checks.items():
            archive=Path(folder)/f"{name}.dump"
            with archive.open("wb") as stream:
                subprocess.run(["docker","exec",container,"pg_dump","-U","lab","-d",name,"-Fc"],stdout=stream,check=True)
            digest=hashlib.sha256(archive.read_bytes()).digest()
            restored="restore_"+name
            subprocess.run(["docker","exec",container,"createdb","-U","lab",restored],check=True)
            with archive.open("rb") as stream:
                subprocess.run(["docker","exec","-i",container,"pg_restore","-U","lab","-d",restored,"--single-transaction","--exit-on-error"],stdin=stream,check=True)
            assert hashlib.sha256(archive.read_bytes()).digest()==digest
            assert sql(restored,check)==source[name],name
    print(f"LULUS backup/restore 6 database lokal, data pembanding cocok, durasi {time.monotonic()-started:.2f} detik")
if __name__=="__main__":main()
