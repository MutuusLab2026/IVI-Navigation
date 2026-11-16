# IVI Unleash SDK A/B 연동

A/B Test(시나리오 2)의 대상군 배정을 dispatcher의 Unleash Node SDK로 평가한다. 기능제어(시나리오 1)는 Unleash를 쓰지 않는다(2026-11-10 결정).
SDK가 없어도 같은 대수로 시연이 돌아가도록 기본값은 `off`이고, 못 쓰면 ratio 배정으로 폴백한다.

- 저장소: IVI-Navigation
- 브랜치: `feature/flagging-ab` (`feature/unleash-sdk-ab`의 A/B 부분만 `main` 위에 다시 구성)
- 평가 위치: dispatcher 한 곳. 화면 서버(p1, s01~s09)에는 SDK가 없다.

## 1. 한눈 요약

- dispatcher에 선택형 Unleash Node SDK 평가기가 있다. 기본값은 `off`이며, 설정이 없으면 기존 `ratio` 배정과 같은 동작을 한다.
- `server` 모드는 Unleash Client API를 폴링하고, `bootstrap` 모드는 `config/unleash-bootstrap.json`만으로 평가한다. 두 모드 모두 같은 `assignment` 형식을 돌려준다.
- `ab` 요청에 `flag`가 있으면 화면별 Variant를 평가해 A는 2D, B는 3D로 배정한다. Flag·Segment·Variant·stickiness·SDK 준비 상태를 확인할 수 없으면 기존 ratio로 폴백하고 `reason`을 남긴다.
- **정책을 켠 직후에도 SDK 평가가 되도록**, Flag가 없거나 꺼져 보이면 SDK가 따라올 때까지 짧게 기다린 뒤에야 폴백한다(§4.4).
- `/health`에 `capabilities`의 `ab-flag`, 정제된 `unleash` 상태, `lastAbAssignment`가 있다. 토큰과 전체 URL은 노출하지 않는다.
- 기능제어 Feature는 이 평가기를 보지 않는다. `feature` 이벤트가 실어 온 값만 따른다.

## 2. 구성 파일

| 파일 | 역할 |
| --- | --- |
| `server/unleash-evaluator.mjs` | Unleash Node SDK 래퍼. `assignAb`(A/B Variant 평가, 폴백, 반영 대기)만 제공한다 |
| `server/trigger-dispatcher.mjs` | `ab` + `flag` 처리, 응답의 `assignment`, `/health`의 `ab-flag`·`unleash`·`lastAbAssignment` |
| `config/unleash-bootstrap.json` | `bootstrap` 모드의 A/B 시험용 Flag·Segment |
| `config/unleash-context.json` | 평가에 쓰는 기본 속성(20대, 운전 경력 0년) |
| `.env.local.example` | 환경 변수 예시(`.env.local`은 Git에 포함되지 않음) |
| `test/unleash-evaluator.test.mjs`, `test/trigger-dispatcher-ab.test.mjs` | `npm.cmd run test:unleash` |

## 3. 실행법

### 3.1 기본값: off

`IVI_UNLEASH_MODE`를 설정하지 않거나 `off`로 두면 SDK를 만들지 않는다. 기존 `ratio` 배정과 같은 순서·결과를 사용하며, `RUN.cmd`/`TRIGGER.cmd`의 기존 사용법은 바뀌지 않는다.

### 3.2 server 모드

IVI 루트의 `.env.local`에 아래 값을 둔다. 토큰은 저장소·로그·화면에 남기지 않는다. `.env.local`은 Git에 포함되지 않는다.

```dotenv
IVI_UNLEASH_MODE=server
IVI_UNLEASH_URL=http://localhost:4242/unleash/api/
IVI_UNLEASH_CLIENT_TOKEN=
# 위 값에는 IVI 전용 백엔드 토큰을 넣는다. 값은 저장소·로그·화면에 남기지 않는다.
IVI_UNLEASH_APP_NAME=ivi-ccs-gateway
IVI_UNLEASH_REFRESH_MS=2000
IVI_UNLEASH_METRICS_MS=5000
IVI_UNLEASH_READY_TIMEOUT_MS=3000
IVI_UNLEASH_CONTEXT_FILE=config/unleash-context.json
```

