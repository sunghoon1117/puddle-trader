'use strict';
/* 디벨롭 — 포지션·수급 화면: 옵션 미결제약정(OCC), 선물 포지션(CFTC), 공매도(FINRA·Nasdaq), 기관 보유(Nasdaq), 한국 투자자별 순매매(네이버)
   데이터는 tools/position_collect.py 가 만든 data/pos/*.json. 모두 참고 정보이며 매수 점수에는 반영하지 않는다.
   app.js 보다 먼저 로드되며 전역(S, PX, view, esc, F, pill, jget, IDB, softRender, wkSpark, fmtPx, isKR)은 호출 시점에 참조한다. */
const POS = {}, POS_AT = {}, POS_SEL = {}; let COT_SEL = 'NQ', IDX_SEL = 'SPX';
const posFile = s => s.replace('^', '_');
async function loadPos(name) {
  if (POS_AT[name] && Date.now() - POS_AT[name] < 36e5) return;
  POS_AT[name] = Date.now();
  let got = null;
  try { got = await jget(`data/pos/${name}.json?t=${Math.floor(Date.now() / 36e5)}`, 10000, { cache: 'no-store' }); IDB.set('pos:' + name, got); }
  catch (e) { try { got = await IDB.get('pos:' + name); } catch (x) { } if (!got) POS_AT[name] = Date.now() - 36e5 + 6e4; }
  POS[name] = got || { missing: true };
  if (view === 'stock' || view === 'market') softRender();
}
const qty = v => v == null || !isFinite(v) ? '–' : Math.abs(v) >= 1e8 ? (v / 1e8).toFixed(1) + '억' : Math.abs(v) >= 1e4 ? (v / 1e4).toFixed(Math.abs(v) >= 1e6 ? 0 : 1) + '만' : Math.round(v).toLocaleString('ko-KR');
const sgn = v => v == null || !isFinite(v) ? '–' : (v > 0 ? '+' : '') + qty(v);
const daysLeft = d => Math.max(0, Math.round((Date.parse(d) - Date.parse(new Date().toISOString().slice(0, 10))) / 864e5));
const niceStep = x => { const p = Math.pow(10, Math.floor(Math.log10(x))), m = x / p; return (m < 1.5 ? 1 : m < 3.5 ? 2.5 : m < 7.5 ? 5 : 10) * p; };

const staleNote = t => { if (!t) return ''; const h = (Date.now() / 1000 - t) / 3600, when = new Date(t * 1000).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: 'numeric', hour12: false }); return h > 48 ? `<div class="note small" style="margin-bottom:8px">자료 갱신이 ${Math.floor(h / 24)}일 지연되고 있습니다(마지막 수집 ${esc(when)}).</div>` : `<p class="small muted" style="margin:0 0 8px">마지막 수집 ${esc(when)}</p>`; };

