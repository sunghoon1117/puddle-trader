"""만기별 예상 범위(등가격 콜+풋)와 감마 계산의 과거 확인 → data/em_check.json
    python tools/em_check.py <옵션 자료 폴더>      (pyarrow·numpy 필요, 연구용. 자료는 wall_check.py 와 같다)
① 예상 범위: 앱과 같은 방식(현재가에 가장 가까운 행사가의 콜·풋 호가 중간값 합)으로 만든 ±범위 안에서
   만기일 종가가 끝난 비율. 기간(만기까지 1일 · 약 1주 · 약 4주)별, 만기마다 한 번.
   68%·90% 를 맞추려면 범위에 곱해야 하는 배수도 구한다.
② 감마: 앱의 계산(중간값 → 내재변동성 → 감마)을 자료 제공처의 감마와 비교한 상대 오차.
"""
import datetime as dt, json, math, os, sys
import numpy as np
import pyarrow as pa
import pyarrow.compute as pc
import pyarrow.parquet as pq

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, "tools"))
sys.dont_write_bytecode = True
import wall_check as W                      # noqa: E402
import position_collect as PC               # noqa: E402

HORIZONS = (("1d", 1, 1, 1), ("1w", 5, 9, 7), ("4w", 24, 32, 28))   # 이름, 최소·최대·목표 남은 일수


def load(folder, sym):
    parts = []
    f = pq.ParquetFile(os.path.join(folder, sym + "_options.parquet"))
    for g in range(f.num_row_groups):
        t = f.read_row_group(g, columns=["date", "expiration", "strike", "type", "bid", "ask", "gamma", "open_interest"])
        d = np.asarray(t["date"].cast(pa.timestamp("s")).cast(pa.int64())) // 86400
        e = np.asarray(t["expiration"].cast(pa.timestamp("s")).cast(pa.int64())) // 86400
        m = (e - d >= 1) & (e - d <= 33)
        call = np.asarray(pc.equal(t["type"].cast(pa.string()), "call"))
        parts.append((d[m], e[m], np.asarray(t["strike"])[m], call[m], np.nan_to_num(np.asarray(t["bid"])[m]), np.nan_to_num(np.asarray(t["ask"])[m]), np.nan_to_num(np.asarray(t["gamma"])[m].astype(float))))
    a = [np.concatenate([p[i] for p in parts]) for i in range(7)]
    o = np.lexsort((a[2], a[0], a[1]))
    return [x[o] for x in a]


