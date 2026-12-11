import test from 'node:test';
import assert from 'node:assert/strict';
import { DepthQueue } from './depth';

test('DepthQueue sorts grounded entities north-to-south by footY', () => {
  const queue = new DepthQueue(16);
  queue.push(520, 0, 'pineTree', 0);
  queue.push(190, 0, 'umbrella', 0);
  queue.push(340, 0, 'player', 0);
  queue.push(246, 0, 'parawan', 0);
  queue.push(470, 0, 'hut', 0);

  queue.sort();

  const orderedKinds = [];
  for (let i = 0; i < queue.count; i++) {
    orderedKinds.push(queue.get(i).kind);
  }
  assert.deepEqual(orderedKinds, ['umbrella', 'parawan', 'player', 'hut', 'pineTree']);
});

test('DepthQueue resolves identical footY deterministically using tieOrder', () => {
  const queue = new DepthQueue(8);
  queue.push(300, 30, 'player', 0);
  queue.push(300, 10, 'waffle', 2);
  queue.push(300, 20, 'inflatable', 1);

  queue.sort();

  assert.equal(queue.get(0).kind, 'waffle');
  assert.equal(queue.get(1).kind, 'inflatable');
  assert.equal(queue.get(2).kind, 'player');
});

test('DepthQueue reuses pre-allocated slots across frames after clear()', () => {
  const queue = new DepthQueue(4);
  queue.push(400, 1, 'bush', 0);
  queue.push(200, 2, 'waffle', 0);
  queue.sort();
  const ref0 = queue.get(0);
  const ref1 = queue.get(1);

  queue.clear();
  assert.equal(queue.count, 0);

  queue.push(150, 1, 'inflatable', 3);
  queue.push(500, 2, 'pineTree', 4);
  queue.sort();

  assert.equal(queue.count, 2);
  assert.equal(queue.get(0).kind, 'inflatable');
  assert.equal(queue.get(1).kind, 'pineTree');
  // Same object references were reused without GC allocation
  assert.ok(queue.get(0) === ref0 || queue.get(0) === ref1);
});

test('DepthQueue grows cleanly if capacity is exceeded', () => {
  const queue = new DepthQueue(2);
  queue.push(300, 1, 'bush', 0);
  queue.push(100, 1, 'waffle', 1);
  queue.push(200, 1, 'player', 0);
  queue.sort();

  assert.equal(queue.count, 3);
  assert.equal(queue.get(0).footY, 100);
  assert.equal(queue.get(1).footY, 200);
  assert.equal(queue.get(2).footY, 300);
});
