# DEVELOP (puddle-trader) — Claude Code 작업 지침

추세·가치 매매 관점을 숫자 규칙으로 만든 **모바일 우선 PWA**. **화면·문서에 특정 유튜브 채널명·영상은 넣지 않는다**(2026-11-26 사용자 요청). **앱 화면에는 ‘영상’·‘유튜브’ 같은 단어도 쓰지 않는다**(2026-12-02; 직접 적는 가격 기록은 ‘내 가격대 기록’). 탭은 오늘·종목·시장·내 계좌 + ⚙설정(검증 요약 포함). 거물 탭은 삭제(2026-12-03)하고 내부자·13F 거래는 종목 화면 카드로만 보여 준다. 의원 거래는 삭제(2026-12-03, 중요도가 낮다는 사용자 판단) — 다시 넣지 않는다. 화면 원칙: 같은 정보는 한 곳에만, 참고 카드는 접어 둔다(`foldCards`·`FOLD`). 검증 탭·시장 국면·AI 해설(워커의 AI 주소 포함)·영상 분석은 삭제됨. 정적 사이트(GitHub Pages) + 자동 수집(GitHub Actions) + 실시간 시세 프록시(Cloudflare Worker). 서버·DB 없음. 사용자 개인 데이터(보유·현금·기록)는 **기기 안에만** 저장된다.
상세 인수인계 문서는 저장소 밖 `puddle-trader-handoff/` 에 있을 수 있다(없으면 이 파일과 README.md 를 기준으로 한다).

