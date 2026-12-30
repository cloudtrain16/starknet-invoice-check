// Run with Playwright Core and a local Chrome. All RPC responses use the public fixture.
const { chromium } = require('playwright-core');
const { test: nodeTest, before, after } = require('node:test');
// Node applies the CLI timeout to the whole test file too. Keep each
// scenario bounded separately from the shared Chrome launch and teardown.
const test = (title, scenario) => nodeTest(title, { timeout: 30000 }, scenario);
const assert = require('node:assert/strict');
const path = require('node:path');
const http = require('node:http');
const fs = require('node:fs/promises');
const tx = require('../examples/mainnet.json');
const key = 'invoice-check:mainnet:v1:' + tx.transaction_hash;
const rpc = 'https://starknet-rpc.publicnode.com/';
let server, browser, root;
before(async () => {
  const files = ['index.html','app.mjs','check.mjs','style.css','examples/mainnet.json',
    'pilot/index.html','pilot/pilot.css','pilot/pilot.mjs','pilot/cases.json'];
  server = http.createServer(async (req,res) => {
    const item = req.url.slice(1).split('?')[0];
    const file = item === '' || item.endsWith('/') ? item+'index.html' : item;
    if (!files.includes(file)) return res.writeHead(404).end();
    const type = {'.css':'text/css','.mjs':'text/javascript','.json':'application/json','.html':'text/html'}[path.extname(file)];
    try {
      res.writeHead(200,{'Content-Type':type+'; charset=utf-8'}).end(await fs.readFile(path.join(__dirname,'..',file)));
    } catch { res.destroy(); }
  });
  await new Promise(resolve => server.listen(0,'127.0.0.1',resolve));
  root = process.env.TEST_URL || 'http://127.0.0.1:'+server.address().port+'/';
  browser = await chromium.launch({executablePath:process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless:true});
});
after(async () => {
  await browser?.close();
  server?.close();
});
async function result(page,title) {
  await page.waitForFunction(t=>document.querySelector('#status b')?.textContent.includes(t),title,{timeout:3500});
}
async function tab(context,live=true) {
  const page = await context.newPage();
  await page.goto(root);
  await result(page,'Amount matches');
  if (live) await page.click('#live');
  return page;
}
async function submit(p) {
  await p.click('#submit');
  await p.waitForFunction(()=>!document.querySelector('#fields').disabled);
}
async function setup(t,intercept=async()=>{}) {
  const ctx=await browser.newContext({locale:'en-US',acceptDownloads:true});
  ctx.setDefaultTimeout(5000);
  t.after(()=>ctx.close());
  await ctx.route(rpc,async route=>{
    const {method,id}=route.request().postDataJSON();
    await intercept(method);
    const data={starknet_chainId:'0x534e5f4d41494e',starknet_getTransactionReceipt:tx,
      starknet_getBlockWithTxHashes:{block_hash:tx.block_hash,block_number:tx.block_number,status:tx.finality_status,transactions:[tx.transaction_hash]}};
    if (!Object.hasOwn(data,method)) return route.abort();
    await route.fulfill({json:{jsonrpc:'2.0',id,result:data[method]}});
  });
  return ctx;
}
async function exported(p) {
  const [file]=await Promise.all([p.waitForEvent('download'),p.click('#export')]);
  return JSON.parse(await fs.readFile(await file.path(),'utf8'));
}
test('a live match goes stale when a different tab marks the same receipt',async t=>{
  const ctx=await setup(t);
  const a=await tab(ctx), b=await tab(ctx);
  await Promise.all([submit(a),submit(b)]);
  await result(a,'Amount matches'); await result(b,'Amount matches');
  await a.click('#save');
  await result(b,'Already used');
  assert.equal(await b.isVisible('#save'),false);
  assert.equal((await exported(b)).status,'REUSED');
  await b.reload();
  await result(b,'Amount matches'); // the demo stays independent
  await b.click('#live');
  await submit(b);
  await result(b,'Already used');
});
test('a mark that arrives while a receipt is loading wins over the RPC response',async t=>{
  const started=Promise.withResolvers(), resume=Promise.withResolvers();
  let block=false;
  const ctx=await setup(t,async method=>{
    if (block && method==='starknet_getTransactionReceipt') {
      started.resolve();
      await resume.promise;
    }
  });
  const a=await tab(ctx), b=await tab(ctx);
  await submit(a);
  block=true;
  await b.click('#submit');
  await started.promise;
  try {await a.click('#save');} finally {resume.resolve();}
  await result(b,'Already used');
  assert.equal((await exported(b)).status,'REUSED');
});
test('simultaneous clicks produce exactly one new mark, even without storage events',async t=>{
  const ctx=await setup(t);
  await ctx.addInitScript(()=>{
    window.addEventListener('storage',e=>e.stopImmediatePropagation(),true);
    window.actualWrites=0;
    const set=Storage.prototype.setItem;
    Storage.prototype.setItem=function(...args) {window.actualWrites++;return set.apply(this,args);};
  });
  const tabs=await Promise.all(Array.from({length:4},()=>tab(ctx)));
  await Promise.all(tabs.map(submit));
  await Promise.all(tabs.map(p=>result(p,'Amount matches')));
  await Promise.all(tabs.map(p=>p.evaluate(()=>document.querySelector('#save').click())));
  await Promise.all(tabs.map(p=>p.waitForFunction(()=>!document.querySelector('#fields').disabled)));
  const writes=await Promise.all(tabs.map(p=>p.evaluate(()=>window.actualWrites)));
  assert.equal(writes.reduce((s,n)=>s+n,0),1);
  const out=await Promise.all(tabs.map(exported));
  assert.equal(out.filter(r=>r.localMark==='CREATED').length,1);
  assert.equal(out.filter(r=>r.status==='REUSED').length,4);
});
test('a legacy mark is rechecked on export even without a storage event',async t=>{
  const ctx=await setup(t), a=await tab(ctx);
  await submit(a);
  await a.evaluate(k=>localStorage.setItem(k,'1'),key);
  const row=await exported(a);
  assert.equal(row.status,'REUSED');
  assert.equal(await a.isVisible('#save'),false);
});
test('a missing lock facility cannot create a mark',async t=>{
  const ctx=await setup(t);
  await ctx.addInitScript(()=>Object.defineProperty(navigator,'locks',{value:undefined}));
  const p=await tab(ctx);
  await submit(p);
  await p.click('#save');
  assert.equal(await p.evaluate(k=>localStorage.getItem(k),key),null);
  await result(p,'Unable to mark');
});
test('blocked storage cannot be reported as a successful mark',async t=>{
  const ctx=await setup(t),a=await tab(ctx);
  await submit(a);
  await a.evaluate(()=>{Storage.prototype.setItem=()=>{throw new Error('quota');};});
  await a.click('#save');
  await result(a,'Unable to mark');
  assert.equal(await a.isVisible('#save'),false);
  assert.equal(await a.evaluate(k=>localStorage.getItem(k),key),null);
});
test('a bilingual public inquiry never carries transaction or invoice data',async t=>{
  const ctx=await setup(t);
  const p=await tab(ctx);
  await p.setViewportSize({width:360,height:800});
  await p.fill('#amount','999.224499');
  await p.click('#lang');
  const link=p.locator('#integration a[target=_blank]');
  assert.equal(await link.count(),1);
  assert.match(await link.innerText(),/接入/);
  assert.match(await p.locator('#integration').innerText(),/公开/);
  assert.equal(await link.getAttribute('href'),'https://github.com/cloudtrain16/starknet-invoice-check/issues/new?template=integration.yml');
  assert.equal(await link.getAttribute('rel'),'noreferrer');
  assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth <= window.innerWidth));
  await p.click('#lang');
  assert.match(await link.innerText(),/integration/);
});

