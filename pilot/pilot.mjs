const el = (id) => document.getElementById(id);
let zh = navigator.language.startsWith('zh'),
  samples,
  selected,
  mode = 0;
const pick = (en, cn) => (zh ? cn : en);
const tabs = [...document.querySelectorAll('.tabs a')];
const texts = [...document.querySelectorAll('[data-cn]')];
for (const n of texts) n.dataset.en = n.textContent;
const names = tabs.map((a) => a.hash.slice(1));
const num = (x) => x.replace(/(\.\d{2})0{4}$/, '$1');
const usd = (x) => num(x) + ' USDC';
const mills = (value) => value.replace(/(\.\d{3})000$/, '$1') + ' USDC';
const deposit = (addr) => (addr === '0xb2' ? 'A' : 'B');

function details(trial) {
  const { result: r, order: o, review, scenario: key } = trial;
  const gap = r.difference.replace(/^-/, '');
  const line = (en, cn, value) => [pick(en, cn), value];
  if (key === 'close') {
    const { close, secondResult } = trial;
    const repeated = secondResult.status === 'REUSED';
    return {
      heading: pick('One order, one transfer or two?', '一张订单，收到一笔还是两笔？'),
      toggles: [pick('Same hash twice', '同一哈希出现两次'), pick('Two distinct hashes', '两个不同哈希')],
      tone: repeated ? 'neutral' : 'warn',
      verdict: repeated
        ? pick('One transfer observed twice', '一笔转账，记录了两次')
        : pick('Two transfers for review', '两笔转账，待人工核对'),
      detail: repeated
        ? pick(
            'Keep both observations. Count the transfer once and verify the order before posting.',
            '两次记录都保留，同一笔转账只计一次。入账前核实原订单。',
          )
        : pick(
            'Keep both receipts. Review the sale with the shop before assigning either payment or making any refund.',
            '保留两张收据，先和商户核对原订单。这里不自动归单或退款。',
          ),
      fields: [
        line('One order due', '单张订单应收', mills(r.due)),
        line('Observed hashes', '两次记录的哈希', r.tx + ' / ' + secondResult.tx),
        line('Unique transfers', '不同转账笔数', String(close.receipts.length)),
        line('Total received', '日结合计实收', mills(close.gross)),
        line('Above order amount', '超出应收', mills(close.excess)),
      ],
      brief: pick(
        'Could you quote a paid daily reconciliation pilot with a reproducible report for repeated notifications and separate payments?',
        '请为付费日结核对试点报价。我们需要一份可以复验的报告，区分重复通知和两笔独立付款。',
      ),
    };
  }
  if (key === 'rounding') {
    const b = trial.comparison;
    const exact = b.status === 'MATCH';
    const delta = (row) => (row.status === 'OVER' ? '+' : '') + mills(row.difference);
    return {
      heading: pick('Which order fits this deposit?', '一笔收款，符合哪张订单？'),
      toggles: [pick('Rounded to cents', '取整到分'), pick('Exact amount', '精确付款')],
      tone: exact ? 'neutral' : 'warn',
      verdict: exact
        ? pick('Order B matches the amount', '金额与订单 B 相符')
        : pick('Neither amount matches', '两张订单都不足额'),
      detail: exact
        ? pick(
            'Only the amount matches. Check the original order and payment reference before assigning the transfer.',
            '金额相符，仍需人工核对原订单和付款凭据，再决定款项归属。',
          )
        : pick(
            'One receipt, two comparisons. Leave the transfer unassigned. A smaller gap alone cannot identify the order.',
            '同一笔收款分别对照两张订单，保留给人工判断。差额更小也不能确定订单归属。',
          ),
      fields: [
        line('Received once', '单笔实收', mills(r.received)),
        line('Order A due', '订单 A 应收', mills(r.due)),
        line('Difference for A', '对比 A 的差额', delta(r)),
        line('Order B due', '订单 B 应收', mills(b.due)),
        line('Difference for B', '对比 B 的差额', delta(b)),
        line('Order assignment', '收款归属', pick('Unassigned', '未归单')),
      ],
      brief: pick(
        'Could you quote a paid pilot for rounded USDC payments? We need a repeatable report comparing one known receipt with two fictional orders.',
        '请为 USDC 取整差额复核试点报价。我们需要一份可以复验的报告，把一笔已知收款分别与两张虚构订单核对。',
      ),
    };
  }
  if (key === 'claim') {
    const disputed = review.afterReopen.A === 'CONFLICT';
    return {
      heading: pick('Who can claim this payment?', '这笔付款该归谁？'),
      toggles: [pick('Two accounts', '两个账户认领'), pick('Same account twice', '同一账户重试')],
      tone: disputed ? 'warn' : 'neutral',
      verdict: disputed
        ? pick('Claim conflict', '认领冲突')
        : pick('One review record', '只保留一条复核记录'),
      detail: disputed
        ? pick(
            'Both claims stay on hold after the database reopens. A matching amount cannot establish which account should be credited.',
            '重新打开数据库后，两个申请仍需复核。仅凭金额无法确定应该给谁入账。',
          )
        : pick(
            'Retrying the same claim leaves a single pending review after restart. No account is credited.',
            '同一申请重试后，重启数据库仍只有一条待复核记录。未给账户入账。',
          ),
      fields: [
        line('One transfer', '单笔转账', usd(r.received)),
        line('Attempts', '申请顺序', review.attempts.join(' → ')),
        line('Stored records', '复核记录', review.rows),
        ...Object.entries(review.afterReopen).map(([k, v]) =>
          line('Account ' + k + ' after restart', '重启后账户 ' + k, v),
        ),
      ],
      brief: pick(
        'Could you quote a paid pilot comparing a retry with a second account claiming the same transfer? We need to see the review state after restart.',
        '请为付费试点报价。我们想对比同一账户重试和另一账户认领同一笔转账，查看重启后各自的复核状态。',
      ),
    };
  }
  const exact = r.status === 'MATCH';
  if (key === 'address') {
    return {
      heading: pick('Did order A receive the funds?', '订单 A 的地址收到款了吗？'),
      toggles: [pick('Receipt for B', '转给 B 的收据'), pick('Receipt for A', '转给 A 的收据')],
      tone: exact ? 'ok' : 'warn',
      verdict: exact
        ? pick('Address A matches', '收款地址 A 相符')
        : pick('Payment went to B', '这笔款转给了 B'),
      detail: exact
        ? pick(
            'The transfer reached A for the expected amount. Check the order reference before posting.',
            '这笔转账到达了 A，金额相符。入账前仍需核实订单。',
          )
        : pick(
            'The amount is right for either order. Only B received this transfer. Keep order A open for review.',
            '两张订单金额相同，这一笔只转到了 B。订单 A 仍需核查。',
          ),
      fields: [
        line('Order A expects', '订单 A 应收', usd(r.due)),
        line('Transfer amount', '转账金额', usd(o.sent)),
        line('Expected address', '预期地址', 'A · ' + r.recipient),
        line('Actual destination', '实际收款地址', deposit(o.transferTo) + ' · ' + o.transferTo),
        line('Received at A', '地址 A 收到', usd(r.received)),
      ],
      brief: pick(
        'Could you quote a paid pilot with two equal orders and two deposit addresses? We need a report that identifies the receipt for each address.',
        '请为付费试点报价。两张同额订单各用一个收款地址，我们希望从报告中看出每个地址对应的收据。',
      ),
    };
  }
  const fees = key === 'fees';
  const toggle = fees ? pick('Principal only', '只付本金') : pick('One cent short', '少付一分');
  return {
    heading: fees
      ? pick('Was the fee covered?', '付款含手续费吗？')
      : pick('Was the first payment enough?', '第一笔款足额吗？'),
    toggles: [toggle, pick('Full amount', '足额支付')],
    tone: exact ? 'ok' : 'warn',
    verdict: exact
      ? pick('Amount matches', '金额相符')
      : pick('Short by ' + usd(gap), '少收 ' + usd(gap)),
    detail: fees
      ? pick(
          'The amount due includes the fee. Check the payout separately in the order system.',
          '应收总额包含手续费。后续放款状态需另查订单系统。',
        )
      : pick(
          'Only the first transfer is included. Check the order history for any later top-up or refund.',
          '只核对首笔转账。后续补差或退款需要另查订单记录。',
        ),
    fields: [
      ...(fees
        ? [line('Principal', '本金', usd(o.principal)), line('Fee', '手续费', usd(o.fee))]
        : []),
      line('Total due', '应收总额', usd(r.due)),
      line('Received', '实收金额', usd(r.received)),
      line('Difference', '差额', usd(r.difference)),
      ...(!fees ? [line('Transfer count', '转账笔数', '1'), line('Result', '结果', r.status)] : []),
    ],
    brief: fees
      ? pick(
          'Could you quote a paid pilot that compares a fee-inclusive amount with a Starknet receipt? We need the exact difference in USDC.',
          '请为付费试点报价。我们想把含手续费的应收额与 Starknet 转账收据核对，精确算出 USDC 差额。',
        )
      : pick(
          'Could you quote a paid pilot for first-payment shortfalls? We need an export showing the amount due, the first receipt and the difference.',
          '请为付费试点报价。我们想复核首笔付款不足的情况，导出应收额、首笔实收和差额。',
        ),
  };
}
function render() {
  document.documentElement.lang = zh ? 'zh-CN' : 'en';
  el('lang').textContent = pick('中文', 'English');
  texts.forEach((t) => {
    t.textContent = zh ? t.dataset.cn : t.dataset.en;
  });
  if (!samples) return;
  const v = details(samples[selected][mode]);
  const report = el('sample-report');
  report.dataset.scenario = selected;
  for (const a of tabs) {
    if (a.hash === '#' + selected) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  }
  el('case-number').textContent = [names.indexOf(selected) + 1, names.length]
    .map((n) => String(n).padStart(2, '0'))
    .join(' / ');
  for (const i of [0, 1]) {
    el('case-' + i).textContent = v.toggles[i];
    el('case-' + i).setAttribute('aria-pressed', String(i === mode));
  }
  for (const k of ['heading', 'verdict', 'detail', 'brief']) el(k).textContent = v[k];
  el('outcome').dataset.tone = v.tone;
  el('facts').replaceChildren(
    ...v.fields.map(([label, value]) => {
      const row = document.createElement('div');
      const field = document.createElement('dt'),
        data = document.createElement('dd');
      field.textContent = label;
      data.textContent = value;
      row.append(field, data);
      return row;
    }),
  );
  el('copied').textContent = '';
  report.hidden = false;
}
function switchCase() {
  const fragment = location.hash.slice(1);
  selected = names.includes(fragment) ? fragment : 'fees';
  mode = 0;
  render();
}
el('lang').onclick = () => {
  zh = !zh;
  render();
};
for (const i of [0, 1])
  el('case-' + i).onclick = () => {
    mode = i;
    render();
  };