## 파일 지도
| 경로 | 역할 |
|---|---|
| `engine.js` | **공용 엔진**: 지표·신호·3관점 점수·차수·이벤트연구·시뮬레이션·자동 보정. 브라우저와 Web Worker 양쪽에서 실행. 라이브 추천과 백테스트가 같은 코드를 쓴다 |
| `detail.js` | 카드 재배치 도우미(`reorderCards`), 지표 클릭 상세 시트(`data-dt` 키: px/mac/dd/per/va/val/sv/kr/cft/fear/cnn 등), 종목 탭의 신호 근거·고점 대비 하락·투자지표 카드, 종목 검색 추가. `app.js` 보다 먼저 로드 |
| `weekend.js` | 공용 도우미만(최대·최소, 미국 휴장일 표, 작은 추세선). 장외·주말 시장 카드는 삭제됨 |
| `positions.js`, `tools/position_collect.py` | 포지션·수급 화면/수집: 옵션 행사가별 막대 그래프(미결제약정 OCC · 감마 추정은 Nasdaq 호가표 1회 요청, 감마의 콜+/풋− 부호는 가정, 종목별 벽을 `wallLog` 에 누적), CTA·헤지펀드 선물 순포지션(CFTC 주간, `pos/cot.json` 의 `net`), 공매도(FINRA·Nasdaq), 기관 보유(Nasdaq), 한국 투자자별 순매매(네이버), 만기별 예상 범위(Nasdaq 등가격 콜+풋)·실적 발표일(일정 3주 조회, 없으면 간격 추정)과 과거 반응. 레버리지 ETF 거래대금·FINRA 신용융자도 수집(`data/pos/leverage.json`). 서버는 미국 장 마감 뒤(22:30 UTC) 하루 1회, 호가가 빈 시간의 값은 버리고 이전 값 유지(`usable_flow`), 403/429 는 출처별 12시간 휴지(CBOE 는 Cloudflare 차단이라 쓰지 않음). 점수 미반영 |
| `ta.js`, `tools/ta_check.js`, `data/ta_check.json` | 차트 선 긋기 규칙(스윙 고점·저점, 추세선, 지지·저항, 갭, 이중 바닥·천장, 헤드앤숄더, 주봉 장기선), 이동평균·볼린저·RSI·MACD·CCI·MFI·TSI·크로스, 화면의 확대·이동·직접 선 긋기(`S.draws`)는 `app.js`. 화면과 검증이 같은 코드. 규칙을 바꾸면 `TA.VERSION` 을 올리고 `node tools/ta_check.js` 를 다시 실행. 과거 확인에서 뚜렷한 우위가 없어 점수에 넣지 않는다 |
| `tools/cot_check.py`, `data/cot_check.json` | CFTC 순포지션의 과거 확인(크게 늘거나 준 주 뒤 13주 가격, 발표 뒤 첫 월요일부터). 화면의 ‘CTA·헤지펀드 순포지션’은 금융선물·VIX TFF ‘레버리지 펀드’, 원자재 세분류 ‘운용 자금’. 방향 신호로 확인되지 않아 점수 미반영. 가격으로 만든 CTA 모형·구 양식 ‘비상업’·선물 롱숏 카드·지수 옵션은 삭제됨 |
| `tools/lev_check.py` | 연구용 → `data/lev_check.json`(레버리지 쏠림·신용융자 뒤 수익: 방향 신호로 확인 안 됨) |
| `tools/carry.py` | 모든 배포 실행의 첫 단계: 직전 배포본의 수집 자료를 이어받는다(수집을 건너뛰는 실행이 옛 저장소 파일로 되돌리던 문제의 방지). 파일을 못 읽으면 4번 시도하고, 그래도 옛 저장소 파일로 되돌아갈 상황이면 **배포를 중단**한다(2026-12-02 SOXL 옵션 자료가 며칠 전 것으로 되돌아간 사고) |
| `tools/wall_check.py`, `data/wall_check.json` | 옵션 벽·맥스페인의 과거 확인(SPY·QQQ 2008~2025, 같은 거리의 아무 선과 비교). 결과: 막거나 받치거나 끌어당기는 효과 없음. 원자료(약 1GB, GitHub lambdaclass/options_portfolio_backtester data-v1, 원출처 불명)는 저장소에 넣지 않으며 받기 전에 사용자 허락. 실행에는 pyarrow·numpy |
| `tools/selfcheck.py`, `selfcheck_js.js`, `data/check/*.json` | 자체 검증: 계산·미래 참조 검사(실패 시 배포 중단), 다른 출처와 종가 대조 등 자료 검사(이틀 연속 문제면 실행 실패 메일), 앱이 낸 값(예상 범위·신호·벽·실적 추정일)의 실제 적중 기록. 매일 06시(UTC)·수동·push 때 전체, 그 밖에는 `--carry`. 기록은 배포본에 이어 쓰고 PC 예약 작업이 저장소에도 보관 |
| `tools/em_check.py`, `signal_study.js` | 연구용(결과만 `data/em_check.json`, `signal_study.json`): 예상 범위 적중률·감마 오차(과거 옵션 자료 필요), 매수 신호 개선 후보의 표본 외 시험. 신호는 확인 구간에서 확실히 나을 때만 바꾼다 |
| `bt-worker.js` | 백그라운드 검증·자동 보정(기준선 비교, 표본 외, 중립 ETF) |
| `app.js`, `styles.css`, `index.html`, `sw.js`, `manifest.webmanifest`, `guide.html` | 모바일 우선 UI(오늘·종목·시장·내 계좌, 헤더의 ⚙설정), 서비스 워커, 사용 설명서 |
| `worker/proxy.js`, `worker/wrangler.toml` | Cloudflare Worker: `/api/batch`(실시간 시세), `/api/news`(주요 뉴스: `worker/news.js` 가 구글 뉴스·야후 종목 헤드라인·연합뉴스/매일경제 RSS·연준 공식 RSS 에서 주요 매체 + 사건성/2개 매체 이상 기사만 선별, 제목은 원문 그대로, 점수 미반영. 구글이 일시 503 이면 대체 출처, 그래도 안 되면 앱이 저장해 둔 목록 표시, 접근 제한은 우회하지 않음), `/api/ext`(미국 종목 프리장·애프터장 마지막 체결가. 앱은 내 계좌 평가·표시에만 쓰고 신호·점수에는 넣지 않는다. 같은 규칙이 `server.py` 에도 있음. 한국 종목은 워커만: 네이버 실시간 시세의 NXT 프리·애프터마켓 값. 미국 개별 종목의 야간거래(미 동부 20:00~04:00)는 같은 `/api/ext` 가 네이버 해외주식 실시간 시세의 `OVERNIGHT` 값으로 준다(2026-12-12 추가, 야간 시간대 실제 값은 첫 확인 필요). 지수 선물 NQ=F·ES=F 는 `/api/batch` 로 표시), `/api/intra`(종목 「전체」 화면의 당일 정규장 5분봉 추이, 표시 전용), `/api/chart`, `/api/search`(종목 검색: 한글은 네이버 자동완성, 그 밖은 야후), `/api/fund`(재무 원자료). `/api/tr`(뉴스 제목 영→한 자동 번역: Workers AI 무료 한도, 제목 8개·하루 캐시, 원문은 그대로 두고 번역은 따로 표시), `/api/track?s=`·`/api/tracked`(사용자가 앱에서 추가한 미국 종목을 KV `TRACK` 에 30일 등록·최대 40개 → `position_collect.py` 가 읽어 옵션·수급 수집 대상에 포함. KV 가 없으면 503 이고 수집기는 무시) 비밀 키 없음. 앱 주소·localhost Origin 만 응답 + 접속 IP 당 1분 200회 제한(`ratelimits`) |
| `tools/update_data.py` | 야후 시세·재무 → `data/px/*.json`, `fund.json`, `manifest.json`. 평균 주식 수가 없는 한국 종목은 가장 최근 결산일 보통주 수를 모든 해에 쓴다 |
| `tools/sec_check.py`, `sec_local.py`(+`.bat`) | SEC 는 GitHub 서버 IP 를 막지만 사용자 PC 는 열림 → PC 에서 수집해 `data/tracker` 를 커밋·푸시. `tracker_collect.py` 가 사이트+저장소 데이터를 합쳐 서버 실행이 PC 수집분을 지우지 않는다. 연락처는 사용자 PC 환경변수 `SEC_USER_AGENT` 에만 둔다 |
| `tools/tracker_collect.py` | SEC Form4·13F → `data/tracker/*.json`. 13F 를 천 달러로 적는 제출자는 `in_thousands` 로 보정. 정정(4/A)·공동 보고로 겹친 내부자 거래는 `dedupe_form4` 가 나중 공시만 남긴다 |
| `tools/macro_collect.py`, `calendar_collect.py` | (calendar.json 의 `cons` = 외부 공개 달력 피드(faireconomy)의 시장 예상치 누적, 2시간에 1번만 호출·공식 자료 아님·429 면 이전 값 유지. 실제 발표값은 FRED `CPIAUCSL`·`WPSFD49207`·`PAYEMS`·`JTSJOL`·`DFEDTARU` 로 macro.json 에 수집)  재무부·FRED 거시, 연준·BLS 공식 일정. 재무부는 `daily-treasury-rate-archives/par-yield-curve-rates-{연도}.csv`(2026-12 주소 변경, 공식 화면이 쓰는 파일) |
| `tools/privacy_check.py` | 배포 전 이메일·키·경로 검사(실패 시 배포 중단) |
| `.github/workflows/update-data.yml` | 5분(시세)·30분(거물/일정/거시/포지션)·일 1회 전체 수집 후 Pages 배포 |
| `data/universe.json`, `data/live.json` | 관심종목·시장 심볼 / 공개 워커 주소(비밀 아님) |

