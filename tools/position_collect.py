"""포지션·수급 수집(정적 모드) → data/pos/*.json. 모두 무료 공개 자료이며 점수에는 반영하지 않는 참고 정보다.
  · 옵션 미결제약정(행사가·만기): OCC(옵션청산회사) 공개 series-search (전 영업일 기준)
  · CTA·헤지펀드 선물 순포지션: CFTC 주간 보고(화요일 기준·금요일 발표)
  · 공매도: FINRA 일별 공매도 거래량 파일, Nasdaq 상장 종목은 격주 공매도 잔고
  · 기관 보유 요약: Nasdaq 공개 API(13F 기반)
  · 한국 투자자별 순매매(개인·기관·외국인): 네이버 금융 공개 JSON
  · 만기별 예상 변동 범위(등가격 콜+풋 가격)·실적 발표일과 과거 반응: Nasdaq 공개 API
  · 행사가별 거래량과 감마 노출(GEX) 추정: Nasdaq 옵션 호가표(종목당 요청 1번)에서 계산
  · 레버리지 투자자: 2·3배 ETF 의 상승형/하락형 거래대금(야후), FINRA 신용융자 잔고(월간, 1997~)
 접근을 막으면(403/429) 우회하지 않고 해당 출처만 12시간 쉬며 이전 데이터를 유지한다. 하루 약 1회만 새로 받는다(--force 로 강제).
 환경변수 SITE_URL: 직전 배포본을 이어받아 이력을 보존.
"""
import datetime as dt, io, json, math, os, re, sys, time, urllib.error, urllib.parse, urllib.request, zipfile
import xml.etree.ElementTree as ET

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA = os.path.join(ROOT, "data")
OUT = os.path.join(DATA, "pos")
SITE = os.environ.get("SITE_URL", "").strip().rstrip("/")
UA = {"User-Agent": "puddle-trader/1.0 (personal research)"}
SHORT_DAYS = 60
REFRESH_H = 10


class Blocked(Exception):
    pass


def safe(s):
    return s.replace("^", "_").replace("/", "_")


STATE = {"blocked": {}, "fail": {}}
T0 = time.time()
BUDGET = 540   # 이 시간(초)을 넘기면 남은 종목은 이전 값을 유지하고 마무리(작업 제한 시간에 잘려 기록이 안 남는 일을 막는다)


def get(url, source, timeout=60, raw=False):
    if STATE["blocked"].get(source, 0) > time.time():
        raise Blocked(source + " 휴지 중")
    time.sleep(0.5)
    try:
        with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=timeout) as r:
            b = r.read()
            STATE["fail"][source] = 0
            return b if raw else b.decode("utf8", "replace")
    except urllib.error.HTTPError as e:
        if e.code in (403, 429):
            STATE["blocked"][source] = time.time() + 12 * 3600
            raise Blocked("%s HTTP %d" % (source, e.code))
        raise
    except (OSError, ValueError) as e:   # 시간 초과·연결 끊김이 연달아 나면 같은 출처를 계속 두드리지 않고 이번 실행에서는 쉰다(우회 아님, 이전 값 유지)
        STATE["fail"][source] = STATE["fail"].get(source, 0) + 1
        if STATE["fail"][source] >= 3:
            STATE["blocked"][source] = time.time() + 2 * 3600
            STATE["fail"][source] = 0
            raise Blocked("%s 연속 %s — 2시간 쉼" % (source, type(e).__name__))
        raise


def load(path, default):
    try:
        with open(path, encoding="utf8") as f:
            return json.load(f)
    except Exception:
        return default


def site_or_local(rel, default):
    """배포본과 저장소 파일 중 갱신 시각(t)이 더 최신인 쪽을 사용"""
    loc = load(os.path.join(DATA, rel), None)
    rem = None
    if SITE:
        try:
            rem = json.loads(get(f"{SITE}/data/{urllib.parse.quote(rel)}", "site", 20))
        except Exception:
            rem = None
    if rem is None:
        return loc if loc is not None else default
    if loc is None:
        return rem
    return rem if rem.get("t", 0) >= loc.get("t", 0) else loc


def dump(rel, obj):
    p = os.path.join(DATA, rel)
    os.makedirs(os.path.dirname(p), exist_ok=True)
    with open(p + ".tmp", "w", encoding="utf8") as f:
        json.dump(obj, f, ensure_ascii=False, separators=(",", ":"))
    os.replace(p + ".tmp", p)


def num(s):
    t = re.sub(r"[^0-9.\-]", "", str(s or ""))
    try:
        return float(t)
    except ValueError:
        return None


# ───────── 옵션 미결제약정 (OCC) ─────────
def parse_occ(text, root):
    """{만기: {행사가: [콜, 풋]}} — FLEX(숫자로 시작)·조정 계약은 제외하고 루트와 루트W(위클리)만"""
    out = {}
    for ln in text.splitlines():
        tk = ln.split()
        if len(tk) < 8 or tk[0] not in (root, root + "W"):
            continue
        try:
            y, m, d, i, dec = int(tk[1]), int(tk[2]), int(tk[3]), int(tk[4]), int(tk[5])
            c, p = int(tk[-3]), int(tk[-2])
        except ValueError:
            continue
        exp = "%04d-%02d-%02d" % (y, m, d)
        k = i + dec / 1000
        row = out.setdefault(exp, {}).setdefault(k, [0, 0])
        row[0] += c
        row[1] += p
    return out


def max_pain(strikes):
    """만기 시점 옵션 매수자의 총 가치가 가장 작은(=매도자에게 유리한) 가격 — 참고용 지표"""
    ks = sorted(strikes)
    best, bv = None, None
    for s in ks:
        v = sum(strikes[k][0] * max(0, s - k) + strikes[k][1] * max(0, k - s) for k in ks)
        if bv is None or v < bv:
            best, bv = s, v
    return best


