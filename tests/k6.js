import http from 'k6/http';
import {check} from 'k6';
import exec from 'k6/execution';
const base=__ENV.LAB_URL || 'https://lab.jai-dev.work:18443';
if (!/^https:\/\/lab\.jai-dev\.work:18443$|^http:\/\/127\.0\.0\.1:54173$/.test(base))
  throw new Error('LAB_URL must be the private RabbitLab endpoint');
const requested=Number(__ENV.LAB_RATE||2);
if (!Number.isInteger(requested)||requested<1||requested>10)throw new Error('LAB_RATE must be between 1 and 10');
export const options={
  scenarios:{checkout:{executor:'ramping-arrival-rate',timeUnit:'1s',startRate:1,preAllocatedVUs:5,maxVUs:12,
    stages:[{target:1,duration:'10s'},{target:requested,duration:'30s'},{target:0,duration:'10s'}]}},
  thresholds:{http_req_failed:['rate<0.02'],http_req_duration:['p(95)<1500']}
};
export default function(){
  const session=http.post(base+'/api/v1/session','{}',{headers:{Origin:base,'Content-Type':'application/json'},timeout:'8s'});
  check(session,{'session 200':r=>r.status===200});
  const key=`k6-${__ENV.LAB_RUN_ID||Date.now()}-${exec.scenario.iterationInTest}`;
  const res=http.post(base+'/api/v1/orders',JSON.stringify({items:[{sku:'LOOP-STUDIO',quantity:1}]}),
    {headers:{Origin:base,'Content-Type':'application/json','Idempotency-Key':key},timeout:'8s'});
  check(res,{'order accepted':r=>r.status===202,'has location':r=>!!r.headers.Location});
}
