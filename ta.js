/* 차트 기술적 분석 — 정해진 규칙으로 선을 긋는다. 화면(app.js)과 과거 검증(tools/ta_check.js)이 같은 코드를 쓴다.
   모든 계산은 end(분석 기준일)까지의 봉만 사용한다(미래 참조 없음). 스윙 고점·저점은 뒤에 K 개 봉이 지나야 확정된다.
   bars = { d:[], o:[], h:[], l:[], c:[], v:[] } (오래된 날짜부터) */
(function (root) {
  'use strict';
  const TA = {};
  const WIN = 252, K = 5, FRESH = 10;   // 분석 창(1년) · 스윙 확정에 필요한 좌우 봉 수 · '방금 깨진 선'으로 남겨 두는 기간
  TA.WIN = WIN; TA.K = K; TA.FRESH = FRESH; TA.VERSION = 2;   // 선 긋는 규칙을 바꾸면 올리고 tools/ta_check.js 를 다시 돌린다

  TA.sma = function (a, n) { const o = new Array(a.length).fill(null); let s = 0; for (let i = 0; i < a.length; i++) { s += a[i]; if (i >= n) s -= a[i - n]; if (i >= n - 1) o[i] = s / n; } return o; };
  TA.atr = function (b, end, n = 14) {
    let s = 0, m = 0; for (let i = Math.max(1, end - n + 1); i <= end; i++) { s += Math.max(b.h[i] - b.l[i], Math.abs(b.h[i] - b.c[i - 1]), Math.abs(b.l[i] - b.c[i - 1])); m++; } return m ? s / m : 0;
  };
  TA.rsi = function (c, end, n = 14) {
    const s = Math.max(0, end - 250); if (end - s <= n) return null; let g = 0, l = 0;
    for (let i = s + 1; i <= s + n; i++) { const x = c[i] - c[i - 1]; x > 0 ? g += x : l -= x; } g /= n; l /= n;
    for (let i = s + n + 1; i <= end; i++) { const x = c[i] - c[i - 1]; g = (g * (n - 1) + Math.max(x, 0)) / n; l = (l * (n - 1) + Math.max(-x, 0)) / n; }
    return 100 - 100 / (1 + (l ? g / l : 1e9));
  };
  TA.macd = function (c, end) {   // 12·26·9: 현재 상태와 마지막 교차 후 지난 봉 수
    const s = Math.max(0, end - 250); let f = c[s], w = c[s], sig = 0, prev = 0, cross = null, diff = 0;
    for (let i = s + 1; i <= end; i++) { f += (c[i] - f) * 2 / 13; w += (c[i] - w) * 2 / 27; const m = f - w; sig += (m - sig) * 2 / 10; diff = m - sig; if (i > s + 35 && (diff > 0) !== (prev > 0)) cross = i; prev = diff; }
    return { up: diff > 0, since: cross == null ? null : end - cross };
  };

  // 스윙 고점·저점: 앞뒤 K 봉 안에서 가장 높은(낮은) 봉. 같은 값이 이어지면 첫 봉만.
  TA.pivots = function (b, from, end) {
    const hi = [], lo = [];
    for (let i = Math.max(from, K); i <= end - K; i++) {
      let H = true, L = true;
      for (let j = i - K; j <= i + K && (H || L); j++) {
        if (j === i) continue;
        if (b.h[j] > b.h[i] || (j < i && b.h[j] === b.h[i])) H = false;
        if (b.l[j] < b.l[i] || (j < i && b.l[j] === b.l[i])) L = false;
      }
      if (H) hi.push(i);
      if (L) lo.push(i);
    }
    return { hi, lo };
  };

  // 지지·저항: 가까운 값의 스윙 고점·저점을 묶어 두 번 이상 반응한 가격대
  TA.levels = function (b, pv, end, atr) {
    const close = b.c[end], tol = Math.max(atr * 0.6, close * 0.012);
    const pts = pv.hi.map(i => ({ p: b.h[i], i })).concat(pv.lo.map(i => ({ p: b.l[i], i }))).sort((x, y) => x.p - y.p);
    const groups = [];
    for (const x of pts) { const g = groups[groups.length - 1]; if (g && x.p - g.min <= tol) { g.sum += x.p; g.n++; g.first = Math.min(g.first, x.i); g.last = Math.max(g.last, x.i); } else groups.push({ min: x.p, sum: x.p, n: 1, first: x.i, last: x.i }); }
    const all = groups.filter(g => g.n >= 2).map(g => ({ p: g.sum / g.n, n: g.n, first: g.first, last: g.last }));
    return { tol, sup: all.filter(g => g.p < close).sort((x, y) => y.p - x.p).slice(0, 2), res: all.filter(g => g.p >= close).sort((x, y) => x.p - y.p).slice(0, 2) };
  };

  /* 추세선(로그 가격): dir=-1 내려오는 저항선(스윙 고점 연결), dir=+1 올라가는 지지선(스윙 저점 연결).
     조건: 두 점은 10봉 이상 떨어짐 · 기준일까지 종가가 선을 넘지 않음(최근 FRESH 봉 안에 처음 넘은 선은 '돌파/이탈'로 남김) · 닿은 횟수가 많은 선 우선 */
  TA.trendline = function (b, piv, end, atr, dir) {
    const close = b.c[end], tau = Math.max(atr / close * 0.5, 0.008), px = dir < 0 ? b.h : b.l;
    const y = piv.map(i => Math.log(px[i])), lc = new Array(end + 1); const first = piv.length ? piv[0] : end; for (let i = first; i <= end; i++) lc[i] = Math.log(b.c[i]);
    let best = null;
    for (let u = 0; u < piv.length - 1; u++) for (let w = u + 1; w < piv.length; w++) {
      const a = piv[u], z = piv[w]; if (z - a < 10) continue;
      const m = (y[w] - y[u]) / (z - a); if (dir < 0 ? m >= 0 : m <= 0) continue;
      const now = y[u] + m * (end - a); if (Math.abs(now - lc[end]) > 0.3) continue;   // 지금 가격과 너무 먼 선은 의미가 없음
      let brk = null, ok = true;
      for (let x = a + 1; x <= end; x++) { const over = dir < 0 ? lc[x] - (y[u] + m * (x - a)) : (y[u] + m * (x - a)) - lc[x]; if (over > tau) { if (x <= z || end - x >= FRESH) ok = false; brk = x; break; } }
      if (!ok) continue;
      let touches = 0, lastT = z; const pts = [];
      for (let q = u; q < piv.length; q++) { const p = piv[q]; if (brk != null && p >= brk) break; if (Math.abs(y[q] - (y[u] + m * (p - a))) <= tau) { touches++; pts.push(p); if (p > lastT) lastT = p; } }
      const score = touches * 100 + (lastT - a) * 0.3 + lastT * 0.2 - first * 0.2;
      if (!best || score > best.score) best = { a, z, m, y0: y[u], touches, pts, brk, score };
    }
    if (!best) return null;
    best.at = x => Math.exp(best.y0 + best.m * (x - best.a)); best.now = best.at(end);
    return best;
  };

  // 아직 메워지지 않은 갭(전날 범위와 겹치지 않고 뛴 구간)
  TA.gaps = function (b, from, end, atr) {
    const out = [];
    for (let i = Math.max(1, from); i <= end; i++) {
      const min = Math.max(atr * 0.3, b.c[i] * 0.01);
      const up = b.l[i] - b.h[i - 1], dn = b.l[i - 1] - b.h[i]; if (up < min && dn < min) continue;
      let lo = up >= min ? b.h[i - 1] : b.h[i], hi = up >= min ? b.l[i] : b.l[i - 1];
      for (let x = i + 1; x <= end && hi > lo; x++) { if (up >= min) hi = Math.min(hi, b.l[x]); else lo = Math.max(lo, b.h[x]); }
      if (hi - lo > min * 0.3) out.push({ i, lo, hi, up: up >= min });
    }
    const c = b.c[end]; return out.sort((x, y) => Math.abs((x.lo + x.hi) / 2 - c) - Math.abs((y.lo + y.hi) / 2 - c)).slice(0, 3);
  };

  /* ── 차트 패턴: 스윙 고점·저점이 번갈아 나오는 지그재그에서 찾는다. 목선을 종가로 넘으면 '확인'.
     확인일(conf)은 목선을 처음 넘은 날과 마지막 점이 확정되는 날(K 봉 뒤) 중 늦은 날이라 미래를 미리 보지 않는다. */
  TA.PATTERNS = { dbot: ['이중 바닥(W)', 1], dtop: ['이중 천장(M)', -1], ihs: ['역 헤드앤숄더', 1], hs: ['헤드앤숄더', -1] };
  TA.zigzag = function (b, pv) {
    const all = pv.hi.map(i => ({ i, H: true, p: b.h[i] })).concat(pv.lo.map(i => ({ i, H: false, p: b.l[i] }))).sort((x, y) => x.i - y.i || (x.H ? -1 : 1)), z = [];
    for (const q of all) { const last = z[z.length - 1]; if (last && last.H === q.H) { if (q.H ? q.p > last.p : q.p < last.p) z[z.length - 1] = q; } else z.push(q); }
    return z;
  };
  TA.patterns = function (b, A) {
    const end = A.end, close = b.c[end], tol = Math.min(Math.max(A.atr / close, 0.025), 0.04), deep = Math.max(A.atr / close * 2, 0.06), z = TA.zigzag(b, A.pivots), found = {};
    const before = (i, top) => { let m = top ? Infinity : -Infinity; for (let k = Math.max(0, i - 60); k < i; k++) m = top ? Math.min(m, b.l[k]) : Math.max(m, b.h[k]); return m; };   // 패턴에 들어오기 전 60봉의 반대쪽 끝
    // top: 천장형(목선 아래로 마감하면 확인), invalid: 반대로 이 값을 넘어 마감하면 무효
    const settle = (type, pts, neck, top, invalid) => {
      const lastI = pts[pts.length - 1].i; let broke = null;
      for (let x = lastI + 1; x <= end; x++) { if (top ? b.c[x] > invalid : b.c[x] < invalid) return; if (top ? b.c[x] < neck(x) : b.c[x] > neck(x)) { broke = x; break; } }
      const conf = broke == null ? null : Math.max(broke, lastI + K); if (conf != null ? (conf > end || end - conf > 20) : end - lastI > 60) return;
      if (conf != null) for (let x = broke; x <= conf; x++) if (top ? b.c[x] > invalid : b.c[x] < invalid) return;
      if (!found[type] || found[type].pts[found[type].pts.length - 1] < lastI) found[type] = { type, pts: pts.map(q => q.i), prices: pts.map(q => q.p), neck, broke, conf };
    };
    for (let s = 0; s < z.length; s++) {
      const [a, m, c, d, e] = z.slice(s, s + 5); if (!c) break; const top = a.H;
      if (c.i - a.i >= 10 && c.i - a.i <= 120 && Math.abs(c.p / a.p - 1) <= tol) {
        const edge = top ? Math.min(a.p, c.p) : Math.max(a.p, c.p), depth = top ? 1 - m.p / edge : m.p / edge - 1, lead = before(a.i, top);
        if (depth >= deep && (top ? lead < m.p : lead > m.p)) settle(top ? 'dtop' : 'dbot', [a, m, c], () => m.p, top, top ? Math.max(a.p, c.p) * (1 + tol / 2) : Math.min(a.p, c.p) * (1 - tol / 2));
      }
      if (!e || e.i - a.i > 200) continue;
      const head = top ? c.p / Math.max(a.p, e.p) - 1 : 1 - c.p / Math.min(a.p, e.p);
      if (head >= tol && Math.abs(e.p / a.p - 1) <= tol * 2 && Math.abs(d.p / m.p - 1) <= 0.1) {
        const lead = before(a.i, top); if (!(top ? lead < Math.min(m.p, d.p) : lead > Math.max(m.p, d.p))) continue;
        const sl = (Math.log(d.p) - Math.log(m.p)) / (d.i - m.i);
        settle(top ? 'hs' : 'ihs', [a, m, c, d, e], x => Math.exp(Math.log(m.p) + sl * (x - m.i)), top, c.p);
      }
    }
    return Object.values(found).sort((x, y) => y.pts[y.pts.length - 1] - x.pts[x.pts.length - 1]).slice(0, 2);
  };
  // 두 추세선이 모두 유지되며 좁아지는 모양
  TA.triangle = A => !!(A.down && A.up && A.down.brk == null && A.up.brk == null && A.down.now > A.up.now);

  TA.lines = function (b, end) {   // 선만(과거 검증용으로 가볍게)
    if (end == null) end = b.c.length - 1;
    const from = Math.max(0, end - WIN + 1), atr = TA.atr(b, end), pv = TA.pivots(b, from, end);
    return { end, from, atr, pivots: pv, levels: TA.levels(b, pv, end, atr), down: TA.trendline(b, pv.hi, end, atr, -1), up: TA.trendline(b, pv.lo, end, atr, 1) };
  };
  TA.analyze = function (b, end) {
    if (end == null) end = b.c.length - 1; if (end < 60) return null;
    const A = TA.lines(b, end); const sum = n => { if (end + 1 < n) return null; let s = 0; for (let i = end - n + 1; i <= end; i++) s += b.c[i]; return s / n; };
    A.close = b.c[end]; A.ma = { 20: sum(20), 50: sum(50), 200: sum(200) };
    if (end >= 220) { let s = 0; for (let i = end - 219; i <= end - 20; i++) s += b.c[i]; A.ma200prev = s / 200; }
    A.rsi = TA.rsi(b.c, end); A.macd = TA.macd(b.c, end); A.gaps = TA.gaps(b, A.from, end, A.atr); A.patterns = TA.patterns(b, A);
    let vs = 0, vn = 0; for (let i = Math.max(0, end - 20); i < end; i++) if (b.v[i] > 0) { vs += b.v[i]; vn++; } A.volRatio = vn && b.v[end] > 0 ? b.v[end] / (vs / vn) : null;
    return A;
  };

  /* 과거 검증에 쓰는 사건 정의(화면 설명과 일치) */
  TA.events = function (b, A) {
    const t = A.end, out = [];
    if (A.down && A.down.brk === t) out.push('downBreak');   // 내려오던 저항선을 종가로 처음 넘음
    if (A.up && A.up.brk === t) out.push('upBreak');         // 올라가던 지지선을 종가로 처음 깨고 내려감
    for (const p of TA.patterns(b, A)) if (p.conf === t) out.push(p.type);   // 패턴이 오늘 확인됨
    return out;
  };
  TA.touches = function (b, prev, t) {   // 전날까지 그어 둔 지지·저항에 오늘 닿았는지
    const out = [], L = prev.levels, s = L.sup[0], r = L.res[0], near = L.tol * 0.5;
    if (s && b.c[t - 1] > s.p + near && b.l[t] <= s.p + near && b.c[t] > s.p) out.push('supHold');
    if (r && b.c[t - 1] < r.p - near && b.h[t] >= r.p - near && b.c[t] < r.p) out.push('resHold');
    return out;
  };

  root.TA = TA;
  if (typeof module !== 'undefined' && module.exports) module.exports = TA;
})(typeof self !== 'undefined' ? self : globalThis);
