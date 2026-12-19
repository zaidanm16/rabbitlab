import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {decode} from './event.ts';

test('reads the shared fixture and tolerates additive optional fields',()=>{
  const fixture=(name:string)=>readFileSync(new URL('../../../contracts/fixtures/'+name+'.json',import.meta.url));
  assert.equal(decode(fixture('order-created')).type,'order.created.v1');
  assert.equal(decode(fixture('order-created-additive')).type,'order.created.v1');
  assert.throws(()=>decode(fixture('order-created-invalid')));
  assert.throws(()=>decode(Buffer.from('{')));
  assert.throws(()=>decode(Buffer.alloc(65537)));
});
