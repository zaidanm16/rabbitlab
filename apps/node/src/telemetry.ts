import {randomBytes} from 'node:crypto';

const endpoint = process.env.OTEL_EXPORTER_OTLP_ENDPOINT;
const pending: object[] = [];
const maxPending = 128;
const serviceName = process.env.ROLE || 'rabbitlab-node';
let sending = false;
if (endpoint) {
  const flush = setInterval(() => {
    if (sending || !pending.length) return;
    sending = true;
    const spans = pending.splice(0,32);
    void fetch(endpoint+'/v1/traces',{method:'POST',headers:{'content-type':'application/json'},signal:AbortSignal.timeout(2000),
      body:JSON.stringify({resourceSpans:[{resource:{attributes:[{key:'service.name',value:{stringValue:serviceName}}]},
        scopeSpans:[{scope:{name:'rabbitlab.node'},spans}]}]})})
      .catch(()=>undefined).finally(()=>{sending=false;});
  },1000);
  flush.unref();
}
export function startSpan(name:string, parent?:string, kind=1) {
  const traceId=parent?.slice(3,35) ?? randomBytes(16).toString('hex');
  const spanId=randomBytes(8).toString('hex');
  const start=Date.now();
  return {
    traceparent:`00-${traceId}-${spanId}-01`,
    end(fields:Record<string,string>,failed=false){
      if(!endpoint || pending.length>=maxPending)return;
      pending.push({traceId,spanId,...(parent?{parentSpanId:parent.slice(36,52)}:{}),name,kind,
        startTimeUnixNano:String(BigInt(start)*1000000n),endTimeUnixNano:String(BigInt(Date.now())*1000000n),
        attributes:Object.entries(fields).map(([key,stringValue])=>({key,value:{stringValue}})),status:{code:failed?2:1}});
    }
  };
}
