# IVI App Mock — Direct Trigger (Dispatcher + 8 화면)

## 2026-10-22 화면 시간

- 모든 IVI 화면의 상단 시계는 고정 이미지의 시간이 아니라 실행 PC의 현재 시각을 표시한다.
- A(2D)와 B(3D)는 같은 시계 컴포넌트를 사용하며 실행 중 매초 갱신한다.

이 폴더는 IVI UI와 시나리오 화면을 **직접 Trigger 중심으로 검증**하는 독립 버전이다.
같은 코드와 같은 `dist/`를 화면 인스턴스 여러 개로 실행하고,
`server/trigger-dispatcher.mjs`가 Operation Web의 `a`/`b` 또는 `ab`를 각 variant 화면으로
나눠 보낸다. 필요할 때만 dispatcher 안에서 Unleash Node SDK로 A/B Variant를 평가한다.
기본 배치는 기능제어 1대(3D) + A/B 9대(A 5대 2D, B 4대 초기 2D→3D)다.

## 경계

- 포함: React IVI UI, Google Map/OSRM 경로 표현, Touch 동작, 화면 전환, 직접 Trigger,
  선택 기능인 dispatcher 내 Unleash SDK Variant 평가
- 제외: C++ Vehicle Runtime, OpenFeature, Policy Mock, 화면별 SDK, 브라우저 SDK
- 기존 SDK 통합 버전: `../_backup/2026-10-21-pre-final-consolidation/ivi/apps/sdk-integration/` (참고용)

두 버전은 분리 시점의 동일한 UI 소스를 출발점으로 한다. 앞으로 UI 수정은 이
Direct Trigger 버전에 먼저 적용하고 확인한 뒤, 승인된 UI 파일만 SDK 통합 버전에
반영한다. `server/`와 Trigger 구현은 두 버전 사이에서 복사하지 않는다.

## 실행 — Dispatcher + 화면 인스턴스

Operation Web은 수정하지 않는다. Web은 지금처럼 `a`를 `4174`, `b`를 `4175`로 보내고,
dispatcher가 이를 화면 인스턴스로 나눠 보낸다.

| 구분 | 포트 | 역할 |
| --- | --- | --- |
| A entry | `4174` | Web의 `{"event":"a"}` → A 슬롯 전체 |
| B entry | `4175` | Web의 `{"event":"b"}` → B 슬롯 전체, `offer`/`notification` → 기능제어 화면 |
| control | `4176` | CLI용. `start`, `reset`, 개별 인스턴스 지정 |
| 기능제어 | `4200` | `p1`, 3D. 시나리오 1 전용 |
| A/B | `4201`~`4209` | `s01`~`s09`. 5:4면 A 5대(2D) + B 4대(초기 2D → 활성화 시 3D) |

- **시나리오 1(기능제어·Kill Switch)**: `RUN.cmd`
  - dispatcher + 기능제어 1대(`p1`, 3D, `http://127.0.0.1:4200`)만 실행한다.
- **A/B Test**: `RUN-AB.cmd`
  - dispatcher + A/B 9대(`4201`~`4209`)를 실행한다.
- **화면 보기**: 브라우저에서 `http://127.0.0.1:4176`을 연다.
  - 실행 중인 화면만 자동으로 배치한다. 1대면 전체, A/B 9대면 3×3.
  - 별도 wall 명령은 없다. `RUN.cmd`/`RUN-AB.cmd` 실행 후 4176을 열면 된다.
- `RUN-PC.cmd single|ab`는 기존 호환용이다.
- 기존 `RUN-SINGLE.cmd`, `RUN-A-PC.cmd`, `RUN-B-PC.cmd`는 `RUN.cmd`/`RUN-AB.cmd`로 대체됐다.

화면 배치는 `config/topology.json` 하나로 정한다.

```json
{
  "dispatcher": { "aEntryPort": 4174, "bEntryPort": 4175, "controlPort": 4176 },
  "primary": { "id": "p1", "port": 4200, "variant": "b", "view": "3d" },
  "basePort": 4201,
  "slots": ["a", "a", "a", "a", "a", "b", "b", "b", "b", "b"]
}
```

- `primary`는 기능제어 화면이다. `slots`와 분리되어 A/B 그룹에 포함되지 않는다.
- `slots`의 순서가 `s01`~`s09`과 포트(`basePort + index`)를 정한다.
- **A/B 화면은 모두 2D로 시작한다.** `start`를 받을 때 `a` 슬롯은 2D로 주행을 시작하고,
  `b` 슬롯은 3D로 전환한 뒤 주행을 시작한다.