/* ───────── 옵션 행사가별 막대 그래프(미결제약정 · 감마 추정 · 거래량) ───────── */
const OPT_TAB = {}, OPT_ZOOM = {};
const OPT_TABS = [['oi', '미결제약정'], ['gex', '감마(GEX) 추정'], ['dex', '델타(DEX)'], ['vol', '거래량']];
const OPT_ZOOMS = [['n', '좁게', .1], ['m', '보통', .25], ['w', '넓게', .4]];
const money1 = k => { const v = Math.abs(k) * 1000, s = k < 0 ? '-' : ''; return s + (v >= 1e9 ? '$' + (v / 1e9).toFixed(1) + 'B' : v >= 1e6 ? '$' + (v / 1e6).toFixed(1) + 'M' : '$' + Math.round(v / 1e3) + 'K'); };   // k: 천 달러
const nf = v => v.toLocaleString('en-US', { maximumFractionDigits: 2 });
// 벽의 과거 확인(tools/wall_check.py → data/wall_check.json): SPY·QQQ 에서 벽과 '같은 거리의 아무 선'을 비교
let WALLCHK = null, wallAt = 0;
async function loadWallCheck() { if (WALLCHK || Date.now() - wallAt < 6e4) return; wallAt = Date.now(); try { WALLCHK = await jget('data/wall_check.json', 8000); IDB.set('wallchk', WALLCHK); } catch (e) { try { WALLCHK = (await IDB.get('wallchk')) || null; } catch (x) { } } if (WALLCHK && (view === 'stock' || view === 'market')) softRender(); }
function wallHistory(mode, days) {
  loadWallCheck(); const A = WALLCHK && WALLCHK.all; if (!A || (mode !== 'oi' && mode !== 'gex')) return '';
  const kind = days != null && days <= 10 ? 'weekly' : 'monthly', years = Object.values(WALLCHK.symbols).map(r => r[0].slice(0, 4)).sort()[0] + '~' + Object.values(WALLCHK.symbols).map(r => r[1].slice(0, 4)).sort().at(-1), p = v => (v * 100).toFixed(0) + '%';
  const rows = [['콜 벽', A[`${kind}.${mode}_call`]], ['풋 벽', A[`${kind}.${mode}_put`]]].filter(r => r[1] && r[1].beyond && r[1].reject);
  if (!rows.length) return '';
  const gap = Math.max(...rows.flatMap(([, r]) => ['beyond', 'reject'].map(m => Math.abs(r[m].real - r[m].base)))), pain = A[kind + '.max_pain'];
  return `<h3>벽의 과거 확인 <span class="muted small">SPY·QQQ ${esc(years)} · ${kind === 'weekly' ? '만기 약 1주 전' : '만기 약 3주 전'}</span></h3><div class="tw"><table><thead><tr><th>괄호는 아무 선</th><th class="n">닿음</th><th class="n">넘어 마감</th><th class="n">되돌림</th></tr></thead><tbody>${rows.map(([nm, r]) => `<tr><td>${nm}<div class="small muted">${esc(r.n)}회</div></td>${['touch', 'beyond', 'reject'].map(m => `<td class="n">${p(r[m].real)}<div class="small muted">(${p(r[m].base)})</div></td>`).join('')}</tr>`).join('')}</tbody></table></div><p class="small" style="margin:6px 0 0"><b>${gap < .05 ? '벽이 가격을 막거나 받쳐 주는 효과는 확인되지 않았습니다.' : '일부 수치에 차이가 있으나 크기가 작아 믿고 쓰기 어렵습니다.'}</b> 같은 거리에 아무 선을 그은 것과 비슷했습니다.${pain && pain.pin ? ` 맥스페인 ±0.5% 안에서 만기를 맞은 비율은 ${p(pain.pin.real)}(아무 선 ${p(pain.pin.base)})로 끌려가는 모습이 없었습니다.` : ''} 개별 종목은 확인하지 않았습니다.</p>`;
}
/* rows: [행사가, 콜, 풋] → 위(+)·아래(−) 막대. mode 'gex' 는 콜−풋 순액 한 막대 */
function optBars(rows, spot, mode, zoom, wide) {
  if (!rows.length || !spot) return { html: '<p class="muted small">표시할 행사가 자료가 없습니다.</p>' };
  const lo = wide ? spot * .6 : spot * (1 - zoom), hi = wide ? spot * 2 : spot * (1 + zoom);
  let list = rows.filter(r => r[0] >= lo && r[0] <= hi && (r[1] || r[2])).map(r => [r[0], r[1], r[2]]), step = 0;
  if (list.length > 70) {   // 막대가 너무 많으면 가까운 행사가끼리 묶는다
    step = niceStep((hi - lo) / 55); const bins = new Map();
    for (const [k, c, p] of list) { const b = Math.round(k / step) * step, v = bins.get(b) || [b, 0, 0]; v[1] += c; v[2] += p; bins.set(b, v); }
    list = [...bins.values()].sort((a, b) => a[0] - b[0]);
  }
  if (!list.length) return { html: '<p class="muted small">현재가 근처에 자료가 없습니다. ‘넓게’를 눌러 보세요.</p>' };
  const gex = mode === 'gex', usd = gex || mode === 'dex', val = r => gex ? [r[1] - r[2]] : [r[1], -r[2]];
  // 벽은 확대 범위·묶음과 상관없이 같아야 하므로 현재가 ±40%(VIX 는 60~200%)의 원래 행사가에서 고른다
  const full = rows.filter(r => r[0] >= spot * .6 && r[0] <= spot * (wide ? 2 : 1.4));
  const pick = (f, cond) => full.filter(r => cond(r) && f(r) > 0).sort((a, b) => f(b) - f(a))[0];
  // 콜 벽·풋 벽: 감마는 순액이 가장 큰/작은 행사가, 나머지는 현재가 위의 최대 콜 · 아래의 최대 풋
  const side = mode === 'oi', cw = gex ? pick(r => r[1] - r[2], () => true) : pick(r => r[1], r => !side || r[0] >= spot), pw = gex ? pick(r => r[2] - r[1], () => true) : pick(r => r[2], r => !side || r[0] <= spot);
  const all = list.flatMap(val), top = Math.max(0, ...all), bot = Math.min(0, ...all), span = (top - bot) || 1, yHi = top + span * .08, yLo = Math.min(bot, -span * .22) - span * .04;   // 아래쪽이 작아도 이름표가 막대를 가리지 않게 자리를 둔다
  const W = 340, H = 250, pl = 44, pr = 6, pt = 20, pb = 20, x0 = list[0][0], x1 = list.at(-1)[0], gap = list.length > 1 ? Math.min(...list.slice(1).map((r, i) => r[0] - list[i][0])) : spot * .01;
  const a = Math.min(x0, spot) - gap, z = Math.max(x1, spot) + gap, X = k => pl + (k - a) / (z - a) * (W - pl - pr), Y = v => pt + (yHi - v) / (yHi - yLo) * (H - pt - pb), bw = Math.max(1.4, Math.min(11, (X(a + gap) - pl) * .72));
  const fm = v => usd ? money1(v) : qty(v), bar = (k, v) => v ? `<rect x="${(X(k) - bw / 2).toFixed(1)}" y="${Math.min(Y(v), Y(0)).toFixed(1)}" width="${bw.toFixed(1)}" height="${Math.max(.8, Math.abs(Y(v) - Y(0))).toFixed(1)}" class="${v > 0 ? 'gx-u' : 'gx-d'}"/>` : '';
  const hit = (r, i) => { const l = i ? (X(list[i - 1][0]) + X(r[0])) / 2 : pl, rt = i < list.length - 1 ? (X(list[i + 1][0]) + X(r[0])) / 2 : W - pr, info = `행사가 ${nf(r[0])} · 콜 ${fm(r[1])} · 풋 ${fm(r[2])}` + (gex ? ` · 순 ${money1(r[1] - r[2])}` : ''); return `<rect x="${l.toFixed(1)}" y="${pt}" width="${Math.max(.5, rt - l).toFixed(1)}" height="${H - pt - pb}" class="gx-h" data-info="${esc(info)}"/>`; };
  const mark = (k, cls, text, y, side) => { const x = X(k), right = side > 0 ? x < W - 70 : x < 100; return `<line x1="${x.toFixed(1)}" x2="${x.toFixed(1)}" y1="${pt - 4}" y2="${H - pb}" class="gx-l ${cls}"/><text x="${(x + (right ? 3 : -3)).toFixed(1)}" y="${y}" text-anchor="${right ? 'start' : 'end'}" class="gx-t ${cls}">${text}</text>`; };
  const shown = k => k >= a && k <= z, ticks = [0, .25, .5, .75, 1].map(f => a + (z - a) * f), near = cw && pw && Math.abs(X(cw[0]) - X(pw[0])) < 80;
  const wallName = mode === 'vol' ? ['콜 최다', '풋 최다'] : mode === 'dex' ? ['콜 델타 최대', '풋 델타 최대'] : ['콜 벽', '풋 벽'];
  const svg = `<svg class="gxsvg" viewBox="0 0 ${W} ${H}" role="img" aria-label="행사가별 ${OPT_TABS.find(t => t[0] === mode)[1]} 막대 그래프">${[top, top / 2, bot / 2, bot].filter((v, i, s) => Math.abs(v) > span * .06 && s.indexOf(v) === i).map(v => `<line x1="${pl}" x2="${W - pr}" y1="${Y(v).toFixed(1)}" y2="${Y(v).toFixed(1)}" class="gx-g"/><text x="${pl - 4}" y="${(Y(v) + 3.5).toFixed(1)}" text-anchor="end" class="gx-a">${usd ? money1(Math.abs(v) * (gex && v < 0 ? -1 : 1)) : qty(Math.abs(v))}</text>`).join('')}<line x1="${pl}" x2="${W - pr}" y1="${Y(0).toFixed(1)}" y2="${Y(0).toFixed(1)}" class="gx-z"/><text x="${pl - 4}" y="${(Y(0) + 3.5).toFixed(1)}" text-anchor="end" class="gx-a">0</text>${list.map(r => val(r).map(v => bar(r[0], v)).join('')).join('')}${ticks.map((k, i) => `<text x="${X(k).toFixed(1)}" y="${H - 5}" text-anchor="${i === 0 ? 'start' : i === 4 ? 'end' : 'middle'}" class="gx-a">${nf(Math.round(k))}</text>`).join('')}${mark(spot, 'now', '현재가 ' + nf(spot), 11, 1)}${cw && shown(cw[0]) ? mark(cw[0], 'call', wallName[0] + ' ' + nf(cw[0]), H - pb - 5, 1) : ''}${pw && shown(pw[0]) ? mark(pw[0], 'put', wallName[1] + ' ' + nf(pw[0]), H - pb - (near ? 17 : 5), -1) : ''}${list.map(hit).join('')}</svg>`;
  const legend = gex ? '<span><i class="gx-u"></i>콜 우세(+)</span><span><i class="gx-d"></i>풋 우세(−)</span>' : '<span><i class="gx-u"></i>콜 (위)</span><span><i class="gx-d"></i>풋 (아래)</span>';
  const outside = w => w && !shown(w[0]);
  return { outside, html: `<div class="gx">${svg}<div class="gx-leg small">${legend}${step ? `<span class="muted">${nf(step)} 단위로 묶음</span>` : ''}</div><div class="gx-info small muted" aria-live="polite">막대를 누르면 행사가별 값이 표시됩니다</div></div>`, cw, pw, fm, wallName };
}
function optBlock(key, o, opts) {
  opts = opts || {}; const exps = o.expiries || [], today = new Date().toISOString().slice(0, 10), live = exps.filter(e => e.d >= today), flow = opts.flow;
  let sel = POS_SEL[key]; if (!sel || (sel !== 'all' && !live.some(e => e.d === sel))) sel = (live.find(e => e.monthly && daysLeft(e.d) >= 7) || live[0] || {}).d || 'all';
  const mode = OPT_TAB[key] || 'oi', zk = OPT_ZOOM[key] || 'm', zoom = OPT_ZOOMS.find(z => z[0] === zk)[2];
  const e = sel === 'all' ? null : live.find(x => x.d === sel), oiRows = e ? e.strikes : o.all.strikes, c = e ? e.c : o.all.c, p = e ? e.p : o.all.p, proxy = mode !== 'oi' && flow && flow.proxy, spot = proxy ? flow.spot : (opts.spot || o.spot);
  const fr = flow ? (sel === 'all' ? flow.all : ((flow.expiries || []).find(x => x.d === sel) || {}).rows) : null;
  const at = { vol: [1, 2], gex: [3, 4], dex: [5, 6] }[mode], rows = mode === 'oi' ? oiRows : !fr || (fr[0] && fr[0].length <= at[1]) ? null : fr.map(r => [r[0], r[at[0]], r[at[1]]]);
  const chip = (attr, v, on, text) => `<button class="chip" ${attr}="${esc(key)}|${esc(v)}" aria-pressed="${on}">${text}</button>`;
  let h = `<div class="chips gx-tabs">${OPT_TABS.map(([k, n]) => chip('data-ptab', k, mode === k, n)).join('')}</div>`;
  h += `<div class="chips" style="margin-bottom:6px">${live.map(x => chip('data-pexp', x.d, sel === x.d, `${esc(String(x.d).slice(5).replace('-', '/'))}${x.monthly ? '·월' : ''} <span class="small muted">${daysLeft(x.d)}일</span>`)).join('')}${chip('data-pexp', 'all', sel === 'all', '전체 만기')}</div>`;
  const g = rows ? optBars(rows, spot, mode, zoom, opts.wide) : { html: `<p class="muted small">${flow ? '이 만기의 자료가 없습니다. 다른 만기를 눌러 보세요.' : '이 지수는 감마·델타·거래량 자료가 없습니다. 미결제약정만 표시합니다.'}</p>` };
  if (proxy && rows) h += `<p class="small muted" style="margin:0 0 4px">이 보기는 <b>${esc(proxy)} ETF 기준</b>입니다(행사가도 ${esc(proxy)} 가격).</p>`;
  h += g.html;
  if (!opts.wide && rows) h += `<div class="chips" style="margin-top:6px">${OPT_ZOOMS.map(([k, n, v]) => chip('data-pzoom', k, zk === k, `${n} <span class="small muted">±${v * 100}%</span>`)).join('')}</div>`;
  const dist = k => spot ? F.pct(k / spot - 1) : '–', wall = (w, i) => w ? `${nf(w[0])} <span class="muted small">(${dist(w[0])}, ${g.fm(mode === 'gex' ? w[1] - w[2] : w[i])}${g.outside(w) ? ', 그래프 밖' : ''})</span>` : '–';
  h += `<dl class="kv" style="margin:10px 0"><dt>선택 만기</dt><dd>${e ? esc(e.d) + ' (' + daysLeft(e.d) + '일 남음)' : '전체 합산'}</dd>${g.wallName ? `<dt>${g.wallName[0]}</dt><dd>${wall(g.cw, 1)}</dd><dt>${g.wallName[1]}</dt><dd>${wall(g.pw, 2)}</dd>` : ''}${e && e.pain != null ? `<dt>맥스페인(만기 참고가)</dt><dd>${nf(e.pain)} <span class="muted small">(${dist(e.pain)})</span></dd>` : ''}<dt>풋/콜 (미결제약정)</dt><dd>${c ? (p / c).toFixed(2) : '–'} <span class="muted small">(콜 ${qty(c)} · 풋 ${qty(p)})</span></dd></dl>`;
  h += wallHistory(mode, e ? daysLeft(e.d) : null);
  h += `<details><summary class="small b" style="cursor:pointer">만기별 계약 수 보기</summary><div class="tw"><table><thead><tr><th>만기</th><th class="n">남은 일</th><th class="n">콜</th><th class="n">풋</th><th class="n">풋/콜</th></tr></thead><tbody>${(o.byExpiry || []).filter(r => r[0] >= today).slice(0, 14).map(r => `<tr><td>${esc(r[0])}</td><td class="n">${daysLeft(r[0])}</td><td class="n">${qty(r[1])}</td><td class="n">${qty(r[2])}</td><td class="n">${r[1] ? (r[2] / r[1]).toFixed(2) : '–'}</td></tr>`).join('')}</tbody></table></div></details>`;
  const note = mode === 'gex'
    ? `<b>추정치입니다.</b> 막대는 주가가 1% 움직일 때 옵션 상대방이 사고팔아야 할 금액의 크기를 계산한 값입니다. 콜을 +, 풋을 −로 놓은 것은 ‘딜러가 콜은 사고 풋은 판 상태’라는 <b>가정</b>이며, 실제 딜러 포지션은 공개되지 않아 부호가 반대일 수 있습니다. 계산: 미결제약정(OCC) × 감마(Nasdaq 호가로 계산, ${esc(flow ? flow.asof : '')} 기준${flow && flow.cover < .95 ? ', 일부 행사가 제외' : ''}).`
    : mode === 'dex' ? `행사가별 델타 금액(델타 × 미결제약정 × 100 × 주가)입니다. 콜(위)은 계약을 산 쪽이 오르면 이익, 풋(아래)은 내리면 이익인 크기이며, 누가 사고 팔았는지는 알 수 없습니다. 계산: ${esc(flow ? flow.asof : '')} Nasdaq 호가 + OCC 미결제약정.`
    : mode === 'vol' ? `${esc(flow ? flow.asof : '')} 하루 동안의 거래량입니다(Nasdaq). 산 것인지 판 것인지, 새로 연 것인지 닫은 것인지는 알 수 없습니다.`
      : `<b>롱/숏으로 단정할 수 없습니다.</b> 계약에는 항상 산 사람과 판 사람이 함께 있습니다(풋은 보험·매도 전략에도 쓰입니다). 자료: 옵션청산회사(OCC), 수집일 ${esc(o.asof)}${o.approxSpot ? ' · 지수 현재가는 ETF로 추정한 근사값' : ''}.`;
  return h + `<p class="small muted" style="margin:8px 0 0">${note} 점수에는 반영하지 않습니다.</p>`;
}
// 막대 위를 누르거나 끌면 값 표시
for (const ev of ['pointerdown', 'pointermove']) document.addEventListener(ev, e => {
  if (!e.target.closest || !e.target.closest('.gxsvg')) return;
  const t = document.elementFromPoint(e.clientX, e.clientY); if (!t || !t.dataset || !t.dataset.info) return;
  const box = t.closest('.gx'); box.querySelector('.gx-info').textContent = t.dataset.info; box.querySelectorAll('.gx-h.on').forEach(x => x.classList.remove('on')); t.classList.add('on');
}, { passive: true });

