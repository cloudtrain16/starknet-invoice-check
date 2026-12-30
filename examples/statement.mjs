// A fictional seller and four independent receipts. Offline, one payment address,
// no withdrawals, no attribution and no import of a vendor's statement file.
import { pathToFileURL } from 'node:url';
import { NETWORK, TOKEN, check, hex } from '../check.mjs';

const transfer = '0x99cd8bde557814842a3121e8ddfd433a539b8c9f14bf31ebf108d12e6196e9';
const format = (units) =>
  String(units / 1000000n) + '.' + String(units % 1000000n).padStart(6, '0');

export function sample() {
  const payer = '0x11',
    recipient = '0x22';
  return ['R-7', 'R-7', '', 'R-8'].map((reference, i) => {
    const hash = '0x' + (160 + i).toString(16);
    return {
      reference,
      record: reference ? 'sold_here' : 'not_known_here',
      gross: '250000',
      payer,
      recipient,
      hash,
      chain: NETWORK,
      receipt: {
        transaction_hash: hash,
        execution_status: 'SUCCEEDED',
        finality_status: 'ACCEPTED_ON_L1',
        block_number: 42,
        block_hash: '0xff',
        events: [
          { from_address: TOKEN, keys: [transfer, payer, recipient], data: ['0x3d090', '0x0'] },
        ],
      },
    };
  });
}

// The input is a single, complete set of normalized payment rows for this
// example. Copying a buyer's reference does not authenticate an order.
export function review(rows) {
  if (!Array.isArray(rows) || !rows.length) throw Error('Expected payment rows');
  const recipient = hex(rows[0].recipient);
  const seen = new Set(),
    counts = new Map();
  for (const { hash, recipient: to, reference, record } of rows) {
    if (hex(to) !== recipient) throw Error('Multiple payment addresses');
    const key = hex(hash);
    if (seen.has(key)) throw Error('Repeated transaction requires manual review');
    seen.add(key);
    if (
      !['sold_here', 'not_known_here'].includes(record) ||
      typeof reference !== 'string' ||
      !/^[A-Z0-9-]{0,40}$/.test(reference)
    )
      throw Error('Unexpected sale or reference');
    if (reference) counts.set(reference, (counts.get(reference) ?? 0) + 1);
  }
  let grossTotal = 0n,
    held = 0n;
  const payments = rows.map(({ reference, record, gross, hash, chain, payer, receipt }) => {
    if (typeof gross !== 'string' || !/^[1-9][0-9]{0,77}$/.test(gross))
      throw Error('Expected positive integer units');
    const units = BigInt(gross);
    const result = check({
      chain,
      receipt,
      hash,
      recipient,
      payer: hex(payer),
      amount: format(units),
    });
    if (result.status !== 'MATCH' || result.indices.length !== 1)
      throw Error('Expected one matching credit per transaction');
    const decision =
      record === 'not_known_here' || !reference
        ? 'UNASSIGNED'
        : counts.get(reference) > 1
          ? 'SHARED_REFERENCE'
          : 'CANDIDATE';
    grossTotal += units;
    if (decision !== 'CANDIDATE') held += units;
    return {
      tx: result.tx,
      reference,
      record,
      received: result.received,
      status: result.status,
      decision,
    };
  });
  return {
    recipient,
    gross: format(grossTotal),
    toReview: format(held),
    candidate: format(grossTotal - held),
    payments,
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  console.log(JSON.stringify({ synthetic: true, ...review(sample()) }, null, 2));
