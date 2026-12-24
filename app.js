'use strict';
/* 디벨롭 v2 — 모바일 우선 · 자동 갱신 · 통합 점수(추세+가치) · 자동 검증/보정 */
const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
const E = Engine;
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const CFONT = '11px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';   // 캔버스 글꼴(system-ui 를 모르는 환경에서 명조체로 바뀌지 않게)
const num = v => { const t = String(v ?? '').normalize('NFKC').trim().replace(/\s/g, ''); if (!t) return null; const ok = /^[+-]?\d{1,3}(,\d{3})+(\.\d*)?$/.test(t) ? t.replace(/,/g, '') : (/^[+-]?(\d+\.?\d*|\.\d+)$/.test(t) ? t : null); if (ok == null) return null; const n = parseFloat(ok); return isFinite(n) && Math.abs(n) <= 1e12 ? (n === 0 ? 0 : n) : null; };   // '0,5'·'12abc'·1e300 같은 모호하거나 비정상 입력은 null
const cleanSym = x => String(x || '').toUpperCase().replace(/[^A-Z0-9.^=-]/g, '').slice(0, 15);
// 직접 입력한 티커: 글자를 몰래 지워 다른 종목이 되지 않게, 형식이 틀리면 이유를 돌려준다(맞으면 빈 문자열)
const symProblem = raw => { const t = String(raw || '').trim().toUpperCase(); if (!t) return '티커를 입력하세요.'; if (cleanSym(t) !== t || !/^\^?[A-Z0-9]/.test(t)) return '티커는 영문·숫자로 입력하세요. (예: NVDA, 005930.KS)'; if (/^\d{6}$/.test(t)) return `한국 종목은 뒤에 .KS(코스피) 또는 .KQ(코스닥)를 붙이세요. (예: ${t}.KS)`; return ''; };
const okProxy = p => { p = String(p || '').trim().replace(/\/$/, ''); return /^https:\/\/[a-z0-9-]+(\.[a-z0-9-]+)*\.workers\.dev$/i.test(p) || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(p) ? p : ''; };   // 시세 요청이 갈 수 있는 곳은 우리 워커나 로컬뿐
const safeUrl = u => /^https:\/\//i.test(String(u || '')) ? String(u) : '#';
const F = {
  usd: n => n == null || !isFinite(n) ? '–' : '$' + Number(n).toLocaleString('en-US', { maximumFractionDigits: Math.abs(n) >= 100 ? 0 : 2 }),
  usd2: n => n == null || !isFinite(n) ? '–' : '$' + Number(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }),
  pct: (n, d = 1) => n == null || !isFinite(n) ? '–' : (n > 0 ? '+' : '') + (n * 100).toFixed(d) + '%',
  p0: n => n == null || !isFinite(n) ? '–' : (n * 100).toFixed(0) + '%', n1: n => n == null || !isFinite(n) ? '–' : n.toFixed(1)
};
const cls = n => n > 0 ? 'pos' : n < 0 ? 'neg' : '';
const LC = { P: 'var(--lp)', D: 'var(--ld)', C: 'var(--lc)' };
const DEFAULT_WATCH = [['SOXL', 3, 'etf', 1.3], ['USD', 2, 'etf', 1.3], ['TQQQ', 3, 'etf', 1], ['QLD', 2, 'etf', 1], ['QQQ', 1, 'etf', 1], ['SPY', 1, 'etf', .8], ['SOXX', 1, 'etf', 1.3], ['NVDA', 1, 'stock', 1.5], ['TSLA', 1, 'stock', 1.8], ['AMZN', 1, 'stock', 1.2], ['MSFT', 1, 'stock', 1], ['META', 1, 'stock', 1.3], ['GOOGL', 1, 'stock', 1.1], ['005930.KS', 1, 'stock', 1.1, '삼성전자'], ['000660.KS', 1, 'stock', 1.4, 'SK하이닉스'], ['069500.KS', 1, 'etf', 1, 'KODEX 200']].map(([sym, lev, type, beta, name]) => (name ? { sym, lev, type, beta, name } : { sym, lev, type, beta }));

/* ───────── 저장소 ───────── */
const IDB = (() => {
  let p, mem = {}; const open = () => p || (p = new Promise((res, rej) => { try { const r = indexedDB.open('pt2', 1); r.onupgradeneeded = () => r.result.createObjectStore('kv'); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); } catch (e) { rej(e); } }));
  const tx = async (m, f, key) => { try { const db = await open(); return await new Promise((res, rej) => { const t = db.transaction('kv', m), o = f(t.objectStore('kv')); t.oncomplete = () => res(o && o.result); t.onerror = () => rej(t.error); }); } catch (e) { return m === 'readonly' ? mem[key] : undefined; } };
  return { get: k => tx('readonly', s => s.get(k), k), set: (k, v) => { mem[k] = v; return tx('readwrite', s => s.put(v, k)); }, keys: () => tx('readonly', s => s.getAllKeys()) };
})();
const KEY = 'pt.v2';
const DEF = () => ({ settings: { cashTarget: 20, reserve: 10, tranche: [20, 30, 50], maxPos: 30, maxLev: 40, tp: [30, 60, 100], theme: 'auto', lens: 'C', notify: false, auto: true, fearSrc: 'cnn', krw: false }, watch: DEFAULT_WATCH.map(w => ({ ...w })), holdings: [], cash: 0, journal: [], episodes: {}, tkr: {}, ledger: [], alerts: [], alertLog: [], draws: {}, refs: [], tla: [], tlSeen: {} });
function restoreBackup(j) {   // 백업 복원: 아는 항목만 형식·범위를 확인해 새로 만든다(조작·구버전 백업 방어). 글자는 화면에 낼 때 esc 처리
  const isObj = x => !!x && typeof x === 'object' && !Array.isArray(x), obj = x => isObj(x) ? x : {}, arr = x => Array.isArray(x) ? x.filter(isObj) : [];
  if (!isObj(j)) throw new Error('형식');
  const o = DEF(), st = o.settings, js = obj(j.settings), txt = (v, n) => String(v ?? '').slice(0, n), isDate = d => /^\d{4}-\d{2}-\d{2}$/.test(d), lensOf = L => ['P', 'D', 'C'].includes(L) ? L : 'C';
  const num0 = (v, d, a, b) => (v !== '' && v !== null && v !== undefined && isFinite(+v) && +v >= a && +v <= b ? +v : d);
  for (const k of ['cashTarget', 'reserve', 'maxPos', 'maxLev']) st[k] = num0(js[k], st[k], 0, 100);
  if (Array.isArray(js.tranche) && js.tranche.length === 3) st.tranche = js.tranche.map((v, i) => num0(v, st.tranche[i], 0, 100));
  if (Array.isArray(js.tp) && js.tp.length) st.tp = js.tp.slice(0, 6).map(v => num0(v, 30, 0, 1000));
  if (['auto', 'light', 'dark'].includes(js.theme)) st.theme = js.theme;
  if (js.fearSrc === 'own') st.fearSrc = 'own';
  for (const k of ['notify', 'auto', 'krw']) if (typeof js[k] === 'boolean') st[k] = js[k];
  o.holdings = arr(j.holdings).filter(h => cleanSym(h.sym) && +h.qty > 0 && +h.qty < 1e9 && +h.avg >= 0 && +h.avg < 1e9).map(h => ({ sym: cleanSym(h.sym), qty: +h.qty, avg: +h.avg }));
  o.journal = arr(j.journal).filter(x => cleanSym(x.sym) && isDate(String(x.date || '').slice(0, 10))).map((x, i) => ({ id: +x.id || Date.now() + i, date: String(x.date).slice(0, 10), sym: cleanSym(x.sym), side: x.side === 'sell' ? 'sell' : 'buy', qty: num0(x.qty, 0, 0, 1e9), px: num0(x.px, 0, 0, 1e9), avg: x.avg == null ? null : num0(x.avg, null, 0, 1e9), pl: x.pl == null || !isFinite(+x.pl) ? null : +x.pl, fx: num0(x.fx, 1, 0.0001, 1e6) }));
  if (Array.isArray(j.watch)) o.watch = arr(j.watch).filter(w => cleanSym(w.sym)).map(w => ({ sym: cleanSym(w.sym), lev: [1, 2, 3].includes(+w.lev) ? +w.lev : 1, type: w.type === 'etf' ? 'etf' : 'stock', beta: num0(w.beta, 1, 0, 5), ...(w.name ? { name: txt(w.name, 60) } : {}) }));
  o.cash = num0(j.cash, 0, 0, 1e12);
  o.alerts = arr(j.alerts).filter(a => cleanSym(a.sym) && +a.price > 0 && +a.price < 1e12).map((a, i) => { const on = !!a.on, hit = obj(a.hit); return { id: +a.id || Date.now() + i, sym: cleanSym(a.sym), dir: a.dir === 'below' ? 'below' : 'above', price: +a.price, on, ...(on ? {} : { hit: { t: num0(hit.t, 0, 0, 1e14), p: num0(hit.p, 0, 0, 1e12) } }) }; });
  o.alertLog = arr(j.alertLog).slice(0, 30).map(a => ({ t: num0(a.t, 0, 0, 1e14), msg: txt(a.msg, 200) }));
  o.ledger = arr(j.ledger).filter(e => cleanSym(e.sym) && isDate(e.date) && +e.px > 0).slice(-600).map(e => ({ id: txt(e.id, 60), sym: cleanSym(e.sym), L: lensOf(e.L), k: [1, 2, 3].includes(+e.k) ? +e.k : 1, date: e.date, px: +e.px, score: num0(e.score, 0, 0, 100), ver: txt(e.ver, 40) }));
  for (const [k, v] of Object.entries(obj(j.episodes))) if (/^[A-Z0-9.^=-]{1,15}\|[PDC]$/.test(k) && Array.isArray(v)) o.episodes[k] = v.filter(x => [1, 2, 3].includes(x));
  for (const [k, v] of Object.entries(obj(j.tkr))) { if (cleanSym(k) !== k || !isObj(v)) continue; const fv = obj(v.fv); o.tkr[k] = { resolve: !!v.resolve, bad: !!v.bad, ...(+fv.cf > 0 && +fv.cf < 1e12 ? { fv: { cf: +fv.cf, g: num0(fv.g, .05, -1, 2), mult: num0(fv.mult, 18, 0, 200), r: num0(fv.r, .1, 0, 1) } } : {}) }; }
  const okP = p => +p > 0 && +p < 1e12;
  for (const [k, v] of Object.entries(obj(j.draws))) { if (cleanSym(k) !== k) continue; const list = arr(v).map(q => q.t === 'h' && okP(q.p) ? { t: 'h', p: +q.p } : q.t === 'line' && isDate(q.d1) && isDate(q.d2) && q.d1 < q.d2 && okP(q.p1) && okP(q.p2) ? { t: 'line', d1: q.d1, p1: +q.p1, d2: q.d2, p2: +q.p2 } : null).filter(Boolean).slice(-20); if (list.length) o.draws[k] = list; }
  o.refs = arr(j.refs).filter(r => cleanSym(r.sym) && isDate(r.d) && +r.p > 0 && +r.p < 1e9 && RF_OK.includes(r.k)).slice(-300).map((r, i) => ({ id: +r.id || Date.now() + i, sym: cleanSym(r.sym), d: r.d, k: r.k, p: +r.p, n: txt(r.n, 60) }));
  o.tla = (Array.isArray(j.tla) ? j.tla : []).map(s => cleanSym(String(s))).filter(Boolean).slice(0, 40);
  for (const [k, v] of Object.entries(obj(j.tlSeen))) if (cleanSym(k) === k) o.tlSeen[k] = txt(v, 120);
  if (obj(j.mig).kr) o.mig = { kr: 1 };
  curSym = null; for (const k in LIVE) delete LIVE[k]; for (const k in FEAT) delete FEAT[k];
  return o;
}
let S = (() => { try { const j = JSON.parse(localStorage.getItem(KEY)); if (j) return Object.assign(DEF(), j, { settings: Object.assign(DEF().settings, j.settings) }); const o = JSON.parse(localStorage.getItem('pt.v1')); if (o) { const d = DEF(); ['holdings', 'cash', 'journal', 'tkr'].forEach(k => { if (o[k]) d[k] = o[k]; }); return d; } } catch (e) { } return DEF(); })();
(function migrate() { try { S.settings.lens = 'C'; const old = ['proxy', 'ai', 'geminiKey', 'geminiModel'].filter(k => k in S.settings); for (const k of old) delete S.settings[k]; delete S.snapPrev; delete S.snapCur; if (old.length) localStorage.setItem(KEY, JSON.stringify(S)); if (!S.mig) S.mig = {};   // 예전 버전의 AI 키·프록시 설정은 기기에서 지운다
    if (!S.mig.kr) { for (const w of DEFAULT_WATCH.filter(x => x.name)) if (!S.watch.find(y => y.sym === w.sym)) S.watch.push({ ...w }); S.mig.kr = 1; } S.watch.forEach(w => { if (!w.name) { const d = DEFAULT_WATCH.find(x => x.sym === w.sym && x.name); if (d) w.name = d.name; } }); } catch (e) { } })();
let saveT; const save = () => { clearTimeout(saveT); saveT = setTimeout(() => { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) { if (!window.__saveWarn) { window.__saveWarn = 1; setStatus('저장 공간을 쓸 수 없어 입력한 기록이 사라질 수 있습니다(시크릿 모드 등).'); } } }, 250); };

/* ───────── 전역 데이터 ───────── */
let PX = {}, MAN = null, FUND = {}, RES = null, MK = null; const FEAT = {}, LIVE = {};
let view = 'today', curSym = null, range = '6M', busy = false, btBusy = false, btProg = 0, btMsg = '';
const safe = s => s.replace('^', '_');
const watchSyms = () => [...new Set([...S.watch.map(w => w.sym), ...S.holdings.map(h => h.sym)])];
const needSyms = () => [...new Set([...E.MARKET_SYMS, ...E.MACRO_SYMS, ...watchSyms()])];
const priceOf = sym => { const s = PX[sym]; return s && s.c.length ? s.c.at(-1) : null; };
const isKR = sym => /\.(KS|KQ)$/.test(sym || '');
const fxKRW = () => priceOf('KRW=X') || 1400;                      // 원/달러
const toUSD = (sym, v) => isKR(sym) ? v / fxKRW() : v;           // 한국 종목은 합계 계산용으로 달러 환산
const fmtPx = (sym, v) => isKR(sym) ? (v == null || !isFinite(v) ? '–' : '₩' + Math.round(v).toLocaleString('ko-KR')) : F.usd2(v);
const fmtAmt = (sym, usd) => isKR(sym) ? '₩' + Math.round(usd * fxKRW()).toLocaleString('ko-KR') : F.usd(usd);
const dispName = w => w && w.name ? w.name : w ? w.sym : '';
const params = () => (RES && RES.params) || E.DEFAULTS();

