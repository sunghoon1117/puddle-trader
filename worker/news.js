// 뉴스 선별 — 구글 뉴스 검색 RSS(공개)와 연준 공식 발표 RSS 에서 "믿을 만한 매체의 중요한 기사"만 고른다.
// 원칙: 제목·출처·링크·시각을 바꾸지 않고 그대로 보여 준다(요약·번역 없음). 점수·신호에는 쓰지 않는 참고 정보.
//  1) 아래 목록의 매체만(통신사·주요 경제지·방송). 투자 블로그·재게시·광고성 매체는 제외
//  2) 전망·추천·'지금 사야 할' 류 의견·홍보성 제목 제외
//  3) 실적·등급·인수·소송·규제·계약·경영진 변동 같은 사건 낱말이 있거나, 서로 다른 매체 둘 이상이 같은 사건을 다룬 것만
//  4) 같은 사건은 하나로 묶고 몇 개 매체가 다뤘는지 함께 보여 준다
export const TRUST_EN = ['reuters', 'bloomberg', 'the wall street journal', 'wsj', 'cnbc', 'associated press', 'ap news', 'barron\'s', 'financial times', 'marketwatch', 'yahoo finance', 'investor\'s business daily', 'cnn', 'cnn business', 'the new york times', 'fortune', 'business insider', 'forbes', 'techcrunch', 'axios', 'the economist', 'bbc', 'npr'];
export const TRUST_KO = ['연합뉴스', '연합뉴스tv', '한국경제', '매일경제', '서울경제', '조선일보', '중앙일보', '동아일보', '한겨레', '경향신문', '머니투데이', '이데일리', '파이낸셜뉴스', '뉴시스', '헤럴드경제', '아시아경제', 'kbs 뉴스', 'kbs news', 'mbc 뉴스', 'sbs 뉴스', 'ytn', '전자신문', '뉴스1', '한국일보', '문화일보'];
const OPINION_EN = /\b(prediction|predicts?|should you|buy now|buy this|best (stocks?|etfs?)|stocks? to (buy|watch|own)|\d+ (stocks?|reasons?|things?|etfs?)|here'?s why i|my (honest )?take|could (soar|double|triple|surge|skyrocket)|will be worth|how much .* worth|is it (too late|a buy|time)|a buy\b|hand over fist|screaming buy|millionaire|retire|sponsored|press release|forecast to grow|market forecast|global .*(report|market) )/i;
const OPINION_KO = /(추천주|오늘의 (운세|종목)|\[포토\]|\[사진\]|\[부고\]|\[인사\]|\[게시판\]|부고|인사\]|운세|광고|협찬|칼럼|사설|오피니언|전망 리포트|종목 찾기|리딩방)/;
const EVENT_EN = /\b(earnings|revenue|profit|loss(es)?|guidance|outlook|downgrad|upgrad|price target|merger|acqui|buyout|takeover|lawsuit|sues?|sued|probe|investigat|indict|subpoena|fined|fines|settle|recall|fda|approv|contract|deal|partnership|ceo|cfo|chair|resign|steps? down|fired|layoffs?|job cuts|buyback|dividend|delay|10-q|10-k|8-k|filing|tariffs?|export|ban|sanction|curbs?|outage|bankrupt|ipo|short seller|halt|plunge|surge|soar|tumble|jump|slump|sink|rall(y|ies)|selloff|rate (cut|hike|decision)|fed\b|inflation|jobs report|cpi|yields?)\b/i;
const EVENT_KO = /(실적|영업이익|순이익|적자|흑자|매출|가이던스|전망치|목표주가|투자의견|하향|상향|인수|합병|소송|수사|기소|압수수색|과징금|리콜|승인|허가|계약|수주|공급|대표|사임|해임|감원|자사주|배당|지연|관세|수출|제재|규제|유상증자|무상증자|상장|분할|급락|급등|폭락|폭등|공시|금리|환율|물가|고용|코스피|코스닥|증시)/;
const STOP = new Set(['the', 'a', 'an', 'and', 'or', 'of', 'to', 'in', 'on', 'for', 'at', 'as', 'is', 'are', 'its', 'with', 'by', 'from', 'after', 'amid', 'says', 'say', 'stock', 'stocks', 'shares', 'what', 'why', 'how', 'this', 'that', 'it', 'be', 'new', 'will', 'has', 'have', 'into', 'over', 'up', 'down', '관련', '이후', '대한', '위해', '등']);

const ENT = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'", '&apos;': "'", '&#x27;': "'", '&nbsp;': ' ' };
const dec = s => String(s || '').replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').replace(/&(amp|lt|gt|quot|apos|nbsp|#39|#x27);/g, m => ENT[m]).replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Math.min(+n, 0x10ffff))).replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim();
const tag = (x, n) => { const m = x.match(new RegExp('<' + n + '(?:\\s[^>]*)?>([\\s\\S]*?)</' + n + '>')); return m ? dec(m[1]) : ''; };