def third_friday(d):
    x = dt.date.fromisoformat(d)
    return x.weekday() == 4 and 15 <= x.day <= 21


def options_summary(sym, spot, today):
    data = parse_occ(get("https://marketdata.theocc.com/series-search?symbolType=U&symbol=" + urllib.parse.quote(sym), "occ"), sym)
    data = {e: s for e, s in data.items() if e >= today}
    if not data:
        raise RuntimeError("옵션 자료 없음")
    exps = sorted(data)
    totals = {e: (sum(v[0] for v in data[e].values()), sum(v[1] for v in data[e].values())) for e in exps}
    soon = [e for e in exps if (dt.date.fromisoformat(e) - dt.date.fromisoformat(today)).days <= 38 and dt.date.fromisoformat(e).weekday() in (3, 4)]   # 5주 안의 주간(금·휴일 전 목) 만기는 모두
    pick = exps[:3] + soon + [e for e in exps if third_friday(e)][:4]
    far = [e for e in exps if (dt.date.fromisoformat(e) - dt.date.fromisoformat(today)).days > 90]
    if far:
        pick.append(max(far, key=lambda e: sum(totals[e])))
    pick = sorted(set(pick))

    def near(strikes):
        if not spot:
            return strikes
        return {k: v for k, v in strikes.items() if spot * 0.6 <= k <= spot * 1.4}

    def rows(strikes):
        n = near(strikes)
        return [[k, n[k][0], n[k][1]] for k in sorted(n) if n[k][0] or n[k][1]]

    allk = {}
    for e in exps:
        for k, (c, p) in data[e].items():
            v = allk.setdefault(k, [0, 0])
            v[0] += c
            v[1] += p
    nk = near(allk)
    return {
        "_oi": data,                       # 감마 계산용 원본(저장 전에 뺀다)
        "asof": today, "spot": spot,
        "expiries": [{"d": e, "c": totals[e][0], "p": totals[e][1], "pain": max_pain(data[e]), "monthly": third_friday(e), "strikes": rows(data[e])} for e in pick],
        "all": {"c": sum(t[0] for t in totals.values()), "p": sum(t[1] for t in totals.values()), "strikes": rows(allk)},
        "byExpiry": [[e, totals[e][0], totals[e][1]] for e in exps],
        "walls": {"call": sorted(([k, v[0]] for k, v in nk.items() if v[0]), key=lambda x: -x[1])[:5], "put": sorted(([k, v[1]] for k, v in nk.items() if v[1]), key=lambda x: -x[1])[:5]},
    }


# ───────── 추세추종(CTA)·헤지펀드 순포지션 (CFTC 실제 보고) ─────────
# 금융선물은 TFF 보고의 '레버리지 펀드'(헤지펀드·CTA), 원자재는 세분류 보고의 '운용 자금(Managed Money, CTA 포함)',
# CTA 만 따로 떼어 공개하는 자료는 없다.
CFTC_SRC = {"lev": ("gpe5-46if", "lev_money_positions_long", "lev_money_positions_short"),
            "mm": ("72hh-3qpy", "m_money_positions_long_all", "m_money_positions_short_all")}
CFTC_NET = [("ES", "13874+", "S&P500", "lev", "SPY"), ("NQ", "20974+", "나스닥100", "lev", "QQQ"), ("RTY", "239742", "러셀2000", "lev", "IWM"),
            ("TY", "043602", "미 국채 10년", "lev", "IEF"), ("US", "020601", "미 장기국채", "lev", "TLT"), ("DX", "098662", "달러지수", "lev", "DX-Y.NYB"),
            ("GC", "088691", "금", "mm", "GC=F"), ("CL", "067651", "원유(WTI)", "mm", "CL=F"), ("HG", "085692", "구리", "mm", "HG=F"),
            ("VIX", "1170E1", "VIX 선물", "lev", "^VIX")]


def cftc_rows(kind, code, limit):
    """[[기준일(화), 롱, 숏, 미결제약정], …] 오래된 것부터"""
    ds, lf, sf = CFTC_SRC[kind]
    q = {"$select": f"report_date_as_yyyy_mm_dd,open_interest_all,{lf},{sf}", "$where": f"cftc_contract_market_code='{code}'",
         "$order": "report_date_as_yyyy_mm_dd DESC", "$limit": str(limit)}
    rows = json.loads(get(f"https://publicreporting.cftc.gov/resource/{ds}.json?" + urllib.parse.urlencode(q), "cftc"))
    out = {}
    for r in rows:
        oi, long_, short = num(r.get("open_interest_all")), num(r.get(lf)), num(r.get(sf))
        d = str(r.get("report_date_as_yyyy_mm_dd", ""))[:10]
        if re.fullmatch(r"\d{4}-\d\d-\d\d", d) and oi and long_ is not None and short is not None and 0 <= long_ <= oi and 0 <= short <= oi:
            out[d] = [d, int(long_), int(short), int(oi)]
    return [out[d] for d in sorted(out)]


def cftc_net(weeks=270):
    out, bad = {}, []
    for key, code, name, kind, px in CFTC_NET:
        try:
            rows = cftc_rows(kind, code, weeks)
            if len(rows) < 60:
                raise RuntimeError("기록 %d주" % len(rows))
            out[key] = {"name": name, "kind": kind, "px": px, "rows": rows}
        except Blocked:
            raise
        except Exception as e:
            bad.append(f"{key} {e}")
    if bad and not out:
        raise RuntimeError(", ".join(bad[:3]))
    return out