- `reset`은 A/B 화면을 다시 2D 초기 화면으로 돌린다.
- 5:4면 A는 `4201`~`4205`(2D), B는 `4206`~`4209`(2D→3D)다. A가 넘패드 7,8,9,4,5를 먼저 채우고 B가 6,1,2,3을 채운다.
- 다른 비율로 바꾸려면 `slots`를 그 비율에 맞게 수정한다. Web 요청은 그대로다.
- **비율의 기준은 `slots`(기본 5:4)이지만, Web A/B 활성화는 `ab` 비율을 보낸다.**
  Web은 dispatcher 제어 포트(`4176`)로 `{"event":"ab","ratio":{"a":70,"b":30}}`를
  보내고, dispatcher가 9대에 A/B를 배정한 뒤 `start` + `view`를 동시에 보낸다.
  이미 주행 중이면 먼저 `reset`한 뒤 새 비율로 다시 출발한다.
  구버전 Web/IVI 호환을 위해 `a`/`b` entry 방식도 fallback으로 남아 있다.
  Unleash 정책 비율을 쓰려면 Web이 정책의 `variants[].weight`를 ratio로 보내면 된다.
  dispatcher의 SDK 모드가 켜져 있고 Web이 `flag`도 보내면 dispatcher가 실제 정책
  Variant를 평가해 화면별 2D/3D를 정한다. 응답의 `assignment`와 `/health`의
  `lastAbAssignment`에서 배정 근거를 확인할 수 있다.

### 선택: dispatcher에서 Unleash SDK 사용

기본값은 `off`다. `IVI_UNLEASH_MODE`를 설정하지 않으면 SDK를 만들지 않고 기존
`ratio` 배정과 완전히 같은 순서·결과를 사용한다. 웹과 IVI 중 한쪽만 먼저 바뀌어도
`flag`를 보내지 않거나 받지 않으면 기존 경로로 동작한다.

실행법·폴백 사유·검증 결과는 [`UNLEASH-SDK.md`](UNLEASH-SDK.md)에 정리했다.

1. `.env.local.example`을 참고해 `.env.local`에 아래 값을 넣는다. 클라이언트 토큰은
   저장소·로그·화면에 남기지 않는다.
2. `IVI_UNLEASH_MODE=server`이면 `IVI_UNLEASH_URL`(예:
   `http://localhost:4242/unleash/api/`)과 `IVI_UNLEASH_CLIENT_TOKEN`이 필요하다.
   `bootstrap`이면 `config/unleash-bootstrap.json`만으로 평가하며 네트워크가 필요 없다.
3. `RUN-AB.cmd`를 다시 실행한 뒤 `curl.exe http://127.0.0.1:4176/health`에서
   `capabilities`에 `ab-flag`, `unleash.ready=true`가 보이는지 확인한다.
4. Web이 보내는 요청은 다음과 같다. `flag`는 `ab`에서만 허용되고 `AB.`로 시작해야 한다.

```http
POST http://127.0.0.1:4176/mock/trigger
Content-Type: application/json

{"event":"ab","ratio":{"a":50,"b":50},"flag":"AB.FEAT-99999.1"}
```

평가는 `config/unleash-context.json`의 기본 속성(20대·초보 운전자 가정)으로 수행한다.
같은 입력에서 같은 화면 배정을 만들기 위해 `ivi-<화면ID>-<시드번호>` 사용자 ID를
찾는 시연용 결정화 단계가 있으며, 운영에서는 실제 차량 ID 분포를 쓴다. SDK가 준비되지
않았거나 플래그·Segment·Variant·stickiness를 확인할 수 없으면 `assignment.source`는
`ratio`가 되고 `reason`에 `sdk-off`, `sdk-not-ready`, `flag-missing`,
`stickiness-not-userid`, `variant-not-found`, `seed-search-failed`,
`context-not-matched`, `evaluation-error` 중 하나가 기록된다.

```powershell
npm.cmd run test:unleash
```
- `screen.host`는 dispatcher가 화면 서버에 접속하는 주소다. 기본 `127.0.0.1`(같은 PC)이며,
  화면을 다른 PC에 두면 그 IP로 바꾼다. `screen.bindHost`는 화면 서버가 여는 주소(기본
  `0.0.0.0`)다.
- 화면 서버는 `IVI_INSTANCE`(`p1`, `s01`~`s09`)로 자기 인스턴스를 읽는다.
- 같은 `dist/`를 공유하므로 빌드는 한 번만 한다. 소스·`config/`·`.env.local`을 바꾸면
  `npm.cmd run build`를 다시 실행한다.
- 9대를 띄우려면 production build(`dist/`)가 필요하다. 없으면 `RUN-AB.cmd`가 안내한다.
- `IVI_MOCK_HOST` 기본값은 `0.0.0.0`이라 같은 네트워크의 브라우저에서 화면에 접근할 수
  있다. 처음 실행 때 Windows 방화벽이 Node.js 네트워크 허용을 물으면 허용한다.
- `4173`(Vite preview)과 `4180`(Dashboard)은 피해서 `4200`~`4209`을 쓴다.

```powershell
# delivery ZIP에서 production build를 다시 만들 때
npm.cmd ci
npm.cmd run build
```

### Feature별 Flag 제어 (시나리오 1)

dispatcher는 같은 Unleash SDK로 시나리오 1의 Feature Flag 3개를 평가하고
기능제어 화면(`p1`)에 조정한다. 기본값은 모두 `ON`이며, SDK 설정이 없어도
`TRIGGER.cmd`만으로 기존 주행을 그대로 시연할 수 있다.

