# IVI App Mock — Direct Trigger 3D + A/B Deliverable (2026-10-15)

## 2026-10-15 변경 (2026-10-14 전달본 대비)

- A/B 비교 화면: `ab`를 받으면 IVI 화면 전체를 좌우로 나눠 Variant A(2D 내비게이션 지도)와
  Variant B(기존 3D 주행)를 같은 흐름으로 동시에 주행한다. 각 화면 위에 간단한 제목 표시.
- 2D 지도: 3D와 같은 가상 도로를 위에서 수직으로 본 평면 지도(고정 축척), 가운데 고정
  퍽, 항상 같은 색의 파란 경로선, 작은 블록과 평면 건물.
- Web 연동: Operation Web이 `POST http://<IVI 서버 IP>:4174/mock/trigger` `{"event":"ab"}`로
  A/B를 시작한다. 초기 화면과 Kill 정차 뒤(Safe Default 안내, 목적지 화면)에서 받는다.
  CORS 허용, 서버는 같은 네트워크에서 접속 가능(`0.0.0.0:4174`). README `Web 연동` 참고.
- RC카 자동 Trigger(`offer`, `notification`)는 기존과 같다.

## 2026-10-14 전달본 내용

이 패키지는 Vehicle Runtime, OpenFeature, Unleash 없이 IVI 화면과 단계별 Trigger를
독립 검증하는 버전이다. 정책 평가 증거로 사용하지 않는다.

2026-10-12 전달본 대비 (2026-10-13 3D 전달본의 후속 수정본) 주행 화면이 Google 벡터 지도 기반 3D 주행 화면으로 바뀌었다.

- 내 차량 3D 아이콘 고정, 주변 차량은 근접 시에만 표시(앞차 포함)
- 주변 차량 이미지는 화면상 내 차 기준 좌측은 `car-navigation-angled`, 우측은
  `car-navigation-angled-mirrored`로 고정(거리와 무관), 같은 차로 앞차는 뒷모습
- 차선 폭에 맞춘 차량 크기, 차로 변경(5.5초)·진출로 진입(약 7초)은 천천히 이동
- 앞차 간격에 따른 차선 강조 색(정상 파랑 / 주의 주황 / 위험 빨강)
- 40 km/h 스크립트 주행: 8초 안전거리 카드(주의 → 11초 위험 → 주의 → 정상) → 23.5초 IC·JC 안내 → 25.5초 우측 차로 이동
  → 약 32.5초 진출로 진입 → 약 33.5초 통과 안내 → 진출로를 따라 notification까지 계속 직진 → 알림 3초 뒤 정차
- 안내 배너의 거리·문구는 3D 화면 위치 기준으로 계산
- 주행 화면은 지도 대신 코드로 그린 가상 도로(고속도로 4차로, IC 진출로) 위에서 동작한다. 주행 전·목적지 화면도 같은 3D 화면에 차가 멈춰 있다

3D 주행 구간은 시연용 고정 구간(미국 애틀랜타 I-75/85 도심 구간)이며 실제 판교 경로가
아니다. 자세한 변경 이력은 원본 저장소의 `ivi/docs/history/2026-10-13-3d-driving-view.md`.

## 실행

Windows 전달본은 production build(`dist/`)를 포함한다. `RUN-PC.cmd`를 실행하면 별도
npm 설치 없이 서버가 바로 시작된다. 브라우저에서 `http://127.0.0.1:4174`를 연다.
화면 Trigger는 두 번째 터미널에서 `TRIGGER.cmd <명령>`으로 전송한다.

소스를 수정해 다시 빌드하려면 다음을 실행한다.

```powershell
npm.cmd ci
npm.cmd run build
```

단계별 명령은 `TEST-COMMANDS.md`, 빠른 실행은 `QUICKSTART.md`를 따른다.

## 필요 환경

- Windows 10/11, Node.js 20 이상
- WebGL이 동작하는 브라우저 (3D 주행 화면은 벡터 지도가 필요하다. 사용할 수 없으면
  기존 2D 주행 지도로 자동 대체된다)
- 인터넷 연결 (Google 지도 타일, 3D 모듈 로딩)

## API Key 주의

이 전달본은 요청에 따라 Demo용 Google Maps 설정이 담긴 `.env.local`을 포함하는
제한 배포본이다. 수신자는 `API-KEY-NOTICE.md`를 확인하고 승인된 환경에서만 사용해야
한다.

## 제외 항목

- `node_modules/` (production build로 실행하므로 불필요, 재빌드 시 `npm.cmd ci`)
- 개발 중 확인용 캡처와 임시 파일
- Google Maps 화면 캡처 참고 이미지(`3d-navigation-ref-*`, 라이선스상 외부 전달 제외)
