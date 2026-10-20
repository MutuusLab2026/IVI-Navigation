# IVI App Mock — Direct Trigger (A/B 두 서버)

이 폴더는 IVI UI와 시나리오 화면을 **Runtime/SDK 없이 직접 Trigger로 검증**하는
독립 버전이다. A/B 비교는 한 화면을 좌우로 나누지 않고, 같은 코드와 같은 `dist/`를
Variant A용 서버와 Variant B용 서버로 각각 실행해 두 개의 전체 화면으로 표시한다.

## 경계

- 포함: React IVI UI, Google Map/OSRM 경로 표현, Touch 동작, 화면 전환, 직접 Trigger
- 제외: C++ Vehicle Runtime, OpenFeature, Unleash SDK, Policy Mock, 정책 평가
- SDK 통합 버전: `../sdk-integration/`

두 버전은 분리 시점의 동일한 UI 소스를 출발점으로 한다. 앞으로 UI 수정은 이
Direct Trigger 버전에 먼저 적용하고 확인한 뒤, 승인된 UI 파일만 SDK 통합 버전에
반영한다. `server/`와 Trigger 구현은 두 버전 사이에서 복사하지 않는다.

## 실행 — A/B 두 서버

A와 B는 같은 `dist/`를 사용하는 별도 Node 프로세스다. 터미널을 두 개 열고 각각
실행한다.

```powershell
# 터미널 1 — Variant A
.\RUN-A-PC.cmd

# 터미널 2 — Variant B
.\RUN-B-PC.cmd
```

`.\RUN-PC.cmd A`, `.\RUN-PC.cmd B`로 실행해도 같다. 인자 없이 `RUN-PC.cmd`를
실행하면 사용법만 출력한다.

| Variant | 화면 | 기본 포트 | 받는 이벤트 |
| --- | --- | --- | --- |
| A | 2D 내비게이션 전체 화면 | `4174` | `a` |
| B | 3D 주행 전체 화면 | `4175` | `b` |

- A 화면: `http://127.0.0.1:4174`
- B 화면: `http://127.0.0.1:4175`
- 기본 구성은 한 PC에서 포트만 다르게 두 프로세스를 띄우는 것이다. 필요하면 A와 B를
  서로 다른 PC/Jetson에서 각각 실행해도 된다. 이때 Web은 각 장비의 IP와 포트로 보낸다.
- 두 서버 모두 `IVI_MOCK_HOST=0.0.0.0`으로 열려 같은 네트워크의 Operation Web에서
  접근할 수 있다. 처음 실행 때 Windows 방화벽이 Node.js 네트워크 허용을 물으면 허용한다.
- 포트를 바꾸려면 각 터미널에서 `IVI_MOCK_PORT`를 지정한다. 두 프로세스는 반드시
  서로 다른 포트를 사용해야 한다.
- `dist/`가 있으면 production build로 실행된다. 소스, `config/`, `.env.local`을 바꾼
  뒤에는 `npm.cmd run build`를 다시 실행한다.
- `dist/`가 없으면 최초 한 번 `npm ci` 후 개발 서버로 실행된다.

```powershell
# delivery ZIP에서 production build를 다시 만들 때
npm.cmd ci
npm.cmd run build
```

## 직접 Trigger

별도 터미널에서 같은 폴더로 이동한 후 실행한다.

```powershell
.\TRIGGER.cmd a          # A 서버(4174)에만 {"event":"a"}
.\TRIGGER.cmd b          # B 서버(4175)에만 {"event":"b"}
.\TRIGGER.cmd ab         # a→A 서버, b→B 서버 동시 전송 (로컬 편의 명령)
.\TRIGGER.cmd reset      # 공통 이벤트는 두 서버에 동시 전송
.\TRIGGER.cmd reset a    # A 서버에만 전송
.\TRIGGER.cmd reset b    # B 서버에만 전송
```

npm script로도 같다.

```powershell
npm.cmd run trigger -- a
npm.cmd run trigger -- b
npm.cmd run trigger -- ab
npm.cmd run trigger -- driving
npm.cmd run trigger -- notification a
```

지원 이벤트:

```text
reset | offer | offer-manual | driving | a | b | ab |
distance-alert | icjc | notification | destination | kill | report
```

- `a`는 A 서버만, `b`는 B 서버만 받는다. 반대 서버로 보내면 `409`다.
- `ab`는 **서버가 받는 이벤트가 아니다.** 로컬 Trigger 스크립트가 `a`와 `b`를 각각
  해당 서버로 동시에 보내는 편의 명령이다. Web은 반드시 `a`, `b`를 따로 보낸다.
