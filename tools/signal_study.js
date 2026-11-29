/* 매수 신호 개선안 시험 → data/signal_study.json
     node tools/signal_study.js
   방법(결과를 보기 전에 정함): 기본 파라미터의 통합 신호(처음 켜진 날)에 후보 조건을 하나씩 덧붙인다.
   2018년 이전(고르는 구간)에서 60거래일 초과수익(같은 종목의 같은 구간 '아무 날' 평균과의 차이)이 가장 크게 좋아진 후보 하나를 고르고,
   2018년 이후(확인 구간)에서 그 후보가 지금 규칙보다 나은지 본다. 신호가 몰려 나오므로 달 단위로 묶어 재추출한 95% 구간이 0 보다 커야 채택.
   종목: 지수·섹터 ETF 13개와 미국 관심종목(살아남은 종목 위주라 생존편향이 있음). */
'use strict';
const fs = require('fs'), path = require('path');
const ROOT = path.resolve(__dirname, '..'), E = require(path.join(ROOT, 'engine.js')).Engine;
const read = f => JSON.parse(fs.readFileSync(path.join(ROOT, 'data', f), 'utf8'));
const px = {};
for (const f of fs.readdirSync(path.join(ROOT, 'data/px'))) { const j = read('px/' + f); px[j.s || f.replace('.json', '')] = { d: j.d, c: j.c }; }
const uni = read('universe.json'), SPLIT = '2018-01-01', H = 1;   // r[1] = 60거래일
const neutral = ['SPY', 'QQQ', ...E.SECT].map(s => ({ sym: s, lev: 1, type: 'etf' })), mine = uni.watch.filter(w => !/\.(KS|KQ)$/.test(w.sym) && !['SPY', 'QQQ'].includes(w.sym));
const mk = E.buildMarket(px), params = E.DEFAULTS(), P = E.prepAll(px, neutral.concat(mine), mk, { fearV: 1 });
const sma = {}, mkIdx = new Map(mk.d.map((d, i) => [d, i]));
for (const s in P) sma[s] = { 20: E.sma(P[s].c, 20), 200: E.sma(P[s].c, 200) };
const m = (F, i) => mkIdx.get(F.d[i]);
const CANDS = {
  '200일선 위에서만': (F, i) => F.c[i] > sma[F.sym][200][i],
  '200일선이 오르는 중': (F, i) => i >= 20 && sma[F.sym][200][i] > sma[F.sym][200][i - 20],
  '일봉 RSI 반등(5일 전보다 높음)': (F, i) => F.B.rD[i] > F.B.rD[i - 5],
  '20일선 위로 회복': (F, i) => F.c[i] > sma[F.sym][20][i],
  'MACD 골든크로스 동반': (F, i) => F.S.macd[i] > 0,
  'VIX 역전 아닐 때': (F, i) => !(F.B.inv[i] >= 1),
  'VIX 역전일 때만': (F, i) => F.B.inv[i] >= 1,
  '공포지수 60 이상': (F, i) => F.B.fear[i] >= 60,
  '섹터 절반 이상 약세': (F, i) => F.B.breadth[i] >= .5,
  'VIX 가 5일 전보다 낮음': (F, i) => { const k = m(F, i); return k >= 5 && mk.vix[k] < mk.vix[k - 5]; },
  '2차 신호 이상만': (F, i, e) => e.k >= 2,
  '주봉 RSI 45 이하': (F, i) => F.B.rW[i] <= 45,
  '낙폭 10% 이상(기초지수 환산)': (F, i) => F.B.dd[i] / F.lev <= -.1,
};
const THR = { '문턱 -5': -5, '문턱 +5': 5, '문턱 +10': 10 };

