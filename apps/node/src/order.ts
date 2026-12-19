import Fastify from 'fastify';
import {createHash, createHmac, randomUUID, timingSafeEqual} from 'node:crypto';
import type {Pool, PoolClient} from 'pg';
import {readJSON, required, transaction, port} from './config.ts';
import {normalize, modes, project, terminal} from './domain.ts';
import type {Item, Mode} from './domain.ts';
import {enqueue, event, tracePattern} from './event.ts';
import type {Event} from './event.ts';
import {startSpan} from './telemetry.ts';

const uid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
type Product = {sku:string; name:string; price:number; category:string; description:string};
const catalog = new Map<string,Product>((readJSON('catalog.json') as Product[]).map(({sku,name,price,category,description}) => [sku,{sku,name,price,category,description}]));
const keySchema = {type:'string',pattern:'^[a-zA-Z0-9._-]{8,128}$'};

export async function orderFact(tx: PoolClient, input: Event) {
  const {rows:[order]} = await tx.query('SELECT status,notification,mode FROM orders WHERE id=$1 FOR UPDATE',[input.subject]);
  if (!order) throw new Error('order_not_visible');
  if (input.type.startsWith('notification.') && !terminal(order.status)) throw new Error('terminal_order_not_visible');
  const {rows} = await tx.query<{event_type:string}>('SELECT event_type FROM order_facts WHERE order_id=$1',[input.subject]);
  const facts = new Set(rows.map(row => row.event_type));
  if (facts.has(input.type)) return;
  facts.add(input.type);
  const next = project(facts);
  if (!next || (terminal(order.status) && order.status !== next.status)) {
    await tx.query('INSERT INTO order_conflicts(order_id,event_id,event_type) VALUES($1,$2,$3) ON CONFLICT DO NOTHING',[input.subject,input.id,input.type]);
    return;
  }
  await record(tx,input);
  const notification = facts.has('notification.delivered.v1') ? 'DELIVERED' : facts.has('notification.delayed.v1') ? 'DELAYED' : 'PENDING';
  await tx.query('UPDATE orders SET status=$2,reason=$3,notification=$4,updated_at=clock_timestamp() WHERE id=$1',
    [input.subject,next.status,next.reason,notification]);
  if (!terminal(order.status) && terminal(next.status)) {
    const output = event(next.status === 'COMPLETED' ? 'order.completed.v1' : 'order.cancelled.v1',input.subject,
      {...(next.reason ? {reason:next.reason} : {}),mode:order.mode},input);
    await record(tx,output);
    await enqueue(tx,output);
  }
}
async function record(tx: PoolClient, input: Event) {
  await tx.query('INSERT INTO order_facts(order_id,event_type,event_id,source,occurred_at,delivery_attempt) VALUES($1,$2,$3,$4,$5,$6)',
    [input.subject,input.type,input.id,input.source,input.time,input.deliveryAttempt ?? 1]);
}

