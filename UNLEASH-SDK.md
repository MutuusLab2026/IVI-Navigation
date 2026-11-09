# IVI Unleash SDK A/B 연동 보고서

> 2차 작업: 아래 §7 이후의 `2차: Feature별 Flag 제어` 절이 이번 Feature별 동작의 기준이다. 1차 A/B 내용은 그대로 유지한다.

- 작성일: 2026-11-06 (KST)
- 저장소: IVI-Navigation
- 브랜치: `feature/unleash-sdk-ab`
- 기준 커밋: `4a7c1df` (로컬 `main`)
- push/PR: 하지 않음 (로컬 커밋만)

## 1. 한눈 요약

- P0, P1~P3, P5, P7을 완료했다. P4와 P6는 Operation Web 저장소 작업이다(P4 완료, P6 생략).
- dispatcher에 선택형 Unleash Node SDK 평가기를 추가했다. 기본값은 `off`이며, 설정이 없으면 기존 `ratio` 배정과 100% 같은 동작을 한다.
- `server` 모드는 Unleash Client API를 폴링하고, `bootstrap` 모드는 `config/unleash-bootstrap.json`만으로 평가한다. 두 모드 모두 같은 `assignment` 형식을 돌려준다.
- `ab` 요청에 `flag`가 있으면 화면별 Variant를 평가해 A는 2D, B는 3D로 배정한다. Flag·Segment·Variant·stickiness·SDK 준비 상태를 확인할 수 없으면 기존 ratio로 폴백하고 `reason`을 남긴다.
- `/health`에 `capabilities:["ab-flag"]`, 정제된 `unleash` 상태, `lastAbAssignment`를 추가했다. 토큰과 전체 URL은 노출하지 않는다.
- 통합 검증에서 `source=sdk`, A 5·B 4, 9대 전달 성공, 없는 Flag의 `flag-missing` 폴백, `off` 회귀를 확인했다.

## 2. 브랜치와 커밋

| 저장소 | 브랜치 | 기준 | 커밋 |
| --- | --- | --- | --- |
| IVI | `feature/unleash-sdk-ab` | `4a7c1df` | `f2dfd73` feat(ivi): Unleash 평가기와 bootstrap 단위 테스트를 추가 |
| IVI | `feature/unleash-sdk-ab` | `4a7c1df` | `41b4e94` feat(ivi): dispatcher에 Unleash 배정과 폴백 응답을 연동 |
| IVI | `feature/unleash-sdk-ab` | `4a7c1df` | `91c595b` docs(ivi): Unleash SDK 선택 실행법과 테스트 명령을 문서화 |
| Operation Web | `feature/unleash-sdk-ab` | `c8ad1b2` | `ed25052` feat: A/B 정책 활성화에 Unleash SDK 배정 결과를 연동 |

- 이 문서는 IVI 저장소의 별도 보고서 커밋에 포함한다.
- 원격 push는 하지 않았다.

## 3. 실행법

### 3.1 기본값: off

`IVI_UNLEASH_MODE`를 설정하지 않거나 `off`로 두면 SDK를 만들지 않는다. 기존 `ratio` 배정과 같은 순서·결과를 사용하며, `RUN.cmd`/`RUN-AB.cmd`/`TRIGGER.cmd`의 기존 사용법은 바뀌지 않는다.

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

`test/unleash-evaluator.test.mjs`와 `test/trigger-dispatcher.test.mjs`를 함께 실행한다. Node 내장 `node --test`를 쓰므로 새 테스트 의존성은 없다.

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
| `flag-missing` | Flag가 없거나 비활성 | 기존 ratio |
| `stickiness-not-userid` | `random`/`default` 등 결정적 평가가 어려운 stickiness | 기존 ratio |
| `variant-not-found` | Flag에 Variant 정의가 없음 | 기존 ratio |
| `seed-search-failed` | 원하는 Variant를 만드는 시드를 찾지 못함 | 기존 ratio |
| `context-not-matched` | Segment/Constraint 불일치 | 기존 ratio |
| `evaluation-error` | SDK 평가 중 예외 | 기존 ratio |