```powershell
cd "C:\Users\USER\Desktop\100_Ongoing_Projects\101_Feature_Flag\001_IVI\IVI-Navigation"
npm.cmd run build
.\RUN.cmd
Invoke-RestMethod http://127.0.0.1:4176/health | ConvertTo-Json -Depth 6
```

`/health`에서 아래를 확인한다.

- `capabilities`에 `ab-flag`
- `unleash.mode = server`
- `unleash.ready = true`
- `unleash.lastError = null`

### 3.3 bootstrap 모드

Unleash 서버 없이 같은 평가기를 시험할 때 쓴다. `config/unleash-bootstrap.json`의 Flag·Segment·Variant만으로 평가하며 네트워크가 필요 없다.

```powershell
$env:IVI_UNLEASH_MODE = "bootstrap"
.\RUN.cmd
Remove-Item Env:IVI_UNLEASH_MODE
```

### 3.4 테스트

```powershell
npm.cmd run test:unleash
```

`test/unleash-evaluator.test.mjs`(평가기와 SDK 반영 대기)와 `test/trigger-dispatcher-ab.test.mjs`(dispatcher의 A/B 배정)를 함께 실행한다. Node 내장 `node --test`를 쓰므로 새 테스트 의존성은 없다.

## 4. API와 폴백

### 4.1 요청

```http
POST http://127.0.0.1:4176/mock/trigger
Content-Type: application/json

{"event":"ab","ratio":{"a":50,"b":50},"flag":"AB.FEAT-99999.1"}
```

- `flag`는 `ab`에서만 허용한다.
- 형식은 `^AB\.[A-Za-z0-9_.-]+$`, 최대 120자다.
- 다른 이벤트에 `flag`를 보내면 기존처럼 400 `INVALID_REQUEST`로 거절한다.

### 4.2 응답

기존 응답 필드는 모두 유지하고 `assignment`를 추가한다.

```json
{
  "ok": true,
  "event": "ab",
  "internalEvent": "start",
  "target": { "rule": "ratio", "ratio": { "a": 50, "b": 50 }, "aCount": 5, "bCount": 4 },
  "requested": ["s01", "s02", "s03", "s04", "s05", "s06", "s07", "s08", "s09"],
  "delivered": 9,
  "failed": 0,
  "results": [],
  "assignment": {
    "source": "sdk",
    "flag": "AB.FEAT-99999.1",
    "aCount": 5,
    "bCount": 4,
    "perScreen": [
      { "instance": "s01", "variant": "A", "view": "2d", "userId": "ivi-s01-0" }
    ]
  }
}
```

실제 응답의 `results`에는 화면별 전달 결과가 들어가며, `perScreen`에는 9대 전체가 들어간다.

### 4.3 폴백 사유

| `assignment.reason` | 의미 | 동작 |
| --- | --- | --- |
| `sdk-off` | `IVI_UNLEASH_MODE=off` 또는 미설정 | 기존 ratio |
| `sdk-not-ready` | SDK가 준비 시간 안에 동기화되지 않음 | 기존 ratio |
| `flag-missing` | Unleash에 없는 Flag | 기존 ratio(웹이 정책 요약 `policy`를 보냈으면 그것으로 대상 그룹·기간을 판단, `source: "local"`) |
| `flag-disabled` | Unleash에 있는데 꺼져 있음(2026-11-11) | 시작하지 않고 9화면을 처음 상태로 둔다. `off: true` |
| `stickiness-not-userid` | `random`/`default` 등 결정적 평가가 어려운 stickiness | 기존 ratio |
| `variant-not-found` | Flag에 Variant 정의가 없음 | 기존 ratio |
| `seed-search-failed` | 원하는 Variant를 만드는 시드를 찾지 못함 | 기존 ratio |
| `segment-not-matched` | Segment/Constraint·적용 기간 불일치(2026-11-11, 이전 이름 `context-not-matched`) | 정책을 적용하지 않는다: 모든 화면 A(2D), `off: true` |
| `evaluation-error` | SDK 평가 중 예외 | 기존 ratio |

`source`는 `sdk`, `local`(Unleash 없이 정책 요약으로 판단) 또는 `ratio`다. `ratio` 폴백에서도 `perScreen`의 순서와 `view` 매핑은 기존 규칙(A=2d, B=3d)을 따른다.

### 4.4 정책을 켠 직후의 SDK 반영 대기

