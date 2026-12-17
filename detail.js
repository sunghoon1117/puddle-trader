'use strict';
/* 디벨롭 — 상세 보기(모든 지표 클릭) · 3관점 비교 · 투자지표(PER 등) · 종목 검색
   app.js 보다 먼저 로드되며, app.js 의 전역(S, PX, MK, MAC, CNN, FUND, E, F, esc, pill …)은 호출 시점에 참조한다. */

/* ───────── 지표 설명 ───────── */
const DT_DESC = {
  '^VIX': ['VIX(변동성 지수)', 'S&P500 옵션 가격으로 계산한 "앞으로 30일 시장이 얼마나 흔들릴 것으로 보는가"입니다. 보통 15 이하는 안정, 20~25는 경계, 30 이상은 공포 구간입니다. 변동성 지표일 뿐 바닥·천장을 알려 주지 않습니다.', '지수'],
  '^VIX3M': ['VIX 3개월물', '3개월 뒤까지의 기대 변동성입니다. VIX(단기)가 이 값보다 높아지면(비율 1 이상) 단기 패닉 — "기간구조 역전" 신호입니다.', '지수'],
  '^TNX': ['미 10년물 국채금리', '장기 금리의 기준입니다. 급등하면 성장주·레버리지 ETF의 밸류에이션 부담이 커지고, 하락하면 유동성에 우호적입니다.', '%'],
  '^FVX': ['미 5년물 국채금리', '정책금리 기대(향후 몇 년 평균 금리)를 반영합니다.', '%'],
  '^IRX': ['미 3개월물 국채금리', '현재 정책금리에 가장 가까운 금리입니다. 10년물과의 차이(장단기 금리차)가 마이너스면 침체 신호로 봅니다.', '%'],
  'DX-Y.NYB': ['달러인덱스(DXY)', '주요 통화 대비 달러 가치. 달러 강세는 글로벌 유동성·신흥국·원화에 부담, 약세는 우호적입니다.', '지수'],
  'KRW=X': ['원/달러 환율', '오르면 원화 약세 — 외국인 자금 유출 압력, 한국 수입물가 부담. 내리면 원화 강세.', '원'],
  '^KS11': ['KOSPI', '한국 대형주 지수입니다.', '지수'], '^KQ11': ['KOSDAQ', '한국 중소형·기술주 지수입니다.', '지수'],
  'SPY': ['S&P500 (SPY ETF)', '미국 대형주 500개. 지수 값이 아니라 ETF 가격입니다.', '$'], 'QQQ': ['나스닥100 (QQQ ETF)', '미국 대형 기술주 중심. 이 앱 점수의 시장 기준입니다.', '$'],
  'IWM': ['러셀2000 (IWM ETF)', '미국 소형주. SPY보다 강하면 경기 낙관 신호로 봅니다.', '$'], '^SOX': ['필라델피아 반도체지수(SOX)', '반도체 사이클 지표. 한국 수출·이익과 연관이 큽니다.', '지수'],
  'CL=F': ['WTI 원유', '유가 급등은 물가·스태그플레이션 위험, 급락은 수요 둔화 신호일 수 있습니다.', '$'], 'GC=F': ['금', '안전자산 수요·실질금리와 반대로 움직이는 경향이 있습니다.', '$'], 'HG=F': ['구리', '산업 수요(경기) 선행 지표로 쓰입니다. 구리/금 비율이 오르면 경기 낙관.', '$'],
  fear: ['자체 공포지수', '이 앱이 가격만으로 계산한 공포 정도(0=탐욕, 100=공포)입니다. VIX 1년 백분위·고점 대비 낙폭·RSI·125일선 이격의 평균이며, 과거 검증에 쓰인 값입니다(CNN 지수는 이력이 1년뿐).', '점'],
  vixts: ['VIX 기간구조 (VIX ÷ VIX3M)', '1 이상이면 단기 변동성이 장기보다 높은 "역전" — 패닉 구간. 0.85 이하면 매우 안정.', '비'],
  breadth: ['섹터 -10%↓ 비율', '11개 섹터 ETF 중 52주 고점 대비 -10% 이상 빠진 섹터의 비율입니다. 높으면 시장 전반의 약세(조정 폭이 넓음)입니다.', '%'],
  qdd: ['QQQ 52주 고점 대비', '나스닥100이 최근 1년 고점에서 얼마나 내려와 있는지입니다. 깊을수록 "많이 빠진" 상태입니다.', '%'],
  cnn: ['CNN 공포탐욕 지수', '0=극단적 공포, 100=극단적 탐욕. CNN이 7개 요소(모멘텀·주가강도·주가폭·풋콜·VIX·정크본드·안전자산)를 합성해 매일 계산합니다. 브라우저가 직접 읽어 옵니다.', '점']
};
const MAC_DESC = {
  T3M: ['미 3개월물 금리(재무부)', '현재 정책금리에 가까운 단기 금리.', '%'], T2Y: ['미 2년물 금리(재무부)', '향후 2년 정책금리 기대. 급락하면 금리 인하 기대 확대.', '%'], T5Y: ['미 5년물 금리(재무부)', '', '%'], T10Y: ['미 10년물 금리(재무부)', '', '%'], T30Y: ['미 30년물 금리(재무부)', '', '%'],
  BAMLH0A0HYM2: ['하이일드 스프레드 OAS(FRED)', '위험한 회사채가 국채보다 얼마나 더 이자를 주는지. 낮으면(3~4%) 신용 안정, 급등하면 금융 스트레스입니다.', '%'],
  DFII10: ['10년 실질금리(FRED)', '물가를 뺀 장기 금리. 오르면 성장주·금에 부담입니다.', '%'], NFCI: ['시카고연은 금융여건지수 NFCI(FRED)', '0보다 낮으면 평균보다 금융여건이 느슨(완화), 높으면 긴축입니다.', ''],
  WALCL: ['연준 대차대조표(FRED)', '연준이 보유한 자산 총액(백만 달러). 늘면 유동성 공급, 줄면 회수(QT)입니다.', ''], ICSA: ['신규 실업수당 청구(FRED)', '주간 신규 청구 건수. 지속 증가하면 고용 악화 신호입니다.', '건'], UNRATE: ['실업률(FRED)', '월간. 3개월간 0.3%p 이상 오르면 침체 경고로 봅니다(샴의 법칙 유사).', '%']
};
const LOOKS = [['전일', 1], ['1주', 7], ['1개월', 30], ['3개월', 91], ['6개월', 182], ['1년', 365], ['3년', 1095]];
let DT = { key: null, rng: '1Y', hover: null }, DT_CUR = null;