`source`는 `sdk` 또는 `ratio`다. `ratio` 폴백에서도 `perScreen`의 순서와 `view` 매핑은 기존 규칙(A=2d, B=3d)을 따른다.

## 5. 검증 결과

| 구분 | 명령/시나리오 | 결과 | 비고 |
| --- | --- | --- | --- |
| IVI 빌드 | `npm.cmd run build` | 통과 | tsc + Vite |
| IVI 단위 테스트 | `npm.cmd run test:unleash` | 통과 10/10 | 평가기 7 + dispatcher 3 |
| SDK 통합 | `ab` + `flag=AB.FEAT-99999.1`, 50:50 | 통과 | `source=sdk`, A 5·B 4, `AAAAABBBB`, `delivered=9`, `failed=0` |
| health | `GET /health` | 통과 | `capabilities=["ab-flag"]`, `mode=server`, `ready=true`, `lastAbAssignment.source=sdk` |
| 없는 Flag | `flag=AB.FEAT-99999.404`, 70:30 | 통과 | `source=ratio`, `reason=flag-missing`, A 6·B 3, `delivered=9` |
| off 회귀 | `IVI_UNLEASH_MODE=off`, 70:30 | 통과 | 기존 응답 필드 유지, `source=ratio`, A 6·B 3 |
| 토큰 확인 | 새 백엔드 토큰으로 Client API 조회 | 통과 | HTTP 200, 기능 2건 |
| Unleash 메트릭 | Admin metrics API | 건너뜀 | 조회 경로 404 |

## 6. 결정 로그

1. **평가 위치는 dispatcher 한 곳**: 사양서의 “CCS가 1차 평가하고 차량은 결과를 실행” 구조와 맞고, 9대 화면 서버에 SDK 연결을 9개 만들지 않기 위해서다.
2. **기본값 off**: 환경 변수가 없으면 SDK를 만들지 않아 기존 시연·구버전 웹과 완전히 호환된다.
3. **`flag`는 `ab`에서만**: 기존 dispatcher가 모르는 필드를 400으로 거절하므로, 다른 이벤트로 확장하지 않고 A/B 전용으로 제한했다.
4. **시드 탐색**: 같은 입력에서 5:4를 정확히 맞추기 위해 `ivi-<화면ID>-<시드번호>`를 최대 5,000번 탐색한다. 운영에서는 실제 차량 사용자 ID 분포로 대체해야 하는 시연용 장치다.
5. **폴백 우선**: Flag가 없거나 준비되지 않았거나 Segment가 맞지 않으면 평가를 억지로 만들지 않고 기존 ratio로 돌아간다. 시연이 멈추지 않는 쪽을 우선했다.
6. **토큰 보호**: `/health`의 `unleash`에는 모드·준비 상태·호스트·동기화 시각·정제된 오류만 넣고 토큰·전체 URL은 넣지 않는다.
7. **테스트 자원**: `AB.FEAT-99999.1`, `seg.AB.FEAT-99999.1`(id 25)을 사용했다. 기존 웹 정책 Flag는 수정·삭제하지 않았고, 테스트 자원은 사용자가 판단할 수 있게 남겼다.
8. **토큰 회전**: IVI가 쓰는 클라이언트 토큰을 새 백엔드 토큰 `ivi-ccs-gateway-2`로 교체해 `.env.local`만 갱신했다. 기존 `ivi-ccs-gateway`는 지침에 따라 삭제하지 않았다. 검증 중 로컬 도구 출력에 기존 로컬 토큰 문자열이 일시 노출되었으나, 값은 저장소·보고서·커밋에 없다. 공유/운영 환경으로 옮길 때는 관리자 토큰도 재발급하는 편이 안전하다.
9. **메트릭 생략**: Admin metrics API가 404여서 노출 수 검증은 건너뛰었다. SDK의 `disableMetrics`는 끄지 않았다.
10. **P6 생략**: Operation Web의 기존 완료 문구 뒤에 배정 결과를 이미 붙이므로, 별도 A/B 상세 카드는 범위를 넓히지 않기 위해 만들지 않았다.

