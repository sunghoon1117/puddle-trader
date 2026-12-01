/* 차트 기술적 분석 — 정해진 규칙으로 선을 긋는다. 화면(app.js)과 과거 검증(tools/ta_check.js)이 같은 코드를 쓴다.
   모든 계산은 end(분석 기준일)까지의 봉만 사용한다(미래 참조 없음). 스윙 고점·저점은 뒤에 K 개 봉이 지나야 확정된다.
   bars = { d:[], o:[], h:[], l:[], c:[], v:[] } (오래된 날짜부터) */
(function (root) {
  'use strict';
  const TA = {};
  const WIN = 252, K = 5, FRESH = 10;   // 분석 창(1년) · 스윙 확정에 필요한 좌우 봉 수 · '방금 깨진 선'으로 남겨 두는 기간
  TA.WIN = WIN; TA.K = K; TA.FRESH = FRESH; TA.VERSION = 3;   // 선 긋는 규칙을 바꾸면 올리고 tools/ta_check.js 를 다시 돌린다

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

  /* ── 이동평균·밴드·보조지표(전 구간 배열, 각 값은 그 날까지의 자료만 사용) ── */
  TA.MAS = [20, 50, 120, 200];
  const ema = (a, n) => { const k = 2 / (n + 1), o = new Array(a.length).fill(null); let p = null; for (let i = 0; i < a.length; i++) { if (a[i] == null) continue; p = p == null ? a[i] : p + (a[i] - p) * k; o[i] = p; } return o; };
  TA.bollinger = function (c, n = 20, k = 2) {
    const mid = TA.sma(c, n), up = new Array(c.length).fill(null), dn = up.slice(); let s = 0, q = 0;
    for (let i = 0; i < c.length; i++) { s += c[i]; q += c[i] * c[i]; if (i >= n) { s -= c[i - n]; q -= c[i - n] * c[i - n]; } if (i >= n - 1) { const sd = Math.sqrt(Math.max(0, q / n - (s / n) ** 2)); up[i] = mid[i] + k * sd; dn[i] = mid[i] - k * sd; } }
    return { mid, up, dn };
  };
  TA.rsiAll = function (c, n = 14) {
    const o = new Array(c.length).fill(null); if (c.length <= n) return o; let g = 0, l = 0;
    for (let i = 1; i <= n; i++) { const x = c[i] - c[i - 1]; x > 0 ? g += x : l -= x; } g /= n; l /= n; o[n] = 100 - 100 / (1 + (l ? g / l : 1e9));
    for (let i = n + 1; i < c.length; i++) { const x = c[i] - c[i - 1]; g = (g * (n - 1) + Math.max(x, 0)) / n; l = (l * (n - 1) + Math.max(-x, 0)) / n; o[i] = 100 - 100 / (1 + (l ? g / l : 1e9)); }
    return o;
  };
  TA.macdAll = function (c) { const f = ema(c, 12), s = ema(c, 26), line = c.map((_, i) => i >= 25 ? f[i] - s[i] : null), sig = ema(line, 9); return { line, sig, hist: line.map((v, i) => v == null ? null : v - sig[i]) }; };
  TA.cci = function (b, n = 20) {
    const tp = b.c.map((v, i) => (b.h[i] + b.l[i] + v) / 3), m = TA.sma(tp, n), o = new Array(tp.length).fill(null);
    for (let i = n - 1; i < tp.length; i++) { let d = 0; for (let k = i - n + 1; k <= i; k++) d += Math.abs(tp[k] - m[i]); o[i] = d ? (tp[i] - m[i]) / (0.015 * d / n) : 0; }
    return o;
  };
  TA.mfi = function (b, n = 14) {   // 거래량을 반영한 RSI. 거래량이 없으면 값 없음
    const tp = b.c.map((v, i) => (b.h[i] + b.l[i] + v) / 3), o = new Array(tp.length).fill(null); let p = 0, q = 0; const pos = [0], neg = [0];
    for (let i = 1; i < tp.length; i++) { const f = tp[i] * (b.v[i] || 0); pos[i] = tp[i] > tp[i - 1] ? f : 0; neg[i] = tp[i] < tp[i - 1] ? f : 0; p += pos[i]; q += neg[i]; if (i > n) { p -= pos[i - n]; q -= neg[i - n]; } if (i >= n && p + q > 0) o[i] = 100 * p / (p + q); }
    return o;
  };
  TA.tsi = function (c, r = 25, s = 13, sg = 7) {
    const m = c.map((v, i) => i ? v - c[i - 1] : null), a = ema(ema(m, r), s), d = ema(ema(m.map(v => v == null ? null : Math.abs(v)), r), s), line = c.map((_, i) => i >= r + s && d[i] ? 100 * a[i] / d[i] : null);
    return { line, sig: ema(line, sg) };
  };
  // a 가 b 를 아래→위(1) 또는 위→아래(-1)로 넘은 날
  TA.crossAt = (a, b, i) => i < 1 || a[i] == null || b[i] == null || a[i - 1] == null || b[i - 1] == null ? 0 : a[i - 1] <= b[i - 1] && a[i] > b[i] ? 1 : a[i - 1] >= b[i - 1] && a[i] < b[i] ? -1 : 0;
  TA.CROSS = [[50, 200, '장기'], [20, 50, '단기']];
  TA.crosses = function (c) { const m = {}; for (const n of [20, 50, 200]) m[n] = TA.sma(c, n); const out = []; for (const [f, s, name] of TA.CROSS) for (let i = 1; i < c.length; i++) { const x = TA.crossAt(m[f], m[s], i); if (x) out.push({ i, f, s, name, golden: x > 0 }); } return out; };

  /* ── 장기 추세선: 주봉의 스윙 고점·저점(앞뒤 4주)을 잇는다. 최근 10년까지 ── */
  TA.weekly = function (b, end) {
    const w = { d: [], o: [], h: [], l: [], c: [], v: [], hi: [], lo: [], last: [] }; let key = null, j = -1;
    for (let i = 0; i <= end; i++) {
      const day = typeof b.d[i] === 'number' ? new Date(b.d[i] * 1000) : new Date(b.d[i] + 'T00:00:00Z'), mon = Math.floor(day.getTime() / 864e5) - (day.getUTCDay() + 6) % 7;
      if (mon !== key) { key = mon; j++; w.d.push(b.d[i]); w.o.push(b.o[i]); w.h.push(b.h[i]); w.l.push(b.l[i]); w.c.push(b.c[i]); w.v.push(0); w.hi.push(i); w.lo.push(i); w.last.push(i); }
      if (b.h[i] > w.h[j]) { w.h[j] = b.h[i]; w.hi[j] = i; } if (b.l[i] < w.l[j]) { w.l[j] = b.l[i]; w.lo[j] = i; } w.c[j] = b.c[i]; w.v[j] += b.v[i] || 0; w.last[j] = i;
    }
    return w;
  };
  TA.longLines = function (b, end) {
    if (end == null) end = b.c.length - 1; const w = TA.weekly(b, end), n = w.c.length - 1; if (n < 104) return null;   // 2년 미만이면 장기선 없음
    const from = Math.max(0, n - 519), atr = TA.atr(w, n), pv = TA.pivots(w, from, n, 4);
    const make = (L, dir) => {   // 주봉에서 고른 두 점을 일봉 위치로 옮겨 그린다
      if (!L) return null; const at = dir < 0 ? w.hi : w.lo, px = dir < 0 ? b.h : b.l, a = at[L.a], z = at[L.z], m = (Math.log(px[z]) - Math.log(px[a])) / (z - a), y0 = Math.log(px[a]), f = x => Math.exp(y0 + m * (x - a));
      return { a, z, touches: L.touches, pts: L.pts.map(i => at[i]), brk: L.brk == null ? null : w.last[L.brk], weeks: n - L.a, at: f, now: f(end), m };
    };
    const opt = { tauMin: 0.025, near: 0.8, gap: 26, fresh: 13 };
    return { weeks: n - from + 1, down: make(TA.trendline(w, pv.hi, n, atr, -1, opt), -1), up: make(TA.trendline(w, pv.lo, n, atr, 1, opt), 1) };
  };

  /* ── CTA(추세추종 펀드) 순포지션 추정 모형 — 실제 보유가 아니라 가격으로 계산한 추정치.
     신호 = 20·60·120·250일 수익률 부호의 평균, 크기 = 연 15% ÷ 최근 60일 변동성(최대 3배) ── */
  TA.CTA_H = [20, 60, 120, 250];
  TA.cta = function (c) {
    const n = c.length, pos = new Array(n).fill(null), sig = pos.slice();
    for (let i = 250; i < n; i++) {
      let s = 0; for (const h of TA.CTA_H) s += Math.sign(c[i] - c[i - h]); s /= TA.CTA_H.length;
      let m = 0, q = 0; for (let k = i - 59; k <= i; k++) { const r = c[k] / c[k - 1] - 1; m += r; q += r * r; } const vol = Math.sqrt(Math.max(0, q / 60 - (m / 60) ** 2) * 252);
      sig[i] = s; pos[i] = vol > 0 ? s * Math.min(0.15 / vol, 3) : 0;
    }
    return { pos, sig };
  };

  // 스윙 고점·저점: 앞뒤 K 봉 안에서 가장 높은(낮은) 봉. 같은 값이 이어지면 첫 봉만.
  TA.pivots = function (b, from, end, K = TA.K) {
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
  TA.trendline = function (b, piv, end, atr, dir, opt = {}) {
    const { tauMin = 0.008, near = 0.3, gap = 10, fresh = FRESH } = opt, close = b.c[end], tau = Math.max(atr / close * 0.5, tauMin), px = dir < 0 ? b.h : b.l;
    const y = piv.map(i => Math.log(px[i])), lc = new Array(end + 1); const first = piv.length ? piv[0] : end; for (let i = first; i <= end; i++) lc[i] = Math.log(b.c[i]);
    let best = null;
    for (let u = 0; u < piv.length - 1; u++) for (let w = u + 1; w < piv.length; w++) {
      const a = piv[u], z = piv[w]; if (z - a < gap) continue;
      const m = (y[w] - y[u]) / (z - a); if (dir < 0 ? m >= 0 : m <= 0) continue;
      const now = y[u] + m * (end - a); if (Math.abs(now - lc[end]) > near) continue;   // 지금 가격과 너무 먼 선은 의미가 없음
      let brk = null, ok = true;
      for (let x = a + 1; x <= end; x++) { const over = dir < 0 ? lc[x] - (y[u] + m * (x - a)) : (y[u] + m * (x - a)) - lc[x]; if (over > tau) { if (x <= z || end - x >= fresh) ok = false; brk = x; break; } }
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