/* ───────── 시장 시간·신선도 ───────── */
function etNow() { const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', weekday: 'short', hour: '2-digit', minute: '2-digit', hour12: false, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date()).map(x => [x.type, x.value])); const h = +p.hour % 24, m = +p.minute, wd = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(p.weekday); return { wd, mins: h * 60 + m, date: `${p.year}-${p.month}-${p.day}` }; }
const krOpen = () => { const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Seoul', weekday: 'short', hour: '2-digit', minute: '2-digit', hour12: false }).formatToParts(new Date()).map(x => [x.type, x.value])), m = (+p.hour % 24) * 60 + +p.minute; return !['Sat', 'Sun'].includes(p.weekday) && m >= 540 && m < 935; };
const marketOpen = () => { const t = etNow(); return t.wd >= 1 && t.wd <= 5 && !US_HOL.has(t.date) && t.mins >= 570 && t.mins < (US_EARLY.has(t.date) ? 780 : 960); };
function expectedBar() { const t = etNow(); let d = new Date(t.date + 'T00:00:00Z'); const before = t.mins < 570; if (before || t.wd === 0 || t.wd === 6 || US_HOL.has(t.date)) { do { d = new Date(d.getTime() - 864e5); } while ([0, 6].includes(d.getUTCDay()) || US_HOL.has(d.toISOString().slice(0, 10))); } else if (t.wd >= 1 && t.wd <= 5) { /* 오늘 */ } return d.toISOString().slice(0, 10); }
function freshness() {
  const spy = PX.SPY; if (!spy) return { k: 'bad', t: '데이터 없음', d: '시세 데이터를 아직 받지 못했습니다.' };
  const last = spy.d.at(-1), exp = expectedBar(), upd = Math.max(MAN?.updated ? MAN.updated * 1000 : 0, ...Object.values(PX).map(x => x.t ? x.t * (x.t < 1e12 ? 1000 : 1) : 0)), age = Date.now() - upd, open = marketOpen();
  const lagDays = Math.round((Date.parse(exp) - Date.parse(last)) / 864e5), mins = Math.round(age / 6e4), ageTxt = mins < 60 ? mins + '분 전' : mins < 2880 ? Math.round(mins / 60) + '시간 전' : Math.round(mins / 1440) + '일 전';
  let k = 'ok', t = (open ? '장중 ' : '종가 ') + ageTxt; if (open && liveAt && Date.now() - liveAt < 75e3) t = '실시간 ' + Math.max(1, Math.round((Date.now() - liveAt) / 1e3)) + '초 전';
  const lagSyms = MAN && MAN.symbols ? S.watch.filter(w => !isKR(w.sym) && MAN.symbols[w.sym] && MAN.symbols[w.sym].last && MAN.symbols[w.sym].last < exp).length : 0;
  if (lagDays >= 3 || age > 3 * 864e5) k = 'bad'; else if (lagSyms >= 3 && lagDays >= 1) k = 'warn'; else if ((lagDays >= 1 && age > 3 * 36e5) || (open && age > 40 * 6e4) || age > 30 * 36e5) k = 'warn';
  return { k, t, d: `마지막 봉 ${last} · 기대 ${exp} · 갱신 ${ageTxt}${open ? ' · 장중(마지막 봉은 잠정치)' : ''}`, open };
}

/* ───────── 시세 수집(다중 경로 · 점진 갱신 · 마지막 정상값 유지) ───────── */
let LIVE_URL = '';   // 배포 시 data/live.json 에서 읽는 공개 워커 주소(비밀 아님). 바꾸면 index.html 의 CSP connect-src 도 함께 바꾼다
const proxyBase = () => LIVE_URL;
const localApi = () => /^https?:/.test(location.protocol) && !/github\.io$/.test(location.hostname);   // PC 서버(server.py)의 /api 를 쓸 수 있는 곳
async function jget(url, ms = 12000, opt) { const c = new AbortController(), t = setTimeout(() => c.abort(), ms); try { const r = await fetch(url, Object.assign({ signal: c.signal }, opt)); if (!r.ok) throw new Error(r.status); return await r.json(); } finally { clearTimeout(t); } }
async function putPX(sym, o) { PX[sym] = o; IDB.set('px:' + sym, o); }
// 야후 일봉 시각 → 거래일. 환율(=X)은 서머타임 때 전날 23시(UTC)로 찍히고 주말에는 현재가 조각이 붙는다 → 2시간을 더하고 토·일은 직전 금요일
function barDay(sym, t) { if (!/=X$/.test(sym || '')) return new Date(t * 1000).toISOString().slice(0, 10); const d = new Date((t + 7200) * 1000); while (d.getUTCDay() === 0 || d.getUTCDay() === 6) d.setTime(d.getTime() - 864e5); return d.toISOString().slice(0, 10); }
function parseYahoo(j) { const r = j.chart.result[0], ts = r.timestamp, q = r.indicators.quote[0].close, d = [], c = []; for (let i = 0; i < ts.length; i++) if (q[i] != null) { const day = barDay(r.meta && r.meta.symbol, ts[i]); if (d.at(-1) === day) c[c.length - 1] = +q[i].toFixed(4); else { d.push(day); c.push(+q[i].toFixed(4)); } } if (c.length < 5) throw new Error('데이터 부족'); return { d, c, mt: r.meta.regularMarketTime, fx: /=X$/.test((r.meta && r.meta.symbol) || '') }; }
function merge(old, nw) { if (!old || old.c.length < 100) return nw; const m = new Map(old.d.map((d, i) => [d, old.c[i]]).filter(([d]) => !nw.fx || ![0, 6].includes(new Date(d).getUTCDay()))); nw.d.forEach((d, i) => m.set(d, nw.c[i])); const d = [...m.keys()].sort(); return { d, c: d.map(x => m.get(x)), t: Date.now(), mt: nw.mt }; }
async function fetchLive(sym, rng) {
  const e = encodeURIComponent(sym), routes = [];   // 제3자 프록시·직접 호출 없이 우리 워커와 PC 서버만(보유 종목 티커가 다른 곳으로 새지 않게)
  if (proxyBase()) routes.push(proxyBase() + `/api/chart?s=${e}&range=${rng}`);
  if (localApi()) routes.push(`/api/chart?s=${e}&range=${rng}`);
  let err; for (const u of routes) { try { const o = parseYahoo(await jget(u, 10000)); o.t = Date.now(); return o; } catch (x) { err = x; } } throw err || new Error('실패');
}
async function syncStatic() {   // 1순위: 같은 출처의 data/ (GitHub Actions·PC 서버가 자동 갱신) — CORS·차단 없음
  try {
    const man = await jget('data/manifest.json?t=' + Date.now(), 8000, { cache: 'no-store' }), local = (await IDB.get('man')) || { symbols: {} }, todo = [];
    for (const s of Object.keys(man.symbols)) if (!PX[s] || (man.symbols[s].t || 0) > ((local.symbols[s] || {}).t || 0)) todo.push(s);
    let n = 0; const q = [...todo]; const w = async () => { while (q.length) { const s = q.shift(); try { const j = await jget('data/px/' + safe(s) + '.json?v=' + (man.symbols[s].t || 0), 20000); const o = { d: j.d, c: j.c, t: (j.t || 0) * 1000, mt: j.mt }; await putPX(s, PX[s] && PX[s].mt > (j.mt || 0) && PX[s].d.at(-1) >= o.d.at(-1) ? merge(o, PX[s]) : o); local.symbols[s] = man.symbols[s]; n++; } catch (e) { } } };
    await Promise.all([w(), w(), w(), w()]);
    MAN = man; await IDB.set('man', Object.assign(local, { updated: man.updated })); try { FUND = await jget('data/fund.json?t=' + man.updated, 8000); IDB.set('fund', FUND); } catch (e) { }
    return { ok: true, n, stale: man.updated ? (Date.now() / 1e3 - man.updated) : 1e9 };
  } catch (e) { return { ok: false, n: 0, stale: 1e9 }; }
}
async function syncLive(only) {    // 2순위: 실시간 경로(프록시/직접) — 최근 1개월만 받아 병합. 처음 보는 종목은 전체 이력
  const syms = only || needSyms(), fails = []; let n = 0; const q = [...syms];
  const w = async () => { while (q.length) { const s = q.shift(); try { const full = !PX[s] || PX[s].c.length < 300; const o = await fetchLive(s, full ? 'max' : '1mo'); await putPX(s, full ? o : merge(PX[s], o)); n++; } catch (e) { fails.push(s); } } };
  await Promise.all([w(), w(), w()]); return { n, fails };
}
async function refresh(manual) {
  if (busy) return; busy = true; $('#btnRefresh').classList.add('spin');
  try {
    loadCal(); loadMac(); 
    syncCNN().then(ok => { if (ok) { recompute(); softRender(); } });   // CNN 공포탐욕(브라우저 직접 읽기, 5분 간격)
    let st = await syncStatic(), msg = ''; syncTracker().then(() => { if (view === 'stock') softRender(); });
    const f0 = freshness(), needLive = manual || !st.ok || f0.k !== 'ok' || watchSyms().some(s => !PX[s]);
    if (needLive) {
      if (manual && localApi()) await fetch('/api/refresh').catch(() => { });   // PC 서버 사용 시 즉시 갱신 요청
      const miss = watchSyms().filter(s => !PX[s]), r = await syncLive(manual || !st.ok ? undefined : [...new Set([...miss, 'SPY', 'QQQ', '^VIX', 'KRW=X'])]);
      if (manual && /^https?:/.test(location.protocol)) { await new Promise(r => setTimeout(r, 1500)); st = await syncStatic(); }
      if (r.fails.length && r.n === 0 && !st.ok) msg = '⚠ 시세 서버에 연결하지 못했습니다. 저장된 마지막 정상 데이터로 표시 중이며, 연결되면 자동으로 따라잡습니다.';
      else if (r.fails.length) msg = `일부 종목(${r.fails.slice(0, 5).join(', ')}) 갱신 실패 — 마지막 정상값 사용`;
    }
    setStatus(msg);
  } catch (e) { setStatus('갱신 오류: ' + e.message); }
  busy = false; $('#btnRefresh').classList.remove('spin');
  recompute(); softRender(); maybeBacktest();
}
// 입력 중이거나 모달이 열려 있으면 화면을 통째로 다시 그리지 않아(입력 손실 방지) 상태 표시만 갱신
function softRender() { const a = document.activeElement, typing = a && ['INPUT', 'TEXTAREA', 'SELECT'].includes(a.tagName) && a.id !== 'kq'; if (typing || !$('#modal').hidden || (view === 'stock' && (PTRS.size || PINCH)) || SORT) { renderFresh(); return; } render(); }   // 차트를 끄는 중에는 다시 그리지 않는다
function setStatus(t) { $('#status').textContent = t || ''; }
let tickN = 0;
function tick() {   // 1분마다 가벼운 확인(manifest) — 앱을 켜 두거나 화면을 다시 볼 때 자동으로 최신화
  if (document.hidden || !S.settings.auto) return; tickN++;
  const every = marketOpen() ? 2 : 10; if (tickN % every === 0 || tickN === 1) refresh(false); else refreshLight();
}
/* 앱 자동 업데이트: 배포 때 코드가 바뀐 경우에만 version.json 값이 바뀜 → 열려 있는 앱이 감지해 스스로 새로고침(입력 중이면 끝난 뒤) */
let APP_V = null;
async function checkUpdate() {
  try {
    const j = await jget('version.json?t=' + Date.now(), 6000, { cache: 'no-store' }); if (APP_V == null) { APP_V = j.v; return; } if (j.v === APP_V) return;
    const a = document.activeElement; if ((a && ['INPUT', 'TEXTAREA', 'SELECT'].includes(a.tagName)) || !$('#modal').hidden) { setStatus('새 버전이 있습니다. 입력을 마치면 자동으로 적용됩니다.'); return; }
    setStatus('새 버전으로 업데이트 중…'); try { (await navigator.serviceWorker?.getRegistration())?.update(); } catch (e) { } setTimeout(() => location.reload(), 600);
  } catch (e) { /* 개발 서버 등 version.json 없음 */ }
}
/* 실시간 계층: 장중 20초마다 '배치 API'(PC 서버 또는 내 프록시)로 최근 일봉을 받아 마지막 봉을 갱신. 없으면 조용히 건너뜀(5분 주기 data/ 가 기본) */
let liveAt = 0, liveBusy = false;
async function liveTick() {
  if (document.hidden || !S.settings.auto || busy || liveBusy || (!(marketOpen() || krOpen()) && Date.now() - liveAt < 60e3)) return;   // 장이 닫혀 있어도 1분마다 확인(마감 직후 전일 대비 등락률이 늦게 바뀌지 않게)
  const bases = []; if (proxyBase()) bases.push(proxyBase()); if (localApi()) bases.push('');
  if (!bases.length) return; liveBusy = true;
  const syms = [...new Set(['KRW=X', 'DX-Y.NYB', 'SPY', 'QQQ', '^VIX', '^VIX3M', ...watchSyms()])].slice(0, 30);
  try {
    for (const b of bases) {
      try {
        const j = await jget(`${b}/api/batch?s=${encodeURIComponent(syms.join(','))}&range=5d`, 8000, { cache: 'no-store' }); let n = 0;
        let chg = 0; for (const s in j) { const o = j[s]; if (o && o.c && o.c.length && PX[s]) { const sig0 = PX[s].c.at(-1) + '|' + PX[s].d.at(-1) + '|' + (PX[s].mt || 0); PX[s] = merge(PX[s], { d: o.d, c: o.c, mt: o.mt, fx: /=X$/.test(s) }); PX[s].t = Date.now(); if (PX[s].c.at(-1) + '|' + PX[s].d.at(-1) + '|' + (PX[s].mt || 0) !== sig0) { IDB.set('px:' + s, PX[s]); chg++; } n++; } }
        if (n) { liveAt = Date.now(); if (chg) { recompute(); softRender(); } else renderFresh(); break; }
      } catch (e) { /* 다음 경로 */ }
    }
  } finally { liveBusy = false; }
}
async function refreshLight() { const before = MAN?.updated; try { const m = await jget('data/manifest.json?t=' + Date.now(), 6000, { cache: 'no-store' }); if (m.updated !== before) refresh(false); else renderFresh(); } catch (e) { renderFresh(); } }

/* ───────── 프리장·애프터장 가격(미국) ─────────
   내 계좌의 평가금액·수익률과 종목 화면의 표시에만 쓴다. 매수 신호·점수·과거 검증은 정규장 종가 그대로다.
   야후는 미 동부 04:00~20:00 의 거래만 준다(그 밖의 밤 시간 거래는 없음). 한국 종목은 정규장 가격만. */
let EXT = {}, extAt = 0, extBusy = false;
const isUS = s => /^[A-Z][A-Z0-9-]{0,9}$/.test(s || '');
const etDay = t => new Date(t * 1000).toLocaleDateString('sv-SE', { timeZone: 'America/New_York' });
// 지금 쓸 수 있는 장외 가격: 정규장 중이 아니고, 마지막 정규장 값보다 새로울 때만
function extNow(sym) {
  const x = EXT[sym], p = PX[sym], kr = isKR(sym); if (!x || !p || !p.c.length || (kr ? krOpen() : marketOpen())) return null;
  if (kr && x.s === 'post' && p.d.at(-1) !== kstDay(x.t)) return null;   // 그날 KRX 종가를 아직 못 받았으면 비교하지 않는다
  const reg = kr ? p.c.at(-1) : x.reg;   // 한국 종목의 ‘정규장 값’은 앱의 KRX 종가
  if (!(x.p > 0 && reg > 0) || Date.now() / 1000 - x.t > 4.5 * 86400 || x.t < (p.mt || 0) - 60 || p.d.at(-1) > (kr ? kstDay(x.t) : etDay(x.t))) return null;
  return { p: x.p, t: x.t, s: x.s, reg, kr, chg: x.p / reg - 1 };
}
// 한국 시간 기준 정규장(KRX 09:00~15:30)과 대체거래소(NXT) 장외 시간(08:00~09:00, 15:30~20:00)
const kstNow = () => { const d = new Date(Date.now() + 9 * 36e5); return { wd: d.getUTCDay(), mins: d.getUTCHours() * 60 + d.getUTCMinutes() }; };
const kstDay = t => new Date((t + 9 * 3600) * 1000).toISOString().slice(0, 10);
const krExtHours = () => { const t = kstNow(); return t.wd >= 1 && t.wd <= 5 && ((t.mins >= 480 && t.mins < 540) || (t.mins >= 930 && t.mins < 1200)); };
// 미국 지수 선물(야간에도 거래) — 미국 개별 종목의 야간 거래 가격은 무료 자료가 없어 선물로 분위기를 본다
const FUT = { d: null, at: 0, busy: false };
const FUT_ROWS = [['NQ=F', '나스닥100 선물'], ['ES=F', 'S&P500 선물']];
async function futTick() {
  const b = proxyBase(); if (!b || document.hidden || !S.settings.auto || FUT.busy || Date.now() - FUT.at < 30e3) return; FUT.busy = true; FUT.at = Date.now();
  try {
    const j = await jget(`${b}/api/batch?s=${encodeURIComponent(FUT_ROWS.map(r => r[0]).join(','))}`, 8000, { cache: 'no-store' }); let chg = false;
    const d = {}; for (const [s] of FUT_ROWS) { const o = j[s]; if (o && o.c && o.c.length > 1) d[s] = { p: +o.c.at(-1), prev: +o.c.at(-2), t: +o.mt || 0 }; }
    if (Object.keys(d).length) { chg = JSON.stringify(d) !== JSON.stringify(FUT.d); FUT.d = d; }
    if (chg && (view === 'today' || view === 'market')) softRender();
  } catch (e) { /* 다음에 다시 */ }
  FUT.busy = false;
}
function futLine() {
  if (!FUT.d) return '';
  const rows = FUT_ROWS.filter(([s]) => FUT.d[s]).map(([s, n]) => { const x = FUT.d[s], c = x.p / x.prev - 1; return `<span>${n} <b>${x.p.toLocaleString('en-US', { maximumFractionDigits: 0 })}</b> <span class="${cls(c)}">${F.pct(c)}</span></span>`; });
  const at = Math.max(...Object.values(FUT.d).map(x => x.t)), hm = at ? new Date(at * 1000).toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' }) : '';
  return `<div class="card futline"><div class="small muted">야간·장외 분위기(지수 선물${hm ? ' · ' + hm + ' 기준' : ''})</div><div class="row small" style="gap:14px">${rows.join('')}</div></div>`;
}
const extHours = () => { const t = etNow(); return t.wd >= 1 && t.wd <= 5 && !US_HOL.has(t.date) && t.mins >= 240 && t.mins < 1200 && !marketOpen(); };
// 미국 야간거래 시간(미 동부 20:00~04:00, 일요일 밤~금요일 새벽)
const usNight = () => { const t = etNow(); return (t.mins >= 1200 && t.wd !== 5 && t.wd !== 6) || (t.mins < 240 && t.wd !== 0 && t.wd !== 6); };
const extName = x => x.s === 'night' ? (usNight() ? '야간거래' : '야간 마감') : x.kr ? (x.s === 'pre' ? '프리마켓(NXT)' : krExtHours() ? '애프터마켓(NXT)' : '애프터 마감(NXT)') : x.s === 'pre' ? '프리장' : extHours() && etDay(x.t) === etNow().date ? '애프터장' : '애프터장 마감';
async function extTick(force) {
  futTick(); if (document.hidden || !S.settings.auto || extBusy) return;
  if (!force && Date.now() - extAt < (extHours() || krExtHours() || usNight() ? 10e3 : 15 * 6e4)) return;   // 장외 시간에는 약 10초, 그 밖(밤·주말)은 15분마다
  const syms = [...new Set([...(view === 'stock' && curSym ? [curSym] : []), ...S.holdings.map(h => h.sym), ...S.watch.map(w => w.sym)])].filter(s => isKR(s) ? !krOpen() : isUS(s) && !marketOpen()).slice(0, 30);
  const bases = []; if (proxyBase()) bases.push(proxyBase()); if (localApi()) bases.push('');
  if (!syms.length || !bases.length) return; extBusy = true; extAt = Date.now();
  try {
    for (const b of bases) {
      try {
        const j = await jget(`${b}/api/ext?s=${encodeURIComponent(syms.join(','))}`, 8000, { cache: 'no-store' }); let chg = 0;
        for (const s of syms) { const o = j[s]; if (o && o.p > 0 && o.reg > 0 && o.t > 0 && (o.s === 'pre' || o.s === 'post' || o.s === 'night')) { if (!EXT[s] || EXT[s].p !== o.p || EXT[s].s !== o.s) chg++; EXT[s] = { p: +o.p, reg: +o.reg, t: +o.t, s: o.s }; } else if (s in j && EXT[s]) { delete EXT[s]; chg++; } }
        if (chg) { IDB.set('ext', EXT); if (view === 'acct' || view === 'stock' || view === 'today') softRender(); }
        break;
      } catch (e) { /* 다음 경로 */ }
    }
  } finally { extBusy = false; }
}

/* ───────── CNN 공포탐욕 지수 ─────────
   CNN 서버는 스크립트·서버(GitHub 등)의 요청을 봇으로 차단하므로, 일반 웹페이지처럼 '사용자 휴대폰 브라우저가 직접' 읽는다(헤더 위장 없음).
   읽지 못하면 자체 공포지수(가격 기반, 과거 검증됨)로 자동 대체. */
let CNN = null, cnnTry = 0;
const CNN_KO = { 'extreme fear': '극단적 공포', fear: '공포', neutral: '중립', greed: '탐욕', 'extreme greed': '극단적 탐욕' };
const CNN_PARTS = { market_momentum_sp500: '시장 모멘텀(S&P500 vs 125일선)', stock_price_strength: '주가 강도(신고가·신저가)', stock_price_breadth: '주가 폭(거래량)', put_call_options: '풋/콜 옵션', market_volatility_vix: '변동성(VIX)', junk_bond_demand: '정크본드 수요', safe_haven_demand: '안전자산 수요' };
const cnnLive = () => CNN && S.settings.fearSrc !== 'own' && Date.now() - Date.parse(CNN.t) < 48 * 36e5 ? CNN : null;
async function syncCNN(force) {
  if (!force && Date.now() - cnnTry < 5 * 6e4) return; cnnTry = Date.now();
  try {
    const j = await jget('https://production.dataviz.cnn.io/index/fearandgreed/graphdata', 12000, { cache: 'no-store' }), fg = j.fear_and_greed; if (!fg || fg.score == null) throw new Error('형식');
    const parts = {}; for (const k in CNN_PARTS) if (j[k]) parts[k] = { score: j[k].score, rating: j[k].rating };
    const hist = ((j.fear_and_greed_historical || {}).data || []).map(p => ({ d: new Date(p.x).toISOString().slice(0, 10), v: p.y })).slice(-400);   // 화면에는 소수 1자리로 보여 준다(CNN 화면은 소수점을 버린 정수)
    CNN = { score: fg.score, rating: fg.rating, prev: fg.previous_close, t: fg.timestamp, parts, hist }; IDB.set('cnn', CNN); return true;
  } catch (e) { return false; }
}

/* ───────── 분석 ───────── */
function recompute() {
  try { MK = E.buildMarket(PX); } catch (e) { MK = null; }
  if (!MK) return;
  const qd = PX.QQQ ? (() => { const m = new Map(PX.QQQ.d.map((d, i) => [d, i])); return { byDate: (d, h) => { const j = m.get(d); return j != null && j >= h ? PX.QQQ.c[j] / PX.QQQ.c[j - h] - 1 : null; } }; })() : null;
  const p = params(), cn = cnnLive(), fearOv = cn ? 100 - cn.score : null;
  for (const w of S.watch) {
    const s = PX[w.sym]; if (!s || s.c.length < E.START + 10) { delete LIVE[w.sym]; continue; }
    const key = w.sym + '|' + s.c.length + '|' + s.d.at(-1) + '|' + s.c.at(-1) + '|' + MK.n + '|' + (MK.vix.at(-1)) + '|' + w.lev + '|' + (params().fearV || 1) + '|' + (fearOv == null ? '-' : Math.round(fearOv));
    let ent = FEAT[w.sym]; if (!ent || ent.key !== key) { const f = E.features(w, s, MK, { qqq: qd, fearV: p.fearV || 1 }); if (!f) { delete LIVE[w.sym]; continue; } ent = FEAT[w.sym] = { key, F: f }; }
    const tk = S.tkr[w.sym] || {}, auto = FUND[w.sym] && FUND[w.sym].fair, man = tk.fv && tk.fv.cf > 0 ? fairManual(tk.fv) : null;
    ent.fair = man || auto || null; ent.fairSrc = man ? '수동' : auto ? '자동(재무)' : null;
    E.applyLive(ent.F, { fair: ent.fair, resolve: tk.resolve, bad: tk.bad, fear: fearOv });
    LIVE[w.sym] = E.live(ent.F, p);
    for (const L of ['P', 'D', 'C']) if (LIVE[w.sym].lens[L].score < 20) delete S.episodes[w.sym + '|' + L];
  }
  trackSignals(); checkAlerts();
}
const fairManual = fv => { const r = fv.r ?? .1; return fv.cf * Math.pow(1 + fv.g, 3) * fv.mult / Math.pow(1 + r, 3); };
/* 실전 추적: 앱이 낸 매수 신호를 기록하고, 시간이 지나면 실제 수익률로 평가 */
function trackSignals() {
  const today = etNow().date; let ch = false;
  for (const s in LIVE) for (const L of ['C']) {
    const x = LIVE[s].lens[L]; if (x.k < 1 || x.over || !x.fresh) continue;
    const last = [...S.ledger].reverse().find(e => e.sym === s && e.L === L);
    if (last && (Date.parse(today) - Date.parse(last.date)) / 864e5 < 7 && last.k >= x.k) continue;
    S.ledger.push({ id: today + s + L + x.k, sym: s, L, k: x.k, date: LIVE[s].date, px: LIVE[s].price, score: x.score, ver: RES ? RES.asof : 'default' }); ch = true;
    if (S.settings.notify && !S.ledger.some(e => e.id === today + s + L + x.k && e !== S.ledger.at(-1))) notify(`${s} ${x.k}차 신호`, `점수 ${x.score} · ${fmtPx(s, LIVE[s].price)}`);
  }
  if (ch) { S.ledger = S.ledger.slice(-600); save(); }
}
async function notify(t, b) { try { if (Notification.permission !== 'granted') return; const reg = await navigator.serviceWorker?.getRegistration(); reg ? reg.showNotification(t, { body: b, icon: 'icon-192.png', tag: t }) : new Notification(t, { body: b }); } catch (e) { } }

/* ───────── 검증·자동 보정(Web Worker) ───────── */
function maybeBacktest(force) {
  if (btBusy || !MK) return; const have = S.watch.filter(w => PX[w.sym]).length; if (have < 3) return;
  const age = RES ? Date.now() - (RES.at || 0) : 1e18;
  if (force || !RES || RES.ver !== E.VERSION || (S.settings.auto && age > 24 * 36e5 && !document.hidden)) runBacktest();
}
function runBacktest() {
  if (btBusy) return; btBusy = true; btProg = .01; btMsg = '준비 중'; if (view === 'set') render();
  const px = {}; for (const s of [...E.MARKET_SYMS, ...E.MACRO_SYMS, ...watchSyms()]) if (PX[s]) px[s] = { d: PX[s].d, c: PX[s].c };
  let w; try { w = new Worker('bt-worker.js'); } catch (e) { btBusy = false; setStatus('이 브라우저는 백그라운드 검증을 지원하지 않습니다.'); return; }
  w.onmessage = async ev => {
    const m = ev.data;
    if (m.type === 'progress') { btProg = m.p; btMsg = m.t; if (view === 'set') updProg(); }
    else if (m.type === 'done') { RES = m.result; RES.at = Date.now(); await IDB.set('bt', RES); btBusy = false; w.terminate(); for (const k in FEAT) delete FEAT[k]; recompute(); softRender(); }
    else if (m.type === 'error') { btBusy = false; w.terminate(); setStatus('검증 오류: ' + m.msg); render(); }
  };
  w.onerror = e => { btBusy = false; setStatus('검증 워커 오류: ' + (e.message || '')); render(); };
  w.postMessage({ px, watch: S.watch.filter(x => PX[x.sym] && !isKR(x.sym)) });
}
function updProg() { const b = $('#btBar'); if (b) b.style.width = (btProg * 100) + '%'; const t = $('#btMsg'); if (t) t.textContent = btMsg; }

/* ───────── 포트폴리오·추천 ───────── */
function portfolio(useExt = true) {   // useExt: 프리장·애프터장 가격 반영(내 계좌 표시용). 매수 금액 계산은 정규장 가격으로
  let stocks = 0, lev = 0; const rows = S.holdings.map(h => { const x = useExt ? extNow(h.sym) : null, p = x ? x.p : priceOf(h.sym) ?? h.avg, val = toUSD(h.sym, h.qty * p), w = S.watch.find(x => x.sym === h.sym), L = w?.lev || 1; stocks += val; if (L > 1) lev += val; return { ...h, p, x, np: priceOf(h.sym) == null, val, pl: h.avg ? p / h.avg - 1 : 0, L, beta: w?.beta || 1 }; });
  const eq = stocks + (S.cash || 0); rows.forEach(r => r.wt = eq ? r.val / eq : 0); return { rows, stocks, lev, eq, cashPct: eq ? (S.cash || 0) / eq : null, levPct: eq ? lev / eq : 0 };
}
function confLine(L, k) {
  if (!RES) return '';
  const nb = RES.neutral?.lens[L]?.byK[k], ob = RES.lens[L].oos.byK[k], base = RES.neutral?.lens[L]?.h[60]?.baseWin, a = [];
  if (nb && nb.n >= 5) a.push(`지수·섹터 ETF ${RES.neutral.from}~ ${k}차 신호 후 60일 상승 ${F.p0(nb.win60)} (n=${nb.n}, 아무 날 매수 ${F.p0(base)})`);
  if (ob && ob.n >= 5) a.push(`내 종목군 표본외 ${F.p0(ob.win60)} (n=${ob.n})`);
  return a.join(' · ');
}
function planFor(sym, L) {
  const lv = LIVE[sym], ent = FEAT[sym]; if (!lv) return null; const x = lv.lens[L], st = S.settings, P = portfolio(false), hold = P.rows.find(r => r.sym === sym), trimOn = params().trim !== false;
  const r = { kind: 'wait', label: '', lines: [], amount: null, shares: null, k: x.k, L };
  if (x.over) {
    r.kind = 'trim'; r.label = '과열 — 신규 매수 중단'; r.lines.push('주봉 RSI 70↑ 또는 고점권 과도한 이격: 추격 매수하지 않습니다.');
    r.lines.push(trimOn ? '검증상 분할 익절이 도움이 되는 구간 — 수익 중이면 1/3씩 나눠 일부 차익을 실현하는 것도 선택지입니다.' : '과거 검증에서 익절·감량은 성과를 깎아(꾸준히 보유가 우세) 신규 매수만 멈추고 보유는 유지하는 쪽이 더 나았습니다(미래를 보장하지 않습니다).');
    if (hold && hold.pl > 0 && trimOn) { const t = st.tp.filter(v => hold.pl * 100 >= v).length; if (t) r.lines.push(`보유 수익률 ${F.pct(hold.pl, 0)} — 익절 기준(${st.tp.slice(0, t).join('/')}%) 도달.`); }
    return r;
  }
  if (x.k === 0) { r.kind = x.score >= 25 ? 'hold' : 'wait'; r.label = x.score >= 25 ? '관찰 — 신호가 아직 덜 겹침' : '관망 — 현금 유지'; r.lines.push(x.score >= 25 ? '신호가 더 깊어지거나 추가될 때까지 대기.' : '켜진 신호가 부족합니다. 아무 때나 사지 않습니다.'); return r; }
  const names = ['', '1차(소액 탐색)', '2차(비중 확대)', '3차(점수 구간이 가장 높음 · 확률 아님)'];
  if (!x.fresh) {   // 과거 검증: 점수대별 상승 확률은 거의 차이 없고, '신호가 처음 켜진 구간'에서만 우위가 있었음
    r.kind = 'hold'; r.label = `신호 지속 중 — 신규 진입 우위 낮음 (${x.k}차 신호 후 ${x.since ?? '?'}일)`;
    r.lines.push('점수가 높아도 이미 켜진 지 오래된 구간입니다. 과거 검증에서 의미 있는 구간은 신호가 처음 켜진 뒤 약 10거래일 이내였습니다.'); if (x.note) r.lines.push(x.note); return r;
  }
  r.kind = 'buy'; r.label = `신규 신호 · 분할 검토 ${names[x.k]}`; r.lines.push(`점수 ${x.score}/100 · 신호 후 ${x.since}일째`); if (x.note) r.lines.push(x.note);
  const cl = confLine(L, x.k); if (cl) r.lines.push('과거 검증: ' + cl);
  if ((S.episodes[sym + '|' + L] || []).includes(x.k)) { r.kind = 'hold'; r.label = `이번 하락 구간에서 ${x.k}차 이미 집행 — 대기`; r.lines.push('같은 차수는 반복하지 않고 더 강한 신호를 기다립니다.'); return r; }
  if (hold && hold.pl < -.3 && hold.wt > st.maxPos / 100 * .8) { r.kind = 'hold'; r.label = '이미 비중·손실이 큼 — 추가 보류'; r.lines.push('비중이 크고 손실이 크면 늘리지 않습니다.'); return r; }
  if (!P.eq) { r.lines.push(`가용 현금의 ${st.tranche[x.k - 1]}% 사용 (내 계좌 탭에 현금·보유를 입력하면 금액 계산)`); return r; }
  const dep = Math.max(0, S.cash - P.eq * st.reserve / 100); let amt = dep * st.tranche[x.k - 1] / 100; const cur = hold ? hold.val : 0;
  amt = Math.min(amt, Math.max(0, P.eq * st.maxPos / 100 - cur)); if (lv.lev > 1) amt = Math.min(amt, Math.max(0, P.eq * st.maxLev / 100 - P.lev));
  r.amount = Math.max(0, amt); r.shares = Math.floor(r.amount / toUSD(sym, lv.price));
  if (r.amount > 0 && r.shares < 1) { r.lines.push('권장 금액으로는 1주(' + fmtPx(sym, lv.price) + ')도 살 수 없습니다 — 이번 차수는 건너뜁니다.'); r.amount = 0; r.shares = 0; return r; }
  if (r.shares > 0) r.amount = r.shares * toUSD(sym, lv.price);
  r.lines.push(r.amount > 0 ? `내 기준 계산 예시 ${fmtAmt(sym, r.amount)} ≈ ${r.shares}주 (가용 ${F.usd(dep)}의 ${st.tranche[x.k - 1]}%, 한도 적용)` : '비중·레버리지 한도 도달 — 추가 불가');
  if (P.cashPct != null && P.cashPct * 100 < st.cashTarget * .6) r.lines.push('현금 비중이 목표보다 크게 낮음 — 매수보다 현금 확보 우선.');
  return r;
}

/* ───────── 공통 UI ───────── */
const VIEWS = [['today', '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="5" width="16" height="15" rx="2"/><path d="M4 10h16M9 3v4M15 3v4"/></svg>', '오늘'], ['stock', '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 17l5-6 4 3 7-9"/><path d="M4 21h16"/></svg>', '종목'], ['market', '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18"/></svg>', '시장'], ['acct', '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="6" width="18" height="13" rx="2"/><path d="M3 10h18M16 14.5h2"/></svg>', '내 계좌'], ['set', '⚙', '설정']];
function navHTML() { return VIEWS.filter(v => v[0] !== 'set').map(([k, i, t]) => `<button class="nb" data-v="${k}"${k === view ? ' aria-current="page"' : ''}><span class="ic">${i}</span><span>${t}</span></button>`).join(''); }
function go(v, sym) { view = v; if (sym) curSym = sym; try { history.replaceState(null, '', '#' + v + (sym ? '/' + sym : '')); } catch (e) { } lastRendered = null; render(); window.scrollTo(0, 0); }
let modalPushed = false, modalRet = null;   // 팝업이 열린 동안 기록 항목을 하나 쌓아, 뒤로 가기가 앱 종료 대신 팝업 닫기가 되게 한다
function openModal(h) {
  const m = $('#modal'); if (m.hidden) modalRet = document.activeElement;
  m.innerHTML = `<div class="sheet" role="dialog" aria-modal="true" aria-label="상세 보기" tabindex="-1">${h}</div>`; m.hidden = false; const app = $('.app'); if (app) app.inert = true;
  const f = $('input,select', m) || $('.sheet', m); f && f.focus({ preventScroll: true });
  if (!modalPushed) { try { history.pushState({ modal: 1 }, ''); modalPushed = true; } catch (e) { } }
}
function hideModal() { const m = $('#modal'); m.hidden = true; m.innerHTML = ''; const app = $('.app'); if (app) app.inert = false; try { modalRet && modalRet.isConnected && modalRet.focus({ preventScroll: true }); } catch (e) { } modalRet = null; }
const closeModal = nav => {
  hideModal();
  if (modalPushed) { modalPushed = false; if (!nav) { try { if (history.state && history.state.modal) history.back(); } catch (e) { } } }   // nav=true: 곧 다른 화면으로 이동하므로 쌓은 항목을 그대로 둠
};
window.addEventListener('popstate', () => { const m = $('#modal'); if (m && !m.hidden) { modalPushed = false; hideModal(); } });
const pill = (t, k = '') => `<span class="pill ${k}">${esc(t)}</span>`;
const ring = (score, L) => `<div class="ring" style="--p:${score};--rc:${LC[L]}"><b>${score}</b></div>`;
const actPill = (x, p) => p.kind === 'buy' ? pill(x.k + '차 신호', 'good') : p.kind === 'trim' ? pill('과열', 'warn') : (p.kind === 'hold' && x.k > 0 && !x.fresh) ? pill('지속', 'mut') : p.kind === 'hold' ? pill('관찰') : pill('관망', 'mut');
function renderFresh() { const f = freshness(), b = $('#fresh'); b.className = 'fresh ' + f.k; b.innerHTML = `<i></i><span>${esc(f.t)}</span>`; b.title = f.d; }

/* ───────── 화면 도우미 ───────── */
// 괄호 안의 말은 줄이 갈라지지 않게 묶는다
const whole = t => esc(t).replace(/\([^()]{1,14}\)/g, '<span class="nowrap">$&</span>');
// 전일 대비: 화면에 보이는 가격이 저장된 일봉의 마지막 값과 같을 때만 계산한다
function dayChg(sym, price) { const a = PX[sym]; if (!a || a.c.length < 2 || !(Math.abs(a.c.at(-1) / price - 1) < 1e-6)) return null; return a.c.at(-1) / a.c.at(-2) - 1; }
// 52주(종가 252개) 안에서 지금 가격의 위치
function range52(sym, dd) { const m = mktSnap(sym); if (!m || m.pos52 == null) return ''; return `<div class="r52"><div class="r52-t" aria-hidden="true"><i style="left:${clamp(m.pos52 * 100, 2, 98).toFixed(1)}%"></i></div><div class="r52-l"><span>52주 최저<b>${fmtPx(sym, m.lo52)}</b></span><span class="${cls(dd)}">고점 대비<br>${F.pct(dd)}</span><span>52주 최고<b>${fmtPx(sym, m.hi52)}</b></span></div></div>`; }

/* ───────── 오늘 ───────── */
// 환율 카드(참고): 오름·내림에 좋고 나쁨이 없어 색을 칠하지 않는다
function fxCard() {
  const rows = [['KRW=X', '원/달러 환율', '오르면 원화 약세', '원'], ['DX-Y.NYB', '달러인덱스(DXY)', '오르면 달러 강세', '']].map(([s, nm, note, unit]) => {
    const a = PX[s]; if (!a || a.c.length < 25) return '';
    const c = a.c, last = c.at(-1), day = last - c.at(-2), cut = new Date(Date.parse(a.d.at(-1)) - 30 * 864e5).toISOString().slice(0, 10);
    let i = a.d.length - 1; while (i > 0 && a.d[i] > cut) i--;
    const f = v => v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }), sg = v => v >= 0 ? '+' : '';
    return `<button class="fxt" data-dt="px:${esc(s)}"><span class="n">${nm}</span><b>${f(last)}${unit}</b><span class="small"><span class="nowrap">${sg(day)}${f(day)}${unit}</span> <span class="muted">전일</span></span><span class="small">${F.pct(last / c[i] - 1)} <span class="muted">1개월</span></span>${wkSpark(c.slice(-22), true, true).replace('<svg ', '<svg preserveAspectRatio="none" ')}<span class="when muted">${esc(a.d.at(-1).slice(5).replace('-', '/'))} 기준 · ${note}</span></button>`;
  }).join('');
  return rows ? `<div class="card"><h2>환율 <span class="muted small">참고 · 눌러서 추이</span></h2><div class="fx">${rows}</div></div>` : '';
}
function marketNow() {
  if (!MK) return null; const i = MK.n - 1, q = PX.QQQ, o = { vix: MK.vix[i], fear: MK.fear[i], breadth: MK.breadth[i], inv: MK.vix[i] && MK.v3[i] ? MK.vix[i] / MK.v3[i] : null };
  if (q && q.c.length > 252) o.qdd = q.c.at(-1) / maxOf(q.c.slice(-252)) - 1; return o;
}
function vToday() {
  const L = 'C', m = marketNow(), items = S.watch.map(w => ({ w, lv: LIVE[w.sym] })).filter(x => x.lv);
  const cn = cnnLive(), fearV = cn ? 100 - cn.score : m?.fear;   // 공포 정도(높을수록 공포)
  const mood = !m ? ['데이터 대기', ''] : fearV >= 75 ? ['극단적 공포 — 시장 심리 지표일 뿐 바닥 신호가 아닙니다', 'bad'] : fearV >= 55 ? ['공포 — 조정 진행', 'warn'] : fearV <= 25 ? ['극단적 탐욕 — 과열 주의', 'warn'] : fearV <= 45 ? ['탐욕 우세', 'good'] : ['중립', 'good'];
  const [mHead, mSub] = mood[0].split(' — '), dtk = cn ? 'cnn' : 'fear';
  const heat = cn ? cn.score : m ? 100 - m.fear : null;   // 게이지 위치: 0=극단적 공포, 100=극단적 탐욕
  let h = `<div class="hero ${mood[1]}"><button class="hero-main" data-dt="${dtk}"><span class="l">시장 온도</span><b class="verdict">${esc(mHead)}</b><span class="sub">${esc(mSub || (cn ? 'CNN 공포탐욕 지수 기준' : '자체 공포지수 기준'))}</span>${heat == null || !isFinite(heat) ? '' : `<span class="gauge" aria-hidden="true"><i style="left:${clamp(heat, 2, 98).toFixed(1)}%"></i></span><span class="gauge-l" aria-hidden="true"><span>극단적 공포</span><span>중립</span><span>극단적 탐욕</span></span>`}</button><div class="hero-stats"><button data-dt="${dtk}"><span class="l">${cn ? '공포탐욕' : '공포지수'}</span><b>${cn ? cn.score.toFixed(1) : F.n1(m?.fear)}</b><span class="sub">${cn ? esc(CNN_KO[cn.rating] || cn.rating) + ' · CNN' : '자체 계산'}</span></button><button data-dt="px:^VIX"><span class="l">VIX</span><b>${F.n1(m?.vix)}</b><span class="sub">${m?.inv ? (m.inv >= 1 ? '기간구조 역전' : '기간구조 정상') : '–'}</span></button><button data-dt="qdd"><span class="l">QQQ 낙폭</span><b>${F.pct(m?.qdd, 0)}</b><span class="sub">약세 섹터 ${F.p0(m?.breadth)}</span></button></div></div>`;
  const lv = x => x.lv.lens[L], buys = items.filter(x => lv(x).k > 0 && !lv(x).over && lv(x).fresh).sort((a, b) => lv(b).score - lv(a).score), trims = items.filter(x => lv(x).over), watch = items.filter(x => !lv(x).over && !(lv(x).k > 0 && lv(x).fresh) && (lv(x).k > 0 || lv(x).score >= 25)).sort((a, b) => lv(b).score - lv(a).score).slice(0, 6);
  const card = x => { const p = planFor(x.w.sym, L), l = x.lv.lens[L], chg = dayChg(x.w.sym, x.lv.price); return `<button class="act ${p.kind}" data-go="${esc(x.w.sym)}">${ring(l.score, L)}<span class="act-b"><span class="act-h"><span class="t">${esc(dispName(x.w))}</span><span class="act-p">${fmtPx(x.w.sym, x.lv.price)}${chg == null ? '' : `<span class="chg ${cls(chg)}">${F.pct(chg)}</span>`}</span></span>${extChip(x.w.sym)}<span class="act-tags">${actPill(l, p)}${x.w.lev > 1 ? pill(x.w.lev + 'x', 'warn') : ''}${isKR(x.w.sym) ? pill('미국 지표 기준', 'mut') : ''}</span><span class="s">${whole(p.label)}${p.amount ? ' · <span class="nowrap">' + fmtAmt(x.w.sym, p.amount) + ' (' + p.shares + '주)</span>' : ''}</span></span></button>`; };
  h += `<div class="card todaycard"><h2>오늘의 신호 <span class="muted small">점수는 확률이 아닙니다</span></h2>`;
  if (!items.length) h += `<div class="empty">시세를 받는 중이거나 데이터가 없습니다. 우측 상단 ↻ 를 눌러보세요.</div>`;
  else {
    const P0 = portfolio(false), dep0 = P0.eq ? Math.max(0, S.cash - P0.eq * S.settings.reserve / 100) : 0, tot0 = buys.reduce((a, x) => a + (planFor(x.w.sym, L)?.amount || 0), 0);
    const dupNote = buys.length > 1 && P0.eq && tot0 > dep0 * 1.01 ? `<div class="note small" style="margin:0 0 8px">카드마다 같은 현금으로 계산해 예시 금액 합계(${F.usd(tot0)})가 투자 가능 현금(${F.usd(dep0)})을 넘습니다.</div>` : '';
    h += buys.length ? `<p class="small muted" style="margin:0 0 8px">새로 켜진 매수 신호 ${buys.length}개 · 차수별로 나눠서</p>` + dupNote + buys.slice(0, 5).map(card).join('') + (buys.length > 5 ? `<details style="margin-bottom:10px"><summary class="b" style="cursor:pointer;padding:6px 0">나머지 ${buys.length - 5}개 보기</summary><div style="margin-top:8px">${buys.slice(5).map(card).join('')}</div></details>` : '') : `<div class="empty" style="padding:12px">지금은 <b>새로 켜진 매수 신호</b>가 없습니다.</div>`;
    if (trims.length) h += `<h3 style="margin:10px 0 8px">과열 — 신규 매수 중단</h3>` + trims.map(card).join('');
    if (watch.length) h += `<details style="margin-top:10px"><summary class="b" style="cursor:pointer;padding:6px 0">관찰·지속 중 (${watch.length})</summary><div style="margin-top:8px">` + watch.map(card).join('') + `</div></details>`;
  }
  h += `</div>` + futLine() + earnDdayCard() + fxCard();
  const al = (S.alertLog || []).filter(a => Date.now() - a.t < 48 * 36e5).slice(0, 3); if (al.length) h += `<div class="card"><h2>가격 알림</h2>${al.map(a => `<div class="small" style="padding:3px 0">${esc(a.msg)} <span class="muted">${new Date(a.t).toLocaleString('ko-KR', { hour12: false })}</span></div>`).join('')}</div>`;
  $('#v-today').innerHTML = h;
}