function collect(thrShift) {
  const out = [];
  for (const s in P) {
    const F = P[s], sc = E.scores(F, params), thr = params.thr.C.map(x => x + (thrShift || 0));
    for (const e of E.events(F, sc.C, 'C', thr, {})) out.push(e);
  }
  return out;
}
// '아무 날' 기준: 종목·구간별 60일 평균 수익과 오른 비율
const base = {};
for (const s in P) for (const seg of ['train', 'test']) { const F = P[s], f = F.fwd[60]; let n = 0, w = 0, t = 0; for (let i = E.START; i < F.n; i++) { if (!isFinite(f[i]) || (F.d[i] < SPLIT) !== (seg === 'train')) continue; n++; t += f[i]; if (f[i] > 0) w++; } base[s + seg] = n ? { mean: t / n, win: w / n } : null; }
const rows = (ev, seg) => ev.filter(e => isFinite(e.r[H]) && (e.date < SPLIT) === (seg === 'train') && base[e.sym + seg]).map(e => ({ mon: e.date.slice(0, 7), x: e.r[H] - base[e.sym + seg].mean, w: (e.r[H] > 0) - base[e.sym + seg].win }));
const stat = r => ({ n: r.length, excess: r.reduce((a, b) => a + b.x, 0) / (r.length || 1), winExcess: r.reduce((a, b) => a + b.w, 0) / (r.length || 1) });
let seed = 20261129; const rand = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
function diffCI(cand, cur) {   // 달 단위 재추출: 후보 평균 - 현재 평균
  const mons = [...new Set(cur.map(r => r.mon).concat(cand.map(r => r.mon)))], group = rs => { const g = new Map(); for (const r of rs) { const v = g.get(r.mon) || [0, 0]; v[0] += r.x; v[1]++; g.set(r.mon, v); } return g; }, A = group(cand), B = group(cur), d = [];
  for (let k = 0; k < 3000; k++) { let a = 0, an = 0, b = 0, bn = 0; for (let j = 0; j < mons.length; j++) { const mo = mons[Math.floor(rand() * mons.length)], x = A.get(mo), y = B.get(mo); if (x) { a += x[0]; an += x[1]; } if (y) { b += y[0]; bn += y[1]; } } if (an && bn) d.push(a / an - b / bn); }
  d.sort((x, y) => x - y); return [d[Math.floor(d.length * .025)], d[Math.floor(d.length * .975)]];
}
const baseEv = collect(0), cur = { train: rows(baseEv, 'train'), test: rows(baseEv, 'test') };
const list = [];
for (const [name, f] of Object.entries(CANDS)) { const ev = baseEv.filter(e => f(P[e.sym], e.i, e)); list.push({ name, train: rows(ev, 'train'), test: rows(ev, 'test') }); }
for (const [name, shift] of Object.entries(THR)) { const ev = collect(shift); list.push({ name, train: rows(ev, 'train'), test: rows(ev, 'test') }); }
const cTrain = stat(cur.train), cTest = stat(cur.test);
const eligible = list.filter(c => c.train.length >= 100 && stat(c.train).excess > cTrain.excess).sort((a, b) => stat(b.train).excess - stat(a.train).excess);
const pick = eligible[0] || null, ci = pick ? diffCI(pick.test, cur.test) : null, adopt = !!(ci && ci[0] > 0);
const round = o => ({ n: o.n, excess: +o.excess.toFixed(5), winExcess: +o.winExcess.toFixed(5) });
const out = { made: new Date().toISOString().slice(0, 10), split: SPLIT, symbols: Object.keys(P).length, tried: list.length, current: { train: round(cTrain), test: round(cTest) }, currentCI: diffCI(cur.test, cur.test.map(r => ({ ...r, x: 0 }))),
  picked: pick && { name: pick.name, train: round(stat(pick.train)), test: round(stat(pick.test)), diffCI: ci }, adopt,
  all: list.map(c => ({ name: c.name, train: round(stat(c.train)), test: round(stat(c.test)) })) };
fs.writeFileSync(path.join(ROOT, 'data/signal_study.json'), JSON.stringify(out));
const pc = v => (v >= 0 ? '+' : '') + (v * 100).toFixed(2) + '%p';
console.log('종목', out.symbols, '| 지금 규칙: 고르는 구간 초과', pc(cTrain.excess), 'n=' + cTrain.n, '· 확인 구간', pc(cTest.excess), '승률차', pc(cTest.winExcess), 'n=' + cTest.n, '| 확인 구간 95%', out.currentCI.map(pc).join(' ~ '));
for (const c of list) console.log(c.name.padEnd(18), '| 고르는', pc(stat(c.train).excess).padStart(8), 'n=' + String(c.train.length).padStart(4), '| 확인', pc(stat(c.test).excess).padStart(8), 'n=' + String(c.test.length).padStart(4));
console.log('고른 후보:', pick && pick.name, '| 확인 구간에서 지금 규칙과의 차이 95%', ci && ci.map(pc).join(' ~ '), '| 채택', adopt);