## 자주 쓰는 명령
```bash
python server.py 8777                      # 로컬 개발 서버(+백그라운드 시세 갱신) → http://localhost:8777
node --check app.js && node --check ta.js && node --check engine.js && node --check detail.js && node --check weekend.js && node --check positions.js && node --check bt-worker.js && node --check worker/proxy.js && node --check worker/news.js   # 문법 검사(수정 후 필수)
python tools/privacy_check.py              # 개인정보·비밀 점검(배포 전 필수)
python tools/update_data.py --full         # 시세 전체 재수집
cd worker && npx wrangler deploy           # 워커 배포
gh workflow run update-data.yml            # 서버 갱신·배포 수동 실행
```
엔진 로직을 바꾸면 `engine.js`의 `E.VERSION` 을 올린다(앱이 저장된 검증 결과를 자동 재생성).

## 지켜야 할 규칙 (사용자와 합의된 것)
1. **정직한 검증**: 모든 규칙은 과거 데이터로 검증하고 '아무 날 매수' 기준선과 비교한다. 결과가 나쁘면 나쁘다고 보고하고 앱 동작에 반영한다(예: 익절 규칙은 손해 → 제외, 점수는 확률이 아님 → 신규 신호만 매수). 생존편향을 숨기지 않는다.
2. **룩어헤드 금지**: 지표는 해당 시점까지의 데이터만 사용(주봉 진행 주, 거시 데이터 발표 지연 반영).
3. **접근 제한 우회 금지**: 403/429/봇 차단/CAPTCHA 는 헤더 위장·IP 우회로 뚫지 않는다. 이전 데이터 유지 + 상태 표시 + 백오프(SEC 는 6시간 휴지).
4. **비밀·개인정보 비노출**: 키·토큰·이메일·로컬 경로를 코드·문서·채팅·공개 저장소에 쓰지 않는다. 비밀은 GitHub Secrets / Cloudflare 비밀 값에만. 계정 가입·로그인·결제는 사용자가 직접 한다. 자동 승인 정책이 비밀 저장소 쓰기·상시 예약 작업을 거부하면 우회하지 말고 사용자가 실행할 스크립트로 제공한다.
5. **무료만 사용**: 유료 API·유료 플랜 금지.
6. **모바일 우선**: 375px 기준, 가로 스크롤 없음, 입력 중 전체 재렌더 금지, 오프라인에서도 열림. 투자 권유·수익 보장 표현 금지.
7. 신호가 검증되지 않은 정보(거물 거래, 포지션·수급 등)는 **참고 정보**로만 표시하고 매수 점수에 넣지 않는다.

