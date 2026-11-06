# IVI App Mock — Direct Trigger 3D + Dispatcher 10 화면 Deliverable (2026-10-22)

## 2026-10-22 변경 — Dispatcher + 10 화면

- Operation Web은 수정하지 않는다. Web은 지금처럼 `a`를 `4174`, `b`를 `4175`로 보낸다.
- `server/trigger-dispatcher.mjs`가 4174/4175 요청을 받아 화면 인스턴스로 fan-out한다.
  - A entry `4174`: `a` → A 그룹
  - B entry `4175`: `b` → B 그룹, `offer`/`notification` → 기능제어 화면(`p1`)
  - control `4176`: CLI용 `start`, `reset`, 개별 인스턴스 지정
- 화면 인스턴스는 `config/topology.json`으로 정한다.
  - 기능제어 `p1`: `4200`, 3D. A/B 슬롯과 분리.
  - A/B: `4201`~`4209`. 5:4면 A 5대(`4201`~`4205`), B 4대(`4206`~`4209`).
- A/B 화면은 모두 **2D로 시작**한다. `start`를 받으면 A는 2D로 주행하고, B는 3D로
  전환한 뒤 주행한다. `reset`은 다시 2D로 돌린다.
- 화면 서버는 `a`/`b`를 받지 않고 `start`와 시나리오 이벤트만 받는다. dispatcher가
  `a`/`b`를 `start`로 변환한다.
- 기능제어·Kill Switch는 `RUN.cmd`(dispatcher + `p1`), A/B는
  `RUN-AB.cmd`(dispatcher + 9대)로 실행한다.
- 화면 보기는 `http://127.0.0.1:4176` 하나다. 실행 중인 화면만 자동으로 배치한다
  (1대면 전체, A/B 9대면 3×3 전체). 별도 wall 명령은 없다.
- `RUN-A-PC.cmd`/`RUN-B-PC.cmd`는 새 구조에서 사용하지 않는다.
- 5:4를 6:3으로 바꾸려면 `slots`만 수정한다. Web 요청은 그대로다.
- `GET /runtime-config`는 `instance`, `variant`, `view`, `port`, `acceptedEvent`를
  반환한다. dispatcher의 `GET /health`는 `p1` + A/B 9대 상태를 합쳐서 보여 준다.
- 실행 파일: `RUN.cmd`, `RUN-AB.cmd`.
- Google 지도 폴백은 유지한다. 정상 3D 가상 도로는 Google 키를 쓰지 않으며,
  화면 포트(`4200`~`4209`)에서 폴백을 실제로 사용할 때만 키의 웹사이트 제한에 해당
  주소를 추가한다.

## 이전 방식 (2026-10-20) — A/B 두 서버

> 2026-10-22 dispatcher 구조로 대체되었다. 같은 구조에서 `slots`를 `["a","b"]`로
> 두면 A 1대 + B 1대로 재현할 수 있다. 아래 설명은 이전 전달본의 동작이다.

- A/B를 한 화면 분할에서 **두 서버/두 화면**으로 변경했다.
  - Variant A: `IVI_VARIANT=a`, 기본 포트 `4174`, 전체 화면 2D 내비게이션.
  - Variant B: `IVI_VARIANT=b`, 기본 포트 `4175`, 전체 화면 3D 주행.
- 각 서버는 자기 변형 이벤트만 받는다. A는 `{"event":"a"}`, B는 `{"event":"b"}`를
  받고, 반대 서버로 보내면 `409`를 반환한다.
- `reset`, `driving`, `notification`, `kill`, `report` 같은 공통 이벤트는 두 서버에
  모두 보내 상태를 맞춘다. `ab`는 로컬 Trigger 스크립트의 편의 명령이며 서버가 받는
  이벤트가 아니다.
- 시연 순서: 기능제어·Kill Switch는 B(4175, 3D) 단독으로 진행하고, 종료 후
  `reset b`로 초기화한 뒤 A(4174, 2D)를 추가해 A/B Test를 시작한다. `report`는
  자동 전송되지 않으므로 보통 `destination-overview`에서 끝나지만, 초기 화면부터
  다시 시작하려면 초기화한다. B가 `report`·`driving`·알림 상태이면 A/B의 `b`
  이벤트가 `409`로 거부된다.
- `GET /runtime-config`를 추가했다. 같은 `dist/`를 서버의 `variant`/`view`에 따라
  다르게 렌더링한다. 화면 분할 CSS와 `primary` 화면 개념은 제거했다.
- 자동 동작(재생 종료, IC·JC 진행, 정차 후 자동 kill)은 각 화면이 자기 서버에
  수행한다.
- 실행 파일: `RUN-A-PC.cmd`, `RUN-B-PC.cmd`. Web 요청 규격은 `README.md` 참고.
- Google 지도 폴백은 유지한다. 정상 3D 가상 도로는 Google 키를 쓰지 않으며,
  4175에서 Google 지도 폴백을 실제로 사용할 때만 키의 웹사이트 제한에
  `http://127.0.0.1:4175`를 추가한다.

## 2026-10-15 변경 (이전 전달본, 2026-10-14 대비)

> 아래 A/B 분할 화면과 단일 `ab` 이벤트 설명은 2026-10-15 전달본의 동작이다.
> 현재 구현은 위의 `2026-10-20 변경` 두 서버 방식으로 대체되었다.