el('print').onclick = () => window.print();
el('copy').onclick = async () => {
  try {
    await navigator.clipboard.writeText(el('brief').textContent);
    el('copied').textContent = pick('Copied', '已复制');
  } catch {
    el('copied').textContent = pick(
      'Select the sample request and copy it manually.',
      '请选中询问示例后手动复制。',
    );
  }
};
el('download').onclick = () => {
  // Avoid duplicate requests on a double click. Repeated rapid downloads
  // can also be dropped by browsers without reporting an error to the page.
  const button = el('download');
  if (button.disabled) return;
  button.disabled = true;
  setTimeout(() => { button.disabled = false; }, 250);
  const text = JSON.stringify(samples[selected][mode], null, 2) + '\n';
  const href = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  const link = document.createElement('a');
  link.download = 'synthetic-' + selected + '-' + (mode + 1) + '.json';
  link.href = href;
  link.click();
  setTimeout(() => URL.revokeObjectURL(href), 1000);
};
render();
try {
  const response = await fetch('./cases.json', {
    credentials: 'omit',
    referrerPolicy: 'no-referrer',
  });
  if (!response.ok) throw Error('Missing samples');
  const data = await response.json();
  for (const name of names) {
    if (!Array.isArray(data[name]) || data[name].length !== 2) throw Error('Missing sample pair');
    for (const trial of data[name]) {
      if (!trial.synthetic || trial.scenario !== name) throw Error('Wrong sample');
      details(trial);
    }
  }
  samples = data;
  switchCase();
  window.addEventListener('hashchange', switchCase);
} catch {
  samples = undefined;
  el('sample-report').hidden = true;
  el('load-error').hidden = false;
}