## 알려진 함정
- Windows 기본 인코딩(cp949): 파이썬 파일 입출력에 항상 `encoding="utf8"`.
- PowerShell 큰따옴표 문자열 안의 JS 템플릿(`` ` ``, `${}`)은 깨진다 → 코드 수정은 Edit/Write 도구 또는 파이썬 스크립트로. PowerShell 의 `R` 은 `Invoke-History` 별칭이다.
- 야후 `range=max` 는 월봉 → 일봉 전체는 `period1=0&interval=1d`.
- 환율(`=X`) 일봉은 서머타임 때 전날 23시(UTC)로 찍히고 주말 현재가 조각이 붙는다 → `bar_date`/`barDay`(수집기·워커·앱, PC 서버는 수집기 것을 씀. 같은 규칙).
- 한국 개별주 종가는 야후(정규장)를 쓴다. 네이버 일봉은 장 마감 후 거래가 섞여 KODEX 200 과 덜 맞았다(2026-11-29 확인).
- **보안 규칙**: 화면에 넣는 값은 `esc()`(링크는 `safeUrl()`)를 거친다. 백업 복원(`restoreBackup`)은 아는 항목만 새로 만들므로 저장 항목을 추가하면 여기에도 추가(안 하면 복원 때 사라짐). CSP `connect-src` 는 워커 주소 하나만 허용 → 주소를 바꾸면 `index.html` 과 `data/live.json` 을 함께 수정. 새 화면 파일은 `server.py` 의 `APP_FILES`·`sw.js`·배포 워크플로에 추가. 외부 GitHub 액션은 커밋 해시로 고정(`.github/dependabot.yml` 이 주 1회 새 버전 PR 을 제안, 자동 병합 안 함). 저장소 규칙 `main-protect`(강제 푸시·삭제 차단)와 Dependabot 알림·보안 업데이트가 켜져 있다(일반 푸시는 막지 않음 → PC 자동 업로드 가능). 백업 내보내기는 선택적으로 암호화(PBKDF2+AES-GCM, 암호는 저장하지 않음).
- 같은 GitHub 계정의 다른 Pages 사이트는 이 앱과 저장 공간(localStorage)·Origin 을 공유한다(2026-11-28 현재 Pages 는 이 저장소뿐). 다른 사이트를 올리기 전에 검토.
- AI 기능을 다시 만들 경우 Origin 확인만으로는 누구나 호출할 수 있으므로 별도 인증이 필요하다.
- 설치된 홈 화면 앱의 아이콘·이름은 설치 시점에 고정(삭제 후 재설치해야 변경).
- GitHub Pages 배포가 겹치면 "in progress deployment" 로 한 번 실패할 수 있음(재실행).

## 미해결 과제 (다음 개선 후보)
SEC 403(IP 제한, 우회 불가) · PMI/기업이익/한국 금통위 일정(무료 공식 데이터 없음) · 앱 종료 상태 푸시 알림(Web Push 서버 필요) · 한국 시장 고유 지표 기반 검증.
