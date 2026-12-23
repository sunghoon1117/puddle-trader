"""매일 자체 검증 → data/check/report.json · forward.json
    python tools/selfcheck.py            전체 검사 + 실제 적중 기록 갱신
    python tools/selfcheck.py --carry    검사 없이 직전 결과만 이어받기(잦은 시세 갱신 실행용)
    python tools/selfcheck.py --alert    자료 문제가 사흘 연속이면 종료 코드 1(배포 뒤 알림 메일용)
① 계산 검사: 점수·차트 규칙의 미래 참조, 옵션 계산식. 실패하면 종료 코드 2(배포 중단 대상).
② 자료 검사: 다른 출처와 종가 대조, 날짜·급변·지연, 옵션 자료의 앞뒤가 맞는지. 문제는 보고서에 남기고 종료 코드 0.
③ 실제 적중 기록: 오늘 낸 값(매수 신호·만기별 예상 범위·실적 추정일·옵션 벽)을 적어 두고, 결과가 나오면 맞춰 본다.
접근을 막으면(403/429) 우회하지 않고 그 검사를 '확인 못 함'으로 남긴다. 환경변수 SITE_URL: 직전 배포본의 기록을 이어받는다."""
import datetime as dt, json, math, os, subprocess, sys, time

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, "tools"))
sys.dont_write_bytecode = True
import position_collect as PC               # noqa: E402  (요청·불러오기·옵션 계산을 함께 쓴다)

DATA = PC.DATA
NOW = time.time()
TODAY = dt.datetime.now(dt.timezone.utc).date()
checks = []


def add(cid, name, ok, detail, kind="data"):
    checks.append({"id": cid, "name": name, "ok": bool(ok), "detail": detail, "kind": kind})


def local(rel, default=None):
    return PC.load(os.path.join(DATA, rel), default)


def safe(s):
    return PC.safe(s)


# ───────── ① 계산 ─────────
def check_math():
    bad = []
    for k, v, t, call in [(100, 0.4, 0.1, True), (90, 0.55, 0.02, False), (120, 0.3, 0.5, True), (100, 1.2, 1 / 365, False)]:
        s, r, h = 100.0, 0.04, 0.01
        price = PC.bs_price(s, k, t, r, v, call)
        iv = PC.implied_vol(price, s, k, t, r, call)
        d_num = (PC.bs_price(s + h, k, t, r, v, call) - PC.bs_price(s - h, k, t, r, v, call)) / (2 * h)
        g_num = (PC.bs_price(s + h, k, t, r, v, call) - 2 * price + PC.bs_price(s - h, k, t, r, v, call)) / h / h
        if price > 0.01 and (iv is None or abs(iv - v) > 1e-4):
            bad.append(f"내재변동성 K={k}")
        if abs(PC.bs_delta(s, k, t, r, v, call) - d_num) > 1e-3 or abs(PC.bs_gamma(s, k, t, r, v) - g_num) > 1e-3:
            bad.append(f"델타·감마 K={k}")
    if PC.max_pain({90: (0, 100), 100: (50, 50), 110: (100, 0)}) != 100:
        bad.append("맥스페인")
    add("math", "옵션 계산식(내재변동성·델타·감마·맥스페인)", not bad, ", ".join(bad) or "수치 미분과 일치", "code")


def check_js():
    try:
        r = subprocess.run(["node", os.path.join(ROOT, "tools", "selfcheck_js.js")], capture_output=True, text=True, encoding="utf8", timeout=420)
        out = json.loads(r.stdout.strip().splitlines()[-1])
    except Exception as e:
        add("js", "점수·차트 규칙 검사 실행", False, str(e)[:120], "code")
        return []
    checks.extend(out["checks"])
    return out["signals"]


