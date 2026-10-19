# IVI App Mock — Direct Trigger

이 폴더는 IVI UI와 시나리오 화면을 **Runtime/SDK 없이 직접 Trigger로 검증**하는
독립 버전이다.

## 경계

- 포함: React IVI UI, Google Map/OSRM 경로 표현, Touch 동작, 화면 전환, 직접 Trigger
- 제외: C++ Vehicle Runtime, OpenFeature, Unleash SDK, Policy Mock, 정책 평가
- SDK 통합 버전: `../sdk-integration/`

두 버전은 분리 시점의 동일한 UI 소스를 출발점으로 한다. 앞으로 UI 수정은 이
Direct Trigger 버전에 먼저 적용하고 확인한 뒤, 승인된 UI 파일만 SDK 통합 버전에
반영한다. `server/`와 Trigger 구현은 두 버전 사이에서 복사하지 않는다.

## 실행

```powershell
cd ivi/apps/direct-trigger
npm.cmd ci
npm.cmd run dev
```

전달용 ZIP에서는 `RUN-PC.cmd`를 실행하면 최초 의존성 설치와 개발 서버 실행을 한 번에
진행한다. 자세한 절차는 `QUICKSTART.md`를 따른다.

기본 주소는 `http://127.0.0.1:4174`이다.

## 직접 Trigger

별도 터미널에서 같은 폴더로 이동한 후 실행한다.

```powershell
npm.cmd run trigger -- reset
npm.cmd run trigger -- offer
npm.cmd run trigger -- offer-manual
npm.cmd run trigger -- driving
npm.cmd run trigger -- ab
npm.cmd run trigger -- distance-alert
npm.cmd run trigger -- icjc
npm.cmd run trigger -- notification
npm.cmd run trigger -- destination
npm.cmd run trigger -- kill
npm.cmd run trigger -- report
```

Trigger는 정책이나 Feature Flag를 평가하지 않고 IVI Mock Server에 화면 이벤트를
직접 전달한다. `offer`와 `offer-manual`은 모두 제안 화면만 표시한다. 수락 Touch 뒤
적용 중 화면에서 적용 완료 화면으로만 2초 후 자동 전환한다. 완료 확인은
각 화면의 Touch Action으로 진행한다. 각 주행 화면 Trigger는 개별 확인용으로 유지하며,
`driving` 이후의 주행 안내 순서만 자동 재생한다.

권장 시연 순서는 다음과 같다.

```text
reset → offer → 수락 Touch → 적용 중(2초) → 완료 확인 Touch → (활성화 화면에서) driving
→ 8초 전방 안전거리 카드(주의 → 11초 위험 → 주의 → 정상, 12초 표시) → 23.5초 IC·JC 안내 → 25.5초 우측 차로 이동 → 약 32.5초 진출로 진입
→ 진출로를 따라 계속 직진 → notification(Web Kill 후 RC카가 자동 전송, 또는 Trigger) → 3초 뒤 서서히 정차(3D 유지) → 정차 2초 뒤 자동 kill → report
```

- `distance-alert`와 `icjc`는 각각 10초 표시 후 주행 화면으로 복귀한다.
- 진출로를 빠져나간 뒤(약 620 m부터) 도로가 2차로로 넓어지고 오른쪽에 갓길이 생기며, 주변 차량은 진출 직후 사라진다.
- 기능 이상 알림은 RC카(Jetson)가 보내거나 `notification` Trigger로 호출한다. 알림이 뜨고
  3초 뒤 차가 6초에 걸쳐 오른쪽 갓길로 들어가며 멈추고(3D 유지, 넓어진 도로 구간 이전이면 그 구간에 도착한 뒤), 멈춘 뒤 2초가 지나면 `kill`(Safe Default)을 자동으로
  호출한다. 그 전에 `kill`을 직접 보내도 된다.
- IC·JC는 우측 상단에서 명칭·사전 거리·방향만 안내하며 혼잡도와 차로 추천은 표시하지
  않는다.
- `driving`은 초기 화면, 체험권 화면, 목적지 화면 등을 포함해 어느 상태에서든 바로
  주행 화면으로 전환한다. `distance-alert`와 `icjc`는 계속 주행 상태에서만 허용한다.
- 진출로로 빠진 뒤에는 진출로를 따라 시속 40 km로 notification이 올 때까지 계속 직진한다(안전장치로 30분 뒤 목적지 화면). 바로 끝내려면 `destination` Trigger를 보낸다.
- 확인용: 주소 끝에 `?from=50`처럼 초를 붙이면 일반 주행을 그 시점부터 시작한다(뒤쪽 구간 확인용).
- `destination`을 보내면 현재 주행 위치와 관계없이 목적지 전체 지도 화면으로 즉시
  이동한다.
- Kill/Safe Default 안내는 자동 표시하지 않는다. 정차 안내 화면 또는 목적지 화면에서 `kill` Trigger를
  보내며, 안내가 사라진 후 `report`를 보낸다.

## 3D 주행 화면

