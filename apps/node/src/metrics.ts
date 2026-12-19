import {createServer} from 'node:http';
import type {Pool} from 'pg';

export function metrics(db:Pool,role:string) {
  const port=Number(process.env.METRICS_PORT);
  if(!port)return;
  const server=createServer(async (req,res)=>{
    if(req.method!=='GET'){res.writeHead(404).end();return;}
    if(req.url==='/healthz'){res.writeHead(200).end();return;}
    if(req.url==='/readyz'){
      try {await db.query('SELECT 1 FROM outbox LIMIT 0');res.writeHead(200).end();}
      catch {res.writeHead(503).end();}
      return;
    }
    if(req.url!=='/metrics'){res.writeHead(404).end();return;}
    try{
      const base=[`rabbitlab_db_pool_connections ${db.totalCount}`,`rabbitlab_db_pool_waiting ${db.waitingCount}`];
      if(!['order-api','notification-api'].includes(role)){
        const {rows:[row]}=await db.query(`SELECT count(*) AS pending,
          COALESCE(extract(epoch FROM now()-min(created_at)),0) AS oldest FROM outbox WHERE sent_at IS NULL`);
        base.push(`rabbitlab_outbox_pending ${row.pending}`,`rabbitlab_outbox_oldest_seconds ${row.oldest}`);
        const retry=await db.query('SELECT attempt,count(*) FROM retry_handoff GROUP BY attempt');
        for(const item of retry.rows)base.push(`rabbitlab_retry_handoffs{attempt="${item.attempt}"} ${item.count}`);
      }
      if(role==='order-api'){
        const states=await db.query(`SELECT status,count(*),
          COALESCE(extract(epoch FROM now()-min(updated_at)),0) AS age FROM orders GROUP BY status`);
        for(const row of states.rows)base.push(`rabbitlab_orders{status="${row.status}"} ${row.count}`,`rabbitlab_order_oldest_seconds{status="${row.status}"} ${row.age}`);
      }
      res.writeHead(200,{'content-type':'text/plain; version=0.0.4; charset=utf-8'}).end(base.join('\n')+'\n');
    }catch{res.writeHead(503).end();}
  });
  server.listen(port,'0.0.0.0');
  process.once('SIGTERM',()=>server.close());
}