# ───────── 공매도 거래량 (FINRA) ─────────
def short_volume(prev, syms, today):
    have = prev.get("days", {})
    d = dt.date.fromisoformat(today) - dt.timedelta(days=1)   # 당일 파일은 아직 없으므로 전날부터
    wanted = []
    while len(wanted) < SHORT_DAYS and (dt.date.fromisoformat(today) - d).days < 100:
        if d.weekday() < 5:
            wanted.append(d.strftime("%Y%m%d"))
        d -= dt.timedelta(days=1)
    denied = 0
    for day in wanted:
        if day in have and all(s in have[day] for s in syms):
            continue
        try:
            txt = get(f"https://cdn.finra.org/equity/regsho/daily/CNMSshvol{day}.txt", "finra")
        except Blocked:
            # 휴장일처럼 파일이 없는 날짜에도 403 이 온다 → 연속 3회일 때만 실제 제한으로 보고 중단
            denied += 1
            if denied >= 3:
                break
            STATE["blocked"].pop("finra", None)
            continue
        except Exception:
            continue
        denied = 0
        row = {}
        for ln in txt.splitlines():
            p = ln.split("|")
            if len(p) >= 5 and p[1] in syms:
                row[p[1]] = [int(float(p[2])), int(float(p[4]))]
        if row:
            have[day] = row
    keep = set(wanted)
    return {"t": int(time.time()), "days": {k: v for k, v in have.items() if k in keep}}


def short_interest(sym):
    j = json.loads(get(f"https://api.nasdaq.com/api/quote/{sym}/short-interest?assetClass=stocks", "nasdaq", 30))
    rows = ((j.get("data") or {}).get("shortInterestTable") or {}).get("rows") or []
    out = []
    for r in rows[:12]:
        m, d, y = r["settlementDate"].split("/")
        out.append([f"{y}-{m}-{d}", num(r.get("interest")), num(r.get("avgDailyShareVolume")), r.get("daysToCover")])
    return out


def institutional(sym):
    j = json.loads(get(f"https://api.nasdaq.com/api/company/{sym}/institutional-holdings?limit=10&type=TOTAL&sortColumn=marketValue&sortOrder=DESC", "nasdaq", 30))
    d = j.get("data") or {}
    s = d.get("ownershipSummary") or {}
    if not s:
        return None
    cnt = {}
    for block in ("activePositions", "newSoldOutPositions"):
        for r in (d.get(block) or {}).get("rows") or []:
            cnt[r.get("positions", "")] = [num(r.get("holders")), num(r.get("shares"))]
    top = [{"name": r.get("ownerName"), "date": r.get("date"), "shares": num(r.get("sharesHeld")), "chg": num(r.get("sharesChange"))}
           for r in ((d.get("holdingsTransactions") or {}).get("table") or {}).get("rows") or []][:8]
    return {"pct": num((s.get("SharesOutstandingPCT") or {}).get("value")), "holders": cnt, "top": top}


# ───────── 한국: 투자자별 순매매 (네이버) ─────────
def kr_trend(sym, prev):
    code = sym.split(".")[0]
    rows = json.loads(get(f"https://m.stock.naver.com/api/stock/{code}/trend?pageSize=40", "naver", 30))
    m = {r[0]: r for r in prev}
    for r in rows:
        d = r["bizdate"]
        d = f"{d[:4]}-{d[4:6]}-{d[6:]}"
        m[d] = [d, num(r.get("individualPureBuyQuant")), num(r.get("organPureBuyQuant")), num(r.get("foreignerPureBuyQuant")), num(r.get("closePrice")), num(r.get("foreignerHoldRatio"))]
    return [m[k] for k in sorted(m)][-120:]


# ───────── 만기별 예상 변동 범위 (Nasdaq 옵션 가격) ─────────
def mid(bid, ask):
    b, a = num(bid), num(ask)
    return (b + a) / 2 if b is not None and a is not None and a > 0 and b >= 0 and a >= b else None


def option_chain(sym, cls):
    """Nasdaq 옵션 호가표 전체(cls: stocks·etf·index) → 기준 가격·기준일·만기별 행사가의 호가·거래량·미결제약정"""
    url = (f"https://api.nasdaq.com/api/quote/{sym}/option-chain?assetclass={cls}&limit=20000&fromdate=all&todate=undefined"
           "&excode=oprac&callput=callput&money=all&type=all")
    d = json.loads(get(url, "nasdaq", 90)).get("data") or {}
    head = d.get("lastTrade") or ""
    m = re.search(r"([0-9][0-9,]*\.?[0-9]*)\s*\(AS OF ([A-Z]{3} [0-9]{1,2}, [0-9]{4})", head)
    if not m:
        raise RuntimeError("옵션 가격 자료 없음")
    spot = num(m.group(1))
    asof = dt.datetime.strptime(m.group(2).title(), "%b %d, %Y").date()
    try:   # Nasdaq 의 'AS OF' 날짜가 하루 늦게 붙는 일이 있다(가격은 최신 종가) → 가격이 더 새로운 시세 파일의 마지막 값과 같으면 그 날짜로 본다
        px = site_or_local(f"px/{safe(sym)}.json", None)
        if px and px.get("c") and abs(spot / px["c"][-1] - 1) < 0.0006 and dt.date.fromisoformat(px["d"][-1]) > asof and (dt.date.fromisoformat(px["d"][-1]) - asof).days <= 4:
            asof = dt.date.fromisoformat(px["d"][-1])
    except Exception:
        pass
    group, chain = None, {}
    for r in (d.get("table") or {}).get("rows") or []:
        if r.get("expirygroup"):
            group = dt.datetime.strptime(r["expirygroup"], "%B %d, %Y").date()
            continue
        k = num(r.get("strike"))
        if not group or not k:
            continue
        side = lambda p: {"bid": num(r.get(p + "_Bid")), "ask": num(r.get(p + "_Ask")), "vol": int(num(r.get(p + "_Volume")) or 0), "oi": int(num(r.get(p + "_Openinterest")) or 0)}
        chain.setdefault(group, {})[k] = (side("c"), side("p"))
    if not chain or not spot:
        raise RuntimeError("옵션 호가 없음")
    return {"asof": asof, "spot": spot, "exp": chain}