def main():
    if len(sys.argv) < 2:
        sys.exit("사용법: python tools/em_check.py <옵션 자료 폴더>")
    folder = sys.argv[1]
    obs, gerr = [], []
    ranges = {}
    rng = np.random.default_rng(20261129)
    for sym in ("SPY", "QQQ"):
        if not os.path.exists(os.path.join(folder, sym + "_options.parquet")):
            continue
        ud, hi, lo, c = W.load_underlying(folder, sym)
        d, e, k, call, bid, ask, gam = load(folder, sym)
        ranges[sym] = [str(W.EPOCH + dt.timedelta(days=int(d.min()))), str(W.EPOCH + dt.timedelta(days=int(d.max())))]
        pos = {int(x): i for i, x in enumerate(ud)}
        starts = np.flatnonzero(np.r_[True, (np.diff(e) != 0) | (np.diff(d) != 0)])
        ends = np.r_[starts[1:], len(d)]
        by_exp = {}
        for a, b in zip(starts, ends):
            by_exp.setdefault(int(e[a]), []).append((int(d[a]), a, b))
        for exp, days in sorted(by_exp.items()):
            prior = ud[ud <= exp]
            if not len(prior) or exp - prior[-1] > 3:
                continue
            T = int(prior[-1])
            for name, lo_d, hi_d, target in HORIZONS:
                cands = [x for x in days if x[0] in pos and x[0] < T and lo_d <= (T - x[0]) <= hi_d]
                if not cands:
                    continue
                t, a, b = min(cands, key=lambda x: (abs(T - x[0] - target), x[0]))
                S = c[pos[t]]
                ks, isc, bd, ak = k[a:b], call[a:b], bid[a:b], ask[a:b]
                ok = (ak > 0) & (bd >= 0) & (ak >= bd)
                mids_c = {float(x): (p + q) / 2 for x, p, q in zip(ks[ok & isc], bd[ok & isc], ak[ok & isc])}
                mids_p = {float(x): (p + q) / 2 for x, p, q in zip(ks[ok & ~isc], bd[ok & ~isc], ak[ok & ~isc])}
                both = [x for x in mids_c if x in mids_p and mids_c[x] > 0 and mids_p[x] > 0]
                if not both:
                    continue
                kk = min(both, key=lambda x: abs(x - S))
                if abs(kk / S - 1) > 0.08:
                    continue
                em = mids_c[kk] + mids_p[kk]
                obs.append((sym, name, t, abs(c[pos[T]] - S) / em))
                # 감마 비교: 관측일의 외가격 계약 몇 개
                if name != "1d" and rng.random() < 0.25:
                    T_year = max(exp - t, 0.5) / 365
                    for x in rng.choice(np.array(both), size=min(6, len(both)), replace=False):
                        x = float(x)
                        if not 0.93 * S <= x <= 1.07 * S:
                            continue
                        side = x >= S
                        price = (mids_c if side else mids_p)[x]
                        iv = PC.implied_vol(price, S, x, T_year, 0.02, side)
                        ref = gam[a:b][(ks == x) & (isc == side)]
                        if iv and len(ref) and ref[0] > 0.002:
                            gerr.append((int(W.EPOCH.year + t // 365.25), PC.bs_gamma(S, x, T_year, 0.02, iv) / ref[0] - 1))
        print(sym, ranges[sym], "누적 관측", len(obs))
    out = {"made": dt.date.today().isoformat(), "symbols": ranges, "horizons": {}}
    for name, *_ in HORIZONS:
        rows = [o for o in obs if o[1] == name]
        if len(rows) < 50:
            continue
        r = np.array([o[3] for o in rows])
        def stat(v):
            boot = (v[rng.integers(0, len(v), (3000, len(v)))] <= 1).mean(axis=1)
            return {"n": len(v), "in1": round(float((v <= 1).mean()), 4), "lo": round(float(np.percentile(boot, 2.5)), 4), "hi": round(float(np.percentile(boot, 97.5)), 4),
                    "in125": round(float((v <= 1.25).mean()), 4), "in2": round(float((v <= 2).mean()), 4), "m68": round(float(np.quantile(v, 0.68)), 3), "m90": round(float(np.quantile(v, 0.9)), 3)}
        h = stat(r)
        h["bySymbol"] = {s: stat(np.array([o[3] for o in rows if o[0] == s])) for s in ranges}
        h["early"] = stat(np.array([o[3] for o in rows if o[2] < W.day("2019-01-01")] or [0.0]))
        h["late"] = stat(np.array([o[3] for o in rows if o[2] >= W.day("2019-01-01")]))
        out["horizons"][name] = h
    g = np.array([x[1] for x in gerr])
    out["gamma"] = {"n": len(g), "medianAbs": round(float(np.median(np.abs(g))), 4), "p90Abs": round(float(np.quantile(np.abs(g), 0.9)), 4), "bias": round(float(np.median(g)), 4),
                    "recent": {"n": int(sum(1 for x in gerr if x[0] >= 2020)), "medianAbs": round(float(np.median([abs(x[1]) for x in gerr if x[0] >= 2020])), 4)}}
    with open(os.path.join(ROOT, "data", "em_check.json"), "w", encoding="utf8") as f:
        json.dump(out, f, separators=(",", ":"))
    for name, h in out["horizons"].items():
        print(f"{name}: n={h['n']} 범위 안 {h['in1'] * 100:.1f}% [{h['lo'] * 100:.1f}, {h['hi'] * 100:.1f}] · 1.25배 {h['in125'] * 100:.1f}% · 2배 {h['in2'] * 100:.1f}% · 68%용 배수 {h['m68']} · 90%용 {h['m90']} | ~2018 {h['early']['in1'] * 100:.1f}% 2019~ {h['late']['in1'] * 100:.1f}% | SPY {h['bySymbol']['SPY']['in1'] * 100:.1f}% QQQ {h['bySymbol']['QQQ']['in1'] * 100:.1f}%")
    print("감마 상대 오차", out["gamma"])


if __name__ == "__main__":
    main()
