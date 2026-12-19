#!/usr/bin/env python3
"""Validate rendered lab CRs against the exact upstream package CRD schemas."""
import copy
import subprocess
from pathlib import Path

import jsonschema
import yaml

ROOT=Path(__file__).resolve().parents[1]
PACKAGE_DIR=ROOT/".versions/rendered"
def documents(path): return list(filter(None,yaml.safe_load_all(path.read_text())))
def tighten(value):
    if isinstance(value,dict):
        if value.get("x-kubernetes-int-or-string"):
            value.pop("type",None)
            value.setdefault("anyOf",[{"type":"integer"},{"type":"string"}])
        if value.get("nullable") and isinstance(value.get("type"),str):
            value["type"]=[value["type"],"null"]
        if "properties" in value and not value.get("x-kubernetes-preserve-unknown-fields"):
            value.setdefault("additionalProperties",False)
        for key,child in list(value.items()):
            if key not in ("example","default","enum"):
                tighten(child)
    elif isinstance(value,list):
        for item in value:tighten(item)

def main():
    if not PACKAGE_DIR.exists():raise SystemExit("Jalankan task render-platform terlebih dahulu")
    schemas={}
    for path in PACKAGE_DIR.glob("*.yaml"):
        for doc in documents(path):
            if doc.get("kind")!="CustomResourceDefinition":continue
            definition=doc["spec"]
            for v in definition["versions"]:
                if not v["served"]:continue
                schema=copy.deepcopy(v["schema"]["openAPIV3Schema"])
                schema["properties"]["metadata"]={"type":"object"}
                tighten(schema)
                schemas[(definition["group"]+"/"+v["name"],definition["names"]["kind"])]=schema
    errors=[]
    count=0
    for directory in (ROOT/"platform/lke").iterdir():
        if not directory.is_dir():continue
        text=subprocess.check_output(["kubectl","kustomize",directory],text=True)
        for doc in filter(None,yaml.safe_load_all(text)):
            key=doc["apiVersion"],doc["kind"]
            if key not in schemas:
                if key[0] not in ("v1","apps/v1","batch/v1","networking.k8s.io/v1","policy/v1"):
                    errors.append(f"Schema missing: {key}")
                continue
            count+=1
            for error in jsonschema.Draft7Validator(schemas[key]).iter_errors(doc):
                errors.append(f"{key[1]}/{doc['metadata']['name']} {error.json_path}: {error.message[:240]}")
    if errors:raise SystemExit("\n".join(errors))
    print(f"LULUS {count} RabbitLab CRs against pinned CRD schemas (server CEL/admission excluded)")
if __name__=="__main__":main()