| Feature | Unleash flagKey | IVI에서 끄는 것 |
| --- | --- | --- |
| `FEAT-00022` 전방 안전거리 3단계 | `care_00022_signal` | 전방 안전거리 경고 카드·단계 색상 |
| `FEAT-00023` 급가속 억제 | `care_00023_flag` (제안 이름) | 없음(`/health` 상태만 기록) |
| `FEAT-00024` IC·JC 경로 사전 안내 | `ivi_00024_guide` | 친절한 IC·JC 사전 안내(일반 경로 안내는 유지) |

웹은 정책 전체를 끌 때만 기존 `deactivate`를 보내고, 개별 Feature는
`POST /mock/trigger {"event":"feature","featureId":"FEAT-00022","enabled":false}`로
바꾼다. dispatcher는 웹 요청을 즉시 힌트로 전달한 뒤 SDK 값을 주기적으로
재평가해 최종 상태를 맞춘다. SDK를 쓸 수 없으면 마지막 힌트를, 힌트도 없으면
`ON`을 사용한다. 자세한 계약과 폴백은 [`UNLEASH-SDK.md`](UNLEASH-SDK.md)의
`2차: Feature별 Flag 제어` 절을 따른다.

```powershell
.\TRIGGER.cmd feature FEAT-00022 off
Invoke-RestMethod http://127.0.0.1:4200/health | ConvertTo-Json -Depth 4
```

## 직접 Trigger

별도 터미널에서 같은 폴더로 이동한 후 실행한다.

```powershell
.\TRIGGER.cmd start        # 시나리오 1: 기능제어 화면(p1) 주행 시작
.\TRIGGER.cmd start-ab     # 시나리오 2: A/B 9대 동시 주행 시작
.\TRIGGER.cmd offer        # 기능제어 화면(p1)에 체험권 제안
.\TRIGGER.cmd reset        # 전체 초기화
.\TRIGGER.cmd notification # 시나리오 1 알림
.\TRIGGER.cmd kill         # Kill Switch
.\TRIGGER.cmd report       # 주행 리포트
```

npm script로도 같다.

```powershell
npm.cmd run trigger -- start
npm.cmd run trigger -- start-ab
npm.cmd run trigger -- reset
npm.cmd run trigger -- offer
npm.cmd run trigger -- notification
```

지원 명령:

```text
start | start-ab | offer | offer-manual | deactivate | deactivated-confirm | reset |
feature | notification | destination | kill | report | distance-alert | icjc
```

- `start`는 기능제어 화면(`p1`)을 주행 상태로 시작한다. 체험권 제안은 `offer`다.
- `start-ab`는 A/B 9대를 동시에 시작한다. Web의 `a`/`b`와 같은 경로를 사용한다.
- `feature <FEAT-ID> on|off`는 기능제어 화면의 Feature Flag 하나를 바꾼다.
- 화면 서버는 `a`/`b`를 받지 않는다. dispatcher가 `a`/`b`를 `start`로 변환해 보낸다.
- A/B 화면은 `start-ab` 전까지 2D다. A 5대는 2D로 주행하고, B 4대는 3D로 전환한 뒤
  주행한다. `reset`은 다시 2D 초기 화면으로 돌린다.
- 공통 이벤트의 기본 대상:
  - `reset`: 전체 (연결되지 않은 화면은 건너뜀)
  - `offer`, `offer-manual`, `deactivate`, `notification`: 기능제어 화면(`p1`)
  - `distance-alert`, `icjc`, `destination`, `kill`, `report`: 현재 `default`가 아닌 화면
- Trigger는 정책이나 Feature Flag를 평가하지 않고 IVI Mock Server에 화면 이벤트를
  직접 전달한다. `offer`와 `offer-manual`은 모두 제안 화면만 표시한다.

## 시연 운영 순서

기능제어·Kill Switch는 1대, A/B Test는 9대를 쓴다.

1. **기능제어·Kill Switch(시나리오 1)**: `RUN.cmd`를 실행한다. dispatcher와
   기능제어 화면(`p1`, 3D, `http://127.0.0.1:4200`)만 뜬다. 브라우저에서
   `http://127.0.0.1:4176`을 열면 `p1` 1대가 전체 화면으로 보인다.
2. **시나리오 1 종료 후**: `.\TRIGGER.cmd reset`으로 초기화한다. `p1`이 `report`·
   `driving`·알림 상태이면 다음 `start`/`b`가 `409`로 거부된다.
3. **A/B Test**: `RUN.cmd`를 종료하고 `RUN-AB.cmd`를 실행한다. dispatcher와
   A/B 9대가 뜬다. 브라우저에서 `http://127.0.0.1:4176`을 열면 3×3로 한 화면에 보인다.
4. **A/B Test 시작**: Web에서 정책을 활성화하면 Web은 지금처럼 `a`를 `4174`, `b`를
   `4175`로 보낸다. dispatcher가 `a`를 A 5대(2D 주행), `b`를 B 4대(3D 전환 후 주행)에
   전달한다. 활성화 전에는 9대 모두 2D 초기 화면이다. 화면은 `http://127.0.0.1:4176`에서
   한 창에 자동 정렬해 볼 수 있다.