/* ───────── 시리즈 만들기 ───────── */
function dtSeries(key) {
  const [k, a, b] = key.split(':');
  const mk = (title, d, v, o) => ({ title, d, v, desc: '', unit: '', mode: 'pct', dec: 2, ...o });
  if (k === 'px') { const s = PX[a]; if (!s || s.c.length < 5) return null; const meta = DT_DESC[a] || [(MKT_ROWS.find(r => r[1] === a) || [a])[0], '', ''], y = ['^TNX', '^FVX', '^IRX'].includes(a); return mk(meta[0], s.d, s.c, { desc: meta[1], unit: meta[2], mode: y ? 'abs' : 'pct', dec: s.c.at(-1) >= 1000 ? 0 : 2, src: 'Yahoo Finance(지연·잠정 가능)' }); }
  if (k === 'mac') { const s = MAC && MAC.series && MAC.series[a]; if (!s) return null; const m = MAC_DESC[a] || [a, '', '']; return mk(m[0], s.d, s.v, { desc: m[1], unit: m[2], mode: 'abs', src: '미 재무부·FRED 공식 자료(발표 지연 ' + (s.lag || 0) + '일)', dec: a === 'ICSA' || a === 'WALCL' ? 0 : 2 }); }
  if (k === 'dd') { const s = PX[a]; if (!s || s.c.length < 30) return null; let m = -Infinity; const d = [], v = []; for (let i = 0; i < s.c.length; i++) { if (!(isFinite(s.c[i]) && s.c[i] > 0)) continue; m = Math.max(m, s.c[i]); d.push(s.d[i]); v.push((s.c[i] / m - 1) * 100); } const w = S.watch.find(x => x.sym === a); return mk((w ? dispName(w) : a) + ' · 전고점 대비 하락률', d, v, { desc: '그 시점까지의 최고가(전고점)보다 얼마나 내려와 있었는지입니다. 0%면 신고가이고, 깊을수록 많이 빠진 상태입니다.', unit: '%', mode: 'abs', dec: 1, src: 'Yahoo Finance 일봉(수정주가 기준 아님·분할 반영)' }); }
  if (k === 'per') {   // 일별 PER 추이: 종가 ÷ (발표 지연 45일을 반영한 최근 12개월 EPS)
    const raw = valRaw(a), eps = raw && raw.t && raw.t.DilutedEPS, s = PX[a], vc = valCalc(a); if (!eps || eps.length < 3 || !s || vc.curMismatch) return dtSeries('val:' + a + ':PeRatio');
    const ev = eps.map(x => [Date.parse(x[0]) + 45 * 864e5, x[1]]).sort((p, q) => p[0] - q[0]), d = [], v = []; let j = -1;
    for (let i = 0; i < s.d.length; i++) { const t = Date.parse(s.d[i]); while (j + 1 < ev.length && ev[j + 1][0] <= t) j++; if (j >= 0 && ev[j][1] > 0) { const p = s.c[i] / ev[j][1]; if (p > 0 && p < 500) { d.push(s.d[i]); v.push(p); } } }
    if (v.length < 20) return dtSeries('val:' + a + ':PeRatio'); const nm = VAL_NAMES.PeRatio;
    return mk(nm[0] + ' · ' + a + ' (일별)', d, v, { desc: nm[1] + ' 매일의 종가를 최근 12개월 EPS(분기말+45일 뒤부터 반영 — 발표 지연)로 나눈 값입니다. 적자 구간은 건너뜁니다. 종목 화면의 현재 PER 은 가장 최근 분기 EPS 를 바로 쓰므로 몇 % 다를 수 있습니다.', unit: '배', mode: 'pct', dec: 1, src: '야후 EPS 시계열 + 일봉(앱 계산)' });
  }
  if (k === 'va') {   // 연간 재무 추이(ROE·이익률·성장률·부채비율·금액)
    const raw = valRaw(a), A = raw && raw.a; if (!A) return null; const g = (n, y) => (A[n] && A[n][y] != null ? A[n][y] : null), yrs = [...new Set(Object.values(A).flatMap(o => Object.keys(o)))].sort();
    const ratio = (n, m) => y => { const x = g(n, y), z = g(m, y); return x != null && z > 0 ? x / z * 100 : null; }, grow = n => y => { const x = g(n, y), z = g(n, String(+y - 1)); return x != null && z > 0 ? (x / z - 1) * 100 : null; }, amt = n => y => { const x = g(n, y); return x != null ? x / 1e9 : null; };
    const D = { ROE: ['ROE(순이익÷자기자본)', '%', ratio('NetIncome', 'StockholdersEquity'), '자기자본으로 얼마나 벌었는지. 15% 이상이면 높은 편으로 봅니다.'], OPM: ['영업이익률', '%', ratio('OperatingIncome', 'TotalRevenue'), '매출에서 영업이익이 차지하는 비율.'], NPM: ['순이익률', '%', ratio('NetIncome', 'TotalRevenue'), '매출에서 순이익이 차지하는 비율.'], DE: ['부채÷자기자본', '%', ratio('TotalDebt', 'StockholdersEquity'), '100% 이하면 낮은 편, 200% 이상이면 높은 편으로 봅니다.'], REVG: ['매출 증가율(전년 대비)', '%', grow('TotalRevenue'), '바로 직전 연도가 있을 때만 계산합니다.'], NIG: ['순이익 증가율(전년 대비)', '%', grow('NetIncome'), '이전 순이익이 0 이하이면 계산하지 않습니다.'], REV: ['매출(십억 단위)', '', amt('TotalRevenue'), '재무제표 통화 기준입니다.'], NI: ['순이익(십억 단위)', '', amt('NetIncome'), '재무제표 통화 기준입니다.'], FCF: ['잉여현금흐름(십억 단위)', '', amt('FreeCashFlow'), '영업현금흐름에서 설비투자를 뺀 현금입니다.'], OCF: ['영업현금흐름(십억 단위)', '', amt('OperatingCashFlow'), '적정가 계산의 출발점입니다.'] };
    const def = D[b]; if (!def) return null; const d = [], v = []; yrs.forEach(y => { const x = def[2](y); if (x != null && isFinite(x)) { d.push(y); v.push(x); } }); if (v.length < 2) return null;
    return mk(def[0] + ' · ' + a + ' (연간)', d, v, { desc: def[3] + ' 연간 결산 기준이라 점이 몇 개뿐입니다.', unit: def[1], mode: def[1] === '%' ? 'abs' : 'pct', dec: 1, src: '야후 재무 시계열(연간)' });
  }
  if (k === 'sv') { const d0 = POS[posFile(a)], r = (d0 && d0.shortVol || []).filter(x => x[2] > 0); if (r.length < 2) return null; return mk(a + ' · 일별 공매도 거래 비중', r.map(x => x[0]), r.map(x => x[1] / x[2] * 100), { desc: '하루 거래 중 공매도로 체결된 비율입니다(FINRA 장외 보고 기준). 시장조성자 거래도 포함되어 숏 포지션 규모와는 다릅니다.', unit: '%', mode: 'abs', dec: 1, src: 'FINRA 일별 공매도 거래량' }); }
  if (k === 'kr') { const d0 = POS[posFile(a)], r = d0 && d0.kr; if (!r || r.length < 2) return null; const i = { ind: 1, inst: 2, frgn: 3 }[b], nm = { ind: '개인', inst: '기관', frgn: '외국인' }[b]; if (!i) return null; let s = 0; return mk(a + ' · ' + nm + ' 누적 순매수(주)', r.map(x => x[0]), r.map(x => (s += x[i] || 0)), { desc: '수집 기간 첫날부터 더한 순매수 수량입니다. 올라가면 계속 사는 중, 내려가면 파는 중입니다.', unit: '', mode: 'abs', dec: 0, src: '네이버 금융' }); }
  if (k === 'cft') { const m = POS.cot && POS.cot.net && POS.cot.net[a]; if (!m || m.rows.length < 20) return null; const x = cftStat(m); return mk(m.name + ' · ' + (CFT_KIND[m.kind] || '') + ' 순포지션', m.rows.map(r => r[0]), x.net, { desc: '(롱−숏)÷미결제약정(%)입니다. +면 순매수, −면 순매도이며 화요일 기준·금요일 발표입니다. 차익 거래·헤지용 포지션도 섞여 있어 수준보다 변화를 봅니다.', unit: '%', mode: 'abs', dec: 1, src: m.kind === 'mm' ? 'CFTC 세분류(Disaggregated) 주간 보고서' : 'CFTC TFF 주간 보고서' }); }
  if (k === 'margin') { const m = POS.leverage && POS.leverage.margin; if (!m || m.length < 24) return null; return mk('미국 신용융자 잔고(십억 달러)', m.map(x => x[0] + '-01'), m.map(x => x[1] / 1000), { desc: '증권사에서 돈을 빌려 산 잔액입니다(월말 기준). 빠르게 늘면 빚을 낸 투자가 많아진 것이고, 급감은 강제 청산과 함께 나타나곤 합니다.', unit: '', mode: 'pct', dec: 0, src: 'FINRA 신용융자 통계(월간)' }); }
  if (k === 'lev') { const s = POS.leverage && POS.leverage.sets && POS.leverage.sets[a]; if (!s) return null; const x = levStat(s); return mk(a + ' · 레버리지 ETF 상승형 거래 비중', s.rows.map(r => r[0]), x.ma.map(v => v * 100), { desc: '상승형 ETF 거래대금 ÷ (상승형+하락형), 배수 반영 5일 평균입니다. 보유 잔고가 아니라 거래입니다.', unit: '%', mode: 'abs', dec: 0, src: 'Yahoo Finance 일봉' }); }
  if (!MK && ['fear', 'vixts', 'breadth', 'qdd'].includes(k)) return null;
  if (k === 'fear') { const ix = MK.d.map((_, i) => i).filter(i => MK.fear[i] != null); const m = DT_DESC.fear; return mk(m[0], ix.map(i => MK.d[i]), ix.map(i => MK.fear[i]), { desc: m[1], unit: m[2], mode: 'abs', dec: 0, src: '앱 자체 계산(가격 기반)', band: [[0, 25, '탐욕'], [25, 45, '탐욕 우세'], [45, 55, '중립'], [55, 75, '공포'], [75, 100, '극단적 공포']] }); }
  if (k === 'vixts') { const ix = MK.d.map((_, i) => i).filter(i => MK.vix[i] != null && MK.v3[i]); const m = DT_DESC.vixts; return mk(m[0], ix.map(i => MK.d[i]), ix.map(i => MK.vix[i] / MK.v3[i]), { desc: m[1], unit: '', mode: 'abs', dec: 2, src: 'Yahoo Finance' }); }
  if (k === 'breadth') { const ix = MK.d.map((_, i) => i).filter(i => MK.breadth[i] != null); const m = DT_DESC.breadth; return mk(m[0], ix.map(i => MK.d[i]), ix.map(i => MK.breadth[i] * 100), { desc: m[1], unit: '%', mode: 'abs', dec: 0, src: '앱 자체 계산(섹터 ETF 11개)' }); }
  if (k === 'qdd') { const q = PX.QQQ; if (!q || q.c.length < 260) return null; const dd = [], v = []; for (let i = 251; i < q.c.length; i++) { let mx = 0; for (let t = i - 251; t <= i; t++) if (q.c[t] > mx) mx = q.c[t]; if (!(mx > 0)) continue; dd.push(q.d[i]); v.push((q.c[i] / mx - 1) * 100); } const m = DT_DESC.qdd; return mk(m[0], dd, v, { desc: m[1], unit: '%', mode: 'abs', dec: 1, src: 'Yahoo Finance(QQQ)' }); }
  if (k === 'cnn') { if (!CNN || !CNN.hist || !CNN.hist.length) return null; const m = DT_DESC.cnn, byD = new Map(CNN.hist.map(p => [p.d, p.v])), ds = [...byD.keys()].sort(); return mk(m[0], ds, ds.map(x => byD.get(x)), { desc: m[1], unit: '점', mode: 'abs', dec: 1, src: 'CNN(브라우저가 직접 조회) · 공개 이력 약 1년 · CNN 화면은 소수점을 버린 정수로 표시', band: [[0, 25, '극단적 공포'], [25, 45, '공포'], [45, 55, '중립'], [55, 75, '탐욕'], [75, 100, '극단적 탐욕']], cnnx: true }); }
  if (k === 'val') { const raw = valRaw(a); const t = raw && raw.t && raw.t[b]; if (!t || t.length < 2) return null; const nm = VAL_NAMES[b] || [b, '']; return mk(nm[0] + ' · ' + a, t.map(x => x[0]), t.map(x => x[1]), { desc: nm[1], unit: '', mode: 'pct', dec: b === 'MarketCap' ? 0 : 2, src: '야후 재무 시계열(분기 단위 갱신)' }); }
  return null;
}
const dtFmt = (s, x) => x == null || !isFinite(x) ? '–' : (s.unit === '$' ? '$' : '') + Number(x).toLocaleString('en-US', { maximumFractionDigits: s.dec, minimumFractionDigits: Math.min(s.dec, 2) }) + (s.unit === '%' ? '%' : s.unit === '배' ? '배' : '');
const dtDiff = (s, a, b) => s.mode === 'abs' ? (s.unit === '%' ? (a - b >= 0 ? '+' : '') + (a - b).toFixed(2) + '%p' : (a - b >= 0 ? '+' : '') + (a - b).toFixed(s.dec > 1 ? 2 : Math.max(s.dec, 1))) : (b ? F.pct(a / b - 1) : '–');
const dtCls = (s, a, b) => s.mode === 'abs' ? '' : a - b > 0 ? 'pos' : a - b < 0 ? 'neg' : '';   // 금리·공포지수 등은 오름=좋음이 아니므로 색을 칠하지 않음
function dtAgo(s, days) { const cut = new Date(Date.parse(s.d.at(-1)) - days * 864e5).toISOString().slice(0, 10); for (let i = s.d.length - 1; i >= 0; i--) if (s.d[i] <= cut) return [s.d[i], s.v[i]]; return null; }

/* ───────── 차트 ───────── */
function dtDraw(cv, s, days) {
  const n = s.d.length, cut = days ? new Date(Date.parse(s.d.at(-1)) - days * 864e5).toISOString().slice(0, 10) : '0000'; let s0 = 0; while (s0 < n - 2 && s.d[s0] < cut) s0++;
  const dpr = devicePixelRatio || 1, W = cv.clientWidth, H = cv.clientHeight; cv.width = W * dpr; cv.height = H * dpr; const g = cv.getContext('2d'); g.scale(dpr, dpr);
  const cs = getComputedStyle(document.documentElement), col = v => cs.getPropertyValue(v).trim(); let lo = Infinity, hi = -Infinity; for (let i = s0; i < n; i++) { lo = Math.min(lo, s.v[i]); hi = Math.max(hi, s.v[i]); } if (hi === lo) { hi += 1; lo -= 1; } const pad = (hi - lo) * .06; lo -= pad; hi += pad;
  const pl = 6, pr = 52, pt = 8, pb = 18, X = i => pl + (i - s0) / Math.max(1, n - 1 - s0) * (W - pl - pr), Y = v => pt + (1 - (v - lo) / (hi - lo)) * (H - pt - pb);
  g.font = CFONT; g.fillStyle = col('--mut'); g.strokeStyle = col('--line'); g.lineWidth = 1;
  for (let k = 0; k <= 4; k++) { const v = lo + (hi - lo) * k / 4, y = Y(v); g.beginPath(); g.moveTo(pl, y); g.lineTo(W - pr, y); g.stroke(); g.fillText(Math.abs(v) >= 1000 ? Math.round(v).toLocaleString() : Math.abs(v) >= 100 ? v.toFixed(0) : v.toFixed(Math.abs(v) < 10 ? 2 : 1), W - pr + 4, y + 4); }
  g.strokeStyle = col('--acc'); g.lineWidth = 1.8; g.beginPath(); let st = false; const step = Math.max(1, Math.floor((n - s0) / 900)); for (let i = s0; i < n; i += step) { const x = X(i), y = Y(s.v[i]); st ? g.lineTo(x, y) : (g.moveTo(x, y), st = true); } g.lineTo(X(n - 1), Y(s.v[n - 1])); g.stroke();
  g.fillStyle = col('--mut'); g.fillText(s.d[s0], pl, H - 4); g.textAlign = 'right'; g.fillText(s.d[n - 1], W - pr, H - 4); g.textAlign = 'left';
  g.fillStyle = col('--acc'); g.beginPath(); g.arc(X(n - 1), Y(s.v[n - 1]), 3.5, 0, 7); g.fill();
  if (DT.hover != null && DT.hover >= s0 && DT.hover < n) { const x = X(DT.hover); g.strokeStyle = col('--mut'); g.beginPath(); g.moveTo(x, pt); g.lineTo(x, H - pb); g.stroke(); g.beginPath(); g.arc(x, Y(s.v[DT.hover]), 3.5, 0, 7); g.fill(); }
  const mv = e => { const r = cv.getBoundingClientRect(), x = (e.touches ? e.touches[0].clientX : e.clientX) - r.left; DT.hover = Math.min(n - 1, Math.max(s0, Math.round(s0 + (x - pl) / (W - pl - pr) * (n - 1 - s0)))); const i = DT.hover, el = document.getElementById('dtInfo'); if (el) el.textContent = `${s.d[i]} · ${dtFmt(s, s.v[i])}` + (i > 0 ? ` (전일비 ${dtDiff(s, s.v[i], s.v[i - 1])})` : ''); dtDraw(cv, s, days); };
  cv.onpointermove = mv; cv.onpointerdown = mv;
}
const DT_RNG = [['1개월', 30], ['3개월', 91], ['6개월', 182], ['1년', 365], ['3년', 1095], ['전체', 0]];

