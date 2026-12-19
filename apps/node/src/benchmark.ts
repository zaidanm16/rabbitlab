import {readFileSync} from 'node:fs';
import {performance} from 'node:perf_hooks';
import amqp from 'amqplib';
import {decode} from './event.ts';
import {required} from './config.ts';

const total=Number(required('LAB_BENCH_COUNT'));
const warmup=100;
const conn=await amqp.connect(required('LAB_BENCH_URL'),{
  ca:[readFileSync(required('AMQP_CA_FILE'))],servername:process.env.AMQP_SERVER_NAME,timeout:5000
});
conn.on('error',()=>undefined);
const channel=await conn.createChannel();
await channel.prefetch(1);
const timings:number[]=[];
const seen=new Set<string>();
let duplicates=0;
let count=0;
let started=0;
let tag="";
await new Promise<void>((resolve,reject)=>{
  void channel.consume(required('LAB_BENCH_QUEUE'),delivery=>{
    if(!delivery){reject(new Error('benchmark consumer cancelled'));return;}
    try {
      if(count===warmup)started=performance.now();
      const from=performance.now();
      const event=decode(delivery.content);
      if(seen.has(event.id))duplicates++;
      seen.add(event.id);
      channel.ack(delivery);
      if(count>=warmup)timings.push((performance.now()-from)*1000);
      count++;
      if(count===total)resolve();
    }catch(error){reject(error);}
  },{noAck:false}).then(result=>{tag=result.consumerTag;}).catch(reject);
});
const seconds=(performance.now()-started)/1000;
timings.sort((a,b)=>a-b);
console.log(JSON.stringify({language:'node',duplicates,count:timings.length,seconds,
  p50:timings[Math.floor(timings.length*.5)],p95:timings[Math.floor(timings.length*.95)],p99:timings[Math.floor(timings.length*.99)]}));
await channel.cancel(tag);
await channel.close();
await conn.close();