- `reset`, `offer`, `offer-manual`, `driving`, `distance-alert`, `icjc`,
  `notification`, `destination`, `kill`, `report`는 두 화면의 상태를 맞추기 위해
  기본적으로 두 서버에 모두 보낸다.
- Trigger는 정책이나 Feature Flag를 평가하지 않고 IVI Mock Server에 화면 이벤트를
  직접 전달한다. `offer`와 `offer-manual`은 모두 제안 화면만 표시한다.

```powershell
# 공통 이벤트를 두 서버에 동시에 보내는 예
.\TRIGGER.cmd reset
.\TRIGGER.cmd offer
.\TRIGGER.cmd driving
.\TRIGGER.cmd notification
.\TRIGGER.cmd kill
.\TRIGGER.cmd report
```

## 시연 운영 순서

기능제어·Kill Switch와 A/B Test는 필요한 화면 수가 다르다.

1. **기능제어·Kill Switch(시나리오 1)**: B(4175, 3D)만 실행한다. 기존 3D 주행
   화면이 B이므로 A는 띄우지 않는다.
2. **시나리오 1 종료 후**: `.\TRIGGER.cmd reset b`로 B를 초기 화면으로 되돌린다.
   `report`는 자동 전송되지 않으므로 보통 `destination-overview`에서 끝나지만,
   초기 화면부터 다시 시작하려면 초기화한다. B가 `report`·`driving`·알림 상태이면
   A/B의 `b` 이벤트가 `409`로 거부된다.
3. **A/B Test 직전**: `RUN-A-PC.cmd`로 A(4174, 2D)를 추가 실행하고 두 화면을
   배치한다. A는 새로 시작하므로 기본 화면이다.
4. **A/B Test**: Web에서 정책을 활성화하면 `a`는 A(4174), `b`는 B(4175)로 각각
   전송된다.

B만 실행 중일 때 공통 이벤트를 수동으로 보낼 때는 `.\TRIGGER.cmd <event> b`처럼
대상을 지정한다. A가 꺼져 있으면 기본 fan-out은 A 연결 오류를 로그로 남긴다.

현재 시연 기준은 B(3D)다. 시나리오 1을 2D로 보여주기로 한 경우에만 A를 단독
실행하고, A/B 직전에 B를 추가한다.

**기능제어·Kill Switch(시나리오 1) 권장 순서 — B 단독:**

```text
reset → offer → 수락 Touch → 적용 중(2초) → 완료 확인 Touch → (활성화 화면에서) driving
→ 8초 전방 안전거리 카드(주의 → 11초 위험 → 주의 → 정상, 12초 표시) → 23.5초 IC·JC 안내
→ 25.5초 우측 차로 이동 → 약 32.5초 진출로 진입
→ 진출로를 따라 계속 직진 → notification(Web Kill 후 RC카가 자동 전송, 또는 Trigger)
→ 3초 뒤 서서히 정차(3D 유지) → 정차 2초 뒤 자동 kill → Safe Default 표시
→ Safe Default 8초 후 목적지 화면(destination-overview)으로 자동 복귀
→ `report`는 필요할 때 직접 Trigger로 실행
```

- `distance-alert`와 `icjc`는 각각 10초 표시 후 주행 화면으로 복귀한다.
- 진출로를 빠져나간 뒤(약 620 m부터) 도로가 2차로로 넓어지고 오른쪽에 갓길이 생기며,
  주변 차량은 진출 직후 사라진다.
- 기능 이상 알림은 RC카(Jetson)가 보내거나 `notification` Trigger로 호출한다. 알림이
  뜨고 3초 뒤 차가 6초에 걸쳐 오른쪽 갓길로 들어가며 멈추고(3D 유지), 멈춘 뒤 2초가
  지나면 `kill`(Safe Default)을 자동으로 호출한다. Safe Default는 8초 표시한 뒤
  목적지 화면(`destination-overview`)으로 자동 복귀한다. 복귀 후 `report`를 보낸다.
- `driving`은 초기 화면, 체험권 화면, 목적지 화면 등을 포함해 어느 상태에서든 바로
  주행 화면으로 전환한다. `distance-alert`와 `icjc`는 계속 주행 상태에서만 허용한다.
- 확인용: 주소 끝에 `?from=50`처럼 초를 붙이면 일반 주행을 그 시점부터 시작한다.
- `destination`을 보내면 현재 주행 위치와 관계없이 목적지 전체 지도 화면으로 즉시
  이동한다.
- 기능 이상 알림 후 정차하면 `kill`(Safe Default)이 자동 실행된다. 목적지 화면에서는
  자동 실행되지 않으므로 필요하면 `kill` Trigger를 보낸다. Safe Default가 사라져
  목적지 화면으로 복귀한 후 `report`를 보낸다.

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