# ───────── ② 자료 ─────────
def check_prices(uni, px):
    bad, stale = [], []
    for s, p in px.items():
        d, c = p["d"], p["c"]
        if s.endswith("=X") and any(dt.date.fromisoformat(x).weekday() >= 5 for x in d[-250:]):
            bad.append(f"{s} 주말 날짜")
        if d != sorted(set(d)):
            bad.append(f"{s} 날짜 순서·중복")
        if s not in ("^VIX", "^VIX3M", "CL=F", "^IRX"):
            for i in range(max(1, len(c) - 20), len(c)):
                if c[i - 1] > 0 and abs(c[i] / c[i - 1] - 1) > 0.45:
                    bad.append(f"{s} {d[i]} 하루 {(c[i] / c[i - 1] - 1) * 100:+.0f}%")
        age = (TODAY - dt.date.fromisoformat(d[-1])).days
        if age > (9 if s.endswith((".KS", ".KQ")) or s.startswith("^K") else 5):
            stale.append(f"{s} {d[-1]}")
    add("px", "시세의 날짜·급변 이상", not bad, ", ".join(bad[:5]) or f"{len(px)}개 정상")
    add("fresh", "시세가 최신", not stale, ", ".join(stale[:5]) or "모두 최근 거래일")


def check_cross(uni, px):
    """미국 종목·ETF 는 Nasdaq, 한국은 KODEX 200 을 네이버와 대조(개별주는 네이버 값에 장 마감 후 거래가 섞여 비교하지 않음)"""
    done, bad, skip = 0, [], []
    for w in uni["watch"]:
        s = w["sym"]
        if s.endswith((".KS", ".KQ")) and s != "069500.KS":
            continue
        if s not in px:
            continue
        try:
            other = {}
            if s == "069500.KS":
                for r in json.loads(PC.get("https://m.stock.naver.com/api/stock/069500/price?pageSize=12&page=1", "naver", 30)):
                    other[r["localTradedAt"][:10]] = PC.num(r["closePrice"])
            else:
                cls = "stocks" if w.get("type") == "stock" else "etf"
                j = json.loads(PC.get(f"https://api.nasdaq.com/api/quote/{s}/historical?assetclass={cls}&fromdate={(TODAY - dt.timedelta(days=20)).isoformat()}&limit=20&todate={TODAY.isoformat()}", "nasdaq", 30))
                for r in j["data"]["tradesTable"]["rows"]:
                    m, d, y = r["date"].split("/")
                    other[f"{y}-{m}-{d}"] = PC.num(r["close"])
        except Exception as e:
            skip.append(f"{s}({str(e)[:30]})")
            continue
        mine = dict(zip(px[s]["d"], px[s]["c"]))
        common = [d for d in sorted(set(mine) & set(other)) if d < TODAY.isoformat() and other[d]][-8:]   # 오늘 진행 중 값은 제외
        if not common:
            skip.append(s)
            continue
        done += 1
        for d in common:
            if abs(mine[d] / other[d] - 1) > 0.005:
                bad.append(f"{s} {d} {mine[d]}≠{other[d]}")
    add("cross", "종가를 다른 출처와 대조(0.5% 이내)", not bad, ", ".join(bad[:4]) or f"{done}개 일치" + (f" · 확인 못 함 {len(skip)}" if skip else ""), "data" if done else "skip")