def expected_move(ch):
    """등가격(현재가에 가장 가까운 행사가) 콜+풋 중간값 ≈ 그 만기까지 시장이 값 매긴 변동폭(±). 방향 정보는 없다."""
    spot, rows = ch["spot"], []
    for e in sorted(ch["exp"]):
        if e <= ch["asof"]:
            continue
        quoted = []
        for k, (c, p) in ch["exp"][e].items():
            cm, pm = mid(c["bid"], c["ask"]), mid(p["bid"], p["ask"])
            if cm and pm:
                quoted.append((k, cm + pm, (c["ask"] - c["bid"] + p["ask"] - p["bid"]) > 0.3 * (cm + pm)))
        if not quoted:
            continue
        k, straddle, wide = min(quoted, key=lambda x: abs(x[0] - spot))
        if abs(k / spot - 1) > 0.08:            # 현재가 근처 행사가가 없으면 신뢰할 수 없음
            continue
        rows.append([e.isoformat(), k, round(straddle, 2), 1 if wide else 0])
    if not rows:
        raise RuntimeError("등가격 호가 없음")
    return {"asof": ch["asof"].isoformat(), "spot": spot, "rows": rows}


# ───────── 행사가별 거래량·감마 노출(GEX) 추정 ─────────
def norm_cdf(x):
    return 0.5 * (1 + math.erf(x / math.sqrt(2)))


def bs_price(s, k, t, r, v, call):
    d1 = (math.log(s / k) + (r + v * v / 2) * t) / (v * math.sqrt(t))
    d2 = d1 - v * math.sqrt(t)
    if call:
        return s * norm_cdf(d1) - k * math.exp(-r * t) * norm_cdf(d2)
    return k * math.exp(-r * t) * norm_cdf(-d2) - s * norm_cdf(-d1)


def implied_vol(price, s, k, t, r, call):
    """호가 중간값에서 내재변동성(이분법). 범위를 벗어난 가격이면 None"""
    lo, hi = 0.03, 6.0
    if not price or price <= bs_price(s, k, t, r, lo, call) or price >= bs_price(s, k, t, r, hi, call):
        return None
    for _ in range(50):
        m = (lo + hi) / 2
        if bs_price(s, k, t, r, m, call) > price:
            hi = m
        else:
            lo = m
    return (lo + hi) / 2


def bs_delta(s, k, t, r, v, call):
    d1 = (math.log(s / k) + (r + v * v / 2) * t) / (v * math.sqrt(t))
    return norm_cdf(d1) if call else norm_cdf(d1) - 1


def bs_gamma(s, k, t, r, v):
    d1 = (math.log(s / k) + (r + v * v / 2) * t) / (v * math.sqrt(t))
    return math.exp(-d1 * d1 / 2) / math.sqrt(2 * math.pi) / (s * v * math.sqrt(t))


def other_side_iv(q, s, k, t, r, call):
    """반대쪽(내가격) 호가의 내재변동성. 시간가치가 호가 폭의 절반보다 작으면 변동성을 알려 주지 못하므로 쓰지 않는다"""
    m = mid(q["bid"], q["ask"])
    if m is None or m - max(0, (s - k) if call else (k - s)) <= (q["ask"] - q["bid"]) / 2:
        return None
    return implied_vol(m, s, k, t, r, call)