/* ───────── 종목 ───────── */
let hover = null, watchEdit = false;
function removeWatch(sym) {
  const w = S.watch.find(x => x.sym === sym); if (!w) return; const held = S.holdings.some(x => x.sym === sym);
  if (!confirm(dispName(w) + ' 을(를) 관심종목에서 삭제할까요?' + (held ? ' (내 계좌의 보유 기록은 남아 있고 시세는 계속 받습니다.)' : ''))) return;
  S.watch = S.watch.filter(x => x.sym !== sym); delete LIVE[sym]; delete FEAT[sym]; if (curSym === sym) curSym = null; if (!S.watch.length) watchEdit = false; save(); recompute(); render();
}
// 관심종목 편집: 순서 바꾸기(끌기 또는 ▲▼)와 삭제. 순서는 S.watch 의 순서 그대로 저장·백업된다
function watchEditor() {
  const n = S.watch.length, mv = (w, to, label, text, off) => `<button class="btn sm" data-mv="${esc(w.sym)}|${to}" aria-label="${esc(dispName(w))} ${label}"${off ? ' disabled' : ''}>${text}</button>`;
  return `<div class="card full"><h2>관심종목 순서·삭제 <button class="btn sm pri" id="editWatch">완료</button></h2><ol class="wl">${S.watch.map((w, i) => `<li data-drag="${esc(w.sym)}"><span class="wl-h" aria-hidden="true">≡</span><span class="wl-n"><b>${esc(dispName(w))}</b>${w.name ? ` <span class="small muted">${esc(w.sym)}</span>` : ''}</span><span class="wl-b">${mv(w, 'up', '위로', '▲', !i)}${mv(w, 'down', '아래로', '▼', i === n - 1)}<button class="btn sm danger" data-delsym="${esc(w.sym)}" aria-label="${esc(dispName(w))} 삭제">✕</button></span></li>`).join('')}</ol></div>`;
}
function moveWatch(sym, to) {
  const i = S.watch.findIndex(w => w.sym === sym); if (i < 0) return;
  const j = clamp(to === 'up' ? i - 1 : i + 1, 0, S.watch.length - 1); if (i === j) return;
  S.watch.splice(j, 0, S.watch.splice(i, 1)[0]); save(); render();
  const same = document.querySelector(`[data-mv="${CSS.escape(sym + '|' + to)}"]:not(:disabled)`) || document.querySelector(`[data-mv^="${CSS.escape(sym + '|')}"]:not(:disabled)`); if (same) same.focus({ preventScroll: true });   // 같은 버튼을 이어서 누를 수 있게
}
// 끌어서 순서 바꾸기(편집 목록과 종목 버튼 줄). 마우스는 바로 끌고, 손가락은 ≡ 손잡이면 바로, 그 밖은 길게 누른 뒤 끈다(짧게 밀면 평소처럼 스크롤)
let SORT = null, sortedAt = 0;
function sortDown(e) {
  if (SORT || e.button > 0) return; const item = e.target.closest?.('[data-drag]'); if (!item || e.target.closest('[data-mv],[data-delsym]')) return;
  const handle = !!e.target.closest('.wl-h'), r = item.getBoundingClientRect();
  SORT = { item, box: item.parentElement, id: e.pointerId, x0: e.clientX, y0: e.clientY, x: e.clientX, y: e.clientY, gx: e.clientX - r.left, gy: e.clientY - r.top, on: false, wait: e.pointerType !== 'mouse' && !handle };
  SORT.hor = SORT.box.classList.contains('chips');
  if (SORT.wait) SORT.timer = setTimeout(sortLift, 350); else if (handle) sortLift();
}
function sortLift() { if (!SORT || !SORT.item.isConnected) return sortEnd(false); SORT.on = true; SORT.item.classList.add('dragging'); document.documentElement.classList.add('sorting'); try { navigator.vibrate?.(10); } catch (e) { } sortPlace(); sortScroll(); }
function sortPlace() {   // 지나친 이웃을 반대편으로 옮기고(끄는 항목은 DOM 에서 떼지 않는다), 끄는 항목은 손가락을 따라가게 한다
  const s = SORT, past = (n, dir) => { if (!n || !n.dataset.drag) return false; const r = n.getBoundingClientRect(), c = s.hor ? r.left + r.width / 2 : r.top + r.height / 2; return dir * ((s.hor ? s.x : s.y) - c) > 0; };
  let n; while (past(n = s.item.nextElementSibling, 1)) s.box.insertBefore(n, s.item); while (past(n = s.item.previousElementSibling, -1)) s.box.insertBefore(n, s.item.nextSibling);
  s.item.style.transform = ''; const r = s.item.getBoundingClientRect(); s.item.style.transform = s.hor ? `translateX(${s.x - s.gx - r.left}px)` : `translateY(${s.y - s.gy - r.top}px)`;
}
function sortScroll() {   // 가장자리에 가까이 가면 목록(세로) · 버튼 줄(가로)이 따라 움직인다
  const s = SORT; if (!s || !s.on) return; if (!s.item.isConnected) return sortEnd(false);
  if (s.hor) { const r = s.box.getBoundingClientRect(), v = s.x < r.left + 44 ? -7 : s.x > r.right - 44 ? 7 : 0; if (v) { const was = s.box.scrollLeft; s.box.scrollLeft += v; if (s.box.scrollLeft !== was) sortPlace(); } }
  else { const v = s.y < 100 ? -9 : s.y > innerHeight - 120 ? 9 : 0; if (v) { const was = scrollY; scrollBy(0, v); if (scrollY !== was) sortPlace(); } }
  s.raf = requestAnimationFrame(sortScroll);
}
function sortMove(e) {
  const s = SORT; if (!s || e.pointerId !== s.id) return; s.x = e.clientX; s.y = e.clientY;
  if (!s.on) { const d = Math.hypot(s.x - s.x0, s.y - s.y0); if (s.wait) { if (d > 9) sortEnd(false); } else if (d > 6) sortLift(); return; }
  if (!s.item.isConnected) return sortEnd(false); sortPlace();
}
function sortEnd(keep) {
  const s = SORT; if (!s) return; SORT = null; clearTimeout(s.timer); cancelAnimationFrame(s.raf); if (!s.on) return;
  s.item.classList.remove('dragging'); s.item.style.transform = ''; document.documentElement.classList.remove('sorting'); sortedAt = Date.now();
  if (keep && s.item.isConnected) { const order = [...s.box.querySelectorAll('[data-drag]')].map(x => x.dataset.drag), at = w => { const i = order.indexOf(w.sym); return i < 0 ? order.length : i; }; S.watch.sort((a, b) => at(a) - at(b)); save(); }
  const left = s.box.scrollLeft; render(); const row = s.hor && document.querySelector('#v-stock > .chips'); if (row) row.scrollLeft = left;
}
document.addEventListener('pointerdown', sortDown);
document.addEventListener('pointermove', sortMove);
document.addEventListener('pointerup', e => { if (SORT && e.pointerId === SORT.id) sortEnd(true); });
document.addEventListener('pointercancel', e => { if (SORT && e.pointerId === SORT.id) sortEnd(false); });
document.addEventListener('touchmove', e => { if (SORT?.on) e.preventDefault(); }, { passive: false });   // 끄는 동안 화면이 같이 밀리지 않게
document.addEventListener('contextmenu', e => { if (e.target.closest?.('[data-drag]')) e.preventDefault(); });
window.addEventListener('click', e => { if (Date.now() - sortedAt < 350) { e.preventDefault(); e.stopPropagation(); } }, true);   // 끌고 놓은 직후의 클릭(종목 선택)은 무시
// 종목 화면의 참고 카드는 접어 두고 눌러서 편다(제목 줄에 요약). 편 상태는 다시 그려도 유지
const FOLD = ['신호 근거', '종목 비교', '배당·분할', '내 가격대 기록', '고점 대비 하락', '실적·예상 범위', '만기별 예상 범위', '옵션 포지션', '공매도·기관', '투자자별 순매매', '가격 알림', '내부자·기관', '주요 뉴스', '차트 분석 요약', '투자지표', 'CTA·헤지펀드', '위험 점검', '거래 내역', '내 매매 기준', '앱 · 백업'];
const OPENED = new Set();
const foldKey = d => view + '|' + (d.querySelector(':scope > summary') || {}).textContent?.replace(/[\d$₩.,%+-]+/g, '').slice(0, 24);
function foldCards(el) {
  for (const c of [...el.children]) {
    const h = c.querySelector(':scope > h2'); if (!h || !c.classList.contains('card') || !FOLD.some(t => h.textContent.startsWith(t))) continue;
    const d = document.createElement('details'); d.className = 'card fold'; const s = document.createElement('summary'); while (h.firstChild) s.appendChild(h.firstChild); h.remove(); d.appendChild(s); while (c.firstChild) d.appendChild(c.firstChild); c.replaceWith(d);
  }
}
// PC 넓은 화면(1080px 이상)의 종목 탭: 차트 아래를 두 열로. 열은 그릴 때 정해 두어, 접힌 카드를 펴도 카드가 옆 열로 옮겨 가지 않는다
const WIDE = matchMedia('(min-width:1080px)');
function splitCols(el) {
  if (!WIDE.matches) return;
  const rest = [...el.children].filter(c => !c.matches('.chips,.quote,.full'));
  if (rest.length < 2) return;
  const box = document.createElement('div'); box.className = 'cols'; const a = document.createElement('div'), b = document.createElement('div'); box.append(a, b); rest[0].before(box);
  const head = c => c.querySelector(':scope > h2, :scope > summary')?.textContent || '', hasVal = rest.some(c => head(c).startsWith('투자지표'));
  for (const c of rest) (head(c).startsWith('차트 분석 요약') || (hasVal && head(c).startsWith('신호 근거')) ? a : b).appendChild(c);
}
WIDE.addEventListener?.('change', () => softRender());
function keepOpen() { document.querySelectorAll('.view.on details').forEach(d => { if (OPENED.has(foldKey(d))) d.open = true; }); }
document.addEventListener('toggle', e => { const d = e.target; if (d.tagName !== 'DETAILS' || !d.isConnected) return; d.open ? OPENED.add(foldKey(d)) : OPENED.delete(foldKey(d)); }, true);
const extChip = sym => { const x = extNow(sym); return x ? `<span class="q-ext small">${extName(x)} <b>${fmtPx(sym, x.p)}</b> <span class="${cls(x.chg)}">${F.pct(x.chg)}</span></span>` : ''; };
const ALL = '__all'; let ALL_SORT = 'order';
// 당일(정규장) 5분봉 추이: 종목 「전체」 화면을 보는 동안만 받는다(장중 20초, 장 밖 10분)
const INTRA = {}; let intraAt = 0, intraBusy = false;
async function intraTick(force) {
  const b = proxyBase(); if (!b || document.hidden || intraBusy || view !== 'stock' || curSym !== ALL) return;
  const gap = marketOpen() || krOpen() ? 20e3 : 600e3; if (!force && Date.now() - intraAt < gap) return; intraBusy = true; intraAt = Date.now();
  try {
    const j = await jget(`${b}/api/intra?s=${encodeURIComponent(watchSyms().slice(0, 30).join(','))}`, 9000, { cache: 'no-store' });
    for (const s in j) if (j[s] && j[s].c && j[s].c.length > 1) INTRA[s] = j[s];
    if (view === 'stock' && curSym === ALL) softRender();
  } catch (e) { /* 다음 주기에 다시 */ } finally { intraBusy = false; }
}
const scrollChip = el => { const c = el.querySelector('.chips [aria-pressed="true"]'); if (c) c.scrollIntoView({ inline: 'center', block: 'nearest' }); };
// 종목 탭 맨 앞 「전체」: 관심종목 전체의 현재가·등락·추이를 한 화면에
function allView() {
  const rows = S.watch.map((w, i) => { const lv = LIVE[w.sym], a = PX[w.sym], p = lv ? planFor(w.sym, S.settings.lens) : null, d1 = lv ? dayChg(w.sym, lv.price) : null, n = a ? a.c.length : 0, r = k => n > k ? a.c[n - 1] / a.c[n - 1 - k] - 1 : null; return { w, lv, p, d1, d5: r(5), d21: r(21), a, i }; });
  const sorted = rows.slice(); if (ALL_SORT === 'chg') sorted.sort((x, y) => (y.d1 ?? -9) - (x.d1 ?? -9));
  const up = rows.filter(x => x.d1 > 0).length, dn = rows.filter(x => x.d1 < 0).length, sig = rows.filter(x => x.p && x.p.kind === 'buy').length;
  let h = `<div class="card"><h2>관심종목 전체 <span class="muted small">${rows.length}개 · 오름 ${up} · 내림 ${dn}${sig ? ` · 신규 매수 신호 ${sig}` : ''}</span></h2><div class="chips seg2" style="margin-bottom:6px"><button class="chip" data-allsort="order" aria-pressed="${ALL_SORT === 'order'}">내 순서</button><button class="chip" data-allsort="chg" aria-pressed="${ALL_SORT === 'chg'}">등락률순</button></div>`;
  if (!rows.length) return h + '<div class="empty">종목을 추가하세요.</div></div>';
  h += `<div class="allh small muted"><span>종목</span><span>당일 추이</span><span>등락률·현재가</span></div>` + sorted.map(({ w, lv, p, d1, d5, d21, a }) => {
    if (!lv) return `<button class="allrow" data-sym="${esc(w.sym)}"><span class="an"><b>${esc(dispName(w))}</b><span class="small muted">시세 없음</span></span></button>`;
    const x = extNow(w.sym), it = INTRA[w.sym], ic = it && it.c, pc = v => v == null ? '–' : F.pct(v), base = it && it.pc > 0 ? it.pc : ic && ic[0], upc = ic ? ic.at(-1) >= base : (d1 || 0) >= 0;
    return `<button class="allrow" data-sym="${esc(w.sym)}"><span class="an"><span class="ant"><b>${esc(dispName(w))}</b>${p ? actPill(lv.lens[S.settings.lens], p) : ''}</span></span><span class="asp">${ic ? wkSpark(ic, upc) : '<span class="small muted">–</span>'}</span><span class="ap"><b class="${cls(d1)}">${d1 == null ? '–' : F.pct(d1)}</b><span class="small">${fmtPx(w.sym, lv.price)}</span></span><span class="am small muted"><span>5일 <b class="${cls(d5)}">${pc(d5)}</b></span><span>1개월 <b class="${cls(d21)}">${pc(d21)}</b></span>${x ? `<span>${extName(x)} <b class="${cls(x.chg)}">${F.pct(x.chg)}</b></span>` : ''}</span></button>`;
  }).join('');
  return h + `<p class="small muted" style="margin:10px 0 0">종목을 누르면 상세로 이동합니다. 좌우로 밀어도 다음 종목으로 넘어갑니다.</p></div>`;
}
// 자주 안 보는 참고 카드(옵션·공매도·기관·내부자)는 「더 보기」 하나로 묶어 종목 화면을 짧게 한다
const MORE_KEYS = ['만기별 예상 범위', '옵션 포지션', '공매도·기관', '투자자별 순매매', '포지션·수급', '내부자·기관'];
function groupMore(el) {
  const sm = c => (c.querySelector(':scope > summary') || {}).textContent || '', cs = [...el.children].filter(c => c.matches('details.card') && MORE_KEYS.some(k => sm(c).trim().startsWith(k)));
  if (cs.length < 2) return;
  const d = document.createElement('details'); d.className = 'card fold moreg'; const s = document.createElement('summary'), b = document.createElement('div'); b.className = 'moreb';
  const nm = { '만기별 예상 범위': '예상 범위', '옵션 포지션': '옵션', '공매도·기관': '공매도·기관', '투자자별 순매매': '투자자별', '포지션·수급': '수급', '내부자·기관': '내부자' };
  s.innerHTML = `더 보기 <span class="muted small">${cs.map(c => esc(nm[MORE_KEYS.find(k => sm(c).trim().startsWith(k))])).join(' · ')}</span>`;
  d.append(s, b); cs[0].before(d); cs.forEach(c => b.appendChild(c));
}
function vStock() {
  if (!curSym || (curSym !== ALL && !S.watch.find(w => w.sym === curSym))) curSym = ALL; const w = S.watch.find(x => x.sym === curSym), L = S.settings.lens, el = $('#v-stock');
  if (watchEdit && S.watch.length) { el.innerHTML = watchEditor(); return; }
  let h = `<div class="chips" style="margin-bottom:10px"><button class="chip" data-sym="${ALL}" aria-pressed="${curSym === ALL}">전체</button>${S.watch.map(x => `<button class="chip" data-sym="${esc(x.sym)}" data-drag="${esc(x.sym)}" aria-pressed="${x.sym === curSym}">${esc(dispName(x))}</button>`).join('')}<button class="chip" id="addSym">＋ 추가</button><button class="chip" id="editWatch">순서·삭제</button></div>`;
  if (curSym === ALL) { el.innerHTML = h + allView(); scrollChip(el); intraTick(!Object.keys(INTRA).length); return; }
  if (!w) { el.innerHTML = h + '<div class="empty">종목을 추가하세요.</div>'; return; }
  const lv = LIVE[w.sym], ent = FEAT[w.sym];
  if (!lv) { el.innerHTML = h + `<div class="card"><h2>${esc(w.sym)} 시세 없음</h2><p class="muted">아직 데이터를 받지 못했습니다(신규 종목은 전체 이력 수집에 몇 초 걸립니다).</p><div class="row"><button class="btn pri" id="fetchOne">이 종목 시세 받기</button><button class="btn danger" id="delSym">삭제</button></div><label class="f" style="margin-top:12px">CSV 붙여넣기(날짜,종가)<textarea id="csvIn"></textarea></label><button class="btn" id="csvGo" style="margin-top:8px">CSV 적용</button></div>`; return; }
  const Fx = ent.F, p = planFor(w.sym, L), hold = portfolio().rows.find(r => r.sym === w.sym), i = Fx.n - 1, prm = params();
  ensureFundRaw(w.sym);
  const ev = E.events(Fx, lv.sc[L], L, prm.thr[L], {}), sm = ev.length ? E.summarize(ev, { [w.sym]: Fx }) : null;
  const bars = chartBars(w.sym), ta = bars && !bars.line ? TA.analyze(bars) : null; if (ta) ta.long = TA.longLines(bars); loadTaCheck(); loadCal();
  const q1 = dayChg(w.sym, lv.price);
  h += `<div class="card quote"><div class="q-top"><div class="q-name"><h2>${esc(dispName(w))} ${w.lev > 1 ? pill(w.lev + '배 레버리지', 'warn') : ''}</h2><div class="small muted"><span style="white-space:nowrap">${esc(lv.date)} 기준</span>${freshness().open ? ' · 장중 잠정' : ''}</div></div><div class="q-px"><b>${fmtPx(w.sym, lv.price)}</b>${q1 == null ? '' : pill('전일 ' + F.pct(q1), q1 >= 0 ? 'good' : 'bad')}${extChip(w.sym)}</div></div>${range52(w.sym, Fx.B.dd[i])}
  <div class="rec ${p.kind}"><div class="t">${whole(p.label)}</div>${p.lines.map(l => `<div class="small">• ${esc(l)}</div>`).join('')}</div></div>
  ${daySummary(w, bars, ta, { p, lv, L, hold })}
  ${signalCard(w.sym, sm)}
  ${newsCard(w)}
  ${ddCard(w.sym)}
  ${posCard(w.sym)}
  ${chartCard(w.sym, bars, ta)}
  ${taCard(w.sym, bars, ta)}
  ${compareCard(w.sym)}
  ${refCard(w.sym, bars, ta)}`;
  h += `
  ${valCard(w.sym)}
  ${alertCard(w.sym)}
  ${insiderCard(w.sym)}
  <details class="card">
  <summary class="b sumh">종목 설정</summary><div class="form"><label class="f">레버리지 배율<select id="sLev">${[1, 2, 3].map(x => `<option ${x === w.lev ? 'selected' : ''}>${x}</option>`).join('')}</select></label><label class="f">시장 베타<input id="sBeta" inputmode="decimal" value="${w.beta ?? 1}"></label><label class="f">유형<select id="sType"><option value="etf" ${w.type === 'etf' ? 'selected' : ''}>ETF</option><option value="stock" ${w.type === 'stock' ? 'selected' : ''}>개별주</option></select></label></div><div class="row" style="margin-top:10px"><button class="btn sm" id="sSave">저장</button><span class="sp"></span><button class="btn sm danger" id="delSym">삭제</button></div></details>`;
  el.innerHTML = h;
  reorderCards(el, ['차트 · 기술적 분석', '차트 분석 요약', '내 가격대 기록', '신호 근거', '주요 뉴스', '고점 대비 하락', '실적 발표', '만기별 예상 범위', '옵션 포지션', '공매도·기관', '투자자별 순매매', '포지션·수급', '투자지표', '가격 알림', '내부자·기관', '종목 설정']);
  foldCards(el);
  groupMore(el);
  splitCols(el);
  drawChart(w.sym, bars, ta, ev.map(e => ({ d: Fx.d[e.i + 1], k: e.k })));
}
/* ───────── 캔들 차트 · 기술적 분석(선 긋기 규칙은 ta.js) ───────── */
const OHLC = {}, OHLC_AT = {}; let TACHECK = null, taAt = 0;
const LAY = { ma20: true, ma50: true, ma120: true, ma200: true, bb: false, tl: true, lt: false, sr: true, pat: true, cross: true, gap: false, sig: true, ev: true };
const LAY_NAMES = [['ma20', '20일'], ['ma50', '50일'], ['ma120', '120일'], ['ma200', '200일'], ['bb', '볼린저'], ['cross', '골든·데드'], ['tl', '추세선'], ['lt', '장기선'], ['sr', '지지·저항'], ['pat', '패턴'], ['gap', '갭'], ['sig', '과거 신호'], ['ev', '일정']];
const SUBS = [['vol', '거래량'], ['rsi', 'RSI'], ['cci', 'CCI'], ['macd', 'MACD'], ['rs', '상대강도']]; let SUB = 'vol';
const IND = new WeakMap();   // 봉 자료별 보조지표(다시 그릴 때 재계산하지 않게)
function indicators(b) { let m = IND.get(b); if (!m) { m = { ma: Object.fromEntries(TA.MAS.map(n => [n, TA.sma(b.c, n)])), bb: TA.bollinger(b.c), rsi: TA.rsiAll(b.c), cci: TA.cci(b.h && b.h.length ? b : { ...b, h: b.c, l: b.c }, 14), macd: TA.macdAll(b.c), cross: TA.crosses(b.c) }; IND.set(b, m); } return m; }
const MA_COL = { 20: '#d97706', 50: '#db2777', 120: '#65a30d', 200: '#0891b2' }, UPLINE = '#7c3aed', SRLINE = '#ea580c', PATLINE = '#0d9488', LTLINE = '#a16207', BBLINE = '#64748b';
function parseBars(j) {
  const r = j.chart.result[0], q = r.indicators.quote[0], b = { d: [], o: [], h: [], l: [], c: [], v: [] };
  (r.timestamp || []).forEach((t, i) => { const x = [q.open[i], q.high[i], q.low[i], q.close[i]]; if (x.every(n => typeof n === 'number' && isFinite(n) && n > 0)) { b.d.push(new Date(t * 1000).toISOString().slice(0, 10)); ['o', 'h', 'l', 'c'].forEach((k, n) => b[k].push(+x[n].toFixed(4))); b.v.push(+q.volume[i] || 0); } });
  if (b.c.length < 60) throw new Error('데이터 부족'); return b;
}
async function loadOHLC(sym, force) {
  const now = Date.now(); if (OHLC_AT[sym] && now - OHLC_AT[sym] < (force ? 60e3 : 15 * 60e3)) return; OHLC_AT[sym] = now;
  const e = encodeURIComponent(sym), routes = []; if (proxyBase()) routes.push(proxyBase() + `/api/chart?s=${e}&range=10y`); if (localApi()) routes.push(`/api/chart?s=${e}&range=10y`);
  let got = null; for (const u of routes) { try { got = parseBars(await jget(u, 15000)); break; } catch (x) { } }
  if (got) { OHLC[sym] = got; IDB.set('ohlc:' + sym, got); }
  else { if (!OHLC[sym]) { try { const v = await IDB.get('ohlc:' + sym); if (v) OHLC[sym] = v; } catch (x) { } } OHLC_AT[sym] = now - (routes.length ? 14 : 15) * 60e3; }   // 실패하면 1분 뒤(주소를 아직 못 읽었으면 바로) 다시
  if (got && (S.tla || []).includes(sym)) checkTL();
  if (view === 'stock' && curSym === sym && (got || OHLC[sym])) softRender();
}
// 캔들 자료 + 최신 시세의 마지막 값 반영. 캔들이 없으면 종가선(line)만
function chartBars(sym) {
  const p = PX[sym]; let b = OHLC[sym]; loadOHLC(sym, !!(b && p && p.d.at(-1) > b.d.at(-1)));
  if (!b) return p ? { d: p.d, o: p.c, h: p.c, l: p.c, c: p.c, v: [], line: true } : null;
  const n = b.c.length - 1, c = p && p.d.at(-1) === b.d[n] ? p.c.at(-1) : null;
  if (c != null && c !== b.c[n]) { b = { d: b.d, o: b.o, h: b.h.slice(), l: b.l.slice(), c: b.c.slice(), v: b.v }; b.c[n] = c; b.h[n] = Math.max(b.h[n], c); b.l[n] = Math.min(b.l[n], c); }
  return b;
}
async function loadTaCheck() { if (TACHECK || Date.now() - taAt < 6e4) return; taAt = Date.now(); try { TACHECK = await jget('data/ta_check.json', 8000); IDB.set('tacheck', TACHECK); } catch (e) { try { TACHECK = (await IDB.get('tacheck')) || null; } catch (x) { } } if (TACHECK && view === 'stock') softRender(); }
// 현재가와 직전 종가: 시세 파일과 캔들 중 날짜가 더 새로운 쪽에서 가져온다
function lastPx(sym, b) {
  const p = PX[sym], n = b ? b.c.length - 1 : -1;
  if (p && p.c.length > 1 && (n < 0 || p.d.at(-1) >= b.d[n])) return { cur: p.c.at(-1), prev: p.c.at(-2) };
  return n > 0 ? { cur: b.c[n], prev: b.c[n - 1] } : null;
}
// 차트 위 현재가 줄: 정규장 가격을 크게, 프리장·애프터장 가격이 있으면 옆에
function nowRow(sym, b) {
  const q = lastPx(sym, b); if (!q) return ''; const cur = q.cur, d = cur / q.prev - 1, x = extNow(sym), c = v => `<span class="${cls(v)}">${v >= 0 ? '▲' : '▼'} ${F.pct(Math.abs(v)).replace('+', '')}</span>`;
  return `<div class="cv-now"><div><span class="l">${freshness().open ? '현재가' : '정규장 종가'}</span><b>${fmtPx(sym, cur)}</b>${c(d)}</div>${x ? `<div class="ext"><span class="l">${extName(x)}</span><b>${fmtPx(sym, x.p)}</b>${c(x.chg)}</div>` : ''}</div>`;
}
function chartCard(sym, b, A) {
  const chip = (attr, v, on, t) => `<button class="chip" ${attr}="${v}" aria-pressed="${on}">${t}</button>`, act = (attr, v, t, off) => `<button class="chip" ${attr}="${v}"${off ? ' disabled' : ''}>${t}</button>`;
  if (VP.sym !== sym) { VP = { sym, take: RANGE_N[range], back: 0 }; DRAW = null; PEND = null; }
  const mine = ((S.draws || {})[sym] || []).length;
  return `<div class="card full"><h2>차트 · 기술적 분석 <span class="muted small">선은 규칙으로 자동 · 참고</span></h2>
  <div class="chips">${Object.keys(RANGE_N).map(r => chip('data-rng', r, !VP.back && VP.take === RANGE_N[r], r)).join('')}</div>
  ${nowRow(sym, b)}<canvas id="cv" class="candle" role="img" aria-label="${esc(sym)} 캔들 차트와 추세선"></canvas><div class="cvi small muted" id="cvInfo" aria-live="polite">${drawHint()}</div>
  <div class="small muted chl">아래 칸</div><div class="chips">${SUBS.map(([k, n]) => chip('data-sub', k, SUB === k, n)).join('')}</div>
  <div class="small muted chl">차트에 표시</div><div class="chips">${LAY_NAMES.map(([k, n]) => chip('data-lay', k, LAY[k], (MA_COL[k.slice(2)] && k.startsWith('ma') ? `<i class="dot" style="background:${MA_COL[k.slice(2)]}"></i>` : '') + n)).join('')}</div>
  <div class="small muted chl">확대·선 긋기</div><div class="chips">${act('data-chz', 'prev', '◀ 이전')}${act('data-chz', 'next', '다음 ▶')}${act('data-chz', 'in', '＋ 확대')}${act('data-chz', 'out', '－ 축소')}${act('data-chz', 'now', '최신으로')}${chip('data-draw', 'line', DRAW === 'line', '✎ 추세선')}${chip('data-draw', 'h', DRAW === 'h', '✎ 수평선')}${act('data-draw', 'undo', '되돌리기', !mine)}${act('data-draw', 'clear', `내 선 지우기${mine ? ' (' + mine + ')' : ''}`, !mine)}</div>
  ${b && b.line ? '<p class="small muted" style="margin:6px 0 0">캔들 자료를 받는 중이거나 받지 못해 종가선만 표시합니다. 선 분석은 캔들 자료가 있어야 합니다.</p>' : A ? `<div class="ta-leg small muted"><span><i style="border-color:var(--info)"></i>저항 추세선</span><span><i style="border-color:${UPLINE}"></i>지지 추세선</span><span><i style="border-color:${LTLINE};border-top-width:3px"></i>장기선</span><span><i style="border-color:${SRLINE};border-top-style:dashed"></i>지지·저항</span><span><i style="border-color:${PATLINE}"></i>패턴</span><span><i style="border-color:var(--ink);border-top-width:3px"></i>내 선</span><span>● 골든(위)·데드(아래)</span><span>▲ 과거 매수 신호</span><span>┆ 일정(FOMC·CPI·고용·실적)</span></div>` : ''}</div>`;
}
// 과거 확인 결과 한 줄(data/ta_check.json): 같은 규칙의 사건 뒤 오른 비율을 '아무 날'과 비교
function taHistory(kind, label) {
  const T = TACHECK, k = T && T.ver === TA.VERSION && T.kinds[kind]; if (!k || !k.h20 || !k.h60) return '';
  const p = v => (v * 100).toFixed(0) + '%', d = k.n < 30 ? '횟수가 적어 판단하기 어렵습니다' : Math.max(Math.abs(k.h20.win - k.h20.baseWin), Math.abs(k.h60.win - k.h60.baseWin)) < .03 ? '차이가 거의 없었습니다' : (k.h60.win > k.h60.baseWin ? '아무 날보다 조금 높았습니다' : '아무 날보다 조금 낮았습니다');
  const both = k.h60.early != null && k.h60.late != null && k.h20.early != null && k.h20.late != null, same = both && [k.h20.early, k.h20.late, k.h60.early, k.h60.late].every(v => v > 0.015) ? ' (앞·뒤 기간 모두)' : both && Math.abs(k.h60.win - k.h60.baseWin) >= .03 ? ' · 기간에 따라 다름' : '';
  const diff = k.h60.win - k.h60.baseWin, vc = k.n < 30 ? 'mut' : Math.abs(diff) < .03 ? 'mut' : diff > 0 ? 'good' : 'warn', c20 = k.h20.win - k.h20.baseWin >= .03 ? ' hi' : '', c60 = diff >= .03 ? ' hi' : '';
  return `<div class="thx"><div class="thh"><span>과거 ${esc(label)} 뒤 오른 비율</span>${pill(d + (same.includes('기간에 따라') ? ' · 기간에 따라 다름' : same.includes('앞·뒤') ? ' · 앞·뒤 기간 모두' : ''), vc)}</div><div class="thg"><span></span><b>20일 뒤</b><b>60일 뒤</b><span>이 사건 뒤</span><em class="${c20.trim()}">${p(k.h20.win)}</em><em class="${c60.trim()}">${p(k.h60.win)}</em><span>아무 날</span><em class="m">${p(k.h20.baseWin)}</em><em class="m">${p(k.h60.baseWin)}</em></div><div class="small muted">확인 ${esc(k.n)}회</div></div>`;
}
function taCard(sym, b, A) {
  if (!A) return '';
  const day = i => esc(b.d[i].slice(2)), rel = v => F.pct(v / A.close - 1), HIST = [], row = (name, tag, body, hist) => { if (hist) HIST.push(`<div class="ta-row"><b class="small">${name}</b>${hist}</div>`); return `<div class="ta-row"><div class="row"><b>${name}</b>${tag}</div>${body}</div>`; }, small = t => `<p class="small">${t}</p>`, kv = pr => `<div class="tkv">${pr.filter(Boolean).map(([l, v]) => `<span class="tl">${l}</span><span class="tv">${v}</span>`).join('')}</div>`;
  const I = indicators(b), L2 = b.c.length - 1, val = a => a[L2], m = A.ma, slope = A.ma200prev && m[200] ? (m[200] > A.ma200prev ? '상승' : '하락') : null;
  const trend = !m[200] || !m[50] ? ['자료 부족', 'mut'] : A.close > m[200] && A.close > m[50] && slope === '상승' ? ['상승 추세', 'good'] : A.close < m[200] && A.close < m[50] ? ['하락 추세', 'bad'] : ['방향 혼재', 'warn'];
  const line = (L, isDown) => {
    const name = isDown ? '내려오는 저항선' : '올라가는 지지선';
    if (!L) return '';
    const tag = L.brk != null ? pill((isDown ? '돌파 ' : '이탈 ') + b.d[L.brk].slice(5), isDown ? 'good' : 'bad') : pill('유지 중', 'mut');
    return row(name, tag, kv([[L.brk != null ? '선의 지금 위치' : '지금 위치', `<b>${fmtPx(sym, L.now)}</b> <span class="${cls(L.now / A.close - 1)}">현재가 대비 ${rel(L.now)}</span>`], ['연결한 점', `${day(L.a)} ~ ${day(L.z)} ${isDown ? '고점' : '저점'}`], ['닿은 횟수', `${L.touches}번`]]), taHistory(isDown ? 'downBreak' : 'upBreak', isDown ? '하락선 돌파' : '상승선 이탈'));
  };
  const levels = (list, isSup) => !list.length ? '' : row(isSup ? '지지 가격대(아래)' : '저항 가격대(위)', pill(list.length + '곳', 'mut'), list.map(g => `<div class="tlv"><b>${fmtPx(sym, g.p)}</b><span class="${cls(g.p / A.close - 1)}">${rel(g.p)}${Math.abs(g.p - A.close) <= A.levels.tol / 2 ? ' · 현재가 부근' : ''}</span><span class="muted">${g.n}번 반응 · 마지막 ${day(g.last)}</span></div>`).join(''), taHistory(isSup ? 'supHold' : 'resHold', isSup ? '지지 가격대에 닿고 버틴 날' : '저항 가격대에 닿고 밀린 날'));
  const rsi = A.rsi == null ? '–' : A.rsi.toFixed(0) + (A.rsi >= 70 ? ' (과열권)' : A.rsi <= 30 ? ' (침체권)' : ' (중간)');
  let h = `<div class="card"><h2>차트 분석 요약 <span class="muted small">${esc(b.d.at(-1))} 기준</span></h2>`;
  h += row('추세', pill(trend[0], trend[1]), kv([['50일선 대비', m[50] ? `<span class="${cls(A.close / m[50] - 1)}">${rel2(A.close, m[50])}</span>` : '–'], ['200일선 대비', m[200] ? `<span class="${cls(A.close / m[200] - 1)}">${rel2(A.close, m[200])}</span>` : '–'], slope ? ['200일선 방향', slope] : null]));
  h += line(A.down, true) + line(A.up, false) + levels(A.levels.sup, true) + levels(A.levels.res, false);
  const pats = A.patterns.map(P => { const [name, dir] = TA.PATTERNS[P.type], side = dir > 0 ? '위' : '아래', neck = P.neck(P.conf != null ? P.broke : A.end);
    return row(name, pill(P.conf != null ? '확인 ' + b.d[P.conf].slice(5) : '형성 중', P.conf == null ? 'mut' : dir > 0 ? 'good' : 'bad'), kv([['기간', `${day(P.pts[0])} ~ ${day(P.pts[P.pts.length - 1])}`], ['목선', `<b>${fmtPx(sym, neck)}</b> (${rel(neck)})`], ['확인 조건', P.conf != null ? `${side}로 종가가 넘음` : `${side}로 종가가 넘으면 확인`], ['보통 해석', dir > 0 ? '상승 전환 모양' : '하락 전환 모양']]), taHistory(P.type, name + ' 확인')); }).join('');
  h += pats;
  if (TA.triangle(A)) h += row('삼각 수렴', pill('진행 중', 'mut'), small(`저항 추세선 ${fmtPx(sym, A.down.now)} 와 지지 추세선 ${fmtPx(sym, A.up.now)} 사이가 좁아지고 있습니다. 어느 쪽으로 벗어날지는 알 수 없습니다.`));
  if (A.gaps.length) h += row('메워지지 않은 갭', pill(A.gaps.length + '개', 'mut'), A.gaps.map(g => `<div class="tlv"><b>${g.up ? '상승' : '하락'} 갭</b><span>${fmtPx(sym, g.lo)} ~ ${fmtPx(sym, g.hi)}</span><span class="muted">${day(g.i)}</span></div>`).join(''));
  const mas = TA.MAS.map(n => [n, val(I.ma[n])]).filter(x => x[1] != null), up = mas.every((x, i) => !i || mas[i - 1][1] > x[1]), dn = mas.every((x, i) => !i || mas[i - 1][1] < x[1]);
  h += row('이동평균', pill(mas.length < 4 ? '자료 부족' : up ? '정배열' : dn ? '역배열' : '섞임', up ? 'good' : dn ? 'bad' : 'mut'), kv(mas.map(([n, v]) => [n + '일선', `<b>${fmtPx(sym, v)}</b> <span class="${cls(v / A.close - 1)}">${rel(v)}</span>`])));
  const cross = f => { for (let i = I.cross.length - 1; i >= 0; i--) if (I.cross[i].f === f) return I.cross[i]; return null; }, cl = cross(50), cs2 = cross(20), cx = (x, s) => [s, x ? `<b class="${x.golden ? 'pos' : 'neg'}">${x.golden ? '골든크로스' : '데드크로스'}</b> ${day(x.i)} <span class="muted">${L2 - x.i}거래일 전</span>` : '기간 안에 교차 없음'];
  h += row('골든·데드크로스', cl ? pill(cl.golden ? '50>200' : '50<200', cl.golden ? 'good' : 'bad') : '', kv([cx(cl, '장기 50·200일'), cx(cs2, '단기 20·50일')]), taHistory('gcLong', '50·200 골든크로스') + taHistory('dcLong', '50·200 데드크로스') + taHistory('gcShort', '20·50 골든크로스') + taHistory('dcShort', '20·50 데드크로스'));
  const bu = val(I.bb.up), bd = val(I.bb.dn);
  if (bu != null) { const pb = (A.close - bd) / ((bu - bd) || 1), widths = I.bb.up.slice(-252).map((v, i) => { const k = L2 - 251 + i; return v != null && k >= 0 ? (v - I.bb.dn[k]) / I.bb.mid[k] : null; }).filter(v => v != null), w = (bu - bd) / val(I.bb.mid), wr = widths.filter(v => v <= w).length / (widths.length || 1);
    h += row('볼린저 밴드 (20일, ±2σ)', pill(pb > 1 ? '위 밴드 밖' : pb < 0 ? '아래 밴드 밖' : pb >= .8 ? '위쪽' : pb <= .2 ? '아래쪽' : '가운데', 'mut'), kv([['위 밴드', `<b>${fmtPx(sym, bu)}</b>`], ['가운데', fmtPx(sym, val(I.bb.mid))], ['아래 밴드', `<b>${fmtPx(sym, bd)}</b>`], ['밴드 안 위치', `${(pb * 100).toFixed(0)} <span class="muted">(0=아래, 100=위)</span>`], ['밴드 폭', `${(w * 100).toFixed(0)}% <span class="muted">최근 1년 중 ${wr <= .2 ? '좁은 편' : wr >= .8 ? '넓은 편' : '보통'}</span>`]]), taHistory('bbLow', '아래 밴드 밖에서 안으로 돌아온 날') + taHistory('bbHigh', '위 밴드를 뚫은 날')); }
  const LT = A.long;
  if (LT) { const one = (L, isDown) => { const n = isDown ? '장기 저항선' : '장기 지지선'; return L ? kv([[n, `<b>${fmtPx(sym, L.now)}</b> <span class="${cls(L.now / A.close - 1)}">${rel(L.now)}</span>`], L.brk != null ? ['상태', `<b>${isDown ? '돌파' : '이탈'}</b> ${day(L.brk)}`] : null, ['연결한 점', `${day(L.a)} ~ ${day(L.z)} (주봉) · ${L.touches}번`]]) : kv([[n, '조건에 맞는 선이 없습니다']]); };
    h += row('장기 추세선', pill(`최근 ${Math.round(LT.weeks / 52)}년`, 'mut'), one(LT.down, true) + one(LT.up, false), taHistory('ltDown', '장기 저항선 돌파') + taHistory('ltUp', '장기 지지선 이탈')); }
  h += row('RSI·MACD', '', kv([['RSI(14)', rsi], ['MACD', `${val(I.macd.line) > val(I.macd.sig) ? '신호선 위' : '신호선 아래'}${A.macd.since != null ? (A.macd.since ? ` <span class="muted">${A.macd.since}거래일 전 교차</span>` : ' <span class="muted">오늘 교차</span>') : ''}`], A.volRatio != null ? ['거래량', `20일 평균의 ${A.volRatio.toFixed(1)}배`] : null]), taHistory('rsiUp', 'RSI 가 30 위로 올라온 날') + taHistory('macdUp', 'MACD 상향 교차'));
  const T = TACHECK;
  return h + `<details style="margin-top:8px"><summary class="small b" style="cursor:pointer">과거 확인 결과(대부분 뚜렷한 효과 없음)</summary>${HIST.join('')}</details></div>`;
}
const rel2 = (x, base) => F.pct(x / base - 1);
/* 보이는 구간: take = 봉 수, back = 오른쪽 끝이 최신 봉에서 몇 봉 앞인지(0 이면 최신). 자료가 늘거나 바뀌어도 어긋나지 않는다 */
let VP = { sym: null, take: 126, back: 0 }, DRAW = null, PEND = null, CHART = null, paintQ = 0;
const PTRS = new Map(), RANGE_N = { '3M': 63, '6M': 126, '1Y': 252, '2Y': 504, '5Y': 1260, '10Y': 2520 };
for (const ev of ['pointerup', 'pointercancel']) window.addEventListener(ev, e => PTRS.delete(e.pointerId));
// 두 손가락 확대는 터치 이벤트로 직접 처리한다. 아이폰은 CSS touch-action 만으로는 화면 전체 확대를 막지 못해, 여기서 기본 동작을 취소해야 한다.
// 한 손가락만 차트에 있어도(다른 손가락이 차트 밖으로 벗어나도) 차트 확대로 본다
let PINCH = null;
const onChart = e => { const cv = $('#cv'); return cv && CHART && cv._geo && [...e.touches].some(t => t.target === cv) ? cv : null; };
function chartPinch(e) {
  if (e.touches.length < 2) { PINCH = null; return; }
  const cv = onChart(e); if (!cv) return; if (e.cancelable) e.preventDefault();
  const [p, q] = e.touches, G = cv._geo, d = Math.max(10, Math.hypot(p.clientX - q.clientX, p.clientY - q.clientY)), x = (p.clientX + q.clientX) / 2 - cv.getBoundingClientRect().left;
  if (!PINCH) { PINCH = { d, take: VP.take, bar: G.s0 + (x - G.pl) / G.slot - .5 }; return; }
  const n = CHART.b.c.length, take = clamp(PINCH.take * PINCH.d / d, Math.min(20, n), n), slot = (G.W - G.pl - G.pr) / take, s0 = PINCH.bar + .5 - (x - G.pl) / slot;
  hover = null; setView(take, s0 + take - 1);
}
for (const ev of ['touchstart', 'touchmove']) document.addEventListener(ev, chartPinch, { passive: false });
for (const ev of ['touchend', 'touchcancel']) document.addEventListener(ev, e => { if (e.touches.length < 2) PINCH = null; });
for (const ev of ['gesturestart', 'gesturechange']) document.addEventListener(ev, e => { if (PINCH || e.target?.id === 'cv') e.preventDefault(); }, { passive: false });   // 아이폰의 확대 몸짓
const drawHint = () => VP.take > 600 && !DRAW ? '긴 기간에서는 이동평균·장기선·큰 교차만 표시합니다 · 옆으로 끌어 이동' : DRAW === 'h' ? '선을 둘 가격을 한 번 누르세요(고가·저가 근처는 자동으로 맞춥니다)' : DRAW === 'line' ? (PEND ? '두 번째 점을 누르세요' : '첫 번째 점을 누르세요(고가·저가 근처는 자동으로 맞춥니다)') : '옆으로 끌면 날짜 이동 · 두 손가락(마우스 휠)으로 확대 · 누르면 그날 값 · 길게 누르면 가격·날짜 선';
function setView(take, end) {
  if (!CHART) return; const n = CHART.b.c.length; VP.take = Math.round(clamp(take, Math.min(20, n), n)); VP.back = end == null ? 0 : clamp(n - 1 - Math.round(end), 0, n - VP.take);
  document.querySelectorAll('[data-rng]').forEach(x => x.setAttribute('aria-pressed', String(!VP.back && VP.take === RANGE_N[x.dataset.rng])));
  if (!paintQ) paintQ = requestAnimationFrame(() => { paintQ = 0; paintChart(); });
}
function chartButton(kind, v) {
  if (!CHART) return; const end = CHART.b.c.length - 1 - VP.back;
  if (kind === 'chz') { hover = null; if (v === 'prev' || v === 'next') return setView(VP.take, end + (v === 'prev' ? -1 : 1) * Math.round(VP.take / 2)); return v === 'now' ? setView(RANGE_N[range], null) : setView(VP.take * (v === 'in' ? .7 : 1 / .7), end); }
  const sym = CHART.sym, list = (S.draws ||= {})[sym] || [];
  if (v === 'undo') { list.pop(); PEND = null; save(); } else if (v === 'clear') { if (!list.length || !confirm('이 종목에 직접 그은 선을 모두 지울까요?')) return; delete S.draws[sym]; PEND = null; save(); }
  else { DRAW = DRAW === v ? null : v; PEND = null; }
  render();
}
// 누른 날의 켜져 있는 겹침선 값(이동평균·볼린저)
function overlayText(sym, I, i) {
  const out = TA.MAS.filter(p => LAY['ma' + p] && I.ma[p][i] != null).map(p => `${p}일선 ${fmtPx(sym, I.ma[p][i])}`);
  if (LAY.bb && I.bb.up[i] != null) out.push(`볼린저 ${fmtPx(sym, I.bb.dn[i])}~${fmtPx(sym, I.bb.up[i])}`);
  return out.length ? ' · ' + out.join(' · ') : '';
}
let CROSS = null;   // 차트를 길게 누른(마우스는 올린) 위치 — 그 지점의 가격과 날짜를 표시
function paintCross(g, { sym, b, col, W, H, pl, pr, pt, ph, X, inv, idx, cv_sub }) {
  if (!CROSS || CROSS.sym !== sym) return;
  const i = idx(CROSS.x), x = X(i), sb = cv_sub(), inSub = sb && CROSS.y >= sb.top - 4 && CROSS.y <= sb.top + sb.hh + 4, inPx = CROSS.y <= pt + ph, y = inSub ? clamp(CROSS.y, sb.top, sb.top + sb.hh) : clamp(CROSS.y, pt, pt + ph), ink = col('--ink'), card = col('--card');
  g.save(); g.strokeStyle = ink; g.lineWidth = 1; g.setLineDash([4, 3]); g.beginPath(); g.moveTo(x, pt); g.lineTo(x, H - 16); if (inPx || inSub) { g.moveTo(pl, y); g.lineTo(W - pr, y); } g.stroke(); g.setLineDash([]);
  g.font = 'bold 12px ' + CFONT.replace(/^.*?px /, ''); g.textAlign = 'left';
  if (inPx || inSub) { const v = inSub ? sb.mn + (1 - (y - sb.top) / sb.hh) * (sb.mx - sb.mn) : inv(y), s = inSub ? sb.f(v) : isKR(sym) ? Math.round(v).toLocaleString('en-US') : v.toFixed(2); g.fillStyle = ink; g.fillRect(W - pr, y - 10, pr, 20); g.fillStyle = card; g.fillText(s, W - pr + 3, y + 4.5); }
  const d = b.d[i], w = g.measureText(d).width + 10, dx = clamp(x - w / 2, pl, W - pr - w); g.fillStyle = ink; g.fillRect(dx, H - 16, w, 16); g.fillStyle = card; g.fillText(d, dx + 5, H - 4); g.restore();
}
function drawChart(sym, b, A, ev) {
  const cv = $('#cv'); if (!cv || !b) return; CHART = { sym, b, A, ev }; PTRS.clear(); paintChart();
  const at = e => { const r = cv.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; }, g = () => cv._geo;
  let drag = null, press = 0;
  const unpress = () => { clearTimeout(press); press = 0; };
  const cross = p => {
    CROSS = { sym, x: p.x, y: p.y }; const G = g(), s = G.sub; let pos = '';
    if (p.y <= G.pt + G.ph) pos = fmtPx(sym, G.inv(clamp(p.y, G.pt, G.pt + G.ph)));
    else if (s && p.y >= s.top - 4 && p.y <= s.top + s.hh + 4) pos = s.f(s.mn + (1 - (clamp(p.y, s.top, s.top + s.hh) - s.top) / s.hh) * (s.mx - s.mn));
    showBar(G.idx(p.x), pos);
  };
  const showBar = (i, pos) => {
    hover = i; if (i == null) return; const I = indicators(b), k = g().sig.get(i), ch = i ? b.c[i] / b.c[i - 1] - 1 : null, up = !b.line && b.c[i] >= b.o[i];
    const cell = (l, v, c = '') => `<div class="cvc"><span>${l}</span><b${c ? ` class="${c}"` : ''}>${v}</b></div>`, f = (v, d = 1) => v == null || !isFinite(v) ? '–' : v.toFixed(d);
    let h = `<div class="cvh"><b>${esc(String(b.d[i]))}</b>${ch == null ? '' : `<span class="chg ${cls(ch)}">${F.pct(ch)}</span>`}${k ? `<span class="pill good">${k}차 신호일</span>` : ''}${pos ? `<span class="cvpos">누른 위치 <b>${esc(pos)}</b></span>` : ''}</div>`;
    if (b.line) h += `<div class="cvg">${cell('종가', fmtPx(sym, b.c[i]))}</div>`;
    else h += `<div class="cvg">${cell('시가', fmtPx(sym, b.o[i]))}${cell('고가', fmtPx(sym, b.h[i]))}${cell('저가', fmtPx(sym, b.l[i]))}${cell('종가', fmtPx(sym, b.c[i]), up ? 'pos' : 'neg')}</div>`;
    const ma = TA.MAS.filter(p => LAY['ma' + p] && I.ma[p][i] != null).map(p => `<span class="cvk"><i style="background:${MA_COL[p]}"></i>${p}일 <b>${fmtPx(sym, I.ma[p][i])}</b> <em class="${cls(b.c[i] / I.ma[p][i] - 1)}">${F.pct(b.c[i] / I.ma[p][i] - 1)}</em></span>`);
    if (LAY.bb && I.bb.up[i] != null) ma.push(`<span class="cvk bb"><i style="background:${BBLINE}"></i>볼린저 <b>${fmtPx(sym, I.bb.dn[i])} ~ ${fmtPx(sym, I.bb.up[i])}</b></span>`);
    if (ma.length) h += `<div class="cvm">${ma.join('')}</div>`;
    const tag = (v, hi, lo, hw = '과열', lw = '침체') => v == null ? '' : v >= hi ? `<em class="warn">${hw}</em>` : v <= lo ? `<em class="good">${lw}</em>` : '';
    const ind = [...(b.v[i] ? [['vol', '거래량', qty(b.v[i])]] : []), ['rsi', 'RSI(14)', f(I.rsi[i], 0) + tag(I.rsi[i], 70, 30)], ['cci', 'CCI(14)', f(I.cci[i], 0) + tag(I.cci[i], 100, -100)], ['macd', 'MACD', f(I.macd.line[i], 2) + (I.macd.hist[i] == null ? '' : `<em class="${I.macd.hist[i] >= 0 ? 'pos' : 'neg'}">${I.macd.hist[i] >= 0 ? '신호선 위' : '신호선 아래'}</em>`)]].filter(x => x[2] !== '–');
    if (SUB === 'rs') { const q = rsLine(sym, b, g().s0, g().end); if (q && q.v[i] != null) ind.push(['rs', q.n, f(q.v[i], 1)]); }
    h += `<div class="cvi2">${ind.map(([id, n, v]) => `<div class="cvc${SUB === id ? ' on' : ''}"><span>${n}</span><b>${v}</b></div>`).join('')}</div>`;
    $('#cvInfo').innerHTML = h; paintChart();
  };
  const tap = p => {
    const G = g(), i = G.idx(p.x); if (!DRAW) return cross(p);
    if (p.y > G.pt + G.ph) return;
    let price = G.inv(p.y); for (const v of [b.h[i], b.l[i]]) if (Math.abs(G.Y(v) - p.y) <= 14) price = v;
    price = +price.toFixed(4); const list = ((S.draws ||= {})[sym] ||= []);
    if (DRAW === 'h') { list.push({ t: 'h', p: price }); }
    else if (!PEND) { PEND = { d: b.d[i], p: price }; $('#cvInfo').textContent = drawHint(); return paintChart(); }
    else { if (PEND.d === b.d[i]) return; const [u, w] = [PEND, { d: b.d[i], p: price }].sort((x, y) => x.d.localeCompare(y.d)); list.push({ t: 'line', d1: u.d, p1: u.p, d2: w.d, p2: w.p }); }
    S.draws[sym] = list.slice(-20); DRAW = null; PEND = null; save(); render();
  };
  cv.onpointerdown = e => {
    try { cv.setPointerCapture(e.pointerId); } catch (x) { }
    PTRS.set(e.pointerId, at(e));
    drag = PTRS.size === 1 ? { ...at(e), end: g().end, moved: false } : null;   // 두 손가락은 위의 chartPinch 가 맡는다
    unpress(); if (drag && !DRAW) { const p = at(e); press = setTimeout(() => { if (drag && !drag.moved && PTRS.size === 1) { drag.cross = true; try { navigator.vibrate?.(10); } catch (x) { } cross(p); } }, 350); }
  };
  cv.onpointermove = e => {
    const p = at(e);
    if (!PTRS.has(e.pointerId)) { if (e.pointerType === 'mouse' && !DRAW) cross(p); return; }
    PTRS.set(e.pointerId, p);
    if (PINCH || PTRS.size >= 2 || !drag) return unpress(); if (drag.cross) return cross(p); const dx = p.x - drag.x;
    if (Math.hypot(dx, p.y - drag.y) > 8) unpress();
    if (!drag.moved && Math.abs(dx) > 6 && Math.abs(dx) > Math.abs(p.y - drag.y)) drag.moved = true;
    if (drag.moved) { hover = null; CROSS = null; setView(VP.take, drag.end - dx / g().slot); }
  };
  cv.onpointerup = e => {
    const p = at(e), was = PTRS.size; PTRS.delete(e.pointerId);
    unpress(); if (was === 1 && drag && !drag.moved && !drag.cross && Math.hypot(p.x - drag.x, p.y - drag.y) < 8) { CROSS = null; tap(p); }
    drag = PTRS.size === 1 ? { ...[...PTRS.values()][0], end: g().end, moved: true } : null;   // 확대 뒤 남은 손가락은 이동만(값 선택 아님)
  };
  cv.onpointercancel = e => { unpress(); PTRS.delete(e.pointerId); drag = null; };
  cv.onpointerleave = e => { if (e.pointerType === 'mouse' && !PTRS.size && CROSS) { CROSS = null; paintChart(); } };
  cv.addEventListener('wheel', e => {
    e.preventDefault(); const G = g(), n = b.c.length; hover = null;
    if (Math.abs(e.deltaX) > Math.abs(e.deltaY)) return setView(VP.take, G.end + e.deltaX / G.slot);
    const take = clamp(VP.take * (e.deltaY > 0 ? 1.15 : 1 / 1.15), 20, n), x = at(e).x, bar = G.s0 + (x - G.pl) / G.slot - .5, slot = (G.W - G.pl - G.pr) / take; setView(take, bar + .5 - (x - G.pl) / slot + take - 1);
  }, { passive: false });
  cv.addEventListener('dblclick', () => { if (!DRAW) chartButton('chz', 'now'); });
}
function paintChart() {
  const cv = $('#cv'); if (!cv || !CHART) return; const { sym, b, A, ev } = CHART, dpr = devicePixelRatio || 1, W = cv.clientWidth, H = cv.clientHeight; if (!W) return;
  if (cv.width !== Math.round(W * dpr)) cv.width = Math.round(W * dpr); if (cv.height !== Math.round(H * dpr)) cv.height = Math.round(H * dpr);
  const g = cv.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, W, H);
  const n = b.c.length, take = Math.round(clamp(VP.take, Math.min(20, n), n)), end = n - 1 - clamp(VP.back, 0, n - take), s0 = end - take + 1, extra = end === n - 1 ? Math.max(3, Math.round(take * .06)) : 0, cs = getComputedStyle(document.documentElement), col = v => cs.getPropertyValue(v).trim();
  const good = col('--good'), bad = col('--bad'), mut = col('--mut'), ink = col('--ink'), pl = 4, pr = isKR(sym) ? 62 : 54, pt = 8, pb = 18, sub = SUB === 'vol' && !b.v.length ? '' : SUB, vh = !sub ? 0 : sub === 'vol' ? 46 : 74, ph = H - pt - pb - vh, I = indicators(b);
  const q = lastPx(sym, b) || { cur: b.c[n - 1] }, cur = q.cur, latest = end === n - 1, xt = latest ? extNow(sym) : null, more = latest ? [cur, ...(xt ? [xt.p] : [])] : [];
  const slot = (W - pl - pr) / (take + extra), X = i => pl + (i - s0 + .5) * slot, lo = Math.log(Math.min(minOf(b.l.slice(s0, end + 1)), ...more) * .97), hi = Math.log(Math.max(maxOf(b.h.slice(s0, end + 1)), ...more) * 1.03), Y = v => pt + (1 - (Math.log(v) - lo) / (hi - lo)) * ph, inv = y => Math.exp(lo + (1 - (y - pt) / ph) * (hi - lo));
  const label = v => v >= 1000 ? Math.round(v).toLocaleString('en-US') : v >= 100 ? v.toFixed(0) : v.toFixed(v >= 10 ? 1 : 2), taken = [], tag = (v, color) => { const y0 = clamp(Y(v), pt + 7, pt + ph - 7); let y = y0; for (let k = 0; k < 4 && taken.some(t => Math.abs(t - y) < 17); k++) { const t = taken.find(t => Math.abs(t - y) < 17); y = t + (y0 > t ? 17 : -17); } if (Math.abs(y - y0) > 34 || y < pt + 7 || y > pt + ph - 7 || taken.some(t => Math.abs(t - y) < 16)) return; taken.push(y); g.fillStyle = color; g.fillRect(W - pr + 1, y - 8, pr - 1, 16); g.fillStyle = col('--card'); g.fillText(label(v), W - pr + 4, y + 4); };
  const day = new Map(b.d.map((d, i) => [d, i])), idxOf = d => { if (day.has(d)) return day.get(d); let a = 0, z = n - 1, r = null; while (a <= z) { const m = (a + z) >> 1; if (b.d[m] <= d) { r = m; a = m + 1; } else z = m - 1; } return r; };
  const sig = new Map(); for (const e of ev) { const i = day.get(e.d); if (i != null && i >= s0 && i <= end) sig.set(i, e.k); }
  cv._geo = { W, pl, pr, pt, ph, slot, s0, end, Y, inv, sig, idx: x => clamp(Math.round(s0 + (x - pl) / slot - .5), s0, end) };
  g.font = CFONT; g.lineWidth = 1; g.strokeStyle = col('--line'); g.fillStyle = mut;
  for (let k = 0; k <= 4; k++) { const v = Math.exp(lo + (hi - lo) * k / 4), y = Y(v); g.beginPath(); g.moveTo(pl, y); g.lineTo(W - pr, y); g.stroke(); g.fillText(label(v), W - pr + 4, y + 4); }
  const path = f => { g.beginPath(); let on = false; for (let i = s0; i <= end; i++) { const v = f(i); if (v == null || !(v > 0)) { on = false; continue; } on ? g.lineTo(X(i), Y(v)) : (g.moveTo(X(i), Y(v)), on = true); } g.stroke(); };
  const seg = (x1, y1, x2, y2, dash) => { g.setLineDash(dash || []); g.beginPath(); g.moveTo(x1, y1); g.lineTo(x2, y2); g.stroke(); g.setLineDash([]); }, dot = (x, y, r) => { g.beginPath(); g.arc(x, y, r, 0, 7); };
  const words = (t, x, y, color, align) => { g.font = 'bold ' + CFONT; g.textAlign = align || 'center'; g.lineWidth = 3; g.strokeStyle = col('--card'); g.strokeText(t, x, y); g.fillStyle = color; g.fillText(t, x, y); g.textAlign = 'left'; g.font = CFONT; };
  const far = take > 600, near = far ? null : A;   // 2년이 넘는 화면에서는 단기 선·패턴·신호를 감추고 이동평균·장기선·큰 교차만
  g.save(); g.beginPath(); g.rect(pl, pt, W - pl - pr, ph); g.clip();
  if (near && LAY.gap) for (const q of A.gaps) { if (q.i > end) continue; const x = X(Math.max(s0, q.i - 1)); g.globalAlpha = .16; g.fillStyle = q.up ? good : bad; g.fillRect(x, Y(q.hi), W - pr - x, Math.max(2, Y(q.lo) - Y(q.hi))); g.globalAlpha = 1; }
  if (b.line) { g.strokeStyle = ink; g.lineWidth = 1.6; path(i => b.c[i]); }
  else { const bw = Math.max(1, Math.min(14, slot * .68)); for (let i = s0; i <= end; i++) { const up = b.c[i] >= b.o[i], x = X(i); g.strokeStyle = g.fillStyle = up ? good : bad; g.lineWidth = 1; seg(x, Y(b.h[i]), x, Y(b.l[i])); if (slot >= 1.8) { const y = Y(Math.max(b.o[i], b.c[i])); g.fillRect(x - bw / 2, y, bw, Math.max(1, Y(Math.min(b.o[i], b.c[i])) - y)); } } }
  if (LAY.bb) { const { up, dn, mid } = I.bb; g.globalAlpha = .08; g.fillStyle = BBLINE; g.beginPath(); let on = false; for (let i = s0; i <= end; i++) { if (up[i] == null) continue; on ? g.lineTo(X(i), Y(up[i])) : (g.moveTo(X(i), Y(up[i])), on = true); } for (let i = end; i >= s0; i--) if (dn[i] != null) g.lineTo(X(i), Y(Math.max(dn[i], 1e-9))); g.fill(); g.globalAlpha = 1; g.strokeStyle = BBLINE; g.lineWidth = 1; path(i => up[i]); path(i => dn[i] > 0 ? dn[i] : null); g.setLineDash([3, 3]); path(i => mid[i]); g.setLineDash([]); }
  for (const p of TA.MAS) if (LAY['ma' + p]) { const a = I.ma[p]; g.strokeStyle = MA_COL[p]; g.lineWidth = 1.3; path(i => a[i]); }
  if (near && LAY.sr) { g.strokeStyle = SRLINE; g.lineWidth = 1.2; for (const q of A.levels.sup.concat(A.levels.res)) seg(X(clamp(q.first, s0, end)), Y(q.p), W - pr, Y(q.p), [5, 4]); }
  if (near && LAY.tl) for (const [L, color, px, word] of [[A.down, col('--info'), b.h, '돌파'], [A.up, UPLINE, b.l, '이탈']]) {
    if (!L || L.a > end) continue; const from = Math.max(s0, L.a), stop = clamp(L.brk != null ? L.brk : n - 1, from, end); g.strokeStyle = color; g.lineWidth = 2;
    seg(X(from), Y(L.at(from)), X(stop), Y(L.at(stop))); g.lineWidth = 1.4; seg(X(stop), Y(L.at(stop)), X(end + extra), Y(L.at(end + extra)), [4, 4]);
    g.lineWidth = 1.6; for (const i of L.pts) if (i >= s0 && i <= end) { dot(X(i), Y(px[i]), 3.5); g.stroke(); }
    if (L.brk != null && L.brk >= s0 && L.brk <= end) { g.fillStyle = color; dot(X(L.brk), Y(b.c[L.brk]), 4.5); g.fill(); words(word, X(L.brk) - 7, Y(b.c[L.brk]) - 6, color, 'right'); }
  }
  if (A && A.long && (LAY.lt || take >= 500)) for (const [L, px, name] of [[A.long.down, b.h, '장기 저항'], [A.long.up, b.l, '장기 지지']]) {
    if (!L || L.a > end) continue; const from = Math.max(s0, L.a), to = end + extra; g.strokeStyle = LTLINE; g.lineWidth = 2.6; const stop = clamp(L.brk != null ? L.brk : to, from, to);
    seg(X(from), Y(L.at(from)), X(stop), Y(L.at(stop))); if (stop < to) { g.lineWidth = 1.6; seg(X(stop), Y(L.at(stop)), X(to), Y(L.at(to)), [7, 4]); }
    g.lineWidth = 1.8; for (const i of [L.a, L.z]) if (i >= s0 && i <= end) { dot(X(i), Y(px[i]), 5); g.stroke(); }
    const yl = Y(L.at(Math.min(end, Math.max(s0, Math.round((from + end) / 2))))); if (yl > pt + 12 && yl < pt + ph - 4) words(name, X(Math.round((from + end) / 2)), yl - 5, LTLINE);
  }
  if (LAY.cross) for (const x of I.cross) {
    if (x.i < s0 || x.i > end || (x.f === 20 && take > 300) || (take > 1300)) continue; const y = Y(I.ma[x.s][x.i]), r = x.f === 50 ? 6 : 4; g.fillStyle = x.golden ? good : bad; g.strokeStyle = col('--card'); g.lineWidth = 1.5; dot(X(x.i), y, r); g.fill(); g.stroke();
    if (x.f === 50) words(x.golden ? '골든' : '데드', X(x.i), y + (x.golden ? -10 : 18), x.golden ? good : bad);
  }
  if (LAY.ev) { const used = []; for (const q of chartEvents(sym)) {
    let x; if (q.d <= b.d[n - 1]) { const i = idxOf(q.d); if (i == null || i < s0 || i > end) continue; x = X(i); }
    else if (end === n - 1) { let off = 0; for (let t = Date.parse(b.d[n - 1]); t < Date.parse(q.d) && off <= extra;) { t += 864e5; const w = new Date(t).getUTCDay(); if (w !== 0 && w !== 6) off++; } if (off > extra) continue; x = X(n - 1 + off); } else continue;
    const lv = used.filter(u => Math.abs(u - x) < 34).length; used.push(x); g.strokeStyle = col('--warn'); g.lineWidth = 1; seg(x, pt, x, pt + ph, [2, 3]); words(q.t, x, pt + 10 + lv * 11, col('--warn'));
  } }
  if (near && LAY.pat) A.patterns.forEach(P => {
    const last = P.pts[P.pts.length - 1]; if (P.pts[0] > end || last < s0) return; g.strokeStyle = PATLINE; g.lineWidth = 2;
    g.beginPath(); P.pts.forEach((i, k) => { k ? g.lineTo(X(i), Y(P.prices[k])) : g.moveTo(X(i), Y(P.prices[k])); }); g.stroke();
    const stop = Math.min(end + extra, P.broke != null ? P.broke : n - 1 + extra); g.lineWidth = 1.4; seg(X(P.pts[1]), Y(P.neck(P.pts[1])), X(stop), Y(P.neck(stop)), [6, 3]);
    const mid = P.pts[P.pts.length >> 1], top = TA.PATTERNS[P.type][1] < 0; words(TA.PATTERNS[P.type][0] + (P.conf != null ? ' 확인' : ' 형성 중'), clamp(X(mid), pl + 50, W - pr - 50), clamp(Y(P.prices[P.pts.length >> 1]) + (top ? -7 : 15), pt + 11, pt + ph - 4), PATLINE);
  });
  for (const q of (S.draws || {})[sym] || []) {   // 내가 그은 선: 추세선은 두 점에서 오른쪽으로 이어 그린다
    g.strokeStyle = g.fillStyle = ink; g.lineWidth = 2;
    if (q.t === 'h') seg(pl, Y(q.p), W - pr, Y(q.p));
    else { const i = idxOf(q.d1), j = idxOf(q.d2); if (i == null || j == null || i === j) continue; const m = (Math.log(q.p2) - Math.log(q.p1)) / (j - i), f = k => Math.exp(Math.log(q.p1) + m * (k - i)), r = end + extra; if (r > i) seg(X(i), Y(q.p1), X(r), Y(f(r))); dot(X(i), Y(q.p1), 3); g.fill(); dot(X(j), Y(q.p2), 3); g.fill(); }
  }
  if (PEND) { const i = idxOf(PEND.d); if (i != null) { g.strokeStyle = ink; g.lineWidth = 2; dot(X(i), Y(PEND.p), 6); g.stroke(); } }
  if (LAY.sig && !far) { const colk = { 1: '#60a5fa', 2: '#34d399', 3: '#f59e0b' }; for (const [i, k] of sig) { const x = X(i), y = Math.min(pt + ph - 9, Y(b.l[i]) + 5); g.fillStyle = colk[k]; g.strokeStyle = ink; g.lineWidth = .6; g.beginPath(); g.moveTo(x, y); g.lineTo(x - 5, y + 8); g.lineTo(x + 5, y + 8); g.closePath(); g.fill(); g.stroke(); } }
  g.restore();
  if (sub === 'vol') { const mx = maxOf(b.v.slice(s0, end + 1)) || 1, bw = Math.max(1, Math.min(14, slot * .68)); g.globalAlpha = .5; for (let i = s0; i <= end; i++) { const hh = b.v[i] / mx * (vh - 8); g.fillStyle = b.c[i] >= b.o[i] ? good : bad; g.fillRect(X(i) - bw / 2, pt + ph + vh - hh, bw, hh); } g.globalAlpha = 1; cv._geo.sub = { top: pt + ph + 8, hh: vh - 8, mn: 0, mx, f: qty }; g.fillStyle = mut; g.fillText(qty(mx), W - pr + 4, pt + ph + 17); g.fillText('0', W - pr + 4, pt + ph + vh + 1);
    const at = CROSS && CROSS.sym === sym ? cv._geo.idx(CROSS.x) : end; words('거래량 ' + qty(b.v[at]), pl + 2, pt + ph + 12, at === end ? mut : ink, 'left'); }
  else if (sub) {   // 보조지표 칸: 선 1~2개, 기준선, 막대(MACD)
    const top = pt + ph + 6, hh = vh - 8, spec = { rsi: { a: [I.rsi], lv: [30, 70], lo: 0, hi: 100, n: 'RSI(14)' }, cci: { a: [I.cci], lv: [-100, 100], n: 'CCI(14)' }, macd: { a: [I.macd.line, I.macd.sig], lv: [0], bar: I.macd.hist, n: 'MACD(12,26,9)' }, rs: (q => ({ a: [q ? q.v : []], lv: [100], n: q ? q.n : '상대강도(기준 지수 자료 없음)' }))(sub === 'rs' ? rsLine(sym, b, s0, end) : null) }[sub];
    let mn = spec.lo, mx = spec.hi; if (mn == null) { mn = Math.min(...spec.lv); mx = Math.max(...spec.lv); for (let i = s0; i <= end; i++) for (const a of spec.a.concat(spec.bar ? [spec.bar] : [])) if (a[i] != null) { mn = Math.min(mn, a[i]); mx = Math.max(mx, a[i]); } if (mn === mx) mx = mn + 1; }
    const Z = v => top + (1 - (v - mn) / (mx - mn)) * hh; cv._geo.sub = { top, hh, mn, mx, f: v => Math.abs(v) >= 100 ? v.toFixed(0) : v.toFixed(sub === 'macd' ? 2 : 1) }; g.strokeStyle = col('--line'); g.lineWidth = 1; seg(pl, top - 3, W - pr, top - 3);
    { const f = cv._geo.sub.f, lab = (v, y) => { if (!spec.lv.some(l => Math.abs(Z(l) - y) < 9)) { g.fillStyle = mut; g.fillText(f(v), W - pr + 4, y + 4); } }; lab(mx, top + 5); lab(mn, top + hh - 2); }
    for (const v of spec.lv) { g.strokeStyle = mut; g.globalAlpha = .6; seg(pl, Z(v), W - pr, Z(v), [3, 3]); g.globalAlpha = 1; g.fillStyle = mut; g.fillText(String(v), W - pr + 4, Z(v) + 4); }
    if (spec.bar) { const bw = Math.max(1, Math.min(14, slot * .6)); g.globalAlpha = .45; for (let i = s0; i <= end; i++) { const v = spec.bar[i]; if (v == null) continue; g.fillStyle = v >= 0 ? good : bad; g.fillRect(X(i) - bw / 2, Math.min(Z(v), Z(0)), bw, Math.max(1, Math.abs(Z(v) - Z(0)))); } g.globalAlpha = 1; }
    spec.a.forEach((a, k) => { g.strokeStyle = k ? '#d97706' : col('--info'); g.lineWidth = 1.4; g.beginPath(); let on = false; for (let i = s0; i <= end; i++) { if (a[i] == null) { on = false; continue; } on ? g.lineTo(X(i), Z(a[i])) : (g.moveTo(X(i), Z(a[i])), on = true); } g.stroke(); });
    const at = CROSS && CROSS.sym === sym ? cv._geo.idx(CROSS.x) : end, fmt = v => v == null || !isFinite(v) ? '–' : Math.abs(v) >= 100 ? v.toFixed(0) : v.toFixed(sub === 'macd' ? 2 : 1);
    words(spec.n + ' ' + spec.a.map(a => fmt(a[at])).join(' / '), pl + 2, top + 9, at === end ? mut : ink, 'left');
    if (at !== end) spec.a.forEach((a, k) => { if (a[at] != null) { g.fillStyle = k ? '#d97706' : col('--info'); dot(X(at), Z(a[at]), 3.5); g.fill(); } });
  }
  // 현재가: 화면을 가로지르는 점선 + 오른쪽의 큰 가격표. 지난 구간을 보고 있어도 표시한다(범위 밖이면 위·아래 끝에 ▲▼)
  const curCol = cur >= (q.prev ?? cur) ? good : bad, exact = v => isKR(sym) ? Math.round(v).toLocaleString('en-US') : v.toLocaleString('en-US', { minimumFractionDigits: v >= 1000 ? 0 : 2, maximumFractionDigits: v >= 1000 ? 0 : 2 });
  const nowTag = (v, color, up) => { const raw = Y(v), out = raw < pt ? '▲' : raw > pt + ph ? '▼' : ''; let y = clamp(raw, pt + 10, pt + ph - 10); if (up != null && Math.abs(y - up) < 21) y = clamp(up + (y >= up ? 21 : -21), pt + 10, pt + ph - 10);
    if (!out) { g.strokeStyle = color; g.lineWidth = 1.3; seg(pl, raw, W - pr, raw, [6, 3]); } g.fillStyle = color; g.beginPath(); g.moveTo(W - pr - 6, y); g.lineTo(W - pr + 1, y - 10); g.lineTo(W, y - 10); g.lineTo(W, y + 10); g.lineTo(W - pr + 1, y + 10); g.closePath(); g.fill();
    g.fillStyle = col('--card'); g.font = 'bold 12px ' + CFONT.replace(/^.*?px /, ''); g.fillText(out + exact(v), W - pr + 3, y + 4.5); g.font = CFONT; taken.push(y - 4, y + 4); return y; };
  const y1 = nowTag(cur, curCol);   // 현재가를 먼저 놓고, 다른 가격표는 겹치지 않게 밀어 놓는다
  if (xt) { const y2 = nowTag(xt.p, col('--warn'), y1); words(xt.s === 'pre' ? '프리장' : xt.s === 'night' ? '야간' : '애프터', W - pr - 10, y2 + (y2 > y1 ? 13 : -6), col('--warn'), 'right'); }
  if (latest) { g.fillStyle = curCol; g.strokeStyle = col('--card'); g.lineWidth = 2; dot(X(n - 1), Y(cur), 4.5); g.fill(); g.stroke(); }
  else tag(b.c[end], mut);
  for (const q of (S.draws || {})[sym] || []) if (q.t === 'h' && Y(q.p) >= pt && Y(q.p) <= pt + ph) tag(q.p, ink);
  if (near && LAY.sr) for (const q of A.levels.sup.concat(A.levels.res).sort((x, y) => Math.abs(x.p - b.c[end]) - Math.abs(y.p - b.c[end]))) if (Y(q.p) >= pt && Y(q.p) <= pt + ph) tag(q.p, SRLINE);
  g.fillStyle = mut; g.fillText(b.d[s0], pl, H - 4); g.textAlign = 'right'; g.fillText(b.d[end], W - pr, H - 4); g.textAlign = 'center'; g.fillText(b.d[s0 + (take >> 1)].slice(5), X(s0 + (take >> 1)), H - 4); g.textAlign = 'left';
  if (hover != null && hover >= s0 && hover <= end) { g.strokeStyle = mut; g.lineWidth = 1; seg(X(hover), pt, X(hover), pt + ph + vh, [3, 3]); seg(pl, Y(b.c[hover]), W - pr, Y(b.c[hover]), [3, 3]); }
  paintCross(g, { sym, b, col, W, H, pl, pr, pt, ph, X, inv, idx: cv._geo.idx, cv_sub: () => cv._geo.sub });
}