## 7. 한계와 주의

- 시드 탐색은 시연 결정화 장치다. 실제 운영의 사용자 분포와 다를 수 있다.
- 기본 Context는 `20대`, `drivingYears=0`, `customerGroup=""`이다. Segment 조건이 바뀌면 `config/unleash-context.json`을 갱신해야 한다.
- dispatcher가 꺼져 있으면 웹은 기존과 같이 IVI 연결 실패로 처리한다. SDK만 따로 켜지는 구조가 아니다.
- 시나리오 1(기능제어·Kill Switch)과 `offer`/`kill`/`deactivate` 경로는 바꾸지 않았다(1차 보고 시점의 기록이며 이후 `feature` 확장은 아래 2차 절). `feature` 이벤트와 Feature별 Flag 확장도 범위 밖이다.
- Unleash 테스트 Flag·Segment·토큰은 삭제하지 않았다. `.env.local`은 Git에 포함되지 않는다.
- 메트릭 노출 수와 웹 화면 육안 확인은 이번 검증에서 빠졌다.
- 로컬 PoC의 관리자 토큰은 `.env`에만 있다. 저장소를 공유하거나 운영으로 옮길 때는 새 토큰으로 교체하고 기존 토큰을 폐기해야 한다.

### 알려진 문제: 정책을 켠 직후 A/B가 폴백으로 나뉨 (2026-11-09, 나중에 고치기로 함)

- **현상**: 웹이 A/B 정책 Flag를 Unleash에서 켜거나 다시 켠 뒤 약 2초 안에 `ab`(`flag` 포함)가 오면, SDK가 아직 바뀐 값을 읽지 못해
  `assignment.source=ratio`, `reason=flag-missing`으로 나뉜다. 웹 안내 문구에도 "(비율 배정)"이 보인다.
- **원인**: 웹이 Unleash를 바꾼 직후 IVI의 SDK는 최대 `IVI_UNLEASH_REFRESH_MS`(기본 2초) 늦게 따라온다. 웹의 Unleash 기록과 IVI로 가는 `ab` 명령이 거의 동시에 나간다.
- **영향**: A/B 대수는 폴백도 같다(50/50 → A 5, B 4). 몇 초 뒤 같은 요청을 다시 보내면 `source=sdk`로 나온다. 실제 Unleash와 웹 화면을 직접 눌러 확인했고(합친 뒤), 폴백이라 화면이 깨지지는 않는다.
- **임시 대응(시연)**: 정책을 미리 켜 두거나, 활성화한 뒤 몇 초 뒤에 배정 결과를 보여준다.
- **고치는 방법(후보)**: `flag-missing`이면 바로 폴백하지 말고 SDK를 한 번 더 확인하거나 `IVI_UNLEASH_REFRESH_MS`만큼 잠시 기다렸다가 다시 평가한다.
  `server/unleash-evaluator.mjs`의 `assignAb`(폴백 사유 `flag-missing`)와 `server/trigger-dispatcher.mjs`의 `ab` 계획 쪽이 대상이다.
- **머지와의 관계**: 구조상 머지 전부터 있던 문제로 보이나, 머지 전 코드로는 확인하지 않았다.

## 8. 제안 (범위 밖)

- OpenFeature 또는 화면별 SDK는 실제 차량 런타임 요구가 확정될 때 검토한다.
- 시나리오 1의 정책/Feature Flag를 Unleash로 이전하는 작업은 별도 과제로 둔다.
- Unleash 메트릭을 이용한 Variant 노출 대시보드를 추가하면 “진짜 평가”를 더 쉽게 보여 줄 수 있다.
- 운영에서는 시드 탐색을 제거하고 실제 차량 ID 기반 해시 분포를 사용한다.