def option_flows(ch, picks, rate, oi=None):
    """행사가별 [행사가, 콜 거래량, 풋 거래량, 콜 감마, 풋 감마, 콜 델타, 풋 델타].
    델타 = |델타| × 미결제약정 × 100 × S (천 달러).
    감마 = 기초자산이 1% 움직일 때 옵션 매도·매수자가 헤지해야 하는 금액의 크기(천 달러) = 감마 × 미결제약정 × 100 × S² × 1%.
    미결제약정은 OCC 값(oi: 만기→행사가→[콜,풋]), 없으면 호가표 값. 내재변동성은 외가격 쪽 호가 중간값에서 구한다.
    딜러가 어느 쪽인지는 알 수 없어 부호는 화면에서 '가정'으로만 붙인다."""
    s, asof = ch["spot"], ch["asof"]
    live = [e for e in sorted(ch["exp"]) if e > asof]
    total, per, oi_all, oi_ok, oi_alt = {}, {}, 0, 0, 0
    prem = [0.0, 0.0, 0.0, 0.0]     # 프리미엄 합계(달러): 콜 전체·풋 전체·콜 30일 이내·풋 30일 이내 = 호가 중간값 × 미결제약정 × 100
    two_all, two_diff = 0, 0        # OCC 와 Nasdaq 호가표의 미결제약정 대조(현재가 ±20%)
    for e in live:
        t = max((e - asof).days, 0.5) / 365
        rows = per.setdefault(e.isoformat(), {})
        occ = (oi or {}).get(e.isoformat())
        for k, (c, p) in ch["exp"][e].items():
            if not s * 0.6 <= k <= s * 1.4:
                continue
            call_side = k >= s
            q = c if call_side else p
            iv = implied_vol(mid(q["bid"], q["ask"]), s, k, t, rate, call_side)
            alt = False
            if not iv:      # 거래가 드문 종목은 외가격 호가가 비어 있을 때가 많다 → 같은 행사가의 반대쪽 호가로 대신한다
                iv = other_side_iv(p if call_side else c, s, k, t, rate, not call_side)
                alt = bool(iv)
            g = bs_gamma(s, k, t, rate, iv) * 100 * s * s * 0.01 / 1000 if iv else 0
            coi, poi = occ.get(k, (0, 0)) if occ is not None else (c["oi"], p["oi"])
            if occ is not None and abs(k / s - 1) <= 0.2:
                two_all += coi + poi
                two_diff += abs(c["oi"] - coi) + abs(p["oi"] - poi)
            mc, mp = mid(c["bid"], c["ask"]), mid(p["bid"], p["ask"])
            near = (e - asof).days <= 30
            if mc and mc > 0:
                prem[0] += mc * coi * 100; prem[2] += mc * coi * 100 if near else 0
            if mp and mp > 0:
                prem[1] += mp * poi * 100; prem[3] += mp * poi * 100 if near else 0
            oi_all += coi + poi
            oi_ok += coi + poi if iv else 0
            oi_alt += coi + poi if alt else 0
            unit = 100 * s / 1000
            dc = bs_delta(s, k, t, rate, iv, True) * unit if iv else 0
            dp = -bs_delta(s, k, t, rate, iv, False) * unit if iv else 0
            row = [c["vol"], p["vol"], g * coi, g * poi, dc * coi, dp * poi]
            if any(row):
                rows[k] = row
                a = total.setdefault(k, [0, 0, 0, 0, 0, 0])
                for i in range(6):
                    a[i] += row[i]

    def pack(m):
        return [[k, m[k][0], m[k][1]] + [round(x) for x in m[k][2:]] for k in sorted(m)]

    if not total:
        raise RuntimeError("거래량·감마 자료 없음")
    return {"asof": asof.isoformat(), "spot": s, "cover": round(oi_ok / oi_all, 3) if oi_all else 0, "alt": round(oi_alt / oi_all, 3) if oi_all else 0,
            "oiDiff": round(two_diff / two_all, 4) if two_all else None, "prem": [round(x / 1e6, 2) for x in prem],
            "expiries": [{"d": d, "rows": pack(per[d])} for d in picks if per.get(d)], "all": pack(total)}


# ───────── 배당·분할 일정 (Nasdaq) ─────────
def mdy(s):
    try:
        return dt.datetime.strptime(str(s).strip(), "%m/%d/%Y").date().isoformat()
    except Exception:
        return None


def pct_num(s):
    try:
        return float(str(s).replace("%", "").replace("$", "").replace(",", ""))
    except Exception:
        return None


def dividends(sym, etf):
    """가장 최근·다가오는 배당락일, 지급일, 1회 금액, 연 배당과 수익률 — {ex, pay, amt, ann, yld}"""
    j = json.loads(get(f"https://api.nasdaq.com/api/quote/{urllib.parse.quote(sym)}/dividends?assetclass={'etf' if etf else 'stocks'}", "nasdaq", 30))
    d = (j.get("data") or {})
    ex = mdy(d.get("exDividendDate"))
    if not ex:
        return None
    rows = ((d.get("dividends") or {}).get("rows")) or []
    amt = next((pct_num(r.get("amount")) for r in rows if mdy(r.get("exOrEffDate")) == ex), None)
    return {"ex": ex, "pay": mdy(d.get("dividendPaymentDate")), "amt": amt, "ann": pct_num(d.get("annualizedDividend")), "yld": pct_num(d.get("yield"))}


def splits_upcoming():
    """앞으로의 주식 분할·병합 일정(전체) → [{s, name, ratio, d}]"""
    j = json.loads(get("https://api.nasdaq.com/api/calendar/splits", "nasdaq", 30))
    out = []
    for r in ((j.get("data") or {}).get("rows")) or []:
        d = mdy(r.get("executionDate"))
        if d and r.get("symbol"):
            out.append({"s": r["symbol"], "name": str(r.get("name", ""))[:60], "ratio": str(r.get("ratio", "")), "d": d})
    return out


# ───────── 실적 발표일·과거 반응 ─────────
def earnings_calendar(syms, today, days=21):
    """가까운 3주 동안 Nasdaq 실적 일정에 올라온 종목 → {심볼: (날짜, 장전/장후)}"""
    found = {}
    d = dt.date.fromisoformat(today)
    for i in range(days + 1):
        x = d + dt.timedelta(days=i)
        if x.weekday() >= 5:
            continue
        j = json.loads(get(f"https://api.nasdaq.com/api/calendar/earnings?date={x.isoformat()}", "nasdaq", 30))
        for r in ((j.get("data") or {}).get("rows")) or []:
            s = r.get("symbol")
            if s in syms and s not in found:
                found[s] = (x.isoformat(), {"time-pre-market": "pre", "time-after-hours": "post"}.get(r.get("time"), ""))
    return found