def check_options(uni, px):
    bad, n, stale = [], 0, []
    st0 = local("pos/status.json", {}) or {}
    # Nasdaq 가 응답하지 않는 외부 장애(서버·PC 모두 시간 초과)면 우회하지 않고 이전 값을 유지한다 → 14일까지는 ‘확인 못 함’으로 적고 실패로 세지 않는다
    outage = any("nasdaq" in x and ("쉼" in x or "휴지" in x or "timed out" in x or "시간 초과" in x) or "옵션 호가" in x for x in st0.get("notes", []))
    for w in uni["watch"]:
        s = w["sym"]
        if "." in s or s not in px:
            continue
        d = local(f"pos/{safe(s)}.json")
        f = (d or {}).get("flow")
        if not f:
            bad.append(f"{s} 옵션 호가 없음")
            continue
        n += 1
        close = dict(zip(px[s]["d"], px[s]["c"])).get(f["asof"])
        t_end = dt.datetime.fromisoformat(f["asof"] + "T21:30:00+00:00").timestamp()   # 장 마감 뒤에 받은 값만 종가와 대조(장중 수집분의 기준가는 그날 종가와 다른 게 정상)
        if close and (f.get("t") or 0) >= t_end and abs(f["spot"] / close - 1) > 0.015:
            bad.append(f"{s} 기준가 {f['spot']}≠종가 {close}")
        if f.get("cover", 0) < 0.8:   # 수집기가 쓰는 기준(usable_flow)과 같게
            bad.append(f"{s} 감마 계산 범위 {f.get('cover', 0) * 100:.0f}%")
        rows = (d.get("em") or {}).get("rows") or []
        inv = sum(1 for a, b in zip(rows, rows[1:]) if b[2] < a[2] * 0.9)
        if inv > 1:
            bad.append(f"{s} 먼 만기의 예상 폭이 더 작음 {inv}곳")
        late = (TODAY - dt.date.fromisoformat(f["asof"])).days
        if late > (14 if outage else 4):
            bad.append(f"{s} 옵션 자료 지연 {f['asof']}")
        elif late > 4:
            stale.append(f"{s} {f['asof']}")
    st = local("pos/status.json", {})
    notes = [x for x in st.get("notes", []) if not (outage and ("nasdaq" in x or "옵션 호가" in x or "배당" in x or "시간 상한" in x or "timed out" in x))]
    if notes:
        bad.append(f"수집 문제 {len(notes)}건: {notes[0][:50]}")
    add("opt", "옵션 자료의 앞뒤가 맞음", not bad, ", ".join(bad[:4]) or (f"{n}개 정상" + (f" · Nasdaq 응답 없음으로 이전 값 유지({stale[0]} 등 {len(stale)}개, 확인 못 함)" if stale else "")))
    two = []
    for w in uni["watch"]:
        f = (local(f"pos/{safe(w['sym'])}.json") or {}).get("flow") or {}
        if f.get("oiDiff") is not None:
            two.append((f["oiDiff"], w["sym"]))
    if two:
        off = [f"{s} {x * 100:.1f}% 차이" for x, s in sorted(two, reverse=True) if x > 0.15]   # 두 출처는 갱신 시각이 달라 며칠 차이가 나면 5~10% 벌어지는 게 정상
        add("oi2", "옵션 미결제약정이 두 출처(OCC·Nasdaq)에서 일치", not off, ", ".join(off[:4]) or f"{len(two)}개 일치(차이 15% 이내)")
    cot = local("pos/cot.json", {}) or {}
    net = cot.get("net") or {}
    late = [f"{k} {v['rows'][-1][0]}" for k, v in net.items() if (TODAY - dt.date.fromisoformat(v["rows"][-1][0])).days > 16]
    add("cot", "선물 순포지션(CFTC) 보고가 최신", bool(net) and not late, ", ".join(late[:4]) or (f"{len(net)}개 시장" if net else "자료 없음"))
    tk = local("tracker/status.json", {}) or {}
    ok_at = tk.get("sec_ok_at")
    age = (NOW - ok_at) / 86400 if ok_at else None
    add("sec", "PC 수집(SEC 거물 거래)이 최근 14일 안에 성공", age is not None and age <= 14, f"마지막 성공 {age:.1f}일 전" if age is not None else "성공 기록 없음 — PC 예약 작업·전원 확인")
    ps = local("pos/status.json", {}) or {}
    pa = (NOW - ps.get("t", 0)) / 86400
    add("posage", "포지션·수급 수집이 최근 4일 안에 실행(주말 포함)", pa <= 4, f"마지막 수집 {pa:.1f}일 전")
    cal = local("calendar.json", {}) or {}
    ahead = [e for e in cal.get("events", []) if "FOMC" in str(e) and TODAY.isoformat() <= str(e.get("d", "")) <= (TODAY + dt.timedelta(days=75)).isoformat()]
    add("cal", "연준 회의 일정이 앞으로 75일 안에 있음", bool(ahead), f"{len(ahead)}건" if ahead else "일정 없음")
    mac = local("macro.json", {})
    old = [k for k, v in (mac.get("series") or {}).items() if (TODAY - dt.date.fromisoformat(v["d"][-1])).days > (100 if k == "JTSJOL" else 75 if k in ("UNRATE", "CPIAUCSL", "WPSFD49207", "PAYEMS") else 20)]   # 월간 지표는 발표가 한 달에 한 번
    add("macro", "금리·경제지표가 최신", mac.get("series") and not old, ", ".join(old) or f"{len(mac.get('series', {}))}개")
    notes = [str(x) for x in mac.get("notes") or []]
    t10 = ((mac.get("series") or {}).get("T10Y") or {}).get("d") or [None]
    t10age = (TODAY - dt.date.fromisoformat(t10[-1])).days if t10[-1] else 99
    add("tsy", "재무부 금리가 5일 안의 값(일시적 수집 실패는 값이 오래될 때만 문제)", t10age <= 5, "; ".join(notes[:2])[:90] or f"마지막 {t10[-1]}")


