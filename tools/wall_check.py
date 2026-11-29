"""콜 벽·풋 벽의 과거 확인 → data/wall_check.json
    python tools/wall_check.py <옵션 자료 폴더>      (pyarrow·numpy 필요, 앱·배포에는 쓰지 않는 연구용)
자료: GitHub lambdaclass/options_portfolio_backtester 배포(data-v1)의 SPY·QQQ 일별 옵션(미결제약정·감마)과 일봉.
     원래 출처가 문서화돼 있지 않은 공개 자료라 저장소에는 결과 통계만 남긴다.

판정 기준(결과를 보기 전에 정함)
  표본: 금요일(또는 휴일 전날·토요일 표기) 만기마다 한 번. '주간' = 만기 3~10일 전 중 7일 전에 가장 가까운 날,
        '월물' = 셋째 주 만기의 15~28일 전 중 21일 전에 가장 가까운 날. 그 날 종가 시점의 자료만 쓴다.
  벽(앱과 같은 정의, 현재가 ±40% 안):  미결제약정 벽 = 현재가 위의 최대 콜 / 아래의 최대 풋
        감마 벽 = (콜 감마×계약 − 풋 감마×계약) 순액이 가장 큰/작은 행사가(현재가 위·아래 어느 쪽이든 그 위치 방향으로 판정)
  결과(다음 날 ~ 만기일): 닿음(고가·저가가 벽에 도달) · 넘어 마감(만기 종가가 벽 바깥) · 닿은 뒤 되돌림(닿았지만 만기 종가는 안쪽)
        · 자석(만기 종가가 벽의 ±0.5% 안). 맥스페인·총 미결제약정 최대 행사가는 자석만 본다.
  비교 기준: 같은 기간의 모든 거래일에서, 직전 20일 변동성으로 나눈 거리가 같은 '아무 선'의 확률.
  차이의 95% 구간은 표본 재추출(4,000회). 구간이 0 을 포함하면 '차이를 확인하지 못함'.
"""
import datetime as dt, json, os, sys
import numpy as np
import pyarrow as pa
import pyarrow.compute as pc
import pyarrow.parquet as pq

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
EPOCH = dt.date(1970, 1, 1)


def day(s):
    return (dt.date.fromisoformat(s) - EPOCH).days


def load_underlying(folder, sym):
    t = pq.read_table(os.path.join(folder, sym + "_underlying.parquet"), columns=["date", "high", "low", "close"])
    d = np.array([day(x[:10]) for x in t["date"].to_pylist()])
    o = np.argsort(d)
    return d[o], np.array(t["high"])[o], np.array(t["low"])[o], np.array(t["close"])[o]


def load_options(folder, sym):
    """만기 1~35일 남은 행만. 반환: 날짜, 만기, 행사가, 콜 여부, 미결제약정, 감마"""
    parts = []
    f = pq.ParquetFile(os.path.join(folder, sym + "_options.parquet"))
    for g in range(f.num_row_groups):
        t = f.read_row_group(g, columns=["date", "expiration", "strike", "type", "open_interest", "gamma"])
        d = np.asarray(t["date"].cast(pa.timestamp("s")).cast(pa.int64())) // 86400
        e = np.asarray(t["expiration"].cast(pa.timestamp("s")).cast(pa.int64())) // 86400
        m = (e - d >= 1) & (e - d <= 35)
        call = np.asarray(pc.equal(t["type"].cast(pa.string()), "call"))
        parts.append((d[m], e[m], np.asarray(t["strike"])[m], call[m], np.asarray(t["open_interest"])[m].astype(np.float64), np.nan_to_num(np.asarray(t["gamma"])[m].astype(np.float64))))
    return [np.concatenate([p[i] for p in parts]) for i in range(6)]