단일 화면만 띄운 상태에서 공통 이벤트를 보낼 때는 `.\TRIGGER.cmd <event> p1`처럼
인스턴스를 지정한다. `RUN.cmd`에서는 A 그룹이 없으므로 `a`를 보내면 `502`다.

현재 시연 기준은 3D(`p1`)다. A/B는 2D에서 시작해 B만 3D로 전환된다.

**기능제어·Kill Switch(시나리오 1) 권장 순서 — p1 단독:**

```text
reset → offer → 수락 Touch → 적용 중(2초) → 완료 확인 Touch → (활성화 화면에서) driving
→ 8초 전방 안전거리 카드(주의 → 약 11초 위험 → 17.5초 주의 → 20초 정상, 14초 표시·22초 종료) → 23.5초 IC·JC 안내
→ 25.5초 우측 차로 이동 → 약 32.5초 진출로 진입
→ 진출로를 따라 계속 직진 → notification(Web Kill 후 RC카가 자동 전송, 또는 Trigger)
→ 3초 뒤 서서히 정차(3D 유지, 정차 요청 카드) → 정차 즉시 Kill Switch 적용 중(5초, kill-applying)
→ Safe Default 전환 완료(4초, kill-applied) → 같은 경로로 다시 출발(safe-default-driving)
→ 이후 일반 주행 화면 그대로, `reset`으로만 끝남
```

- **정책 비활성화(`deactivate`)**: Web이 배포완료 정책(또는 그 Feature Flag)을 끄면 RC카 연결과
  상관없이 4176으로 `{"event":"deactivate","policyName":"<정책 이름>"}`을 보낸다(`policyName`은
  선택, 문자열 120자 이하, Feature Flag 하나를 끈 경우에도 그 Feature가 속한 정책 이름). p1은
  활성화 화면(`active`)에서만 받아 `deactivated` 상태로 화면 정중앙(960, 540)에 예전 Kill 중지
  카드 형식의 안내 카드를 띄운다(`PolicyDeactivatedBanner`: 1520 폭, x 200, rx 16, `#1F2123`,
  아이콘·딤 없음). 문구: 제목 `Beginner Care Pass가 해제되었습니다`(고정) / 본문 `운영 정책
  변경에 따라 이번 주행부터 아래 기능이 적용되지 않습니다.` / 불릿 3개(활성화 완료 카드와 같은
  `BEGINNER_CARE_FEATURES`) / 끝줄 `기본 주행 기능은 그대로 이용하실 수 있습니다.` / 왼쪽 아래
  `확인`(활성화 카드와 같은 파란 28px, 터치 영역 176×70).
  Web이 보내는 `policyName`은 화면에 나오지 않고 기록용으로만 남는다(검증·SSE·`/health`는 유지).
  배너는 **자동으로 닫히지 않는다.** `확인` 터치(`POST /mock/action/deactivated-confirm`, 다른
  상태면 `409`) 또는 `reset`으로만 닫히고, 확인은 Kill 카드 퇴장(0.25초, `hunExitMs`) 뒤
  reset처럼 `default`(다시 `offer` 가능)로 돌아간다. 배너가 뜰 때 체험권 카드는 사라진다.
  이름은 서버가 SSE `policy-name` 이벤트(JSON 문자열)로 `deactivated` 직전에 보내고 `/health`의
  `policyName`에도 남는다(기록용). `deactivate`가 다른 상태로 오면 p1과 dispatcher 모두 `409`로 거부하고
  화면은 그대로다. `policyName`이 문자열이 아니거나 120자를 넘거나 `deactivate`가 아닌 이벤트에
  붙으면 dispatcher가 `400`.
  수동: `.\TRIGGER.cmd deactivate "Beginner Care Pass 1일 체험"`(이름 생략 가능),
  `scripts\send-ivi-command.ps1 deactivate -Local -PolicyName "..."`. 확인 터치 대신
  `.\TRIGGER.cmd deactivated-confirm` 또는 `scripts\send-ivi-command.ps1 deactivated-confirm -Local`
  (dispatcher가 아니라 p1 화면 서버 4200의 터치 액션으로 직접 보낸다).

- `distance-alert`는 14초(`scenario-timing.json` `followingDistanceDisplayMs`), `icjc`는 11.8초
  (`icjcDisplayMs`) 표시 후 주행 화면으로 복귀한다. 거리 알림 표시 시간은 8초 시작 + 표시 시간이
  23.5초 IC·JC 안내 전에 끝나야 하므로 최대 약 15초다.
- 진출로를 빠져나간 뒤(약 620 m부터) 도로가 2차로로 넓어지고 오른쪽에 갓길이 생기며,
  주변 차량은 진출 직후 사라진다.