주행 화면(주행 전 정차, 주행 중, 목적지 정차)은 지도 대신 코드로 그린 가상 도로 위의 3D 화면이다.
4차로 고속도로, 오른쪽으로 갈라지는 IC 진출로, 차선(실선·점선)을 Three.js로 직접 그리며 Google 지도 타일이나
API Key, 인터넷 없이 동작한다. 진출로로 빠진 뒤에는 진출로가 직선으로 계속 이어진다(약 2.4 km).
내 차량은 화면 하단 중앙에 고정되고 주변 차량과 도로가 지나간다.

- 가상 도로 설정: `config/drive-3d.json`의 `virtualRoad`(색, 차선 폭, 점선 길이, 안개 거리, 시야각)와
  `lanes`·`exit`(차로 위치, 진출로가 갈라지는 모양)
- 이전 방식(Google 벡터 지도 위 3D)으로 돌아가려면 `virtualRoad.enabled`를 `false`로 하고,
  `googleMapCalibration`에 보관한 값을 `course.end`, `lanes.centreOffsetTable`, `exit.centreOffsetTable`에 되돌린다.

- 설정: `config/drive-3d.json` (`enabled: false`로 기존 2D 주행 지도로 복귀)
- 라벨 없는 지도 스타일: `.env.local`에 `VITE_GOOGLE_MAP_ID_3D=<Map ID>`를 추가하면
  3D 주행 화면만 그 Map ID를 사용한다. 비우면 `VITE_GOOGLE_MAP_ID`를 사용한다.
- 차량 아이콘: `assets/source/car-transparent.png`

## Web 연동 (A/B 시작 수신)

Operation Web은 A/B 정책을 활성화하면 IVI 서버로 직접 `ab`를 보낸다(RC카를 거치지 않음).
RC카 자동 Trigger(`offer`, `notification`)는 기존처럼 Jetson SSE로 계속 받는다.

```http
POST http://<IVI 서버 IP>:4174/mock/trigger
Content-Type: application/json

{"event":"ab"}
```

- 받는 상태: 초기 화면(`default`), Kill 뒤 Safe Default 안내(`safe-default`), 목적지 화면
  (`destination-overview`). 그 밖의 상태에서는 `409`로 거부하고 서버 로그에
  `rejected trigger event=ab`를 남긴다.
- 응답: 성공 `200 {"status":"ok","state":"driving"}`, 상태 불일치 `409`, 잘못된 event `400`.
- 받으면 화면 전체를 A(2D)/B(3D)로 나누고 코스 처음부터 새로 주행한다(아래 A/B 비교 화면).
- 브라우저에서 바로 부를 수 있게 `/mock/trigger`와 `/health`는 CORS를 허용한다(RC카 서버와 같음).
- 서버는 RC카 서버처럼 같은 네트워크의 다른 PC에서 접속할 수 있게 `0.0.0.0:4174`로 연다.
  시작 로그의 `trigger from network: POST http://<IP>:4174/mock/trigger`가 Web에 넣을 주소다.
  처음 실행 때 Windows 방화벽이 Node.js 네트워크 허용을 물으면 허용한다.
  이 PC 안에서만 받게 하려면 실행 전에 `IVI_MOCK_HOST=127.0.0.1`을 설정한다.
- IVI 화면은 그대로 `http://127.0.0.1:4174`로 연다(Google 지도 키가 이 주소 기준으로 제한됨).

## A/B 비교 화면

`ab`(Web 또는 `TRIGGER.cmd ab`)를 받으면 IVI 화면 전체(상태바, 아이콘, 배너, 알림 포함)를
좌우 반씩 두 개로 나눠 코스 처음부터 바로 주행을 시작한다. 초기 화면과 Kill 정차 뒤
(Safe Default 안내, 목적지 화면)에서 받는다.

- A(왼쪽): 2D 내비게이션 지도. 3D와 같은 가상 도로를 위에서 수직으로 본 지도(축척 고정
  0.1 m/px, 진행 방향 위쪽), 주변은 작은 블록과 평면 건물(연한 면 + 얇은 테두리, 입체 없음), 지도 가운데에 고정된 내비 퍽,
  파란 경로선. 경로선 색은 전방 안전거리 단계와 관계없이 항상 같다. 주변 차량은 그리지 않는다.
- B(오른쪽): 기존 3D 주행 화면.
- 각 화면 위 검은 여백에 간단한 제목(`VARIANT A` 2D 내비게이션 / `VARIANT B` 3D 내비게이션)을 표시한다.
- 두 화면은 같은 시나리오 상태와 같은 주행 시간표를 따른다. 서버로 보내는 자동 동작
  (IC·JC 진행, 정차 후 자동 kill, 주행 종료)은 B 화면만 보낸다.
- `reset` 또는 `driving`을 보내면 일반 단일 화면으로 돌아간다.
- 2D 지도 설정: `config/drive-3d.json`의 `map2d`(축척, 카메라 높이, 경로선 색·폭, 퍽 크기,
  색, 블록·건물 생성 값). 건물 배치는 고정 Seed로 만든 가상 배치다.

## 빌드

```powershell
npm.cmd run build
```

Jetson 원격 Trigger 명령은 `TEST-COMMANDS.md`를 따른다.