/* ───────── 검증 ───────── */
const pc = (v, d = 0) => v == null || !isFinite(v) ? '–' : (v * 100).toFixed(d) + '%';
/* ───────── 내 계좌 ───────── */
// 내 계좌의 금액 표시: 원화로 보기를 켜면 달러 종목의 가격·금액을 지금 환율로 환산한다(한국 종목은 원래 원화)
const wonOf = usd => '₩' + Math.round(usd * fxKRW()).toLocaleString('ko-KR');
const mU = usd => S.settings.krw ? wonOf(usd) : F.usd(usd), pxA = (sym, v) => S.settings.krw && !isKR(sym) ? (v == null || !isFinite(v) ? '–' : wonOf(v)) : fmtPx(sym, v), amtA = (sym, usd) => S.settings.krw ? wonOf(usd) : fmtAmt(sym, usd);
const ALLOC_C = ['var(--c1)', 'var(--c2)', 'var(--c3)', 'var(--c4)', 'var(--c5)', 'var(--c6)'];
// 총자산 구성: 비중이 큰 5종목 + 나머지 + 현금
function allocBar(P) {
  if (!(P.eq > 0)) return '';
  const top = P.rows.slice().sort((a, b) => b.wt - a.wt), parts = top.slice(0, 5).map((r, i) => [r.sym, r.wt, ALLOC_C[i]]);
  if (top.length > 5) parts.push(['그 밖', top.slice(5).reduce((a, r) => a + r.wt, 0), ALLOC_C[5]]);
  if (P.cashPct > 0) parts.push(['현금', P.cashPct, 'var(--c0)']);
  return `<div class="alloc" aria-hidden="true">${parts.map(x => `<i style="width:${(x[1] * 100).toFixed(2)}%;background:${x[2]}"></i>`).join('')}</div><div class="alloc-l">${parts.map(x => `<span><i style="background:${x[2]}"></i>${esc(x[0])}<b>${F.p0(x[1])}</b></span>`).join('')}</div>`;
}
// 총자산 아래: 장외 가격이 정규장 종가와 얼마나 다른지
function extSum(P) {
  const rows = P.rows.filter(r => r.x); if (!rows.length) return '';
  const diff = rows.reduce((a, r) => a + toUSD(r.sym, r.qty * (r.x.p - r.x.reg)), 0), base = P.eq - diff, last = rows.reduce((a, r) => r.x.t > a.t ? r.x : a, rows[0].x);
  return `<div class="extsum"><span class="pill warn">${extName(last)} 반영</span><span class="small">정규장 종가 대비 <b class="${cls(diff)}">${diff >= 0 ? '+' : '-'}${mU(Math.abs(diff))}${base > 0 ? ` (${F.pct(diff / base)})` : ''}</b></span><span class="small muted">${new Date(last.t * 1000).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false })} 체결 · 미국 종목만 · 신호는 정규장 기준</span></div>`;
}
function vAcct() {
  const P = portfolio(), st = S.settings, L = S.settings.lens; let h = '';
  const dep = P.eq ? Math.max(0, S.cash - P.eq * st.reserve / 100) : 0;
  h += `<div class="card full acct-bar"><div class="asset"><span class="l">총자산(${st.krw ? 'KRW' : 'USD'})</span><b class="big">${mU(P.eq)}</b></div>${extSum(P)}${allocBar(P)}<div class="row" style="margin-top:14px"><button class="chip" id="krwTog" aria-pressed="${!!st.krw}">원화로 보기</button><span class="small muted">${st.krw ? `환율 ${wonOf(1)}/$ 기준(지금 환율)` : '달러 종목은 달러로 표시 중'}</span></div>${st.krw ? '<p class="small muted" style="margin:8px 0 0">원화는 지금 환율 기준이며 환차손익은 반영하지 않습니다.</p>' : ''}</div>`;
  h += `<div class="mk m3 acct-bar"><div><div class="l">현금 (목표)</div><div class="v">${mU(S.cash)} <span class="small muted">${P.cashPct == null ? '' : F.p0(P.cashPct) + '/' + st.cashTarget + '%'}</span></div></div><div><div class="l">투자 가능</div><div class="v">${mU(dep)}</div></div><div><div class="l">레버리지 비중</div><div class="v ${P.levPct * 100 > st.maxLev ? 'neg' : ''}">${F.p0(P.levPct)} <span class="small muted">/${st.maxLev}%</span></div></div></div>`;
  if (P.rows.length) {
    let pl$ = 0, cost = 0, day$ = 0, dayBase = 0;
    for (const r of P.rows) { const c0 = r.val / (1 + r.pl); if (isFinite(c0)) { pl$ += r.val - c0; cost += c0; } const q = PX[r.sym] ? lastPx(r.sym, PX[r.sym]) : null; if (q && q.prev > 0 && q.cur > 0) { const b0 = r.val / (q.cur / q.prev); day$ += r.val - b0; dayBase += b0; } }
    const big = P.rows.slice().sort((a, b) => b.wt - a.wt)[0], sg = v => (v >= 0 ? '+' : '-') + mU(Math.abs(v));
    h += `<div class="mk m3 acct-bar"><div><div class="l">평가손익</div><div class="v ${cls(pl$)}">${sg(pl$)} <span class="small">${cost > 0 ? F.pct(pl$ / cost) : ''}</span></div></div><div><div class="l">전일 대비</div><div class="v ${cls(day$)}">${dayBase > 0 ? sg(day$) : '–'} <span class="small">${dayBase > 0 ? F.pct(day$ / dayBase) : ''}</span></div></div><div><div class="l">보유 종목</div><div class="v">${P.rows.length}종목 <span class="small muted">${esc(big.sym)} ${F.p0(big.wt)}</span></div></div></div>`;
  }
  h += `<div class="card holdcard"><h2>보유 종목 <span class="row"><button class="btn sm" id="editCash">현금</button><button class="btn sm pri" id="addHold">＋ 추가</button></span></h2>`;
  if (!P.rows.length) h += `<ol class="steps small"><li><b>현금 입력</b><span class="muted">위 「현금」 버튼으로 투자할 수 있는 돈을 적습니다</span></li><li><b>보유 종목 추가</b><span class="muted">티커·수량·평균단가를 적으면 비중이 계산됩니다</span></li><li><b>매수·매도 기록</b><span class="muted">거래할 때마다 남기면 평균단가와 현금이 갱신됩니다</span></li></ol><p class="small muted" style="margin:8px 0 0">입력한 값은 이 기기 안에만 저장됩니다.</p>`;
  else h += `<div class="holds">${P.rows.map(r => { const pl = planFor(r.sym, L), lv = LIVE[r.sym], w = S.watch.find(x => x.sym === r.sym), gain = (r.p - r.avg) * r.qty; return `<div class="hold"><div class="hold-h"><div class="hold-t"><b>${esc(r.sym)}</b>${w && w.name ? ` <span class="small muted">${esc(w.name)}</span>` : ''}</div><div class="hold-pl ${cls(r.pl)}">${F.pct(r.pl)}<span class="small">${gain >= 0 ? '+' : '-'}${pxA(r.sym, Math.abs(gain))}</span></div></div><div class="hold-g"><div><span class="l">수량</span><b>${esc(r.qty)}</b></div><div><span class="l">평균단가</span><b>${pxA(r.sym, r.avg)}</b></div><div><span class="l">${r.x ? extName(r.x) : '현재가'}</span><b>${pxA(r.sym, r.p)}</b>${r.x ? `<span class="small nowrap ${cls(r.x.chg)}">정규 ${F.pct(r.x.chg)}</span>` : ''}${r.np ? '<span class="small muted">시세 없음(매수가 기준)</span>' : ''}</div><div><span class="l">평가금액</span><b>${amtA(r.sym, r.val)}</b></div><div><span class="l">비중</span><b>${F.p0(r.wt)}</b></div><div><span class="l">오늘 판단</span><span>${lv && pl ? actPill(lv.lens[L], pl) : '–'}</span></div></div><div class="row hold-b"><button class="btn sm pri" data-mytrade="${esc(r.sym)}|buy">매수·매도 기록</button><button class="btn sm" data-edith="${esc(r.sym)}">수정</button></div></div>`; }).join('')}</div>`;
  h += `</div>`;
  const mk = marketNow(), notes = [];
  if (P.eq) {
    notes.push(P.cashPct * 100 < st.cashTarget ? ['bad', `현금 ${F.p0(P.cashPct)} < 목표 ${st.cashTarget}% — 부족분 약 ${mU(P.eq * st.cashTarget / 100 - S.cash)}`] : ['good', `현금 ${F.p0(P.cashPct)} ≥ 목표 ${st.cashTarget}%`]);
    if (P.levPct * 100 > st.maxLev) notes.push(['bad', `레버리지 ${F.p0(P.levPct)} > 한도 ${st.maxLev}%`]);
    P.rows.filter(r => r.wt * 100 > st.maxPos).forEach(r => notes.push(['warn', `${r.sym} 비중 ${F.p0(r.wt)} > 단일 한도 ${st.maxPos}%`]));
    const semi = P.rows.filter(r => /SOX|^USD$|SMH|NVDA|AMD|MU/.test(r.sym)).reduce((a, r) => a + r.wt, 0); if (semi > .4) notes.push(['warn', `반도체 쏠림 ${F.p0(semi)}`]);
    if (mk && mk.fear >= 70) notes.push(['warn', '공포 구간: 현금을 차수별로 나눠 쓰고 한 번에 소진하지 않기']);
  } else notes.push(['', '현금과 보유를 입력하면 점검 결과가 표시됩니다.']);
  h += riskCard(P, notes.map(([k, t]) => `<div class="row small" style="padding:5px 0"><span class="pill ${k || 'mut'}">${k === 'bad' ? '위험' : k === 'warn' ? '주의' : k === 'good' ? '양호' : '안내'}</span><span style="flex:1">${esc(t)}</span></div>`).join(''));
  h += tradeLog();
  $('#v-acct').innerHTML = h; foldCards($('#v-acct'));
}
function holdForm(sym) { const h = S.holdings.find(x => x.sym === sym); openModal(`<h2>${h ? esc(sym) + ' 보유 수정(직접 입력)' : '보유 종목 추가'}</h2>${h ? `<div class="row"><button class="btn sm pri" data-mytrade="${esc(sym)}|buy">매수 기록</button><button class="btn sm" data-mytrade="${esc(sym)}|sell">매도 기록</button></div>` : ''}<div class="form"><label class="f">티커<input id="hSym" value="${esc(h?.sym || '')}" ${h ? 'readonly' : ''} autocapitalize="characters"></label><label class="f">수량<input id="hQty" inputmode="decimal" value="${esc(h?.qty ?? '')}"></label><label class="f">평균단가(${h && isKR(h.sym) ? '원' : h ? 'USD' : '해당 통화'})<input id="hAvg" inputmode="decimal" value="${esc(h?.avg ?? '')}"></label></div><div class="row"><button class="btn pri" id="hSave">저장</button><button class="btn" data-close>취소</button><span class="sp"></span>${h ? '<button class="btn danger" id="hDel">삭제</button>' : ''}</div>`); }
function tradeForm(sym, side) {
  const h = S.holdings.find(x => x.sym === sym), today = new Date().toLocaleDateString('sv-SE'), px = sym ? extNow(sym)?.p ?? priceOf(sym) : null;
  openModal(`<h2>거래 기록 <button class="btn sm" data-close>닫기</button></h2><div class="form"><label class="f">구분<select id="tSide"><option value="buy" ${side !== 'sell' ? 'selected' : ''}>매수</option><option value="sell" ${side === 'sell' ? 'selected' : ''}>매도</option></select></label><label class="f">티커<input id="tSym" value="${esc(sym || '')}" maxlength="15" autocapitalize="characters" placeholder="예: NVDA"></label><label class="f">거래 날짜<input type="date" id="tDate" value="${today}"></label><label class="f">수량<input id="tQty" inputmode="decimal"></label><label class="f">체결 단가 (해당 통화)<input id="tPx" inputmode="decimal" value="${px ? +px.toFixed(2) : ''}"></label></div>${h ? `<p class="small muted" style="margin:0">현재 보유 ${esc(h.qty)}주 · 평단 ${fmtPx(h.sym, h.avg)}</p>` : ''}<label class="chk"><input type="checkbox" id="tCash" ${S.cash > 0 ? 'checked' : ''}><span>현금(USD)에 반영 — 매수는 차감, 매도는 증가</span></label><div class="row"><button class="btn pri" id="tSave">저장</button><button class="btn" data-close>취소</button></div>`);
}
function saveTrade() {
  const sym = cleanSym($('#tSym').value), side = $('#tSide').value, date = $('#tDate').value, q = num($('#tQty').value), px = num($('#tPx').value), cash = $('#tCash').checked;
  const bad = symProblem($('#tSym').value); if (bad) return alert(bad);
  if (!sym || !(q > 0) || !(px > 0) || !date) return alert('티커·날짜·수량·단가를 확인하세요. (숫자만, 소수점은 . 으로 입력)');
  if (q > 1e9 || px > 1e9 || !isFinite(q * px)) return alert('수량·단가가 너무 큽니다.');
  if (date > new Date().toLocaleDateString('sv-SE')) return alert('미래 날짜는 기록할 수 없습니다.');
  let ncash = null; if (cash) { ncash = (S.cash || 0) + (side === 'buy' ? -1 : 1) * toUSD(sym, q * px); if (ncash < 0 && !confirm('보유 현금이 부족합니다(부족분 약 ' + F.usd(-ncash) + '). 현금을 0 으로 맞추고 저장할까요?')) return; }   // 보유를 바꾸기 전에 확인
  let h = S.holdings.find(x => x.sym === sym), avgBefore = h ? h.avg : null, pl = null; const qty = Math.round(q * 1e6) / 1e6;
  if (side === 'buy') { const nv = ((h ? h.avg * h.qty : 0) + px * qty) / ((h ? h.qty : 0) + qty); if (!isFinite(nv)) return alert('값이 너무 커서 평균 단가를 계산할 수 없습니다.'); if (!h) { h = { sym, qty: 0, avg: 0 }; S.holdings.push(h); } h.avg = (h.avg * h.qty + px * qty) / (h.qty + qty); h.qty = Math.round((h.qty + qty) * 1e6) / 1e6; }
  else { if (!h || qty > h.qty + 1e-9) return alert(`보유 수량(${h ? h.qty : 0}주)보다 많이 매도할 수 없습니다.`); pl = (px - h.avg) * qty; h.qty = Math.round((h.qty - qty) * 1e6) / 1e6; if (h.qty <= 1e-9) S.holdings = S.holdings.filter(x => x !== h); }
  if (cash) S.cash = Math.max(0, ncash);
  S.journal.push({ id: Date.now(), date, sym, side, qty, px, avg: avgBefore, pl, fx: isKR(sym) ? fxKRW() : 1 });
  if (!S.watch.find(w => w.sym === sym)) { S.watch.push({ sym, lev: 1, type: 'stock', beta: 1 }); trackSym(sym); }
  save(); closeModal(); recompute(); render(); refresh(false);
}
function tradeLog() {
  const J = [...S.journal].sort((a, b) => (b.date || '').localeCompare(a.date || '') || b.id - a.id), real = S.journal.filter(j => j.side === 'sell' && j.pl != null).reduce((a, j) => a + (isKR(j.sym) ? j.pl / (j.fx || fxKRW()) : j.pl), 0);
  const item = j => `<div class="trl"><div class="trl-h"><span class="small muted">${esc((j.date || '').slice(2))}</span>${pill(j.side === 'buy' ? '매수' : '매도', j.side === 'buy' ? 'good' : 'warn')}<b>${esc(j.sym)}</b><span class="sp"></span><button class="btn sm danger" data-jdel="${esc(j.id)}" aria-label="기록 삭제">✕</button></div><div class="trl-b"><span>${esc(j.qty)}주 × ${fmtPx(j.sym, j.px)}</span>${j.side === 'sell' && j.pl != null ? `<span class="${cls(j.pl)}">실현 ${j.pl >= 0 ? '+' : '-'}${fmtPx(j.sym, Math.abs(j.pl))}${j.avg ? ' (' + F.pct(j.px / j.avg - 1) + ')' : ''}</span>` : '<span class="muted small">평단에 합산</span>'}</div></div>`;
  return `<div class="card"><h2>거래 내역 <span class="muted small">${J.length}건</span></h2>${J.length ? `<dl class="kv" style="margin-bottom:6px"><dt>실현 손익 합계(USD 환산)</dt><dd class="${cls(real)}">${real >= 0 ? '+' : '-'}${mU(Math.abs(real))}</dd></dl><div class="trls">${J.slice(0, 40).map(item).join('')}</div>${J.length > 40 ? `<p class="small muted" style="margin:6px 0 0">최근 40건만 표시합니다.</p>` : ''}` : '<div class="empty" style="padding:12px">아직 거래 기록이 없습니다. 보유 종목의 ‘매수·매도 기록’ 버튼으로 남기세요.</div>'}</div>`;
}