/* ───────── 상세 시트 ───────── */
function openDetail(key) {
  DT = { key, rng: '1년', hover: null };
  if (key.startsWith('cnnp:')) return openModal(dtCnnPart(key.slice(5)));
  const none = msg => openModal(`<h2>상세 보기</h2><div class="empty">${msg}</div><button class="btn" data-close>닫기</button>`);
  try {
    const s = dtSeries(key); if (!s) return none('이 항목의 이력 데이터가 아직 없습니다.');
    DT_CUR = s; openModal(dtHTML(s)); dtAfter();
  } catch (e) { console.error(e); none('이 항목의 자료 형식이 올바르지 않아 표시할 수 없습니다.'); }   // 깨진 자료로 화면이 멈추지 않게
}
function dtRange() { const r = DT_RNG.find(x => x[0] === DT.rng); return r ? r[1] : 365; }
function dtAfter() { const cv = $('#dtCv'); if (cv && DT_CUR) dtDraw(cv, DT_CUR, dtRange()); }
function dtHTML(s) {
  const n = s.d.length, last = s.v[n - 1], prev = n > 1 ? s.v[n - 2] : null, y1 = dtAgo(s, 365), win = y1 ? s.v.slice(s.d.findIndex(d => d >= y1[0])) : s.v, hi = maxOf(win), lo = minOf(win), avg = win.reduce((a, b) => a + b, 0) / win.length, rank = win.filter(x => x <= last).length / win.length;
  let h = `<h2>${esc(s.title)} <button class="btn sm" data-close>닫기</button></h2>
  <div class="row" style="align-items:flex-end"><div style="font-size:2rem;font-weight:800;line-height:1">${dtFmt(s, last)}</div><div class="small muted">${esc(s.d[n - 1])} 기준${prev != null ? ' · 직전 ' + dtFmt(s, prev) + ' (' + esc(s.d[n - 2]) + ') <span class="' + dtCls(s, last, prev) + '">' + dtDiff(s, last, prev) + '</span>' : ''}</div></div>`;
  if (s.band) { const bn = s.band.find(b => last >= b[0] && last < b[1]) || s.band.at(-1); h += `<div>${pill(bn[2], '')}</div>`; }
  if (s.desc) h += `<p class="small" style="margin:0">${esc(s.desc)}</p>`;
  h += `<div class="chips">${DT_RNG.map(r => `<button class="chip" style="padding:3px 10px" data-drng="${r[0]}" aria-pressed="${r[0] === DT.rng}">${r[0]}</button>`).join('')}</div><canvas id="dtCv" style="height:210px" role="img" aria-label="${esc(s.title)} 추이"></canvas><div class="small muted" id="dtInfo">차트를 누르면 날짜별 값이 표시됩니다</div>`;
  h += `<h3>기간별 변화</h3><div class="tw"><table><thead><tr><th>기간</th><th class="n">당시 값</th><th class="n">변화</th></tr></thead><tbody>${LOOKS.map(([nm, dd]) => { const a = dtAgo(s, dd); return a ? `<tr><td>${nm} 전 <span class="muted small">${esc(a[0].slice(2))}</span></td><td class="n">${dtFmt(s, a[1])}</td><td class="n ${dtCls(s, last, a[1])}">${dtDiff(s, last, a[1])}</td></tr>` : ''; }).join('')}</tbody></table></div>`;
  h += `<h3>최근 1년 위치</h3><dl class="kv"><dt>최고</dt><dd>${dtFmt(s, hi)}</dd><dt>평균</dt><dd>${dtFmt(s, avg)}</dd><dt>최저</dt><dd>${dtFmt(s, lo)}</dd><dt>현재 위치(낮음 0 ~ 높음 100)</dt><dd>${(rank * 100).toFixed(0)}</dd><dt>전체 기간 최고 / 최저</dt><dd>${dtFmt(s, maxOf(s.v))} / ${dtFmt(s, minOf(s.v))}</dd><dt>데이터 기간</dt><dd>${esc(s.d[0])} ~ ${esc(s.d[n - 1])} (${n.toLocaleString()}개)</dd></dl>`;
  if (s.cnnx && CNN && CNN.prev != null && n > 1 && Math.abs(CNN.prev - s.v[n - 2]) >= 1) h += `<div class="small muted">CNN 이 따로 알려 주는 전일 값은 ${F.n1(CNN.prev)} 으로, 위의 일별 기록(${F.n1(s.v[n - 2])})과 다릅니다. CNN 자료 안의 차이입니다.</div>`;
  if (s.cnnx && CNN) h += `<h3>구성 7요소 <span class="muted small">눌러서 설명 보기</span></h3>${Object.keys(CNN_PARTS).map(k => CNN.parts[k] ? `<button class="row small" data-dt="cnnp:${k}" style="padding:6px 0;width:100%;background:none;border:0;border-bottom:1px solid var(--line);font:inherit;color:inherit;text-align:left;cursor:pointer"><span style="flex:1">${esc(CNN_PARTS[k])}</span><b>${CNN.parts[k].score.toFixed(1)}</b>${pill(CNN_KO[CNN.parts[k].rating] || CNN.parts[k].rating, CNN.parts[k].score >= 55 ? 'good' : CNN.parts[k].score <= 45 ? 'bad' : 'mut')}</button>` : '').join('')}`;
  const rows = Math.min(10, n); h += `<h3>최근 ${rows}개 값</h3><div class="tw"><table><thead><tr><th>날짜</th><th class="n">값</th><th class="n">직전 대비</th></tr></thead><tbody>${Array.from({ length: rows }, (_, k) => n - 1 - k).map(i => `<tr><td>${esc(s.d[i])}</td><td class="n">${dtFmt(s, s.v[i])}</td><td class="n ${i > 0 ? dtCls(s, s.v[i], s.v[i - 1]) : ''}">${i > 0 ? dtDiff(s, s.v[i], s.v[i - 1]) : '–'}</td></tr>`).join('')}</tbody></table></div>`;
  if (s.src) h += `<p class="small muted" style="margin:0">출처: ${esc(s.src)}</p>`;
  return h;
}
const CNN_PART_DESC = {
  market_momentum_sp500: 'S&P500이 125일 이동평균보다 얼마나 위에 있는지. 평균보다 많이 높으면 탐욕.', stock_price_strength: '뉴욕거래소에서 52주 신고가 종목 수 대비 신저가 종목 수. 신고가가 많으면 탐욕.',
  stock_price_breadth: '상승 종목 거래량 대비 하락 종목 거래량(맥클렐런 거래량 지수). 상승 쪽 거래량이 크면 탐욕.', put_call_options: '풋옵션(하락 베팅) 대비 콜옵션(상승 베팅) 비율. 풋이 많으면 공포.',
  market_volatility_vix: 'VIX가 50일 평균보다 얼마나 높은지. 높으면 공포.', junk_bond_demand: '정크본드와 국채의 금리 차이. 차이가 벌어지면 위험 회피(공포).', safe_haven_demand: '최근 20일 주식 수익률과 국채 수익률의 차이. 채권이 더 좋으면 공포.'
};
function dtCnnPart(k) {
  const p = CNN && CNN.parts[k]; if (!p) return `<h2>상세</h2><div class="empty">값이 없습니다.</div><button class="btn" data-close>닫기</button>`;
  return `<h2>${esc(CNN_PARTS[k])} <button class="btn sm" data-close>닫기</button></h2><div style="font-size:2rem;font-weight:800">${p.score.toFixed(1)} ${pill(CNN_KO[p.rating] || p.rating, p.score >= 55 ? 'good' : p.score <= 45 ? 'bad' : 'mut')}</div><p class="small" style="margin:0">${esc(CNN_PART_DESC[k] || '')}</p><p class="small muted" style="margin:0">0=극단적 공포 · 100=극단적 탐욕</p><button class="btn" data-dt="cnn">CNN 종합 지수 추이 보기</button>`;
}
/* ───────── 종목: 투자지표(PER 등) ───────── */
const VAL_NAMES = { PeRatio: ['PER(주가수익비율)', '주가 ÷ 주당순이익(최근 12개월). 낮을수록 이익 대비 싸지만 업종·성장성에 따라 기준이 다릅니다.'], ForwardPeRatio: ['선행 PER', '야후가 제공하는 예상 이익 기준 PER. 추정치 오류가 있을 수 있어 참고만 하세요.'], PbRatio: ['PBR(주가순자산비율)', '주가 ÷ 주당순자산. 1 미만이면 장부가보다 싼 상태(자산형 업종에서 의미).'], PsRatio: ['PSR(주가매출비율)', '시가총액 ÷ 매출. 적자 성장주 비교에 쓰입니다.'], PegRatio: ['PEG', 'PER ÷ 이익성장률. 추정치 기반이라 참고만 하세요.'], EnterprisesValueEBITDARatio: ['EV/EBITDA', '기업가치(시총+순부채) ÷ 영업이익+감가상각. 부채 구조가 다른 기업 비교용.'], MarketCap: ['시가총액', '', ''], DilutedEPS: ['주당순이익(EPS, 12개월)', '', ''] };
const FUNDX = {}; let fundxLoaded = false, fundxBusy = {}, fundxFail = {};
const valRaw = sym => (FUND[sym] && FUND[sym].raw) || (FUNDX[sym] && FUNDX[sym].raw) || null;
async function ensureFundRaw(sym) {
  const w = S.watch.find(x => x.sym === sym); if (!w || w.type === 'etf' || valRaw(sym) || fundxBusy[sym] || Date.now() - (fundxFail[sym] || 0) < 6e5) return;
  if (!fundxLoaded) { fundxLoaded = true; try { Object.assign(FUNDX, (await IDB.get('fundx')) || {}); } catch (e) { } if (valRaw(sym)) return; }
  const b = proxyBase(); if (!b) return; fundxBusy[sym] = 1;
  try { const j = await jget(b + '/api/fund?s=' + encodeURIComponent(sym), 12000); if (j && j.a) { FUNDX[sym] = { raw: j, t: Date.now() }; IDB.set('fundx', FUNDX); } else FUNDX[sym] = { raw: { a: {}, t: {} }, t: Date.now() }; } catch (e) { fundxBusy[sym] = 0; fundxFail[sym] = Date.now(); return; }
  if (view === 'stock' && curSym === sym) softRender();
}
const lastOf = (o) => { if (!o) return null; const k = Object.keys(o).sort(); return k.length ? o[k.at(-1)] : null; };
const prevYr = o => { if (!o) return null; const k = Object.keys(o).sort(), y = x => parseInt(String(x).slice(0, 4), 10); return k.length > 1 && isFinite(y(k.at(-1))) && y(k.at(-1)) - y(k.at(-2)) === 1 ? o[k.at(-2)] : null; };   // 바로 직전 연도가 있을 때만
function valCalc(sym) {
  const raw = valRaw(sym), a = raw && raw.a || {}, t = raw && raw.t || {}, f = FUND[sym] || {}, px = priceOf(sym), o = {};
  const tl = k => t[k] && t[k].length ? t[k].at(-1) : null, eps = tl('DilutedEPS'), mc = tl('MarketCap'), ni = lastOf(a.NetIncome), rev = lastOf(a.TotalRevenue), oi = lastOf(a.OperatingIncome), eq = lastOf(a.StockholdersEquity), debt = lastOf(a.TotalDebt), cash = lastOf(a.CashAndCashEquivalents), fcf = lastOf(a.FreeCashFlow), ocf = lastOf(a.OperatingCashFlow), div = lastOf(a.CashDividendsPaid);
  o.eps = eps ? eps[1] : null; o.per = px && o.eps > 0 ? px / o.eps : (o.eps != null ? 'neg' : null); o.perAsof = eps ? eps[0] : null;
  const perH = (t.PeRatio || []).map(x => x[1]).filter(x => x > 0); o.perMed = perH.length >= 4 ? perH.slice().sort((x, y) => x - y)[Math.floor(perH.length / 2)] : null;
  const ype = tl('PeRatio'), ypev = ype ? ype[1] : null; o.curMismatch = !!(typeof o.per === 'number' && ypev > 0 && (o.per / ypev > 3 || o.per / ypev < 1 / 3)); if (o.curMismatch) o.per = ypev;   // 재무 통화와 주가 통화가 다르면 야후 값을 쓰고 통화가 섞이는 비율은 숨긴다
  const shs = lastOf(a.BasicAverageShares), mcNow = shs && px ? shs * px : null;
  const tv = k => { const x = tl(k); return x ? x[1] : null; };
  // 야후의 비율·시가총액은 과거 어느 날 값이라, 그 뒤 주가가 움직인 만큼 현재가로 환산한다(원래 값과 날짜는 함께 보여 준다)
  const S0 = PX[sym], move = day => { if (!S0 || !px || !day || S0.d.at(-1) < day) return null; for (let i = S0.d.length - 1; i >= 0; i--) if (S0.d[i] <= day) return S0.c[i] > 0 && Date.parse(day) - Date.parse(S0.d[i]) <= 7 * 864e5 ? px / S0.c[i] : null; return null; };
  const adj = (o.adj = {}), scaled = k => { const x = tl(k); if (!x) return null; const f = move(x[0]); if (f != null) adj[k] = { d: x[0], raw: x[1] }; return f != null ? x[1] * f : x[1]; };
  o.fper = scaled('ForwardPeRatio'); o.pbr = scaled('PbRatio'); o.psr = scaled('PsRatio'); o.peg = scaled('PegRatio'); o.mc = scaled('MarketCap'); o.mcAsof = mc ? mc[0] : null;
  const ev = tl('EnterprisesValueEBITDARatio'); o.evebitda = ev ? ev[1] : null;
  if (ev && mc && debt != null && cash != null && !o.curMismatch) {   // 기업가치 = 시가총액 + 순부채: 시가총액 부분만 주가를 따라 움직인다
    const f = move(ev[0]), g = move(mc[0]); if (f != null && g != null) { const mc0 = mc[1] * g / f, ev0 = mc0 + debt - cash; if (ev0 > 0 && ev0 + mc0 * (f - 1) > 0) { o.evebitda = ev[1] * (ev0 + mc0 * (f - 1)) / ev0; adj.EnterprisesValueEBITDARatio = { d: ev[0], raw: ev[1] }; } }
  }
  o.pcf = px && f.cfps > 0 && !o.curMismatch ? px / f.cfps : null; o.cfy = px && f.cfps > 0 && !o.curMismatch ? f.cfps / px : null; o.fcfy = fcf && (mcNow || o.mc) && !o.curMismatch ? fcf / (mcNow || o.mc) : null; o.cagr = f.cagr ?? null;
  o.roe = ni != null && eq > 0 ? ni / eq : null; o.opm = oi != null && rev > 0 ? oi / rev : null; o.npm = ni != null && rev > 0 ? ni / rev : null; o.de = debt != null && eq > 0 ? debt / eq : null; o.netcash = debt != null && cash != null && !o.curMismatch ? cash - debt : null;
  // 야후가 시가총액·PBR·PSR 을 주지 않는 종목(한국 등)은 주식 수 × 현재가로 계산
  if (mcNow && !o.curMismatch) { if (o.mc == null) { o.mc = mcNow; o.mcCalc = true; } if (o.pbr == null && eq > 0) { o.pbr = mcNow / eq; o.pbrCalc = true; } if (o.psr == null && rev > 0) { o.psr = mcNow / rev; o.psrCalc = true; } }
  const rp = prevYr(a.TotalRevenue), np = prevYr(a.NetIncome); o.revg = rev != null && rp > 0 ? rev / rp - 1 : null; o.nig = ni != null && np > 0 ? ni / np - 1 : null; o.divy = div != null && (mcNow || o.mc) && !o.curMismatch ? -div / (mcNow || o.mc) : null;
  o.year = a.TotalRevenue ? Object.keys(a.TotalRevenue).sort().at(-1) : null; o.has = !!(raw && (Object.keys(a).length || Object.keys(t).length)); return o;
}
function valCard(sym) {
  const w = S.watch.find(x => x.sym === sym), ent = FEAT[sym], lv = LIVE[sym]; if (!w || !ent) return '';
  const Fx = ent.F, B = Fx.B, i = Fx.n - 1, fm = (x, d = 1) => x == null || !isFinite(x) ? '–' : x.toFixed(d), pc = (x, d = 1) => x == null || !isFinite(x) ? '–' : (x * 100).toFixed(d) + '%';
  const sp = key => { try { const s = dtSeries(key); return s && s.v.length >= 3 ? s.v.slice(-48) : null; } catch (e) { return null; } };
  const row = (name, val, tone, note, dtk, spark) => { const tag = dtk ? 'button' : 'div'; return `<${tag}${dtk ? ' data-dt="' + esc(dtk) + '"' : ''} class="sig vrow"><span class="vr-n">${name}${dtk ? ' <span class="muted small">›</span>' : ''}</span><span class="vr-v">${val}</span><span class="vr-d">${note}</span><span class="vr-f">${spark ? wkSpark(spark, true, true) : ''}</span><span class="vr-t">${tone ? pill(tone[0], tone[1]) : ''}</span></${tag}>`; };
  const T = (v, good, bad, lowGood) => v == null || !isFinite(v) ? null : lowGood ? (v <= good ? ['기준 이하', 'mut'] : v >= bad ? ['기준 이상', 'mut'] : ['중간', 'mut']) : (v >= good ? ['기준 이상', 'mut'] : v <= bad ? ['기준 이하', 'mut'] : ['중간', 'mut']);   // 일반적 기준과의 위치일 뿐 좋고 나쁨의 판정이 아님(업종마다 다름)
  let h = `<div class="card"><h2>투자지표 <span class="muted small">업종마다 기준이 다름</span></h2>`;
  const v = valCalc(sym);
  if (w.type === 'etf' && !v.has) return '';   // ETF 는 재무지표가 없다(가격 지표는 신호 근거·차트에 있음)
  if (!v.has) { h += `<p class="small muted" style="margin:10px 0 0">${proxyBase() ? '재무 데이터를 불러오는 중이거나, 이 종목은 야후에 재무 자료가 없습니다.' : '재무 데이터를 받을 실시간 워커 주소가 없어 표시하지 못했습니다.'}</p></div>`; return h; }
  const cur = isKR(sym) ? '₩' : '$', big = x => x == null ? '–' : (Math.abs(x) >= 1e12 ? (x / 1e12).toFixed(2) + '조' : Math.abs(x) >= 1e8 ? (x / 1e8).toFixed(0) + '억' : x.toFixed(0));
  const bigU = x => x == null ? '–' : Math.abs(x) >= 1e12 ? cur + (x / 1e12).toFixed(2) + 'T' : Math.abs(x) >= 1e9 ? cur + (x / 1e9).toFixed(1) + 'B' : cur + (x / 1e6).toFixed(0) + 'M';
  const fair = ent.fair, pf = fair ? lv.price / fair : null;
  h += row('주가 ÷ 영업현금흐름(P/CF)', v.pcf != null ? fm(v.pcf) + '배' : '–', T(v.pcf, 18, 30, true), '영업현금흐름 18배를 적정 멀티플로 사용 (' + (FUND[sym] ? '기준 ' + esc(FUND[sym].asof) : '') + ')');
  h += row('적정가 대비 현재가', pf != null ? (pf * 100).toFixed(0) + '%' : '–', pf == null ? null : pf <= .85 ? ['추정 적정가보다 낮음', 'mut'] : pf >= 1.2 ? ['추정 적정가보다 높음', 'mut'] : ['추정 적정가 부근', 'mut'], fair ? '적정가 ' + fmtPx(sym, fair) + ' (' + ent.fairSrc + ')' : '적정가 계산 불가(현금흐름 부족)');
  const perTxt = v.per === 'neg' ? '적자' : v.per != null ? fm(v.per) + '배' : '–', perNote = (v.per > 0 && v.perMed ? `과거 중앙값 ${fm(v.perMed)}배 대비 ${(v.per / v.perMed * 100).toFixed(0)}%` : '주가 ÷ 12개월 주당순이익') + (v.curMismatch ? ' · 재무 통화 차이로 야후 제공 PER 사용' : '') + (v.perAsof ? ` · EPS ${v.eps != null ? v.eps.toLocaleString('en-US', { maximumFractionDigits: 2 }) : '–'} (${esc(v.perAsof)})` : '');
  h += row('PER', perTxt, typeof v.per === 'number' && v.perMed ? (v.per <= v.perMed * .85 ? ['자기 과거 중앙값보다 낮음(싸다는 뜻 아님)', 'mut'] : v.per >= v.perMed * 1.2 ? ['자기 과거 중앙값보다 높음', 'mut'] : ['자기 과거 중앙값 수준', 'mut']) : null, perNote, 'per:' + sym, sp('per:' + sym));
  const was = (k, f = x => fm(x, 2) + '배') => { const a = v.adj[k], last = ((valRaw(sym) || {}).t || {})[k]; return a ? ` · 현재가 환산(야후 ${esc(a.d)} 값 ${f(a.raw)})` : last && last.length ? ` · 야후 ${esc(last.at(-1)[0])} 값 그대로` : ''; };
  h += row('선행 PER (야후 추정)', v.fper != null ? fm(v.fper) + '배' : '–', null, '추정치라 틀릴 수 있음' + was('ForwardPeRatio'), 'val:' + sym + ':ForwardPeRatio');
  h += row('PBR', v.pbr != null ? fm(v.pbr, 2) + '배' : '–', null, '주가 ÷ 주당순자산' + (v.pbrCalc ? ' · 시가총액÷자기자본(앱 계산)' : was('PbRatio')), 'val:' + sym + ':PbRatio', sp('val:' + sym + ':PbRatio'));
  h += row('ROE (자기자본이익률)', pc(v.roe), T(v.roe, .15, .05), '순이익 ÷ 자기자본 — 15%↑이면 높은 편', 'va:' + sym + ':ROE', sp('va:' + sym + ':ROE'));
  h += '<details style="margin-top:8px"><summary class="small b" style="cursor:pointer">나머지 지표 보기</summary>';
  h += `<h3 style="margin-top:14px">현금흐름·가치 <span class="muted small">(영업현금흐름 중심)</span></h3>`;
  h += row('영업현금흐름 수익률', pc(v.cfy), T(v.cfy, .055, .02), '주당 영업현금흐름 ÷ 주가 (높을수록 주가 대비 현금 창출이 큼)');
  h += row('잉여현금흐름(FCF) 수익률', pc(v.fcfy), T(v.fcfy, .04, 0), '설비투자까지 뺀 현금 ÷ 시가총액. 설비투자 부담도 확인 (추세는 FCF 금액)', 'va:' + sym + ':FCF', sp('va:' + sym + ':FCF'));
  h += row('영업현금흐름 연평균 성장(CAGR)', pc(v.cagr, 0), T(v.cagr, .15, 0), '적정가 계산에 5~20% 범위로 보수 반영', 'va:' + sym + ':OCF', sp('va:' + sym + ':OCF'));
  h += `<h3 style="margin-top:14px">밸류에이션 <span class="muted small">(일반 지표)</span></h3>`;
  h += row('PSR', v.psr != null ? fm(v.psr, 2) + '배' : '–', null, '시가총액 ÷ 매출' + (v.psrCalc ? ' · 앱 계산' : was('PsRatio')), 'val:' + sym + ':PsRatio', sp('val:' + sym + ':PsRatio'));
  h += row('EV/EBITDA', v.evebitda != null ? fm(v.evebitda) + '배' : '–', null, '기업가치(부채 포함) ÷ 영업이익+감가상각' + was('EnterprisesValueEBITDARatio'), 'val:' + sym + ':EnterprisesValueEBITDARatio', sp('val:' + sym + ':EnterprisesValueEBITDARatio'));
  h += row('시가총액', bigU(v.mc), null, v.mcCalc ? '주식 수 × 현재가(앱 계산)' : was('MarketCap', bigU).replace(/^ · /, ''), 'val:' + sym + ':MarketCap');
  h += row('배당수익률', pc(v.divy), null, '연간 배당 지급액 ÷ 시가총액');
  h += `<h3 style="margin-top:14px">재무 건전성 <span class="muted small">(${esc(v.year || '')} 사업연도 기준)</span></h3>`;
  h += row('영업이익률', pc(v.opm), T(v.opm, .2, .05), '영업이익 ÷ 매출', 'va:' + sym + ':OPM', sp('va:' + sym + ':OPM'));
  h += row('순이익률', pc(v.npm), T(v.npm, .15, .03), '순이익 ÷ 매출', 'va:' + sym + ':NPM', sp('va:' + sym + ':NPM'));
  h += row('매출 증가율 (전년 대비)', pc(v.revg), T(v.revg, .1, 0), '', 'va:' + sym + ':REVG', sp('va:' + sym + ':REVG'));
  h += row('순이익 증가율 (전년 대비)', pc(v.nig), T(v.nig, .1, 0), '', 'va:' + sym + ':NIG', sp('va:' + sym + ':NIG'));
  h += row('부채 ÷ 자기자본', v.de != null ? (v.de * 100).toFixed(0) + '%' : '–', T(v.de, 1, 2, true), v.netcash != null ? (v.netcash >= 0 ? '순현금 ' : '순부채 ') + bigU(Math.abs(v.netcash)) : '100% 이하 낮은 편 · 200%↑ 높은 편', 'va:' + sym + ':DE', sp('va:' + sym + ':DE'));
  h += '</details>';
  h += `<p class="small muted" style="margin:10px 0 0">업종마다 기준이 다릅니다. 야후 파이낸스 재무 자료 기준(지연·오류 가능).</p></div>`;
  return h;
}

