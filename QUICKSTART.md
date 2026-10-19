# IVI Direct Trigger 빠른 실행

이 전달본은 Vehicle Runtime, OpenFeature, Unleash 없이 IVI UI와 시나리오를 직접
Trigger로 확인하는 독립 Mock이다.

## 준비

- Windows 10/11
- Node.js 20 이상과 npm
- Google 지도를 표시하려면 수신자가 발급하고 웹사이트/API 제한을 설정한 Google
  Maps JavaScript API Key와 Map ID

일반 공유본은 실제 API Key를 제외한다. 다만 요청에 따라 만든
`ivi-app-mock-trigger-3d-ab-2026-10-15.zip`에는 현재 Demo용 `.env.local`이 포함되어 있다.
이 전달본은 `API-KEY-NOTICE.md`의 제한을 따라야 한다. `.env.local`이 없는 별도
복사본은 최초 실행 시 빈 파일을 자동 생성하며, 지도가 필요하면 다음 값을 입력한다.

```dotenv
VITE_GOOGLE_MAPS_API_KEY=
VITE_GOOGLE_MAP_ID=
VITE_GOOGLE_MAP_ID_3D=
```

키가 없어도 IVI Shell과 Trigger UI는 실행되지만 지도 영역은 표시되지 않는다.

## 가장 빠른 실행

1. ZIP을 원하는 폴더에 압축 해제한다.
2. `RUN-PC.cmd`를 실행한다. 이 전달본은 production build를 포함하므로 npm 설치나
   인터넷 연결 없이 바로 서버를 시작한다.
3. 브라우저에서 `http://127.0.0.1:4174`를 연다.
4. 두 번째 터미널에서 아래처럼 Trigger를 보낸다.

```powershell
.\TRIGGER.cmd reset
.\TRIGGER.cmd offer
.\TRIGGER.cmd driving
```

앱 종료는 `RUN-PC.cmd`가 실행 중인 터미널에서 `Ctrl+C`를 한 번 누른다.

`RUN-PC.cmd`는 production build가 없는 개발 소스에서는 기존처럼 최초 한 번
`npm ci`를 수행한 뒤 개발 서버를 실행한다.

## 전체 시나리오

```text
reset
→ offer
→ 화면에서 1회 체험하기 Touch
→ 적용 중 화면에서 2초 후 적용 완료 화면으로 자동 전환
→ 완료 화면의 확인 Touch
→ driving
→ 주행 중 전방 안전거리 및 IC·JC 안내 자동 표시
→ 필요 시 notification
→ notification이 올 때까지 계속 주행, 알림 3초 뒤 정차(30분 뒤 목적지, `destination`으로 앞당길 수 있음)
→ kill
→ 알림 종료 후 report
```

A/B 비교(Variant A 2D / Variant B 3D 분할 화면)는 Kill 정차 뒤 또는 초기 화면에서
Operation Web이 보내는 `ab`(또는 `.\TRIGGER.cmd ab`)로 시작한다. Web 연동 주소는
`README.md`의 `Web 연동`을 참고한다. 서버는 같은 네트워크의 다른 PC에서 접속할 수 있게
열리며, 처음 실행 때 Windows 방화벽이 묻으면 허용한다.

지원 명령과 상태 제약은 `TEST-COMMANDS.md`를 참고한다.

## 개발 명령

```powershell
npm.cmd ci
npm.cmd run build
npm.cmd run dev
```

이 앱은 정책을 평가하거나 차량 기능을 제어하지 않는다. 현재 활성 RC카 Runtime/HW
구현과도 분리된 IVI 화면 검증 자산이다.