test('team examples open without carrying the current invoice or calling a payment API',async t=>{
  const ctx=await setup(t);
  const p=await tab(ctx,false);
  await p.fill('#amount','999.224499');
  const link=p.locator('#open-samples');
  assert.equal(await link.count(),1);
  assert.equal(await link.getAttribute('href'),'./pilot/');
  const origin=new URL(root).origin;
  const unexpected=[];
  p.on('request',req=>{
    if(new URL(req.url()).origin!==origin||req.method()!=='GET'||req.url().includes('999.224499'))unexpected.push(req.url());
  });
  await link.click();
  await p.locator('#sample-report').waitFor();
  assert.equal(p.url(),new URL('./pilot/',root).href);
  assert.match(await p.locator('#verdict').innerText(),/0.60/);
  assert.equal(await p.locator('#contact').getAttribute('href'),'https://github.com/cloudtrain16/starknet-invoice-check/issues/new?template=integration.yml');
  assert.equal(await p.locator('#contact').getAttribute('rel'),'noreferrer');
  assert.equal(await p.locator('#contact').getAttribute('target'),'_blank');
  assert.deepEqual(unexpected,[]);
});

test('a double click on sample export requests one file and the next export is enabled again',async t=>{
  const ctx=await setup(t);
  const p=await ctx.newPage();
  await p.goto(new URL('pilot/#close',root).href);
  await p.locator('#sample-report').waitFor();
  const burst=await p.evaluate(()=>{
    const b=document.querySelector('#download');
    let requests=0;
    const click=HTMLAnchorElement.prototype.click;
    HTMLAnchorElement.prototype.click=function(){if(this.download)requests++;};
    try { b.click(); b.click(); } finally { HTMLAnchorElement.prototype.click=click; }
    return {requests,disabled:b.disabled};
  });
  assert.deepEqual(burst,{requests:1,disabled:true});
  await p.locator('#download:enabled').waitFor();
});