- 기능 이상 알림은 RC카(Jetson)가 보내거나 `notification` Trigger로 호출한다. 우하단에
  정차 요청 카드(`KillFlowCard`)가 뜨고 3초 뒤(720 m 이전이면 그 지점부터) 차가 6초에 걸쳐
  오른쪽 갓길로 들어가며 멈춘다(3D 유지). 멈춘 프레임에 화면이
  `POST /mock/action/notice-stopped`를 보내 `kill-applying`(5초, `killApplyingMs`) →
  `kill-applied`(4초, `killAppliedDisplayMs`) → `safe-default-driving`으로 서버가 넘긴다.
  같은 카드가 내용만 바꿔 정차 요청 → 적용 중(회전 스피너) → 전환 완료를 보여 주고, 재개 후에는
  카드가 없다. 차는 6초(`stopOnNotice.resumeSeconds`)에 걸쳐 차로로 돌아오며 같은 경로로
  계속 달린다. 이 세 상태에서는 `reset` 외 Trigger(`notification`, `report`, `kill` 등)를
  409로 무시한다. 정차 요청 중(`feature-problem-notification`)에도 `distance-alert`, `icjc`,
  `destination`, `report`, `kill`, 주행 종료(`playback-stopped`)는 409다(`notification` 재수신만
  허용). 주행 길이·끝 처리는 기존과 같다.
- `driving`은 초기 화면, 체험권 화면, 목적지 화면 등을 포함해 어느 상태에서든 바로
  주행 화면으로 전환한다. `distance-alert`와 `icjc`는 계속 주행 상태에서만 허용한다.
- 확인용: 주소 끝에 `?from=50`처럼 초를 붙이면 일반 주행을 그 시점부터 시작한다.
- `destination`을 보내면 현재 주행 위치와 관계없이 목적지 전체 지도 화면으로 즉시
  이동한다.
- `kill` Trigger는 목적지 화면(`destination-overview`)에서만 받는다(수동 경로, A/B 화면
  포함). Safe Default 안내를 8초 표시한 뒤 목적지 화면으로 복귀하고, 그 뒤 `report`를 보낸다.

## 3D 주행 화면

주행 화면(주행 전 정차, 주행 중, 목적지 정차)은 지도 대신 코드로 그린 가상 도로 위의
3D 화면이다. 4차로 고속도로, 오른쪽으로 갈라지는 IC 진출로, 차선(실선·점선)을
Three.js로 직접 그리며 Google 지도 타일이나 API Key, 인터넷 없이 동작한다. 진출로로
빠진 뒤에는 진출로가 직선으로 계속 이어진다(약 2.4 km). 내 차량은 화면 하단 중앙에
고정되고 주변 차량과 도로가 지나간다.

- 가상 도로 설정: `config/drive-3d.json`의 `virtualRoad`(색, 차선 폭, 점선 길이, 안개
  거리, 시야각)와 `lanes`·`exit`(차로 위치, 진출로가 갈라지는 모양)
- 이전 방식(Google 벡터 지도 위 3D)으로 돌아가려면 `virtualRoad.enabled`를 `false`로
  하고, `googleMapCalibration`에 보관한 값을 `course.end`,
  `lanes.centreOffsetTable`, `exit.centreOffsetTable`에 되돌린다.
- 설정: `config/drive-3d.json` (`enabled: false`로 기존 2D 주행 지도로 복귀)
- 라벨 없는 지도 스타일: `.env.local`에 `VITE_GOOGLE_MAP_ID_3D=<Map ID>`를 추가하면
  3D 주행 화면만 그 Map ID를 사용한다. 비우면 `VITE_GOOGLE_MAP_ID`를 사용한다.
- 차량 아이콘: `assets/source/car-transparent.png`

## Web 연동 — A/B 시작

Operation Web은 수정하지 않는다. A/B 정책을 활성화하면 지금처럼 `a`를 A entry,
`b`를 B entry로 보낸다. dispatcher가 각 그룹의 화면 인스턴스로 나눠 보낸다.

### A entry — A 그룹

```http
POST http://<IVI PC IP>:4174/mock/trigger
Content-Type: application/json

{"event":"a"}
```

### B entry — B 그룹

```http
POST http://<IVI PC IP>:4175/mock/trigger
Content-Type: application/json

{"event":"b"}
```

두 요청은 동시에 보내는 것이 좋다. B entry의 `offer`/`notification`은 기능제어 화면
(`p1`, `4200`)로, `b`는 A/B B 그룹(`4206`~`4209`)으로 간다. `p1`은 A/B B 그룹에
포함되지 않는다.

```ts
const A_TRIGGER_URL = "http://192.168.219.100:4174/mock/trigger";
const B_TRIGGER_URL = "http://192.168.219.100:4175/mock/trigger";

async function postIvi(url: string, event: "a" | "b") {
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ event }),
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(`${url} HTTP ${response.status}: ${body.error ?? "trigger failed"}`);
  }
  return body as { ok: true; event: "a" | "b"; delivered: number };
}

const results = await Promise.allSettled([
  postIvi(A_TRIGGER_URL, "a"),
  postIvi(B_TRIGGER_URL, "b"),
]);
for (const result of results) {
  if (result.status === "rejected") console.warn("[IVI]", result.reason);
}
```

