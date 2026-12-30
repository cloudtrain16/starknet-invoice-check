import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { check, TOKEN } from '../check.mjs';
const reportFile = new URL('../pilot/cases.json', import.meta.url);
function reports() {
  assert.ok(existsSync(reportFile), 'publish a reproducible synthetic case file');
  return JSON.parse(readFileSync(reportFile, 'utf8'));
}
test('published examples are reproducible locally and contain no actual invoice or public sample hash', () => {
  const cases = reports();
  const out = execFileSync(
    process.execPath,
    [fileURLToPath(new URL('./pilot.mjs', import.meta.url))],
    { encoding: 'utf8' },
  );
  assert.deepEqual(JSON.parse(out), cases);
  const real = JSON.parse(readFileSync(new URL('./mainnet.json', import.meta.url)));
  assert.ok(!out.includes(real.transaction_hash));
  assert.deepEqual(Object.keys(cases), ['fees', 'address', 'claim', 'short', 'rounding', 'close']);
  for (const [id, pair] of Object.entries(cases)) {
    assert.equal(pair.length, 2);
    for (const trial of pair) {
      assert.equal(trial.scenario, id);
      assert.equal(trial.synthetic, true);
      assert.equal(trial.result.token, TOKEN);
      assert.deepEqual(check(trial.input), trial.result);
    }
  }
});
test('using principal alone leaves the fee outstanding, and one cent below is always short', () => {
  const { fees, short } = reports();
  assert.deepEqual(
    fees.map((c) => [c.result.due, c.result.received, c.result.status, c.result.difference]),
    [
      ['100.600000', '100.000000', 'SHORT', '-0.600000'],
      ['100.600000', '100.600000', 'MATCH', '0.000000'],
    ],
  );
  assert.equal(fees[0].order.principal, '100.000000');
  assert.equal(fees[0].order.fee, '0.600000');
  assert.deepEqual(
    short.map((c) => c.result.difference),
    ['-0.010000', '0.000000'],
  );
  assert.deepEqual(
    short.map((c) => c.result.status),
    ['SHORT', 'MATCH'],
  );
});
test('one receipt checked against two order amounts never counts as two deposits', () => {
  const [rounded, exact] = reports().rounding;
  for (const [trial, statuses, gaps] of [
    [rounded, ['SHORT', 'SHORT'], ['-0.002000', '-0.004000']],
    [exact, ['OVER', 'MATCH'], ['0.002000', '0.000000']],
  ]) {
    assert.equal(trial.input.payer, undefined);
    assert.equal(trial.result.due, '25.012000');
    const b = trial.comparison;
    assert.deepEqual(b, check({ ...trial.input, amount: '25.014000' }));
    assert.equal(trial.result.tx, b.tx);
    assert.equal(trial.result.received, b.received);
    assert.deepEqual([trial.result.status, b.status], statuses);
    assert.deepEqual([trial.result.difference, b.difference], gaps);
    assert.equal(trial.attributedTo, null);
  }
  assert.equal(rounded.result.received, '25.010000');
  assert.equal(exact.result.received, '25.014000');
  assert.notEqual(rounded.result.tx, exact.result.tx);
});
test('two equal transfers to different deposit addresses only match their own orders', () => {
  const [b, a] = reports().address;
  assert.notEqual(a.result.tx, b.result.tx);
  assert.equal(b.result.recipient, a.result.recipient);
  assert.equal(a.result.status, 'MATCH');
  assert.equal(b.result.status, 'NO_CREDIT');
  assert.equal(b.result.received, '0.000000');
  assert.notEqual(b.order.transferTo, b.result.recipient);
  const own = check({ ...b.input, recipient: b.order.transferTo });
  assert.equal(own.status, 'MATCH');
  assert.equal(own.received, a.result.received);
  assert.equal(check({ ...a.input, recipient: b.order.transferTo }).status, 'NO_CREDIT');
});
test('one order, two observations: only distinct receipts increase the closing total', () => {
  const [repeat, twice] = reports().close;
  for (const sample of [repeat, twice]) {
    assert.equal(sample.result.due, '25.012000');
    assert.equal(sample.result.status, 'MATCH');
    assert.deepEqual(sample.secondResult, check(sample.secondInput));
    assert.deepEqual(sample.secondInput.used, [sample.result.tx]);
    assert.equal(sample.secondInput.recipient, sample.input.recipient);
    assert.equal(sample.secondInput.amount, sample.input.amount);
    assert.equal(sample.secondInput.payer, sample.input.payer);
    assert.equal(sample.close.orderCount, 1);
    assert.equal(sample.close.credited, false);
    assert.equal(sample.close.receipts.length, new Set([sample.result.tx, sample.secondResult.tx]).size);
  }
  assert.equal(repeat.secondResult.tx, repeat.result.tx);
  assert.equal(repeat.secondResult.status, 'REUSED');
  assert.equal(repeat.close.gross, '25.012000');
  assert.equal(repeat.close.excess, '0.000000');
  assert.notEqual(twice.secondResult.tx, twice.result.tx);
  assert.equal(twice.secondResult.status, 'MATCH');
  assert.equal(twice.close.gross, '50.024000');
  assert.equal(twice.close.excess, '25.012000');
  assert.deepEqual(twice.close.receipts, [twice.result.tx, twice.secondResult.tx]);
});
test('a same-account retry and a cross-account claim stay distinct after a real reopen', () => {
  const [dispute, retry] = reports().claim;
  assert.equal(retry.result.status, 'MATCH');
  assert.equal(dispute.result.status, 'MATCH');
  assert.equal(retry.result.tx, dispute.result.tx);
  assert.deepEqual(retry.review, {
    attempts: ['A', 'A'],
    rows: 1,
    afterReopen: { A: 'PENDING_REVIEW' },
  });
  assert.deepEqual(dispute.review, {
    attempts: ['A', 'B'],
    rows: 1,
    afterReopen: { A: 'CONFLICT', B: 'CONFLICT' },
  });
});