/* ───────── 내부자·기관 거래 — SEC 공식 공시만 사용(종목 화면) ───────── */
let TR = { trades: [], f13: {}, co: {}, status: null };
const CODE_KO = { P: '공개시장 매수', S: '공개시장 매도', A: '주식 보상(Grant)', M: '옵션 행사', F: '세금용 원천징수', G: '증여', C: '전환', D: '발행사에 처분', X: '옵션 행사', J: '기타', W: '상속/유증', I: '재량 거래', K: '지분스왑', L: '소액 거래', V: '자발적 보고' };
const F13_KO = { NEW: '신규 편입', ADD: '비중 확대', REDUCE: '비중 축소', SOLD: '전량 매도' };
async function syncTracker() {
  try {
    const st = await jget('data/tracker/status.json?t=' + Date.now(), 8000, { cache: 'no-store' });
    if (TR.status && TR.status.updated === st.updated && TR.trades.length) return;
    const [trades, f13, co] = await Promise.all(['trades', 'f13', 'co'].map(n => jget(`data/tracker/${n}.json?v=${st.updated}`, 25000)));
    TR = { trades, f13, co, status: st }; IDB.set('tr', TR);
  } catch (e) { /* 마지막 저장본 유지 */ }
}
const money = v => v == null || !isFinite(v) ? '-' : Math.abs(v) >= 1e9 ? '$' + (v / 1e9).toFixed(2) + 'B' : Math.abs(v) >= 1e6 ? '$' + (v / 1e6).toFixed(2) + 'M' : Math.abs(v) >= 1e3 ? '$' + (v / 1e3).toFixed(1) + 'K' : '$' + Math.round(v);
const isSec = t => t.source === 'form4' || t.source === '13f';   // 기기에 남은 옛 자료의 다른 출처는 쓰지 않는다
const tAct = t => t.source === 'form4' ? (CODE_KO[t.code] || t.code) : (F13_KO[t.code] || t.code);
const tSign = t => t.side === 'BUY' ? 1 : t.side === 'SELL' ? -1 : 0;
function roleW(r) { r = (r || '').toLowerCase(); return /ceo|chief executive|chair|president|founder|창업|회장/.test(r) ? 1.3 : /cfo|chief financial|coo|cto/.test(r) ? 1.15 : r.includes('10%') ? 1.1 : 1; }
function mktSnap(sym) {
  const s = sym && PX[sym]; if (!s || s.c.length < 60) return null; const c = s.c, n = c.length, last = c[n - 1], w = c.slice(-252), hi = maxOf(w), lo = minOf(w), ret = k => n > k ? last / c[n - 1 - k] - 1 : null;
  const r = []; for (let i = Math.max(1, n - 60); i < n; i++) r.push(c[i] / c[i - 1] - 1); const vol = r.length ? Math.sqrt(r.reduce((a, b) => a + b * b, 0) / r.length) * Math.sqrt(252) : null;
  return { sym, price: last, hi52: hi, lo52: lo, pos52: hi > lo ? (last - lo) / (hi - lo) : null, r1m: ret(21), r3m: ret(63), r6m: ret(126), vol, d: s.d, c };
}
function priceOn(m, date) { let b = null; for (let i = 0; i < m.d.length; i++) { if (m.d[i] <= date) b = m.c[i]; else break; } return b; }
function analyzeTrade(t, withMkt) {
  const f = [], notes = [], sign = tSign(t), value = t.value || 0, src = t.source; let score = 0;
  const mkt = withMkt && t.ticker ? mktSnap(t.ticker) : null, td = Date.parse(t.trade_date || '1970-01-01');
  const sibs = t.ticker ? TR.trades.filter(x => isSec(x) && x.ticker === t.ticker && x.id !== t.id && (x.side === 'BUY' || x.side === 'SELL') && Math.abs(Date.parse(x.trade_date || '1970-01-01') - td) <= 45 * 864e5).slice(0, 30) : [];
  if (src === 'form4') {
    if (t.code === 'P') { score += 50; f.push(['공개시장 매수', 50, '내부자가 자기 돈으로 시장에서 직접 매수(참고용 · 효과는 검증하지 못함)']); }
    else if (t.code === 'S') { score -= 25; f.push(['공개시장 매도', -25, '매도는 세금·분산·생활자금 등 비투자적 이유가 많아 신호가 매수보다 약함']); }
    else f.push([CODE_KO[t.code] || t.code, 0, '보상 수령·세금 처리·증여·옵션 행사 등은 투자 판단이 담긴 거래가 아닐 가능성이 큼']);
    if (sign) {
      const m = roleW(t.role); if (m !== 1) { const d = Math.round(score * (m - 1)); score += d; f.push(['직책 가중', d, t.role + ' — 경영 정보 접근도가 높음']); }
      const d = value >= 1e7 ? 15 : value >= 1e6 ? 10 : value >= 2.5e5 ? 5 : (value && value < 5e4) ? -5 : 0; if (d) { score += sign * d; f.push(['거래 규모 ' + money(value), sign * d, '금액이 클수록 확신의 크기를 반영']); }
      if (t.owned_after != null && t.shares) { const before = sign > 0 ? t.owned_after - t.shares : t.owned_after + t.shares; if (before > 0) { const chg = t.shares / before, d2 = chg >= .2 ? 10 : chg >= .05 ? 5 : chg < .01 ? -5 : 0; if (d2) score += sign * d2; f.push([`보유분 대비 ${(chg * 100).toFixed(1)}%`, sign * d2, '거래 직전 보유 주식 대비 변동 비율(직접·간접 구분 주의)']); } }
      if (t.planned) { const d3 = -Math.round(score * .6); score += d3; f.push(['10b5-1 사전 매매계획', d3, '미리 정해진 일정의 기계적 거래라 시점 정보 가치가 낮음']); }
    }
    if (t.direct === 'I') notes.push('간접 보유(신탁·법인 등) 명의의 거래입니다.');
  } else {
    const ex = Object.fromEntries((t.extra || '').split(';').map(p => p.split('='))), w = +ex.weight || 0, base = { NEW: 35, ADD: 20, REDUCE: -15, SOLD: -30 }[t.code] || 0; score += base; f.push([F13_KO[t.code] || t.code, base, '직전 분기 대비 보유 수량 변화 기준']);
    if (w >= .05 && sign > 0) { score += 15; f.push([`포트폴리오 비중 ${(w * 100).toFixed(1)}%`, 15, '상위 비중 종목 — 확신 매수로 해석 가능']); } else if (w >= .01 && sign > 0) { score += 5; f.push([`포트폴리오 비중 ${(w * 100).toFixed(1)}%`, 5, '의미 있는 규모의 포지션']); }
    notes.push('13F는 분기말 스냅샷이며 최대 45일 지연 공시됩니다. 공시 시점에 이미 포지션이 바뀌었을 수 있고 공매도·해외 주식은 포함되지 않습니다. 티커는 CUSIP→OpenFIGI 매핑입니다.');
  }
  let post = null;
  if (mkt) {
    const px = t.trade_date ? priceOn(mkt, t.trade_date) : null; if (px) post = mkt.price / px - 1;
    if (sign && mkt.pos52 != null) {
      if (sign > 0 && mkt.pos52 <= .3) { score += 6; f.push(['52주 저점권 매수', 6, `52주 범위 하단 ${(mkt.pos52 * 100).toFixed(0)}% 지점 — 역발상 매수 성격`]); }
      else if (sign < 0 && mkt.pos52 >= .85) { score -= 3; f.push(['52주 고점권 매도', -3, '고점 부근 차익실현 가능성']); }
      else if (sign > 0 && mkt.pos52 >= .9) notes.push('52주 고점 부근에서의 매수라 추격 매수 성격일 수 있습니다.');
    }
    if (post != null && sign) notes.push(`거래일 종가(${F.usd2(px)}) 대비 현재 ${F.pct(post)} — ${(post > 0) === (sign > 0) ? '신호 방향과 일치' : '신호와 반대로 움직임'}`);
  }
  const same = sibs.filter(s => s.side === t.side && s.person !== t.person), opp = sibs.filter(s => s.side !== t.side);
  if (sign && same.length) { const d = Math.min(16, 8 * same.length); score += sign * d; f.push([`동일 종목 동조 거래 ${same.length}건`, sign * d, [...new Set(same.map(s => s.person))].join(', ').slice(0, 80) + ' (±45일)']); }
  if (sign && opp.length) notes.push(`±45일 내 반대 방향 거래 ${opp.length}건이 있어 신호가 엇갈립니다.`);
  score = clamp(Math.round(score), -100, 100);
  const verdict = (!sign && !(f[0] && f[0][1])) ? '중립 (정보 가치 낮음)' : score >= 50 ? '매수 규모가 큼(미검증)' : score >= 20 ? '낙관 우세' : score > -20 ? '중립' : score > -50 ? '경계 (매도 우세)' : '강한 비관/차익실현 신호';
  return { score, verdict, factors: f, notes, post, mkt, sibs };
}
const scPill = s => pill((s > 0 ? '+' : '') + s, s >= 20 ? 'good' : s <= -20 ? 'bad' : 'mut');
const whalesFor = sym => TR.trades.filter(t => isSec(t) && t.ticker === sym).slice(0, 40);
function tradeCard(t) {
  const a = analyzeTrade(t, false);
  return `<button class="act ${t.side === 'BUY' ? 'buy' : t.side === 'SELL' ? 'trim' : 'hold'}" style="grid-template-columns:1fr" data-trade="${esc(t.id)}"><div><div class="row"><span class="t">${esc(t.person)}</span>${t.ticker ? pill(t.ticker) : ''}<span class="sp"></span>${scPill(a.score)}</div><div class="s">${esc(tAct(t))}${t.value ? ' · ' + money(t.value) : ''}${t.price ? ' · $' + (+t.price).toFixed(2) : ''}</div><div class="s">${esc(t.role || '')} · 공시 ${esc((t.filed_at || '').slice(0, 10))}${t.trade_date ? ' (거래 ' + esc(t.trade_date) + ')' : ''}</div></div></button>`;
}
function tradeSheet(id) {
  const t = TR.trades.find(x => x.id === id && isSec(x)); if (!t) return; const sym = t.ticker;
  const render2 = a => openModal(`<h2>${esc(t.person)} · ${esc(tAct(t))}</h2><div class="small muted">${esc(t.role || '')} · ${esc(t.issuer || '')} ${sym ? pill(sym) : ''}</div>
    <div class="rec ${a.score >= 20 ? 'buy' : a.score <= -20 ? 'trim' : 'hold'}"><div class="t">${esc(a.verdict)} (${a.score > 0 ? '+' : ''}${a.score})</div><div class="small">공시 ${esc((t.filed_at || '').slice(0, 10))} · 거래 ${esc(t.trade_date || '-')}${t.shares ? ' · ' + Math.round(t.shares).toLocaleString() + '주' : ''}${t.value ? ' · ' + money(t.value) : ''}</div></div>
    ${a.factors.map(x => `<div class="sig" style="grid-template-columns:1fr auto"><div><div>${esc(x[0])}</div><div class="small muted">${esc(x[2])}</div></div>${pill((x[1] > 0 ? '+' : '') + x[1], x[1] > 0 ? 'good' : x[1] < 0 ? 'bad' : 'mut')}</div>`).join('')}
    ${a.mkt ? `<div class="small">현재 ${esc(sym)} ${F.usd2(a.mkt.price)} · 52주 ${F.usd2(a.mkt.lo52)}~${F.usd2(a.mkt.hi52)} (위치 ${F.p0(a.mkt.pos52)}) · 1개월 ${F.pct(a.mkt.r1m)} · 3개월 ${F.pct(a.mkt.r3m)} · 변동성 ${F.p0(a.mkt.vol)}</div>` : ''}
    ${a.notes.map(n => `<div class="note small">${esc(n)}</div>`).join('')}
    <div class="row">${t.url ? `<a class="btn sm" href="${esc(safeUrl(t.url))}" target="_blank" rel="noopener">SEC/원문 보기</a>` : ''}<button class="btn sm" data-close>닫기</button></div>
    `);
  render2(analyzeTrade(t, true));
  if (sym && !mktSnap(sym)) fetchLive(sym, '1y').then(o => { PX[sym] = PX[sym] || o; if (!$('#modal').hidden) render2(analyzeTrade(t, true)); }).catch(() => { });
}
// 종목 화면의 내부자·13F 거래(공시 원문 기반, 점수 미반영)
function insiderCard(sym) {
  const rows = whalesFor(sym), co = TR.co[sym], st = TR.status; if (!rows.length && !co) return '';
  const cut = Date.now() - 90 * 864e5, rec = rows.filter(t => Date.parse(t.filed_at) >= cut), nb = rec.filter(t => t.side === 'BUY').length, ns = rec.filter(t => t.side === 'SELL').length;
  const net = rec.reduce((a, t) => a + (t.side === 'BUY' ? 1 : t.side === 'SELL' ? -1 : 0) * (t.value || 0), 0);
  const sec = st && st.sec_ok_at ? `SEC 마지막 정상 수집 ${new Date(st.sec_ok_at * 1000).toLocaleDateString('ko-KR')}` : '';
  return `<div class="card"><h2>내부자·기관 거래 <span class="muted small">${rec.length ? `90일 매수 ${nb} · 매도 ${ns} · 순액 ${net >= 0 ? '+' : '-'}${money(Math.abs(net))}` : '최근 90일 거래 없음'}</span></h2>${rows.slice(0, 3).map(tradeCard).join('')}${rows.length > 3 ? `<details><summary class="small b" style="cursor:pointer">이전 거래 ${Math.min(rows.length, 20) - 3}건 더 보기</summary><div style="margin-top:8px">${rows.slice(3, 20).map(tradeCard).join('')}</div></details>` : ''}${co && co.filings ? `<details><summary class="small b" style="cursor:pointer">회사의 최근 공시</summary>${co.filings.slice(0, 5).map(f => `<div class="row small" style="padding:3px 0"><span class="muted">${esc(f.date)}</span><a href="${esc(safeUrl(f.url))}" target="_blank" rel="noopener" style="color:var(--info)">${esc(f.label)}</a></div>`).join('')}</details>` : ''}<p class="small muted" style="margin:8px 0 0">공시 지연: 내부자 약 2영업일, 13F 분기말+45일. ${sec}</p></div>`;
}