class Baseline:
    """모든 거래일의 h 일 뒤까지 최고·최저·마지막 움직임을 직전 20일 변동성으로 나눈 값"""

    def __init__(self, d, hi, lo, c, first, last):
        r = np.diff(np.log(c))
        self.sig = np.full(len(c), np.nan)
        for i in range(20, len(c)):
            self.sig[i] = r[i - 20:i].std(ddof=1)
        self.d, self.hi, self.lo, self.c = d, hi, lo, c
        self.idx = np.where((d >= first) & (d <= last) & ~np.isnan(self.sig) & (self.sig > 0))[0]
        self.cache = {}

    def get(self, h):
        if h not in self.cache:
            u = self.idx[self.idx + h < len(self.c)]
            s = self.sig[u] * np.sqrt(h)
            mx = np.array([self.hi[i + 1:i + h + 1].max() for i in u])
            mn = np.array([self.lo[i + 1:i + h + 1].min() for i in u])
            self.cache[h] = (np.log(mx / self.c[u]) / s, np.log(mn / self.c[u]) / s, np.log(self.c[u + h] / self.c[u]) / s)
        return self.cache[h]


def judge(B, i, j, k, band=0.005):
    """벽 k 를 i(관측일)~j(만기일) 구간에서 판정. 반환: {지표: (실제 0/1, 같은 거리의 기준 확률)}"""
    S, h = B.c[i], j - i
    s = B.sig[i] * np.sqrt(h)
    z = np.log(k / S) / s
    up = k > S
    zhi, zlo, zc = B.get(h)
    touched = B.hi[i + 1:j + 1].max() >= k if up else B.lo[i + 1:j + 1].min() <= k
    beyond = B.c[j] > k if up else B.c[j] < k
    bt = (zhi >= z) if up else (zlo <= z)
    bb = (zc > z) if up else (zc < z)
    out = {"touch": (float(touched), bt.mean()), "beyond": (float(beyond), bb.mean())}
    if touched and bt.any():
        out["reject"] = (float(not beyond), 1 - bb[bt].mean())
    lo_z, hi_z = np.log(k * (1 - band) / S) / s, np.log(k * (1 + band) / S) / s
    out["pin"] = (float(abs(B.c[j] / k - 1) <= band), ((zc >= lo_z) & (zc <= hi_z)).mean())
    return out


def max_pain(ks, coi, poi):
    pain = [(coi * np.maximum(x - ks, 0)).sum() + (poi * np.maximum(ks - x, 0)).sum() for x in ks]
    return ks[int(np.argmin(pain))]


def observe(folder, sym):
    ud, hi, lo, c = load_underlying(folder, sym)
    d, e, k, call, oi, gam = load_options(folder, sym)
    B = Baseline(ud, hi, lo, c, d.min(), d.max())
    pos = {int(x): i for i, x in enumerate(ud)}
    order = np.lexsort((k, d, e))
    d, e, k, call, oi, gam = (a[order] for a in (d, e, k, call, oi, gam))
    starts = np.flatnonzero(np.r_[True, (np.diff(e) != 0) | (np.diff(d) != 0)])
    ends = np.r_[starts[1:], len(d)]
    by_exp = {}
    for a, b in zip(starts, ends):
        by_exp.setdefault(int(e[a]), []).append((int(d[a]), a, b))
    events = []
    for exp, days in sorted(by_exp.items()):
        when = EPOCH + dt.timedelta(days=exp)
        wd = when.weekday()
        if wd not in (3, 4, 5):          # 목(휴일 앞)·금·토(2015년 이전 월물 표기)
            continue
        prior = ud[ud <= exp]
        if not len(prior) or exp - prior[-1] > 3:
            continue
        T = int(prior[-1])
        if wd == 3 and (exp + 1) in pos:  # 다음 날이 거래일인 목요일 만기는 주간 금요일 만기가 아님
            continue
        monthly = 15 <= (when - dt.timedelta(days=1 if wd == 5 else 0)).day <= 21
        for kind, lo_d, hi_d, target in (("weekly", 3, 10, 7), ("monthly", 15, 28, 21)):
            if kind == "monthly" and not monthly:
                continue
            cands = [x for x in days if lo_d <= exp - x[0] <= hi_d and x[0] in pos and x[0] < T]
            if not cands:
                continue
            t, a, b = min(cands, key=lambda x: (abs(exp - x[0] - target), x[0]))
            i, j = pos[t], pos[T]
            if j >= len(c) or np.isnan(B.sig[i]) or B.sig[i] <= 0:
                continue
            S = c[i]
            m = (k[a:b] >= S * 0.6) & (k[a:b] <= S * 1.4)
            ks, inv = np.unique(k[a:b][m], return_inverse=True)
            if len(ks) < 10:
                continue
            isc, o, g = call[a:b][m], oi[a:b][m], gam[a:b][m]
            coi = np.bincount(inv, weights=o * isc, minlength=len(ks)); poi = np.bincount(inv, weights=o * ~isc, minlength=len(ks))
            if coi.sum() + poi.sum() < 1000:
                continue
            net = np.bincount(inv, weights=o * g * isc, minlength=len(ks)) - np.bincount(inv, weights=o * g * ~isc, minlength=len(ks))
            walls = {}
            above, below = ks >= S, ks <= S
            if coi[above].any():
                walls["oi_call"] = ks[above][np.argmax(coi[above])]
            if poi[below].any():
                walls["oi_put"] = ks[below][np.argmax(poi[below])]
            if net.max() > 0:
                walls["gex_call"] = ks[int(np.argmax(net))]
            if net.min() < 0:
                walls["gex_put"] = ks[int(np.argmin(net))]
            walls["max_oi"] = ks[int(np.argmax(coi + poi))]
            walls["max_pain"] = max_pain(ks, coi, poi)
            for name, w in walls.items():
                if w == S:
                    continue
                res = judge(B, i, j, float(w))
                events.append({"sym": sym, "kind": kind, "wall": name, "t": t, "j": j, "dist": float(w / S - 1), "res": res})
    return events, (str(EPOCH + dt.timedelta(days=int(d.min()))), str(EPOCH + dt.timedelta(days=int(d.max()))))


