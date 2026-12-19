import {randomUUID} from 'node:crypto';
import {Ajv} from 'ajv';
import type {PoolClient} from 'pg';
import {readJSON} from './config.ts';
import type {Item, Mode} from './domain.ts';

export interface Event {
  specversion: '1.0';
  id: string;
  source: string;
  type: string;
  subject: string;
  time: string;
  datacontenttype: 'application/json';
  data: {items?: Item[]; total?: number; mode?: Mode; reference?: string; reason?: string};
  causationid?: string;
  traceparent?: string;
  tracestate?: string;
  deliveryAttempt?: number;
}
const ajv = new Ajv({strict: false, formats: {'date-time': (s: string) => /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?Z$/.test(s) && Number.isFinite(Date.parse(s))}});
const valid = ajv.compile<Event>(readJSON('schemas/event.json'));
export const tracePattern = /^00-(?!0{32})[a-f0-9]{32}-(?!0{16})[a-f0-9]{16}-[a-f0-9]{2}$/;
export function decode(body: Buffer): Event {
  if (body.length > 65536) throw new Error('payload_too_large');
  const parsed: unknown = JSON.parse(new TextDecoder('utf-8', {fatal:true}).decode(body));
  if (!valid(parsed)) throw new Error('invalid_contract');
  return parsed;
}
export function event(type: string, order: string, data: Event['data'], cause?: Event, traceparent?: string): Event {
  return {
    specversion:'1.0', id:randomUUID(), source:'/rabbitlab/' + type.split('.')[0], type, subject:order,
    time:new Date().toISOString(), datacontenttype:'application/json', data,
    causationid:cause?.id, traceparent:cause?.traceparent ?? traceparent, tracestate:cause?.tracestate
  };
}
export async function enqueue(db: PoolClient, message: Event, exchange='commerce.events', routing=message.type, attempt=0, cycle?:string) {
  await db.query('INSERT INTO outbox(id,exchange,routing,body,headers) VALUES($1,$2,$3,$4,$5)',
    [exchange === 'commerce.events' ? message.id : randomUUID(),exchange,routing,message,{attempt,...(cycle?{cycle}:{})}]);
}