/* ───────── 시장 탭 ───────── */
const MKT_ROWS = [['KOSPI', '^KS11'], ['KOSDAQ', '^KQ11'], ['S&P500(SPY)', 'SPY'], ['나스닥(QQQ)', 'QQQ'], ['러셀2000', 'IWM'], ['반도체(SOX)', '^SOX'], ['VIX', '^VIX'], ['미 10년물 금리', '^TNX', 'y'], ['미 5년물 금리', '^FVX', 'y'], ['WTI 원유', 'CL=F'], ['금', 'GC=F'], ['구리', 'HG=F']];
const MKT_GRP = { '^KS11': '주가지수', '^VIX': '변동성·금리', 'CL=F': '원자재' };
function mktTable() {
  return MKT_ROWS.map(([nm, s, kind]) => { const a = PX[s]; if (!a || a.c.length < 70) return [nm, s, null]; const c = a.c, n = c.length, last = c[n - 1], ch = k => kind === 'y' ? last - c[n - 1 - k] : last / c[n - 1 - k] - 1; return [nm, s, { last, d1: ch(1), m1: ch(21), m3: ch(63), date: a.d[n - 1], y: kind === 'y' }]; });
}
function vMarket() {
  const el = $('#v-market');
  if (!PX.SPY) { el.innerHTML = '<div class="empty">시장 데이터를 불러오는 중입니다. 잠시 후 다시 확인하세요.</div>'; return; }
  const mn = marketNow(), cn = cnnLive(), tile = (k, n, v, sub) => `<button class="tile" data-dt="${k}"><span>${n}</span><b>${v}</b><span>${sub}</span></button>`;
  const tiles = tile('cnn', 'CNN 공포탐욕', cn ? cn.score.toFixed(1) : '–', cn ? esc(CNN_KO[cn.rating] || cn.rating) : '추이 보기') + tile('vixts', 'VIX 기간구조', mn && mn.inv ? mn.inv.toFixed(2) : '–', mn && mn.inv ? (mn.inv >= 1 ? '역전(1 이상)' : '정상(1 미만)') : '추이 보기') + tile('breadth', '섹터 약세 비율', mn ? F.p0(mn.breadth) : '–', '추이 보기');
  const mrow = ([nm, s, v]) => v ? `<tr class="click" data-dt="px:${esc(s)}"><td>${esc(nm)}</td><td class="n">${v.last >= 1000 ? v.last.toLocaleString('en-US', { maximumFractionDigits: 0 }) : v.last.toFixed(2)}</td>${[v.d1, v.m1, v.m3].map(x => `<td class="n ${cls(x)}">${v.y ? (x >= 0 ? '+' : '') + x.toFixed(2) + '%p' : F.pct(x)}</td>`).join('')}</tr>` : '';
  const mt = mktTable(), pick = ss => mt.filter(r => ss.includes(r[1])).map(mrow).join('');
  const panel = (title, body) => `<section class="mk3"><h3>${title}</h3><div class="tw"><table><thead><tr><th>지표</th><th class="n">현재</th><th class="n">1일</th><th class="n">1개월</th><th class="n">3개월</th></tr></thead><tbody>${body}</tbody></table></div></section>`;
  let h = `<div class="card full"><h2>핵심 지표 <span class="muted small">눌러서 추이 · Yahoo(지연 가능)·공식 자료</span></h2><div class="tiles">${tiles}</div><p class="small muted mk3hint">좌우로 넘겨 보세요 · 주가·변동성 / 금리·채권 / 원자재·경제</p><div class="mk3s">${panel('주가·변동성', pick(['^KS11', '^KQ11', 'SPY', 'QQQ', 'IWM', '^SOX', '^VIX']))}${panel('금리·채권', pick(['^TNX', '^FVX']) + macroRows(['T2Y', 'T3M', 'DFII10', 'BAMLH0A0HYM2']))}${panel('원자재·경제', pick(['CL=F', 'GC=F', 'HG=F']) + macroRows(['NFCI', 'ICSA', 'UNRATE']) + '')}</div></div>`;
  h += newsMarketCard() + ctaCard() + calCard();
  el.innerHTML = h; foldCards(el);
}

/* ───────── 경제 일정(공식 자료) ───────── */
let CAL = null, calAt = 0, MAC = null, macAt = 0;
async function loadMac(force) { if (!force && MAC && Date.now() - macAt < 3 * 36e5) return; try { MAC = await jget('data/macro.json?t=' + Math.floor(Date.now() / 18e5), 15000, { cache: 'no-store' }); macAt = Date.now(); IDB.set('mac', MAC); if (view === 'market') softRender(); } catch (e) { } }
function macroRows(ids) {
  const rows = [['미 2년물 금리', 'T2Y', '%p'], ['미 3개월물 금리', 'T3M', '%p'], ['하이일드 스프레드', 'BAMLH0A0HYM2', '%p'], ['10년 실질금리', 'DFII10', '%p'], ['금융여건 NFCI', 'NFCI', ''], ['신규 실업수당', 'ICSA', 'k'], ['실업률', 'UNRATE', '%p']].filter(r => ids.includes(r[1]));
  const last = (s, back) => { const cut = new Date(Date.parse(s.d.at(-1)) - back * 864e5).toISOString().slice(0, 10); for (let i = s.d.length - 1; i >= 0; i--) if (s.d[i] <= cut) return s.v[i]; return null; };
  const out = rows.map(([nm, id, u]) => {
    const s = MAC && MAC.series && MAC.series[id]; if (!s) return `<tr><td>${esc(nm)}</td><td class="n muted" colspan="4">확인 불가</td></tr>`;
    const v = s.v.at(-1), b = last(s, 91), d = b == null ? null : v - b, fm = x => u === 'k' ? Math.round(x / 1000) + '천' : x.toFixed(2);
    return `<tr class="click" data-dt="mac:${id}"><td>${esc(nm)}</td><td class="n">${fm(v)}</td><td class="n muted" colspan="2">${esc(s.d.at(-1).slice(5))} 기준</td><td class="n ${cls(d)}">${d == null ? '–' : (d >= 0 ? '+' : '') + (u === 'k' ? Math.round(d / 1000) + '천' : d.toFixed(2))}</td></tr>`;
  }).join('');
  return out;
}
async function loadCal(force) { if (!force && CAL && Date.now() - calAt < 6 * 36e5) return; try { CAL = await jget('data/calendar.json?t=' + Math.floor(Date.now() / 6e5), 8000, { cache: 'no-store' }); calAt = Date.now(); IDB.set('cal', CAL); if (view === 'market' || view === 'stock') softRender(); } catch (e) { } }
// 지난 일정의 결과: 경제 발표의 실제값(연준 FRED·재무부 공식 자료)과 이전 값·발표일 시장 반응, 관심종목 실적의 예상 대비 결과·이전 실적
// (시장 예상치(컨센서스)는 무료 공식 자료가 없어 넣지 않는다)
const dayMove = (sym, date) => { const a = PX[sym], i = a ? a.d.indexOf(date) : -1; return i < 1 ? null : sym === '^TNX' ? a.c[i] - a.c[i - 1] : a.c[i] / a.c[i - 1] - 1; };
const ECO_SPEC = [   // [제목 일부, 시리즈, 참조월 지연(개월), 표시 방식]
  ['소비자물가', 'CPIAUCSL', 1, 'yoy'], ['생산자물가', 'WPSFD49207', 1, 'yoy'], ['고용보고서', 'PAYEMS', 1, 'jobs'], ['구인', 'JTSJOL', 2, 'lvl'], ['FOMC', 'DFEDTARU', 0, 'rate']];
