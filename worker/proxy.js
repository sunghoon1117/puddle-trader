// Cloudflare Worker 시세 프록시 — 앱이 장중 시세·종목 검색·재무 원자료를 받는 곳.
// 배포: cd worker && npx wrangler deploy  (주소는 data/live.json 과 index.html 의 CSP connect-src 에 같이 적는다)
// 엔드포인트: /api/batch · /api/ext · /api/chart · /api/search · /api/fund  (모두 GET, 야후 공개 시세만 중계, 비밀 키 없음)
// Origin 확인은 다른 웹페이지가 가져다 쓰는 것을 막을 뿐 인증이 아니다(직접 요청은 헤더를 흉내 낼 수 있음) → 접속 IP 당 속도 제한을 함께 둔다.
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
    if (!['/api/batch', '/api/ext', '/api/chart', '/api/search', '/api/fund'].includes(u.pathname)) return u.pathname === '/' ? reply({ ok: true }) : reply({ error: 'not found' }, 404);
    if (!allowed) return reply({ error: 'forbidden' }, 403);   // 앱 주소·로컬 개발만 허용
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: H });
    if (req.method !== 'GET') return reply({ error: 'method not allowed' }, 405);
    if (env.RL) {   // 접속 IP 당 1분 요청 수 제한(Cloudflare 위치별 근사치). 앱의 정상 사용(장중 분당 약 10회, 전체 새로고침 약 50회)보다 넉넉하게
      const { success } = await env.RL.limit({ key: req.headers.get('cf-connecting-ip') || 'x' });
      if (!success) return reply({ error: 'too many requests' }, 429);
    }
    if (u.pathname === '/api/batch') {   // 여러 종목 최근 일봉(장중 잠정 포함)을 한 번에 — 앱이 장중에 주기적으로 호출
      const syms = (u.searchParams.get('s') || '').toUpperCase().split(',').map(s => s.trim()).filter(Boolean).slice(0, 30), rng = u.searchParams.get('range') || '5d';
      if (!syms.length || !syms.every(s => SYM.test(s)) || !RANGES.includes(rng)) return reply({ error: 'bad request' }, 400);
      const one = async s => {
        for (const h of HOSTS) {
          try {
            const r = await fetch(`https://${h}/v8/finance/chart/${encodeURIComponent(s)}?range=${rng}&interval=1d`, { headers: UA, cf: { cacheTtl: 10, cacheEverything: true } });
            if (!r.ok) continue; const res = (await r.json()).chart.result[0], d = [], c = [];
            res.timestamp.forEach((t, i) => { const v = res.indicators.quote[0].close[i]; if (v != null) { const day = barDay(s, t); if (d[d.length - 1] === day) c[c.length - 1] = +v.toFixed(4); else { d.push(day); c.push(+v.toFixed(4)); } } });
            return [s, { d, c, mt: res.meta && res.meta.regularMarketTime }];
          } catch (e) { /* 다음 호스트 */ }
        }
        return [s, null];
      };
      return reply(Object.fromEntries((await Promise.all(syms.map(one))).filter(x => x[1])), 200, 10);
    }
    if (u.pathname === '/api/ext') {   // 미국 종목의 프리장·애프터장 마지막 체결가(야후 5분봉)
      const syms = (u.searchParams.get('s') || '').toUpperCase().split(',').map(s => s.trim()).filter(Boolean).slice(0, 30);
      if (!syms.length || !syms.every(s => SYM.test(s))) return reply({ error: 'bad request' }, 400);
      const one = async s => {
        for (const h of HOSTS) {
          try {
            const r = await fetch(`https://${h}/v8/finance/chart/${encodeURIComponent(s)}?range=1d&interval=5m&includePrePost=true`, { headers: UA, cf: { cacheTtl: 20, cacheEverything: true } });
            if (!r.ok) continue;
            return [s, extQuote((await r.json()).chart.result[0])];
          } catch (e) { /* 다음 호스트 */ }
        }
        return null;
      };
      return reply(Object.fromEntries((await Promise.all(syms.map(one))).filter(Boolean)), 200, 20);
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