// RSS 문자열 → [{ title, link, src, t(초) }]  (구글 뉴스 제목 끝의 ' - 매체명'은 뗀다)
export function parseRss(xml) {
  const out = [];
  for (const m of String(xml || '').matchAll(/<item>([\s\S]*?)<\/item>/g)) {
    const x = m[1], src = tag(x, 'source'); let title = tag(x, 'title'); const link = tag(x, 'link'), t = Date.parse(tag(x, 'pubDate'));
    if (src && title.endsWith(' - ' + src)) title = title.slice(0, -(src.length + 3));
    if (title && /^https:\/\//i.test(link) && isFinite(t)) out.push({ title: title.slice(0, 200), link, src: src.slice(0, 40), t: Math.floor(t / 1000) });
  }
  return out;
}
const words = s => new Set(s.toLowerCase().replace(/[^\p{L}\p{N} ]/gu, ' ').split(/\s+/).filter(w => w.length > 1 && !STOP.has(w)));
const jac = (a, b) => { let i = 0; for (const w of a) if (b.has(w)) i++; return i / (a.size + b.size - i || 1); };

// items: parseRss 결과. opt: { ko, now(초), maxAgeH, limit, rel(제목 → 이 종목 기사인지) }
export function pickNews(items, opt) {
  const ko = !!opt.ko, trust = ko ? TRUST_KO : TRUST_EN, bad = ko ? OPINION_KO : OPINION_EN, ev = ko ? EVENT_KO : EVENT_EN, now = opt.now, maxAge = (opt.maxAgeH || 72) * 3600;
  const ok = items.filter(x => trust.includes(x.src.toLowerCase()) && !bad.test(x.title) && (!opt.rel || opt.rel(x.title)) && x.t <= now + 600 && now - x.t <= maxAge).sort((a, b) => b.t - a.t);
  const cl = [];
  for (const x of ok) {   // 같은 사건: 낱말이 많이 겹치는 제목끼리 묶는다
    const w = words(x.title), c = cl.find(k => jac(k.w, w) >= 0.4);
    if (c) { c.m.push(x); for (const v of w) c.w.add(v); } else cl.push({ w, m: [x] });
  }
  const res = cl.map(c => {
    const srcs = [...new Set(c.m.map(x => x.src))], rep = c.m[0], hit = c.m.some(x => ev.test(x.title));
    return { title: rep.title, link: rep.link, src: rep.src, t: rep.t, n: srcs.length, ev: hit, score: srcs.length * 3 + (hit ? 2 : 0) + Math.max(0, 1 - (now - rep.t) / maxAge) };
  }).filter(x => opt.loose || x.n >= 2 || x.ev).sort((a, b) => b.score - a.score).slice(0, opt.limit || 5);
  return res.map(({ title, link, src, t, n }) => ({ title, link, src, t, n }));
}

// 연준 공식 발표(press_all.xml): 매체가 아니라 공식 자료라 선별 없이 최근 것만
const FED_KEEP = /FOMC|monetary policy|federal funds|discount rate|minutes|projections|balance sheet|Chair|Governor|speech|testimony|stress test|inflation|interest rate/i, FED_SKIP = /application|enforcement|approval of|termination|consent order|merger|penalty/i;
export function pickOfficial(items, now, days = 7, limit = 3) {
  return items.filter(x => FED_KEEP.test(x.title) && !FED_SKIP.test(x.title) && x.t <= now + 600 && now - x.t <= days * 86400 && /^https:\/\/www\.federalreserve\.gov\//.test(x.link)).sort((a, b) => b.t - a.t).slice(0, limit).map(x => ({ title: x.title, link: x.link, src: '연준 공식', t: x.t, n: 1 }));
}

// 종목 기사인지: 제목에 종목 이름(한국) 또는 티커·회사 이름의 첫 낱말(미국)이 들어 있어야 한다. 시장 전체 기사와 다른 종목 기사를 거른다
const GENERIC = new Set(['advanced', 'american', 'global', 'united', 'first', 'general', 'international', 'new', 'national', 'bank', 'the', 'direxion', 'proshares', 'ishares', 'vanguard', 'spdr', 'invesco', 'daily']);
export function relevance(sym, name, ko) {
  const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  if (ko) { const k = String(name || '').toLowerCase().replace(/\s+/g, ''); return k.length >= 2 ? (t => t.toLowerCase().replace(/\s+/g, '').includes(k)) : null; }
  const toks = new Set([String(sym).toLowerCase().split(/[-.^=]/)[0]]), first = String(name || '').toLowerCase().replace(/[^\p{L}\p{N} ]/gu, ' ').split(/\s+/).filter(Boolean)[0];
  if (first && first.length >= 4 && !GENERIC.has(first)) toks.add(first);
  const re = new RegExp('(^|[^\\p{L}\\p{N}])(' + [...toks].filter(Boolean).map(esc).join('|') + ')($|[^\\p{L}\\p{N}])', 'iu');
  return t => re.test(t);
}

// 야후 파이낸스 RSS(종목별 헤드라인)는 <source> 가 없다 → 링크 주소로 매체를 알아낸다. 목록 밖 주소(투자 블로그·보도자료 등)는 매체 이름이 비어 걸러진다
const DOMAINS = [['reuters.com', 'Reuters'], ['bloomberg.com', 'Bloomberg'], ['wsj.com', 'WSJ'], ['cnbc.com', 'CNBC'], ['apnews.com', 'Associated Press'], ['barrons.com', "Barron's"], ['ft.com', 'Financial Times'], ['marketwatch.com', 'MarketWatch'], ['investors.com', "Investor's Business Daily"], ['finance.yahoo.com', 'Yahoo Finance'], ['nytimes.com', 'The New York Times'], ['fortune.com', 'Fortune']];
export const withDomainSource = items => items.map(x => { let h = ''; try { h = new URL(x.link).hostname.toLowerCase(); } catch (e) { /* 건너뜀 */ } const d = DOMAINS.find(([k]) => h === k || h.endsWith('.' + k)); return { ...x, src: d ? d[1] : '' }; });
