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

const SPLIT = '2022-06-01';   // 앞·뒤 기간 나눔(두 기간 모두 같은 방향인지 확인)
const HZ = [20, 60], KINDS = ['downBreak', 'upBreak', 'supHold', 'resHold', 'dbot', 'dtop', 'ihs', 'hs', 'gcLong', 'dcLong', 'gcShort', 'dcShort', 'bbLow', 'bbHigh', 'rsiUp', 'macdUp', 'macdDown', 'cciUp', 'mfiUp', 'tsiUp', 'ltDown', 'ltUp'], GAP = 10;
const corr = (a, b) => { let n = 0, x = 0, y = 0, xx = 0, yy = 0, xy = 0; for (let i = 0; i < a.length; i++) { const p = a[i], q = b[i]; if (p == null || q == null) continue; n++; x += p; y += q; xx += p * p; yy += q * q; xy += p * q; } return n > 100 ? (xy - x * y / n) / Math.sqrt((xx - x * x / n) * (yy - y * y / n)) : null; };
const CORR = {};
function scan(b) {
  const n = b.c.length, ev = Object.fromEntries(KINDS.map(k => [k, []])), base = Object.fromEntries(HZ.flatMap(h => [h, 'early' + h, 'late' + h].map(k => [k, { n: 0, w: 0, s: 0 }]))), last = {};
  const fwd = (t, h) => t + 1 + h < n ? b.c[t + 1 + h] / b.c[t + 1] - 1 : null;
  const rsi = TA.rsiAll(b.c), macd = TA.macdAll(b.c), cci = TA.cci(b), mfi = TA.mfi(b), tsi = TA.tsi(b.c), bb = TA.bollinger(b.c), ma = Object.fromEntries([20, 50, 200].map(k => [k, TA.sma(b.c, k)]));
  const level = (a, v, t) => a[t] != null && a[t - 1] != null && a[t - 1] <= v && a[t] > v;
  // 지표끼리의 상관(1 에 가까우면 같은 정보): MACD 는 가격으로 나눠 비교
  const series = { RSI: rsi, CCI: cci, MFI: mfi, TSI: tsi.line, MACD: macd.line.map((v, i) => v == null ? null : v / b.c[i]) }, names = Object.keys(series);
  for (let i = 0; i < names.length; i++) for (let j = i + 1; j < names.length; j++) { const r = corr(series[names[i]], series[names[j]]); if (r != null) (CORR[names[i] + '·' + names[j]] ||= []).push(r); }
  let prev = null, long = null;
  for (let t = TA.WIN; t < n - 1 - HZ[0]; t++) {
    const A = TA.lines(b, t);
    if (t % 5 === 0 || !long) long = TA.longLines(b, t);   // 장기선은 주 단위로 다시 긋는다
    for (const h of HZ) { const r = fwd(t, h); if (r == null) continue; for (const B of [base[h], base[(b.d[t] >= SPLIT ? 'late' : 'early') + h]]) { B.n++; B.s += r; if (r > 0) B.w++; } }
    const hits = TA.events(b, A).concat(prev ? TA.touches(b, prev, t) : []);
    for (const [f, s, up, dn] of [[50, 200, 'gcLong', 'dcLong'], [20, 50, 'gcShort', 'dcShort']]) { const x = TA.crossAt(ma[f], ma[s], t); if (x) hits.push(x > 0 ? up : dn); }
    if (TA.crossAt(b.c, bb.dn, t) > 0) hits.push('bbLow'); if (TA.crossAt(b.c, bb.up, t) > 0) hits.push('bbHigh');
    if (level(rsi, 30, t)) hits.push('rsiUp'); if (level(cci, -100, t)) hits.push('cciUp'); if (level(mfi, 20, t)) hits.push('mfiUp');
    const mx = TA.crossAt(macd.line, macd.sig, t); if (mx) hits.push(mx > 0 ? 'macdUp' : 'macdDown'); if (TA.crossAt(tsi.line, tsi.sig, t) > 0) hits.push('tsiUp');
    if (long) for (const [L, dir, k] of [[long.down, 1, 'ltDown'], [long.up, -1, 'ltUp']]) if (L && t > L.z && (b.c[t] - L.at(t)) * dir > 0 && (b.c[t - 1] - L.at(t - 1)) * dir <= 0) hits.push(k);   // 장기선을 종가로 넘음/깸
    for (const k of hits) { if (last[k] != null && t - last[k] < GAP) continue; last[k] = t; ev[k].push({ r: HZ.map(h => fwd(t, h)), late: b.d[t] >= SPLIT }); }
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
      for (const seg of ['early', 'late']) {   // 기간별 '아무 날'과의 승률 차이
        let m = 0, d = 0; for (const p of parts) { const rs = p.ev[k].filter(e => e.late === (seg === 'late') && e.r[hi] != null); const B = p.base[seg + h]; if (!rs.length || !B.n) continue; m += rs.length; d += rs.filter(e => e.r[hi] > 0).length - rs.length * B.w / B.n; }
        if (o['h' + h]) o['h' + h][seg] = m >= 20 ? +(d / m).toFixed(4) : null;
      }
    });
    kinds[k] = o;
  }
  const corrAvg = Object.fromEntries(Object.entries(CORR).map(([k, v]) => [k, +(v.reduce((a, x) => a + x, 0) / v.length).toFixed(2)]));
  const out = { ver: TA.VERSION, made: new Date().toISOString().slice(0, 10), from, to, symbols: used.length, kinds, corr: corrAvg };
  fs.writeFileSync(path.join(ROOT, 'data/ta_check.json'), JSON.stringify(out));
  const pc = v => (v * 100).toFixed(1) + '%';
  console.log('지표 상관', JSON.stringify(corrAvg));
  for (const k of KINDS) for (const h of HZ) { const x = kinds[k]['h' + h]; if (x) console.log(k.padEnd(10), h + '일', 'n=' + x.n, '상승', pc(x.win), '(아무 날', pc(x.baseWin) + ')', '평균', pc(x.mean), '(', pc(x.baseMean), ')', '앞/뒤 기간 차', x.early == null ? '-' : pc(x.early), x.late == null ? '-' : pc(x.late)); }
})().catch(e => { console.error('실패:', e.message); process.exit(1); });