function ecoResult(title, date) {
  const sp = ECO_SPEC.find(x => title.includes(x[0])), S0 = sp && MAC && MAC.series && MAC.series[sp[1]]; if (!S0) return null;
  const cut = new Date(Date.parse(date)); cut.setUTCMonth(cut.getUTCMonth() - sp[2]); const c = cut.toISOString().slice(0, 10);
  let i = S0.d.length - 1; while (i >= 0 && S0.d[i] > c) i--; if (i < 1) return null;
  const v = S0.v, mo = k => +S0.d[k].slice(5, 7), yoy = k => k >= 12 ? (v[k] / v[k - 12] - 1) * 100 : null, p = x => x == null ? '–' : x.toFixed(1) + '%';
  if (sp[3] === 'yoy') return `${mo(i)}월분 전년 대비 ${p(yoy(i))} (전월 ${p(yoy(i - 1))}) · 전월 대비 ${((v[i] / v[i - 1] - 1) * 100).toFixed(1)}%`;
  if (sp[3] === 'jobs') { const u = MAC.series.UNRATE; let k = u ? u.d.length - 1 : -1; while (k >= 0 && u.d[k] > c) k--; return `${mo(i)}월분 비농업 고용 ${(v[i] - v[i - 1] >= 0 ? '+' : '') + Math.round(v[i] - v[i - 1])}천명 (전월 ${i >= 2 ? (v[i - 1] - v[i - 2] >= 0 ? '+' : '') + Math.round(v[i - 1] - v[i - 2]) + '천명' : '–'})${k >= 1 ? ` · 실업률 ${u.v[k].toFixed(1)}% (전월 ${u.v[k - 1].toFixed(1)}%)` : ''}`; }
  if (sp[3] === 'lvl') return `${mo(i)}월분 구인 ${(v[i] / 1000).toFixed(2)}백만 건 (전월 ${(v[i - 1] / 1000).toFixed(2)})`;
  const before = (() => { let k = i; while (k >= 0 && S0.d[k] > new Date(Date.parse(date) - 30 * 864e5).toISOString().slice(0, 10)) k--; return k >= 0 ? v[k] : null; })();
  return `정책금리 상단 ${v[i].toFixed(2)}%` + (before == null ? '' : v[i] === before ? ' (변동 없음)' : ` (직전 ${before.toFixed(2)}% → ${v[i] > before ? '인상' : '인하'})`);
}
// 시장 예상치(컨센서스): 외부 공개 달력 피드에서 받아 날짜별로 쌓아 둔 값(data/calendar.json 의 cons). 공식 자료가 아니므로 ‘예상’으로만 표시
const CONS_SPEC = [['소비자물가', [['CPI y/y', 'CPI 전년'], ['CPI m/m', '전월'], ['Core CPI y/y', '근원 전년']]], ['생산자물가', [['PPI m/m', 'PPI 전월'], ['Core PPI m/m', '근원 전월']]], ['고용보고서', [['Non-Farm Employment Change', '비농업'], ['Unemployment Rate', '실업률']]], ['구인', [['JOLTS Job Openings', '구인']]], ['FOMC', [['Federal Funds Rate', '정책금리']]]];
function consLine(title, etDay) {
  const day = CAL && CAL.cons && CAL.cons[etDay], sp = CONS_SPEC.find(x => title.includes(x[0])); if (!day || !sp) return '';
  const parts = sp[1].filter(([k]) => day[k] && day[k].f).map(([k, n]) => `${n} ${day[k].f}${day[k].p ? ' (이전 ' + day[k].p + ')' : ''}`);
  return parts.length ? '시장 예상 ' + parts.join(' · ') : '';
}
function pastRows(today) {
  const day = n => new Date(Date.now() - n * 864e5).toLocaleDateString('sv-SE', { timeZone: 'Asia/Seoul' }), from = day(21), fromE = day(60);
  const eco = (CAL && CAL.events || []).filter(e => e.d < today && e.d >= from && e.et).map(e => {
    const dd = String(e.et).slice(0, 10), mv = [['SPY', 'S&P500'], ['QQQ', '나스닥'], ['^TNX', '10년물']].map(([s, n]) => { const v = dayMove(s, dd); return v == null ? null : { t: `${n} ${s === '^TNX' ? (v >= 0 ? '+' : '') + v.toFixed(2) + '%p' : F.pct(v)}`, c: cls(v) }; }).filter(Boolean);
    const res = ecoResult(e.title, dd), cl = consLine(e.title, dd), rows = [];
    rows.push(['시장 예상', cl ? cl.replace('시장 예상 ', '').split(' · ').map(t => ({ t })) : [{ t: '예상치를 받아 두지 못했습니다', c: 'muted' }]]);
    rows.push(['실제', res ? res.split(' · ').map(t => ({ t, b: 1 })) : [{ t: '발표값을 아직 받지 못했습니다', c: 'muted' }]]);
    if (mv.length) rows.push(['발표일 시장', mv]);
    return { d: e.d, t: e.t, title: e.title, sub: e.src || '', rows, tag: '' };
  });
  const er = [], ln = x => `${x.d.slice(5)} · EPS ${x.eps} (${x.surprise >= 0 ? '+' : ''}${x.surprise}%)${x.move != null ? ' · 주가 ' + F.pct(x.move) : ''}`;
  for (const w of S.watch) { if (w.sym.includes('.')) continue; const n = posFile(w.sym); loadPos(n); const p = POS[n] && POS[n].earn && POS[n].earn.past; if (!p) continue; const k = p.findIndex(x => x.d < today && x.d >= fromE); if (k < 0) continue; const x = p[k];
    er.push({ d: x.d, t: '', title: w.sym + ' 실적 발표', sub: '', rows: [['예상', [{ t: `EPS ${x.est}` }]], ['실제', [{ t: `EPS ${x.eps}`, b: 1 }, { t: `${x.surprise >= 0 ? '+' : ''}${x.surprise}%`, c: x.surprise >= 0 ? 'pos' : 'neg' }]], ...(x.move != null ? [['발표 뒤', [{ t: F.pct(x.move), c: cls(x.move) }]]] : []), ...(p.slice(k + 1, k + 4).length ? [['이전', p.slice(k + 1, k + 4).map(q => ({ t: ln(q) }))]] : [])], tag: pill(x.surprise >= 0 ? '예상 상회' : '예상 하회', x.surprise >= 0 ? 'good' : 'bad') }); }
  return eco.concat(er).sort((a, b) => b.d.localeCompare(a.d));
}
const IG_WEEKEND_URL = 'https://www.ig.com/en/indices/markets-indices/weekend-us-tech-100-e1';   // 증권사 CFD 상품 페이지(무료 공식 시세가 없어 링크로만 연결)
function calCard() {
  const today = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Seoul' }), end = new Date(Date.now() + 14 * 864e5).toLocaleDateString('sv-SE', { timeZone: 'Asia/Seoul' });
  const ev = (CAL && CAL.events || []).filter(e => e.d >= today && e.d <= end).map(e => ({ d: e.d, t: e.t, title: e.title, sub: e.src + ' · ' + e.et, rows: (c => [['시장 예상', c ? c.replace('시장 예상 ', '').split(' · ').map(t => ({ t })) : [{ t: '발표 전 수집 예정', c: 'muted' }]], ...((r => r ? [['직전 발표', r.split(' · ').map(t => ({ t }))]] : [])(ecoResult(e.title, today)))])(consLine(e.title, String(e.et).slice(0, 10))), tag: pill(e.imp, e.imp === '높음' ? 'warn' : 'mut') }));
  ev.push(...divRows(today));
  const er = earnList(30).map(x => ({ d: x.d, t: x.time === 'pre' ? '장전' : x.time === 'post' ? '장후' : '', title: x.s + ' 실적 발표', sub: '미국 날짜', rows: (() => { const n = posFile(x.s); loadPos(n); const q = POS[n] && POS[n].earn && POS[n].earn.past && POS[n].earn.past[0]; return q ? [['직전 실적', [{ t: q.d.slice(5) }, { t: `EPS ${q.eps}`, b: 1 }, { t: `(예상 ${q.est})` }, { t: `${q.surprise >= 0 ? '+' : ''}${q.surprise}%`, c: q.surprise >= 0 ? 'pos' : 'neg' }]]] : []; })(), tag: pill(x.src === 'calendar' ? '일정 등록' : '추정', x.src === 'calendar' ? 'good' : 'warn'), go: x.s }));
  const all = ev.concat(er).sort((a, b) => a.d.localeCompare(b.d)), wt = etNow(), weekend = wt.wd === 6 || wt.wd === 0 || (wt.wd === 5 && wt.mins >= 960);
  const past = pastRows(today), igRow = weekend ? `<a class="evrow" href="${IG_WEEKEND_URL}" target="_blank" rel="noopener noreferrer"><span class="evd"><b>주말</b><span class="small muted">${wt.wd === 6 ? '토' : wt.wd === 0 ? '일' : '금 밤'}</span></span><span class="evt">주말 나스닥 보기(IG ‘Weekend US Tech 100’)<span class="small muted">미국 정규장이 닫힌 동안의 증권사 시세 · 새 창 · 참고용 링크</span></span>${pill('링크', 'mut')}</a>` : '';
  const row = e => `<${e.go ? `button data-go="${esc(e.go)}"` : 'div'} class="evrow"><span class="evd"><b>${esc(e.d.slice(5))}</b><span class="small muted">${esc(e.t || '')}</span></span><span class="evt">${esc(e.title)}<span class="small muted">${esc(e.sub)}</span>${(e.rows || []).map(([l, cs]) => `<span class="evg"><span class="evl">${esc(l)}</span><span class="evcs">${cs.map(c => `<span class="evk${c.c ? ' ' + c.c : ''}${c.b ? ' b' : ''}">${esc(c.t)}</span>`).join('')}</span></span>`).join('')}${e.sub2 ? `<span class="small muted">${esc(e.sub2)}</span>` : ''}</span>${e.tag}</${e.go ? 'button' : 'div'}>`;
  return `<div class="card"><h2>일정 <span class="muted small">경제 2주(한국시간) · 관심종목 실적 30일</span></h2>${igRow}${all.slice(0, 6).map(row).join('') || '<p class="muted small" style="margin:0">예정된 일정이 없거나 불러오지 못했습니다.</p>'}${all.length > 6 ? `<details><summary class="small b" style="cursor:pointer">일정 ${all.length - 6}개 더 보기</summary>${all.slice(6).map(row).join('')}</details>` : ''}${past.length ? `<details><summary class="small b" style="cursor:pointer">지난 일정 결과 ${past.length}건 <span class="muted">경제 3주 · 실적 2개월</span></summary>${past.map(row).join('')}</details>` : ''}</div>`;
}

/* ───────── 가격 알림 (앱이 열려 있거나 백그라운드일 때 확인 — 브라우저 정책상 완전히 종료되면 불가) ───────── */
function checkAlerts() {
  checkTL();
  if (!S.alerts || !S.alerts.length) return; let ch = false;
  for (const a of S.alerts) {
    if (!a.on) continue; const p = priceOf(a.sym); if (p == null) continue;
    if (a.dir === 'above' ? p >= a.price : p <= a.price) {
      a.on = false; a.hit = { t: Date.now(), p }; ch = true; const w = S.watch.find(x => x.sym === a.sym), msg = `${dispName(w) || a.sym} ${fmtPx(a.sym, p)} — 목표 ${fmtPx(a.sym, a.price)} ${a.dir === 'above' ? '이상' : '이하'} 도달`;
      (S.alertLog ||= []).unshift({ t: Date.now(), msg }); S.alertLog = S.alertLog.slice(0, 30); notify('가격 알림', msg); setStatus('알림: ' + msg);
    }
  }
  if (ch) save();
}
function alertCard(sym) {
  const list = (S.alerts || []).filter(a => a.sym === sym), p = priceOf(sym);
  return `<div class="card"><h2>가격 알림</h2>${list.length ? list.map(a => `<div class="row small" style="padding:4px 0"><span style="flex:1">${a.dir === 'above' ? '≥' : '≤'} <b>${fmtPx(sym, a.price)}</b> ${a.on ? pill('감시 중', 'good') : pill('도달 ' + new Date(a.hit.t).toLocaleDateString('ko-KR'), 'mut')}</span><button class="btn sm danger" data-aldel="${esc(a.id)}" aria-label="삭제">✕</button></div>`).join('') : '<p class="muted small" style="margin:0 0 6px">목표가를 정해 두면 도달 시 알려줍니다.</p>'}
  <div class="form" style="margin-top:8px"><label class="f">조건<select id="alDir"><option value="above">이상(상승 돌파)</option><option value="below">이하(하락 도달)</option></select></label><label class="f">목표가 (${isKR(sym) ? '₩' : '$'})<input id="alPx" inputmode="decimal" placeholder="${p != null ? (isKR(sym) ? Math.round(p) : p.toFixed(2)) : ''}"></label></div><button class="btn sm pri" id="alAdd" style="margin-top:8px">알림 추가</button>
  <div class="row" style="margin-top:12px"><button class="chip" data-tla="${esc(sym)}" aria-pressed="${(S.tla || []).includes(sym)}">추세선 돌파·이탈 알림 ${(S.tla || []).includes(sym) ? '켜짐' : '꺼짐'}</button></div>
  <p class="small muted" style="margin:8px 0 0">앱을 열어 두었거나 백그라운드에 있을 때 장중 10초~수 분 간격으로 확인합니다. 앱을 완전히 종료하면 알림을 받을 수 없습니다(브라우저 정책).</p></div>`;
}

/* ───────── 차트 일정 표시 · 상대강도 · 추세선 알림 · 내 가격대 기록 · 위험 합계 ───────── */
// 차트에 세로선으로 표시할 일정: FOMC·물가·고용(공식 일정, 미국 동부시간 날짜)과 이 종목의 실적 발표
function chartEvents(sym) {
  const out = [], tag = t => /FOMC/.test(t) ? 'FOMC' : /소비자물가|CPI/.test(t) ? 'CPI' : /고용보고서/.test(t) ? '고용' : null;
  for (const e of (CAL && CAL.events) || []) { const t = tag(String(e.title || '')); if (t && /^\d{4}-\d\d-\d\d/.test(e.et || e.d || '')) out.push({ d: String(e.et || e.d).slice(0, 10), t }); }
  const d = POS[posFile(sym)], er = d && d.earn;
  if (er) { for (const p of er.past || []) if (p.d) out.push({ d: p.d, t: '실적' }); if (er.next && er.next.d) out.push({ d: er.next.d, t: '실적' }); }
  return out.filter(x => /^\d{4}-\d\d-\d\d$/.test(x.d)).sort((a, b) => a.d.localeCompare(b.d));
}
// 상대강도: 이 종목 ÷ 기준 지수(나스닥100 ETF, QQQ 자신은 S&P500 ETF, 한국 종목은 KOSPI). 보이는 구간의 첫 값을 100 으로
function rsLine(sym, b, s0, end) {
  const ref = isKR(sym) ? '^KS11' : sym === 'QQQ' ? 'SPY' : 'QQQ', R = PX[ref]; if (!R || R.c.length < 30) return null;
  const v = new Array(b.c.length).fill(null); let j = 0, last = null;
  for (let i = 0; i < b.c.length; i++) { while (j < R.d.length && R.d[j] <= b.d[i]) { last = R.c[j]; j++; } v[i] = last > 0 ? b.c[i] / last : null; }
  let base = null; for (let i = s0; i <= end; i++) if (v[i] != null) { base = v[i]; break; } if (!base) return null;
  return { v: v.map(x => x == null ? null : x / base * 100), n: '상대강도 vs ' + (ref === '^KS11' ? 'KOSPI' : ref) };
}
// 추세선 돌파·이탈 알림: 차트의 자동 추세선이 새로 깨지면 한 번만 알린다(켠 직후 이미 깨져 있던 선은 알리지 않음)
function checkTL() {
  const list = S.tla || []; if (!list.length) return; let ch = false;
  for (const sym of list) {
    if (!OHLC[sym]) { loadOHLC(sym); continue; }
    const b = chartBars(sym); if (!b || b.line || b.c.length < 300) continue;
    const key = b.d.at(-1) + '|' + b.c.at(-1); if (TLAT[sym] === key) continue; TLAT[sym] = key;
    const A = TA.analyze(b), seen = (S.tlSeen ||= {}), first = seen[sym] === undefined; if (first) { seen[sym] = ''; ch = true; }
    for (const [L, word] of [[A.down, '저항 추세선 돌파'], [A.up, '지지 추세선 이탈']]) {
      if (!L || L.brk == null || b.c.length - 1 - L.brk > TA.FRESH) continue;
      const k = word[0] + b.d[L.brk] + ';'; if (seen[sym].includes(k)) continue; seen[sym] = (seen[sym] + k).slice(-120); ch = true;
      if (!first) { const w = S.watch.find(x => x.sym === sym), msg = `${dispName(w) || sym} ${word} (${b.d[L.brk].slice(5)}) — 종가 ${fmtPx(sym, b.c.at(-1))}`; (S.alertLog ||= []).unshift({ t: Date.now(), msg }); S.alertLog = S.alertLog.slice(0, 30); notify('추세선 알림', msg); setStatus('알림: ' + msg); }
    }
  }
  if (ch) save();
}
const TLAT = {};

/* 내 가격대 기록: 직접 적어 둔 가격대를, 앱의 선과 이후 실제 가격에 견준다(출처 이름은 적지 않는다) */
const RF_KINDS = [['support', '지지'], ['resist', '저항'], ['target', '목표'], ['wall', '옵션 벽'], ['ma', '이동평균']], RF_OK = RF_KINDS.map(x => x[0]);
const rfName = k => (RF_KINDS.find(x => x[0] === k) || [k, k])[1];
function rfNear(sym, r, b, A) {
  if (!A || !b || b.line) return null; const I = indicators(b), L = b.c.length - 1, c = [];
  for (const n of TA.MAS) if (I.ma[n][L]) c.push([n + '일선', I.ma[n][L]]);
  if (r.k !== 'ma') { if (I.bb.up[L]) c.push(['볼린저 위', I.bb.up[L]], ['볼린저 아래', I.bb.dn[L]]);
    const up = r.k === 'support' || (r.k === 'wall' && r.p < b.c[L]);
    if (r.k === 'wall') { const d = POS[posFile(sym)], w = d && d.opt && d.opt.walls; if (w) for (const [k] of (w.call || []).slice(0, 3)) c.push(['앱 콜 벽', k]); if (w) for (const [k] of (w.put || []).slice(0, 3)) c.push(['앱 풋 벽', k]); }
    else { for (const q of up ? A.levels.sup : A.levels.res) c.push(['앱 ' + (up ? '지지' : '저항') + ' 가격대', q.p]); const T = up ? A.up : A.down; if (T) c.push([up ? '지지 추세선' : '저항 추세선', T.now]); const LT = A.long && (up ? A.long.up : A.long.down); if (LT) c.push(['장기선', LT.now]); } }
  const best = c.map(([n, p]) => ({ n, p, diff: p / r.p - 1 })).sort((x, y) => Math.abs(x.diff) - Math.abs(y.diff))[0]; return best || null;
}
function rfResult(sym, r) {
  const p = PX[sym]; if (!p || r.k === 'ma') return null; let j = -1; for (let i = p.d.length - 1; i >= 0; i--) if (p.d[i] <= r.d) { j = i; break; } if (j < 0) return null;
  const after = p.c.slice(j + 1); if (!after.length) return { s: '결과 대기', t: 'mut' }; const base = p.c[j], mn = Math.min(...after), mx = Math.max(...after), under = r.k === 'support' || (r.k === 'wall' && r.p < base);
  if (r.k === 'target') { const up = r.p > base, hit = up ? mx >= r.p : mn <= r.p; return { s: hit ? '도달' : '미도달', t: hit ? 'good' : 'mut' }; }
  if (under) return mn < r.p * .99 ? { s: '이탈(종가)', t: 'bad' } : mn <= r.p * 1.02 ? { s: '닿고 지킴', t: 'good' } : { s: '닿지 않음', t: 'mut' };
  return mx >= r.p * 1.01 ? { s: '돌파(종가)', t: 'good' } : mx >= r.p * .98 ? { s: '닿고 밀림', t: 'bad' } : { s: '닿지 않음', t: 'mut' };
}
function refCard(sym, b, A) {
  const mine = (S.refs || []).filter(r => r.sym === sym).slice().sort((x, y) => y.d.localeCompare(x.d)), today = new Date().toISOString().slice(0, 10), cur = priceOf(sym);
  const all = (S.refs || []).map(r => [r, rfResult(r.sym, r)]).filter(([r, x]) => x && x.s !== '결과 대기' && x.s !== '닿지 않음'), kept = all.filter(([r, x]) => x.t === 'good').length;
  const rows = mine.map(r => { const x = rfResult(sym, r), n = rfNear(sym, r, b, A);
    return `<div class="ta-row"><div class="row"><b>${esc(rfName(r.k))} ${fmtPx(sym, r.p)}</b><span class="small muted">${esc(r.d)}</span><span class="sp"></span>${x ? pill(x.s, x.t) : ''}<button class="btn sm danger" data-rfdel="${esc(r.id)}" aria-label="삭제">✕</button></div><p class="small" style="margin:2px 0 0">${cur != null ? `지금 가격 대비 ${F.pct(r.p / cur - 1)}` : ''}${n ? ` · 앱의 가장 가까운 선: ${esc(n.n)} <b>${fmtPx(sym, n.p)}</b> (${F.pct(n.diff)})` : ''}${r.n ? `<br><span class="muted">${esc(r.n)}</span>` : ''}</p></div>`; }).join('');
  return `<div class="card"><h2>내 가격대 기록 <span class="muted small">직접 적은 가격 · 앱·실제 결과와 비교 · 이 기기에만 저장</span></h2>${rows || '<p class="muted small" style="margin:0 0 8px">눈여겨보는 지지·저항·목표가를 적어 두면 앱의 선과 얼마나 다른지, 이후 실제로 어땠는지 보여 줍니다.</p>'}
  ${all.length >= 3 ? `<p class="small muted" style="margin:6px 0">내 기록 전체: 결과가 난 ${all.length}건 중 기대대로 된 것(지지 유지·저항 돌파·목표 도달) ${kept}건${all.length < 20 ? ' — 건수가 적어 판단하기 어렵습니다' : ''}.</p>` : ''}
  <div class="form"><label class="f">종류<select id="rfKind">${RF_KINDS.map(([k, n]) => `<option value="${k}">${n}</option>`).join('')}</select></label><label class="f">가격 (${isKR(sym) ? '₩' : '$'})<input id="rfPx" inputmode="decimal"></label><label class="f">본 날짜<input id="rfDate" type="date" value="${today}" max="${today}"></label><label class="f">메모(출처 이름 없이)<input id="rfNote" maxlength="60"></label></div><button class="btn sm pri" id="rfAdd" style="margin-top:8px">기록 추가</button>
  <details style="margin-top:10px"><summary class="small b" style="cursor:pointer">여러 줄 붙여넣기</summary><p class="small muted" style="margin:6px 0">한 줄에 하나: <b>티커 종류 가격 메모</b> (종류: 지지·저항·목표·벽·이평, 날짜 2026-12-01 형태를 넣으면 그 날짜). 티커를 생략하면 지금 종목입니다.</p><textarea id="rfBulk" aria-label="여러 줄 붙여넣기" placeholder="NVDA 저항 170 12/18 콜 벽"></textarea><button class="btn sm" id="rfImp" style="margin-top:6px">붙여넣기 적용</button></details></div>`;
}
function addRef() {
  const p = num($('#rfPx').value), d = $('#rfDate').value, k = $('#rfKind').value; if (!(p > 0) || !RF_OK.includes(k) || !/^\d{4}-\d\d-\d\d$/.test(d)) return alert('종류·가격·날짜를 확인하세요.');
  (S.refs ||= []).push({ id: Date.now(), sym: curSym, d, k, p, n: String($('#rfNote').value || '').slice(0, 60) }); S.refs = S.refs.slice(-300); save(); render();
}
function importRefs() {
  const kinds = { 지지: 'support', 저항: 'resist', 목표: 'target', 벽: 'wall', 옵션: 'wall', 이평: 'ma', 이동평균: 'ma' }, today = new Date().toISOString().slice(0, 10); let n = 0;
  for (const ln of String($('#rfBulk').value || '').split(/\r?\n/).slice(0, 100)) {
    const tk = ln.trim().split(/[\s,]+/).filter(Boolean); if (tk.length < 2) continue; let sym = curSym, i = 0; if (!kinds[tk[0]]) { sym = cleanSym(tk[0].toUpperCase()); i = 1; } const k = kinds[tk[i]], p = num(tk[i + 1]); if (!sym || !k || !(p > 0)) continue;
    const rest = tk.slice(i + 2), di = rest.findIndex(x => /^\d{4}-\d\d-\d\d$/.test(x)), d = di >= 0 ? rest.splice(di, 1)[0] : today; if (d > today) continue;
    (S.refs ||= []).push({ id: Date.now() + n, sym, d, k, p, n: rest.join(' ').slice(0, 60) }); n++;
  }
  if (!n) return alert('읽을 수 있는 줄이 없습니다. 예) NVDA 저항 170 메모'); S.refs = S.refs.slice(-300); save(); render();
}

/* 위험 합계: 지금 비중을 최근 1년 동안 그대로 들고 있었다면(과거 가격 기준, 미래를 말하지 않음) + 베타·배율 단순 가정 */
function riskStats(P) {
  const rows = P.rows.filter(r => PX[r.sym] && PX[r.sym].c.length > 80 && r.val > 0); if (!rows.length) return null;
  const maps = rows.map(r => { const p = PX[r.sym], m = new Map(); for (let i = 1; i < p.c.length; i++) if (p.c[i - 1] > 0) m.set(p.d[i], p.c[i] / p.c[i - 1] - 1); return m; });
  const dates = [...maps[0].keys()].filter(d => maps.every(m => m.has(d))).slice(-252); if (dates.length < 60) return null;
  const ret = dates.map(d => rows.reduce((a, r, i) => a + r.val / P.eq * maps[i].get(d), 0)), sd = Math.sqrt(ret.reduce((a, x) => a + x * x, 0) / ret.length - (ret.reduce((a, x) => a + x, 0) / ret.length) ** 2), s = ret.slice().sort((a, b) => a - b);
  let v = 1, pk = 1, dd = 0; for (const x of ret) { v *= 1 + x; pk = Math.max(pk, v); dd = Math.min(dd, v / pk - 1); }
  return { n: dates.length, from: dates[0], covered: rows.reduce((a, r) => a + r.val, 0) / P.eq, sd, worst: s[0], p5: s[Math.floor(s.length * .05)], dd };
}
function riskCard(P, notes) {
  if (!P.eq || !P.rows.length) return `<div class="card"><h2>위험 점검</h2>${notes || ''}</div>`;
  const expo = P.rows.reduce((a, r) => a + r.val * r.L, 0) / P.eq, beta = P.rows.reduce((a, r) => a + r.val * r.L * r.beta, 0) / P.eq, top = P.rows.slice().sort((a, b) => b.wt - a.wt), t3 = top.slice(0, 3).reduce((a, r) => a + r.wt, 0);
  let sw = 0, sd = 0; for (const r of P.rows) { const e = FEAT[r.sym]; if (e) { sd += r.val * e.F.B.dd[e.F.n - 1]; sw += r.val; } }
  const R = riskStats(P), m = x => mU(P.eq * beta * x), pc1 = x => (x * 100).toFixed(1) + '%';
  return `<div class="card"><h2>위험 점검 <span class="muted small">내 기준과 과거 가격으로 본 참고값</span></h2>${notes || ''}<dl class="kv" style="margin-top:8px"><dt>레버리지 반영 노출(총자산 대비)</dt><dd>${F.p0(expo)}</dd><dt>시장 −10% 가정 손실</dt><dd class="neg">−${m(.1)} <span class="small muted">(${F.p0(beta * .1)})</span></dd><dt>시장 −20% 가정 손실</dt><dd class="neg">−${m(.2)} <span class="small muted">(${F.p0(beta * .2)})</span></dd></dl><details style="margin-top:8px"><summary class="small b" style="cursor:pointer">집중도·최근 1년 흔들림 보기</summary><dl class="kv"><dt>가장 큰 종목 · 상위 3개 비중</dt><dd>${esc(top[0].sym)} ${F.p0(top[0].wt)} · ${F.p0(t3)}</dd>${sw ? `<dt>보유 종목의 52주 고점 대비(평가액 가중)</dt><dd>${F.pct(sd / sw)}</dd>` : ''}</dl>
  ${R ? `<h3>지금 비중을 최근 ${R.n}거래일 그대로 들고 있었다면 <span class="muted small">${esc(R.from)}~ · 총자산 중 주식 ${F.p0(R.covered)}, 나머지 현금은 변동 없음으로 계산</span></h3><dl class="kv"><dt>하루 변동(표준편차)</dt><dd>${pc1(R.sd)}</dd><dt>하루 손실이 이보다 컸던 날(하위 5%)</dt><dd class="neg">${pc1(R.p5)}</dd><dt>가장 나빴던 하루</dt><dd class="neg">${pc1(R.worst)}</dd><dt>1년 중 최대 낙폭</dt><dd class="neg">${pc1(R.dd)}</dd></dl>` : '<p class="small muted">시세가 충분한 보유 종목이 없어 과거 변동은 계산하지 못했습니다.</p>'}
  <p class="small muted" style="margin:8px 0 0">‘시장 −10% 가정’은 배율×시장 베타로 계산한 단순 추정입니다.</p></details></div>`;
}