test('each paid pilot scenario and comparison downloads only its own synthetic record',async t=>{
  const ctx=await setup(t);
  const p=await ctx.newPage();
  const data=JSON.parse(await fs.readFile(path.join(__dirname,'../pilot/cases.json'),'utf8'));
  const keys=['fees','short','address','claim','rounding','close'];
  const labels=[['0.60','matches'],['0.01','matches'],['B','matches'],['conflict','One review'],['Neither','Order B'],['One transfer','Two transfers']];
  const errors=[];
  p.on('pageerror',err=>errors.push(err.message));
  await p.goto(new URL('pilot/#claim',root).href);
  await p.locator('#sample-report').waitFor();
  assert.equal(await p.locator('[aria-current=page]').getAttribute('href'),'#claim');
  for(const [i,k] of keys.entries()){
    await p.locator('a[href="#'+k+'"]').click();
    await p.waitForFunction(key=>document.querySelector('#sample-report').dataset.scenario===key,k);
    for(const mode of [0,1]){
      await p.click('#case-'+mode);
      assert.ok((await p.locator('#verdict').innerText()).includes(labels[i][mode]));
      const [file]=await Promise.all([p.waitForEvent('download'),p.click('#download')]);
      assert.match(file.suggestedFilename(),/^synthetic-.*\.json$/);
      assert.deepEqual(JSON.parse(await fs.readFile(await file.path(),'utf8')),data[k][mode]);
      assert.ok((await p.locator('#brief').innerText()).length>40);
      assert.equal(await p.locator('a#contact').count(),1);
    }
  }
  assert.deepEqual(errors,[]);
});

test('rounding link opens both exact differences and a one-receipt comparison',async t=>{
  const ctx=await setup(t);
  const p=await ctx.newPage();
  await p.goto(new URL('pilot/#rounding',root).href);
  await p.locator('#sample-report').waitFor();
  assert.equal(await p.locator('#sample-report').getAttribute('data-scenario'),'rounding');
  assert.match(await p.locator('#facts').innerText(),/25\.010[\s\S]*25\.012[\s\S]*0\.002[\s\S]*25\.014[\s\S]*0\.004/);
  await p.click('#case-1');
  assert.match(await p.locator('#verdict').innerText(),/Order B/);
  await p.click('#lang');
  assert.match(await p.locator('#detail').innerText(),/人工/);
  await p.click('#case-0');
  assert.match(await p.locator('#verdict').innerText(),/不足/);
});

test('closing example separates replay from two payments in both languages',async t=>{
  const ctx=await setup(t);
  const p=await ctx.newPage();
  await p.goto(new URL('pilot/#close',root).href);
  await p.locator('#sample-report').waitFor();
  assert.equal(await p.locator('#sample-report').getAttribute('data-scenario'),'close');
  assert.match(await p.innerText('#facts'),/25\.012 USDC/);
  assert.doesNotMatch(await p.innerText('#facts'),/50\.024/);
  await p.click('#case-1');
  // The text changes immediately. Its contrasting background must change with it.
  assert.equal(await p.locator('#case-1').evaluate(b=>getComputedStyle(b).transitionDuration),'0s');
  assert.match(await p.innerText('#facts'),/50\.024 USDC/);
  assert.match(await p.innerText('#detail'),/refund/);
  await p.click('#lang');
  assert.match(await p.innerText('#detail'),/退款/);
  await p.click('#case-0');
  assert.doesNotMatch(await p.innerText('#facts'),/50\.024/);
  assert.match(await p.innerText('#verdict'),/一笔/);
});

