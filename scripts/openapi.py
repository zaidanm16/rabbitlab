#!/usr/bin/env python3
"""Generate the OpenAPI snapshot of the public contract."""
import json
from pathlib import Path

UUID={"type":"string","format":"uuid"}
DATE={"type":"string","format":"date-time"}
MONEY={"type":"integer","minimum":1,"maximum":10_000_000_000}
STATUS={"type":"string","enum":["RECEIVED","RESERVED","PAYMENT_REVIEW","COMPENSATING","COMPLETED","CANCELLED"]}
ITEM={"type":"object","additionalProperties":False,"required":["sku","quantity"],"properties":{
 "sku":{"type":"string","pattern":"^[A-Z0-9-]{1,32}$"},"quantity":{"type":"integer","minimum":1,"maximum":20}}}

def response(schema=None,description="Respons JSON"):
 return {"description":description,**({"content":{"application/json":{"schema":schema}}} if schema is not None else {})}
def error(code):return response({"type":"object","required":["code"],"properties":{"code":{"type":"string"}}},code)
def ref(schema):return {"$ref":"#/components/schemas/"+schema}
def obj(fields,required=None):return {"type":"object","required":list(fields) if required is None else required,"properties":fields}
def array(items):return {"type":"array","items":items}
def body(schema):return {"required":True,"content":{"application/json":{"schema":schema}}}
def param(name,target,schema,required=False):return {"name":name,"in":target,"required":required,"schema":schema}

summary=obj({"id":UUID,"status":STATUS,"updated_at":DATE,"total":MONEY})
detail=obj({**summary["properties"],"reason":{"enum":[None,"stock","decline"]},"notification":{"enum":["PENDING","DELAYED","DELIVERED"]},"created_at":DATE,
 "lines":array(obj({**ITEM["properties"],"name":{"type":"string"},"unit_price":MONEY})),
 "history":array(obj({"event_type":{"type":"string"},"source":{"type":"string"},"occurred_at":DATE,"received_at":DATE,"delivery_attempt":{"type":"integer","minimum":1,"maximum":4}}))})
product=obj({"sku":ITEM["properties"]["sku"],"name":{"type":"string"},"category":{"type":"string"},"description":{"type":"string"},
 "price":MONEY,"available":{"type":["integer","null"],"minimum":0}})
order_id=param("id","path",UUID,True)
own=[{"session":[]}]
both=[{"session":[],"operator":[]}]
origin=param("Origin","header",{"type":"string"},True)
required_errors={"401":error("SESSION_REQUIRED"),"404":error("ORDER_NOT_FOUND"),"503":error("TEMPORARILY_UNAVAILABLE")}
data={
 "openapi":"3.1.0","info":{"title":"RabbitLab Order API","version":"1.0.0"},
 "servers":[{"url":"https://lab.jai-dev.work:18443/api/v1"},{"url":"http://127.0.0.1:54173/api/v1"}],
 "paths":{
  "/session":{"post":{"operationId":"createSession","parameters":[origin],"requestBody":body(obj({"demo":{"type":"integer","enum":[1,2]}},[])),
   "description":"Akun demo tetap hanya untuk operator. Sesi pelanggan acak dan cookie HttpOnly.",
   "responses":{"200":response(obj({"session":UUID})),"403":error("ORIGIN_DENIED atau OPERATOR_REQUIRED")}}},
  "/catalog":{"get":{"operationId":"catalog","responses":{"200":response(array(ref("Product")), "Ketersediaan indikatif; null saat inventory tidak merespons.")}}},
  "/orders":{
   "post":{"operationId":"createOrder","security":own+both,
    "parameters":[origin,param("Idempotency-Key","header",{"type":"string","pattern":"^[a-zA-Z0-9._-]{8,128}$"},True)],
    "requestBody":body({"type":"object","additionalProperties":False,"required":["items"],"properties":{
       "items":{"type":"array","minItems":1,"maxItems":20,"items":ITEM},
       "mode":{"enum":["success","decline","slow","unavailable","drop","notification-delay"],"description":"Nilai selain success hanya untuk operator."}}}),
    "responses":{"202":{**response(obj({"id":UUID}),"Pesanan tersimpan"),"headers":{"Location":{"schema":{"type":"string"}}}},
      "400":error("REQUEST_INVALID"),"401":error("SESSION_REQUIRED"),"403":error("OPERATOR_REQUIRED"),"409":error("IDEMPOTENCY_CONFLICT"),
      "429":response(description="Rate limit Kong"),"503":error("TEMPORARILY_UNAVAILABLE atau CHECKOUT_PAUSED")}},
   "get":{"operationId":"listOrders","security":own,"parameters":[param("id","query",{"type":"string"}),param("status","query",STATUS),param("before","query",UUID)],
    "responses":{"200":response(obj({"items":array(ref("OrderSummary")),"next":{"type":["string","null"],"format":"uuid"}})),"400":error("FILTER_INVALID"),"401":error("SESSION_REQUIRED")}}},
  "/orders/{id}":{"get":{"operationId":"getOrder","security":own,"parameters":[order_id,param("If-None-Match","header",{"type":"string"})],
     "responses":{"200":{**response(ref("Order")),"headers":{"ETag":{"schema":{"type":"string"}}}},"304":response(description="Versi detail sama"),**required_errors}}},
  "/orders/{id}/inbox":{"get":{"operationId":"getTestInbox","security":own,"parameters":[order_id],
     "responses":{"200":response(array(obj({"message":{"type":"string"},"delivered_at":DATE}))),**required_errors}}},
 },
 "components":{"schemas":{"OrderSummary":summary,"Order":detail,"Product":product},
 "securitySchemes":{"session":{"type":"apiKey","in":"cookie","name":"__Host-rabbitlab"},"operator":{"type":"http","scheme":"bearer"}}}
}
target=Path(__file__).resolve().parents[1]/"contracts/openapi.json"
target.write_text(json.dumps(data,indent=2,ensure_ascii=False)+"\n")
