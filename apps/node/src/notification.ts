import Fastify from 'fastify';
import {setTimeout as delay} from 'node:timers/promises';
import type {Pool,PoolClient} from 'pg';
import {port,transaction} from './config.ts';
import {enqueue,event} from './event.ts';
import type {Event} from './event.ts';
import {isStopping} from './messaging.ts';

export async function notificationFact(tx: PoolClient,input: Event) {
  await tx.query(`INSERT INTO delivery_jobs(order_id,kind,event) VALUES($1,$2,$3) ON CONFLICT DO NOTHING`,[input.subject,input.type,input]);
}
export async function deliverJobs(db: Pool) {
  while (!isStopping()) {
    try {
      await transaction(db,async tx => {
        const {rows:[job]} = await tx.query(`SELECT * FROM delivery_jobs WHERE status<>'DELIVERED' AND due_at<=now()
          ORDER BY due_at LIMIT 1 FOR UPDATE SKIP LOCKED`);
        if (!job) return;
        const input = job.event as Event;
        if (job.status === 'PENDING' && (process.env.LAB_DELAY_NOTIFICATION === '1' || input.data.mode === 'notification-delay')) {
          await tx.query("UPDATE delivery_jobs SET status='DELAYED',due_at=now()+interval '30 seconds' WHERE order_id=$1 AND channel=$2 AND kind=$3",[job.order_id,job.channel,job.kind]);
          await enqueue(tx,event('notification.delayed.v1',input.subject,{},input));
          return;
        }
        const message = job.kind === 'order.completed.v1' ? 'Pesanan selesai.' : 'Pesanan dibatalkan.';
        await tx.query('INSERT INTO test_inbox(order_id,channel,kind,message) VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING',[job.order_id,job.channel,job.kind,message]);
        await tx.query("UPDATE delivery_jobs SET status='DELIVERED' WHERE order_id=$1 AND channel=$2 AND kind=$3",[job.order_id,job.channel,job.kind]);
        await enqueue(tx,event('notification.delivered.v1',input.subject,{},input));
      });
    } catch { console.error(JSON.stringify({message:'notification job deferred'})); await delay(2000); }
    await delay(250);
  }
}
export async function runNotification(db: Pool) {
  const app = Fastify({logger:true});
  app.get('/healthz',async () => ({ok:true}));
  app.get('/readyz',async () => {await db.query('SELECT 1 FROM test_inbox LIMIT 0');return {ok:true};});
  app.get('/internal/inbox/:id',async request => {
    const {id} = request.params as {id:string};
    const {rows} = await db.query('SELECT message,delivered_at FROM test_inbox WHERE order_id=$1 ORDER BY delivered_at',[id]);
    return rows;
  });
  process.once('SIGTERM',() => { void app.close().then(() => db.end()); });
  await app.listen({host:process.env.HTTP_HOST || '0.0.0.0',port});
}