/* ───────── 과거 확인 결과 파일(data/<이름>.json) ───────── */
const REF = {}, REF_AT = {};
function ref(name) {
  if (!REF[name] && !(Date.now() - (REF_AT[name] || 0) < 6e4)) { REF_AT[name] = Date.now(); (async () => { try { REF[name] = await jget(`data/${name}.json`, 8000); IDB.set('ref:' + name, REF[name]); } catch (e) { try { REF[name] = (await IDB.get('ref:' + name)) || null; } catch (x) { } } if (REF[name] && (view === 'market' || view === 'stock')) softRender(); })(); }
  return REF[name] || null;
}
const sparkBtn = (key, title, sub, spark, value, tag) => `<button class="sig" data-dt="${esc(key)}" style="grid-template-columns:1fr auto;width:100%;background:none;border:0;border-bottom:1px solid var(--line);font:inherit;color:inherit;text-align:left;cursor:pointer"><div><div>${title} <span class="muted small">›</span></div><div class="small muted">${sub}</div>${spark ? wkSpark(spark, true, true) : ''}</div><div class="right"><b>${value}</b>${tag || ''}</div></button>`;

/* ───────── 레버리지 투자자: 2·3배 ETF 거래 쏠림, 신용융자 ───────── */
const LEV_KEY = { TQQQ: 'QQQ', QLD: 'QQQ', SOXL: 'SOXX', USD: 'SOXX' };
function levStat(s) {   // 상승형 거래 비중(5일 평균), 1주 변화, 최근 1년 중 위치
  const share = s.rows.map(r => r[1] / ((r[1] + r[2]) || 1)), ma = share.map((_, i) => { const a = share.slice(Math.max(0, i - 4), i + 1); return a.reduce((x, y) => x + y, 0) / a.length; });
  const now = ma.at(-1), year = ma.slice(-252); return { ma, now, week: now - (ma.at(-6) ?? now), rank: year.filter(x => x <= now).length / year.length, last: s.rows.at(-1) };
}
const levRow = (key, s, name) => { const x = levStat(s), tag = x.rank >= .9 ? pill('1년 중 상위 ' + Math.max(1, Math.round((1 - x.rank) * 100)) + '%', 'warn') : x.rank <= .1 ? pill('1년 중 하위 ' + Math.max(1, Math.round(x.rank * 100)) + '%', 'mut') : ''; return sparkBtn('lev:' + key, name, `${esc(x.last[0])} · 상승형 $${qtyUsd(x.last[1])} · 하락형 $${qtyUsd(x.last[2])} (배수 반영)`, x.ma.slice(-60), (x.now * 100).toFixed(0) + '%', `<div class="small muted">1주 ${x.week >= 0 ? '+' : ''}${(x.week * 100).toFixed(0)}%p</div>${tag}`); };
const qtyUsd = m => m >= 1000 ? (m / 1000).toFixed(1) + 'B' : Math.round(m) + 'M';
function levHistory() {
  const C = ref('lev_check'), e = C && C.etf; if (!e || !e.high || !e.low || !e.all) return '';
  const p = v => (v * 100).toFixed(0) + '%';
  return `<p class="small muted" style="margin:6px 0 0">과거 확인(나스닥100·S&P500·반도체, ${esc(e.from.slice(0, 4))}년~): 20거래일 뒤 오른 비율은 쏠림이 1년 중 상위 10%였을 때 ${p(e.high.win)}, 하위 10%였을 때 ${p(e.low.win)}, 아무 날 ${p(e.all.win)}. <b>방향을 알려 주는 신호로는 확인되지 않았습니다.</b></p>`;
}
function levCard(sym) {
  const d = POS.leverage; loadPos('leverage'); const key = LEV_KEY[sym] || sym, s = d && d.sets && d.sets[key]; if (!s || s.rows.length < 20) return '';
  return `<div class="card"><h2>레버리지 투자자 쏠림 <span class="muted small">${esc(key)} 2·3배 ETF · 참고</span></h2>${staleNote(d.t)}${levRow(key, s, '상승형 거래 비중')}<p class="small muted" style="margin:8px 0 0">상승형(${esc(s.long.join('·'))})과 하락형(${esc(s.short.join('·'))}) ETF 의 하루 거래대금에 배수를 곱해 비교한 값입니다(5일 평균). 개인이 많이 쓰는 상품이지만 누가 샀는지, 얼마를 들고 있는지는 알 수 없습니다. 점수에는 반영하지 않습니다.</p>${levHistory()}</div>`;
}
function levMarketCard() {
  const d = POS.leverage; loadPos('leverage'); if (!d || (!(d.margin || []).length && !d.sets)) return `<div class="card"><h2>레버리지 투자자 <span class="muted small">${d ? '자료 없음' : '불러오는 중'}</span></h2></div>`;
  let h = `<div class="card"><h2>레버리지 투자자 <span class="muted small">신용융자 · 레버리지 ETF · 참고</span></h2>${staleNote(d.t)}`;
  const m = d.margin || [];
  if (m.length > 13) {
    const v = m.at(-1)[1], mom = v / m.at(-2)[1] - 1, yoy = v / m.at(-13)[1] - 1, all = m.slice(12).map((r, i) => r[1] / m[i][1] - 1), rank = all.filter(x => x <= yoy).length / all.length;
    h += sparkBtn('margin', '미국 신용융자 잔고', `${esc(m.at(-1)[0])} · 전월 ${F.pct(mom)} · 1년 ${F.pct(yoy, 0)} <span class="muted">(1997년 이후 증가율 중 상위 ${Math.max(1, Math.round((1 - rank) * 100))}%)</span>`, m.slice(-60).map(r => r[1]), '$' + (v / 1e6).toFixed(2) + 'T');
    const C = ref('lev_check'), q = C && C.margin;
    if (q && q.high && q.all) h += `<p class="small muted" style="margin:6px 0 8px">과거 확인: 1년 증가율이 상위 20%였던 달 뒤 12개월에 S&P500 이 오른 비율 ${(q.high.win * 100).toFixed(0)}%(평균 ${F.pct(q.high.mean, 0)}), 아무 달 ${(q.all.win * 100).toFixed(0)}%(${F.pct(q.all.mean, 0)}). 해당 ${esc(q.high.n)}개월은 몇 번의 시기에 몰려 있어 <b>우연일 수 있습니다</b>. 월간 자료라 발표가 3주쯤 늦습니다(FINRA).</p>`;
  }
  const sets = d.sets || {}, names = { QQQ: '나스닥100 ETF 상승형 비중', SPY: 'S&P500 ETF 상승형 비중', SOXX: '반도체 ETF 상승형 비중' };
  h += Object.keys(names).filter(k => sets[k]).map(k => levRow(k, sets[k], names[k])).join('') + levHistory();
  return h + '<p class="small muted" style="margin:8px 0 0">헤지펀드(레버리지 펀드)의 선물 롱·숏은 아래 ‘선물 포지션’ 카드에 있습니다.</p></div>';
}