- A/B 비교 화면: `ab`를 받으면 IVI 화면 전체를 좌우로 나눠 Variant A(2D 내비게이션 지도)와
  Variant B(기존 3D 주행)를 같은 흐름으로 동시에 주행한다. 각 화면 위에 간단한 제목 표시.
- 2D 지도: 3D와 같은 가상 도로를 위에서 수직으로 본 평면 지도(고정 축척), 가운데 고정
  퍽, 항상 같은 색의 파란 경로선, 작은 블록과 평면 건물.
- Web 연동: Operation Web이 `POST http://<IVI 서버 IP>:4174/mock/trigger` `{"event":"ab"}`로
  A/B를 시작한다. 초기 화면과 Kill 정차 뒤(Safe Default 안내, 목적지 화면)에서 받는다.
  CORS 허용, 서버는 같은 네트워크에서 접속 가능(`0.0.0.0:4174`). README `Web 연동` 참고.
- RC카 자동 Trigger(`offer`, `notification`)는 기존과 같다.

## 2026-10-14 전달본 내용

이 2026-10-14 전달본은 Vehicle Runtime, OpenFeature, Unleash 없이 IVI 화면과 단계별
Trigger를 독립 검증하는 버전이었다. 현재 브랜치에서는 dispatcher 안의 Unleash Node SDK
Variant 평가를 선택 기능으로 지원하며, 기본값(`off`)에서는 기존 Trigger 동작을 유지한다.

2026-10-12 전달본 대비 (2026-10-13 3D 전달본의 후속 수정본) 주행 화면이 Google 벡터 지도 기반 3D 주행 화면으로 바뀌었다.

- 내 차량 3D 아이콘 고정, 주변 차량은 근접 시에만 표시(앞차 포함)
- 주변 차량 이미지는 화면상 내 차 기준 좌측은 `car-navigation-angled`, 우측은
  `car-navigation-angled-mirrored`로 고정(거리와 무관), 같은 차로 앞차는 뒷모습
- 차선 폭에 맞춘 차량 크기, 차로 변경(5.5초)·진출로 진입(약 7초)은 천천히 이동
- 앞차 간격에 따른 차선 강조 색(정상 파랑 / 주의 주황 / 위험 빨강)
- 40 km/h 스크립트 주행: 8초 안전거리 카드(주의 → 11초 위험 → 주의 → 정상) → 23.5초 IC·JC 안내 → 25.5초 우측 차로 이동
  → 약 32.5초 진출로 진입 → 약 33.5초 통과 안내 → 진출로를 따라 notification까지 계속 직진 → 알림 3초 뒤 정차
  → 자동 kill → Safe Default 8초 표시 → 목적지 화면 자동 복귀
- 안내 배너의 거리·문구는 3D 화면 위치 기준으로 계산
- 주행 화면은 지도 대신 코드로 그린 가상 도로(고속도로 4차로, IC 진출로) 위에서 동작한다. 주행 전·목적지 화면도 같은 3D 화면에 차가 멈춰 있다

3D 주행 구간은 시연용 고정 구간(미국 애틀랜타 I-75/85 도심 구간)이며 실제 판교 경로가
아니다. 자세한 변경 이력은 원본 저장소의 `ivi/docs/history/2026-10-13-3d-driving-view.md`.

## 실행

Windows 전달본은 production build(`dist/`)를 포함한다. 별도 npm 설치 없이
`RUN.cmd` 또는 `RUN-AB.cmd`로 dispatcher와 화면을 시작한다.

- 시나리오 1: `RUN.cmd` → 기능제어 `p1`(3D) `http://127.0.0.1:4200`
- A/B: `RUN-AB.cmd` → A 5대 `4201`~`4205`, B 4대 `4206`~`4209`
  (모두 2D로 시작, B는 활성화 시 3D)
- 화면 보기: `RUN.cmd`/`RUN-AB.cmd` 실행 후 `http://127.0.0.1:4176`
- Web entry: `4174`(A), `4175`(B), CLI control `4176`

화면 Trigger는 별도 터미널에서 `TRIGGER.cmd <명령>`으로 전송한다.
`start`는 시나리오 1, `start-ab`는 시나리오 2 주행 시작이다. `offer`/`reset`과
시나리오 이벤트는 dispatcher 제어 포트로 보낸다.

소스를 수정해 다시 빌드하려면 다음을 실행한다.

```powershell
npm.cmd ci
npm.cmd run build
```

단계별 명령은 `TEST-COMMANDS.md`, 빠른 실행은 `QUICKSTART.md`를 따른다.

## 필요 환경

- Windows 10/11, Node.js 20 이상
- WebGL이 동작하는 브라우저 (3D 주행 화면을 사용할 수 없으면 기존 2D 주행 지도로
  자동 대체된다)
- 인터넷 연결은 Google 지도 화면이나 3D 실패 시 폴백을 사용할 때만 필요하다. 정상
  3D 가상 도로와 2D 가상 지도는 네트워크 없이 동작한다.

## API Key 주의

이 전달본은 요청에 따라 Demo용 Google Maps 설정이 담긴 `.env.local`을 포함하는
제한 배포본이다. 수신자는 `API-KEY-NOTICE.md`를 확인하고 승인된 환경에서만 사용해야
한다.

## 제외 항목

- `node_modules/` (production build로 실행하므로 불필요, 재빌드 시 `npm.cmd ci`)
- 개발 중 확인용 캡처와 임시 파일
- Google Maps 화면 캡처 참고 이미지(`3d-navigation-ref-*`, 라이선스상 외부 전달 제외)
