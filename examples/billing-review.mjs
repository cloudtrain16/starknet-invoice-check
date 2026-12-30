// Offline example. The caller owns the database connection, authenticates the
// workspace, loads the immutable invoice and obtains its own trusted RPC evidence.
import { check } from '../check.mjs';

export function prepareReviews(db) {
  db.exec(`
    PRAGMA busy_timeout = 5000;
    CREATE TABLE IF NOT EXISTS payment_reviews (
      network TEXT NOT NULL, tx TEXT NOT NULL,
      binding TEXT NOT NULL,
      disputed INTEGER NOT NULL DEFAULT 0 CHECK(disputed IN (0,1)),
      PRIMARY KEY(network, tx)
    ) STRICT;
  `);
}

export function submitReview(db, bill, evidence) {
  const { tenant, invoice, payer, recipient, amount } = bill;
  if (
    ![tenant, invoice].every((x) => typeof x === 'string' && x.length > 0 && x.trim() === x) ||
    typeof payer !== 'string' ||
    !payer
  ) {
    throw Error('A workspace, invoice and expected payer are required');
  }
  const { chain, hash, receipt } = evidence;
  const payment = check({ chain, hash, receipt, recipient, payer, amount });
  if (payment.status !== 'MATCH') return { status: payment.status };

  const binding = JSON.stringify([
    tenant,
    invoice,
    payment.expectedPayer,
    payment.recipient,
    payment.token,
    payment.due,
    payment.blockNumber,
    payment.blockHash,
    payment.indices,
  ]);
  // One committed statement across all workspaces. An exact retry is harmless.
  // A conflicting claim freezes the first claim too. Never reveal its owner.
  const row = db
    .prepare(
      `
    INSERT INTO payment_reviews(network, tx, binding) VALUES(?, ?, ?)
    ON CONFLICT(network, tx) DO UPDATE SET disputed =
      payment_reviews.disputed OR payment_reviews.binding <> excluded.binding
    RETURNING disputed
  `,
    )
    .get(payment.network, payment.tx, binding);
  return { status: row.disputed ? 'CONFLICT' : 'PENDING_REVIEW' };
}
