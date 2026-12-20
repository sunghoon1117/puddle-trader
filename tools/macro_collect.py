"""공식 거시 데이터 수집 → data/macro.json
  - 미 재무부 일일 국채금리(2년·10년·3개월 등): home.treasury.gov 공개 CSV  (미 2년물은 야후에 없음)
  - 미 연준 FRED 공개 CSV(키 불필요, 느릴 수 있어 시간 제한·재시도·개별 실패 허용):
      하이일드 스프레드(BAMLH0A0HYM2), 10년 실질금리(DFII10), 금융여건(NFCI), 연준 대차대조표(WALCL),
      신규 실업수당(ICSA), 실업률(UNRATE)
일부만 성공해도 저장하고, 전부 실패하면 이전 값을 유지한다. 신원을 밝힌 User-Agent 로 하루 몇 번만 호출.
"""
import csv, io, json, os, sys, time, urllib.request, datetime as dt

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "data", "macro.json")
UA = {"User-Agent": "DevelopApp personal-research (public macro data fetch)"}
FRED = {"BAMLH0A0HYM2": 1, "DFII10": 1, "NFCI": 6, "WALCL": 6, "ICSA": 6, "UNRATE": 35,
        "CPIAUCSL": 12, "WPSFD49207": 12, "PAYEMS": 12, "JTSJOL": 12, "DFEDTARU": 1}   # 뒤 5개: 지난 일정의 실제 발표값(소비자물가·생산자물가·비농업 고용·구인·정책금리 상단)   # id: 발표 지연(일) — 과거 값 사용 시 미래 참조 방지용


def get(url, timeout):
    with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=timeout) as r:
        return r.read().decode("utf8", "ignore")


def treasury(years):
    ser = {"T3M": ([], []), "T2Y": ([], []), "T5Y": ([], []), "T10Y": ([], []), "T30Y": ([], [])}
    cols = {"T3M": "3 Mo", "T2Y": "2 Yr", "T5Y": "5 Yr", "T10Y": "10 Yr", "T30Y": "30 Yr"}
    # 재무부 공식 화면이 쓰는 파일(2026-12 주소 변경): 연도별 보관 CSV + 이번 달 CSV(보관본이 늦는 날 대비)
    base = "https://home.treasury.gov/resource-center/data-chart-center/interest-rates/"
    urls = [base + f"daily-treasury-rate-archives/par-yield-curve-rates-{y}.csv" for y in years] + [base + "current-month/par-yield-curve/csv/current-month.csv"]
    byday = {}
    for i, url in enumerate(urls):
        try:
            rows = list(csv.DictReader(io.StringIO(get(url, 60))))
        except Exception:
            if i < len(urls) - 1:
                raise
            continue                      # 이번 달 파일만 실패하면 보관 CSV 로 충분
        for r in rows:
            d = dt.datetime.strptime(r["Date"], "%m/%d/%Y").strftime("%Y-%m-%d")
            byday[d] = r
    for d in sorted(byday):
        for k, c in cols.items():
            try:
                v = float(byday[d][c])
            except (KeyError, ValueError, TypeError):
                continue
            ser[k][0].append(d); ser[k][1].append(v)
    return {k: {"d": a, "v": b, "lag": 1} for k, (a, b) in ser.items() if a}


T0 = time.time()
BUDGET = 240   # FRED 가 느릴 때 배포 전체가 늦어지지 않게 전체 시간 상한(초). 넘으면 남은 계열은 이전 값 유지

def fred(sid, lag):
    last = None
    for i in range(3):
        if time.time() - T0 > BUDGET:
            raise RuntimeError("시간 상한")
        try:
            txt = get(f"https://fred.stlouisfed.org/graph/fredgraph.csv?id={sid}&cosd={(dt.date.today() - dt.timedelta(days=1100)).isoformat()}", 25)
            rows = list(csv.reader(io.StringIO(txt)))[1:]
            d = [r[0] for r in rows if len(r) > 1 and r[1] not in ("", ".")]; v = [float(r[1]) for r in rows if len(r) > 1 and r[1] not in ("", ".")]
            if len(d) > 5:
                return {"d": d, "v": v, "lag": lag}
        except Exception as e:
            last = e; time.sleep(4 * (i + 1) ** 2)   # 4초·16초 간격으로 정중하게 재시도(접근 제한을 우회하지 않는다)
    raise last or RuntimeError("no data")


def main():
    prev = {}
    try:
        prev = json.load(open(OUT, encoding="utf8"))
    except Exception:
        pass
    series, notes = dict(prev.get("series", {})), []
    y = dt.date.today().year
    try:
        series.update(treasury([y - 1, y]))
    except Exception as e:
        notes.append("재무부 수집 실패: " + str(e)[:50])
    for sid, lag in FRED.items():
        try:
            series[sid] = fred(sid, lag)
            if sid == "DFEDTARU":   # 하루마다 값이 같으므로 바뀐 날만 남긴다(‘그 날짜 이하의 마지막 값’으로 읽으면 같은 결과)
                d, v = series[sid]["d"], series[sid]["v"]; k = [i for i in range(len(d)) if i == 0 or v[i] != v[i - 1]]
                series[sid]["d"], series[sid]["v"] = [d[i] for i in k] + [d[-1]], [v[i] for i in k] + [v[-1]]
        except Exception as e:
            old = series.get(sid)
            if old and (dt.date.today() - dt.date.fromisoformat(old["d"][-1])).days <= 7 + lag * 31:   # 이전 값이 아직 새로우면 일시 실패로 보고 값을 유지(알림 기록은 남기지 않음)
                print(f"FRED {sid} 일시 실패, 이전 값 유지: {str(e)[:40]}")
            else:
                notes.append(f"FRED {sid} 실패: {str(e)[:40]}")
    json.dump({"updated": int(time.time()), "series": series, "notes": notes}, open(OUT, "w", encoding="utf8"), separators=(",", ":"), ensure_ascii=False)
    print("거시:", {k: (v["d"][-1], v["v"][-1]) for k, v in series.items()}, notes)


if __name__ == "__main__":
    main()