/* ───────── 종목: 신호 근거(추세 + 가치 신호를 합쳐 보여 줌) ───────── */
function sigStats(sym) {
  const ent = FEAT[sym]; if (!ent) return null;
  const Fx = ent.F, prm = params(), by = new Map();
  for (const L of ['P', 'D']) for (const r of E.explain(Fx, L, prm)) { if (r.na || r.id.startsWith('man_')) continue; const o = by.get(r.id); if (!o || (r.on && !o.on)) by.set(r.id, r); }
  const all = [...by.values()]; return { on: all.filter(r => r.on && r.type !== 'warn'), warn: all.filter(r => r.on && r.type === 'warn') };
}
function signalCard(sym, sm) {
  const ent = FEAT[sym], lv = LIVE[sym]; if (!ent || !lv) return '';
  const Fx = ent.F, prm = params(), by = new Map();
  for (const L of ['P', 'D']) for (const r of E.explain(Fx, L, prm)) { if (r.na || r.id.startsWith('man_')) continue; const o = by.get(r.id); if (!o || (r.on && !o.on)) by.set(r.id, r); }
  const all = [...by.values()], on = all.filter(r => r.on && r.type !== 'warn'), warn = all.filter(r => r.on && r.type === 'warn'), off = all.filter(r => !r.on && r.type !== 'warn');
  const li = r => `<div class="small" style="padding:3px 0"><span class="${r.type === 'warn' ? 'neg' : 'pos'}">●</span> ${esc(r.label)} <span class="muted">— ${esc(r.detail)}</span></div>`;
  return `<div class="card"><h2>신호 근거 <span class="muted small">통합 ${lv.lens.C.score}점 · 추세 ${lv.lens.P.score} · 가치 ${lv.lens.D.score}</span></h2><div class="small b">켜진 신호 ${on.length}개</div>${on.map(li).join('') || '<div class="small muted">켜진 신호 없음</div>'}${warn.length ? '<div class="small b" style="margin-top:8px">주의</div>' + warn.map(li).join('') : ''}<details style="margin-top:8px"><summary class="small b" style="cursor:pointer">아직 안 켜진 신호 ${off.length}개</summary>${off.map(r => `<div class="small muted" style="padding:2px 0">○ ${esc(r.label)} — ${esc(r.detail)}</div>`).join('')}</details>${sm ? `<details style="margin-top:8px"><summary class="small b" style="cursor:pointer">이 종목의 과거 신호 성과: 60일 뒤 오름 ${F.p0(sm.h[60].win)} (아무 날 ${F.p0(sm.h[60].baseWin)})</summary><dl class="kv"><dt>신호 횟수</dt><dd>${esc(sm.n)}회</dd><dt>60일 평균 수익</dt><dd>${F.pct(sm.h[60].mean)} <span class="muted small">(아무 날 ${F.pct(sm.h[60].baseMean)})</span></dd><dt>120일 뒤 오름</dt><dd>${F.p0(sm.h[120].win)}</dd><dt>신호 후 60일 내 최대 낙폭(중앙값)</dt><dd class="neg">${F.pct(sm.mae)}</dd></dl></details>` : ''}</div>`;
}

