import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { readFileSync } from 'node:fs';
import { sample, review } from './statement.mjs';

test('a balanced statement can still have three unassigned payments', () => {
  const x = sample();
  const result = review(x);
  const published = { synthetic: true, ...result };
  assert.deepEqual(
    result.payments.map((p) => p.decision),
    ['SHARED_REFERENCE', 'SHARED_REFERENCE', 'UNASSIGNED', 'CANDIDATE'],
  );
  assert.equal(result.gross, '1.000000');
  assert.equal(result.toReview, '0.750000');
  assert.equal(result.candidate, '0.250000');
  assert.ok(result.payments.every((p) => p.status === 'MATCH'));
  assert.deepEqual(review([...x].reverse()).payments.reverse(), result.payments);
  const stdout = execFileSync(
    process.execPath,
    [fileURLToPath(new URL('./statement.mjs', import.meta.url))],
    { encoding: 'utf8' },
  );
  assert.deepEqual(JSON.parse(stdout), published);
  assert.deepEqual(
    JSON.parse(readFileSync(new URL('./statement.json', import.meta.url))),
    published,
  );
});
test('a repeated hash, even padded, must never inflate the total', () => {
  const x = sample();
  const row = structuredClone(x[0]);
  row.hash = '0x00' + row.hash.slice(2);
  row.reference = 'X-200';
  assert.throws(() => review([...x, row]), /repeated transaction/i);
});
test('a copied reference on an unknown sale blocks the other row too', () => {
  const rows = sample();
  rows[2].reference = rows[3].reference;
  const r = review(rows);
  assert.equal(r.payments[2].decision, 'UNASSIGNED');
  assert.equal(r.payments[3].decision, 'SHARED_REFERENCE');
  assert.equal(r.toReview, '1.000000');
  assert.equal(r.candidate, '0.000000');
});
test('a blank reference never becomes a candidate and malformed fields stop review', () => {
  const rows = sample();
  rows[3].reference = '';
  assert.equal(review(rows).payments[3].decision, 'UNASSIGNED');
  for (const change of [
    { reference: '  ' },
    { reference: null },
    { record: 'invalid' },
    { gross: '1e6' },
    { gross: '0' },
    { gross: 1 },
    { payer: null },
    { recipient: '0x123' },
  ]) {
    const x = sample();
    Object.assign(x[3], change);
    assert.throws(() => review(x));
  }
});
test('any insufficient evidence blocks the aggregate, even for an unknown sale', () => {
  for (const change of [
    (r) => (r.gross = '250001'),
    (r) => (r.gross = '249999'),
    (r) => (r.payer = '0x12'),
    (r) => (r.receipt.finality_status = 'ACCEPTED_ON_L2'),
    (r) => (r.receipt.execution_status = 'REVERTED'),
    (r) => (r.receipt.events[0].from_address = '0x111'),
    (r) => r.receipt.events.push(structuredClone(r.receipt.events[0])),
    (r) => (r.chain = '0x101'),
    (r) => (r.hash = '0x123'),
  ]) {
    const x = sample();
    change(x[2]);
    assert.throws(() => review(x));
  }
});
test('review compares the gross credit, using six decimals without rounding', () => {
  const [row] = sample();
  row.receipt.events[0].data[0] = '0x20000000000001';
  row.gross = '9007199254740993';
  assert.equal(review([row]).gross, '9007199254.740993');
  assert.throws(() => review([]));
});
