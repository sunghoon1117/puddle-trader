"""직전 배포본의 수집 자료를 이어받는다 — 모든 배포 실행의 첫 수집 단계.
수집기를 건너뛰는 실행(시세만 갱신)이 저장소의 옛 파일을 그대로 배포해 서버가 받은 새 자료를 되돌리지 않게,
배포본과 저장소 중 더 새 것을 data/ 에 둔다. 배포본을 읽지 못하면 저장소 파일을 그대로 쓴다.
환경변수 SITE_URL 이 없으면 아무것도 하지 않는다."""
import json, os, re, sys, time, urllib.parse, urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA = os.path.join(ROOT, "data")
SITE = os.environ.get("SITE_URL", "").strip().rstrip("/")
UA = {"User-Agent": "puddle-trader/1.0 (personal research)"}
NAME = re.compile(r"[A-Za-z0-9_=-][A-Za-z0-9_.=-]*\.json")   # 파일 이름 형태만(배포본 값이 경로를 벗어나지 못하게)


def remote(rel, tries=4):
    for i in range(tries):
        try:
            with urllib.request.urlopen(urllib.request.Request(f"{SITE}/data/{urllib.parse.quote(rel)}", headers=UA), timeout=20) as r:
                return json.loads(r.read().decode("utf8"))
        except Exception:
            if i < tries - 1:
                time.sleep(3 * (i + 1))
    return None


FAILED = []      # 배포본에 있어야 하는데 끝내 못 읽은 파일 중, 저장소 파일이 더 오래된 것


def local(rel):
    try:
        with open(os.path.join(DATA, rel), encoding="utf8") as f:
            return json.load(f)
    except Exception:
        return None


def save(rel, obj):
    p = os.path.join(DATA, rel)
    os.makedirs(os.path.dirname(p), exist_ok=True)
    with open(p + ".tmp", "w", encoding="utf8") as f:
        json.dump(obj, f, ensure_ascii=False, separators=(",", ":"))
    os.replace(p + ".tmp", p)


def stamp(v):
    return (v.get("t") or v.get("updated") or 0) if isinstance(v, dict) else 0


def newer(rel, expected=0):
    """파일 하나: 갱신 시각이 더 새것인 쪽. 배포본을 썼으면 True. expected: 배포본 상태 파일의 수집 시각"""
    r = remote(rel)
    if r is None:
        if expected and stamp(local(rel) or {}) < expected - 6 * 3600:
            FAILED.append(rel)
        return False
    l = local(rel)
    if l is None or stamp(r) > stamp(l):
        save(rel, r)
        return True
    return False


def main():
    if not SITE:
        return
    n = 0
    # 포지션·수급: 파일마다 갱신 시각(t)이 있다
    rs, ls = remote("pos/status.json"), local("pos/status.json")
    names = set()
    for s in (rs, ls):
        names.update(f for f in (s or {}).get("files", []) if NAME.fullmatch(str(f)))
    for f in sorted(names):
        n += newer("pos/" + f, stamp(rs or {}) if rs and f in rs.get("files", []) else 0)
    n += newer("pos/status.json")
    n += newer("macro.json") + newer("calendar.json")
    # 거물 거래: 묶음 전체를 상태 파일의 시각으로 비교
    r, l = remote("tracker/status.json"), local("tracker/status.json")
    if r and stamp(r) > stamp(l or {}) and r.get("sec_ok_at", 0) >= (l or {}).get("sec_ok_at", 0):   # PC 가 SEC 에서 더 새로 받은 파일은 서버의 나중 시각으로 덮지 않는다
        got = {f: remote("tracker/" + f) for f in ("trades.json", "f13.json", "co.json", "cusip.json", "state.json")}
        if all(v is not None for v in got.values()):
            for f, v in got.items():
                save("tracker/" + f, v)
            save("tracker/status.json", r)
            n += len(got) + 1
    print(f"직전 배포본에서 이어받은 파일 {n}개")
    if FAILED:
        print("배포본을 읽지 못해 옛 자료로 되돌아갈 파일:", ", ".join(FAILED[:8]), "→ 이번 배포를 중단합니다(직전 배포가 유지됩니다)")
        sys.exit(1)


if __name__ == "__main__":
    main()
