import {readFileSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import {spawn} from 'node:child_process';
import amqp from '../apps/node/node_modules/amqplib/channel_api.js';

const input=JSON.parse(readFileSync(new URL('../contracts/fixtures/order-created.json',import.meta.url),'utf8'));
input.data.benchPadding='x'.repeat(1024-Buffer.byteLength(JSON.stringify({ ...input, data:{ ...input.data, benchPadding:'' }})));
const data=Buffer.from(JSON.stringify(input));
if(data.length!==1024)throw new Error('Expected 1 KiB fixture');
const count=Number(process.env.LAB_BENCH_COUNT??'1100');
const url=process.env.LAB_BENCH_URL;
if(!url?.startsWith('amqps://')||!Number.isInteger(count)||count<=100||count>5000)throw new Error('Invalid local benchmark configuration');
const socket=await amqp.connect(url,{ca:[readFileSync(process.env.AMQP_CA_FILE)],servername:process.env.AMQP_SERVER_NAME,timeout:5000});
socket.on('error',()=>undefined);
const channel=await socket.createConfirmChannel();
const runs=[
 ['node','apps/node/src/benchmark.ts'],
 [process.env.LAB_BENCH_GO],
 ['apps/payment/target/debug/rabbitlab-payment'],
];
try{
 for(const [index,command] of runs.entries()){
  const queue=`bench-${index}.v1`;
  await channel.assertQueue(queue,{durable:true,arguments:{'x-queue-type':'quorum'}});
  for(let sent=0;sent<count;sent+=20){
   for(let i=sent;i<Math.min(count,sent+20);i++){
    const id=randomUUID();
    channel.sendToQueue(queue,Buffer.from(data.toString().replace(input.id,id)),{persistent:true,mandatory:true,messageId:id});
   }
   await channel.waitForConfirms();
  }
  const [program,...args]=command;
  const result=await new Promise((resolve,reject)=>{
   const child=spawn('python3',['tests/measure_process.py',program,...args],{
    env:{...process.env,ROLE:'benchmark',AMQP_URL:url,LAB_BENCH_COUNT:String(count),LAB_BENCH_QUEUE:queue},stdio:['ignore','pipe','inherit']
   });
   const stop=setTimeout(()=>{child.kill('SIGTERM');reject(new Error('benchmark timed out'));},60000);
   let out='';
   child.stdout.on('data',part=>{out+=part;});
   child.on('error',reject);
   child.on('exit',code=>{
    clearTimeout(stop);
    if(code!==0){reject(new Error(`benchmark exit ${code}`));return;}
    const result=JSON.parse(out.trim().split('\n').at(-1));
    resolve({...result,throughput_per_second:Math.round(result.count/result.seconds),payload_bytes:1024,qos:1});
   });
  });
  const end=Date.now()+10000;
  let remaining=0;
  do{remaining=(await channel.checkQueue(queue)).messageCount;if(remaining)await new Promise(resolve=>setTimeout(resolve,200));}while(remaining&&Date.now()<end);
  if(remaining||result.duplicates!==0)throw new Error(JSON.stringify({language:result.language,remaining,duplicates:result.duplicates}));
  console.log(JSON.stringify({...result,drained:true}));

 }
}finally{await socket.close();}