/* ───────── CTA·헤지펀드 순포지션(CFTC 실제 보고, pos/cot.json 의 net) ───────── */
const CFT_MAIN = ['ES', 'NQ', 'RTY', 'TY', 'US', 'DX', 'GC', 'CL', 'HG'], CFT_NC = ['ESNC', 'NQNC'];
const CFT_KIND = { lev: '레버리지 펀드(헤지펀드·CTA)', mm: '운용 자금(CTA 포함)', nc: '비상업(투기) 전체' };
// 순포지션 = (롱−숏) ÷ 미결제약정(%), 6주 변화(%p)와 그 변화가 최근 3년(156주) 중 어디쯤인지
function cftStat(m) {
  const net = m.rows.map(r => (r[1] - r[2]) / r[3] * 100), n = net.length, chg = net.map((v, i) => i >= 6 ? v - net[i - 6] : null), year = chg.slice(-156).filter(v => v != null), six = chg[n - 1];
  return { net, chg, d: m.rows[n - 1][0], now: net[n - 1], week: net[n - 1] - net[n - 2], six, rank: year.filter(v => v <= six).length / year.length };
}
const pp = v => (v >= 0 ? '+' : '') + v.toFixed(1) + '%p';
function cftRow(key, m) {
  const x = cftStat(m), long = x.now >= 0, tag = x.rank >= .95 ? pill('6주 증가폭 3년 중 상위 5%', 'warn') : x.rank <= .05 ? pill('6주 감소폭 3년 중 상위 5%', 'warn') : '';
  return `<button class="cot" data-dt="cft:${esc(key)}"><div class="row" style="justify-content:space-between"><b>${esc(m.name)}</b><span class="${cls(x.now)}">${long ? '순매수 ' : '순매도 '}${Math.abs(x.now).toFixed(1)}%</span></div><div class="row small" style="justify-content:space-between"><span class="muted">6주 <b class="${cls(x.six)}">${pp(x.six)}</b> · 1주 ${pp(x.week)}</span><span class="muted">${esc(CFT_KIND[m.kind] || '')}</span></div>${wkSpark(x.net.slice(-104), true, true)}<div class="row small" style="justify-content:space-between"><span class="muted">순포지션 2년 추이 ›</span>${tag}</div></button>`;
}
function cftHistory() {
  const C = ref('cot_check'), M = C && C.markets; if (!M) return '';
  const p = v => (v * 100).toFixed(0) + '%', line = (k, label) => { const m = M[k]; if (!m || !m.up || !m.up['13'] || !m.down['13'] || !m.all['13']) return ''; return `<tr><td>${label}<div class="small muted">${esc(String(m.from).slice(0, 4))}년~</div></td><td class="n">${p(m.up['13'].win)}<div class="small muted">${esc(m.up['13'].n)}회</div></td><td class="n">${p(m.down['13'].win)}<div class="small muted">${esc(m.down['13'].n)}회</div></td><td class="n">${p(m.all['13'].win)}</td></tr>`; };
  const rows = line('ES', 'S&P500 레버리지 펀드') + line('NQ', '나스닥100 레버리지 펀드') + line('NQNC', '나스닥100 비상업') + line('ESNC', 'S&P500 비상업') + line('GC', '금 운용 자금') + line('CL', '원유 운용 자금');
  return rows ? `<h3>과거 확인 <span class="muted small">13주 뒤 가격이 오른 비율</span></h3><div class="tw"><table><thead><tr><th>6주 변화가</th><th class="n">크게 늘 때</th><th class="n">크게 줄 때</th><th class="n">아무 주</th></tr></thead><tbody>${rows}</tbody></table></div><p class="small" style="margin:6px 0 0">‘크게’는 그때까지 기록의 상·하위 10%, 발표 뒤 첫 월요일부터 계산했습니다. <b>어느 쪽도 일관된 방향 신호로는 확인되지 않았습니다.</b> 시장·방향을 여러 개 비교해 일부 차이는 우연일 수 있습니다.</p>` : '';
}
function ctaCard() {
  const d = POS.cot; loadPos('cot'); const net = d && d.net;
  if (!net || !CFT_MAIN.some(k => net[k])) return `<div class="card"><h2>CTA·헤지펀드 순포지션 <span class="muted small">${d ? '자료 없음 · 다음 수집 때 표시' : '불러오는 중'}</span></h2>${ctaModel()}</div>`;
  const asof = cftStat(net[CFT_MAIN.find(k => net[k])]).d, old = (Date.now() - Date.parse(asof)) / 864e5 > 12;
  return `<div class="card"><h2>CTA·헤지펀드 순포지션 <span class="muted small">CFTC 실제 보고 · ${esc(asof)} 화요일 기준</span></h2>${old ? '<div class="note small" style="margin-bottom:8px">보고서가 평소보다 오래됐습니다(휴일·정부 일정으로 발표가 밀릴 수 있음).</div>' : ''}${staleNote(d.t)}<p class="small muted" style="margin:0 0 6px">순포지션은 (롱−숏)÷전체 계약입니다.</p>${CFT_MAIN.filter(k => net[k]).map(k => cftRow(k, net[k])).join('')}${CFT_NC.some(k => net[k]) ? `<h3>투기 거래자 전체 <span class="muted small">구 양식 ‘비상업’</span></h3>${CFT_NC.filter(k => net[k]).map(k => cftRow(k, net[k])).join('')}` : ''}${cftHistory()}<p class="small muted" style="margin:8px 0 0">CTA 만 따로 공개하는 자료는 없어 CTA 가 포함된 분류를 씁니다. 주가지수·국채의 숏에는 현물을 사고 선물을 파는 차익 거래가 많아 <b>수준보다 변화</b>를 보세요. 금요일 발표라 약 3일 늦고, 점수에는 반영하지 않습니다.</p>${ctaModel()}</div>`;
}