## 9. 되돌리는 법

```powershell
cd "C:\Users\USER\Desktop\100_Ongoing_Projects\101_Feature_Flag\001_IVI\IVI-Navigation"
git switch main
```

- SDK만 끄려면 `.env.local`에서 `IVI_UNLEASH_MODE=off`로 바꾸거나 변수를 지운다.
- 테스트 자원을 정리하려면 Unleash에서 `AB.FEAT-99999.1`, `seg.AB.FEAT-99999.1`, `ivi-ccs-gateway-2`를 삭제한다. 기존 `ivi-ccs-gateway`는 다른 작업이 참조할 수 있으므로 먼저 확인한다.
- 보고서 커밋을 되돌릴 때는 `git revert <보고서 커밋>`으로 새 커밋을 만든다.

## 2차: Feature별 Flag 제어

이번 절은 시나리오 1의 Feature Flag 계약과 2026-11-06(KST) 로컬 검증 결과를 함께 기록한다.

### 계약

| Feature | flagKey | 계층 |
| --- | --- | --- |
| `FEAT-00022` 전방 안전거리 3단계 | `care_00022_signal` | 전방 안전거리 |
| `FEAT-00023` 급가속 억제 | `care_00023_flag` (제안 이름) | 없음 |
| `FEAT-00024` IC·JC 경로 사전 안내 | `ivi_00024_guide` | IC·JC |

- 요청: `{"event":"feature","featureId":"FEAT-00022","enabled":false}`.
- `featureId`와 `enabled`는 `feature` 이벤트에서만 허용한다.
- p1 `/health`의 `features`, `GET /mock/features`, SSE `features`가 같은 상태를 준다.
- 기본값은 모두 `ON`이다. SDK를 쓸 수 없으면(없거나 끊김) 웹이 마지막으로 보낸 값을 쓰고, 웹 명령이 없으면
  마지막 SDK 값, 그것도 없으면 `ON`을 쓴다. 웹 힌트 뒤 3초 대기 구간에서는
  SDK의 늦은 반대값을 무시해 화면 깜빡임을 막는다. 자세한 규칙은 아래 "값 결정 규칙과 PoC 범위"를 따른다.
- 정책 전체 해제는 기존 `deactivate`만 사용한다.

### 동작 경계

- `FEAT-00022` OFF: 전방 안전거리 경고 카드·단계 색상만 끄고 주행과 일반 경로 안내는 유지한다.
- `FEAT-00024` OFF: 친절한 IC·JC 사전 안내만 끄고 일반 내비게이션 안내를 사용한다.
- `FEAT-00023` OFF: IVI 화면 변화는 없으며 상태만 기록한다.

### 카드에 보이는 기능 목록 (2026-11-09)

- 체험권 제안 카드, 적용 완료 카드, 사용 중 카드의 기능 개수, 정책 해제 안내는 `features`(Feature Flag 상태)에서 **켜진 기능만** 그린다. 정책을 켤 때 Operation Web이 `feature` 이벤트로 켜질 Feature만 먼저 켜고 `offer`를 보내므로, 두 개만 켜면 카드도 두 개만 안내한다.
- 제안·적용 카드의 배경 그림에는 세 개짜리 칸이 들어 있어, 칸을 덮고 켜진 개수로 다시 그린다(가운데 정렬).
- 정책 해제 안내는 `deactivate`를 받은 시점에 켜져 있던 기능 목록을 서버가 SSE `policy-features`로 보내 그대로 보여 준다. 통신 계약의 필드는 늘지 않는다.

### Kill Switch를 한 번 더 (2026-11-09)