- Operation Web은 A/B 정책의 Flag를 Unleash에서 켜는 즉시 `ab`(`flag` 포함)를 보낸다. SDK는 Unleash를 `IVI_UNLEASH_REFRESH_MS`(기본 2초)마다 읽으므로, 바로 평가하면 Flag가 아직 꺼진 옛 상태로 보일 수 있다.
- 그래서 Flag가 없거나 꺼져 보이면 `IVI_UNLEASH_FLAG_WAIT_MS`(기본 2500ms)까지 0.1초 간격으로 다시 확인한다. 그 사이 SDK가 바뀐 값을 읽으면 정상적으로 `source=sdk`로 평가한다.
- 끝까지 켜지지 않으면(Flag가 정말 없거나 꺼져 있음) 그때 `reason=flag-missing`으로 ratio에 폴백한다. 이 경우에만 요청이 최대 대기 시간만큼 늦어진다.
- `bootstrap` 모드는 값이 바뀌지 않으므로 기다리지 않는다(`flagWaitMs`는 항상 0).

## 5. 검증 결과

| 구분 | 명령/시나리오 | 결과 |
| --- | --- | --- |
| 단위 테스트 | `npm.cmd run test:unleash` | 통과 13/13. 평가기 10(SDK 반영 대기 3 포함) + dispatcher A/B 3 |
| 기능제어 회귀 | `npm.cmd run test:features` | 통과 18/18. 평가기가 모든 Flag를 "꺼짐"으로 평가해도 Feature 값이 바뀌지 않음을 확인하는 테스트 포함 |
| 빌드 | `npx tsc --noEmit`, `npm run build` | 통과 |
| 실제 Unleash(도커) + 웹 | 격리된 IVI(`IVI_UNLEASH_MODE=server`)에서 웹 A/B 정책 등록 → 활성화 | 통과. `source=sdk`, A 5 · B 4, 안내 문구 `(Unleash SDK 평가)` |
| 껐다가 바로 켜기(SDK 반영 대기) | 웹에서 `정책 비활성화` 후 곧바로 `정책 활성화` | 통과. 이전에는 `source=ratio`, `reason=flag-missing`(비율 배정)이었고, 이제 `source=sdk`(약 1.2초 걸림) |

## 6. 결정 로그

1. **평가 위치는 dispatcher 한 곳**: 사양서의 "CCS가 1차 평가하고 차량은 결과를 실행" 구조와 맞고, 9대 화면 서버에 SDK 연결을 9개 만들지 않기 위해서다.
2. **기본값 off**: 환경 변수가 없으면 SDK를 만들지 않아 기존 시연·구버전 웹과 완전히 호환된다.
3. **`flag`는 `ab`에서만**: 기존 dispatcher가 모르는 필드를 400으로 거절하므로, 다른 이벤트로 확장하지 않고 A/B 전용으로 제한했다.
4. **시드 탐색**: 같은 입력에서 5:4를 정확히 맞추기 위해 `ivi-<화면ID>-<시드번호>`를 최대 5,000번 탐색한다. 운영에서는 실제 차량 사용자 ID 분포로 대체해야 하는 시연용 장치다.
5. **폴백 우선**: Flag가 없거나 준비되지 않았거나 Segment가 맞지 않으면 평가를 억지로 만들지 않고 기존 ratio로 돌아간다. 시연이 멈추지 않는 쪽을 우선했다.
6. **토큰 보호**: `/health`의 `unleash`에는 모드·준비 상태·호스트·동기화 시각·정제된 오류만 넣고 토큰·전체 URL은 넣지 않는다.
7. **기능제어는 Unleash 없이(2026-11-10)**: 기능제어 Feature(FEAT-00189·00023·00024)는 웹이 `feature` 이벤트에 실어 보낸 값만 따른다. 이 평가기에는 Feature용 평가·변경 알림이 없다.
8. **SDK 반영 대기(2026-11-10)**: 정책을 켠 직후 `flag-missing`으로 폴백하던 문제를 평가기에서 짧게 기다리는 방식으로 고쳤다(§4.4). 웹이 Unleash를 쓴 뒤 약간 기다렸다가 `ab`를 보내는 방법도 있지만, 웹이 IVI의 SDK 주기를 알아야 해서 평가기 쪽에서 해결했다.
9. **메트릭 생략**: Admin metrics API가 404여서 노출 수 검증은 하지 않았다. SDK의 `disableMetrics`는 끄지 않았다.