/* ───────── CTA 가격 모형(매일 갱신 · 실제 보유 아님) ───────── */
const CTA_MKTS = [['SPY', 'S&P500'], ['QQQ', '나스닥100'], ['IWM', '러셀2000'], ['IEF', '미 국채 7~10년'], ['TLT', '미 장기국채'], ['GC=F', '금'], ['CL=F', '원유'], ['HG=F', '구리'], ['DX-Y.NYB', '달러지수']];
const CTA_MEMO = {};
function ctaCalc(s) {
  const p = PX[s]; if (!p || p.c.length < 400) return null; const key = p.d.at(-1) + '|' + p.c.at(-1) + '|' + p.c.length; let m = CTA_MEMO[s];
  if (!m || m.key !== key) {
    const { pos, sig } = TA.cta(p.c), n = p.c.length; let top = 0; for (let i = Math.max(250, n - 1260); i < n; i++) top = Math.max(top, Math.abs(pos[i]));
    const idx = pos.map(v => v == null || !top ? null : v / top * 100);
    m = CTA_MEMO[s] = { key, idx, d: p.d, now: idx[n - 1], week: idx[n - 1] - idx[n - 6], sig: sig[n - 1], last: p.c[n - 1], flips: TA.CTA_H.map(h => [h, p.c[n - h]]) };   // 다음 날 종가가 이 값 위/아래인지로 각 기간 신호가 정해진다
  }
  return m;
}
function ctaModel() {
  const rows = CTA_MKTS.map(([s, name]) => {
    const m = ctaCalc(s); if (!m) return '';
    const w = Math.min(100, Math.abs(m.now)) / 2, long = m.now >= 0, f = v => v >= 1000 ? v.toLocaleString('en-US', { maximumFractionDigits: 0 }) : v.toFixed(2);
    const near = m.flips.slice().sort((a, b) => Math.abs(a[1] / m.last - 1) - Math.abs(b[1] / m.last - 1))[0];
    return `<button class="cot" data-dt="cta:${esc(s)}"><div class="row" style="justify-content:space-between"><b>${name}</b><span class="${Math.abs(m.now) < .5 ? 'muted' : long ? 'pos' : 'neg'}">${Math.abs(m.now) < .5 ? '중립' : (long ? '매수 쪽 ' : '매도 쪽 ') + Math.abs(m.now).toFixed(0)} <span class="small muted">(1주 ${m.week >= 0 ? '+' : ''}${m.week.toFixed(0)})</span></span></div><div class="ctab"><i class="${long ? 'l' : 's'}" style="width:${w.toFixed(1)}%"></i></div><div class="small muted">다음 마감이 <b>${f(near[1])}</b>(${F.pct(near[1] / m.last - 1)}) 위면 ${near[0]}일 신호 매수, 아래면 매도 ›</div></button>`;
  }).join('');
  if (!rows) return '';
  const C = ref('cta_check'), fit = C && C.funds ? Object.entries(C.funds).map(([k, x]) => `${k} ${x.weekly.toFixed(2)}`).join(' · ') : '';
  const Q = ref('cot_check'), mc = Q && Q.model, corr = mc ? [['ES', 'S&P500'], ['NQ', '나스닥100'], ['TY', '국채 10년'], ['GC', '금'], ['CL', '원유'], ['HG', '구리']].filter(([k]) => mc[k]).map(([k, n]) => `${n} ${mc[k].corr.toFixed(2)}`).join(' · ') : '';
  return `<details style="margin-top:12px"><summary class="b" style="cursor:pointer">가격으로 계산한 추세추종 모형(매일) 보기</summary><p class="small" style="margin:8px 0"><b>실제 보유 자료가 아닙니다.</b>${corr ? ` 위 CFTC 보고의 주간 변화와의 상관은 ${esc(corr)} 로, <b>주가지수·국채에서는 실제 포지션과 맞지 않았습니다.</b>` : ''}${fit ? ` 추세추종 ETF 수익과의 상관은 ${esc(fit)} 입니다.` : ''}</p>${rows}<p class="small muted" style="margin:8px 0 0">20·60·120·250일 추세 방향에 변동성 조절을 곱한 값이며 100 은 최근 5년 중 가장 큰 크기입니다.</p></details>`;
}

