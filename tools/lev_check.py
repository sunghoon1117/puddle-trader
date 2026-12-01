"""레버리지 투자자 지표의 과거 확인 → data/lev_check.json
    python tools/lev_check.py
① 상승형 ETF 거래 비중(상승형÷(상승형+하락형), 5일 평균)이 최근 1년 중 상위·하위 10% 였던 날 뒤 20거래일의 기초자산 수익을
   '아무 날'과 비교(나스닥100·S&P500·반도체, 2012년 이후. 그 날까지의 자료만 사용, 다음 날 종가부터).
② 신용융자 잔고의 1년 증가율이 그때까지의 기록 중 상위 20% 였던 달 뒤 12개월 S&P500 수익을 '아무 달'과 비교(1997년 이후,
   발표 지연을 감안해 두 달 뒤부터). 요청이 막히면 우회하지 않고 중단한다."""
import datetime as dt, json, os, sys, time, urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, "tools"))
sys.dont_write_bytecode = True
import position_collect as PC               # noqa: E402

SETS = {"QQQ": (("TQQQ", 3), ("SQQQ", 3)), "SPY": (("SPXL", 3), ("SPXS", 3)), "SOXX": (("SOXL", 3), ("SOXS", 3))}


def chart(sym, interval="1d"):
    j = json.loads(PC.get(f"https://query1.finance.yahoo.com/v8/finance/chart/{sym}?period1=852076800&period2={int(time.time())}&interval={interval}", "yahoo", 60))
    r = j["chart"]["result"][0]
    q = r["indicators"]["quote"][0]
    return {time.strftime("%Y-%m-%d", time.gmtime(t + 43200)): (c, v or 0) for t, c, v in zip(r["timestamp"], q["close"], q["volume"]) if c}


def stat(xs):
    return {"n": len(xs), "win": round(sum(1 for x in xs if x > 0) / len(xs), 4), "mean": round(sum(xs) / len(xs), 5)} if xs else None


def main():
    out = {"made": dt.date.today().isoformat(), "etf": {}}
    pool = {"high": [], "low": [], "all": []}
    for under, ((ls, lm), (ss, sm)) in SETS.items():
        a, b, u = chart(ls), chart(ss), chart(under)
        days = [d for d in sorted(set(a) & set(b) & set(u)) if d >= "2012-01-01"]
        share = []
        for d in days:
            long_, short = a[d][0] * a[d][1] * lm, b[d][0] * b[d][1] * sm   # 분할 조정된 가격×거래량
            share.append(long_ / (long_ + short) if long_ + short else 0.5)
        ma = [sum(share[max(0, i - 4):i + 1]) / len(share[max(0, i - 4):i + 1]) for i in range(len(share))]
        last_hit = {"high": -99, "low": -99}
        for i in range(252, len(days) - 21):
            win = ma[i - 251:i + 1]
            rank = sum(1 for x in win if x <= ma[i]) / len(win)
            r = u[days[i + 21]][0] / u[days[i + 1]][0] - 1
            pool["all"].append(r)
            for name, cond in (("high", rank >= 0.9), ("low", rank <= 0.1)):
                if cond and i - last_hit[name] >= 10:
                    pool[name].append(r)
                    last_hit[name] = i
        out["etf"].setdefault("from", days[252])
        out["etf"]["to"] = days[-1]
        print(under, days[0], "~", days[-1])
    out["etf"].update({k: stat(v) for k, v in pool.items()})

    rows = PC.margin_debt()
    spx = chart("%5EGSPC", "1mo")
    month = {d[:7]: c for d, (c, _) in sorted(spx.items())}
    keys = [k for k, _ in rows]
    val = dict(rows)
    yoy = {}
    for i, k in enumerate(keys):
        if i >= 12:
            yoy[k] = val[k] / val[keys[i - 12]] - 1
    hist, high, every = [], [], []
    ym = list(yoy)
    months = sorted(month)
    for k in ym:
        hist.append(yoy[k])
        if len(hist) < 60:
            continue
        rank = sum(1 for x in hist if x <= yoy[k]) / len(hist)
        if k not in months:
            continue
        j = months.index(k) + 2          # 발표 지연
        if j + 12 >= len(months):
            continue
        r = month[months[j + 12]] / month[months[j]] - 1
        every.append(r)
        if rank >= 0.8:
            high.append(r)
    out["margin"] = {"from": ym[59], "high": stat(high), "all": stat(every)}
    with open(os.path.join(ROOT, "data", "lev_check.json"), "w", encoding="utf8") as f:
        json.dump(out, f, separators=(",", ":"))
    print(json.dumps(out, ensure_ascii=False))


if __name__ == "__main__":
    main()