- `kill`(Kill Switch 요청, 화면 서버에는 내부 이벤트 `notification`으로 전달된다)은 주행 중뿐 아니라 Kill Switch 적용 뒤 정상 주행 중(`safe-default-driving`)에도 받는다. 다른 Feature로 한 번 더 Kill Switch를 진행할 수 있다. 정차 안내부터 전환 완료까지 처리 중(`feature-problem-notification` 이후 `kill-applying`, `kill-applied`)에는 새 `kill`을 받지 않는다.
- `kill`에 `featureId`(`FEAT-NNNNN`)와 `featureName`(최대 60자)을 선택으로 실을 수 있다. 서버가 SSE `kill-feature`로 알려 정차 안내·적용 중·전환 완료 카드가 그 기능 이름을 넣어 안내한다. 이름이 없으면 기존 문구를 쓴다. dispatcher `/health`의 `capabilities`에 `kill-feature`가 추가됐다.

### 사용자가 직접 끄는 기능 (2026-11-09)

- 체험권 **적용 완료 카드**(`activation-confirmed`)에서 사용자가 기능별 스위치로 기능을 켜고 끌 수 있다. 이 카드가 `확인`을 누를 때까지 머무는 유일한 주행 전 화면이라 시간 제한이 없다.
- 안전 기능(`FEAT-00022` 전방 안전거리, `FEAT-00023` 급가속 억제, ASIL 등급이 있는 기능)은 스위치 대신 자물쇠로 보이고 끌 수 없다. 끌 수 있는 것은 비안전 기능(`FEAT-00024` IC·JC 경로 사전안내, QM)뿐이다. 카드 아래에 "스위치로 기능을 켜고 끌 수 있습니다. 안전 기능은 끌 수 없습니다."를 짧게 적는다.
- 우선순위는 **Kill Switch·Safe Default > 운영자 정책 > 사용자 설정**이다. 운영자가 꺼 둔 기능은 사용자가 켤 수 없고(409 `operator-off`), 안전 기능은 끌 수 없으며(409 `safety`), 적용 완료 카드가 아닌 화면에서는 바꿀 수 없다(409 `state`).
- 서버: `POST /mock/action/user-feature {featureId, enabled}`, SSE `user-features`(사용자가 끈 기능 목록), `/health`의 `userDisabledFeatures`. 운영자 Flag(`/mock/features`)는 그대로이고, 실제 동작은 둘을 합친 값이다(`distance-alert`·`icjc`·`icjc-progress` 거절 판단, 사용 중 카드의 기능 수, 정책 해제 안내 목록). 새 체험권 제안(`offer`)과 `reset`에서 사용자 설정은 비워진다.
- 웹(Operation Web)과는 연동하지 않는다. 사용자가 차량에서 끈 기능이 웹 정책 상세에는 그대로 켜짐으로 보인다.

### 값 결정 규칙과 PoC 범위 (2026-11-09)

**기본 기조**: Unleash SDK를 기반으로 웹을 통해 IVI를 제어한다. 다만 Unleash가 연동되지 않은 상황에서도 시연이 끊기지 않도록 **같은 결과**가 나와야 한다(기능별 Flag 제어, 사용자 직접 끄기 등).

p1이 Feature 하나의 값을 정하는 순서(`server/trigger-dispatcher.mjs`의 `resolveFeatureState`):

| 상황 | p1이 따르는 값 |
|---|---|
| Unleash 연결됨, 웹 명령 직후 3초(`IVI_FEATURE_SETTLE_MS`) | 웹이 보낸 값(SDK가 따라올 때까지의 깜빡임 방지) |
| Unleash 연결됨 | **SDK 값(Unleash)**. 웹 없이 Unleash 관리 화면에서 바꿔도 반영된다 |
| Unleash 연결됨, 웹이 Unleash에 쓰지 못한 채 값이 어긋남 | SDK 값이 웹 명령 이후 바뀌기 전까지는 웹의 마지막 명령 |
| Unleash가 없거나 끊김 | **웹이 마지막으로 보낸 값** |
| Unleash가 끊겼고 웹 명령이 없음 | 마지막 SDK 값 유지(화면에 보이던 상태를 연결이 끊겼다는 이유로 뒤집지 않는다), SDK를 한 번도 못 읽었으면 기본 `ON` |