/* ───────── 만기별 예상 범위 · 실적 발표 ───────── */
// 예상 범위의 과거 확인(tools/em_check.py → data/em_check.json, SPY·QQQ)
let EMCHK = null, emAt = 0;
async function loadEmCheck() { if (EMCHK || Date.now() - emAt < 6e4) return; emAt = Date.now(); try { EMCHK = await jget('data/em_check.json', 8000); IDB.set('emchk', EMCHK); } catch (e) { try { EMCHK = (await IDB.get('emchk')) || null; } catch (x) { } } if (EMCHK && view !== 'acct') softRender(); }
const emStat = days => { const H = EMCHK && EMCHK.horizons; return !H || days > 40 ? null : H[days <= 3 ? '1d' : days <= 14 ? '1w' : '4w']; };   // 40일보다 먼 만기는 확인하지 않았다
const dLabel = d => esc(String(d).slice(2).replace(/-/g, '.'));
function coneChart(em, mark) {
  const rows = em.rows.filter(r => daysLeft(r[0]) <= 400 && r[0] >= new Date().toISOString().slice(0, 10)); if (rows.length < 2) return '';
  const W = 320, H = 170, pl = 4, pr = 46, pt = 8, pb = 20, spot = em.spot, T = Math.max(daysLeft(rows.at(-1)[0]), 1);
  const mx = maxOf(rows.map(r => r[2])), hi = spot + mx, lo = Math.max(0, spot - mx), X = t => pl + Math.sqrt(t / T) * (W - pl - pr), Y = v => pt + (1 - (v - lo) / (hi - lo || 1)) * (H - pt - pb);
  const up = rows.map(r => X(daysLeft(r[0])).toFixed(1) + ',' + Y(spot + r[2]).toFixed(1)), dn = rows.map(r => X(daysLeft(r[0])).toFixed(1) + ',' + Y(Math.max(0, spot - r[2])).toFixed(1)).reverse();
  const num = v => v.toLocaleString('en-US', { maximumFractionDigits: v >= 100 ? 0 : 1 }), mt = mark ? daysLeft(mark) : null;
  const ticks = [rows[0], rows[Math.floor(rows.length / 2)], rows.at(-1)].filter((r, i, a) => a.indexOf(r) === i);
  return `<svg class="cone" viewBox="0 0 ${W} ${H}" role="img" aria-label="만기일별 예상 가격 범위"><polygon points="${X(0).toFixed(1)},${Y(spot).toFixed(1)} ${up.join(' ')} ${dn.join(' ')}" fill="var(--infobg)" stroke="var(--info)" stroke-width="1.2"/><line x1="${pl}" x2="${W - pr}" y1="${Y(spot)}" y2="${Y(spot)}" stroke="var(--mut)" stroke-dasharray="3 3"/>${mt != null && mt <= T ? `<line x1="${X(mt)}" x2="${X(mt)}" y1="${pt}" y2="${H - pb}" stroke="var(--warn)" stroke-width="1.5"/><text x="${Math.min(X(mt) + 3, W - pr - 24)}" y="${pt + 10}" class="ct w">실적</text>` : ''}<text x="${W - pr + 4}" y="${Y(hi) + 9}" class="ct">${num(hi)}</text><text x="${W - pr + 4}" y="${Y(spot) + 4}" class="ct">${num(spot)}</text><text x="${W - pr + 4}" y="${Y(lo)}" class="ct">${num(lo)}</text>${ticks.map((r, i) => `<text x="${X(daysLeft(r[0]))}" y="${H - 5}" text-anchor="${i === 0 ? 'start' : 'middle'}" class="ct">${esc(String(r[0]).slice(5).replace('-', '/'))}</text>`).join('')}</svg>`;
}
const emRange = (spot, r) => { const f = v => v.toLocaleString('en-US', { maximumFractionDigits: spot >= 1000 ? 0 : 1 }); return f(Math.max(0, spot - r[2])) + ' ~ ' + f(spot + r[2]); };
function emBlock(em, earnDate) {
  const today = new Date().toISOString().slice(0, 10), rows = (em.rows || []).filter(r => r[0] >= today); if (!rows.length) return '<p class="muted small">남은 만기 자료가 없습니다.</p>';
  loadEmCheck(); const wide = r => { const s = emStat(daysLeft(r[0])); return s ? `<div class="small muted">90% ${emRange(spot, [r[0], r[1], r[2] * s.m90])}</div>` : ''; };
  const spot = em.spot, tr = r => `<tr><td>${dLabel(r[0])}<div class="small muted">${daysLeft(r[0])}일${r[3] ? ' · 호가 넓음' : ''}</div></td><td class="n">±${(r[2] / spot * 100).toFixed(1)}%</td><td class="n">${emRange(spot, r)}${wide(r)}</td></tr>`, head = '<thead><tr><th>만기일</th><th class="n">예상 폭</th><th class="n">범위</th></tr></thead>';
  return `<p class="small muted" style="margin:0 0 6px">기준 가격 <b>${spot.toLocaleString('en-US', { maximumFractionDigits: 2 })}</b> (${esc(em.asof)} 호가)${em.proxy ? ' · ' + esc(em.proxy) + ' ETF 기준' : ''}</p>${coneChart(em, earnDate)}<div class="tw"><table>${head}<tbody>${rows.slice(0, 6).map(tr).join('')}</tbody></table></div>${rows.length > 6 ? `<details style="margin-top:6px"><summary class="small b" style="cursor:pointer">먼 만기 ${rows.length - 6}개 더 보기</summary><div class="tw"><table>${head}<tbody>${rows.slice(6).map(tr).join('')}</tbody></table></div></details>` : ''}<p class="small muted" style="margin:8px 0 0">등가격 콜+풋 가격으로 계산한 <b>시장이 값 매긴 변동폭</b>입니다. 방향이나 목표가가 아닙니다. ${emNote()} 자료: Nasdaq 옵션 호가.</p>`;
}
function emNote() {
  const H = EMCHK && EMCHK.horizons; if (!H) return '범위 안에서 끝날 가능성은 대략 60%라 벗어나는 일이 흔합니다.';
  const p = k => (H[k].in1 * 100).toFixed(0) + '%';
  return `SPY·QQQ ${esc(EMCHK.symbols.SPY[0].slice(0, 4))}~${esc(EMCHK.symbols.SPY[1].slice(0, 4))}년 확인: 이 범위 안에서 끝난 비율은 1일 ${p('1d')}, 1주 ${p('1w')}, 4주 ${p('4w')}로 <b>열 번 중 네 번은 벗어났습니다</b>. 작은 글씨 ‘90%’는 같은 자료에서 열 번 중 아홉 번이 들어간 폭입니다. 개별 종목은 설정의 ‘실제 적중 기록’으로 확인 중입니다.`;
}
function earnMove(em, date, time) {
  if (!em || !date) return null; const rows = em.rows || [], inc = r => (time === 'pre' ? r[0] >= date : r[0] > date);
  const after = rows.find(inc); if (!after || daysLeft(after[0]) - daysLeft(date) > 45) return null;
  const before = [...rows].reverse().find(r => !inc(r) && r[0] >= em.asof), o = { after, pct: after[2] / em.spot, event: null };
  if (before) { const tA = Math.max(1, Math.round((Date.parse(after[0]) - Date.parse(em.asof)) / 864e5)), tB = Math.round((Date.parse(before[0]) - Date.parse(em.asof)) / 864e5); if (tB >= 3 && tA - tB <= 21) { const v = after[2] ** 2 - before[2] ** 2 * (tA / tB); if (v > 0) o.event = Math.sqrt(v) / em.spot; } }
  return o;
}
function earnCard(sym, d) {
  const e = d.earn; if (!e) return ''; const px = PX[sym], react = p => { if (!px) return p.move; let i = -1; for (let k = px.d.length - 1; k >= 0; k--) if (px.d[k] <= p.d) { i = k; break; } return i > 0 && i + 1 < px.c.length ? px.c[i + 1] / px.c[i - 1] - 1 : p.move; }; const n = e.next, past = (e.past || []).filter(p => p.d).map(p => ({ ...p, move: react(p) })), moves = past.map(p => p.move).filter(v => v != null), avg = moves.length ? moves.reduce((a, v) => a + Math.abs(v), 0) / moves.length : null;
  const mv = n ? earnMove(d.em, n.d, n.time) : null, when = n ? { pre: '장 시작 전', post: '장 마감 후' }[n.time] || '' : '';
  let h = `<div class="card"><h2>실적 발표 <span class="muted small">다음 일정 · 예상 등락 범위 · 참고</span></h2>`;
  if (n) h += `<div class="row" style="align-items:baseline"><b style="font-size:1.3rem">${esc(n.d)}</b><span>${daysLeft(n.d) === 0 ? '오늘' : daysLeft(n.d) + '일 남음'}</span>${pill(n.src === 'calendar' ? '일정 등록' : '추정일', n.src === 'calendar' ? 'good' : 'warn')}${when ? pill(when, 'mut') : ''}</div>${n.src !== 'calendar' ? '<p class="small muted" style="margin:4px 0 0">일정표에 아직 올라오지 않아 지난해 같은 분기 발표일을 기준으로 추정한 날짜입니다. 실제와 며칠~몇 주 다를 수 있습니다.</p>' : ''}`;
  else h += '<p class="muted small" style="margin:0">다음 발표일을 알 수 없습니다.</p>';
  if (mv) h += `<dl class="kv" style="margin-top:10px"><dt>실적일이 들어간 첫 만기(${dLabel(mv.after[0])})까지 예상 폭</dt><dd>±${(mv.pct * 100).toFixed(1)}%</dd><dt>그 범위</dt><dd>${emRange(d.em.spot, mv.after)}</dd>${mv.event != null ? `<dt>그중 실적 발표분 추정</dt><dd><b>±${(mv.event * 100).toFixed(1)}%</b></dd>` : ''}</dl><p class="small muted" style="margin:4px 0 0">만기까지의 폭에는 발표 전 평범한 날들의 움직임도 포함됩니다.${mv.event != null ? ' 발표분은 앞뒤 만기 가격 차이로 나눈 추정치입니다.' : ''}</p>`;
  else if (n) h += '<p class="small muted" style="margin:8px 0 0">발표일에 가까운 옵션 만기가 아직 없어 예상 폭을 따로 계산하지 못했습니다.</p>';
  if (past.length) h += `<h3>지난 발표 때 실제 움직임 <span class="muted small">발표 전날→다음날 종가${avg != null ? ' · 평균 ±' + (avg * 100).toFixed(1) + '%' : ''}</span></h3><div class="tw"><table><thead><tr><th>발표일</th><th class="n">주가</th><th class="n">EPS</th><th class="n">예상 대비</th></tr></thead><tbody>${past.map(p => `<tr><td>${dLabel(p.d)}</td><td class="n ${cls(p.move)}">${F.pct(p.move)}</td><td class="n">${p.eps != null ? p.eps.toFixed(2) : '–'}</td><td class="n ${cls(p.surprise)}">${p.surprise != null ? (p.surprise > 0 ? '+' : '') + p.surprise.toFixed(1) + '%' : '–'}</td></tr>`).join('')}</tbody></table></div>`;
  return h + '<p class="small muted" style="margin:8px 0 0">과거 반응과 옵션 가격은 다음 발표 결과를 알려 주지 않습니다. 점수에는 반영하지 않습니다.</p></div>';
}
function earnList(days) {   // 관심종목의 다가오는 실적 발표
  const d = POS.earnings; loadPos('earnings'); const today = new Date().toISOString().slice(0, 10), mine = new Set(watchSyms());
  return ((d && d.items) || []).filter(x => x.d >= today && mine.has(x.s) && (days == null || daysLeft(x.d) <= days));
}
function earnScheduleCard(days) {
  const list = earnList(days); if (!list.length) return days == null ? `<div class="card"><h2>실적 발표 예정</h2><p class="muted small" style="margin:0">${POS.earnings ? '예정된 발표 자료가 없습니다.' : '불러오는 중…'}</p></div>` : '';
  return `<div class="card"><h2>${days == null ? '실적 발표 예정' : '곧 실적 발표'} <span class="muted small">미국 개별주 · 눌러서 종목 보기</span></h2>${list.map(x => `<button class="act" style="grid-template-columns:1fr auto;padding:10px 12px;margin-bottom:6px" data-go="${esc(x.s)}"><div><b>${esc(x.s)}</b> <span class="small muted">${esc(x.d)}${x.time === 'pre' ? ' · 장전' : x.time === 'post' ? ' · 장후' : ''}</span></div><div class="row">${pill(x.src === 'calendar' ? '일정 등록' : '추정', x.src === 'calendar' ? 'good' : 'warn')}<b>D-${daysLeft(x.d)}</b></div></button>`).join('')}</div>`;
}

