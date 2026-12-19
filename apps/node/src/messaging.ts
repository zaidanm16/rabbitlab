import {readFileSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import amqp from 'amqplib';
import type {ConfirmChannel, ConsumeMessage} from 'amqplib';
import type {Pool, PoolClient} from 'pg';
import {setTimeout as delay} from 'node:timers/promises';
import {decode, enqueue} from './event.ts';
import type {Event} from './event.ts';
import {readJSON, required, transaction} from './config.ts';
import {startSpan} from './telemetry.ts';

const subscriptions: Record<string,string[]> = readJSON('topology.json').subscriptions;
const exchange = 'commerce.events';
const prefetch = 1;
let stopping = false;
process.once('SIGTERM', () => { stopping = true; });
process.once('SIGINT', () => { stopping = true; });

function log(message: string, fields: Record<string, unknown> = {}) {
  console.log(JSON.stringify({message, ...fields}));
}
async function connect(publisher = false) {
  const uri = new URL(publisher ? process.env.AMQP_PUBLISH_URL || required('AMQP_URL') : required('AMQP_URL'));
  if (uri.protocol !== 'amqps:' && process.env.LAB_LOCAL !== '1') throw new Error('AMQPS required');
  uri.searchParams.set('heartbeat','15');
  const ca = process.env.AMQP_CA_FILE;
  const conn = await amqp.connect(uri.toString(), {timeout:5000, ...(process.env.AMQP_SERVER_NAME ? {servername:process.env.AMQP_SERVER_NAME} : {}), ...(ca ? {ca:[readFileSync(ca)]} : {})});
  conn.on('error', () => log('broker connection lost'));
  conn.on('blocked', () => log('broker connection blocked'));
  conn.on('unblocked', () => log('broker connection unblocked'));
  return conn;
}

type PublishRow = {id:string; exchange:string; routing:string; body:Event; headers:{attempt:number;cycle?:string}};
async function publish(channel: ConfirmChannel, row: PublishRow) {
  let returned = false;
  const onReturn = (message: ConsumeMessage) => {
    if (message.properties.headers?.outboxId === row.id) returned = true;
  };
  channel.on('return', onReturn);
  let timer: NodeJS.Timeout | undefined;
  try {
    await new Promise<void>((resolve, reject) => {
      timer = setTimeout(() => reject(new Error('confirm_timeout')), 5000);
      channel.publish(row.exchange,row.routing,Buffer.from(JSON.stringify(row.body)),{
        persistent:true, mandatory:true, contentType:'application/cloudevents+json',
        messageId:row.body.id, correlationId:row.body.subject, type:row.body.type,
        headers:{...row.headers,outboxId:row.id,...(row.body.causationid ? {causationid:row.body.causationid} : {}),
          ...(row.body.traceparent ? {traceparent:row.body.traceparent} : {}),...(row.body.tracestate ? {tracestate:row.body.tracestate} : {})}
      }, error => error ? reject(error) : returned ? reject(new Error('unroutable')) : resolve());
    });
  } finally { clearTimeout(timer); channel.off('return', onReturn); }
}

export async function relay(db: Pool) {
  while (!stopping) {
    let conn: Awaited<ReturnType<typeof connect>> | undefined;
    try {
      conn = await connect(true);
      const channel = await conn.createConfirmChannel();
      let closed = false;
      channel.on('error', () => log('publish channel error'));
      channel.on('close', () => { closed = true; });
      while (!stopping && !closed) {
        const lease = randomUUID();
        const {rows} = await db.query<PublishRow>(
          `WITH next AS (
             SELECT id FROM outbox WHERE sent_at IS NULL AND available_at<=now()
               AND (lease_until IS NULL OR lease_until<now())
             ORDER BY available_at,created_at LIMIT 1 FOR UPDATE SKIP LOCKED
           ) UPDATE outbox SET lease_until=now()+interval '20 seconds',lease_token=$1,attempts=attempts+1
             FROM next WHERE outbox.id=next.id RETURNING outbox.*`,[lease]);
        if (!rows.length) { await delay(250); continue; }
        const row = rows[0];
        try {
          await publish(channel,row);
          if (process.env.LAB_EXIT_AFTER_PUBLISH && process.env.LAB_EXIT_AFTER_PUBLISH === process.env.ROLE) process.exit(74);
          await db.query('UPDATE outbox SET sent_at=clock_timestamp() WHERE id=$1 AND lease_token=$2',[row.id,lease]);
          log('event published',{order_id:row.body.subject,event_id:row.body.id,type:row.body.type,traceparent:row.body.traceparent});
        } catch (error) {
          await db.query(`UPDATE outbox SET lease_until=NULL,lease_token=NULL,
            available_at=now()+(LEAST(60,power(2,LEAST(attempts,6)))+random())*interval '1 second'
            WHERE id=$1 AND lease_token=$2`,[row.id,lease]);
          throw error;
        }
      }
    } catch (error) { log('relay reconnecting',{code:(error as {code?:string}).code, name:(error as Error).name}); await delay(2000 + Math.random()*500); }
    finally { await conn?.close().catch(() => undefined); }
  }
}
type Handler = (tx: PoolClient, item: Event) => Promise<void>;
async function delivery(db: Pool, consumer: string, handler: Handler, message: ConsumeMessage) {
  const item = decode(message.content);
  if (!subscriptions[consumer]?.includes(item.type) || message.properties.messageId !== item.id ||
      message.properties.correlationId !== item.subject ||
      (message.fields.exchange === exchange && message.fields.routingKey !== item.type)) throw new TypeError('unexpected_route');
  const rawAttempt: unknown = message.properties.headers?.attempt ?? 0;
  if (typeof rawAttempt !== 'number' || !Number.isInteger(rawAttempt) || rawAttempt < 0 || rawAttempt > 3) throw new TypeError('invalid_attempt');
  const cycle=message.properties.headers?.cycle ?? '00000000-0000-0000-0000-000000000000';
  if(typeof cycle!=='string'||!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(cycle))throw new TypeError('invalid retry cycle');
  const span=startSpan(item.type,item.traceparent,5);
  try {
    await transaction(db, async tx => {
      const processed = await tx.query('INSERT INTO inbox(consumer,source,event_id) VALUES($1,$2,$3) ON CONFLICT DO NOTHING',[consumer,item.source,item.id]);
      if (processed.rowCount) await handler(tx,{...item,traceparent:span.traceparent,deliveryAttempt:rawAttempt+1});
    });
    span.end({order_id:item.subject,event_id:item.id});
    if (process.env.LAB_EXIT_AFTER_COMMIT === consumer) process.exit(73);
  } catch {
    span.end({order_id:item.subject,event_id:item.id},true);
    await transaction(db, async tx => {
      const result = await tx.query('INSERT INTO retry_handoff(consumer,source,event_id,attempt,cycle) VALUES($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING',
        [consumer,item.source,item.id,rawAttempt,cycle]);
      if (!result.rowCount) return;
      const routing = rawAttempt === 3 ? 'dead' : ['retry.5','retry.30','retry.120'][rawAttempt];
      await enqueue(tx,item,`commerce.${consumer}.control`,routing,Math.min(rawAttempt+1,3),cycle);
    });
  }
}
export async function consume(db: Pool, consumer: string, handler: Handler) {
  while (!stopping) {
    let conn: Awaited<ReturnType<typeof connect>> | undefined;
    let inFlight: Promise<void> = Promise.resolve();
    try {
      conn = await connect();
      const channel = await conn.createChannel();
      channel.on('error', () => log('consume channel error'));
      const closed = new Promise<void>(resolve => channel.once('close',resolve));
      await channel.prefetch(prefetch);
      await channel.consume(`commerce.${consumer}.v1`, message => {
        if (!message || stopping) { void channel.close().catch(() => undefined); return; }
        inFlight = (async () => {
          try { decode(message.content); }
          catch { channel.nack(message,false,false); return; }
          try { await delivery(db,consumer,handler,message); channel.ack(message); }
          catch (error) {
            if (error instanceof TypeError) channel.nack(message,false,false);
            else await channel.close().catch(() => undefined);
          }
        })().catch(() => undefined);
      },{noAck:false});
      while (!stopping) {
        if (await Promise.race([closed.then(() => true),delay(500,false)])) break;
      }
      await inFlight;
    } catch (error) { log('consumer reconnecting',{consumer,code:(error as {code?:string}).code, name:(error as Error).name}); }
    finally { await conn?.close().catch(() => undefined); }
    if (!stopping) await delay(2000 + Math.random()*500);
  }
}
export const isStopping = () => stopping;