Operation Web은 A/B 정책을 활성화하면 **두 서버에 각각** 요청을 보낸다. 한 요청으로
두 화면을 시작할 수 없다. RC카 자동 Trigger(`offer`, `notification`)는 기존처럼
Jetson SSE로 계속 받으며, 두 서버가 같은 SSE를 각자 구독한다.

### A 서버 — 2D

```http
POST http://<IVI PC IP>:4174/mock/trigger
Content-Type: application/json

{"event":"a"}
```

### B 서버 — 3D

```http
POST http://<IVI PC IP>:4175/mock/trigger
Content-Type: application/json

{"event":"b"}
```

두 요청은 동시에 보내는 것이 좋다.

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
  return body as { status: "ok"; state: string };
}

const results = await Promise.allSettled([
  postIvi(A_TRIGGER_URL, "a"),
  postIvi(B_TRIGGER_URL, "b"),
]);
for (const result of results) {
  if (result.status === "rejected") console.warn("[IVI]", result.reason);
}
```

- `fetch`는 `409`/`400`에서 reject되지 않는다. 반드시 `response.ok`를 확인한다.
- 성공: `200 {"status":"ok","state":"driving"}`.
- 잘못된 서버: A 서버에 `b`, B 서버에 `a`를 보내면 `409`. 응답에 `variant`,
  `acceptedEvent`, `receivedEvent`가 포함된다.
- 화면 상태 불일치: `409`. `a`/`b`는 `default`, `safe-default`,
  `destination-overview`에서만 받는다.
- 지원하지 않는 이벤트(예전 `ab` 포함): `400`.
- `/mock/trigger`, `/health`, `/runtime-config`는 CORS를 허용한다(RC카 서버와 같음).
- 시작 로그의 `trigger from network` 줄에서 Web에 넣을 IP와 포트를 확인할 수 있다.
- `GET /runtime-config`는 해당 서버의 `variant`, `view`, `port`, `event`를 반환한다.
  `GET /health`는 현재 시나리오 상태까지 반환한다.

### 공통 이벤트도 두 서버에 보낸다

두 화면의 상태를 맞추려면 아래 이벤트를 **A와 B 양쪽에** 보낸다.

```text
reset, offer, offer-manual, driving, distance-alert, icjc,
notification, destination, kill, report
```

예를 들어 Web이 Kill을 수동으로 보낼 때도 A와 B 양쪽에 `kill`을 보내야 한다. 한쪽에만
보내면 그 화면만 Safe Default로 넘어가 두 변형의 상태가 어긋난다. RC카 SSE로 오는
`offer`/`notification`은 각 서버가 독립적으로 받으므로 Web이 중복 전송할 필요는 없다.

기존 Operation Web 어댑터(`iviTriggerAdapter.ts`)는 단일 주소와 `ab` 이벤트만 알고
있다. 연동하려면 A 주소(`4174`)와 B 주소(`4175`)를 따로 저장하고, A/B 활성화 시
`a`와 `b`를 각각 보내며, 공통 이벤트는 두 주소로 fan-out하도록 바꾼다.

## A/B 두 서버 화면

- A 서버는 전체 화면 2D 내비게이션 지도(Variant A), B 서버는 전체 화면 3D 주행
  (Variant B)을 표시한다. 한 브라우저 창 안에서 화면을 나누지 않는다.
- 두 화면은 같은 시나리오 상태와 같은 주행 시간표를 따르지만, 각자 독립된 서버
  프로세스에서 실행된다. 따라서 자동 동작(주행 종료, IC·JC 진행, 정차 후 자동 kill)도
  각 서버에서 각자 수행한다.
- A와 B의 상태를 맞추려면 공통 이벤트를 양쪽에 보낸다. `reset`은 두 서버를 각각 초기
  화면으로 돌린다.
- A의 2D 지도 설정: `config/drive-3d.json`의 `map2d`(축척, 카메라 높이, 경로선 색·폭,
  퍽 크기·색, 블록·건물 생성 값). 건물 배치는 고정 Seed로 만든 가상 배치다.
- 정상 3D 가상 도로는 Google 지도/API Key/인터넷 없이 동작한다. 다만 화면 아래의
  Google 지도 레이어는 키가 있으면 로드되므로, B(4175)에서 키의 웹사이트 제한이
  4174만 허용되어 있으면 콘솔에 오류가 남을 수 있다. 3D가 실패해 Google 지도
  폴백을 4175에서 실제로 사용할 때만 Google Cloud의 웹사이트 제한에
  `http://127.0.0.1:4175`를 추가한다.

## 빌드

```powershell
npm.cmd run build
```

Jetson 원격 Trigger 명령은 `TEST-COMMANDS.md`를 따른다.
