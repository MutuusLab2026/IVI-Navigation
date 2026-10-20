# IVI Direct Trigger 빠른 실행 — A/B 두 서버

이 전달본은 Vehicle Runtime, OpenFeature, Unleash 없이 IVI UI와 시나리오를 직접
Trigger로 확인하는 독립 Mock이다. A/B는 한 화면을 분할하지 않고, Variant A와
Variant B를 각각 별도 서버 프로세스로 실행한다.

## 준비

- Windows 10/11
- Node.js 20 이상과 npm
- Google 지도 화면이나 3D 실패 시 폴백을 사용할 때만 Google Maps JavaScript API
  Key와 Map ID가 필요하다. 정상 3D 가상 도로는 Google 지도/키/인터넷 없이 동작한다.

일반 공유본은 실제 API Key를 제외한다. 다만 요청에 따라 만든
`ivi-app-mock-trigger-3d-ab-2026-10-15.zip`에는 현재 Demo용 `.env.local`이 포함되어
있다. 이 전달본은 `API-KEY-NOTICE.md`의 제한을 따라야 한다. `.env.local`이 없는
별도 복사본은 최초 실행 시 빈 파일을 자동 생성하며, 지도가 필요하면 다음 값을
입력한다.

```dotenv
VITE_GOOGLE_MAPS_API_KEY=
VITE_GOOGLE_MAP_ID=
VITE_GOOGLE_MAP_ID_3D=
```

## 시연 순서

- **기능제어·Kill Switch(시나리오 1)**: `RUN-B-PC.cmd`만 실행한다. B(4175, 3D)가
  기존 주행 화면이며 A는 필요 없다.
- **시나리오 1 종료 후**: `.\TRIGGER.cmd reset b`로 B를 초기화한다. `report`는
  자동 전송되지 않으므로 보통 `destination-overview`에서 끝나지만, 초기 화면부터
  다시 시작하려면 초기화한다. B가 `report`·`driving`·알림 상태이면 A/B의 `b`가
  `409`로 거부된다.
- **A/B Test 직전**: `RUN-A-PC.cmd`를 실행해 A(4174, 2D)를 추가하고 두 화면을
  배치한다. Web에서 정책을 활성화하면 `a`→A, `b`→B로 전송된다.

아래 `가장 빠른 실행`은 A/B Test에서 두 서버를 함께 띄울 때의 순서다.

## 가장 빠른 실행 — A/B 두 서버

1. ZIP을 원하는 폴더에 압축 해제한다.
2. 터미널 1에서 `RUN-A-PC.cmd`를 실행한다. Variant A(2D), 기본 포트 `4174`.
3. 터미널 2에서 `RUN-B-PC.cmd`를 실행한다. Variant B(3D), 기본 포트 `4175`.
4. 브라우저에서 두 화면을 연다.
   - A: `http://127.0.0.1:4174`
   - B: `http://127.0.0.1:4175`
5. 세 번째 터미널에서 Trigger를 보낸다.

```powershell
.\TRIGGER.cmd reset      # 두 서버를 초기 화면으로
.\TRIGGER.cmd offer      # 두 서버에 체험권 제안
.\TRIGGER.cmd driving    # 두 서버에 주행 시작
.\TRIGGER.cmd ab         # a→A, b→B 동시에 A/B 주행 시작
```

이 전달본은 production build(`dist/`)를 포함하므로 npm 설치나 인터넷 연결 없이
바로 서버를 시작한다. 앱 종료는 각 서버 터미널에서 `Ctrl+C`를 누른다.

## 포트와 화면

| Variant | 화면 | 기본 포트 | 받는 A/B 이벤트 | 실행 파일 |
| --- | --- | --- | --- | --- |
| A | 2D 내비게이션 전체 화면 | `4174` | `a` | `RUN-A-PC.cmd` |
| B | 3D 주행 전체 화면 | `4175` | `b` | `RUN-B-PC.cmd` |

`RUN-PC.cmd A` / `RUN-PC.cmd B`로도 실행할 수 있다. 두 서버는 같은 `dist/`를
사용하므로 소스나 `config/`, `.env.local`을 바꾸면 `npm.cmd run build`를 다시
실행해야 한다.

`RUN-PC.cmd`는 production build가 없는 개발 소스에서는 최초 한 번 `npm ci`를
수행한 뒤 개발 서버를 실행한다.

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
→ notification이 올 때까지 계속 주행(30분 뒤 목적지, `destination`으로 앞당길 수 있음)
→ 정차 후 자동 kill
→ Safe Default 8초 표시 → 목적지 화면으로 자동 복귀
→ 알림 종료 후 report(필요할 때 직접 실행)
```

A/B 비교는 초기 화면, Kill 정차 뒤 Safe Default 안내, 목적지 화면에서 시작할 수
있다. Operation Web은 A 서버에 `a`, B 서버에 `b`를 각각 보낸다. Web 연동 주소와
예제 코드는 `README.md`의 `Web 연동 — A/B 시작`을 참고한다. 서버는 같은 네트워크의
다른 PC에서 접속할 수 있게 열리며, 처음 실행 때 Windows 방화벽이 묻으면 허용한다.

공통 이벤트(`reset`, `offer`, `driving`, `notification`, `destination`, `kill`,
`report` 등)는 두 화면의 상태를 맞추기 위해 양쪽 서버에 보낸다. 로컬
`TRIGGER.cmd`는 공통 이벤트를 기본으로 두 서버에 동시에 보낸다.

지원 명령과 상태 제약은 `TEST-COMMANDS.md`를 참고한다.

## 개발 명령

```powershell
npm.cmd ci
npm.cmd run build
npm.cmd run dev
```

개발 모드에서도 두 프로세스를 서로 다른 포트로 실행한다.

```powershell
$env:IVI_VARIANT="a"; $env:IVI_MOCK_PORT="4174"; npm.cmd run dev
$env:IVI_VARIANT="b"; $env:IVI_MOCK_PORT="4175"; npm.cmd run dev
```

이 앱은 정책을 평가하거나 차량 기능을 제어하지 않는다. 현재 활성 RC카 Runtime/HW
구현과도 분리된 IVI 화면 검증 자산이다.
