/* 자체 검증의 JavaScript 부분(tools/selfcheck.py 가 실행) → 결과를 JSON 한 줄로 출력
   ① 매수 점수 계산이 미래 자료를 쓰지 않는지 ② 차트 선·패턴 규칙이 지켜지는지(야후 일봉) ③ 오늘 기준 새 매수 신호(실제 적중 기록용) */
'use strict';
const fs = require('fs'), path = require('path');
const ROOT = path.resolve(__dirname, '..'), E = require(path.join(ROOT, 'engine.js')).Engine, TA = require(path.join(ROOT, 'ta.js'));
const read = f => JSON.parse(fs.readFileSync(path.join(ROOT, 'data', f), 'utf8'));
const checks = [], add = (id, name, ok, detail, kind = 'code') => checks.push({ id, name, ok, detail, kind });

const px = {};
for (const f of fs.readdirSync(path.join(ROOT, 'data/px'))) if (f.endsWith('.json')) { const j = read('px/' + f); px[j.s || f.replace('.json', '')] = { d: j.d, c: j.c }; }
const uni = read('universe.json'); let fund = {}; try { fund = read('fund.json'); } catch (e) { }

// ① 점수: 어느 날 이후의 자료를 모두 지우고 계산해도 그 날의 점수가 같아야 한다
(() => {
  const params = E.DEFAULTS(), watch = uni.watch.filter(w => px[w.sym] && px[w.sym].c.length > E.START + 400), mk = E.buildMarket(px), full = E.prepAll(px, watch, mk, { fearV: 1 });
  let n = 0; const bad = [];
  for (const back of [1, 37, 251]) {
    const cutDate = px.SPY.d[px.SPY.d.length - 1 - back], cut = {};
    for (const s in px) { let i = px[s].d.length; while (i && px[s].d[i - 1] > cutDate) i--; cut[s] = { d: px[s].d.slice(0, i), c: px[s].c.slice(0, i) }; }
    const part = E.prepAll(cut, watch, E.buildMarket(cut), { fearV: 1 });
    for (const s in part) { const A = E.scores(full[s], params), B = E.scores(part[s], params), i = part[s].n - 1; for (const L of ['P', 'D', 'C']) { n++; if (Math.abs(A[L][i] - B[L][i]) > 1e-4) bad.push(`${s} ${cutDate} ${L} ${A[L][i].toFixed(2)}≠${B[L][i].toFixed(2)}`); } }
  }
  add('engine', '매수 점수에 미래 자료가 섞이지 않음', n > 0 && !bad.length, bad.length ? bad.slice(0, 3).join(', ') : `${n}건 일치`);
})();

// ③ 오늘 기준 신호(기본 규칙). 신호가 처음 켜진 날을 기록해 두고 나중에 실제 결과를 확인한다
const signals = [];
(() => {
  const params = E.DEFAULTS(), watch = uni.watch.filter(w => px[w.sym]), P = E.prepAll(px, watch, E.buildMarket(px), { fearV: 1 });
  for (const s in P) { const F = P[s]; E.applyLive(F, { fair: fund[s] && fund[s].fair }); const x = E.live(F, params).lens.C; if (x.k >= 1 && !x.over && x.fresh && x.since != null) signals.push({ sym: s, date: F.d[F.n - 1 - x.since], k: x.k }); }
})();

// ② 차트 규칙
async function ta() {
  let n = 0; const bad = [], got = [];
  for (const sym of ['SPY', 'TSLA', '005930.KS']) {
    let b;
    try {
      const r = await fetch(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(sym)}?range=5y&interval=1d`, { headers: { 'user-agent': 'puddle-trader/1.0 (personal research)' }, signal: AbortSignal.timeout(30000) });
      if (!r.ok) throw new Error(r.status);
      const x = (await r.json()).chart.result[0], q = x.indicators.quote[0]; b = { d: [], o: [], h: [], l: [], c: [], v: [] };
      x.timestamp.forEach((t, i) => { if ([q.open[i], q.high[i], q.low[i], q.close[i]].every(v => v > 0)) { b.d.push(t); b.o.push(q.open[i]); b.h.push(q.high[i]); b.l.push(q.low[i]); b.c.push(q.close[i]); b.v.push(q.volume[i]); } });
    } catch (e) { continue; }
    got.push(sym);
    for (let t = 300; t < b.c.length; t += 11) {
      const sig = A => JSON.stringify(A, (k, v) => typeof v === 'function' ? undefined : v), A = TA.analyze(b, t), B = TA.analyze(Object.fromEntries(Object.entries(b).map(([k, a]) => [k, a.slice(0, t + 1)])));
      n++; if (sig(A) !== sig(B)) bad.push(`${sym} t=${t} 미래 참조`);
      for (const [L, dir] of [[A.down, -1], [A.up, 1]]) {
        if (!L) continue; n++;
        const tau = Math.max(A.atr / b.c[t] * 0.5, 0.008), stop = L.brk == null ? t : L.brk - 1;
        for (let i = L.a + 1; i <= stop; i++) if ((Math.log(b.c[i]) - Math.log(L.at(i))) * -dir > tau + 1e-9) { bad.push(`${sym} t=${t} 선을 넘은 종가`); break; }
        const p = dir < 0 ? b.h : b.l; if (Math.abs(L.at(L.a) / p[L.a] - 1) > 1e-6 || Math.abs(L.at(L.z) / p[L.z] - 1) > 1e-6 || L.z > t - TA.K) bad.push(`${sym} t=${t} 선의 기준점`);
      }
      // 새 보조지표·장기선도 이후 자료를 지워도 같아야 한다
      const cutB = Object.fromEntries(Object.entries(b).map(([k, a]) => [k, a.slice(0, t + 1)])), ind = s => [TA.rsiAll(s.c)[t], TA.macdAll(s.c).hist[t], TA.cci(s)[t], TA.mfi(s)[t], TA.tsi(s.c).line[t], TA.bollinger(s.c).up[t], TA.cta(s.c).pos[t]], lt = s => { const L = TA.longLines(s, t); return L && ['down', 'up'].map(k => L[k] && [L[k].a, L[k].z, L[k].brk]); };
      if (t % 55 === 25) { n++; if (JSON.stringify(ind(b)) !== JSON.stringify(ind(cutB)) || JSON.stringify(lt(b)) !== JSON.stringify(lt(cutB))) bad.push(`${sym} t=${t} 지표·장기선 미래 참조`); }
      for (const q of A.patterns) { n++; const last = q.pts[q.pts.length - 1], top = TA.PATTERNS[q.type][1] < 0; if (last > t - TA.K || (q.conf != null && (q.conf > t || q.conf < last + TA.K || !(top ? b.c[q.broke] < q.neck(q.broke) : b.c[q.broke] > q.neck(q.broke))))) bad.push(`${sym} t=${t} ${q.type} 패턴 조건`); }
    }
  }
  if (!got.length) add('ta', '차트 선·패턴 규칙', true, '시세를 받지 못해 이번에는 확인하지 못함', 'skip');
  else add('ta', '차트 선·패턴이 규칙대로이고 미래 자료를 쓰지 않음', !bad.length, bad.length ? bad.slice(0, 3).join(', ') : `${got.join('·')} ${n}건`);
}
ta().then(() => process.stdout.write(JSON.stringify({ checks, signals }) + '\n')).catch(e => { process.stderr.write(String(e && e.stack || e)); process.exit(1); });