def estimate_next(dates, today):
    """다음 발표일 추정: ① 1년 전 같은 분기 발표일 + 52주(요일 유지) ② 없으면 지난 간격의 중앙값"""
    ds = sorted(dt.date.fromisoformat(x) for x in dates)
    if len(ds) < 2:
        return None
    t = dt.date.fromisoformat(today)
    yearly = sorted(x + dt.timedelta(days=364) for x in ds if 60 <= (x + dt.timedelta(days=364) - ds[-1]).days <= 125)
    for c in yearly:
        if c >= t:
            return c.isoformat()
    gaps = sorted((b - a).days for a, b in zip(ds, ds[1:]))
    gap = gaps[len(gaps) // 2]
    if not 60 <= gap <= 120:
        return None
    c = ds[-1] + dt.timedelta(days=gap)
    while c < t:
        c += dt.timedelta(days=gap)
    while c.weekday() >= 5:
        c += dt.timedelta(days=1)
    return c.isoformat()


def earnings(sym, cal, today):
    j = json.loads(get(f"https://api.nasdaq.com/api/company/{sym}/earnings-surprise", "nasdaq", 30))
    rows = (((j.get("data") or {}).get("earningsSurpriseTable") or {}).get("rows")) or []
    px = site_or_local(f"px/{safe(sym)}.json", None) or {"d": [], "c": []}
    past = []
    for r in rows:
        m, d, y = r["dateReported"].split("/")
        day = f"{int(y):04d}-{int(m):02d}-{int(d):02d}"
        i = next((k for k in range(len(px["d"]) - 1, -1, -1) if px["d"][k] <= day), None)
        # 장전·장후 어느 쪽 발표든 포함되도록 '발표 전 거래일 종가 → 발표 다음 거래일 종가'
        move = px["c"][i + 1] / px["c"][i - 1] - 1 if i and i + 1 < len(px["c"]) else None
        past.append({"d": day, "eps": num(r.get("eps")), "est": num(r.get("consensusForecast")), "surprise": num(r.get("percentageSurprise")), "move": None if move is None else round(move, 4)})
    nxt = None
    if sym in cal:
        nxt = {"d": cal[sym][0], "time": cal[sym][1], "src": "calendar"}
    else:
        est = estimate_next([p["d"] for p in past], today)
        if est:
            nxt = {"d": est, "time": "", "src": "estimate"}
    return {"next": nxt, "past": past}


def usable_flow(new, prev):
    """장 시작 전처럼 호가·거래가 비어 있는 시간에 받은 값으로 좋은 이전 값을 덮어쓰지 않는다"""
    if not new or new["cover"] < 0.8:
        return False
    vol = lambda f: sum(r[1] + r[2] for r in f.get("all", []))
    if prev and prev.get("cover", 0) >= 0.8 and (dt.date.fromisoformat(new["asof"]) - dt.date.fromisoformat(prev["asof"])).days <= 4 and vol(new) < 0.15 * vol(prev):
        return False
    return True


def record_prem(cur, fl):
    """콜·풋 프리미엄 합계(백만 달러) 일별 기록 [기준일, 기준가, 콜 전체, 풋 전체, 콜 30일, 풋 30일] — 오늘부터 쌓이는 기록"""
    if not fl or not fl.get("prem") or not fl.get("spot"):
        return
    log = [r for r in cur.get("premLog", []) if r[0] != fl["asof"]]
    log.append([fl["asof"], round(fl["spot"], 2)] + fl["prem"])
    cur["premLog"] = log[-400:]


def record_walls(cur, o, today):
    """앞으로 이 종목들로도 확인할 수 있게 그날의 벽(가까운 만기·전체)을 쌓아 둔다 [수집일, 기준가, 만기, 콜 벽, 풋 벽]"""
    spot = o.get("spot")
    if not spot:
        return
    log = [r for r in cur.get("wallLog", []) if r[0] != today]
    soon = [e for e in o["expiries"] if 3 <= (dt.date.fromisoformat(e["d"]) - dt.date.fromisoformat(today)).days <= 10]
    for e in soon[:1] + [{"d": "all", "strikes": o["all"]["strikes"]}]:
        up = [r for r in e["strikes"] if spot <= r[0] <= spot * 1.4 and r[1]]
        dn = [r for r in e["strikes"] if spot * 0.6 <= r[0] <= spot and r[2]]
        log.append([today, round(spot, 2), e["d"], max(up, key=lambda r: r[1])[0] if up else None, max(dn, key=lambda r: r[2])[0] if dn else None])
    cur["wallLog"] = log[-600:]


# ───────── 레버리지 투자자: 2·3배 ETF 거래대금, 신용융자 잔고 ─────────
LEV_SETS = {   # 기초자산: (상승형 [심볼, 배수], 하락형 [심볼, 배수])
    "QQQ": ([("TQQQ", 3), ("QLD", 2)], [("SQQQ", 3), ("QID", 2)]),
    "SPY": ([("SPXL", 3), ("UPRO", 3), ("SSO", 2)], [("SPXS", 3), ("SPXU", 3), ("SDS", 2)]),
    "SOXX": ([("SOXL", 3), ("USD", 2)], [("SOXS", 3), ("SSG", 2)]),
    "NVDA": ([("NVDL", 2), ("NVDU", 2)], [("NVD", 2), ("NVDQ", 2), ("NVDS", 1.5)]),
    "TSLA": ([("TSLL", 2), ("TSLT", 2)], [("TSLQ", 2), ("TSLZ", 2)]),
    "AMZN": ([("AMZU", 2)], [("AMZD", 1)]),
    "MSFT": ([("MSFU", 2)], [("MSFD", 1)]),
    "META": ([("METU", 2)], [("METD", 1)]),
    "GOOGL": ([("GGLL", 2)], [("GGLS", 1)]),
}


def dollar_volume(sym):
    """{날짜: 거래대금(달러)} — 야후 일봉 2년"""
    j = json.loads(get(f"https://query1.finance.yahoo.com/v8/finance/chart/{urllib.parse.quote(sym)}?range=2y&interval=1d", "yahoo", 30))
    r = j["chart"]["result"][0]
    q = r["indicators"]["quote"][0]
    return {time.strftime("%Y-%m-%d", time.gmtime(t)): c * v for t, c, v in zip(r["timestamp"], q["close"], q["volume"]) if c and v}


def leverage(today):
    """기초자산별 [날짜, 상승형 거래대금×배수, 하락형 거래대금×배수] (백만 달러). 보유 잔고가 아니라 하루 거래다."""
    sets, cache = {}, {}
    for key, (longs, shorts) in LEV_SETS.items():
        sides, used = [], []
        for group in (longs, shorts):
            total, names = {}, []
            for sym, mult in group:
                if sym not in cache:
                    try:
                        cache[sym] = dollar_volume(sym)
                    except Blocked:
                        raise
                    except Exception:
                        cache[sym] = {}
                if cache[sym]:
                    names.append(sym)
                    for d, v in cache[sym].items():
                        total[d] = total.get(d, 0) + v * mult
            sides.append(total)
            used.append(names)
        rows = [[d, round(sides[0][d] / 1e6, 1), round(sides[1][d] / 1e6, 1)] for d in sorted(set(sides[0]) & set(sides[1])) if d < today]   # 진행 중인 날은 제외
        if len(rows) >= 60:
            sets[key] = {"long": used[0], "short": used[1], "rows": rows[-300:]}
    if not sets:
        raise RuntimeError("레버리지 ETF 자료 없음")
    return sets


def parse_margin(blob):
    """FINRA 신용융자 통계(xlsx) → [[연-월, 신용융자 잔고(백만 달러)]] 오름차순"""
    ns = "{http://schemas.openxmlformats.org/spreadsheetml/2006/main}"
    z = zipfile.ZipFile(io.BytesIO(blob))
    if len(blob) > 2_000_000 or sum(i.file_size for i in z.infolist()) > 10_000_000:   # 정상 파일은 수십 KB
        raise RuntimeError("신용융자 파일이 비정상적으로 큼")
    shared = []
    if "xl/sharedStrings.xml" in z.namelist():
        shared = ["".join(t.text or "" for t in si.iter(ns + "t")) for si in ET.fromstring(z.read("xl/sharedStrings.xml")).findall(ns + "si")]
    out = {}
    for row in ET.fromstring(z.read("xl/worksheets/sheet1.xml")).iter(ns + "row"):
        vals = {}
        for c in row.findall(ns + "c"):
            v = c.find(ns + "v")
            x = v.text if v is not None else "".join(t.text or "" for t in c.iter(ns + "t"))
            if c.get("t") == "s" and x is not None:
                x = shared[int(x)]
            vals[re.sub(r"\d", "", c.get("r", ""))] = x
        ym, debit = str(vals.get("A", "")).strip(), num(vals.get("B"))
        if re.fullmatch(r"\d{4}-\d{2}", ym) and debit:
            out[ym] = debit
    if len(out) < 24:
        raise RuntimeError("신용융자 자료 형식이 바뀜")
    return [[k, out[k]] for k in sorted(out)]


def margin_debt():
    return parse_margin(get("https://www.finra.org/sites/default/files/2021-03/margin-statistics.xlsx", "finra_web", 40, raw=True))


def last_close(sym):
    """최신 종가: 배포본과 저장소 시세 중 더 새 것(PC 저장소의 시세 파일은 오래됐을 수 있다)"""
    px = site_or_local(f"px/{safe(sym)}.json", None)
    return px["c"][-1] if px and px.get("c") else None


def main():
    os.makedirs(OUT, exist_ok=True)
    today = dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%d")
    status = site_or_local("pos/status.json", {"t": 0, "notes": []})
    if "--force" not in sys.argv and "--kr" not in sys.argv and time.time() - status.get("t", 0) < REFRESH_H * 3600:
        # 새로 받지 않아도 배포본의 파일은 이어받아야 하므로 저장소에 복사해 둔다
        for f in status.get("files", []):
            if not re.fullmatch(r"[A-Za-z0-9_=-][A-Za-z0-9_.=-]*\.json", str(f)):   # 파일 이름 형태만(배포본 값이 경로를 벗어나지 못하게)
                continue
            v = site_or_local("pos/" + f, None)
            if v is not None:
                dump("pos/" + f, v)
        dump("pos/status.json", status)
        print("포지션·수급: 최근에 받아 이전 데이터를 유지")
        return
    STATE["blocked"] = status.get("blocked", {})
    if "--kr" in sys.argv:                        # 한국 장 마감 뒤: 투자자별 순매매만 갱신(다른 자료의 수집 시각은 그대로)
        for w in load(os.path.join(DATA, "universe.json"), {"watch": []})["watch"]:
            s = w["sym"]
            if not s.endswith((".KS", ".KQ")):
                continue
            cur = site_or_local(f"pos/{safe(s)}.json", {"s": s, "t": 0})
            try:
                kr = kr_trend(s, cur.get("kr") or [])
            except Exception as e:
                print(s, "순매매 갱신 실패:", str(e)[:60])
                continue
            if kr:
                cur["kr"], cur["t"] = kr, int(time.time())
                dump(f"pos/{safe(s)}.json", cur)
                print(s, "순매매", kr[-1][0])
        return
    uni = load(os.path.join(DATA, "universe.json"), {"watch": []})
    us = [w for w in uni["watch"] if "." not in w["sym"]]
    us += [{"sym": s, "lev": 1, "type": "stock", "beta": 1} for s in uni.get("pos_extra", []) if s not in {w["sym"] for w in us}]   # 앱 기본 목록 밖이지만 자주 추가하는 종목(옵션·수급 자료만 수집, 점수·검증 대상 아님)
    try:   # 사용자가 앱에서 추가한 종목(워커 등록부, 30일 유지). 실패해도 기존 수집은 계속
        live = json.loads(get(SITE + "/data/live.json", "site", 15))["live"] if SITE else load(os.path.join(DATA, "live.json"), {}).get("live", "")
        req = urllib.request.Request(live.rstrip("/") + "/api/tracked", headers={**UA, "Origin": "https://sunghoon1117.github.io"})
        have = {w["sym"] for w in us}
        for s in json.loads(urllib.request.urlopen(req, timeout=15).read().decode("utf8")).get("items", [])[:40]:
            if re.fullmatch(r"[A-Z]{1,5}(-[A-Z])?", s) and s not in have:
                us.append({"sym": s, "lev": 1, "type": "stock", "beta": 1}); have.add(s)
        print("사용자 추가 종목 포함:", len(us), "개")
    except Exception as e:
        print("사용자 추가 종목 목록 실패(무시):", str(e)[:80])
    kr = [w for w in uni["watch"] if w["sym"].endswith((".KS", ".KQ"))]
    notes, files = [], []

    def run(label, fn):
        try:
            return fn()
        except Blocked as e:
            notes.append(f"{label}: 접근 제한({e}) — 이전 데이터 유지")
        except Exception as e:
            notes.append(f"{label}: {str(e)[:60]}")
        return None

    shv_prev = site_or_local("pos/shortvol.json", {"t": 0, "days": {}})
    shv = run("공매도 거래량", lambda: short_volume(shv_prev, [w["sym"] for w in us], today)) or shv_prev
    dump("pos/shortvol.json", shv)
    files.append("shortvol.json")
    days = sorted(shv.get("days", {}))

    stocks = {w["sym"] for w in us if w.get("type") == "stock"}
    sp = run("분할 일정", splits_upcoming)
    if sp is not None:
        dump("pos/splits.json", {"t": int(time.time()), "items": sp}); files.append("splits.json")
    cal = run("실적 일정", lambda: earnings_calendar(stocks, today)) or {}
    upcoming, chains, ois = [], {}, {}
    irx = last_close("^IRX")
    rate = irx / 100 if irx and 0 <= irx < 20 else 0.04          # 감마 계산용 무위험 금리(미 3개월물)
    for w in us:
        s = w["sym"]
        rel = f"pos/{safe(s)}.json"
        cur = site_or_local(rel, {"s": s, "t": 0})
        if time.time() - T0 > BUDGET:   # 시간 상한: 남은 종목은 새로 받지 않고 이전 파일을 그대로 잇는다
            notes.append(f"{s} 시간 상한으로 건너뜀 — 이전 데이터 유지")
            dump(rel, cur); files.append(f"{safe(s)}.json")
            continue
        ch = run(f"{s} 옵션 호가", lambda: option_chain(s, "stocks" if w.get("type") == "stock" else "etf"))
        chains[s] = ch
        o = run(f"{s} 옵션", lambda: options_summary(s, ch["spot"] if ch else last_close(s), today))
        oi = o.pop("_oi") if o else None
        ois[s] = oi
        if o:
            cur["opt"] = o
            record_walls(cur, o, today)
        si = run(f"{s} 공매도 잔고", lambda: short_interest(s)) if w.get("type") == "stock" else None
        if si:
            cur["shortInt"] = si
        ins = run(f"{s} 기관 보유", lambda: institutional(s)) if w.get("type") == "stock" else None
        if ins:
            cur["inst"] = ins
        if ch:
            fl = run(f"{s} 거래량·감마", lambda: option_flows(ch, [e["d"] for e in cur.get("opt", {}).get("expiries", [])], rate, oi))
            if usable_flow(fl, cur.get("flow")):
                fl["t"] = int(time.time())   # 이 호가를 받은 시각(자체 검증이 장 마감 뒤에 받은 값만 종가와 대조하려고)
                cur["flow"] = fl
                record_prem(cur, fl)
                em = run(f"{s} 예상 범위", lambda: expected_move(ch))
                if em:
                    cur["em"] = em
            else:
                print(f"{s}: 호가·거래가 아직 비어 있어 이전 옵션 호가 유지")
        dv = run(f"{s} 배당", lambda: dividends(s, w.get("type") == "etf"))
        if dv:
            cur["div"] = dv
        er = run(f"{s} 실적", lambda: earnings(s, cal, today)) if w.get("type") == "stock" else None
        if er:
            cur["earn"] = er
        if cur.get("earn", {}).get("next"):
            upcoming.append({"s": s, **cur["earn"]["next"]})
        cur["shortVol"] = [[f"{d[:4]}-{d[4:6]}-{d[6:]}"] + shv["days"][d][s] for d in days if s in shv["days"][d]]
        cur["s"], cur["t"] = s, int(time.time())
        dump(rel, cur)
        files.append(f"{safe(s)}.json")

    dump("pos/earnings.json", {"t": int(time.time()), "items": sorted(upcoming, key=lambda x: x["d"])})
    files.append("earnings.json")

    lev_prev = site_or_local("pos/leverage.json", {"t": 0, "sets": {}, "margin": []})
    ls = run("레버리지 ETF", lambda: leverage(today))
    md = run("신용융자 잔고(FINRA)", margin_debt)
    lev_prev = {"t": int(time.time()), "sets": ls or lev_prev.get("sets", {}), "margin": md or lev_prev.get("margin", [])}
    dump("pos/leverage.json", lev_prev)
    files.append("leverage.json")

    cot_prev = site_or_local("pos/cot.json", {"t": 0, "net": {}})
    net = run("CTA·헤지펀드 순포지션(CFTC)", cftc_net)
    if net:
        cot_prev = {"t": int(time.time()), "net": {k: v for k, v in {**cot_prev.get("net", {}), **net}.items() if k in {m[0] for m in CFTC_NET}}}
    cot_prev.pop("markets", None)
    dump("pos/cot.json", cot_prev)
    files.append("cot.json")

    status = {"t": int(time.time()), "notes": notes[:40], "files": files, "blocked": {k: v for k, v in STATE["blocked"].items() if v > time.time()}}
    dump("pos/status.json", status)
    print(f"포지션·수급: {len(files)}개 파일, 문제 {len(notes)}건 {notes[:5]}")


if __name__ == "__main__":
    main()