/* ───────── 설정 ───────── */
function verifyCard() {
  let h = `<h3>이 기기의 신호 검증 <span class="muted small">과거에 이 규칙대로였다면</span></h3>`;
  if (btBusy) h += `<div class="progress"><i id="btBar" style="width:${btProg * 100}%"></i></div><div class="small muted" id="btMsg">${esc(btMsg)}</div>`;
  else if (RES) {
    const n = RES.neutral?.lens?.C?.h?.[60], o = RES.lens?.C?.oos?.h?.[60], s = RES.lens?.C?.sim?.avg;
    h += `<dl class="kv">${n ? `<dt>신호 후 60일 상승 비율(지수·섹터 ETF)</dt><dd><b>${F.p0(n.win)}</b> <span class="muted small">아무 날 ${F.p0(n.baseWin)}</span></dd>` : ''}${o ? `<dt>내 종목군(보정에 안 쓴 기간)</dt><dd><b>${F.p0(o.win)}</b> <span class="muted small">아무 날 ${F.p0(o.baseWin)}</span></dd>` : ''}${s ? `<dt>규칙 매매 연수익 / 최대낙폭</dt><dd>${F.pct(s.cagr, 0)} / ${F.pct(s.mdd, 0)}</dd><dt>그냥 보유 연수익 / 최대낙폭</dt><dd>${F.pct(s.bhCagr, 0)} / ${F.pct(s.bhMdd, 0)}</dd>` : ''}<dt>매도(익절) 규칙</dt><dd>${params().trim === false ? '성과가 낮아 쓰지 않음' : '사용'}</dd></dl><p class="small muted" style="margin:8px 0 0">${new Date(RES.at).toLocaleDateString('ko-KR')} 계산</p>`;
  } else h += '<p class="muted small" style="margin:0">시세가 모이면 자동으로 계산합니다.</p>';
  return h + `<div class="row" style="margin-top:8px"><button class="btn sm" id="btRun" ${btBusy ? 'disabled' : ''}>${btBusy ? '계산 중…' : '다시 계산'}</button></div>`;
}
// 자체 검증(tools/selfcheck.py)과 과거 확인 연구 결과
let CHK = null, STUDY = null, chkAt = 0;
async function loadCheck() {
  if (Date.now() - chkAt < 10 * 60e3) return; chkAt = Date.now(); let got = false;
  try { CHK = await jget('data/check/report.json?t=' + Math.floor(Date.now() / 6e5), 8000, { cache: 'no-store' }); IDB.set('chk', CHK); got = true; } catch (e) { try { CHK = CHK || (await IDB.get('chk')) || null; } catch (x) { } }
  try { STUDY = await jget('data/signal_study.json', 8000); IDB.set('study', STUDY); got = true; } catch (e) { try { STUDY = STUDY || (await IDB.get('study')) || null; } catch (x) { } }
  loadEmCheck(); if (view === 'set' && (got || CHK || STUDY)) softRender();
}
// 개발자 보기: 설정 맨 아래 ‘현재 버전’을 7번 연속 누르면 켜지고 같은 방식으로 꺼진다(이 기기에만 저장). 서버 검사·적중 기록·과거 정확도는 켜졌을 때만 보인다
let verTap = 0, verAt = 0;
const isDev = () => { try { return localStorage.getItem('dv_dev') === '1'; } catch (e) { return false; } };
function checkCard() {
  if (!isDev()) return `<div class="card"><h2>검증 <span class="muted small">추천 신호의 실제 결과</span></h2>${ledgerReview()}${verifyCard()}</div>`;
  loadCheck(); const p = v => v == null ? '–' : (v * 100).toFixed(0) + '%', pp = v => (v >= 0 ? '+' : '') + (v * 100).toFixed(1) + '%p';
  let h = `<div class="card"><h2>검증 <span class="muted small">매일 서버가 점검 · 과거 확인</span></h2>`;
  if (!CHK) h += '<p class="muted small" style="margin:0">아직 검증 결과가 없거나 불러오는 중입니다.</p>';
  else {
    const fail = CHK.checks.filter(c => !c.ok), item = c => `<div class="row small" style="padding:5px 0;flex-wrap:nowrap;align-items:flex-start">${pill(c.ok ? (c.kind === 'skip' ? '생략' : '통과') : '문제', c.ok ? (c.kind === 'skip' ? 'mut' : 'good') : 'bad')}<span style="flex:1;min-width:0;overflow-wrap:anywhere">${esc(c.name)}<span class="muted"> — ${esc(c.detail)}</span></span></div>`;
    h += `<p style="margin:0 0 6px"><b class="${fail.length ? 'neg' : 'pos'}">검사 ${esc(CHK.checks.length)}개 중 문제 ${fail.length}개</b> <span class="small muted">${new Date(CHK.t * 1000).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: 'numeric', hour12: false })}${Date.now() / 1000 - CHK.t > 2.5 * 86400 ? ' · 이틀 넘게 갱신되지 않음' : ''}</span></p>${fail.map(item).join('')}<details><summary class="small b" style="cursor:pointer">통과한 검사 보기</summary>${CHK.checks.filter(c => c.ok).map(item).join('')}</details>`;
    h += '<details><summary class="small b" style="cursor:pointer">추천 결과·적중 기록·과거 정확도 보기</summary>';
    const F = CHK.forward || {}, em = F.em || {}, sg = F.signals || {}, w = F.walls || {};
    const line = (name, x, text) => `<dt>${name}</dt><dd>${x && x.n ? text(x) : `<span class="muted">결과 대기${x && x.wait ? ' ' + esc(x.wait) + '건' : ''}</span>`}</dd>`;
    h += `<h3>실제 적중 기록 <span class="muted small">${esc(F.since || '')}부터 · 앱이 낸 값을 나중에 맞춰 봄</span></h3><dl class="kv">${[['1d', '예상 범위 안(1일)'], ['1w', '예상 범위 안(1주)'], ['4w', '예상 범위 안(4주)']].map(([k, n]) => line(n, em[k], x => `${p(x.in1)} <span class="muted small">(${esc(x.n)}건)</span>`)).join('')}${[['20', '새 신호 20일 뒤 오름'], ['60', '새 신호 60일 뒤 오름']].map(([k, n]) => line(n, sg[k], x => `${p(x.win)} <span class="muted small">(아무 날 ${p(x.baseWin)}, ${esc(x.n)}건)</span>`)).join('')}${[['call', '콜 벽 넘어 마감'], ['put', '풋 벽 넘어 마감']].map(([k, n]) => line(n, w[k], x => `${p(x.beyond)} <span class="muted small">(${esc(x.n)}건)</span>`)).join('')}${line('실적 추정일 오차(중앙값)', F.earn, x => `${esc(x.medianDays)}일 <span class="muted small">(${esc(x.n)}건)</span>`)}</dl>`;
  }
  const S0 = STUDY, E0 = EMCHK && EMCHK.horizons;
  if (S0 || E0) h += `<h3>과거 자료로 확인한 정확도</h3><dl class="kv">${E0 ? `${[['1d', '1일'], ['1w', '1주'], ['4w', '4주']].map(([k, n]) => `<dt>예상 범위 안(${n})</dt><dd>${p(E0[k] && E0[k].in1)}</dd>`).join('')}<dt>감마 계산 오차(중앙값)</dt><dd>${(EMCHK.gamma.medianAbs * 100).toFixed(1)}%</dd>` : ''}${S0 ? `<dt>신호 60일 초과수익 ~${esc(+S0.split.slice(0, 4) - 1)}</dt><dd>${pp(S0.current.train.excess)}</dd><dt>신호 60일 초과수익 ${esc(S0.split.slice(0, 4))}~</dt><dd>${pp(S0.current.test.excess)}</dd><dt class="small">└ 95% 구간</dt><dd class="small muted">${pp(S0.currentCI[0])} ~ ${pp(S0.currentCI[1])}</dd><dt>개선 후보 시험</dt><dd>${esc(S0.tried)}개 중 채택 ${S0.adopt ? 1 : 0}개</dd>` : ''}</dl>`;
  if (S0) h += `<p class="small muted" style="margin:6px 0 0"><b>${S0.currentCI[0] > 0 ? '신호의 우위가 최근 구간에서 확인됩니다.' : '매수 신호가 ‘아무 날’보다 낫다는 것은 통계적으로 확실하지 않습니다(95% 구간에 0 포함).'}</b> 개선 후보는 앞 구간에서 하나를 고른 뒤 뒤 구간에서 확실히 나을 때만 채택합니다. 상승한 종목 위주라 좋게 보일 수 있습니다.</p>`;
  return h + ledgerReview() + verifyCard() + (CHK ? '</details>' : '') + '</div>';
}
function vSet() {
  const st = S.settings, f = freshness(); let h = '';
  h += `<div class="card"><h2>데이터 상태 <span class="pill ${f.k === 'ok' ? 'good' : f.k === 'warn' ? 'warn' : 'bad'}">${f.k === 'ok' ? '정상' : f.k === 'warn' ? '지연' : '오래됨'}</span></h2><p class="small muted" style="margin:0 0 8px">${esc(f.d)}</p><div class="row"><button class="btn pri" id="btnNow">지금 새로고침</button><label class="chk" style="padding:0"><input type="checkbox" id="oAuto" ${st.auto ? 'checked' : ''}><span>자동 갱신</span></label></div></div>`;
  h += `<div class="card"><h2>내 매매 기준</h2><div class="form"><label class="f">목표 현금 비중 %<input id="cCash" inputmode="decimal" value="${st.cashTarget}"></label><label class="f">최소 유지 현금 %<input id="cRes" inputmode="decimal" value="${st.reserve}"></label><label class="f">1차 사용 %<input id="cT1" inputmode="decimal" value="${st.tranche[0]}"></label><label class="f">2차 %<input id="cT2" inputmode="decimal" value="${st.tranche[1]}"></label><label class="f">3차 %<input id="cT3" inputmode="decimal" value="${st.tranche[2]}"></label><label class="f">단일 종목 최대 %<input id="cMaxP" inputmode="decimal" value="${st.maxPos}"></label><label class="f">레버리지 합계 한도 %<input id="cMaxL" inputmode="decimal" value="${st.maxLev}"></label><label class="f">테마<select id="cTheme">${[['auto', '자동'], ['light', '라이트'], ['dark', '다크']].map(([v, t]) => `<option value="${v}" ${st.theme === v ? 'selected' : ''}>${t}</option>`).join('')}</select></label></div>
  <label class="chk"><input type="checkbox" id="oNotify" ${st.notify ? 'checked' : ''}><span>새 매수 신호 알림 (앱을 열어 둔 동안)</span></label><div class="row"><button class="btn pri" id="cSave">저장</button><button class="btn" id="cReset">기본값</button></div></div>`;
  h += checkCard();
  h += `<div class="card"><h2>앱 · 백업</h2><dl class="kv"><dt>현재 버전</dt><dd><span data-ver="1">${esc(APP_V || '확인 중')}</span>${isDev() ? ' <span class="muted small">개발자 보기 켜짐</span>' : ''}</dd></dl><div class="row" style="margin-top:8px"><button class="btn sm pri" id="btnUpd">업데이트 확인</button><button class="btn sm" id="btnHard">캐시 비우고 새로고침</button><button class="btn sm" id="bkExp">백업 내보내기</button><button class="btn sm" id="bkImp">백업 불러오기</button>${window.__pwa ? '<button class="btn sm pri" id="pwaInstall">홈 화면에 설치</button>' : ''}<a class="btn sm" href="guide.html" style="text-decoration:none">사용 설명서</a></div><input type="file" id="bkFile" accept=".json" hidden><p class="small muted">보유·기록은 이 기기에만 저장됩니다(기기 안의 저장 자체는 암호화되지 않습니다). 백업 파일은 내보낼 때 암호로 잠글 수 있습니다.</p></div>`;
  $('#v-set').innerHTML = h; foldCards($('#v-set'));
}

/* ───────── 렌더·이벤트 ───────── */
function applyTheme() { const t = S.settings.theme; t === 'auto' ? document.documentElement.removeAttribute('data-theme') : document.documentElement.setAttribute('data-theme', t); $$('meta[name=theme-color]').forEach(m => { const dark = t === 'auto' ? /dark/.test(m.media) : t === 'dark'; m.content = dark ? '#0a0e15' : '#eef1f5'; }); }
// 같은 화면을 다시 그릴 때(시세·뉴스·번역이 들어올 때) 보던 위치를 지킨다 — 그리는 동안 문서가 짧아져 브라우저가 맨 위로 올려 버리는 문제 방지
let lastRendered = null;
function render() {
  const keepY = lastRendered === view ? scrollY : 0; lastRendered = view; try { renderInner(); } finally { if (keepY > 0) { scrollTo(0, keepY); requestAnimationFrame(() => { if (Math.abs(scrollY - keepY) > 2) scrollTo(0, keepY); }); } }
}
function renderInner() {
  if (SORT?.on) return;   // 끄는 중에는 다시 그리지 않는다(놓을 때 다시 그림)
  const nav = navHTML(); $('#botNav').innerHTML = nav; $('#sideNav').innerHTML = nav; renderFresh();
  $$('.view').forEach(v => v.classList.toggle('on', v.id === 'v-' + view)); $('#pageTitle').textContent = VIEWS.find(v => v[0] === view)[2];
  ({ today: vToday, stock: vStock, market: vMarket, acct: vAcct, set: vSet })[view]();
  keepOpen();
}
// 아이폰·아이패드는 홈 화면 앱에서 내려받기가 불편할 수 있어 공유 창(‘파일에 저장’)을 먼저 쓴다
// 백업 암호화(선택): 암호 → PBKDF2(SHA-256, 60만 회) → AES-GCM. 암호는 어디에도 저장하지 않으며 잊으면 복구할 수 없다
const b64 = u => { let s = ''; for (let i = 0; i < u.length; i += 8192) s += String.fromCharCode(...u.subarray(i, i + 8192)); return btoa(s); }, unb64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
const BK_ITER = 600000;
async function bkKey(pw, salt, iterations) { const k = await crypto.subtle.importKey('raw', new TextEncoder().encode(pw), 'PBKDF2', false, ['deriveKey']); return crypto.subtle.deriveKey({ name: 'PBKDF2', salt, iterations, hash: 'SHA-256' }, k, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']); }
async function bkSeal(txt, pw) { const salt = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12)), ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await bkKey(pw, salt, BK_ITER), new TextEncoder().encode(txt))); return JSON.stringify({ enc: 1, kdf: 'PBKDF2-SHA256', iter: BK_ITER, salt: b64(salt), iv: b64(iv), data: b64(ct) }); }
async function bkOpen(j, pw) { if (typeof j.salt !== 'string' || typeof j.iv !== 'string' || typeof j.data !== 'string' || j.data.length > 8e6) throw new Error('형식'); const salt = unb64(j.salt), iv = unb64(j.iv); if (salt.length !== 16 || iv.length !== 12) throw new Error('형식'); return JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, await bkKey(pw, salt, j.iter === undefined ? 250000 : Math.min(2e6, Math.max(1e5, Math.floor(+j.iter) || 0))), unb64(j.data)))); }
async function exportBackup() {
  let name = 'puddle-trader-backup.json', txt = JSON.stringify(S, null, 1); const ios = /iP(hone|ad|od)/.test(navigator.userAgent) || (/Mac/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
  if (window.crypto && crypto.subtle && confirm('백업 파일을 암호로 잠글까요?\n확인 = 암호를 정해 잠금 · 취소 = 잠그지 않고 저장\n(암호를 잊으면 복구할 수 없습니다)')) {
    const pw = prompt('백업 암호(8자 이상)'); if (pw === null) return; if (pw.length < 8) return alert('암호는 8자 이상이어야 합니다.');
    try { txt = await bkSeal(txt, pw); name = 'puddle-trader-backup.enc.json'; } catch (e) { return alert('암호화에 실패했습니다.'); }
  }
  if (ios && navigator.canShare) { try { const files = [new File([txt], name, { type: 'application/json' })]; if (navigator.canShare({ files })) { await navigator.share({ files }); return; } } catch (e) { if (e && e.name === 'AbortError') return; } }
  dl(name, txt, 'application/json');
}
const dl = (name, txt, type) => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([txt], { type })); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000); };
document.addEventListener('click', async e => {
  const t = e.target.closest('button,[data-go],[data-dt],tr[data-lens],a'); if (!t) { if (e.target.id === 'modal') closeModal(); return; }
  if (t.classList.contains('skip')) { e.preventDefault(); return $('#main').focus(); }
  if (t.dataset.dt) return openDetail(t.dataset.dt);
  if (t.dataset.drng) { DT.rng = t.dataset.drng; DT.hover = null; if (DT_CUR) { $('#modal .sheet').innerHTML = dtHTML(DT_CUR); dtAfter(); } return; }
  if (t.dataset.padd) { const [s, nm] = t.dataset.padd.split('|'); return addWatch(s, null, nm); } if (t.dataset.psr) { const x = SR[+t.dataset.psr]; return x && addWatch(x.sym, x.type, x.name); }
  if (t.dataset.v) return go(t.dataset.v);
  if (t.dataset.go) return go('stock', t.dataset.go);
  if (t.dataset.allsort) { ALL_SORT = t.dataset.allsort; return render(); }
  if (t.dataset.sym) { curSym = t.dataset.sym; hover = null; render(); window.scrollTo(0, 0); return; } if (t.dataset.rng) { range = t.dataset.rng; hover = null; VP.take = RANGE_N[range]; VP.back = 0; return render(); } if (t.dataset.lay) { LAY[t.dataset.lay] = !LAY[t.dataset.lay]; return render(); } if (t.dataset.sub) { SUB = t.dataset.sub; return render(); } if (t.dataset.chz) return chartButton('chz', t.dataset.chz); if (t.dataset.draw) return chartButton('draw', t.dataset.draw);
  if ('close' in t.dataset) return closeModal(); if (t.dataset.edith) return holdForm(t.dataset.edith);
  if (t.id === 'fresh' || t.id === 'btnSet') { go('set'); return; }
  if (t.dataset.delsym) return removeWatch(t.dataset.delsym);
  if (t.dataset.mv) { const [s, to] = t.dataset.mv.split('|'); return moveWatch(s, to); }
  if (t.dataset.ver) { verTap = (Date.now() - verAt < 1500 ? verTap : 0) + 1; verAt = Date.now(); if (verTap >= 7) { verTap = 0; try { const on = !isDev(); localStorage.setItem('dv_dev', on ? '1' : '0'); setStatus(on ? '개발자 보기 켜짐' : '개발자 보기 꺼짐'); setTimeout(() => setStatus(''), 2500); } catch (e) { } render(); } return; }
  if (t.dataset.cmp) { CMP.other = t.dataset.cmp; return render(); } if (t.dataset.cmpr) { CMP.rng = +t.dataset.cmpr; return render(); }
  if (t.dataset.pexp) { const [k, d] = t.dataset.pexp.split('|'); POS_SEL[k] = d; return render(); } if (t.dataset.ptab) { const [k, d] = t.dataset.ptab.split('|'); OPT_TAB[k] = d; return render(); } if (t.dataset.pzoom) { const [k, d] = t.dataset.pzoom.split('|'); OPT_ZOOM[k] = d; return render(); }
  if (t.dataset.tla) { const l = (S.tla ||= []), k = t.dataset.tla, i = l.indexOf(k); if (i >= 0) { l.splice(i, 1); } else { l.push(k); delete (S.tlSeen ||= {})[k]; if ('Notification' in window && Notification.permission === 'default') await Notification.requestPermission(); } save(); checkTL(); return render(); }
  if (t.dataset.rfdel) { if (!confirm('이 기록을 삭제할까요?')) return; S.refs = (S.refs || []).filter(r => String(r.id) !== t.dataset.rfdel); save(); return render(); }
  if (t.dataset.aldel) { if (!confirm('이 알림을 삭제할까요?')) return; S.alerts = (S.alerts || []).filter(a => String(a.id) !== t.dataset.aldel); save(); return render(); }
  if (t.id === 'alAdd') {
    const px = num($('#alPx').value); if (!(px > 0)) return alert('목표가를 입력하세요.'); (S.alerts ||= []).push({ id: Date.now(), sym: curSym, dir: $('#alDir').value, price: px, on: true }); save();
    if ('Notification' in window && Notification.permission === 'default') await Notification.requestPermission(); return render();
  }
  if (t.id === 'btnUpd' || t.id === 'btnHard') {   // 앱 업데이트 확인/강제 새로고침
    const hard = t.id === 'btnHard'; setStatus('업데이트 확인 중…');
    try { if (hard) { for (const k of await caches.keys()) await caches.delete(k); for (const r of await navigator.serviceWorker.getRegistrations()) await r.unregister(); setStatus('캐시를 비우고 새로 불러옵니다…'); setTimeout(() => location.reload(), 500); return; }
      const j = await jget('version.json?t=' + Date.now(), 6000, { cache: 'no-store' }); if (APP_V && j.v !== APP_V) { setStatus('새 버전으로 업데이트 중…'); setTimeout(() => location.reload(), 500); } else { setStatus('이미 최신 버전입니다 (' + j.v + ')'); setTimeout(() => setStatus(''), 3000); } }
    catch (e) { setStatus('업데이트 확인 실패: 네트워크를 확인하세요'); } return;
  }
  if (t.dataset.trade) return tradeSheet(t.dataset.trade); if (t.dataset.mytrade) { const [ts, sd] = t.dataset.mytrade.split('|'); return tradeForm(ts, sd); } if (t.dataset.jdel) { if (!confirm('이 거래 기록을 삭제할까요? (보유 수량·평단은 되돌려지지 않습니다)')) return; S.journal = S.journal.filter(j => j.id != t.dataset.jdel); save(); return render(); } if (t.dataset.opensym) { closeModal(true); return go('stock', t.dataset.opensym); }
  const id = t.id; if (!id) return; const w = S.watch.find(x => x.sym === curSym);
  const A = {
    btnRefresh: () => refresh(true), btnNow: () => refresh(true), btRun: () => runBacktest(),
    fetchOne: async () => { setStatus('수집 중…'); const r = await syncLive([curSym]); setStatus(r.fails.length ? '수집 실패: 프록시/네트워크 확인 또는 CSV 사용' : ''); recompute(); render(); },
    csvGo: () => { const d = [], c = []; for (const ln of $('#csvIn').value.split(/\r?\n/)) { const m = ln.trim().split(/[,\t;]/); if (m.length < 2) continue; const v = num(m[m.length > 5 ? 4 : 1]), dm = /^(\d{4})-(\d{1,2})-(\d{1,2})(?!\d)/.exec(m[0].replace(/[./]/g, '-')); if (dm && v != null) { d.push(`${dm[1]}-${dm[2].padStart(2, '0')}-${dm[3].padStart(2, '0')}`); c.push(v); } } if (d.length > 1 && d[0] > d.at(-1)) { d.reverse(); c.reverse(); } if (d.length < 300) return alert('유효한 행이 300개 이상 필요합니다(날짜,종가).'); putPX(curSym, { d, c, t: Date.now() }); recompute(); render(); },
    addSym: () => openAddModal(),
    delSym: () => removeWatch(curSym), editWatch: () => { watchEdit = !watchEdit; render(); },
    sSave: () => { w.lev = +$('#sLev').value; w.beta = num($('#sBeta').value) ?? 1; w.type = $('#sType').value; save(); recompute(); render(); },
    addHold: () => tradeForm(null, 'buy'), tSave: saveTrade,
    hSave: () => { const s = cleanSym($('#hSym').value.trim()), q = num($('#hQty').value), a = num($('#hAvg').value); const bad = symProblem($('#hSym').value); if (bad) return alert(bad); if (!(q > 0) || !(a > 0)) return alert('수량·평단을 확인하세요.'); const h = S.holdings.find(x => x.sym === s); h ? (h.qty = q, h.avg = a) : S.holdings.push({ sym: s, qty: q, avg: a }); if (!S.watch.find(x => x.sym === s)) S.watch.push({ sym: s, lev: 1, type: 'stock', beta: 1 }); save(); closeModal(); recompute(); render(); refresh(false); },
    hDel: () => { if (!confirm('이 보유 기록을 삭제할까요?')) return; S.holdings = S.holdings.filter(x => x.sym !== $('#hSym').value); save(); closeModal(); render(); },
    editCash: () => openModal(`<h2>현금(USD)</h2><label class="f">보유 현금<input id="cashIn" inputmode="decimal" value="${S.cash || ''}"></label><div class="row"><button class="btn pri" id="cashSave">저장</button><button class="btn" data-close>취소</button></div>`),
    cashSave: () => { const v = num($('#cashIn').value || '0'); if (v == null || v < 0) return alert('현금은 0 이상의 숫자로 입력하세요.'); S.cash = v; save(); closeModal(); render(); },
    cSave: async () => { const s = S.settings, f = ['cCash', 'cRes', 'cT1', 'cT2', 'cT3', 'cMaxP', 'cMaxL'].map(id => num($('#' + id).value)); if (f.some(v => v == null || v < 0 || v > 100)) return alert('비중은 0~100 사이의 숫자로 입력하세요.'); [s.cashTarget, s.reserve] = f; s.tranche = f.slice(2, 5); [s.maxPos, s.maxLev] = f.slice(5); s.theme = $('#cTheme').value; s.notify = $('#oNotify').checked; if (s.notify && 'Notification' in window && Notification.permission === 'default') await Notification.requestPermission(); applyTheme(); save(); recompute(); setStatus('저장되었습니다'); setTimeout(() => setStatus(''), 1500); render(); },
    cReset: () => { if (confirm('기준을 기본값으로 되돌릴까요?')) { S.settings = DEF().settings; applyTheme(); save(); render(); } },
    rfAdd: addRef, rfImp: importRefs,
    krwTog: () => { S.settings.krw = !S.settings.krw; save(); render(); },
    bkExp: () => exportBackup(), bkImp: () => { $('#bkFile').value = ''; $('#bkFile').click(); },
    pwaInstall: async () => { const p = window.__pwa; if (p) { p.prompt(); await p.userChoice; window.__pwa = null; render(); } }
  }; A[id]?.();
});
document.addEventListener('change', e => {
  const i = e.target.id;
  if (i === 'oAuto') { S.settings.auto = e.target.checked; save(); render(); }
  else if (i === 'bkFile') { const f = e.target.files[0]; if (!f) return; if (f.size > 5e6) return alert('백업 파일이 너무 큽니다.'); f.text().then(async x => { try { let j = JSON.parse(x); if (j && j.enc === 1) { const pw = prompt('백업 암호를 입력하세요'); if (!pw) return; try { j = await bkOpen(j, pw); } catch (e2) { return alert('암호가 맞지 않거나 파일이 손상되었습니다.'); } } if (!j.settings || !j.watch) throw 0; if (!confirm('현재 기록을 이 백업으로 교체할까요?')) return; S = restoreBackup(j); save(); applyTheme(); recompute(); render(); refresh(false); } catch (er) { alert('올바른 백업 파일이 아닙니다.'); } }); }
});
document.addEventListener('input', e => { if (e.target.id === 'qSym') qSearch(e.target.value); });
document.addEventListener('keydown', e => { if ((e.key === 'Enter' || e.key === ' ') && e.target.matches && e.target.matches('[data-dt]:not(button):not(a)')) { e.preventDefault(); return openDetail(e.target.dataset.dt); } if (e.key === 'Escape' && !e.isComposing && !$('#modal').hidden) closeModal(); if (e.key === 'Enter' && !e.isComposing && e.target.closest('#modal') && e.target.tagName === 'INPUT') $('#modal .btn.pri')?.click(); });
window.addEventListener('hashchange', () => { const h = location.hash.slice(1).split('/'); if (VIEWS.some(v => v[0] === h[0]) && (h[0] !== view || (h[1] && h[1] !== curSym))) { view = h[0]; if (h[1]) curSym = h[1]; render(); } });
window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); window.__pwa = e; if (view === 'set') render(); });
let rz; window.addEventListener('resize', () => { clearTimeout(rz); rz = setTimeout(() => { const a = document.activeElement; if (view === 'stock' && !(a && ['INPUT', 'TEXTAREA', 'SELECT'].includes(a.tagName)) && $('#modal').hidden) render(); }, 150); });
document.addEventListener('visibilitychange', () => { if (!document.hidden) { tickN = 0; tick(); checkUpdate(); extTick(true); } });
window.addEventListener('online', () => refresh(false)); window.addEventListener('focus', () => { if (freshness().k !== 'ok') refreshLight(); });
// 당겨서 새로고침(모바일)
// 종목 탭: 좌우로 밀면 이웃 종목(맨 앞은 「전체」)으로 넘어간다. 차트·표·옆으로 스크롤되는 영역에서 시작한 밀기는 무시
(() => {
  let sx = 0, sy = 0, st = 0, ok = false;
  const hs = el => { for (let n = el; n && n !== document.body; n = n.parentElement) { if (n.tagName === 'CANVAS' || n.tagName === 'INPUT' || n.tagName === 'TEXTAREA' || n.tagName === 'SELECT' || n.dataset?.drag) return true; if (n.scrollWidth > n.clientWidth + 2 && /auto|scroll/.test(getComputedStyle(n).overflowX)) return true; } return false; };
  addEventListener('touchstart', e => { ok = view === 'stock' && !watchEdit && e.touches.length === 1 && !document.querySelector('.modal:not([hidden])') && !hs(e.target); if (ok) { sx = e.touches[0].clientX; sy = e.touches[0].clientY; st = Date.now(); } }, { passive: true });
  addEventListener('touchend', e => {
    if (!ok) return; ok = false; const t = e.changedTouches[0], dx = t.clientX - sx, dy = t.clientY - sy;
    if (Math.abs(dx) < 70 || Math.abs(dy) > Math.abs(dx) * .5 || Date.now() - st > 700) return;
    const order = [ALL, ...S.watch.map(w => w.sym)], k = order.indexOf(curSym), n = order[k + (dx < 0 ? 1 : -1)]; if (n == null) return;
    curSym = n; hover = null; render(); window.scrollTo(0, 0);
  }, { passive: true });
})();
(() => { let y0 = null, d = 0; const ptr = $('#ptr'); addEventListener('touchstart', e => { y0 = e.touches.length === 1 && scrollY <= 0 && $('#modal').hidden && !e.target.closest('canvas,input,textarea,select,[data-drag]') ? e.touches[0].clientY : null; d = 0; }, { passive: true }); addEventListener('touchmove', e => { if (y0 != null && e.touches.length > 1) { y0 = null; ptr.classList.remove('on'); } if (y0 == null) return; d = e.touches[0].clientY - y0; ptr.classList.toggle('on', d > 60); ptr.textContent = d > 110 ? '↑ 놓으면 새로고침' : '↓ 당겨서 새로고침'; }, { passive: true }); addEventListener('touchend', () => { if (y0 != null && d > 110) refresh(true); ptr.classList.remove('on'); y0 = null; }); })();

/* ───────── 시작 ───────── */
(async function init() {
  if (window.top !== window.self) { document.body.textContent = '다른 페이지 안에서는 열 수 없습니다.'; return; }   // 클릭 가로채기 방지(정적 호스팅이라 응답 헤더를 정할 수 없음)
  applyTheme();
  const h = location.hash.slice(1).split('/'); if (VIEWS.some(v => v[0] === h[0])) { view = h[0]; if (h[1]) curSym = h[1]; }
  render();
  try { const keys = (await IDB.keys()) || []; await Promise.all(keys.map(async k => { const v = await IDB.get(k); if (!v) return; if (String(k).startsWith('px:')) PX[k.slice(3)] = v; else if (k === 'man') MAN = v; else if (k === 'fund') FUND = v; else if (k === 'bt') RES = v; else if (k === 'tr') TR = v; else if (k === 'cnn') CNN = v; else if (k === 'ext') EXT = v; else if (k === 'cal') CAL = v; else if (k === 'mac') MAC = v; else if (k === 'news' && v && typeof v === 'object') Object.assign(NEWS, v); })); } catch (e) { }
  try { LIVE_URL = okProxy((await jget('data/live.json?t=' + Date.now(), 4000, { cache: 'no-store' })).live); } catch (e) { }
  recompute(); render();                         // 저장된 마지막 데이터로 즉시 표시(오프라인에서도 동작)
  await refresh(false);                           // 이어서 최신화
  checkUpdate(); setInterval(checkUpdate, 5 * 6e4); setInterval(tick, 60000); setInterval(liveTick, 5000); setInterval(extTick, 5000); setInterval(intraTick, 10000); extTick(true); document.addEventListener('visibilitychange', () => { if (!document.hidden) { liveTick(); extTick(true); intraTick(true); } }); setInterval(renderFresh, 15000);
  if ('serviceWorker' in navigator && /^https?:/.test(location.protocol)) navigator.serviceWorker.register('sw.js').catch(() => { });
})();
