import {randomUUID} from 'node:crypto';
import {parseArgs} from 'node:util';
import {readFileSync} from 'node:fs';
import {setTimeout as delay} from 'node:timers/promises';
import amqp from 'amqplib';
import type {GetMessage} from 'amqplib';
import {readJSON,required} from './config.ts';
import {decode} from './event.ts';

const {values} = parseArgs({options:{to:{type:'string'},id:{type:'string'},limit:{type:'string',default:'1'},
  scan:{type:'string',default:'25'},reason:{type:'string'},operator:{type:'string'},apply:{type:'boolean',default:false}}});
const target = values.to??'';
const filter = values.id??'';
const limit = Number(values.limit), scan = Number(values.scan);
if (!Object.hasOwn(readJSON('topology.json').subscriptions,target) ||
    !/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(filter) ||
    !Number.isInteger(limit)||limit<1||limit>10||!Number.isInteger(scan)||scan<limit||scan>100 ||
    (values.apply&&(!values.reason?.trim()||!values.operator?.trim()||required('LAB_REDRIVE_TARGET')!==target))) {
  throw new Error('Gunakan --to SUBSCRIBER --id UUID [--limit 1 --scan 25]; apply memerlukan --reason, --operator dan LAB_REDRIVE_TARGET.');
}
const url = new URL(required('AMQP_REDRIVE_URL'));
if (url.protocol !== 'amqps:' || url.pathname !== '/commerce') throw new Error('AMQPS dan vhost commerce diperlukan');
const connection = await amqp.connect(url.toString(),{timeout:5000,servername:process.env.AMQP_SERVER_NAME,ca:[readFileSync(required('AMQP_CA_FILE'))]});
connection.on('error',()=>undefined);
const readChannel = await connection.createChannel();
const writeChannel = await connection.createConfirmChannel();
readChannel.on('error',()=>undefined);
writeChannel.on('error',()=>undefined);
const pending:GetMessage[]=[];
let matched=0;
try {
  for(let index=0;index<scan&&matched<limit;index++){
    const delivery=await readChannel.get(`commerce.${target}.dead.v1`,{noAck:false});
    if(!delivery)break;
    pending.push(delivery);
    let message;
    try{message=decode(delivery.content);}
    catch{continue;}
    if(message.id!==filter&&message.subject!==filter)continue;
    const bindings:string[]=readJSON('topology.json').subscriptions[target];
    if(!bindings.includes('#')&&!bindings.includes(message.type))continue;
    matched++;
    if(values.apply){
      let returned=false;
      const onReturn=()=>{returned=true;};
      writeChannel.once('return',onReturn);
      let timer:NodeJS.Timeout|undefined;
      try{
        await new Promise<void>((resolve,reject)=>{
          timer=setTimeout(()=>reject(new Error('confirm timeout')),5000);
          writeChannel.publish(`commerce.${target}.control`,'deliver',delivery.content,{
            persistent:true,mandatory:true,contentType:'application/cloudevents+json',messageId:message.id,
            correlationId:message.subject,type:message.type,headers:{attempt:0,cycle:randomUUID(),redrive_reason:values.reason?.slice(0,256),
              redrive_operator:values.operator?.slice(0,80),...(message.traceparent?{traceparent:message.traceparent}:{}),
              ...(message.causationid?{causationid:message.causationid}:{})}
          },error=>error?reject(error):returned?reject(new Error('unroutable')):resolve());
        });
      }finally{clearTimeout(timer);writeChannel.off('return',onReturn);}
      readChannel.ack(delivery);
      pending.pop();
      await delay(1000);
    }
    console.log(JSON.stringify({event_id:message.id,order_id:message.subject,target,operator:values.operator,reason:values.reason,
      result:values.apply?'confirmed':'matched-dry-run'}));
  }
}finally{
  for(const message of pending)readChannel.nack(message,false,true);
  await readChannel.checkQueue(`commerce.${target}.dead.v1`).catch(()=>undefined);
  await connection.close().catch(()=>undefined);
}
console.log(JSON.stringify({matched,target,apply:values.apply}));