# ───────── ③ 실제 적중 기록 ─────────
def forward(uni, px, signals, log):
    em, sig, earn, wall = log.setdefault("em", []), log.setdefault("signals", []), log.setdefault("earn", []), log.setdefault("walls", [])
    seen_em = {(r["s"], r["x"], r["h"]) for r in em}
    for w in uni["watch"]:
        s = w["sym"]
        if "." in s:
            continue
        d = local(f"pos/{safe(s)}.json") or {}
        e = d.get("em")
        if e:
            asof = dt.date.fromisoformat(e["asof"])
            for h, lo, hi, target in (("1d", 1, 4, 1), ("1w", 5, 10, 7), ("4w", 24, 34, 28)):
                c = [r for r in e["rows"] if lo <= (dt.date.fromisoformat(r[0]) - asof).days <= hi]
                if c:
                    r = min(c, key=lambda r: abs((dt.date.fromisoformat(r[0]) - asof).days - target))
                    if (s, r[0], h) not in seen_em:   # 같은 만기는 처음 기록한 값만(겹침 방지)
                        em.append({"s": s, "h": h, "a": e["asof"], "x": r[0], "p": e["spot"], "w": r[2]})
                        seen_em.add((s, r[0], h))
        er = d.get("earn") or {}
        nx = er.get("next")
        if nx and nx.get("src") == "estimate" and not any(r["s"] == s and r.get("real") is None and r["est"] == nx["d"] for r in earn):
            earn.append({"s": s, "made": TODAY.isoformat(), "est": nx["d"], "real": None})
        for r in earn:
            if r["s"] == s and r.get("real") is None:
                hit = sorted(p["d"] for p in er.get("past", []) if p["d"] > r["made"] and abs((dt.date.fromisoformat(p["d"]) - dt.date.fromisoformat(r["est"])).days) <= 45)
                if hit:
                    r["real"] = hit[0]
        for r in d.get("wallLog", []):
            if r[2] != "all" and not any(q["s"] == s and q["x"] == r[2] for q in wall):
                wall.append({"s": s, "a": r[0], "p": r[1], "x": r[2], "c": r[3], "t": r[4]})
    have = {(r["s"], r["d"]) for r in sig}
    start = log.setdefault("since", TODAY.isoformat())
    for g in signals:
        # 기록을 시작하기 전에 이미 켜진 신호는 넣지 않는다(지난 결과를 아는 상태의 기록 방지)
        if (g["sym"], g["date"]) not in have and g["date"] >= (dt.date.fromisoformat(start) - dt.timedelta(days=4)).isoformat():
            sig.append({"s": g["sym"], "d": g["date"], "k": g["k"]})

    def close_on(s, day):
        p = px.get(s)
        if not p or p["d"][-1] <= day:      # 만기일 다음 자료가 있어야 확정(당일 진행 중 값 제외)
            return None
        i = next((i for i in range(len(p["d"]) - 1, -1, -1) if p["d"][i] <= day), None)
        return p["c"][i] if i is not None and (dt.date.fromisoformat(day) - dt.date.fromisoformat(p["d"][i])).days <= 3 else None

    for r in em:
        if "r" not in r:
            c = close_on(r["s"], r["x"])
            if c:
                r["r"] = round(abs(c - r["p"]) / r["w"], 3)
    for r in wall:
        if "bc" not in r:
            c = close_on(r["s"], r["x"])
            if c:
                r["bc"] = None if r["c"] is None else int(c > r["c"])
                r["bt"] = None if r["t"] is None else int(c < r["t"])
    for r in sig:
        p = px.get(r["s"])
        if not p:
            continue
        i = next((i for i, d in enumerate(p["d"]) if d > r["d"]), None)   # 신호 다음 거래일 종가에 샀다고 본다
        for h in (20, 60):
            if f"r{h}" not in r and i is not None and i + h < len(p["c"]) - 0:
                if i + h < len(p["c"]) - 1:
                    base = [p["c"][k + h] / p["c"][k] - 1 for k in range(max(0, len(p["c"]) - 2520), len(p["c"]) - h)]
                    r[f"r{h}"] = round(p["c"][i + h] / p["c"][i] - 1, 4)
                    r[f"b{h}"] = round(sum(base) / len(base), 4)
                    r[f"bw{h}"] = round(sum(1 for x in base if x > 0) / len(base), 4)
    log["em"], log["signals"], log["earn"], log["walls"] = em[-4000:], sig[-1500:], earn[-300:], wall[-3000:]