test('pilot on narrow Chinese screens handles unknown links and keeps a safe printable page',async t=>{
  const ctx=await setup(t);
  const p=await ctx.newPage();
  await p.setViewportSize({width:350,height:760});
  await p.goto(new URL('pilot/#constructor',root).href);
  await p.locator('#sample-report').waitFor();
  assert.equal(await p.locator('#sample-report').getAttribute('data-scenario'),'fees');
  await p.click('#lang');
  for(const k of ['fees','address','short','claim','rounding','close']){
    await p.locator('a[href="#'+k+'"]').click();
    await p.waitForFunction(key=>document.querySelector('#sample-report').dataset.scenario===key,k);
    assert.match(await p.locator('#brief').innerText(),/试点/);
    assert.match(await p.locator('#contact').innerText(),/咨询/);
    assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth <= window.innerWidth));
  }
  await p.emulateMedia({media:'print'});
  assert.equal(await p.locator('#sample-report').isVisible(),true);
  assert.equal(await p.locator('#download').isVisible(),false);
  assert.match(await p.locator('body').innerText(),/虚构/);
});

test('missing case data never presents a verdict or a downloadable result',async t=>{
  const ctx=await setup(t);
  await ctx.route('**/pilot/cases.json',route=>route.fulfill({status:503,body:'Unavailable'}));
  const p=await ctx.newPage();
  await p.goto(new URL('pilot/',root).href);
  await p.locator('#load-error').waitFor();
  assert.equal(await p.locator('#sample-report').isVisible(),false);
  assert.equal(await p.locator('#download').isVisible(),false);
});

// Simulate a renderer that has not received the latest localStorage value.
// Its authoritative read and insert must still use the same transaction key.
test('stale browser storage cannot produce a second creator or a fresh match',async t=>{
  const ctx=await setup(t);
  await ctx.addInitScript(k=>{
    window.addEventListener('storage',e=>e.stopImmediatePropagation(),true);
    const get=Storage.prototype.getItem, set=Storage.prototype.setItem;
    window.keyWrites=0;
    Storage.prototype.getItem=function(q){return q===k ? null : get.apply(this,arguments);};
    Storage.prototype.setItem=function(q){if(q===k)window.keyWrites++; return set.apply(this,arguments);};
  },key);
  const a=await tab(ctx), b=await tab(ctx), c=await tab(ctx);
  await Promise.all([submit(a),submit(b),submit(c)]);
  await a.click('#save');
  await result(a,'Marked used here');
  // Invoke a second already-rendered action without a focus or storage event.
  await b.evaluate(()=>document.querySelector('#save').click());
  await b.waitForFunction(()=>!document.querySelector('#fields').disabled);
  assert.equal(await b.evaluate(()=>window.keyWrites),0);
  assert.equal((await exported(b)).localMark,'EXISTING');
  assert.equal((await exported(c)).status,'REUSED');
  await c.reload();
  await result(c,'Amount matches');
  await c.click('#live');
  await submit(c);
  await result(c,'Already used');
  assert.equal((await exported(a)).localMark,'CREATED');
});
test('a failed legacy write aborts the new record, so a clean retry is possible',async t=>{
  const ctx=await setup(t),a=await tab(ctx);
  await submit(a);
  await a.evaluate(()=>{Storage.prototype.setItem=()=>{throw new Error('simulated quota');};});
  await a.click('#save');
  await result(a,'Unable to mark');
  const b=await tab(ctx);
  await submit(b);
  await result(b,'Amount matches');
  await b.click('#save');
  await result(b,'Marked used here');
});
test('when the transaction store cannot be read, live checks fail closed',async t=>{
  const ctx=await setup(t);
  await ctx.addInitScript(()=>Object.defineProperty(window,'indexedDB',{value:undefined}));
  const p=await tab(ctx);
  await submit(p);
  await result(p,'Unable to verify');
  assert.equal(await p.isVisible('#save'),false);
  assert.equal(await p.isVisible('#export'),false);
  await p.click('#demo');
  await result(p,'Amount matches');
});
