import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { check, lookup } from './check.mjs';

const tx = JSON.parse(readFileSync(new URL('./examples/mainnet.json',import.meta.url)));
const transfer = tx.events[1];
const address = transfer.keys[2];
const base = {receipt:tx, amount:'861.388369', recipient:address, hash:tx.transaction_hash, chain:'0x534e5f4d41494e'};
const verify = (props={}) => check({...base, ...props});
const single = (props={}) => ({...tx,events:[{...transfer,...props}]});
const mutate = fields => verify({receipt:{...tx,...fields}});

test('mainnet sample reconciles six decimals without counting ETH or STRK fees',()=>{
  const r = verify({recipient:'0x0'+address.slice(2).toUpperCase()});
  assert.equal(r.status,'MATCH');
  assert.equal(r.received,'861.388369');
  assert.equal(r.difference,'0.000000');
  assert.deepEqual(r.indices,[1]);
});
test('one micro-unit short or over',()=>{
  assert.equal(verify({amount:'861.388370'}).status,'SHORT');
  assert.equal(verify({amount:'861.38837'}).difference,'-0.000001');
  assert.equal(verify({amount:'861.388368'}).status,'OVER');
});
test('no decimal rounding and no negative or invalid invoices',()=>{
  for(const amount of ['0','1e2','-2','0.1000001','',' 2','0.0','NaN',1.25,'5,000']) assert.throws(()=>verify({amount}));
});
test('uint256 amounts survive past the safe integer range',()=>{
  const r=verify({receipt:single({data:['0x1','0x1']})});
  assert.equal(r.received,'340282366920938463463374607431768.211457');
});
test('malformed transfers and invalid addresses fail closed',()=>{
  for(const data of [[],['0x1'],['0x1','0x0','0x0'],['0x1','0x1'+'0'.repeat(32)],['-5','0x0']]) assert.throws(()=>verify({receipt:single({data})}));
  for(const recipient of ['0x0','0xZZ','abc','0x'+'f'.repeat(64)]) assert.throws(()=>verify({recipient}));
  assert.throws(()=>verify({receipt:single({keys:transfer.keys.slice(0,2)})}));
  assert.throws(()=>mutate({events:null}));
});
test('wrong token, event selector or recipient cannot match',()=>{
  assert.equal(verify({receipt:single({from_address:'0x1234'})}).status,'NO_CREDIT');
  assert.equal(verify({receipt:single({keys:['0xabc',...transfer.keys.slice(1)]})}).status,'NO_CREDIT');
  assert.equal(verify({recipient:'0x1234'}).status,'NO_CREDIT');
});
test('mint, self sends, outgoing transfers and mixed senders require review',()=>{
  for(const keys of [[transfer.keys[0],address,address],[transfer.keys[0],'0x0',address]])
    assert.notEqual(verify({receipt:single({keys})}).status,'MATCH');
  const out={...transfer,keys:[transfer.keys[0],address,'0xabc'],data:['0x1','0x0']};
  const r=mutate({events:[transfer,out]});
  assert.equal(r.status,'REVIEW');
  assert.equal(r.received,'861.388368');
  assert.equal(mutate({events:[transfer,{...transfer,keys:[transfer.keys[0],'0xabc',address]}]}).status,'REVIEW');
});
test('sum split credits from a single payer, check an optional expected payer',()=>{
  assert.equal(verify({amount:'1722.776738',receipt:{...tx,events:[transfer,transfer]}}).status,'MATCH');
  assert.equal(verify({payer:'0x1234'}).status,'REVIEW');
  assert.equal(verify({payer:transfer.keys[1]}).status,'MATCH');
});
test('strict finality and execution, including block evidence',()=>{
  for(const finality_status of ['ACCEPTED_ON_L2','PRE_CONFIRMED','RECEIVED','']) assert.equal(mutate({finality_status}).status,'PENDING');
  assert.equal(mutate({execution_status:'REVERTED',events:[]}).status,'FAILED');
  assert.throws(()=>mutate({block_hash:null}));
  assert.throws(()=>mutate({block_number:-2}));
  assert.throws(()=>mutate({execution_status:undefined}));
});
test('wrong network or receipt rejected, used hashes normalized',()=>{
  assert.throws(()=>verify({chain:'0x123'}));
  assert.throws(()=>verify({hash:'0x123'}));
  assert.equal(verify({used:['0x0'+tx.transaction_hash.slice(2).toUpperCase()]}).status,'REUSED');
});
function rpc(patch={}) {
  return async (url,options)=>{
    const {method,params,id}=JSON.parse(options.body);
    assert.equal(url,'https://starknet-rpc.publicnode.com');
    assert.equal(JSON.stringify(params).includes(address),false);
    const result=({starknet_chainId:base.chain,starknet_getTransactionReceipt:tx,
      starknet_getBlockWithTxHashes:{block_hash:tx.block_hash,block_number:tx.block_number,status:'ACCEPTED_ON_L1',transactions:[base.hash]},...patch})[method];
    return {ok:true,json:async()=>({jsonrpc:'2.0',result,id})};
  };
}
test('live lookup checks network, transaction identity and inclusion in L1 accepted block',async()=>{
  const obs=await lookup(base.hash,rpc());
  assert.equal(verify(obs).status,'MATCH');
  for(const data of [{starknet_chainId:'0x1'},{starknet_getBlockWithTxHashes:{block_hash:tx.block_hash,block_number:tx.block_number,status:'ACCEPTED_ON_L1',transactions:[]}},{starknet_getTransactionReceipt:{...tx,transaction_hash:'0x123'}},{starknet_getBlockWithTxHashes:null}]) await assert.rejects(lookup(base.hash,rpc(data)));
});
test('RPC failures cannot be interpreted as payment',async()=>{
  await assert.rejects(lookup(base.hash,async()=>({ok:false,status:429})));
  await assert.rejects(lookup(base.hash,async()=>({ok:true,json:async()=>({error:{code:29}})})));
});
test('matching heights alone do not establish accepted block membership',async()=>{
  const block={block_hash:tx.block_hash,block_number:tx.block_number,status:'ACCEPTED_ON_L1',transactions:[base.hash]};
  for (const changes of [{status:'ACCEPTED_ON_L2'},{block_hash:'0x123'},{block_number:tx.block_number+1},{transactions:null}]) {
    await assert.rejects(lookup(base.hash,rpc({starknet_getBlockWithTxHashes:{...block,...changes}})));
  }
});
test('nonfinal and reverted receipts never produce a match or require a block', async()=>{
  for(const [diff,expected] of [[{execution_status:'REVERTED'},'FAILED'],[{finality_status:'ACCEPTED_ON_L2'},'PENDING']]) {
    const obs=await lookup(base.hash,rpc({starknet_getTransactionReceipt:{...tx,...diff},starknet_getBlockWithTxHashes:null}));
    assert.equal(verify(obs).status,expected);
  }
});
test('invalid used-hash lists and integer overflow cannot be silently accepted',()=>{
  assert.throws(()=>verify({used:['not-a-hash']}));
  assert.throws(()=>verify({amount:'9'.repeat(72)}));
  assert.throws(()=>verify({payer:'0x0'}));
});
