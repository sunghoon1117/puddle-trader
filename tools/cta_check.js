/* CTA 순포지션 추정 모형(ta.js 의 TA.cta)이 실제 추세추종 펀드와 비슷하게 움직이는지 확인 → data/cta_check.json
     node tools/cta_check.js
   방법: 9개 시장에서 전날 추정 포지션 × 당일 수익률의 평균을 '모형 수익'으로 보고, 공개 추세추종(매니지드 퓨처스) ETF 의
   일간·주간(5일) 수익률과의 상관을 구한다. 상관이 높아도 실제 보유 규모를 맞힌다는 뜻은 아니다. */
'use strict';
const fs = require('fs'), path = require('path');
const ROOT = path.resolve(__dirname, '..'), TA = require(path.join(ROOT, 'ta.js'));
const MARKETS = ['SPY', 'QQQ', 'IWM', 'IEF', 'TLT', 'GC=F', 'CL=F', 'HG=F', 'DX-Y.NYB'], FUNDS = ['DBMF', 'KMLM', 'CTA'];

async function load(sym) {
  const r = await fetch(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(sym)}?range=10y&interval=1d`, { headers: { 'user-agent': 'puddle-trader/1.0 (personal research)' } });
  if (r.status === 403 || r.status === 429) throw new Error('blocked ' + r.status);
  const x = (await r.json()).chart.result[0], q = x.indicators.quote[0].close, adj = x.indicators.adjclose && x.indicators.adjclose[0].adjclose, m = new Map();
  x.timestamp.forEach((t, i) => { const v = adj ? adj[i] : q[i]; if (v > 0) m.set(new Date(t * 1000).toISOString().slice(0, 10), v); });
  await new Promise(z => setTimeout(z, 600));
  return { d: [...m.keys()], c: [...m.values()] };
}
const corr = (a, b) => { const n = a.length, ma = a.reduce((s, x) => s + x, 0) / n, mb = b.reduce((s, x) => s + x, 0) / n; let ab = 0, aa = 0, bb = 0; for (let i = 0; i < n; i++) { ab += (a[i] - ma) * (b[i] - mb); aa += (a[i] - ma) ** 2; bb += (b[i] - mb) ** 2; } return ab / Math.sqrt(aa * bb); };

(async () => {
  const model = new Map();   // 날짜 → 시장별 수익
  for (const s of MARKETS) {
    const p = await load(s), { pos } = TA.cta(p.c);
    for (let i = 251; i < p.c.length; i++) { if (pos[i - 1] == null || !(p.c[i - 1] > 0)) continue; const r = pos[i - 1] * (p.c[i] / p.c[i - 1] - 1); (model.get(p.d[i]) || model.set(p.d[i], []).get(p.d[i])).push(r); }
  }
  const out = { ver: TA.VERSION, made: new Date().toISOString().slice(0, 10), markets: MARKETS.length, funds: {} };
  for (const f of FUNDS) {
    const p = await load(f), a = [], b = []; let first = null, last = null;
    for (let i = 1; i < p.c.length; i++) { const m = model.get(p.d[i]); if (!m || m.length < 6) continue; a.push(m.reduce((s, x) => s + x, 0) / m.length); b.push(p.c[i] / p.c[i - 1] - 1); first ||= p.d[i]; last = p.d[i]; }
    if (a.length < 100) continue;
    const wk = x => { const o = []; for (let i = 0; i + 5 <= x.length; i += 5) o.push(x.slice(i, i + 5).reduce((s, v) => s + v, 0)); return o; };
    const half = a.length >> 1;
    out.funds[f] = { n: a.length, from: first, to: last, daily: +corr(a, b).toFixed(3), weekly: +corr(wk(a), wk(b)).toFixed(3), weeklyEarly: +corr(wk(a.slice(0, half)), wk(b.slice(0, half))).toFixed(3), weeklyLate: +corr(wk(a.slice(half)), wk(b.slice(half))).toFixed(3) };
    console.log(f, JSON.stringify(out.funds[f]));
  }
  fs.writeFileSync(path.join(ROOT, 'data/cta_check.json'), JSON.stringify(out));
})().catch(e => { console.error('실패:', e.message); process.exit(1); });