/* ───────── 종목 추가(검색) ───────── */
const LEV_GUESS = { SOXL: 3, TQQQ: 3, UPRO: 3, TECL: 3, FNGU: 3, UDOW: 3, TNA: 3, QLD: 2, SSO: 2, USD: 2, ROM: 2, UWM: 2 };
const POPULAR = [['AAPL', '애플'], ['AVGO', '브로드컴'], ['AMD', 'AMD'], ['NFLX', '넷플릭스'], ['PLTR', '팔란티어'], ['COIN', '코인베이스'], ['MSTR', '스트래티지'], ['SMH', '반도체 ETF'], ['VOO', 'S&P500 ETF'], ['SCHD', '배당 ETF'], ['TSM', 'TSMC'], ['035420.KS', 'NAVER'], ['005380.KS', '현대차']];
let SR = [];
// 한글 별칭: 검색 서비스가 모르는 흔한 줄임말과, 서버에 못 닿을 때의 최소 목록
const KO_ALIAS = [['속슬', 'SOXL', 'etf'], ['티큐', 'TQQQ', 'etf'], ['큐엘디', 'QLD', 'etf'], ['삼성전자', '005930.KS', 'stock'], ['삼전', '005930.KS', 'stock'], ['SK하이닉스', '000660.KS', 'stock'], ['하이닉스', '000660.KS', 'stock'], ['네이버', '035420.KS', 'stock'], ['현대차', '005380.KS', 'stock'], ['카카오', '035720.KS', 'stock'], ['코덱스200', '069500.KS', 'etf'], ['엔비디아', 'NVDA', 'stock'], ['테슬라', 'TSLA', 'stock'], ['애플', 'AAPL', 'stock'], ['아마존', 'AMZN', 'stock'], ['마이크로소프트', 'MSFT', 'stock'], ['구글', 'GOOGL', 'stock'], ['메타', 'META', 'stock'], ['브로드컴', 'AVGO', 'stock'], ['팔란티어', 'PLTR', 'stock']];
const aliasHits = q => { const k = q.replace(/\s+/g, '').toUpperCase(); return /[가-힣]/.test(q) && k.length >= 2 ? KO_ALIAS.filter(a => a[0].toUpperCase().startsWith(k)).map(a => ({ sym: a[1], name: a[0], type: a[2], ex: '' })) : []; };
function openAddModal() {
  openModal(`<h2>종목 추가 <button class="btn sm" data-close>닫기</button></h2><label class="f">이름이나 티커 검색<input id="qSym" autocomplete="off" placeholder="예: 엔비디아, NVDA, 삼성전자, SOXL"></label><div id="qRes" class="small muted">검색어를 입력하세요 (미국·한국 주식/ETF). 한국 종목은 <b>005930.KS</b>(코스피) · <b>.KQ</b>(코스닥) 형식입니다.</div><h3>자주 찾는 종목</h3><div class="chips" style="flex-wrap:wrap">${POPULAR.map(p => `<button class="chip" data-padd="${p[0]}|${p[1]}">${esc(p[1])}</button>`).join('')}</div>`);
}
let qT; function qSearch(q) {
  clearTimeout(qT); const el = $('#qRes'); if (!el) return; q = q.trim(); if (!q) { el.innerHTML = '검색어를 입력하세요.'; return; }
  qT = setTimeout(async () => {
    const b = proxyBase(), local = aliasHits(q), list = items => { const seen = new Set(); SR = items.filter(x => !seen.has(x.sym) && seen.add(x.sym)).slice(0, 8); return SR.map((x, i) => `<button class="act" style="grid-template-columns:1fr auto;padding:9px 12px;margin-bottom:6px" data-psr="${i}"><div><b>${esc(/\.K[SQ]$/.test(x.sym) ? x.name : x.sym)}</b> <span class="muted small">${esc(/\.K[SQ]$/.test(x.sym) ? x.sym : x.ex)}</span><div class="small muted">${esc(/\.K[SQ]$/.test(x.sym) ? x.ex : x.name)}</div></div>${pill(x.type === 'etf' ? 'ETF' : '주식')}</button>`).join(''); }; const direct = /^[A-Za-z0-9.^=-]{1,12}$/.test(q) ? `<button class="btn sm" data-padd="${esc(q.toUpperCase())}|">‘${esc(q.toUpperCase())}’ 티커로 바로 추가</button>` : '';
    if (!b) { el.innerHTML = (list(local) || '검색 서버 주소가 없어 티커 직접 입력만 가능합니다.') + '<div style="margin-top:6px">' + direct + '</div>'; return; }
    el.innerHTML = '검색 중…';
    try { const j = await jget(b + '/api/search?q=' + encodeURIComponent(q), 8000); if ($('#qSym') && $('#qSym').value.trim() !== q) return; el.innerHTML = (list((j.items || []).length ? j.items : local) || '<div class="muted">검색 결과가 없습니다.</div>') + (direct ? '<div style="margin-top:6px">' + direct + '</div>' : ''); }
    catch (e) { el.innerHTML = (list(local) || '검색에 실패했습니다. 티커를 직접 추가할 수 있습니다.') + '<div style="margin-top:6px">' + direct + '</div>'; }
  }, 350);
}
// 미국 종목이면 서버의 옵션·수급 수집 대상에 등록(실패해도 앱 사용에는 영향 없음, 다음 수집부터 자료가 생김)
function trackSym(sym) { if (/^[A-Z]{1,5}(-[A-Z])?$/.test(sym) && proxyBase()) fetch(proxyBase() + '/api/track?s=' + sym).catch(() => { }); }
async function addWatch(sym, type, name) {
  sym = String(sym || '').trim().toUpperCase(); if (!/^[A-Z0-9.^=-]{1,12}$/.test(sym)) return;
  if (!S.watch.find(x => x.sym === sym)) { const lev = LEV_GUESS[sym] || (/\.K[SQ]$/.test(sym) && /레버리지|인버스2X/.test(name || '') ? 2 : 1), w = { sym, lev, type: type || (lev > 1 ? 'etf' : 'stock'), beta: 1 }; if (isKR(sym) || /[가-힣]/.test(name || '')) w.name = name || sym; S.watch.push(w); }
  trackSym(sym); curSym = sym; save(); closeModal(); view = 'stock'; render(); setStatus(sym + ' 이력 수집 중…'); await syncLive([sym]); setStatus(''); recompute(); render(); maybeBacktest(true); ensureFundRaw(sym);
}

/* ───────── 넓은 표(6열↑)는 좁은 화면에서 카드형으로 보이게 라벨을 붙인다 ───────── */
function a11yDt() { document.querySelectorAll('[data-dt]:not(button):not(a):not([tabindex])').forEach(e => { e.tabIndex = 0; if (e.tagName !== 'TR' && !e.getAttribute('role')) e.setAttribute('role', 'button'); }); }
function stackTables() {
  a11yDt();
  document.querySelectorAll('.tw > table:not([data-stk])').forEach(t => {
    const ths = [...t.querySelectorAll('thead th')]; if (ths.length < 6 || t.querySelectorAll('tbody tr').length > 5) { t.dataset.stk = '0'; return; }
    const lab = ths.map(x => x.innerHTML.replace(/<br\s*\/?>/gi, ' ').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim());
    t.querySelectorAll('tbody tr').forEach(tr => [...tr.children].forEach((td, i) => { if (i && lab[i]) { td.dataset.lab = lab[i]; td.innerHTML = '<span class="v">' + td.innerHTML + '</span>'; } }));
    t.classList.add('stk'); t.dataset.stk = '1';
  });
}
try { new MutationObserver(stackTables).observe(document.querySelector('main'), { childList: true, subtree: true }); } catch (e) { }

/* ───────── 화면 구성 도우미: 제목으로 카드를 찾아 원하는 순서로 재배치(카드가 있던 자리를 그대로 채움) ───────── */
function reorderCards(el, keys) {
  const kids = [...el.children], head = k => { const h = k.querySelector(':scope > h2, :scope > summary'); return h ? h.textContent : ''; };
  const slots = [], picked = [];
  kids.forEach((k, i) => { const t = head(k), idx = keys.findIndex(x => t.includes(x)); if (idx >= 0) { slots.push(i); picked.push([idx, k]); } });
  if (picked.length < 2) return;
  picked.sort((a, b) => a[0] - b[0]);
  const out = kids.slice(); slots.forEach((slot, n) => { out[slot] = picked[n][1]; });
  out.forEach(k => el.appendChild(k));
}
/* ───────── 종목: 고점 대비 하락 카드(52주 고점·전고점·역대 낙폭) ───────── */
function ddEpisodes(c, thr) {   // 가격은 유한한 양수만 들어온다고 가정(호출 전에 정리)   // 고점→바닥→회복 구간 중 낙폭이 thr 이상인 것
  const eps = []; let pk = 0, tr = 0, inDD = false;
  for (let i = 1; i < c.length; i++) {
    if (c[i] >= c[pk]) { if (inDD) { eps.push({ pk, tr, rec: i }); inDD = false; } pk = i; tr = i; }
    else { if (!inDD) { inDD = true; tr = i; } if (c[i] < c[tr]) tr = i; }
  }
  if (inDD) eps.push({ pk, tr, rec: null });
  return eps.map(e => ({ ...e, depth: c[e.tr] / c[e.pk] - 1 })).filter(e => e.depth <= -thr + 1e-9);
}
function ddCard(sym) {
  const s0 = PX[sym], w = S.watch.find(x => x.sym === sym); if (!s0 || s0.c.length < 60) return '';
  const ok = s0.c.map((v, i) => isFinite(v) && v > 0 ? i : -1).filter(i => i >= 0), c = ok.map(i => s0.c[i]), d = ok.map(i => s0.d[i]); if (c.length < 60) return '';
  const n = c.length, last = c[n - 1], i52 = Math.max(0, n - 252), hi52 = maxOf(c.slice(i52)), lo52 = minOf(c.slice(i52));
  const ia = c.indexOf(maxOf(c)), ath = c[ia], i52h = i52 + c.slice(i52).indexOf(hi52), days = (a, b) => Math.round((Date.parse(d[b]) - Date.parse(d[a])) / 864e5);
  const eps = ddEpisodes(c, w && w.lev > 1 ? .3 : .15), mdd = ddEpisodes(c, 0).reduce((m, e) => (e.depth < m.depth ? e : m), { depth: 0 }), top = [...eps].sort((x, y) => x.depth - y.depth).slice(0, 5), pos = hi52 > lo52 ? (last - lo52) / (hi52 - lo52) : 1;
  const dd52 = last / hi52 - 1, ddA = last / ath - 1;
  return `<div class="card"><h2>고점 대비 하락 <span class="muted small">52주 고점 ${F.pct(dd52)} · 역대 최고 ${F.pct(ddA)}</span></h2>
  <dl class="kv"><dt>현재가</dt><dd>${fmtPx(sym, last)}</dd><dt>52주 고점 (${esc(d[i52h])})</dt><dd>${fmtPx(sym, hi52)} · <b class="${cls(dd52)}">${F.pct(dd52)}</b></dd><dt>전고점 = 역대 최고 (${esc(d[ia])})</dt><dd>${fmtPx(sym, ath)} · <b class="${cls(ddA)}">${F.pct(ddA)}</b></dd><dt>전고점 이후</dt><dd>${ia === n - 1 ? '오늘이 신고가' : days(ia, n - 1).toLocaleString() + '일 경과'}</dd><dt>52주 저점 대비</dt><dd class="${cls(last / lo52 - 1)}">${F.pct(last / lo52 - 1)}</dd><dt>역대 최대 낙폭</dt><dd><b class="neg">${F.pct(mdd.depth)}</b>${mdd.pk != null && mdd.depth ? ` <span class="muted small">(${esc(d[mdd.pk])} → ${esc(d[mdd.tr])})</span>` : ''}</dd></dl>
  <div style="margin:10px 0 4px"><div class="small muted" style="display:flex;justify-content:space-between"><span>52주 저점 ${fmtPx(sym, lo52)}</span><span>52주 고점 ${fmtPx(sym, hi52)}</span></div><div class="bar"><i style="width:${Math.round(Math.min(1, Math.max(0, pos)) * 100)}%"></i></div><div class="small muted" style="margin-top:2px">52주 범위 안에서 ${Math.round(Math.min(1, Math.max(0, pos)) * 100)}% 위치</div></div>
  <div class="row" style="margin:8px 0"><button class="btn sm" data-dt="dd:${esc(sym)}">하락률 추이 보기</button></div>
  ${top.length ? `<h3>과거 큰 하락 구간 (${w && w.lev > 1 ? '-30%' : '-15%'} 이상, 깊은 순)</h3><div class="tw"><table><thead><tr><th>고점일</th><th>바닥일</th><th class="n">하락</th><th class="n">회복</th></tr></thead><tbody>${top.map(e => `<tr><td>${esc(d[e.pk])}</td><td>${esc(d[e.tr])}</td><td class="n neg">${F.pct(e.depth, 0)}</td><td class="n">${e.rec == null ? '<span class="muted">진행 중</span>' : days(e.pk, e.rec).toLocaleString() + '일'}</td></tr>`).join('')}</tbody></table></div><p class="small muted" style="margin:6px 0 0">회복 = 고점 가격을 다시 되찾기까지 걸린 기간</p>` : '<p class="small muted" style="margin:0">기준 이상의 큰 하락 구간이 없었습니다.</p>'}</div>`;
}

