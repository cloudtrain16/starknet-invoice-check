import { parseArgs } from 'node:util';
import { readFileSync } from 'node:fs';
import { check, lookup, NETWORK, RPC } from './check.mjs';

try {
  const str = {type:'string'};
  const {values:v} = parseArgs({options:{example:{type:'boolean'}, tx:str, to:str, amount:str, payer:str, used:str}});
  if ((v.example && v.tx) || (!v.example && (!v.tx || !v.to || !v.amount))) {
    throw new Error('Use --example or --tx 0x... --to 0x... --amount 12.34 [--payer 0x...] [--used hashes.json]');
  }
  const sample = JSON.parse(readFileSync(new URL('./examples/mainnet.json',import.meta.url)));
  const used = v.used ? JSON.parse(readFileSync(v.used,'utf8')) : [];
  if (!Array.isArray(used)) throw new Error('Expected a JSON array of previous transaction hashes');
  const proof = v.example ? {receipt:sample,chain:NETWORK,hash:sample.transaction_hash} : await lookup(v.tx);
  const result = check({...proof, amount:v.amount ?? '861.388369', recipient:v.to ?? sample.events[1].keys[2], payer:v.payer, used});
  console.log(JSON.stringify({source:v.example ? 'Saved public receipt / fictional invoice' : RPC,...result},null,2));
  if (result.status !== 'MATCH') process.exitCode = 2;
} catch (e) {
  console.error(e.message);
  process.exitCode = 1;
}