/* ───────── 종목 탭 카드 ───────── */
// 앱의 시세가 옵션 자료 기준일보다 오래됐으면 쓰지 않는다(자료에 담긴 기준 가격을 사용)
const freshSpot = (sym, asof) => { const p = PX[sym]; return p && p.c.length && (!asof || p.d.at(-1) >= asof) ? p.c.at(-1) : (asof ? null : priceOf(sym)); };
function posCard(sym) {
  const name = posFile(sym), d = POS[name]; loadPos(name);
  if (!d) return `<div class="card"><h2>포지션·수급 <span class="muted small">불러오는 중</span></h2><p class="muted small">자료를 불러오는 중입니다…</p></div>`;
  if (d.missing) return `<div class="card"><h2>포지션·수급 <span class="muted small">자료 없음</span></h2><p class="muted small" style="margin:0">이 종목은 수집 목록(data/universe.json) 밖이거나 아직 수집 전입니다. 목록 밖 종목은 자료를 받지 않습니다.</p></div>`;
  const range = !isKR(sym) && d.em ? `<div class="card"><h2>만기별 예상 범위 <span class="muted small">옵션 가격 기준 · 참고</span></h2>${staleNote(d.t)}${emBlock(d.em, d.earn && d.earn.next ? d.earn.next.d : null)}</div>` : '';
  return isKR(sym) ? krCard(sym, d) : earnCard(sym, d) + range + (d.opt ? `<div class="card"><h2>옵션 포지션 <span class="muted small">행사가별 그래프 · 참고</span></h2>${staleNote(d.t)}${optBlock('s:' + sym, d.opt, { flow: d.flow, spot: freshSpot(sym, d.flow && d.flow.asof) })}</div>` : '') + levCard(sym) + flowCard(sym, d);
}
function flowCard(sym, d) {
  const sv = (d.shortVol || []).filter(r => r[2] > 0), si = d.shortInt || [], ins = d.inst; if (!sv.length && !si.length && !ins) return '';
  let h = `<div class="card"><h2>공매도·기관 수급 <span class="muted small">참고 · 점수 미반영</span></h2>`;
  if (sv.length) {
    const ser = sv.map(r => r[1] / r[2] * 100), last = ser.at(-1), n = Math.min(20, ser.length), avg = ser.slice(-n).reduce((a, b) => a + b, 0) / n;
    h += `<h3 style="margin-top:0">일별 공매도 거래 비중</h3><button class="sig" data-dt="sv:${esc(sym)}" style="grid-template-columns:1fr auto;width:100%;background:none;border:0;border-bottom:1px solid var(--line);font:inherit;color:inherit;text-align:left;cursor:pointer"><div><div>${esc(sv.at(-1)[0])} <span class="muted small">›</span></div><div class="small muted">최근 ${n}일 평균 ${avg.toFixed(1)}%</div>${wkSpark(ser.slice(-40), true, true)}</div><div class="right"><b>${last.toFixed(1)}%</b></div></button><p class="small muted" style="margin:4px 0 8px">하루 거래 중 공매도로 체결된 비율입니다(FINRA 장외 보고 기준). 시장조성자의 거래도 포함돼 <b>이 비율이 곧 숏 포지션 규모는 아닙니다</b>.</p>`;
  }
  if (si.length) {
    const a = si[0], b = si[1], chg = b && b[1] ? a[1] / b[1] - 1 : null;
    h += `<h3>공매도 잔고(숏 포지션 규모) <span class="muted small">격주 발표</span></h3><dl class="kv"><dt>기준 결제일</dt><dd>${esc(a[0])}</dd><dt>공매도 잔고</dt><dd>${qty(a[1])}주 ${chg != null ? `<span class="small muted">(${F.pct(chg)})</span>` : ''}</dd><dt>갚는 데 걸리는 날(거래량 기준)</dt><dd>${a[3] != null ? (+a[3]).toFixed(1) + '일' : '–'}</dd></dl><details style="margin-top:6px"><summary class="small b" style="cursor:pointer">지난 기록</summary><div class="tw"><table><thead><tr><th>결제일</th><th class="n">잔고</th><th class="n">일수</th></tr></thead><tbody>${si.slice(0, 8).map(r => `<tr><td>${esc(r[0])}</td><td class="n">${qty(r[1])}</td><td class="n">${r[3] != null ? (+r[3]).toFixed(1) : '–'}</td></tr>`).join('')}</tbody></table></div></details>`;
  }
  if (ins) {
    const H = ins.holders || {}, g = k => (H[k] && H[k][0] != null && isFinite(+H[k][0]) ? +H[k][0] : null), inc = g('Increased Positions'), dec = g('Decreased Positions'), tot = (inc || 0) + (dec || 0);
    h += `<h3>기관 보유 <span class="muted small">13F 기반 · 분기 지연</span></h3><dl class="kv"><dt>기관 보유 비율</dt><dd>${ins.pct != null ? ins.pct.toFixed(1) + '%' : '–'}</dd><dt>지분을 늘린 / 줄인 기관</dt><dd>${inc != null ? inc.toLocaleString() : '–'} / ${dec != null ? dec.toLocaleString() : '–'}</dd><dt>새로 산 / 전부 판 기관</dt><dd>${g('New Positions') != null ? g('New Positions').toLocaleString() : '–'} / ${g('Sold Out Positions') != null ? g('Sold Out Positions').toLocaleString() : '–'}</dd></dl>${tot ? `<div class="pc" style="margin-top:6px"><i class="pc-c" style="width:${(inc / tot * 100).toFixed(1)}%"></i></div><div class="row small" style="justify-content:space-between"><span>늘림</span><span>줄임</span></div>` : ''}<details style="margin-top:6px"><summary class="small b" style="cursor:pointer">상위 보유 기관</summary><div class="tw"><table><thead><tr><th>기관</th><th class="n">보유 주식</th><th class="n">변화</th></tr></thead><tbody>${(ins.top || []).map(t => `<tr><td>${esc(t.name)}<div class="small muted">${esc(t.date)}</div></td><td class="n">${qty(t.shares)}</td><td class="n ${cls(t.chg)}">${sgn(t.chg)}</td></tr>`).join('')}</tbody></table></div></details><p class="small muted" style="margin:6px 0 0">보유 공시는 분기말 기준이라 최대 몇 달 늦습니다. 출처: Nasdaq 공개 자료.</p>`;
  }
  h += `<p class="small muted" style="margin:8px 0 0">개인 투자자의 미국 주식 보유·매매는 무료 공개 자료가 없어 선물의 ‘소규모 참여자’(시장 탭)로만 간접 확인합니다.</p></div>`;
  return h;
}
function krCard(sym, d) {
  const r = d.kr || []; if (!r.length) return '';
  const G = [['개인', 1, 'ind'], ['기관', 2, 'inst'], ['외국인', 3, 'frgn']], sum = (i, n) => r.slice(-n).reduce((a, x) => a + (x[i] || 0), 0);
  const cum = i => { let s = 0; return r.map(x => (s += x[i] || 0)); };
  return `<div class="card"><h2>투자자별 순매매 <span class="muted small">개인·기관·외국인 · 일별 · 참고</span></h2>${staleNote(d.t)}
  <div class="tw"><table><thead><tr><th>구분</th><th class="n">최근일</th><th class="n">5일</th><th class="n">20일</th></tr></thead><tbody>${G.map(([nm, i]) => `<tr><td><b>${nm}</b></td><td class="n ${cls(r.at(-1)[i])}">${sgn(r.at(-1)[i])}</td><td class="n ${cls(sum(i, 5))}">${sgn(sum(i, 5))}</td><td class="n ${cls(sum(i, 20))}">${sgn(sum(i, 20))}</td></tr>`).join('')}</tbody></table></div>
  <h3>누적 순매수 흐름 <span class="muted small">최근 ${r.length}거래일 · 눌러서 상세</span></h3>${G.map(([nm, i, k]) => { const c = cum(i); return `<button class="sig" data-dt="kr:${esc(sym)}:${k}" style="grid-template-columns:1fr auto;width:100%;background:none;border:0;border-bottom:1px solid var(--line);font:inherit;color:inherit;text-align:left;cursor:pointer"><div><div>${nm} <span class="muted small">›</span></div>${wkSpark(c, true, true)}</div><div class="right"><b class="${cls(c.at(-1))}">${sgn(c.at(-1))}</b><div class="small muted">누적(주)</div></div></button>`; }).join('')}
  <p class="small muted" style="margin:8px 0 0">외국인 보유율 ${r.at(-1)[5] != null ? r.at(-1)[5].toFixed(2) + '%' : '–'} · 기준일 ${esc(r.at(-1)[0])} · 수량은 주(株) 기준, +는 순매수입니다. 매수 주체가 사고판 사실일 뿐 앞으로의 방향을 뜻하지 않습니다. 출처: 네이버 금융.</p></div>`;
}

