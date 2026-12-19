#!/usr/bin/env python3
"""Compare each binding against the contract independently of mandatory publish."""
import base64
import json
import os
import ssl
import urllib.request
from pathlib import Path
from topology import build

url=os.environ["RABBIT_MANAGEMENT_URL"].rstrip("/")
if not url.startswith("https://") and not url.startswith("http://127.0.0.1:"):
    raise SystemExit("Use HTTPS management or an isolated localhost broker")
credentials=base64.b64encode((os.environ["RABBIT_MANAGEMENT_USER"]+":"+os.environ["RABBIT_MANAGEMENT_PASSWORD"]).encode()).decode()
request=urllib.request.Request(url+"/api/bindings/commerce",headers={"Authorization":"Basic "+credentials})
context=ssl.create_default_context(cafile=os.environ.get("LAB_CA_CERT"))
with urllib.request.urlopen(request,timeout=8,context=context) as res:
    bindings=json.load(res)
actual={(x["source"],x["destination"],x["routing_key"]) for x in bindings if x["source"]}
expected=set(build()[2])
missing=expected-actual
unexpected=actual-expected
for item in sorted(missing):print("MISSING",*item)
for item in sorted(unexpected):print("UNEXPECTED",*item)
if missing or unexpected:raise SystemExit(1)
print("LULUS binding",len(actual))