def summarize(log):
    out = {"since": log.get("since"), "em": {}, "signals": {}, "walls": {}, "earn": {}}
    for h in ("1d", "1w", "4w"):
        rows = [r for r in log.get("em", []) if r["h"] == h]
        done = [r["r"] for r in rows if "r" in r]
        out["em"][h] = {"n": len(done), "wait": len(rows) - len(done), "in1": round(sum(1 for x in done if x <= 1) / len(done), 3) if done else None}
    for h in (20, 60):
        done = [r for r in log.get("signals", []) if f"r{h}" in r]
        n = len(done)
        out["signals"][str(h)] = {"n": n, "win": round(sum(1 for r in done if r[f"r{h}"] > 0) / n, 3) if n else None, "baseWin": round(sum(r[f"bw{h}"] for r in done) / n, 3) if n else None,
                                  "mean": round(sum(r[f"r{h}"] for r in done) / n, 4) if n else None, "baseMean": round(sum(r[f"b{h}"] for r in done) / n, 4) if n else None}
    out["signals"]["total"] = len(log.get("signals", []))
    for key, name in (("bc", "call"), ("bt", "put")):
        done = [r[key] for r in log.get("walls", []) if r.get(key) is not None]
        out["walls"][name] = {"n": len(done), "beyond": round(sum(done) / len(done), 3) if done else None}
    err = [abs((dt.date.fromisoformat(r["real"]) - dt.date.fromisoformat(r["est"])).days) for r in log.get("earn", []) if r.get("real")]
    out["earn"] = {"n": len(err), "medianDays": sorted(err)[len(err) // 2] if err else None}
    return out


def main():
    os.makedirs(os.path.join(DATA, "check"), exist_ok=True)
    prev = PC.site_or_local("check/report.json", None)
    log = PC.site_or_local("check/forward.json", None) or {"t": 0}
    if "--alert" in sys.argv:
        rep = local("check/report.json") or {}
        h = rep.get("history", [])
        both = set.intersection(*[set(x.get("ids", [])) for x in h[-3:]]) if len(h) >= 3 else set()   # 사흘 연속일 때만(하루·이틀짜리 일시 문제로 메일이 오지 않게)
        names = [c["name"] + " — " + c["detail"] for c in rep.get("checks", []) if c["id"] in both]
        print("사흘 연속 문제:" if names else "사흘 연속 문제 없음", *names, sep="\n  ")
        return 1 if names else 0
    if "--carry" in sys.argv:
        for rel, v in (("check/report.json", prev), ("check/forward.json", log if log.get("t") else None)):
            if v is not None:
                PC.dump(rel, v)
        print("자체 검증: 직전 결과 이어받음")
        return 0
    uni = local("universe.json")
    px = {}
    for f in os.listdir(os.path.join(DATA, "px")):
        if f.endswith(".json"):
            v = local("px/" + f)
            px[v.get("s") or f[:-5]] = v
    check_math()
    signals = check_js()
    for fn in (check_prices, check_cross, check_options):
        try:
            fn(uni, px)
        except Exception as e:
            add(fn.__name__, "자료 검사 실행", False, str(e)[:100])
    try:
        forward(uni, px, signals, log)
        log["t"] = int(NOW)
        PC.dump("check/forward.json", log)
    except Exception as e:
        add("forward", "적중 기록 갱신", False, str(e)[:100], "code")
    failed = [c for c in checks if not c["ok"]]
    history = [h for h in (prev or {}).get("history", []) if h["d"] != TODAY.isoformat()]
    history.append({"d": TODAY.isoformat(), "n": len(checks), "fail": len(failed), "ids": [c["id"] for c in failed]})
    PC.dump("check/report.json", {"t": int(NOW), "checks": checks, "history": history[-90:], "forward": summarize(log)})
    for c in checks:
        print(("OK  " if c["ok"] else "문제 ") + c["name"] + " — " + c["detail"])
    print(f"자체 검증: {len(checks)}개 중 문제 {len(failed)}개")
    return 2 if any(c["kind"] == "code" for c in failed) else 0


if __name__ == "__main__":
    sys.exit(main())