- **원칙**: 나중에 정해진 값이 이긴다. 연결이 끊긴 것을 이유로 웹에서 정한 값과 다른 기능이 켜지지 않게 한다(웹에서 두 기능만 선택해 켰는데 옛 SDK 값 때문에 세 기능이 켜지던 문제).
- 연결 미흡을 알리는 안내는 화면에 띄우지 않는다. 상태는 `/health`의 `unleash`와 `features[].source`(`sdk`/`push`/`default`), `reason`(`sdk-stale` 등)으로 개발자가 확인한다.
- 웹(Operation Web)은 Unleash에 쓰지 못한 동안 정한 Flag 값을 기억했다가, Unleash가 다시 응답하면 다음 Flag 조작 때 함께 다시 기록한다.
- 사용자 직접 끄기(적용 완료 카드)는 IVI 안에서만 동작하므로 Unleash 유무와 상관없이 같다.

**PoC 범위(소스 전달 시 알아둘 것)**: 이 규칙은 시연 안정성을 위한 것이다. 실제 설계에서는 차량이 서명된 로컬 정책 캐시를 두고 연결이 끊기면 그 캐시를 사용하는 것이 맞다. 로컬 정책 캐시는 이번 PoC 범위 밖이라 반영하지 않았다. 그래서 "연결이 끊겼을 때 옛 값을 쓰지 않는" 이 동작을 목표 설계로 오해하지 않아야 한다.

**질문 대비 문구**: "SDK 모드에서는 실제로 Unleash 값을 평가합니다. Unleash가 연동되지 않아도 시연이 끊기지 않도록, 웹에서 정한 값을 따르는 대체 동작을 시연용으로 둔 것입니다."

검증: `test/unleash-feature-reconcile.test.mjs`의 `Unleash가 끊겨도 …`, `Unleash가 옛 값으로 다시 연결되어도 …`, `웹이 명령한 적이 없고 …` 세 테스트.

### 검증 결과

전제: Unleash `production`의 Flag 3개가 모두 ON이고, p1이 `driving`인 상태에서 관리자 API로 Flag를 바꿨다.

| # | 판정 | 확인 내용 |
| --- | --- | --- |
| S1 | 통과(API·9초) | FEAT-00022 OFF가 p1에 1.76초에 반영. 9초 뒤에도 `state=driving`. `distance-alert`는 p1 409 `FEATURE_DISABLED` |
| S2 | 통과(서버·코드) | FEAT-00024 OFF가 1.85초에 반영. `icjc`·`icjc-progress`는 p1 409 `FEATURE_DISABLED` |
| S3 | 통과(API) | FEAT-00023 OFF가 1.79초에 반영. `state=driving` 유지 |
| S4 | 통과(API) | FEAT-00022를 다시 ON하면 2.11초에 `true`. `state=driving` 유지 |
| S5 | 통과(API) | 주행 중 `deactivate`는 409 `INVALID_STATE`(기존 규칙) |
| S6 | 통과(API) | 웹 조작 없이 Unleash만 바꿔도 1.76~2.11초 안에 p1이 따라감 |
| S7 | 미확인(통합) | SDK 불가 시 웹 힌트 직접 전달·기본 ON 경로는 코드/단위로 확인. 실제 Unleash 정지 브라우저 통합은 미실행 |
| S8 | 통과(단위·로그) | `IVI_UNLEASH_MODE=off`에서 기존 응답 필드 유지, 3개 Feature가 `source=default reason=sdk-off`로 ON |
| S9 | 통과(단위) | A/B 5:4·6:3, bootstrap, 폴백 테스트 23/23 통과. 9화면 실제 통합은 미실행 |

추가 확인:

- `npm.cmd run build` 통과.
- `npm.cmd run test:unleash` 23/23 통과.
- dispatcher를 경유한 수동 `distance-alert`·`icjc` 요청은 p1의 409를 기존 전달 실패 래핑으로 HTTP 502 `DELIVERY_FAILED`로 감쌌다. p1 자체 응답은 409다.
- 검증 뒤 Flag 3개는 모두 ON으로 되돌렸다.
- 브라우저 육안 확인은 하지 못했다. `http://127.0.0.1:4200`에서 S1·S2를 직접 확인한다.

