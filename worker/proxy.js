// Cloudflare Worker 시세 프록시 — 앱이 장중 시세·종목 검색·재무 원자료를 받는 곳.
// 배포: cd worker && npx wrangler deploy  (주소는 data/live.json 과 index.html 의 CSP connect-src 에 같이 적는다)
// 엔드포인트: /api/batch · /api/ext · /api/news(뉴스 선별, news.js) · /api/chart · /api/search · /api/fund  (모두 GET, 야후 공개 시세만 중계, 비밀 키 없음)
// Origin 확인은 다른 웹페이지가 가져다 쓰는 것을 막을 뿐 인증이 아니다(직접 요청은 헤더를 흉내 낼 수 있음) → 접속 IP 당 속도 제한을 함께 둔다.
import { parseRss, pickNews, pickOfficial, relevance, withDomainSource } from './news.js';
const HOSTS = ['query1.finance.yahoo.com', 'query2.finance.yahoo.com'];
const UA = { 'user-agent': 'puddle-trader/1.0 (personal research)' };
const SYM = /^(?!\.)(?=.*[A-Z0-9])(?!.*\.\.)[A-Z0-9.^=-]{1,15}$/;   // 점만 있는 값·'..' 는 상위 경로로 해석될 수 있어 거부
const RANGES = ['1d', '5d', '1mo', '3mo', '6mo', '1y', '2y', '5y', '10y', 'max'];
const INTERVALS = ['1d', '1h', '30m', '15m'];
// 야후 일봉 시각 → 거래일. 환율(=X)은 서머타임 때 전날 23시(UTC)로 찍히고 주말에는 현재가 조각이 붙는다 → 2시간을 더하고 토·일은 직전 금요일
const barDay = (sym, t) => { if (!sym.endsWith('=X')) return new Date(t * 1000).toISOString().slice(0, 10); const d = new Date((t + 7200) * 1000); while (d.getUTCDay() === 0 || d.getUTCDay() === 6) d.setTime(d.getTime() - 864e5); return d.toISOString().slice(0, 10); };
// 한글 검색: 네이버 증권 자동완성(공개) → 한국·미국 종목만, 야후 심볼 형식으로
const KR_ETF = /^(KODEX|TIGER|RISE|ACE|SOL|PLUS|KBSTAR|HANARO|ARIRANG|KOSEF|TIMEFOLIO|KIWOOM|WON|1Q|BNK|FOCUS|히어로즈|마이티|파워) /;
const naverItems = list => list.map(x => {
  const kr = x.nationCode === 'KOR' && (x.typeCode === 'KOSPI' || x.typeCode === 'KOSDAQ'), us = x.nationCode === 'USA';
  if (!x.code || (!kr && !us)) return null;
  const sym = kr ? x.code + (x.typeCode === 'KOSDAQ' ? '.KQ' : '.KS') : String(x.code).replace(/\./g, '-');
  if (!SYM.test(sym)) return null;
  return { sym, name: String(x.name || '').slice(0, 60), type: /\/etf\//i.test(x.url || '') || KR_ETF.test(x.name || '') ? 'etf' : 'stock', ex: String(x.typeName || '').slice(0, 20) };
}).filter(Boolean).slice(0, 8);
// 네이버 실시간 시세의 장외(NXT) 값 → {p, t, s:'pre'|'post', reg}. 정규장 값 대비 등락은 앱이 KRX 종가로 계산한다
function krExtQuote(x) {
  const o = x && x.overMarketPriceInfo; if (!o) return null;
  const p = +String(o.overPrice || '').replace(/,/g, ''), t = Math.floor(Date.parse(o.localTradedAt) / 1000), s = o.tradingSessionType === 'PRE_MARKET' ? 'pre' : o.tradingSessionType === 'AFTER_MARKET' ? 'post' : null;
  return p > 0 && t > 0 && s ? { p, t, s, reg: p } : null;
}
// 미국 야간거래(데이마켓, 미 동부 20:00~04:00 일~금 새벽) — 네이버 공개 시세의 OVERNIGHT 값
function usNight(ms) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', weekday: 'short', hour: '2-digit', hour12: false }).formatToParts(new Date(ms)).map(x => [x.type, x.value])), h = +p.hour % 24;
  return (h >= 20 && !['Fri', 'Sat'].includes(p.weekday)) || (h < 4 && !['Sat', 'Sun'].includes(p.weekday));
}
// 네이버 코드는 거래소에 따라 접미사가 다르다(.O 나스닥, .K 아멕스·아카, 없음 뉴욕) → 후보를 한 번에 묻고 있는 것만 받는다
async function nightQuotes(syms) {
  const out = {};
  for (let i = 0; i < syms.length; i += 10) {
    const part = syms.slice(i, i + 10), codes = part.flatMap(s => [s, s + '.O', s + '.K']);
    try {
      const r = await fetch(`https://polling.finance.naver.com/api/realtime/worldstock/stock/${codes.map(encodeURIComponent).join(',')}`, { headers: UA, cf: { cacheTtl: 20, cacheEverything: true } });
      if (!r.ok) break;
      for (const x of (await r.json()).datas || []) {
        const o = x.overMarketPriceInfo; if (!o || o.tradingSessionType !== 'OVERNIGHT' || !part.includes(x.symbolCode)) continue;
        const num = v => +String(v || '').replace(/,/g, ''), p = num(o.overPrice), reg = num(x.closePrice), t = Math.floor(Date.parse(o.localTradedAt) / 1000);
        if (p > 0 && reg > 0 && t > 0) out[x.symbolCode] = { p, t, s: 'night', reg };
      }
    } catch (e) { break; }
  }
  return out;
}
// 5분봉에서 마지막 체결 → 정규장 밖(미 동부 09:30 전·16:00 후)이고 정규장 마지막 값보다 새로우면 장외 가격
const ET = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hour: '2-digit', minute: '2-digit', hour12: false });
function extQuote(res) {
  const m = res.meta || {}, ts = res.timestamp || [], c = res.indicators.quote[0].close || [];
  for (let i = ts.length - 1; i >= 0; i--) {
    if (!(c[i] > 0)) continue;
    const [h, mi] = ET.format(new Date(ts[i] * 1000)).split(':').map(Number), min = (h % 24) * 60 + mi, s = min < 570 ? 'pre' : min >= 780 && ts[i] >= m.regularMarketTime ? 'post' : null;
    if (!s || !(m.regularMarketPrice > 0) || ts[i] < m.regularMarketTime) return null;
    return { p: +c[i].toFixed(4), t: ts[i], s, reg: m.regularMarketPrice };
  }
  return null;
}
const okOrigin = (o, env) => !!o && (o === (env && env.APP_ORIGIN) || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(o));