- 성공: `200 {"ok":true,"event":"a","target":{"variant":"a"},"delivered":4,"failed":0,...}`.
- 잘못된 entry: A entry에 `b`, B entry에 `a`를 보내면 `409`. 응답에 `acceptedEvent`,
  `receivedEvent`가 포함된다.
- 일부 화면이 응답하지 않거나 상태가 맞지 않으면 `502`와 화면별 `results`가 온다.
  Web은 `response.ok`를 확인하므로 콘솔에 실패 로그가 남고 시연은 계속된다.
- `a`/`b`는 각 화면의 `default`, `safe-default`, `destination-overview`에서만 받는다.
  A/B 화면은 `start` 전까지 2D이고, `b`를 받은 B 화면은 3D로 전환한 뒤 주행한다.
- 지원하지 않는 이벤트(예전 `ab` 포함): `400`.
- dispatcher의 `/mock/trigger`, `/health`, `/topology`, `/wall`은 CORS를 허용한다.
- dispatcher의 `GET /health`는 기능제어 1대와 A/B 9대의 상태를 합쳐서 보여 준다.
- 각 화면의 `GET /runtime-config`는 `instance`, `variant`, `view`, `port`,
  `acceptedEvent`를 반환한다.

### 주행 시작

시나리오 1은 `start`, 시나리오 2는 `start-ab`를 쓴다.
`distance-alert`, `icjc`, `destination`, `kill`, `report`는 현재 `default`가 아닌
화면에만 전달되므로, A/B 중에는 9대 모두, 시나리오 1에서는 기능제어 화면(`p1`) 1대만
받는다. 상태가 맞지 않는 화면은 결과에 `409`로 표시된다.

```powershell
.\TRIGGER.cmd start
.\TRIGGER.cmd start-ab
.\TRIGGER.cmd notification
```

RC카 SSE로 오는 `offer`/`notification`은 시나리오 1의 기능제어 화면(`p1`)만 구독한다.
A/B 실행(`RUN-AB.cmd`)에서는 RC SSE를 끈다.

## A/B 화면

- 기본 배치는 A 5대(2D 내비게이션) + B 4대(초기 2D → A/B 활성화 시 3D 주행)다.
  각 화면은 독립된 서버 프로세스에서 실행되며, 같은 시나리오 상태와 주행 시간표를 따른다.
- 기능제어 화면(`p1`, 3D, `4200`)은 A/B 9대와 분리되어 있다. 시나리오 1에서만 사용한다.
- A와 B의 상태를 맞추려면 공통 이벤트를 dispatcher로 보낸다. `reset`은 실행 중인
  화면을 모두 2D 초기 화면으로 돌린다.
- A의 2D 지도 설정: `config/drive-3d.json`의 `map2d`(축척, 카메라 높이, 경로선 색·폭,
  퍽 크기·색, 블록·건물 생성 값). 건물 배치는 고정 Seed로 만든 가상 배치다.
- 정상 3D 가상 도로는 Google 지도/API Key/인터넷 없이 동작한다. 다만 화면 아래의
  Google 지도 레이어는 키가 있으면 로드되므로, 키의 웹사이트 제한에 화면 포트
  (`http://127.0.0.1:4200`~`4209`)를 추가해야 할 수 있다. 3D가 실패해 Google 지도
  폴백을 실제로 사용할 때만 필요하다.

### B 전방 안전거리 카드·화면 효과 (2026-10-26, Beginner Care)

- 적용 대상: `/runtime-config`의 `instance`가 `s01`~`s09`이고 현재 뷰가 3D인 화면(B).
  판정식은 `App.tsx`의 `/^s\d+$/.test(instance) && currentView === "3d"`다.
  A(2D)는 아래 A 카드, `p1`(기능제어 3D)은 기존 카드와 화면 그대로다. 단계 판정(13/20 m),
  14초 타임라인, 거리 곡선(`alertGapMeters`, 3D 앞차의 목표)은 A/B/p1 공통이다.
- 거리 곡선(v6.3, `app/FollowingDistanceDanger.tsx` `ALERT_CURVE`): 카드 등장 후 초 기준으로
  0~5.4초 19.5→9 m 접근(3.1초에 13 m 통과 = 위험), 5.4~6.9초 9→8.4 m, 6.9~13.4초 8.4→21.5 m
  후퇴(9.5초 13 m = 주의, 12초 20 m = 정상), 이후 21.5 m 유지(정상 약 2초) → 14초 퇴장.
  구간마다 코사인 이징(양 끝 속도 0)이라 곡선 최대 변화율 약 3.2 m/s, 가속도 약 1.8 m/s²로
  앞차 한계(`leadCar.maxRelativeSpeedMs` 4.5, `maxAccelerationMs2` 2.4) 안이다. 숫자는 floor로
  단계와 모순되지 않는다. 카드와 3D 띠 색은 곡선 단계를 쓴다(카드가 앞차 실제 위치를 읽던 v6.2는 철회).