/* ───────── 주요 뉴스(참고 정보, 점수·신호에는 쓰지 않음) ─────────
   선별은 워커(worker/news.js)가 한다: 주요 통신·경제 매체만, 의견·홍보성 제목 제외, 사건성이 있거나 두 매체 이상이 다룬 기사만. 제목·출처·링크는 원문 그대로. */
const NEWS = {};   // 키 → { at, d, busy, failAt }  (d 는 마지막으로 받은 선별 결과)
const NEWS_IDB = () => IDB.set('news', Object.fromEntries(Object.entries(NEWS).filter(([, o]) => o.d).sort((a, b) => b[1].at - a[1].at).slice(0, 40).map(([k, o]) => [k, { at: o.at, d: o.d }])));
const newsItems = a => Array.isArray(a) ? a.slice(0, 6).filter(x => x && typeof x.title === 'string' && /^https:\/\//i.test(String(x.link)) && isFinite(+x.t)).map(x => ({ title: String(x.title).slice(0, 200), link: String(x.link), src: String(x.src || '').slice(0, 40), t: +x.t, n: Math.min(9, Math.max(1, +x.n || 1)) })) : null;
async function loadNews(key, path) {
  const o = NEWS[key] || (NEWS[key] = {}), b = proxyBase(); if (!b || o.busy || (o.d && Date.now() - o.at < 10 * 6e4) || (o.failAt && Date.now() - o.failAt < 2 * 6e4)) return;
  o.busy = true;
  try {
    const j = await jget(b + path, 15000), d = key === 'm' ? { us: newsItems(j.us), kr: newsItems(j.kr), fed: newsItems(j.fed) } : { items: newsItems(j.items) };
    if (Object.values(d).every(v => v == null)) throw new Error('empty');
    o.d = d; o.at = Date.now(); o.failAt = 0; NEWS_IDB();
  } catch (e) { o.failAt = Date.now(); }
  finally { o.busy = false; if (view === 'stock' || view === 'market') softRender(); trnFetch(); }
}
const newsAgo = t => { const m = Math.max(0, Math.round((Date.now() / 1000 - t) / 60)); return m < 60 ? Math.max(1, m) + '분 전' : m < 1440 ? Math.floor(m / 60) + '시간 전' : Math.floor(m / 1440) + '일 전'; };
/* 번역: 영어 제목은 워커의 번역 기능(Cloudflare Workers AI, 무료 한도 안)으로 한국어 번역을 받아 원문 아래에 작게 붙인다. 원문 제목은 그대로 두고, 번역 실패 시 원문만 보인다 */
const TRN = { map: {}, busy: false, fail: 0 };
const isEn = s => !/[ㄱ-ㅎ가-힣]/.test(s);
try { Object.assign(TRN.map, JSON.parse(localStorage.getItem('dv_trn') || '{}')); } catch (e) { }
const newsRow = x => `<div class="newsrow"><a class="nt" href="${esc(safeUrl(x.link))}" target="_blank" rel="noopener noreferrer">${esc(x.title)}</a>${TRN.map[x.title] ? `<span class="small ntr">번역 · ${esc(TRN.map[x.title])}</span>` : ''}<span class="small muted">${esc(x.src)}${x.n > 1 ? ' · ' + x.n + '개 매체 보도' : ''} · ${esc(newsAgo(x.t))}</span></div>`;
async function trnFetch() {
  const b = proxyBase(); if (!b || TRN.busy || TRN.fail >= 3) return;
  const titles = [...new Set(Object.values(NEWS).flatMap(o => o.d ? [].concat(...Object.values(o.d)).filter(Boolean) : []).map(x => x.title))].filter(s => isEn(s) && TRN.map[s] == null).slice(0, 24); if (!titles.length) return;
  TRN.busy = true;
  try {
    for (let i = 0; i < titles.length; i += 8) {
      const part = titles.slice(i, i + 8), j = await jget(b + '/api/tr?' + part.map(s => 'q=' + encodeURIComponent(s)).join('&'), 20000);
      part.forEach((s, k) => { const v = j.items && j.items[k]; if (typeof v === 'string' && v) TRN.map[s] = v.slice(0, 300); });
    }
    TRN.fail = 0;
    try { const e = Object.entries(TRN.map).slice(-300); localStorage.setItem('dv_trn', JSON.stringify(Object.fromEntries(e))); } catch (x) { }
  } catch (x) { TRN.fail++; }
  TRN.busy = false; if (view === 'stock' || view === 'market') softRender();
}
const NEWS_NOTE = '<p class="small muted" style="margin:8px 0 0">주요 매체의 믿을 만한 매체의 기사 · 제목은 원문 그대로, 번역은 자동 번역(눌러서 원문)</p>';
function newsState(o, shown) { return shown ? '' : o.busy || !o.d && !o.failAt ? '<p class="small muted" style="margin:0">불러오는 중…</p>' : !o.d ? '<p class="small muted" style="margin:0">뉴스를 불러오지 못했습니다. 잠시 뒤 다시 시도합니다.</p>' : ''; }
function newsCard(w) {
  const kr = isKR(w.sym), key = w.sym, path = `/api/news?s=${encodeURIComponent(w.sym)}${kr && w.name ? '&n=' + encodeURIComponent(w.name) : ''}${w.type === 'etf' ? '&t=etf' : ''}`;
  loadNews(key, path); trnFetch(); const o = NEWS[key] || {}, it = o.d && o.d.items;
  const sum = it ? (it.length ? it.length + '건 · 최신 ' + esc(it[0].src) + ' ' + esc(newsAgo(Math.max(...it.map(x => x.t)))) : '최근 4일 기사 없음') : '';
  return `<div class="card"><h2>주요 뉴스 <span class="muted small">${sum}</span></h2>${it && it.length ? it.map(newsRow).join('') : it ? '<p class="small muted" style="margin:0">최근 4일 안에 믿을 만한 매체의 기사가 없습니다.</p>' : newsState(o, false)}${NEWS_NOTE}</div>`;
}
function newsMarketCard() {
  loadNews('m', '/api/news?m=1'); trnFetch(); const o = NEWS.m || {}, d = o.d, sec = (nm, a) => a == null ? `<h3 class="newsh">${nm}</h3><p class="small muted" style="margin:0">불러오지 못했습니다.</p>` : a.length ? `<h3 class="newsh">${nm}</h3>${a.map(newsRow).join('')}` : '';
  const body = d ? (sec('연준 공식 발표(최근 7일)', d.fed) + sec('미국 시장', d.us) + sec('한국 시장', d.kr)) || '<p class="small muted" style="margin:0">최근 하루 안에 중요한 기사가 없습니다.</p>' : newsState(o, false);
  return `<div class="card full"><h2>시장 주요 뉴스 <span class="muted small">${d ? '최근 하루' : ''}</span></h2>${body}${NEWS_NOTE}</div>`;
}

/* ───────── 추천·내 매매의 실제 결과(이 기기에 쌓인 기록) ─────────
   · 앱이 낸 새 매수 신호(S.ledger): 신호가에 샀다면 20·60거래일 뒤와 지금까지의 수익률, 같은 기간 시장(나스닥 ETF, 한국 종목은 KOSPI)과 비교
   · 내 매도 기록: 판 가격 대비 지금 가격(더 올랐으면 일찍 판 것), 매수 기록: 체결가 대비 지금 */
function ledgerReview() {
  const bars = s => PX[s] && PX[s].c.length ? PX[s] : null, idx = (a, d) => { const i = a.d.findIndex(x => x >= d); return i; };
  const fwd = (sym, date, px, k) => { const a = bars(sym); if (!a) return null; const i = idx(a, date); if (i < 0 || i + k >= a.c.length) return null; return a.c[i + k] / px - 1; };
  const bench = (sym, date, k) => { const b = isKR(sym) ? '^KS11' : 'QQQ', a = bars(b); if (!a) return null; const i = idx(a, date); if (i < 0 || i + k >= a.c.length) return null; return a.c[i + k] / a.c[i] - 1; };
  const sig = (S.ledger || []).filter(e => e.L === 'C' && bars(e.sym)), pc = v => v == null ? '<span class="muted">대기</span>' : `<span class="${cls(v)}">${F.pct(v)}</span>`;
  const rows = sig.map(e => ({ e, n: priceOf(e.sym) / e.px - 1, r20: fwd(e.sym, e.date, e.px, 20), r60: fwd(e.sym, e.date, e.px, 60), b20: bench(e.sym, e.date, 20), b60: bench(e.sym, e.date, 60) })).sort((a, b) => b.e.date.localeCompare(a.e.date));
  const sum = k => { const d = rows.filter(r => r['r' + k] != null && r['b' + k] != null); if (!d.length) return null; const avg = a => a.reduce((x, y) => x + y, 0) / a.length; return { n: d.length, win: d.filter(r => r['r' + k] > 0).length / d.length, avg: avg(d.map(r => r['r' + k])), bavg: avg(d.map(r => r['b' + k])), beat: d.filter(r => r['r' + k] > r['b' + k]).length / d.length }; };
  const s20 = sum(20), s60 = sum(60);
  let h = `<h3>추천 신호의 실제 결과 <span class="muted small">이 기기에 기록된 새 매수 신호 ${rows.length}건</span></h3>`;
  if (!rows.length) h += '<p class="small muted" style="margin:0">아직 기록된 신호가 없습니다. 새 매수 신호가 켜진 날 앱을 열면 그 가격으로 기록됩니다.</p>';
  else {
    h += [[20, s20], [60, s60]].map(([k, s]) => `<div style="padding:6px 0;border-bottom:1px solid var(--line)"><b>${k}거래일 뒤</b><div class="small">${s ? `${s.n}건 중 오른 비율 <b>${F.p0(s.win)}</b> · 평균 <b class="${cls(s.avg)}">${F.pct(s.avg)}</b><div class="muted">같은 기간 시장 ${F.pct(s.bavg)} · 시장보다 나은 비율 ${F.p0(s.beat)}</div>` : '<span class="muted">결과 대기(20거래일이 지나야 나옵니다)</span>'}</div></div>`).join('');
    h += `<div style="margin-top:8px">${rows.slice(0, 8).map(r => `<div class="row small" style="display:grid;grid-template-columns:3.2em minmax(0,1fr) auto auto auto;gap:6px;align-items:baseline;padding:6px 0;border-bottom:1px solid var(--line)"><span class="muted">${esc(r.e.date.slice(5))}</span><span style="min-width:0"><b>${esc(r.e.sym)}</b> ${esc(r.e.k)}차<span class="muted" style="display:block">${fmtPx(r.e.sym, r.e.px)}</span></span><span class="n">지금<br>${pc(r.n)}</span><span class="n">20일<br>${pc(r.r20)}</span><span class="n">60일<br>${pc(r.r60)}</span></div>`).join('')}</div><p class="small muted" style="margin:6px 0 0">신호가 대비 수익률 · 20·60거래일이 지나야 값이 나옵니다(그 전에는 ‘대기’)</p>`;
  }
  const J = (S.journal || []).filter(j => priceOf(j.sym) != null && j.px > 0), sells = J.filter(j => j.side === 'sell'), buys = J.filter(j => j.side === 'buy');
  if (sells.length || buys.length) {
    const up = sells.filter(j => priceOf(j.sym) > j.px).length, gain = buys.filter(j => priceOf(j.sym) > j.px).length;
    h += `<h3>내 매매 기록의 결과 <span class="muted small">체결가와 지금 가격 비교</span></h3><dl class="kv">${buys.length ? `<dt>매수 ${buys.length}건</dt><dd>지금 체결가보다 높음 <b>${gain}건</b></dd>` : ''}${sells.length ? `<dt>매도 ${sells.length}건</dt><dd>판 뒤 더 오름 <b>${up}건</b> <span class="muted small">(일찍 판 셈) · 더 내림 ${sells.length - up}건</span></dd>` : ''}</dl>`;
  }
  return h;
}

/* ───────── 추가 기능 4가지(2026-12-10): 오늘 한 줄 요약 · 보유 종목 실적 D-day · 배당·분할 일정 · 종목 비교 ───────── */
// 1) 오늘 한 줄 요약: 오늘 움직임 + 시장 대비 + 왜 움직였나(시장·실적·뉴스) + 오늘 차트 특징(갭·꼬리·거래량·이동평균·신고가 등)
function daySummary(w, bars, ta, ctx) {
  const a = PX[w.sym]; if (!a || a.c.length < 22) return '';
  const c = a.c, n = c.length, d1 = c[n - 1] / c[n - 2] - 1, d5 = c[n - 1] / c[n - 6] - 1, d21 = c[n - 1] / c[n - 22] - 1, lev = w.lev > 1 ? w.lev : (w.beta > 0 ? w.beta : 1);
  const bs = isKR(w.sym) ? '^KS11' : (w.sym === 'QQQ' ? 'SPY' : 'QQQ'), b = PX[bs], bn = { '^KS11': 'KOSPI', QQQ: '나스닥', SPY: 'S&P500' }[bs];
  const bm = b && b.c.length > 2 && b.d.at(-1) === a.d.at(-1) ? b.c.at(-1) / b.c.at(-2) - 1 : null, rel = bm != null ? d1 - bm : null, exp = bm != null ? bm * lev : null, resid = exp != null ? d1 - exp : null;
  const hi = Math.max(...c.slice(-252)), dd = c[n - 1] / hi - 1, pct = v => (v >= 0 ? '+' : '') + (v * 100).toFixed(1) + '%';
  const why = [], chart = [];   // 왜 움직였나(자료로 확인되는 것만) · 오늘 차트 특징
  // 시장 대비
  let verdict = '';
  if (resid != null) {
    verdict = Math.abs(resid) < 0.01 ? `${bn} 움직임(${pct(bm)})과 거의 같이 움직임` : resid > 0 ? `${bn}(${pct(bm)})보다 강함 — 종목 자체 요인 가능성` : `${bn}(${pct(bm)})보다 약함 — 종목 자체 요인 가능성`;
    if (Math.abs(resid) >= 0.01) why.push(`${bn} ${pct(bm)}${lev !== 1 ? ` × ${lev}` : ''} 기준 예상 ${pct(exp)} → 실제 ${pct(d1)} (차이 ${(resid >= 0 ? '+' : '') + (resid * 100).toFixed(1)}%p)`); else why.push(`${bn} ${pct(bm)} 와 같은 방향·크기라 시장 영향이 대부분`);
  }
  // 실적
  const pf = POS[posFile(w.sym)], last = pf && pf.earn && pf.earn.past && pf.earn.past[0], nx = pf && pf.earn && pf.earn.next, ed = nx && nx.d ? daysLeft(nx.d) : null;
  if (last && (Date.parse(a.d.at(-1)) - Date.parse(last.d)) / 864e5 <= 2 && Date.parse(a.d.at(-1)) >= Date.parse(last.d)) why.unshift(`최근 실적 발표(${last.d.slice(5)})${last.surprise != null ? ` — 예상 대비 ${last.surprise >= 0 ? '+' : ''}${last.surprise}%` : ''}`);
  else if (ed != null && ed >= 0 && ed <= 7) why.push(`실적 발표 ${ed === 0 ? '오늘' : 'D-' + ed} — 발표 전후 변동 확대 주의`);
  // 뉴스
  const nw = NEWS[w.sym] && NEWS[w.sym].d && NEWS[w.sym].d.items || [], recent = nw.filter(x => Date.now() / 1000 - x.t < 2 * 86400).slice(0, 2);
  for (const x of recent) why.push(`뉴스 · ${TRN.map[x.title] || x.title} (${x.src})`);
  if (!recent.length && Math.abs(d1) >= 0.03) why.push('최근 이틀 주요 뉴스 없음 — 시장·업종 흐름일 가능성');
  // 오늘 차트
  if (bars && !bars.line && bars.c.length > 60 && String(bars.d.at(-1)).slice(0, 10) === a.d.at(-1)) {
    const m = bars.c.length - 1, o = bars.o[m], H = bars.h[m], Lw = bars.l[m], C = bars.c[m], pc = bars.c[m - 1], I = indicators(bars);
    const gap = o / pc - 1; if (Math.abs(gap) >= 0.015) chart.push(`${gap > 0 ? '갭 상승' : '갭 하락'} ${pct(gap)}${(gap > 0 ? C < pc : C > pc) ? ' → 장중 갭을 메움' : ''}`);
    if (H > Lw) { const pos = (C - Lw) / (H - Lw); if (pos >= .8 && C > o) chart.push('고가 근처 마감(매수세 강함)'); else if (pos <= .2 && C < o) chart.push('저가 근처 마감(매도세 강함)'); else if ((H - Math.max(o, C)) / (H - Lw) > .5 && H / Lw - 1 > .015) chart.push('윗꼬리 김(고점에서 밀림)'); else if ((Math.min(o, C) - Lw) / (H - Lw) > .5 && H / Lw - 1 > .015) chart.push('아랫꼬리 김(저점에서 받침)'); }
    const vs = bars.v.slice(m - 20, m).filter(x => x > 0); if (vs.length > 10 && bars.v[m] > 0) { const r = bars.v[m] / (vs.reduce((s, x) => s + x, 0) / vs.length); if (r >= 1.5) chart.push(`거래량 평소(20일)의 ${r.toFixed(1)}배`); else if (r <= .6) chart.push('거래량 평소보다 적음'); }
    for (const p of [20, 50, 200]) { const s = I.ma[p]; if (s[m] != null && s[m - 1] != null) { if (bars.c[m - 1] < s[m - 1] && C > s[m]) chart.push(`${p}일선 위로 돌파`); else if (bars.c[m - 1] > s[m - 1] && C < s[m]) chart.push(`${p}일선 아래로 이탈`); } }
    if (C > Math.max(...bars.h.slice(m - 252, m))) chart.push('52주 신고가'); else if (C < Math.min(...bars.l.slice(m - 252, m))) chart.push('52주 신저가');
    const up = I.bb.up[m], dn = I.bb.dn[m]; if (up != null && C > up) chart.push('볼린저 상단 위(단기 과열 구간)'); else if (dn != null && C < dn) chart.push('볼린저 하단 아래(단기 과매도 구간)');
    const r = I.rsi[m]; if (r != null) { if (r >= 70) chart.push(`RSI ${r.toFixed(0)} 과열권`); else if (r <= 30) chart.push(`RSI ${r.toFixed(0)} 과매도권`); }
    if (ta && ta.levels) { for (const q of ta.levels.res || []) if (pc < q.p && C >= q.p) { chart.push(`저항선 ${fmtPx(w.sym, q.p)} 돌파`); break; } for (const q of ta.levels.sup || []) if (pc > q.p && C <= q.p) { chart.push(`지지선 ${fmtPx(w.sym, q.p)} 이탈`); break; } }
  }
  const l1 = `${F.pct(d1)} 오늘${rel != null ? ` · ${bn} 대비 ${(rel >= 0 ? '+' : '') + (rel * 100).toFixed(1)}%p` : ''}`;
  const l2 = `최근 5일 ${F.pct(d5)} · 1개월 ${F.pct(d21)} · 52주 고점 대비 ${F.pct(dd)}`;
  // ── 종목 탭 전체 종합(신호·추세·위치·일정·옵션·수급·내부자·가치·내 상태) ──
  const ck = [], add = (tone, name, text) => { if (text) ck.push([tone, name, text]); }, cx = ctx || {}, p = cx.p, lv = cx.lv, px = lv ? lv.price : c[n - 1], fx = v => fmtPx(w.sym, v);
  const ss = sigStats(w.sym); if (ss) add(ss.warn.length ? 'warn' : ss.on.length >= 3 ? 'good' : 'mut', '신호', `켜진 신호 ${ss.on.length}개 · 경고 ${ss.warn.length}개${ss.warn[0] ? ' (' + ss.warn[0].label + ')' : ''}${lv ? ` · 통합 ${lv.lens.C.score}점(추세 ${lv.lens.P.score} · 가치 ${lv.lens.D.score})` : ''}`);
  if (ta && bars) {
    const m = ta.ma || {}, A = ta, slope = A.ma200prev && m[200] ? (m[200] > A.ma200prev ? '상승' : '하락') : null;
    const tr = !m[200] || !m[50] ? null : A.close > m[200] && A.close > m[50] && slope === '상승' ? ['good', '상승 추세'] : A.close < m[200] && A.close < m[50] ? ['bad', '하락 추세'] : ['warn', '방향 혼재'];
    if (tr) add(tr[0], '추세', `${tr[1]} · 50일선 대비 ${F.pct(A.close / m[50] - 1)} · 200일선 대비 ${F.pct(A.close / m[200] - 1)}${slope ? ' · 200일선 ' + slope : ''}`);
    const res = (A.levels && A.levels.res || []).filter(q => q.p > A.close).sort((x, y) => x.p - y.p)[0], sup = (A.levels && A.levels.sup || []).filter(q => q.p < A.close).sort((x, y) => y.p - x.p)[0];
    if (res || sup) add('mut', '가격대', `${sup ? '가까운 지지 ' + fx(sup.p) + '(' + F.pct(sup.p / A.close - 1) + ')' : ''}${sup && res ? ' · ' : ''}${res ? '가까운 저항 ' + fx(res.p) + '(' + F.pct(res.p / A.close - 1) + ')' : ''}`);
    const L2 = bars.c.length - 1; if (A.down && A.down.brk != null && L2 - A.down.brk <= 5) add('good', '추세선', `내려오던 저항선을 ${L2 - A.down.brk === 0 ? '오늘' : (L2 - A.down.brk) + '일 전'} 돌파`); if (A.up && A.up.brk != null && L2 - A.up.brk <= 5) add('bad', '추세선', `올라오던 지지선을 ${L2 - A.up.brk === 0 ? '오늘' : (L2 - A.up.brk) + '일 전'} 이탈`);
  }
  { const lo = Math.min(...c.slice(-252)), pos = hi > lo ? (c[n - 1] - lo) / (hi - lo) : 1; add(pos >= .9 ? 'warn' : pos <= .15 ? 'good' : 'mut', '위치', `52주 범위의 ${Math.round(pos * 100)}% 지점${pos >= .9 ? '(고점권)' : pos <= .15 ? '(저점권)' : ''}`); }
  if (pf && pf.earn) { if (nx && nx.d && ed != null && ed <= 30) add(ed <= 7 ? 'warn' : 'mut', '실적', `다음 발표 ${String(nx.d).slice(5)}(D-${ed}${nx.src !== 'calendar' ? ', 추정' : ''})`); }
  if (pf && pf.em && pf.em.rows) { const td = new Date().toISOString().slice(0, 10), rows = pf.em.rows.filter(r => r[0] >= td), wk = rows.find(r => daysLeft(r[0]) >= 25) || rows.at(-1); if (wk && pf.em.spot) add('mut', '변동 폭', `옵션이 보는 ${daysLeft(wk[0])}일 예상 변동 ±${(wk[2] / pf.em.spot * 100).toFixed(0)}%`); }
  if (pf && pf.opt && pf.opt.walls) { const cw = pf.opt.walls.call && pf.opt.walls.call[0], pw = pf.opt.walls.put && pf.opt.walls.put[0]; if (cw && pw) add('mut', '옵션', `미결제 최다 콜 ${fx(cw[0])}(${F.pct(cw[0] / px - 1)}) · 풋 ${fx(pw[0])}(${F.pct(pw[0] / px - 1)}) — 참고용, 과거 확인에서 가격을 막지 못함`); }
  if (pf) {
    const sv = (pf.shortVol || []).filter(r => r[2] > 0); if (sv.length >= 5) { const ser = sv.map(r => r[1] / r[2] * 100), last = ser.at(-1), k = Math.min(20, ser.length), avg = ser.slice(-k).reduce((x, y) => x + y, 0) / k; add(last >= avg + 5 ? 'warn' : 'mut', '공매도', `거래 비중 ${last.toFixed(0)}%(최근 ${k}일 평균 ${avg.toFixed(0)}%)${pf.shortInt && pf.shortInt[0] && pf.shortInt[0][3] != null ? ` · 잔고 ${(+pf.shortInt[0][3]).toFixed(1)}일치 거래량` : ''}`); }
    const ins = pf.inst; if (ins && ins.pct != null) { const H = ins.holders || {}, g = k => H[k] && H[k][0] != null && isFinite(+H[k][0]) ? +H[k][0] : null, inc = g('Increased Positions'), dec = g('Decreased Positions'); add(inc != null && dec != null && inc + dec > 0 ? (inc > dec ? 'good' : 'warn') : 'mut', '기관', `보유 ${ins.pct.toFixed(0)}%${inc != null && dec != null ? ` · 지분 늘린 기관 ${inc.toLocaleString()} / 줄인 기관 ${dec.toLocaleString()}` : ''}(분기 지연)`); }
  }
  try { const rows = whalesFor(w.sym), cut = Date.now() - 90 * 864e5, rec = rows.filter(x => Date.parse(x.filed_at) >= cut), nb = rec.filter(x => x.side === 'BUY').length, nsl = rec.filter(x => x.side === 'SELL').length, net = rec.reduce((s, x) => s + (x.side === 'BUY' ? 1 : x.side === 'SELL' ? -1 : 0) * (x.value || 0), 0); if (rec.length) add(net > 0 ? 'good' : net < 0 ? 'warn' : 'mut', '내부자', `90일 매수 ${nb} · 매도 ${nsl} · 순액 ${net >= 0 ? '+' : '-'}${money(Math.abs(net))}`); } catch (e) { /* 자료 없음 */ }
  { const ent = FEAT[w.sym], fair = ent && ent.fair, pr = fair && lv ? lv.price / fair : null, vc = valCalc(w.sym); if (pr != null) add(pr <= .85 ? 'good' : pr >= 1.2 ? 'warn' : 'mut', '가치', `추정 적정가 ${fx(fair)} 대비 현재 ${(pr * 100).toFixed(0)}%${pr <= .85 ? '(낮음)' : pr >= 1.2 ? '(높음)' : '(비슷)'}${typeof vc.per === 'number' ? ' · PER ' + vc.per.toFixed(0) + '배' : ''}`); }
  const hd = cx.hold; if (hd) add(hd.pl >= 0 ? 'good' : 'bad', '내 보유', `${hd.qty}주 · 평균 ${fx(hd.avg)} 대비 ${F.pct(hd.pl)} · 자산 비중 ${(hd.wt * 100).toFixed(0)}%`);
  { const al = (S.alerts || []).filter(x => x.sym === w.sym && x.on); if (al.length) { const nr = al.slice().sort((x, y) => Math.abs(x.price / px - 1) - Math.abs(y.price / px - 1))[0]; add('mut', '알림', `감시 ${al.length}건 · 가장 가까운 ${nr.dir === 'above' ? '≥' : '≤'} ${fx(nr.price)}(${F.pct(nr.price / px - 1)})`); } }
  if (w.lev > 1) add('warn', '설정', `레버리지 ${w.lev}배 — 시장 움직임이 약 ${w.lev}배로 나타나고, 오르내림이 반복되면 가치가 깎임`);
  const tone = { good: 'good', bad: 'bad', warn: 'warn', mut: 'mut' }, li = arr => arr.map(t => `<li>${esc(t)}</li>`).join('');
  const row = ([tn, nm, tx]) => `<div class="dsr"><span class="pill ${tone[tn]}">${esc(nm)}</span><span>${esc(tx)}</span></div>`;
  const head = [p && p.label ? p.label : '', verdict].filter(Boolean);
  return `<div class="card daysum"><h2>오늘 한 줄 <span class="muted small">${esc(a.d.at(-1))} 기준</span></h2><p class="dsh ${cls(d1)}">${esc(l1)}</p>${p && p.label ? `<p class="small" style="margin:3px 0 0"><span class="pill ${p.kind === 'buy' ? 'good' : p.kind === 'trim' ? 'warn' : 'mut'}">지금 판단</span> ${esc(p.label)}</p>` : ''}${verdict ? `<p class="small" style="margin:5px 0 0">${esc(verdict)}</p>` : ''}<p class="small muted" style="margin:4px 0 0">${esc(l2)}</p>${why.length ? `<h3 class="newsh">왜 움직였나</h3><ul class="dsl">${li(why)}</ul>` : ''}${chart.length ? `<h3 class="newsh">오늘 차트 특징</h3><ul class="dsl">${li(chart)}</ul>` : ''}${ck.length ? `<h3 class="newsh">종목 종합 점검</h3>${ck.map(row).join('')}` : ''}<p class="small muted" style="margin:8px 0 0">자료로 확인되는 항목만 모았습니다. 원인을 단정하지 않으며 점수에는 반영되지 않습니다.</p></div>`;
}

// 2) 보유 종목 실적 D-day(오늘 탭) + 하루 전·당일 알림(알림을 켠 경우, 하루 한 번)
function earnHoldings() {
  const out = [], today = new Date().toISOString().slice(0, 10);
  for (const h of S.holdings || []) { if (isKR(h.sym)) continue; const f = posFile(h.sym); loadPos(f); const nx = POS[f] && POS[f].earn && POS[f].earn.next; if (nx && nx.d && nx.d >= today) { const dl = daysLeft(nx.d); if (dl <= 21) out.push({ sym: h.sym, d: nx.d, dl, est: nx.src !== 'calendar' }); } }
  return out.sort((a, b) => a.dl - b.dl);
}
function earnDdayCard() {
  const l = earnHoldings(); if (!l.length) return '';
  try { if (S.settings.notify) for (const x of l) if (x.dl <= 1) { const k = 'dv_ed_' + x.sym + x.d; if (!localStorage.getItem(k)) { localStorage.setItem(k, '1'); notify(`${x.sym} 실적 ${x.dl === 0 ? '오늘' : '내일'}`, `발표일 ${x.d.slice(5)}${x.est ? '(추정)' : ''} · 변동성에 주의`); } } } catch (e) { }
  return `<div class="card"><h2>보유 종목 실적 <span class="muted small">3주 안</span></h2>${l.map(x => `<button class="evrow" data-go="stock/${esc(x.sym)}"><span class="evd"><b>${esc(x.d.slice(5))}</b><span class="small muted">${x.est ? '추정' : ''}</span></span><span class="evt">${esc(x.sym)} 실적 발표<span class="small muted">${x.dl === 0 ? '오늘' : 'D-' + x.dl}${x.est ? ' · 날짜는 과거 간격으로 추정' : ''}</span></span>${pill(x.dl <= 3 ? '임박' : 'D-' + x.dl, x.dl <= 3 ? 'warn' : 'mut')}</button>`).join('')}</div>`;
}

// 3) 배당·분할: 종목 카드(배당락일·금액·수익률, 분할 예정) + 시장 탭 일정 카드(관심종목의 가까운 배당락·분할)
const SPLITS = { d: null, at: 0 };
async function loadSplits() { if (SPLITS.d || Date.now() - SPLITS.at < 6e5) return; SPLITS.at = Date.now(); try { SPLITS.d = (await jget('data/pos/splits.json?t=' + Math.floor(Date.now() / 36e5), 8000)).items || []; if (view === 'market' || view === 'stock') softRender(); } catch (e) { } }
function divCard(sym, d) {
  loadSplits(); const v = d && d.div, sp = (SPLITS.d || []).filter(x => x.s === sym); if (!v && !sp.length) return '';
  const today = new Date().toISOString().slice(0, 10), up = v && v.ex >= today;
  let h = `<div class="card"><h2>배당·분할 <span class="muted small">${v ? (up ? '다음 배당락 ' + esc(v.ex.slice(5)) : '최근 배당락 ' + esc(v.ex.slice(5))) : '분할 예정'}</span></h2>`;
  if (v) h += `<dl class="kv"><dt>배당락일</dt><dd>${esc(v.ex)} <span class="muted small">${up ? daysLeft(v.ex) + '일 남음' : '지남'}</span></dd>${v.pay ? `<dt>지급일</dt><dd>${esc(v.pay)}</dd>` : ''}${v.amt != null ? `<dt>1회 배당</dt><dd>$${esc(v.amt)}</dd>` : ''}${v.ann != null ? `<dt>연 배당</dt><dd>$${esc(v.ann)}${v.yld != null ? ` <span class="muted small">수익률 ${esc(v.yld)}%</span>` : ''}</dd>` : ''}</dl><p class="small muted" style="margin:6px 0 0">배당락일 전날까지 보유해야 배당을 받습니다. 배당락 날에는 그만큼 주가가 내려 시작하는 것이 보통입니다.</p>`;
  for (const x of sp) h += `<p style="margin:8px 0 0"><b>주식 분할</b> ${esc(x.ratio)} · 적용일 ${esc(x.d)} <span class="muted small">(${daysLeft(x.d)}일 남음)</span></p>`;
  return h + '</div>';
}
function divRows(today) {
  loadSplits(); const end = new Date(Date.now() + 30 * 864e5).toISOString().slice(0, 10), out = [], mine = new Set((S.watch || []).map(w => w.sym));
  for (const w of S.watch || []) { if (isKR(w.sym)) continue; const f = posFile(w.sym); loadPos(f); const v = POS[f] && POS[f].div; if (v && v.ex >= today && v.ex <= end) out.push({ d: v.ex, t: '', title: w.sym + ' 배당락', sub: [v.amt != null ? '1회 $' + v.amt : '', v.pay ? '지급 ' + v.pay.slice(5) : '', v.yld != null ? '연 수익률 ' + v.yld + '%' : ''].filter(Boolean).join(' · '), tag: pill('배당', 'mut') }); }
  for (const x of SPLITS.d || []) if (mine.has(x.s) && x.d >= today && x.d <= end) out.push({ d: x.d, t: '', title: x.s + ' 주식 분할 ' + x.ratio, sub: '적용일', tag: pill('분할', 'warn') });
  return out;
}

// 4) 종목 비교: 관심종목 두 개(또는 지수)를 같은 시작점(100)으로 맞춰 겹쳐 본다
const CMP = { other: null, rng: 126 };
function compareCard(sym) {
  const opts = [...S.watch.map(x => x.sym).filter(s => s !== sym), ...['QQQ', 'SPY'].filter(s => s !== sym && !S.watch.some(x => x.sym === s))].filter(s => PX[s] && PX[s].c.length > 60);
  if (!opts.length) return '';
  const other = opts.includes(CMP.other) ? CMP.other : opts[0], A = PX[sym], B = PX[other]; if (!A || A.c.length < 60) return '';
  const k = Math.min(CMP.rng, A.c.length - 1, B.c.length - 1), da = A.d.slice(-k - 1), mapB = new Map(B.d.map((d, i) => [d, B.c[i]]));
  const pts = da.map((d, i) => [d, A.c[A.c.length - k - 1 + i], mapB.get(d)]).filter(r => r[2] != null);
  if (pts.length < 20) return '';
  const a0 = pts[0][1], b0 = pts[0][2], sa = pts.map(r => r[1] / a0 * 100), sb = pts.map(r => r[2] / b0 * 100), all = sa.concat(sb), lo = Math.min(...all), hi = Math.max(...all), W = 320, H = 130;
  const X = i => 4 + i * (W - 8) / (pts.length - 1), Y = v => H - 8 - (v - lo) / ((hi - lo) || 1) * (H - 16), line = (s, c) => `<polyline fill="none" stroke="${c}" stroke-width="2" points="${s.map((v, i) => X(i).toFixed(1) + ',' + Y(v).toFixed(1)).join(' ')}"/>`;
  const ra = sa.at(-1) - 100, rb = sb.at(-1) - 100, chip = (attr, v, on, t) => `<button class="chip" ${attr}="${esc(v)}" aria-pressed="${on}">${t}</button>`;
  return `<div class="card"><h2>종목 비교 <span class="muted small">${esc(sym)} vs ${esc(other)}</span></h2><div class="chips" style="margin-bottom:6px">${opts.slice(0, 14).map(s => chip('data-cmp', s, s === other, esc(s))).join('')}</div><div class="chips" style="margin-bottom:6px">${[[63, '3개월'], [126, '6개월'], [252, '1년']].map(([v, n]) => chip('data-cmpr', v, CMP.rng === v, n)).join('')}</div><svg viewBox="0 0 ${W} ${H}" width="100%" height="${H}" role="img" aria-label="종목 비교 차트">${line(sb, 'var(--muted)')}${line(sa, 'var(--acc)')}</svg><dl class="kv"><dt><span style="color:var(--acc)">●</span> ${esc(sym)}</dt><dd class="${cls(ra)}">${(ra >= 0 ? '+' : '') + ra.toFixed(1)}%</dd><dt><span style="color:var(--muted)">●</span> ${esc(other)}</dt><dd class="${cls(rb)}">${(rb >= 0 ? '+' : '') + rb.toFixed(1)}%</dd></dl><p class="small muted" style="margin:0">${esc(pts[0][0])} 종가를 100으로 맞춘 비교입니다. 같은 기간의 수익률 차이만 보여 줍니다.</p></div>`;
}