// 운영 기록(Workers Logs): 검색어·종목 목록 같은 요청 내용은 남기지 않는다
const log = (event, data) => console.log(JSON.stringify({ event, ...data }));
const SEC_HEADERS = { 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer', 'strict-transport-security': 'max-age=31536000', 'content-security-policy': "default-src 'none'; frame-ancestors 'none'" };

export default {
  async fetch(req, env) {
    try {
      const res = await handle(req, env);
      if (res.status >= 429) log('response', { path: new URL(req.url).pathname, status: res.status });
      return res;
    } catch (e) {
      log('error', { path: new URL(req.url).pathname, message: String(e && e.message || e).slice(0, 200) });
      return new Response('{"error":"internal"}', { status: 500, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...SEC_HEADERS } });   // 내부 정보는 밖에 보이지 않는다
    }
  }
};

async function handle(req, env) {
    const u = new URL(req.url), origin = req.headers.get('origin') || '', allowed = okOrigin(origin, env);
    const H = { 'content-type': 'application/json; charset=utf-8', ...SEC_HEADERS, vary: 'origin', ...(allowed ? { 'access-control-allow-origin': origin, 'access-control-allow-methods': 'GET' } : {}) };
    const reply = (body, status = 200, maxAge = 0) => new Response(typeof body === 'string' ? body : JSON.stringify(body), { status, headers: { ...H, 'cache-control': maxAge ? 'public, max-age=' + maxAge : 'no-store' } });
    if (!['/api/batch', '/api/intra', '/api/ext', '/api/news', '/api/chart', '/api/search', '/api/fund', '/api/track', '/api/tracked', '/api/tr'].includes(u.pathname)) return u.pathname === '/' ? reply({ ok: true }) : reply({ error: 'not found' }, 404);
    if (!allowed) return reply({ error: 'forbidden' }, 403);   // 앱 주소·로컬 개발만 허용
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: H });
    if (req.method !== 'GET') return reply({ error: 'method not allowed' }, 405);
    if (env.RL) {   // 접속 IP 당 1분 요청 수 제한(Cloudflare 위치별 근사치). 앱의 정상 사용(장중 분당 약 10회, 전체 새로고침 약 50회)보다 넉넉하게
      const { success } = await env.RL.limit({ key: req.headers.get('cf-connecting-ip') || 'x' });
      if (!success) return reply({ error: 'too many requests' }, 429);
    }
    if (u.pathname === '/api/tr') {   // 뉴스 제목 영→한 번역(Cloudflare Workers AI 무료 한도 안, 같은 제목은 하루 동안 캐시). 제목 최대 8개·각 200자
      if (!env.AI) return reply({ error: 'unavailable' }, 503);
      const qs = u.searchParams.getAll('q').slice(0, 8).map(s => s.slice(0, 200).trim()).filter(Boolean); if (!qs.length) return reply({ items: [] });
      const out = await Promise.all(qs.map(async s => {
        const key = new Request('https://tr.cache.invalid/' + encodeURIComponent(s)), hit = await caches.default.match(key); if (hit) return hit.text();
        try { const r = await env.AI.run('@cf/meta/m2m100-1.2b', { text: s, source_lang: 'english', target_lang: 'korean' }), v = String(r && r.translated_text || '').slice(0, 300); if (v) await caches.default.put(key, new Response(v, { headers: { 'cache-control': 'max-age=86400' } })); return v; } catch (e) { return ''; }
      }));
      return reply({ items: out }, 200, 3600);
    }
    if (u.pathname === '/api/track' || u.pathname === '/api/tracked') {   // 사용자가 추가한 미국 종목을 옵션·수급 수집 대상으로 등록(KV, 30일 뒤 자동 만료) / 수집기가 목록을 읽음
      if (!env.TRACK) return reply({ error: 'unavailable' }, 503);
      if (u.pathname === '/api/tracked') { const l = await env.TRACK.list({ prefix: 't:', limit: 60 }); return reply({ items: l.keys.map(k => k.name.slice(2)) }); }
      const s = (u.searchParams.get('s') || '').toUpperCase();
      if (!/^[A-Z]{1,5}(-[A-Z])?$/.test(s)) return reply({ error: 'bad symbol' }, 400);   // 미국 보통주·ETF 형태만(지수·환율·한국 종목 제외)
      if (!(await env.TRACK.get('t:' + s))) { const l = await env.TRACK.list({ prefix: 't:', limit: 60 }); if (l.keys.length >= 40) return reply({ error: 'full' }, 429); }   // 등록 종목은 최대 40개
      await env.TRACK.put('t:' + s, String(Date.now()), { expirationTtl: 30 * 86400 });
      return reply({ ok: true });
    }
    if (u.pathname === '/api/batch') {   // 여러 종목 최근 일봉(장중 잠정 포함)을 한 번에 — 앱이 장중에 주기적으로 호출
      const syms = (u.searchParams.get('s') || '').toUpperCase().split(',').map(s => s.trim()).filter(Boolean).slice(0, 30), rng = u.searchParams.get('range') || '5d';
      if (!syms.length || !syms.every(s => SYM.test(s)) || !RANGES.includes(rng)) return reply({ error: 'bad request' }, 400);
      const one = async s => {
        for (const h of HOSTS) {
          try {
            const r = await fetch(`https://${h}/v8/finance/chart/${encodeURIComponent(s)}?range=${rng}&interval=1d`, { headers: UA, cf: { cacheTtl: 5, cacheEverything: true } });
            if (!r.ok) continue; const res = (await r.json()).chart.result[0], d = [], c = [];
            res.timestamp.forEach((t, i) => { const v = res.indicators.quote[0].close[i]; if (v != null) { const day = barDay(s, t); if (d[d.length - 1] === day) c[c.length - 1] = +v.toFixed(4); else { d.push(day); c.push(+v.toFixed(4)); } } });
            return [s, { d, c, mt: res.meta && res.meta.regularMarketTime }];
          } catch (e) { /* 다음 호스트 */ }
        }
        return [s, null];
      };
      return reply(Object.fromEntries((await Promise.all(syms.map(one))).filter(x => x[1])), 200, 5);
    }
    if (u.pathname === '/api/intra') {   // 오늘(없으면 직전 거래일) 정규장 5분봉 종가 — 종목 「전체」 화면의 당일 추이선용
      const syms = (u.searchParams.get('s') || '').toUpperCase().split(',').map(s => s.trim()).filter(Boolean).slice(0, 30);
      if (!syms.length || !syms.every(s => SYM.test(s))) return reply({ error: 'bad request' }, 400);
      const one = async s => {
        for (const h of HOSTS) {
          try {
            const r = await fetch(`https://${h}/v8/finance/chart/${encodeURIComponent(s)}?range=1d&interval=5m`, { headers: UA, cf: { cacheTtl: 20, cacheEverything: true } });
            if (!r.ok) continue; const res = (await r.json()).chart.result[0], q = res.indicators.quote[0].close, c = [];
            (res.timestamp || []).forEach((t, i) => { if (q[i] != null) c.push(+q[i].toFixed(4)); });
            if (c.length < 2) continue;
            return [s, { c, pc: res.meta && res.meta.chartPreviousClose, t: res.meta && res.meta.regularMarketTime }];
          } catch (e) { /* 다음 호스트 */ }
        }
        return null;
      };
      return reply(Object.fromEntries((await Promise.all(syms.map(one))).filter(Boolean)), 200, 20);
    }
    if (u.pathname === '/api/ext') {   // 미국 종목의 프리장·애프터장 마지막 체결가(야후 5분봉)
      const syms = (u.searchParams.get('s') || '').toUpperCase().split(',').map(s => s.trim()).filter(Boolean).slice(0, 30);
      if (!syms.length || !syms.every(s => SYM.test(s))) return reply({ error: 'bad request' }, 400);
      const one = async s => {
        if (/\.K[SQ]$/.test(s)) {   // 한국 종목: 대체거래소(NXT) 프리·애프터마켓 값(네이버 공개 시세)
          try {
            const r = await fetch(`https://polling.finance.naver.com/api/realtime/domestic/stock/${s.slice(0, -3)}`, { headers: UA, cf: { cacheTtl: 8, cacheEverything: true } });
            if (!r.ok) return null;
            return [s, krExtQuote(((await r.json()).datas || [])[0])];
          } catch (e) { return null; }
        }
        for (const h of HOSTS) {
          try {
            const r = await fetch(`https://${h}/v8/finance/chart/${encodeURIComponent(s)}?period1=${Math.floor(Date.now() / 1000) - 5 * 86400}&period2=${Math.floor(Date.now() / 1000) + 60}&interval=5m&includePrePost=true`, { headers: UA, cf: { cacheTtl: 8, cacheEverything: true } });
            if (!r.ok) continue;
            return [s, extQuote((await r.json()).chart.result[0])];
          } catch (e) { /* 다음 호스트 */ }
        }
        return null;
      };
      const out = Object.fromEntries((await Promise.all(syms.map(one))).filter(Boolean));
      if (usNight(Date.now())) Object.assign(out, await nightQuotes(syms.filter(s => !/\.K[SQ]$/.test(s))));
      return reply(out, 200, 8);
    }
    if (u.pathname === '/api/news') {   // 주요 뉴스: 믿을 만한 매체의 중요한 기사만(선별 규칙은 news.js). 제목·출처·링크는 원문 그대로
      // 모으는 데 여러 초가 걸리므로 성공한 결과는 5분 동안 그대로 다시 준다
      const ck = new Request('https://news.cache.invalid/' + encodeURIComponent(u.search)), edge = globalThis.caches && caches.default, hit = edge && await edge.match(ck);
      if (hit) return reply(await hit.text(), 200, 300);
      const done = async body => { if (edge) await edge.put(ck, new Response(JSON.stringify(body), { headers: { 'cache-control': 'max-age=300' } })); return reply(body, 200, 300); };
      const now = Math.floor(Date.now() / 1000), rss = async (url, ttl) => { for (let i = 0; ; i++) { const r = await fetch(url, { headers: UA, cf: { cacheTtl: ttl, cacheEverything: true }, signal: AbortSignal.timeout(6000) }); if (r.ok) return parseRss(await r.text()); if (i || ![429, 500, 502, 503].includes(r.status)) throw new Error(r.status); await new Promise(f => setTimeout(f, 700)); } };   // 일시 오류(제한·과부하)는 한 번만 다시 시도하고, 그래도 안 되면 포기(접근 제한을 우회하지 않는다)
      const gn = (q, ko) => rss(`https://news.google.com/rss/search?q=${encodeURIComponent(q)}&hl=${ko ? 'ko&gl=KR&ceid=KR:ko' : 'en-US&gl=US&ceid=US:en'}`, 600);
      const krFeeds = async () => { const r = await Promise.allSettled([['https://www.yna.co.kr/rss/economy.xml', '연합뉴스'], ['https://www.mk.co.kr/rss/50200011/', '매일경제']].map(async ([f, src]) => (await rss(f, 600)).map(x => ({ ...x, src })))); const a = r.filter(x => x.status === 'fulfilled').flatMap(x => x.value); return a.length ? a : null; };   // 구글 뉴스가 막히면 연합뉴스·매일경제 경제 기사 목록에서 고른다
      if (u.searchParams.get('m')) {   // 시장 전체: 미국·한국 시장 기사 + 연준 공식 발표
        const [us, kr, fed] = await Promise.allSettled([gn('Wall Street stocks OR "Federal Reserve" OR "Treasury yields" when:1d', false), gn('코스피 OR 증시 when:1d', true).catch(async () => { const a = await krFeeds(); if (!a) throw new Error('kr'); return a.filter(x => /코스피|코스닥|증시/.test(x.title)); }), rss('https://www.federalreserve.gov/feeds/press_all.xml', 1800)]);
        if (us.status !== 'fulfilled' && kr.status !== 'fulfilled' && fed.status !== 'fulfilled') return reply({ error: 'upstream', code: [us, kr, fed].map(r => r.status === 'fulfilled' ? 'ok' : String(r.reason && r.reason.message || r.reason).slice(0, 20)).join(',') }, 502);
        const ok = r => r.status === 'fulfilled' ? r.value : null;
        let usItems = ok(us); if (!usItems) { try { usItems = withDomainSource(await rss('https://feeds.finance.yahoo.com/rss/2.0/headline?s=%5EGSPC,%5EIXIC&region=US&lang=en-US', 600)); } catch (e) { /* 미국 시장 기사 없음으로 표시 */ } }   // 구글 뉴스가 막히면 야후 지수 헤드라인
        return done({ us: usItems && pickNews(usItems, { ko: false, now, maxAgeH: 30, limit: 4 }), kr: ok(kr) && pickNews(ok(kr), { ko: true, now, maxAgeH: 30, limit: 4 }), fed: ok(fed) && pickOfficial(ok(fed), now), at: now });
      }
      const sym = (u.searchParams.get('s') || '').toUpperCase(), name = (u.searchParams.get('n') || '').replace(/[^\p{L}\p{N} .&'+-]/gu, '').trim().slice(0, 30), etf = u.searchParams.get('t') === 'etf', ko = /\.K[SQ]$/.test(sym);
      if (!SYM.test(sym)) return reply({ error: 'bad request' }, 400);
      let nm = name;
      if (!ko && !nm) {   // 미국 종목은 회사 이름을 한 번 찾아 기사 선별에 쓴다(없으면 티커만)
        try { const r = await fetch(`https://${HOSTS[0]}/v1/finance/search?q=${encodeURIComponent(sym)}&quotesCount=3&newsCount=0`, { headers: UA, cf: { cacheTtl: 86400, cacheEverything: true } }); if (r.ok) { const q = ((await r.json()).quotes || []).find(x => x.symbol === sym); nm = String((q && (q.shortname || q.longname)) || '').slice(0, 40); } } catch (e) { /* 티커만 */ }
      }
      const rel = relevance(sym, nm, ko); if (!rel) return reply({ items: [], at: now }, 200, 300);
      const first = nm.split(/\s+/)[0], q = ko ? `${nm} when:3d` : `(${sym.split(/[-.^=]/)[0]}${first && first.length >= 4 ? ' OR ' + first : ''}) ${etf ? 'ETF' : 'stock'} when:3d`;
      let items, via = 'g'; try { items = await gn(q, ko); } catch (e) { items = null; }
      if (!items && ko) { items = await krFeeds(); via = 'k'; }
      if (!items && !ko) { try { items = withDomainSource(await rss(`https://feeds.finance.yahoo.com/rss/2.0/headline?s=${encodeURIComponent(sym)}&region=US&lang=en-US`, 600)); via = 'y'; } catch (e) { items = null; } }   // 구글 뉴스가 막히면 야후 종목 헤드라인(매체 주소 목록 안의 것만)
      if (!items) return reply({ error: 'upstream' }, 502);
      let got = pickNews(items, { ko, now, maxAgeH: 96, limit: 5, rel, loose: true });
      if (got.length < 3 && !ko && via === 'g') { try { const y = withDomainSource(await rss(`https://feeds.finance.yahoo.com/rss/2.0/headline?s=${encodeURIComponent(sym)}&region=US&lang=en-US`, 600)); got = pickNews(items.concat(y), { ko, now, maxAgeH: 96, limit: 5, rel, loose: true }); } catch (e) { /* 구글 결과만 */ } }   // 기사가 적으면 야후 종목 헤드라인을 보탠다
      if (got.length < 3) got = pickNews(items, { ko, now, maxAgeH: 168, limit: 5, rel, loose: true });   // 3개 미만이면 최근 7일까지 넓혀 기본 3~5개를 채운다
      return done({ items: got, at: now, via });
    }
    if (u.pathname === '/api/search') {   // 종목 검색(이름·티커) — 야후 검색 결과에서 주식·ETF만
      const q = (u.searchParams.get('q') || '').trim().slice(0, 40);
      if (!q) return reply({ items: [] });
      if (/[ㄱ-ㅎ가-힣]/.test(q)) {   // 야후 검색은 한글을 찾지 못한다
        try {
          const r = await fetch(`https://ac.stock.naver.com/ac?q=${encodeURIComponent(q)}&target=stock%2Cetf%2Cindex`, { headers: UA, cf: { cacheTtl: 300, cacheEverything: true } });
          if (r.ok) return reply({ items: naverItems((await r.json()).items || []) }, 200, 300);
        } catch (e) { /* 아래 오류 응답 */ }
        return reply({ items: [], error: 'upstream' }, 502);
      }
      for (const h of HOSTS) {
        try {
          const r = await fetch(`https://${h}/v1/finance/search?q=${encodeURIComponent(q)}&quotesCount=8&newsCount=0&lang=ko-KR`, { headers: UA, cf: { cacheTtl: 300, cacheEverything: true } });
          if (!r.ok) continue;
          const items = ((await r.json()).quotes || []).filter(x => x.symbol && ['EQUITY', 'ETF'].includes(x.quoteType)).slice(0, 8).map(x => ({ sym: x.symbol, name: x.shortname || x.longname || '', type: x.quoteType === 'ETF' ? 'etf' : 'stock', ex: x.exchDisp || '' }));
          return reply({ items }, 200, 300);
        } catch (e) { /* 다음 호스트 */ }
      }
      return reply({ items: [], error: 'upstream' }, 502);
    }
    if (u.pathname === '/api/fund') {   // 투자지표 원자료(앱 목록 밖 종목용) — data/fund.json 의 raw 와 같은 형식
      const sym = (u.searchParams.get('s') || '').toUpperCase();
      if (!SYM.test(sym)) return reply({ error: 'bad request' }, 400);
      const A = ['TotalRevenue', 'GrossProfit', 'OperatingIncome', 'NetIncome', 'EBITDA', 'StockholdersEquity', 'TotalDebt', 'CashAndCashEquivalents', 'OperatingCashFlow', 'FreeCashFlow', 'CashDividendsPaid', 'BasicAverageShares'].map(x => 'annual' + x),
        T = ['PeRatio', 'ForwardPeRatio', 'PbRatio', 'PsRatio', 'PegRatio', 'EnterprisesValueEBITDARatio', 'MarketCap', 'DilutedEPS'].map(x => 'trailing' + x);
      for (const h of HOSTS) {
        try {
          const r = await fetch(`https://${h}/ws/fundamentals-timeseries/v1/finance/timeseries/${encodeURIComponent(sym)}?symbol=${encodeURIComponent(sym)}&type=${A.concat(T).join(',')}&period1=1400000000&period2=${Math.floor(Date.now() / 1000)}`, { headers: UA, cf: { cacheTtl: 3600, cacheEverything: true } });
          if (!r.ok) continue;
          const a = {}, t = {};
          for (const it of (await r.json()).timeseries.result || []) {
            const k = it.meta.type[0], rows = (it[k] || []).filter(x => x && x.reportedValue && x.reportedValue.raw != null); if (!rows.length) continue;
            if (k.startsWith('annual')) { a[k.slice(6)] = Object.fromEntries(rows.slice(-6).map(x => [x.asOfDate.slice(0, 4), x.reportedValue.raw])); } else t[k.slice(8)] = rows.slice(-24).map(x => [x.asOfDate, +x.reportedValue.raw.toFixed(4)]);
          }
          return reply({ a, t }, 200, 3600);
        } catch (e) { /* 다음 호스트 */ }
      }
      return reply({ error: 'upstream' }, 502);
    }
    const sym = (u.searchParams.get('s') || '').toUpperCase(), rng = u.searchParams.get('range') || '1mo', itv = u.searchParams.get('interval') || '1d';   // /api/chart
    if (!SYM.test(sym) || !RANGES.includes(rng) || !INTERVALS.includes(itv)) return reply({ error: 'bad request' }, 400);
    const q = rng === 'max' ? `period1=0&period2=${Math.floor(Date.now() / 1000) + 86400}&interval=1d` : `range=${rng}&interval=${itv}`;
    for (const h of HOSTS) {
      try {
        const r = await fetch(`https://${h}/v8/finance/chart/${encodeURIComponent(sym)}?${q}`, { headers: UA, cf: { cacheTtl: 60, cacheEverything: true } });
        if (r.ok) return new Response(r.body, { headers: { ...H, 'cache-control': 'public, max-age=60' } });
      } catch (e) { /* 다음 호스트 */ }
    }
    return reply({ error: 'upstream' }, 502);
}