const statusCode = (status: number, code: string) => Object.assign(new Error(code),{statusCode:status});
function equal(a: string,b: string) {
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x,y);
}
export function orderApi(db: Pool) {
  const origin = required('PUBLIC_ORIGIN');
  const sessionKey = required('SESSION_SECRET');
  const operator = process.env.OPERATOR_TOKEN;
  if (Buffer.byteLength(sessionKey) < 32 || (operator && Buffer.byteLength(operator) < 32)) throw new Error('Session/operator secret too short');
  const local = process.env.LAB_LOCAL === '1';
  const limit = (name:string,fallback:number) => {
    const value=Number(process.env[name] ?? fallback);
    if (!Number.isSafeInteger(value) || value<1) throw new Error('Invalid '+name);
    return value;
  };
  const maxPending=limit('OUTBOX_MAX_PENDING',1000);
  const maxAge=limit('OUTBOX_MAX_AGE_SECONDS',120);
  const maxDB=limit('ORDER_DB_MAX_BYTES',1_073_741_824);
  if (!local && new URL(origin).protocol !== 'https:') throw new Error('HTTPS origin required');
  const sign = (payload: string) => createHmac('sha256',sessionKey).update(payload).digest('base64url');
  const cookie = local ? 'rabbitlab' : '__Host-rabbitlab';
  const app = Fastify({
    logger:{redact:['req.headers.authorization','req.headers.cookie','res.headers.set-cookie'],level:'info'},
    bodyLimit:16384,
    ajv:{customOptions:{removeAdditional:false,coerceTypes:false}}
  });
  app.addHook('onRequest',async (req,reply) => {
    if (req.url.startsWith('/api/')) reply.header('cache-control','private, no-cache');
    if (req.method === 'POST' && req.headers.origin !== origin) throw statusCode(403,'ORIGIN_DENIED');
  });
  app.setErrorHandler((error,req,reply) => {
    const code = (error as {statusCode?:number;validation?:unknown}).statusCode;
    if (code===503 && error instanceof Error && error.message==='CHECKOUT_PAUSED') return reply.code(503).header('retry-after','10').send({code:'CHECKOUT_PAUSED'});
    if (code && code < 500) return reply.code(code).send({code: (error as {validation?:unknown}).validation ? 'REQUEST_INVALID' : (error instanceof Error ? error.message : 'REQUEST_INVALID')});
    req.log.error({code:(error as {code?:string}).code},'request failed');
    return reply.code(503).send({code:'TEMPORARILY_UNAVAILABLE'});
  });
  function identity(header?: string) {
    const token = header?.split(';').map(part => part.trim()).find(part => part.startsWith(cookie+'='))?.slice(cookie.length+1);
    if (!token) return undefined;
    const [id,expiry,sig,extra] = token.split('.');
    if (extra || !uid.test(id) || !/^\d{10}$/.test(expiry) || Number(expiry) <= Date.now()/1000 || !sig || !equal(sig,sign(id+'.'+expiry))) return undefined;
    return id;
  }
  function owner(header?: string) {
    const id = identity(header);
    if (!id) throw statusCode(401,'SESSION_REQUIRED');
    return id;
  }
  const isOperator = (header?: string) => !!operator && !!header && equal(header,'Bearer '+operator);
  app.get('/healthz',async () => ({ok:true}));
  app.get('/readyz',async () => { await db.query('SELECT 1 FROM orders LIMIT 0'); return {ok:true}; });
  app.post('/api/v1/session',{schema:{body:{type:'object',additionalProperties:false,properties:{demo:{type:'integer',enum:[1,2]}}}}},async (req,reply) => {
    const {demo} = (req.body ?? {}) as {demo?:number};
    if (demo && !isOperator(req.headers.authorization)) throw statusCode(403,'OPERATOR_REQUIRED');
    const id = demo ? `00000000-0000-4000-8000-00000000000${demo}` : identity(req.headers.cookie) ?? randomUUID();
    const value = id+'.'+Math.floor(Date.now()/1000+43200);
    return reply.header('set-cookie',`${cookie}=${value}.${sign(value)}; Path=/; Max-Age=43200; HttpOnly; SameSite=Strict${local?'':'; Secure'}`)
      .header('cache-control','no-store').send({session:id});
  });
  app.get('/api/v1/catalog',async (_req,reply) => {
    let stock: Record<string,number> = {};
    try {
      const response = await fetch(required('INVENTORY_URL')+'/internal/stock',{signal:AbortSignal.timeout(1500)});
      if (response.ok) stock = await response.json() as Record<string,number>;
    } catch { /* Availability remains unknown if Inventory is unavailable. */ }
    return reply.send([...catalog.values()].map(item => ({...item,available:stock[item.sku] ?? null})));
  });
  app.post('/api/v1/orders',{
    schema:{headers:{type:'object',required:['idempotency-key'],properties:{'idempotency-key':keySchema}},
      body:{type:'object',required:['items'],additionalProperties:false,properties:{
        items:{type:'array',minItems:1,maxItems:20,items:{type:'object',required:['sku','quantity'],additionalProperties:false,properties:{
          sku:{type:'string',pattern:'^[A-Z0-9-]{1,32}$'},quantity:{type:'integer',minimum:1,maximum:20}}}},
        mode:{type:'string',enum:[...modes]}}}}
  },async (req,reply) => {
    const user = owner(req.headers.cookie);
    const key = req.headers['idempotency-key'] as string;
    const payload = req.body as {items:Item[];mode?:Mode};
    const mode = payload.mode ?? 'success';
    if (mode !== 'success' && !isOperator(req.headers.authorization)) throw statusCode(403,'OPERATOR_REQUIRED');
    let items: Item[];
    try { items = normalize(payload.items); } catch { throw statusCode(400,'ITEMS_INVALID'); }
    const lines = items.map(item => {
      const product = catalog.get(item.sku);
      if (!product) throw statusCode(400,'SKU_UNKNOWN');
      return {...item,product};
    });
    const total = lines.reduce((sum,line) => sum + line.product.price * line.quantity,0);
    const hash = createHash('sha256').update(JSON.stringify({items,mode})).digest('hex');
    const incoming = req.headers.traceparent;
    const span = startSpan('POST /api/v1/orders',typeof incoming === 'string' && tracePattern.test(incoming) ? incoming : undefined,2);
    const id = await transaction(db,async tx => {
      // Serialize new admissions across replicas and let an existing key resolve even during a pause.
      await tx.query('SELECT pg_advisory_xact_lock(48032025)');
      const {rows:[existing]} = await tx.query('SELECT id,payload_hash FROM orders WHERE owner=$1 AND idempotency_key=$2',[user,key]);
      if (existing) {
        if (hash !== existing.payload_hash) throw statusCode(409,'IDEMPOTENCY_CONFLICT');
        return existing.id as string;
      }
      const {rows:[admission]}=await tx.query(`SELECT
         (SELECT count(*) FROM (SELECT 1 FROM outbox WHERE sent_at IS NULL LIMIT $1) pending)>= $1 AS backlog,
         EXISTS(SELECT 1 FROM outbox WHERE sent_at IS NULL AND created_at<now()-$2*interval '1 second') AS stale,
         pg_database_size(current_database()) >= $3 AS full`,[maxPending,maxAge,maxDB]);
      if(admission.backlog||admission.stale||admission.full)throw statusCode(503,'CHECKOUT_PAUSED');
      const draft = randomUUID();
      await tx.query('INSERT INTO orders(id,owner,idempotency_key,payload_hash,total,mode) VALUES($1,$2,$3,$4,$5,$6)',
        [draft,user,key,hash,total,mode]);
      for (const line of lines) await tx.query('INSERT INTO order_lines VALUES($1,$2,$3,$4,$5)',[draft,line.sku,line.product.name,line.quantity,line.product.price]);
      const output = event('order.created.v1',draft,{items,total,mode},undefined,span.traceparent);
      await record(tx,output);
      await enqueue(tx,output);
      return draft;
    });
    span.end({order_id:id});
    req.log.info({order_id:id,traceparent:span.traceparent},'order accepted');
    return reply.code(202).header('location',`/api/v1/orders/${id}`).send({id});
  });
  app.get('/api/v1/orders',async req => {
    const user = owner(req.headers.cookie);
    const {id,status,before} = req.query as {id?:string;status?:string;before?:string};
    if ((id && !/^[0-9a-f-]{1,36}$/.test(id)) ||
       (status && !['RECEIVED','RESERVED','PAYMENT_REVIEW','COMPENSATING','COMPLETED','CANCELLED'].includes(status)) ||
       (before && !uid.test(before))) throw statusCode(400,'FILTER_INVALID');
    const result = await db.query(`SELECT id,status,total,updated_at,created_at,
        (SELECT json_agg(json_build_object('sku',sku,'name',name,'quantity',quantity,'unit_price',unit_price) ORDER BY sku)
         FROM order_lines WHERE order_id=orders.id) AS lines
        FROM orders WHERE owner=$1
        AND ($2::text IS NULL OR id::text LIKE $2||'%') AND ($3::text IS NULL OR status=$3)
        AND ($4::uuid IS NULL OR (created_at,id)<(SELECT created_at,id FROM orders WHERE owner=$1 AND id=$4))
        ORDER BY created_at DESC,id DESC LIMIT 51`,[user,id ?? null,status ?? null,before ?? null]);
    const rows = result.rows.slice(0,50);
    return {items:rows.map(row => ({...row,total:Number(row.total)})),next:result.rows.length>50?rows.at(-1)?.id:null};
  });
  app.get('/api/v1/orders/:id',async (req,reply) => {
    const user = owner(req.headers.cookie);
    const {id} = req.params as {id:string};
    if (!uid.test(id)) throw statusCode(404,'ORDER_NOT_FOUND');
    const result = await transaction(db,async tx => {
      await tx.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY');
      const {rows:[row]} = await tx.query('SELECT id,status,total,reason,notification,created_at,updated_at FROM orders WHERE id=$1 AND owner=$2',[id,user]);
      if (!row) throw statusCode(404,'ORDER_NOT_FOUND');
      const lines = await tx.query('SELECT sku,name,quantity,unit_price FROM order_lines WHERE order_id=$1 ORDER BY sku',[id]);
      const history = await tx.query('SELECT event_type,source,occurred_at,received_at,delivery_attempt FROM order_facts WHERE order_id=$1 ORDER BY received_at,event_type',[id]);
      return {...row,total:Number(row.total),lines:lines.rows.map(line => ({...line,unit_price:Number(line.unit_price)})),history:history.rows};
    });
    const tag = '"'+createHash('sha256').update(JSON.stringify(result)).digest('base64url')+'"';
    if (req.headers['if-none-match'] === tag) return reply.code(304).header('etag',tag).send();
    return reply.header('etag',tag).send(result);
  });
  app.get('/api/v1/orders/:id/inbox',async req => {
    const user = owner(req.headers.cookie);
    const {id} = req.params as {id:string};
    if (!uid.test(id) || !(await db.query('SELECT 1 FROM orders WHERE owner=$1 AND id=$2',[user,id])).rowCount) throw statusCode(404,'ORDER_NOT_FOUND');
    const response = await fetch(required('NOTIFICATION_URL')+`/internal/inbox/${id}`,{signal:AbortSignal.timeout(2000)});
    if (!response.ok) throw new Error('notification unavailable');
    return response.json();
  });
  return app;
}
export async function runOrder(db: Pool) {
  const app = orderApi(db);
  process.once('SIGTERM',() => { void app.close().then(() => db.end()); });
  await app.listen({host:process.env.HTTP_HOST || '0.0.0.0',port});
}