def summarize(events, rng):
    out = {}
    for kind in ("weekly", "monthly"):
        for name in ("oi_call", "oi_put", "gex_call", "gex_put", "max_oi", "max_pain"):
            ev = [x for x in events if x["kind"] == kind and x["wall"] == name]
            if not ev:
                continue
            row = {"n": len(ev), "dist": round(float(np.median([x["dist"] for x in ev])), 4)}
            for m in (("pin",) if name in ("max_oi", "max_pain") else ("touch", "beyond", "reject", "pin")):
                v = np.array([x["res"][m] for x in ev if m in x["res"]])
                if len(v) < 20:
                    continue
                diff = v[:, 0] - v[:, 1]
                boot = diff[rng.integers(0, len(diff), (4000, len(diff)))].mean(axis=1)
                row[m] = {"n": len(v), "real": round(float(v[:, 0].mean()), 4), "base": round(float(v[:, 1].mean()), 4),
                          "lo": round(float(np.percentile(boot, 2.5)), 4), "hi": round(float(np.percentile(boot, 97.5)), 4)}
            out[f"{kind}.{name}"] = row
    return out


def main():
    if len(sys.argv) < 2:
        sys.exit("사용법: python tools/wall_check.py <옵션 자료 폴더>")
    folder = sys.argv[1]
    events, ranges = [], {}
    for sym in ("SPY", "QQQ"):
        if os.path.exists(os.path.join(folder, sym + "_options.parquet")):
            ev, r = observe(folder, sym)
            events += ev
            ranges[sym] = r
            print(sym, r, "관측", len(ev))
    rng = np.random.default_rng(20261129)
    out = {"made": dt.date.today().isoformat(), "symbols": ranges, "all": summarize(events, rng),
           "bySymbol": {s: summarize([x for x in events if x["sym"] == s], rng) for s in ranges},
           "halves": {n: summarize([x for x in events if (x["t"] < day("2019-01-01")) == (n == "early")], rng) for n in ("early", "late")}}
    with open(os.path.join(ROOT, "data", "wall_check.json"), "w", encoding="utf8") as f:
        json.dump(out, f, ensure_ascii=False, separators=(",", ":"))
    for key, row in out["all"].items():
        print(f"{key:18} n={row['n']:4} 거리중앙 {row['dist'] * 100:+.1f}%", end="")
        for m in ("touch", "beyond", "reject", "pin"):
            if m in row:
                x = row[m]
                mark = "*" if x["lo"] > 0 or x["hi"] < 0 else " "
                print(f" | {m} {x['real'] * 100:5.1f} vs {x['base'] * 100:5.1f}{mark}", end="")
        print()


if __name__ == "__main__":
    main()
