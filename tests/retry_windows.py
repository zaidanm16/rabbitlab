#!/usr/bin/env python3
"""Exercise all three retry TTLs on a disposable dataset using a temporary SQL lock."""
import os
import subprocess
import time
from integration import client,checkout,wait,sql

def main():
    db=os.environ["LAB_PG_CONTAINER"]
    # The worker's lock_timeout is 2 seconds. Only Inventory's stock table is locked.
    blocker=subprocess.Popen(["docker","exec",db,"psql","-X","-U","lab","-d","inventory","-c",
        "BEGIN; LOCK TABLE stock IN ACCESS EXCLUSIVE MODE; SELECT pg_sleep(105); COMMIT;"],stdout=subprocess.DEVNULL)
    try:
        end=time.monotonic()+5
        while time.monotonic()<end:
            lock=sql("inventory","SELECT count(*) FROM pg_locks WHERE relation='stock'::regclass AND mode='AccessExclusiveLock' AND granted")
            if lock=="1":break
            time.sleep(.1)
        assert lock=="1","SQL lock not acquired"
        owner=client(1)
        order,_=checkout(owner,[("ORBIT-MINI",1)])
        result=wait(owner,order,"COMPLETED","DELIVERED",deadline=205)
        assert result["status"]=="COMPLETED"
        # Join by the causation of the inventory.reserved event to isolate this delivery.
        checkpoints=sql("inventory",f"""WITH cause AS (
          SELECT (body->>'causationid')::uuid id FROM outbox WHERE routing='inventory.reserved.v1' AND body->>'subject'='{order}'
        ), stages AS (
          SELECT attempt,created_at FROM retry_handoff JOIN cause ON event_id=cause.id WHERE consumer='inventory'
          UNION ALL SELECT 3,processed_at FROM inbox JOIN cause ON event_id=cause.id WHERE consumer='inventory'
        ), deltas AS (SELECT attempt,extract(epoch FROM created_at-lag(created_at) OVER(ORDER BY attempt)) seconds FROM stages)
        SELECT attempt,round(seconds,2) FROM deltas WHERE seconds IS NOT NULL ORDER BY attempt""")
        elapsed=[float(row.split("|")[1]) for row in checkpoints.splitlines()]
        assert len(elapsed)==3 and 5<=elapsed[0]<18 and 30<=elapsed[1]<45 and 120<=elapsed[2]<138,elapsed
        print(f"LULUS retry TTL 5/30/120 detik, selisih teramati {elapsed}, tanpa broadcast ulang",flush=True)
    finally:
        blocker.terminate()
        blocker.wait(timeout=10)
if __name__=="__main__":main()
