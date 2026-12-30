// Run with Node 22.22.0. All blocks, accounts and transfers here are fictional.
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { NETWORK, TOKEN, check } from '../check.mjs';
import { review } from './statement.mjs';
import { prepareReviews, submitReview } from './billing-review.mjs';

const payer = '0xa1',
  recipient = '0xb2';
const transfer = '0x99cd8bde557814842a3121e8ddfd433a539b8c9f14bf31ebf108d12e6196e9';
function usd(units) {
  return (units / 1000000n).toString() + '.' + String(units % 1000000n).padStart(6, '0');
}
function example(scenario, hash, principal, paid, { fee = 0n, transferTo = recipient } = {}) {
  const receipt = {
    transaction_hash: hash,
    block_number: 42,
    block_hash: '0xff',
    execution_status: 'SUCCEEDED',
    finality_status: 'ACCEPTED_ON_L1',
    events: [
      {
        from_address: TOKEN,
        keys: [transfer, payer, transferTo],
        data: ['0x' + paid.toString(16), '0x0'],
      },
    ],
  };
  const input = { chain: NETWORK, hash, receipt, payer, recipient, amount: usd(principal + fee) };
  return {
    scenario,
    synthetic: true,
    order: { principal: usd(principal), fee: usd(fee), transferTo, sent: usd(paid) },
    input,
    result: check(input),
  };
}
// Compare two candidate orders to a single already-identified transfer.
// The recipient is known. A pooled withdrawal address does not identify a buyer.
function rounding(hash, received) {
  const { input, order } = example('rounding', hash, 25012000n, received);
  delete input.payer;
  return {
    scenario: 'rounding',
    synthetic: true,
    order,
    input,
    result: check(input),
    comparison: check({ ...input, amount: '25.014000' }),
    attributedTo: null,
  };
}
// One fictional sale and two observations of known transfers. Reusing the
// first receipt models a retry. The alternate receipt has a different hash.
function closingPair(repeat) {
  const amount = 25012000n;
  const first = example('close', '0x71', amount, amount);
  const next = repeat ? first : example('close', '0x72', amount, amount);
  const secondInput = { ...next.input, used: [first.result.tx] };
  const secondResult = check(secondInput);
  if (first.result.status !== 'MATCH' || !['REUSED', 'MATCH'].includes(secondResult.status))
    throw Error('Expected two observations of exact payments');
  const unique = secondResult.status === 'REUSED' ? [first] : [first, next];
  const statement = review(
    unique.map(({ input }) => ({
      ...input,
      reference: 'R-7',
      record: 'sold_here',
      gross: String(amount),
    })),
  );
  return {
    ...first,
    secondInput,
    secondResult,
    close: {
      orderCount: 1,
      receipts: statement.payments.map((entry) => entry.tx),
      gross: statement.gross,
      excess: usd(BigInt(statement.payments.length - 1) * amount),
      credited: false,
    },
  };
}
function replay(attempts) {
  const sample = example('claim', '0xabc', 49000000n, 49000000n);
  const folder = mkdtempSync(join(tmpdir(), 'example-only-'));
  const file = join(folder, 'review.db');
  function usingDatabase(fn) {
    const db = new DatabaseSync(file);
    try {
      prepareReviews(db);
      const submit = (tenant) =>
        submitReview(
          db,
          { tenant, invoice: 'team-01', payer, recipient, amount: '49' },
          sample.input,
        ).status;
      return fn(submit, db);
    } finally {
      db.close();
    }
  }
  try {
    usingDatabase((submit) => attempts.forEach(submit));
    sample.review = usingDatabase((submit, db) => {
      const afterReopen = Object.fromEntries(
        [...new Set(attempts)].map((tenant) => [tenant, submit(tenant)]),
      );
      return {
        attempts,
        rows: db.prepare('SELECT count(*) AS n FROM payment_reviews').get().n,
        afterReopen,
      };
    });
    return sample;
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}
const trials = {
  fees: [
    example('fees', '0xd1', 100000000n, 100000000n, { fee: 600000n }),
    example('fees', '0xd2', 100000000n, 100600000n, { fee: 600000n }),
  ],
  address: [
    example('address', '0xe1', 75000000n, 75000000n, { transferTo: '0xb3' }),
    example('address', '0xe2', 75000000n, 75000000n),
  ],
  claim: [replay(['A', 'B']), replay(['A', 'A'])],
  short: [
    example('short', '0xf1', 80000000n, 79990000n),
    example('short', '0xf2', 80000000n, 80000000n),
  ],
  rounding: [rounding('0x618', 25010000n), rounding('0x619', 25014000n)],
  close: [closingPair(true), closingPair(false)],
};
console.log(JSON.stringify(trials, null, 2));
