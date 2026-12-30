import { check, hex, lookup, NETWORK, RPC } from './check.mjs';
const sample = await (await fetch('./examples/mainnet.json')).json();
const $ = id => document.getElementById(id);
const choose = (en,zh) => cn ? zh : en;
const prefix = 'invoice-check:mainnet:v1:';
const clip = h => h.slice(0,7) + '…' + h.slice(-6);
let cn = navigator.language.startsWith('zh');
let demo = true, duplicate = false, latest, pending = false, fail = false;
const statuses = {
  MARKED:['Marked used here','此处已标记使用','This tab saved the local mark. Your accounting ledger has not been changed.','本页已保存使用标记，未操作你的财务账本。'],
  MARK_FAILED:['Unable to mark','无法标记使用','Check browser storage and Web Locks support, then recheck the payment.','请检查浏览器存储权限和网页锁支持，再重新核对收款。'],
  MATCH:['✓ Amount matches','✓ 金额相符','Check the payer and invoice reference before booking.','入账前请核实付款人及发票归属。'],
  SHORT:['Short payment','到账不足','The net transfer is below the amount due.','实际净到账低于应收金额。'],
  OVER:['Overpayment','超额到账','Review the excess before booking.','请核实超出金额的归属。'],
  NO_CREDIT:['No credit','无匹配入账','No native USDC credit to this address.','该地址未收到原生 USDC。'],
  REVIEW:['Manual review','需要人工复核','Check senders, minting, self-transfers or outgoing funds.','请核实付款来源、铸币、自转或同笔转出。'],
  REUSED:['Already used','重复报账','This transaction is marked as used. Do not count it twice.','这笔交易已标记使用，请勿重复入账。'],
  FAILED:['Transaction reverted','交易已回退','No payment confirmed.','不能确认到账。'],
  PENDING:['Awaiting L1 acceptance','等待 L1 确认','Check again later.','请稍后重新核对。']
};
for (const el of document.querySelectorAll('[data-cn]')) el.dataset.en = el.textContent;
function render() {
  document.documentElement.lang = cn ? 'zh-CN' : 'en';
  for (const el of document.querySelectorAll('[data-cn]')) el.textContent = choose(el.dataset.en, el.dataset.cn);
  $('lang').textContent = choose('中文','English');
  $('source').textContent = demo ? choose('Example','演示') : 'PublicNode';
  $('notice').textContent = demo
    ? choose('Saved public receipt with a fictional invoice. Example actions stay in this tab.','公开收据搭配虚构发票，演示操作仅在当前页面生效。')
    : choose('PublicNode receives the hash and block number. Your invoice fields stay in this browser.','PublicNode 会收到交易哈希和区块高度。发票信息留在浏览器。');
  $('limit').textContent = demo ? choose('Switch to Live lookup to recheck this transaction on mainnet.','切换到「查主网」可在线复核这笔交易。')
    : choose('One RPC provider. Used hashes are local to this browser and can be cleared. Verify your shared ledger separately.','结果依赖单个节点。已使用记录仅保存在当前浏览器，可被清除。请另核对团队账本。');
  $('demo').setAttribute('aria-pressed',String(demo));
  $('live').setAttribute('aria-pressed',String(!demo));
  $('scenarios').hidden = !demo;
  $('fields').disabled = pending;
  $('demo').disabled = $('live').disabled = pending;
  const r = latest;
  $('proof').hidden = !r;
  $('save').disabled = $('export').disabled = pending;
  const msg = r ? statuses[r.localMark === 'CREATED' ? 'MARKED' : r.status] : pending ? ['Checking…','核对中…','Querying Starknet mainnet.','正在查询 Starknet 主网。']
    : fail === 'mark' ? statuses.MARK_FAILED
    : fail ? ['Unable to verify','无法核实','Check inputs, browser storage and RPC access. No payment confirmed.','请检查输入、浏览器存储权限和节点连接。没有确认收款。']
    : ['Ready to check','等待核对','Enter the invoice details and check payment.','填写发票信息后点击核对收款。'];
  const title = document.createElement('b'), body = document.createElement('span');
  title.textContent = choose(msg[0],msg[1]);
  body.textContent = choose(msg[2],msg[3]);
  $('status').replaceChildren(title,body);
  $('status').dataset.state = r ? r.status === 'MATCH' ? 'MATCH' : 'warn' : fail ? 'warn' : '';
  if (!r) return;
  for (const [id,value] of Object.entries({paid:r.received,diff:r.difference,exec:r.execution,
    finality:r.finality,height:r.blockNumber,indices:r.indices?.join(', ') || null})) $(id).textContent = value ?? '—';
  $('explorer').href = 'https://voyager.online/tx/' + r.tx;
  $('explorer').textContent = clip(r.tx) + ' ↗';
  $('save').hidden = demo || r.status !== 'MATCH';
}
function reset() {
  latest = null;
  fail = false;
  duplicate = false;
  render();
}
async function run() {
  if (pending) return;
  fail = false;
  latest = null;
  pending = true;
  render();
  try {
    const tx = hex($('tx').value.trim());
    const proof = demo ? {receipt:sample,chain:NETWORK,hash:tx} : await lookup(tx);
    // A different tab may have reserved the hash during the three network reads.
    const used = demo ? duplicate : (await usage(prefix + tx)) === 'EXISTING';
    latest = {...check({...proof, amount:$('amount').value, recipient:$('to').value.trim(),
      payer:$('payer').value.trim(), used:used ? [tx] : []}),
      source:demo ? 'Saved public receipt / fictional invoice' : RPC, checkedAt:new Date().toISOString()};
  } catch {
    fail = true;
  } finally {
    pending = false;
    render();
  }
}
function example(action) {
  demo = true;
  $('tx').value = sample.transaction_hash;
  $('tx').readOnly = true;
  $('to').value = sample.events[1].keys[2];
  $('amount').value = action === 'short' ? '861.398369' : '861.388369';
  $('payer').value = '';
  $('extra').open = false;
  duplicate = action === 'duplicate';
  return run();
}
$('form').oninput = reset;
$('form').onsubmit = e => {e.preventDefault(); run();};
$('lang').onclick = () => {cn = !cn; render();};
for (const id of ['demo','match','short','duplicate']) $(id).onclick = () => example(id);
$('live').onclick = () => {
  if (demo) {
    demo = false;
    $('tx').readOnly = false;
    reset();
  }
};
// localStorage can lag across Chrome renderers, even after a Web Lock passes
// to the next tab. IndexedDB serializes the check and add across those tabs.
// Keep the original marker for older sessions and storage notifications.
function usage(key, reserve = false) {
  return new Promise((resolve, reject) => {
    if (localStorage.getItem(key) !== null) return resolve('EXISTING');
    const open = indexedDB.open('invoice-check:usage', 1);
    let expired = false, tx;
    const timeout = setTimeout(() => {
      expired = true;
      try { tx?.abort(); } catch { /* transaction already finished */ }
      reject(new Error('Storage timed out'));
    }, 5000);
    const failStorage = () => {
      clearTimeout(timeout);
      expired = true;
      reject(new Error('Browser storage unavailable'));
    };
    open.onblocked = open.onerror = failStorage;
    open.onupgradeneeded = () => {
      if (expired) return open.transaction.abort();
      open.result.createObjectStore('used');
    };
    open.onsuccess = () => {
      const db = open.result;
      if (expired) return db.close();
      let result = 'UNUSED';
      try {
        tx = db.transaction('used', reserve ? 'readwrite' : 'readonly');
        tx.onabort = failStorage;
        tx.oncomplete = () => {
          clearTimeout(timeout);
          resolve(result);
        };
        const store = tx.objectStore('used');
        const read = store.get(key);
        read.onsuccess = () => {
          try {
            if (read.result !== undefined || localStorage.getItem(key) !== null) {
              result = 'EXISTING';
            } else if (reserve) {
              const insert = store.add(true, key);
              insert.onsuccess = () => {
                try {
                  localStorage.setItem(key, '1');
                  result = 'CREATED';
                } catch {
                  tx.abort();
                }
              };
            }
          } catch {
            tx.abort();
          }
        };
      } catch {
        failStorage();
      } finally {
        // close() waits for any transaction already started on this connection.
        db.close();
      }
    };
  });
}
async function refreshUsage() {
  if (demo || pending || !latest || ['REUSED','PENDING','FAILED'].includes(latest.status)) return;
  const snapshot = latest;
  try {
    const status = await usage(prefix + snapshot.tx);
    if (status !== 'EXISTING' || latest !== snapshot || pending) return;
    // Keep this exact result's identity across an asynchronous export check.
    snapshot.status = 'REUSED';
    snapshot.localMark = 'EXISTING';
  } catch {
    if (latest !== snapshot || pending) return;
    latest = null;
    fail = true;
  }
  render();
}
window.addEventListener('storage',e=>{
  if (latest && e.key === prefix + latest.tx) refreshUsage();
});
window.addEventListener('focus',refreshUsage);
window.addEventListener('pageshow',refreshUsage);
$('save').onclick = async () => {
  if (demo || pending || latest?.status !== 'MATCH') return;
  const receipt = latest;
  const key = prefix + receipt.tx;
  pending = true;
  render();
  try {
    if (!navigator.locks?.request) throw new Error('Web Locks unavailable');
    const localMark = await navigator.locks.request(key, {signal:AbortSignal.timeout(5000)},
      () => usage(key, true));
    if (!['EXISTING','CREATED'].includes(localMark)) throw new Error('Unconfirmed mark');
    latest = {...receipt,status:'REUSED',localMark};
  } catch {
    latest = null;
    fail = 'mark';
  } finally {
    pending = false;
    render();
  }
};
$('export').onclick = async () => {
  if (pending || !latest) return;
  const snapshot = latest;
  await refreshUsage();
  if (pending || latest !== snapshot) return;
  const url = URL.createObjectURL(new Blob([JSON.stringify(latest,null,2)], {type:'application/json'}));
  const a = document.createElement('a');
  a.href = url;
  a.download = (demo ? 'example-' : '') + 'receipt-' + latest.tx.slice(0,10) + '.json';
  a.click();
  setTimeout(() => URL.revokeObjectURL(url),1000);
};
await example('match');
