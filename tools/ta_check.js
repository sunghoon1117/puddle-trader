/* 선 긋기 규칙의 과거 확인 → data/ta_check.json
     node tools/ta_check.js
   야후 일봉(시·고·저·종, 10년)을 받아, 매 거래일 그 날까지의 자료로만 선을 긋고(ta.js) 사건 뒤 수익률을 '아무 날'과 비교한다.
   사건 다음 거래일 종가에 샀다고 가정한다. 종목은 현재 살아남은 관심종목·지수·섹터 ETF 라 생존편향이 있다. */
'use strict';
const fs = require('fs'), path = require('path');
const ROOT = path.resolve(__dirname, '..'), TA = require(path.join(ROOT, 'ta.js'));
const UA = { 'user-agent': 'puddle-trader/1.0 (personal research)' };
const sleep = ms => new Promise(r => setTimeout(r, ms));

async function bars(sym) {
  const r = await fetch(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(sym)}?range=10y&interval=1d`, { headers: UA });
  if (r.status === 403 || r.status === 429) throw new Error('blocked ' + r.status);   // 우회하지 않고 중단
  if (!r.ok) throw new Error('HTTP ' + r.status);
  const x = (await r.json()).chart.result[0], q = x.indicators.quote[0], b = { d: [], o: [], h: [], l: [], c: [], v: [] };
  x.timestamp.forEach((t, i) => { if ([q.open[i], q.high[i], q.low[i], q.close[i]].every(v => v > 0)) { b.d.push(new Date(t * 1000).toISOString().slice(0, 10)); b.o.push(q.open[i]); b.h.push(q.high[i]); b.l.push(q.low[i]); b.c.push(q.close[i]); b.v.push(q.volume[i] || 0); } });
  return b;
}

const HZ = [20, 60], KINDS = ['downBreak', 'upBreak', 'supHold', 'resHold', 'dbot', 'dtop', 'ihs', 'hs'], GAP = 10;
function scan(b) {
  const n = b.c.length, ev = Object.fromEntries(KINDS.map(k => [k, []])), base = Object.fromEntries(HZ.map(h => [h, { n: 0, w: 0, s: 0 }])), last = {};
  const fwd = (t, h) => t + 1 + h < n ? b.c[t + 1 + h] / b.c[t + 1] - 1 : null;
  let prev = null;
  for (let t = TA.WIN; t < n - 1 - HZ[0]; t++) {
    const A = TA.lines(b, t);
    for (const h of HZ) { const r = fwd(t, h); if (r != null) { base[h].n++; base[h].s += r; if (r > 0) base[h].w++; } }
    const hits = TA.events(b, A).concat(prev ? TA.touches(b, prev, t) : []);
    for (const k of hits) { if (last[k] != null && t - last[k] < GAP) continue; last[k] = t; ev[k].push({ r: HZ.map(h => fwd(t, h)) }); }
    prev = A;
  }
  return { ev, base };
}

(async () => {
  const uni = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/universe.json'), 'utf8'));
  const syms = [...new Set([...uni.watch.map(w => w.sym), 'IWM', 'XLK', 'XLF', 'XLE', 'XLV', 'XLY', 'XLP', 'XLI', 'XLB', 'XLU'])];
  const parts = [], used = []; let from = '9999', to = '';
  for (const s of syms) {
    let b; try { b = await bars(s); } catch (e) { if (/blocked/.test(e.message)) throw e; console.log('건너뜀', s, e.message); continue; }
    await sleep(700);
    if (b.c.length < TA.WIN + 100) { console.log('자료 부족', s, b.c.length); continue; }
    const t0 = Date.now(); parts.push(scan(b)); used.push(s);
    if (b.d[TA.WIN] < from) from = b.d[TA.WIN]; if (b.d.at(-1) > to) to = b.d.at(-1);
    console.log(s, b.c.length, '봉', Date.now() - t0, 'ms');
  }
  const kinds = {};
  for (const k of KINDS) {
    const o = { n: 0 };
    HZ.forEach((h, hi) => {
      let n = 0, w = 0, s = 0, bw = 0, bm = 0;   // 기준선은 사건 수로 가중한 같은 종목의 '아무 날'
      for (const p of parts) { const rs = p.ev[k].map(e => e.r[hi]).filter(r => r != null); if (!rs.length) continue; const B = p.base[h]; n += rs.length; w += rs.filter(r => r > 0).length; s += rs.reduce((a, r) => a + r, 0); bw += rs.length * B.w / B.n; bm += rs.length * B.s / B.n; }
      o['h' + h] = n ? { n, win: w / n, mean: s / n, baseWin: bw / n, baseMean: bm / n } : null; o.n = Math.max(o.n, n);
    });
    kinds[k] = o;
  }
  const out = { ver: TA.VERSION, made: new Date().toISOString().slice(0, 10), from, to, symbols: used.length, kinds };
  fs.writeFileSync(path.join(ROOT, 'data/ta_check.json'), JSON.stringify(out));
  const pc = v => (v * 100).toFixed(1) + '%';
  for (const k of KINDS) for (const h of HZ) { const x = kinds[k]['h' + h]; if (x) console.log(k.padEnd(10), h + '일', 'n=' + x.n, '상승', pc(x.win), '(아무 날', pc(x.baseWin) + ')', '평균', pc(x.mean), '(', pc(x.baseMean), ')'); }
})().catch(e => { console.error('실패:', e.message); process.exit(1); });