## 7. 한계와 주의

- 시드 탐색은 시연 결정화 장치다. 실제 운영의 사용자 분포와 다를 수 있다.
- 기본 Context는 `20대`, `drivingYears=0`, `customerGroup=""`이다. Segment 조건이 바뀌면 `config/unleash-context.json`을 갱신해야 한다.
- dispatcher가 꺼져 있으면 웹은 기존과 같이 IVI 연결 실패로 처리한다. SDK만 따로 켜지는 구조가 아니다.
- Flag가 정말 없거나 꺼져 있으면 폴백까지 최대 `IVI_UNLEASH_FLAG_WAIT_MS`만큼 늦어진다(보통은 없음).
- Unleash 테스트 Flag·Segment·토큰은 삭제하지 않았다. `.env.local`은 Git에 포함되지 않는다.
- 로컬 PoC의 관리자 토큰은 `.env`에만 있다. 저장소를 공유하거나 운영으로 옮길 때는 새 토큰으로 교체하고 기존 토큰을 폐기해야 한다.
- 웹의 "데모 초기화"는 Unleash의 `AB.` 정책을 모두 지운다(설계대로의 동작). 시연 전에 초기화한 뒤에는 A/B 정책을 다시 등록해야 한다.

## 8. 제안 (범위 밖)

- OpenFeature 또는 화면별 SDK는 실제 차량 런타임 요구가 확정될 때 검토한다.
- Unleash 메트릭을 이용한 Variant 노출 대시보드를 추가하면 "진짜 평가"를 더 쉽게 보여 줄 수 있다.
- 운영에서는 시드 탐색을 제거하고 실제 차량 ID 기반 해시 분포를 사용한다.

## 9. 되돌리는 법

```powershell
cd "C:\Users\USER\Desktop\100_Ongoing_Projects\101_Feature_Flag\001_IVI\IVI-Navigation"
git switch main
```

- SDK만 끄려면 `.env.local`에서 `IVI_UNLEASH_MODE=off`로 바꾸거나 변수를 지운다.
- 테스트 자원을 정리하려면 Unleash에서 `AB.FEAT-99999.1`, `seg.AB.FEAT-99999.1`, `ivi-ccs-gateway-2`를 삭제한다. 기존 `ivi-ccs-gateway`는 다른 작업이 참조할 수 있으므로 먼저 확인한다.
- 보고서 커밋을 되돌릴 때는 `git revert <보고서 커밋>`으로 새 커밋을 만든다.

## 10. Flag를 따라가는 시작·종료 (2026-11-11)

이전에는 `ab`를 받을 때 한 번만 Flag를 평가해서, 이미 시작한 A/B는 웹에서 정책을 꺼도 Unleash 관리 화면에서 꺼도 그대로였다. 지금은 dispatcher가 시작한 A/B의 Flag를 계속 본다.

- 시작한 A/B의 Flag가 Unleash에서 꺼지거나 지워지면 9화면을 처음 상태로 돌린다(`ab-follow`, 약 2~3초). 웹은 Unleash로 동작할 때 비활성화·삭제 때 IVI에 아무것도 보내지 않는다.
- 시작한 뒤에 켜진 새 A/B Flag는 Variant 가중치(A:B)로 비율을 정해 스스로 시작한다(dispatcher를 켤 때 이미 켜져 있던 Flag는 제외).
- 대상 그룹·적용 기간은 SDK가 평가한다. 맞지 않으면 모든 화면이 A다.
- Unleash를 쓸 수 없을 때는 웹이 정책 요약(`policy`)과 `ab`, `ab-stop`으로 알리고 dispatcher가 비율·대상 그룹·적용 기간·켜짐을 스스로 판단한다(`ab-policy-local.mjs`). Unleash가 이미 켜져 있던 중에 끊기면 SDK가 마지막으로 받은 값을 들고 있어 그 값대로 동작하지만, 끊긴 사이의 변경은 알 수 없다.
- 감시 간격은 `IVI_AB_WATCH_MS`(기본 1000)다. 자세한 표는 `docs/events-and-triggers.md`의 "A/B 시작·종료".
