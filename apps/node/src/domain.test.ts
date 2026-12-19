import test from 'node:test';
import assert from 'node:assert/strict';
import {normalize, project} from './domain.ts';

test('normalize merges duplicate lines and rejects quantities outside the limit', () => {
  assert.deepEqual(normalize([{sku:'B',quantity:1},{sku:'A',quantity:1},{sku:'B',quantity:2}]), [{sku:'A',quantity:1},{sku:'B',quantity:3}]);
  assert.throws(() => normalize([{sku:'A',quantity:20},{sku:'A',quantity:1}]));
});
test('terminal outcomes require both facts regardless of delivery order', () => {
  assert.equal(project(new Set(['inventory.committed.v1']))?.status, 'RECEIVED');
  assert.equal(project(new Set(['inventory.committed.v1','payment.captured.v1']))?.status, 'COMPLETED');
  assert.equal(project(new Set(['payment.declined.v1']))?.status, 'COMPENSATING');
  assert.equal(project(new Set(['inventory.released.v1','payment.declined.v1']))?.status, 'CANCELLED');
  assert.equal(project(new Set(['payment.captured.v1','payment.declined.v1'])), null);
});