### 결정 로그

- p1은 기능 상태를 별도 메모리로 두고, dispatcher가 SDK/힌트/기본값으로 조정한다. 상태 머신과 기능 상태를 섞지 않는다.
- `reset`은 기능 상태를 바꾸지 않는다. SDK `off`에서도 기본값으로 되돌리지 않아 동작이 단순하다.
- SDK를 쓸 수 없으면 웹이 마지막으로 보낸 값을 쓴다. SDK가 준비됐다가 끊겨도 옛 SDK 값으로 되돌리지 않는다(웹 명령이 SDK 변경보다 나중이면 웹 값). 웹 명령이 없을 때만 마지막 SDK 값을 유지한다(`sdk-stale`).
- 웹 힌트 뒤 `IVI_FEATURE_SETTLE_MS`(기본 3000ms) 동안은 SDK의 늦은 반대값을 무시한다.
- `FEAT-00023`은 IVI에 시각 요소가 없어 상태만 기록한다.
- `care_00023_flag`는 플랫폼 시드에 없는 제안 이름이다.
- 정책 전체 해제는 `deactivate` 하나로 유지하고, Feature별 해제와 섞지 않는다.

### 한계와 주의

- Flag는 정책과 무관하게 Feature 단위다. 데모는 활성 정책이 하나라는 전제다.
- 운전 리포트의 IC·JC 횟수는 아직 상수다. 기능 OFF 구간의 리포트 표시는 미결정이다.
- Kill Switch와 Feature Flag의 상호작용, 활성화 배너의 기능 카드 흐림은 범위 밖이다.
- 참고 플랫폼의 fail-closed와 달리 이 데모는 시연 안정성을 위해 “알 수 없으면 ON”을 쓴다.
- `evaluateFeature`는 SDK 결과를 단일 진실로 쓰지만, A/B 변형 탐색 전 `hasOnlyUserIdStickiness` 확인은 남아 있다.
- 메트릭 노출 수는 Admin metrics 404로 확인하지 못했다. 보고서에서 “보고된다”고 주장하지 않는다.

### 되돌리는 법

```powershell
cd "C:\Users\USER\Desktop\100_Ongoing_Projects\101_Feature_Flag\001_IVI\IVI-Navigation"
git revert <보고서 커밋>
```

- SDK만 끄려면 `.env.local`의 `IVI_UNLEASH_MODE=off`로 바꾸거나 변수를 지운다.
- 만든 Flag를 지우려면 Unleash에서 `care_00022_signal`, `care_00023_flag`, `ivi_00024_guide`를 삭제한다.
- `DISPATCH` 로그에서 `source=sdk|push|default`, `reason=sdk-off|sdk-stale|flag-missing`을 확인할 수 있다.

### main 병합 후 달라진 점 (2026-11-09)

- main의 dispatcher는 공개 명령 `offer`·`kill`·`deactivate`·`reset`·`ab-prepare`·`ab`만 받는다. 이 브랜치는 거기에 `feature`를 더하고,
  `ab`에 `flag`, `kill`에 `featureId`·`featureName`을 더 받는다. 화면 서버에는 `kill`이 내부 이벤트 `notification`으로 전달된다.
- 적용 완료 카드의 자동 주행은 main 구현(`config/scenario-timing.json`의 `activationAutoDriveMs`, 기본 5초)을 쓴다.
- `TRIGGER.cmd`는 main처럼 `offer`·`kill`·`ab`·`reset`만 받는다. Feature Flag는 `POST /mock/trigger {"event":"feature",…}`로 보낸다.
- 정상 주행(`safe-default-driving`)에서 두 번째 `kill`을 받는 동작은 이 브랜치에서 유지한다(main의 `run-modes` 테스트는 이에 맞게 기대값을 바꿨다).
