import test from 'node:test';
import assert from 'node:assert/strict';
import { fork } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { check, NETWORK, TOKEN } from '../check.mjs';
import { prepareReviews, submitReview } from './billing-review.mjs';

// Two fictional workspaces share a payer and a merchant. Neither gets access.
const invoice = { tenant: 'A', invoice: 'team-01', payer: '0xa1', recipient: '0xb2', amount: '49' };
function proof(micro = 49000000n) {
  return {
    chain: NETWORK,
    hash: '0xabc',
    receipt: {
      transaction_hash: '0x0ABC',
      block_number: 42,
      block_hash: '0xff',
      execution_status: 'SUCCEEDED',
      finality_status: 'ACCEPTED_ON_L1',
      events: [
        {
          from_address: TOKEN,
          keys: [
            '0x99cd8bde557814842a3121e8ddfd433a539b8c9f14bf31ebf108d12e6196e9',
            '0xa1',
            '0xb2',
          ],
          data: ['0x' + micro.toString(16), '0x0'],
        },
      ],
    },
  };
}
function rows(db) {
  return db.prepare('SELECT count(*) AS n FROM payment_reviews').get().n;
}

if (process.argv[2] === '--review-worker' && process.send) {
  const db = new DatabaseSync(process.argv[3]);
  prepareReviews(db);
  process.once('message', () => {
    const tenant = process.argv[4];
    const observed = proof();
    if (tenant === 'B') observed.hash = '0x00ABC';
    const result = submitReview(db, { ...invoice, tenant }, observed);
    db.close();
    process.send(result, () => process.disconnect());
  });
  process.send('ready');
} else {
  test(
    'two individually matching 49 USDC invoices collide in one durable review across processes',
    { timeout: 15000 },
    async (t) => {
      const folder = mkdtempSync(join(tmpdir(), 'invoice-review-'));
      const path = join(folder, 'review.sqlite');
      const db = new DatabaseSync(path);
      prepareReviews(db);
      db.close();
      const children = [];
      t.after(() => {
        for (const child of children) if (child.exitCode === null) child.kill();
        rmSync(folder, { recursive: true, force: true });
      });
      const writers = ['A', 'B'].map((tenant) => {
        assert.equal(check({ ...invoice, tenant, ...proof() }).status, 'MATCH');
        const child = fork(new URL(import.meta.url), ['--review-worker', path, tenant], {
          execArgv: [],
        });
        children.push(child);
        return { child, ready: once(child, 'message'), exit: once(child, 'exit') };
      });
      for (const writer of writers) assert.equal((await writer.ready)[0], 'ready');
      const results = writers.map(({ child }) => once(child, 'message'));
      for (const { child } of writers) child.send('go');
      const states = (await Promise.all(results)).map(([r]) => r.status).sort();
      assert.deepEqual(states, ['CONFLICT', 'PENDING_REVIEW']);
      for (const writer of writers) assert.deepEqual(await writer.exit, [0, null]);
      const reopened = new DatabaseSync(path);
      try {
        prepareReviews(reopened);
        for (const tenant of ['A', 'B']) {
          assert.deepEqual(submitReview(reopened, { ...invoice, tenant }, proof()), {
            status: 'CONFLICT',
          });
        }
        assert.equal(rows(reopened), 1);
      } finally {
        reopened.close();
      }
    },
  );
  test('normalizing the same request is idempotent, a changed binding freezes the review', () => {
    for (const change of ['invoice', 'block', 'amount', 'payer', 'recipient']) {
      const db = new DatabaseSync(':memory:');
      try {
        prepareReviews(db);
        const ok = { status: 'PENDING_REVIEW' };
        assert.deepEqual(submitReview(db, invoice, proof()), ok);
        assert.deepEqual(
          submitReview(db, { ...invoice, amount: '49.000000', recipient: '0x0B2' }, proof()),
          ok,
        );
        const revised = { ...invoice },
          evidence = proof();
        if (change === 'invoice') revised.invoice = 'team-02';
        if (change === 'block') evidence.receipt.block_hash = '0x12';
        if (change === 'amount') {
          revised.amount = '199';
          Object.assign(evidence, proof(199000000n));
        }
        if (change === 'payer') revised.payer = evidence.receipt.events[0].keys[1] = '0xc3';
        if (change === 'recipient') revised.recipient = evidence.receipt.events[0].keys[2] = '0xd4';
        assert.deepEqual(submitReview(db, revised, evidence), { status: 'CONFLICT' });
        assert.deepEqual(submitReview(db, invoice, proof()), { status: 'CONFLICT' });
        assert.equal(rows(db), 1);
      } finally {
        db.close();
      }
    }
  });
  test('short, wrong payer, unfinalized, wrong-chain or incomplete records cannot create reviews', () => {
    const db = new DatabaseSync(':memory:');
    try {
      prepareReviews(db);
      assert.deepEqual(submitReview(db, invoice, proof(48999999n)), { status: 'SHORT' });
      assert.deepEqual(submitReview(db, { ...invoice, payer: '0xdf' }, proof()), {
        status: 'REVIEW',
      });
      const pending = proof();
      pending.receipt.finality_status = 'ACCEPTED_ON_L2';
      assert.deepEqual(submitReview(db, invoice, pending), { status: 'PENDING' });
      assert.throws(() => submitReview(db, invoice, { ...proof(), chain: '0x1' }));
      for (const field of ['tenant', 'invoice', 'payer', 'recipient', 'amount']) {
        assert.throws(() => submitReview(db, { ...invoice, [field]: '' }, proof()));
      }
      assert.equal(rows(db), 0);
    } finally {
      db.close();
    }
  });
}
