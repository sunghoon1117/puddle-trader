"""선물 순포지션(CFTC)의 과거 확인 → data/cot_check.json
    python tools/cot_check.py
① 6주 동안 순포지션(미결제약정 대비 %)이 그때까지의 기록 중 상위·하위 10% 만큼 크게 늘거나 준 주 뒤,
   해당 ETF·지수가 4주·13주 뒤 오른 비율과 평균 수익을 '아무 주'와 비교한다.
   보고서는 화요일 기준·금요일 발표이므로 다음 주 월요일(기준일+6일) 이후 첫 종가부터 계산한다(미래 자료 없음).
   몰려서 나온 신호는 6주 안에서는 한 번만 센다.
② 가격으로 계산한 CTA 모형(ta.js)의 주간 변화와 실제 순포지션 주간 변화의 상관.
가격은 data/px (야후), 포지션은 CFTC 공개 API. 요청이 막히면 우회하지 않고 중단한다."""
import bisect, datetime as dt, json, os, subprocess, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, "tools"))
sys.dont_write_bytecode = True
import position_collect as PC               # noqa: E402

LAG, GAP, MIN_HIST = 6, 6, 156


def price(sym):
    with open(os.path.join(ROOT, "data", "px", sym.replace("^", "_") + ".json"), encoding="utf8") as f:
        j = json.load(f)
    return j["d"], j["c"]


def stat(xs):
    return {"n": len(xs), "win": round(sum(1 for x in xs if x > 0) / len(xs), 4), "mean": round(sum(xs) / len(xs), 5)} if xs else None


def study(rows, px):
    d, c = px
    net = [(r[1] - r[2]) / r[3] for r in rows]
    chg = [None] * LAG + [net[i] - net[i - LAG] for i in range(LAG, len(net))]
    out = {}
    pools = {(side, h): [] for side in ("up", "down", "all") for h in (4, 13)}
    last = {"up": -99, "down": -99}
    seen, first, recent = [], None, []
    for i in range(LAG, len(rows)):
        seen.append(chg[i])
        if len(seen) < MIN_HIST:
            continue
        rank = sum(1 for x in seen if x <= chg[i]) / len(seen)
        start = (dt.date.fromisoformat(rows[i][0]) + dt.timedelta(days=6)).isoformat()
        j = bisect.bisect_left(d, start)
        if j >= len(d):
            continue
        first = first or rows[i][0]
        hit = "up" if rank >= 0.9 else "down" if rank <= 0.1 else None
        counted = bool(hit) and i - last[hit] >= GAP
        if counted:
            last[hit] = i
            recent.append([rows[i][0], hit])
        for h in (4, 13):
            k = j + h * 5
            if k >= len(c):
                continue
            r = c[k] / c[j] - 1
            pools[("all", h)].append(r)
            if counted:
                pools[(hit, h)].append(r)
    for side in ("up", "down", "all"):
        out[side] = {str(h): stat(pools[(side, h)]) for h in (4, 13)}
    out["from"], out["to"], out["events"] = first, rows[-1][0], recent[-8:]
    return out


MODEL_JS = r"""
const TA = require(process.argv[1]); let s = ''; process.stdin.on('data', x => s += x).on('end', () => {
  const j = JSON.parse(s), pos = TA.cta(j.c).pos, a = [], b = [];
  const at = day => { let lo = 0, hi = j.d.length; while (lo < hi) { const m = (lo + hi) >> 1; if (j.d[m] <= day) lo = m + 1; else hi = m; } return lo - 1; };
  for (let i = 1; i < j.rows.length; i++) { const p = at(j.rows[i - 1][0]), q = at(j.rows[i][0]); if (p < 0 || q <= p || pos[p] == null || pos[q] == null) continue;
    a.push(pos[q] - pos[p]); const n = r => (r[1] - r[2]) / r[3]; b.push(n(j.rows[i]) - n(j.rows[i - 1])); }
  const m = v => v.reduce((x, y) => x + y, 0) / v.length, ma = m(a), mb = m(b); let xy = 0, xx = 0, yy = 0;
  a.forEach((v, i) => { xy += (v - ma) * (b[i] - mb); xx += (v - ma) ** 2; yy += (b[i] - mb) ** 2; });
  process.stdout.write(JSON.stringify({ n: a.length, corr: xy / Math.sqrt(xx * yy) }));
});
"""


def model_corr(rows, px):
    r = subprocess.run(["node", "-e", MODEL_JS, os.path.join(ROOT, "ta.js")], input=json.dumps({"d": px[0], "c": px[1], "rows": rows}),
                       capture_output=True, text=True, encoding="utf8", timeout=120)
    if r.returncode:
        raise RuntimeError(r.stderr[-400:])
    v = json.loads(r.stdout)
    return {"n": v["n"], "corr": round(v["corr"], 3)}


def main():
    out = {"made": dt.date.today().isoformat(), "lag": LAG, "markets": {}, "model": {}}
    for key, code, name, kind, sym in PC.CFTC_NET:
        rows = PC.cftc_rows(kind, code, 3000)
        px = price(sym)
        out["markets"][key] = dict(study(rows, px), name=name, kind=kind, px=sym)
        if kind != "nc":
            out["model"][key] = model_corr(rows[-520:], px)
        m = out["markets"][key]
        line = lambda s: " ".join("%s주 %s" % (h, "%.0f%%/%+.1f%%(n=%d)" % (v["win"] * 100, v["mean"] * 100, v["n"]) if v else "-") for h, v in m[s].items())
        print(f"{key:5} {m['from']}~{m['to']} 늘림 {line('up')} | 줄임 {line('down')} | 아무주 {line('all')} | 모형상관 {out['model'].get(key, {}).get('corr', '-')}")
    with open(os.path.join(ROOT, "data", "cot_check.json"), "w", encoding="utf8") as f:
        json.dump(out, f, ensure_ascii=False, separators=(",", ":"))


if __name__ == "__main__":
    main()