- 앞차 추종(v6.3, `drive3dModel.ts` `leadCarTargetRel`): 알림 전 접근과 알림 중에는 목표에 곡선
  변화율 / `positionGainPerSecond`를 더하는 feed-forward로 앞차 위치 제어의 약 0.9초 지연을 없앴다.
  실측(B s06, GPU 60 fps): 곡선과 그려진 앞차 간격 차이 최대 0.05 m, 13/20 m 통과 시점 차이 0.02초.
- B 카드(`FollowingDistanceDanger` `variant="b"`): 원본 카드 기반, 태그 대신
  `Beginner Care Pass` 배지, 제목 42/600, 본문 28/500, 칩 42/600·높이 72(거리 범위 없음),
  "앞차와 거리" 없음, 주의 제목 "안전 거리 주의", 폭 744(right 18 / bottom 145 고정).
- B 화면 효과: 지도 영역 프레임 글로우 + 주변 감광(`.fd-fx`, 주의 50 % / 위험 100 % /
  정상 0), 위험 숨쉬기 0.8 Hz 한 위상(3D 띠·프레임·카드 glow·노면 쉐브론,
  `Drive3DLayer` 프레임 루프가 opacity를 직접 기록). p1 3D 띠는 `dangerPulseHz` 1.4 Hz 그대로.
- 앞차 시각화(v6, L1 노면 쉐브론): 자차 앞 차로에 전진 방향 쉐브론(채움 + 테)을 5/9/13/17 m 칸에 깔고
  **개수 = 남은 여유**로 읽게 한다. 개수 = min(단계 상한 정상 4 / 주의 3 / 위험 1, 앞차 실제 위치
  앞에 들어가는 칸 수), 앞차 뒷범퍼를 넘는 칸은 그리지 않는다. 색은 주의 호박·위험 빨강(흰 테,
  위험만 숨쉬기)·정상 흰색(파랑 테). 장면에 글자는 없고 거리 숫자는 카드에만 있다.
  카드 표시 중 앞차는 단계색 없이 주변 차(0.82)보다 진한 무채색(0.60)·불투명 1.0으로 그린다.
  쉐브론은 메시 1개(draw call 1)다. 기준선·라벨·브래킷·차체 착색·간격 구간은 v6에서 삭제했다.
- 교체 단위: `app/leadCarCue.ts` 한 파일(`createLeadCarCue` → `updateScene` / `spriteFor` /
  `dispose`)과 `config/drive-3d.json`의 `distanceStages.beginnerCare.leadCue`(칸 거리,
  단계 상한, 형상, 여유 거리, 색, 페이드 시간, `leadGray`).
- B 설정: `distanceStages.beginnerCare`(맥동 Hz·진폭, 선행차 최소 불투명도 1.0,
  `recoveryFlash` 기본 `false`, `leadCue`). 폰트 번들은 없다(v5의 Pretendard 라벨 폰트 삭제).

### A 전방 안전거리 카드 (A1, 2026-10-26)

- 적용 대상: `instance`가 `s01`~`s09`이고 현재 뷰가 2D인 화면(A). 판정식은 `App.tsx`의
  `/^s\d+$/.test(instance) && currentView === "2d"`, `FollowingDistanceDanger` `variant="a-std"`.
  곡선·단계·14초 타임라인·등장 시점은 B·p1과 공통이고 UI만 다르다. `p1`은 원본 카드(`variant="a"`) 그대로.
- 형태: 좌상단 경로 배너와 같은 문법(Google AAOS 계열). 642×196, right 18 / bottom 145,
  `#1F2123` 불투명 + `#444746` 1px, 반경 18. 아이콘 64(주의·위험 채운 경고 삼각형, 정상 채운 체크 원,
  `HunIcons` `WarningSolidIcon`/`CheckSolidIcon`)에만 단계색 1개(주의 `#F2B33D`, 위험 `#EE4B4B`, 정상 `#5BBF6B`).
- 글자: `{n} m` 42/600 흰색 · `{단계} · {행동}` 28/500 흰색 · `앞차와 거리 · Beginner Care Pass` 24/400 `#c7c7c7`.
  행동 문구: 주의 "속도를 줄여 거리를 넓혀 주세요", 위험 "안전 거리를 확보하세요", 정상 "안전 거리 유지 중".
- 효과 없음: 그림자·글로우·그라데이션·맥동·칩·진행선·화면 효과·지도 표시 없음. 등장/퇴장은 opacity 250 ms.
  스타일은 `main.css` `.fd-std-card*`.
- 캡처: `docs/design/ab-banner-a/shots/` (A 단계별, B·p1·wall 회귀).

### A IC/JC 안내 (J1, 2026-10-26)

- 적용 대상: A 판정 화면(`s01`~`s09` + 2D)만. 단계(`useIcJcStage`: 접근 0~55 %, 진입 55~85 %, 완료 85~100 % of
  `icjcDisplayMs`)·거리·타이밍은 B·p1과 공통이고 UI만 다르다. 컴포넌트 `RouteBanner.tsx` `RouteBannerIcJcA`,
  `IcJcGuidance.tsx` `IcJcDoneCardA`.
