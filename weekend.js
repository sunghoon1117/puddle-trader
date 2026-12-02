'use strict';
/* 디벨롭 — 공용 도우미: 최대·최소, 미국 증시 휴장일 표, 작은 추세선. app.js·detail.js·positions.js 보다 먼저 로드된다. */
const maxOf = a => { let m = -Infinity; for (const x of a) if (x > m) m = x; return m; }, minOf = a => { let m = Infinity; for (const x of a) if (x < m) m = x; return m; };   // maxOf(배열) 은 배열이 아주 길면 스택 한도에 걸린다
// 미국 증시 휴장일·조기 마감일(NYSE 공시 기준 2026~2027). 이후 연도는 갱신이 필요하다.
const US_HOL = new Set(['2026-01-01', '2026-01-19', '2026-02-16', '2026-04-03', '2026-05-25', '2026-06-19', '2026-07-03', '2026-09-07', '2026-11-26', '2026-12-25', '2027-01-01', '2027-01-18', '2027-02-15', '2027-03-26', '2027-05-31', '2027-06-18', '2027-07-05', '2027-09-06', '2027-11-25', '2027-12-24']);
const US_EARLY = new Set(['2026-11-27', '2026-12-24', '2027-11-26']);
const wkSpark = (a, up, neutral) => {
  if (!a || a.length < 3) return ''; const lo = minOf(a), hi = maxOf(a), W = 64, H = 26;
  const pts = a.map((v, i) => (i / (a.length - 1) * W).toFixed(1) + ',' + (H - 2 - (hi === lo ? .5 : (v - lo) / (hi - lo)) * (H - 4)).toFixed(1)).join(' ');
  return `<svg class="spark" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" aria-hidden="true"><polyline points="${pts}" fill="none" stroke="${neutral ? 'var(--acc)' : up ? 'var(--good)' : 'var(--bad)'}" stroke-width="1.6" stroke-linejoin="round"/></svg>`;
};