/* ───────── 시장 탭: 선물 포지션(CFTC) · 지수 옵션 ───────── */
const COT_GROUPS = [['am', '자산운용사', '연기금·펀드 등 기관'], ['lev', '레버리지 펀드', '헤지펀드 등'], ['dealer', '딜러', '은행·증권사(고객의 반대편에 서는 경우가 많음)'], ['small', '소규모 참여자', '보고 의무가 없는 작은 거래자(개인 추정)']];
function cotCard() {
  const d = POS.cot; loadPos('cot');
  if (!d || !d.markets) return `<div class="card"><h2>선물 포지션 <span class="muted small">${d ? '자료 없음' : '불러오는 중'}</span></h2></div>`;
  const keys = Object.keys(d.markets); if (!keys.includes(COT_SEL)) COT_SEL = keys[0]; const m = d.markets[COT_SEL], h = m.hist, a = h.at(-1), b = h.at(-2);
  const rows = COT_GROUPS.map(([k, nm, desc]) => {
    const [l, s] = a[k], net = l - s, prev = b ? b[k][0] - b[k][1] : null, tot = l + s || 1, ser = h.map(x => x[k][0] - x[k][1]);
    return `<button class="cot" data-dt="cot:${COT_SEL}:${k}"><div class="row" style="justify-content:space-between"><b>${nm}</b><span class="${cls(net)}">순 ${sgn(net)} <span class="small muted">${prev != null ? '(주간 ' + sgn(net - prev) + ')' : ''}</span></span></div><div class="small muted">${desc}</div><div class="pc"><i class="pc-c" style="width:${(l / tot * 100).toFixed(1)}%"></i></div><div class="row small" style="justify-content:space-between"><span>롱 ${qty(l)} (${(l / tot * 100).toFixed(0)}%)</span><span>숏 ${qty(s)} (${(s / tot * 100).toFixed(0)}%)</span></div>${wkSpark(ser.slice(-52), true, true)}<span class="small muted"> 순포지션 1년 추이 ›</span></button>`;
  }).join('');
  return `<div class="card"><h2>선물 포지션(롱·숏) <span class="muted small">CFTC 주간 · ${esc(a.d)} 화요일 기준</span></h2><div class="chips" style="margin-bottom:8px">${keys.map(k => `<button class="chip" data-pcot="${esc(k)}" aria-pressed="${k === COT_SEL}">${esc(d.markets[k].name)}</button>`).join('')}</div>${staleNote(d.t)}<dl class="kv" style="margin-bottom:6px"><dt>미결제약정(전체 계약)</dt><dd>${qty(a.oi)}</dd></dl>${rows}<p class="small muted" style="margin:8px 0 0">금요일에 발표되어 약 3일 늦습니다. 각 그룹의 롱·숏은 선물 계약 수이며, 현물 보유를 헤지하는 숏도 있어 숏이 많다고 하락을 예상한다는 뜻은 아닙니다. 점수에는 반영하지 않습니다.</p></div>`;
}
function idxOptCard() {
  const name = 'IDX_' + IDX_SEL, d = POS[name]; loadPos(name);
  const body = !d ? '<p class="muted small">불러오는 중…</p>' : (d.opt ? optBlock('i:' + IDX_SEL, d.opt, { wide: IDX_SEL === 'VIX', flow: d.flow, spot: IDX_SEL === 'VIX' ? priceOf('^VIX') : null }) : '<p class="muted small">자료가 아직 없습니다.</p>');
  const rng = d && d.em ? `<details style="margin-top:10px"><summary class="b" style="cursor:pointer">만기별 예상 범위 보기</summary><div style="margin-top:8px">${emBlock(d.em)}</div></details>` : '';
  return `<div class="card"><h2>지수 옵션 포지션 <span class="muted small">S&P500 · 나스닥100 · VIX</span></h2><div class="chips" style="margin-bottom:8px">${[['SPX', 'S&P500'], ['NDX', '나스닥100'], ['VIX', 'VIX']].map(([k, n]) => `<button class="chip" data-pidx="${k}" aria-pressed="${k === IDX_SEL}">${n}</button>`).join('')}</div>${d && d.opt ? staleNote(d.t) : ''}${body}${rng}</div>`;
}