- 접근·진입: 일반 경로 배너(`#1F2123`, `#444746` 1px, r18) + 42/28/24 문구("판교 IC" / 접근 "오른쪽 차로로 미리 이동",
  진입 "오른쪽 출구로 진입", 24/400 `#c7c7c7`) + 아래 차로 화살표 줄(642×94, `#01080F`, 일반 차로 직진 `#8E9194`,
  목표 차로 우회전 `#007BE4`, 점선 구분 `#444746`). 큰 화살표는 두 단계 모두 RIGHT. 파란 면·그림자·글로우 없음.
- 통과: 토스트 자리(x125 y639 641×93)에 `#1F2123` 평판 + "판교 IC 통과" 28/500 텍스트만(아이콘 없음).
  공용 완료 구간이 끝난 뒤 1.2 s 더 표시(`ICJC_DONE_HOLD_MS`, 마지막 250 ms 페이드). 다른 시나리오가 시작되면 즉시 사라짐.
- 캡처: `docs/design/ab-banner-a/shots/icjc/`.

### B IC/JC 안내 (K1v2, 2026-10-26, Beginner Care)

- 적용 대상: B 판정 화면(`s01`~`s09` + 3D, `beginnerCare`)만. 단계·거리·타이밍은 공통.
  컴포넌트 `RouteBannerIcJcB`, `IcJcDoneCardB`, 3D 노면 표시 `app/icjcCue.ts`.
- 배너: 기존 IC 배너(`BigArrow` RIGHT, `#0A375B`, 원근 4차로 `LanePanel`)를 유지하고 좌상단 파랑 워시, Beginner Care Pass
  배지, 28px 안내(핵심어 700 흰색: 접근 "**오른쪽 끝 차로**로 미리 이동하세요", 진입 "**오른쪽 출구**로 나가세요"),
  현재 차로 하이라이트(접근 3차로 `#A2CEFF`, 진입 출구 차로 흰색 바닥선, 240 ms 전환), 테두리 1.5px `rgba(122,176,255,.72)`,
  글로우 44px `rgba(61,123,240,.32)`(접근 단계 0.5 Hz 숨쉬기). 차량 아이콘 없음.
- 목표(출구) 차로 칸 깜빡임: 접근 단계만 opacity 0.75↔1.0, 0.8 Hz. reduced-motion이면 정지.
- 노면(3D): 목표 차로 강조(`#3D7BF0`, ego+3~140 m, 채움 α ≤ .30 + 양 끝선)와 흰 채움·파랑 테 쉐브론 4개(+6/12/18/24 m,
  계획 경로를 따라 차로 변경·출구로, 1.2 s 주기 순차 흐름). 완료 시 250 ms 페이드 아웃. 접근 단계에는 화면 우측 120px
  파랑 가장자리 유도(`.icjc-edge`, 0.8 Hz α .6~1).
- 통과: 좌측(x125 y545 641×190) 민트 완료 카드 — 체크 원 88 + 배지 + "판교 IC 통과" 42/600 +
  "잘하셨어요! 다음 안내까지 {다음 안내 거리}" 28/500. A와 같이 1.2 s 더 표시.
- 캡처: `docs/design/ab-banner-v2/shots/icjc/` (B 단계별 + p1 회귀).

`p1`은 IC/JC도 기존 파란 배너·초록 토스트 그대로다.

- 버그 수정(공통, A/B/p1): IC/JC 완료 후 일반 경로 배너에 이미 지난 "170 m 판교 IC"가 남던 문제 — 완료 시점부터는
  `drive3dModel.ts` `guidanceAfterIcjcPassed`로 다음 안내 지점("2.4 km 경부고속도로 일산, 서울 방면", 다음 1.3 km 우측)을 보여 준다.

### 화면 보기 (4176)

`RUN.cmd` 또는 `RUN-AB.cmd`를 실행한 뒤 브라우저에서
`http://127.0.0.1:4176`을 연다.

- 실행 중인 화면만 자동으로 배치한다.
  - 시나리오 1: `p1` 1대 전체 화면
  - A/B: `s01`~`s09` 3×3 전체
- wall은 각 iframe을 `?wall=1`로 열어 **표시 칸 크기(640×360 등)에 맞춰 렌더링**하고
  30fps로 제한한다. 전체 화면 `p1`은 기존 화질/60fps를 유지한다.
- 9개 iframe이 모두 load된 뒤 wall을 한 번에 표시한다(로딩 게이트).
- 별도 wall 명령은 없다. 4176은 dispatcher가 제공하는 보기 페이지다.
- 4176은 CLI 제어 포트도 겸한다. `TRIGGER.cmd`는 내부적으로 4176으로 보낸다.
- 브라우저 헤더를 없애려면 Edge/Chrome에서 `F11` 또는 kiosk 모드로 열면 된다.

## 빌드

```powershell
npm.cmd run build
```

Jetson 원격 Trigger 명령은 `TEST-COMMANDS.md`를 따른다.
