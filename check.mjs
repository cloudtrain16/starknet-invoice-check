// All values presented to users are fixed-point decimal strings.
export const TOKEN = '0x33068f6539f8e6e6b131e6b2b814e6c34a5224bc66947c47dab9dfee93b35fb';
export const NETWORK = '0x534e5f4d41494e';
export const RPC = 'https://starknet-rpc.publicnode.com';
const TRANSFER = '0x99cd8bde557814842a3121e8ddfd433a539b8c9f14bf31ebf108d12e6196e9';
const PRIME = (1n << 251n) + 17n * (1n << 192n) + 1n;
function requireValue(ok, reason) {
  if (!ok) throw new Error(reason);
}
export function hex(value, allowZero = false) {
  requireValue(typeof value === 'string' && /^0x[0-9a-f]{1,64}$/i.test(value), 'Invalid hex value');
  const n = BigInt(value);
  requireValue(n < PRIME && (allowZero || n !== 0n), 'Value out of range');
  return '0x' + n.toString(16);
}
function units(s) {
  requireValue(typeof s === 'string' && /^[0-9]{1,72}(\.[0-9]{1,6})?$/.test(s), 'Use up to six decimal places');
  const [whole, part = ''] = s.split('.');
  const value = BigInt(whole + part.padEnd(6,'0'));
  requireValue(value > 0n && value < (1n << 256n), 'Amount out of range');
  return value;
}
function decimal(n) {
  const a = n < 0n ? -n : n;
  return (n < 0n ? '-' : '') + (a / 1000000n) + '.' + String(a % 1000000n).padStart(6,'0');
}
function uint256(data) {
  requireValue(Array.isArray(data) && data.length === 2, 'Expected two uint128 limbs');
  const [lo,hi] = data.map(x => BigInt(hex(x,true)));
  requireValue((lo | hi) < 1n << 128n, 'Invalid uint128');
  return lo + (hi << 128n);
}
function confirm(chain, hash, receipt) {
  requireValue(hex(chain) === NETWORK, 'Expected Starknet mainnet');
  requireValue(hex(receipt?.transaction_hash) === hex(hash), 'Receipt hash mismatch');
  if (receipt.execution_status === 'REVERTED') return 'FAILED';
  requireValue(receipt.execution_status === 'SUCCEEDED', 'Unknown execution status');
  if (receipt.finality_status !== 'ACCEPTED_ON_L1') return 'PENDING';
  hex(receipt.block_hash);
  requireValue(Number.isSafeInteger(receipt.block_number) && receipt.block_number >= 0, 'Invalid block height');
  return null;
}

export function check({chain, receipt, hash, amount, recipient, payer, used = []}) {
  const due = units(amount);
  const to = hex(recipient);
  const from = payer ? hex(payer) : null;
  const tx = hex(hash);
  const status = confirm(chain, tx, receipt);
  const base = {network:'SN_MAIN', token:TOKEN, tx, recipient:to, expectedPayer:from, due:decimal(due),
    finality:receipt.finality_status, execution:receipt.execution_status};
  if (status) return {...base, status};
  requireValue(Array.isArray(receipt.events), 'Expected events');
  const indices = [];
  const senders = new Set();
  let total = 0n, ambiguous = false;
  for (const [i,event] of receipt.events.entries()) {
    if (hex(event.from_address,true) !== TOKEN) continue;
    requireValue(Array.isArray(event.keys), 'Expected event keys');
    if (!event.keys.length || hex(event.keys[0],true) !== TRANSFER) continue;
    requireValue(event.keys.length === 3, 'Invalid Transfer event');
    const sender = hex(event.keys[1],true), dest = hex(event.keys[2],true);
    const value = uint256(event.data);
    if (value === 0n || (sender !== to && dest !== to)) continue;
    indices.push(i);
    if (sender === to) {
      ambiguous = true;
      total -= value;
    }
    if (dest === to) {
      if (sender === '0x0' || (from && sender !== from)) ambiguous = true;
      senders.add(sender);
      total += value;
    }
  }
  const result = used.map(h => hex(h)).includes(tx) ? 'REUSED'
    : ambiguous || senders.size > 1 ? 'REVIEW' : !senders.size ? 'NO_CREDIT'
    : total < due ? 'SHORT' : total > due ? 'OVER' : 'MATCH';
  return {...base, status:result, blockNumber:receipt.block_number, blockHash:hex(receipt.block_hash),
    indices, senders:[...senders], received:decimal(total), difference:decimal(total-due)};
}

export async function lookup(hash, fetchImpl = fetch) {
  let id = 0;
  async function call(method, params) {
    const req = {jsonrpc:'2.0',id:++id,method:'starknet_'+method,params};
    const response = await fetchImpl(RPC, {method:'POST', headers:{'content-type':'application/json'},
      referrerPolicy:'no-referrer', credentials:'omit', signal:AbortSignal.timeout(15000),
      body:JSON.stringify(req)});
    requireValue(response.ok, 'RPC HTTP ' + response.status);
    const msg = await response.json();
    requireValue(msg?.jsonrpc === '2.0' && msg.id === req.id && !msg.error && msg.result != null,
      'RPC unavailable or transaction not found');
    return msg.result;
  }
  const tx = hex(hash);
  const chain = await call('chainId', []);
  requireValue(hex(chain) === NETWORK, 'Expected Starknet mainnet');
  const receipt = await call('getTransactionReceipt',[tx]);
  if (!confirm(chain,tx,receipt)) {
    const b = await call('getBlockWithTxHashes',[{block_number:receipt.block_number}]);
    requireValue(b.status === 'ACCEPTED_ON_L1' && b.block_number === receipt.block_number &&
      hex(b.block_hash) === hex(receipt.block_hash) && Array.isArray(b.transactions) &&
      b.transactions.some(x => hex(x) === tx), 'Block inclusion unconfirmed');
  }
  return {chain, receipt, hash:tx};
}
