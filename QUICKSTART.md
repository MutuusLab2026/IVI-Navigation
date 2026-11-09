# IVI Direct Trigger 빠른 실행 — Dispatcher + 10 화면

이 전달본은 Vehicle Runtime, OpenFeature 없이 IVI UI와 시나리오를 직접 Trigger로
확인하는 독립 Mock이다. `trigger-dispatcher`가 Web의 ratio를 받아 화면 인스턴스로
나누며, 선택적으로 dispatcher 안의 Unleash Node SDK가 Variant를 평가할 수 있다.

- 기능제어·Kill Switch: 화면 1대(`p1`, 3D, `4200`)
- A/B Test: 화면 9대(`4201`~`4209`). 모두 2D로 시작하고, 활성화 시 A는 2D 주행,
  B는 3D로 전환 후 주행

## 준비

- Windows 10/11
- Node.js 20 이상과 npm
- Google 지도 화면이나 3D 실패 시 폴백을 사용할 때만 Google Maps JavaScript API
  Key와 Map ID가 필요하다. 정상 3D 가상 도로는 Google 지도/키/인터넷 없이 동작한다.

일반 공유본은 실제 API Key를 제외한다. `.env.local`이 없는 별도 복사본은 최초 실행 시
빈 파일을 자동 생성하며, 지도가 필요하면 다음 값을 입력한다.

```dotenv
VITE_GOOGLE_MAPS_API_KEY=
VITE_GOOGLE_MAP_ID=
VITE_GOOGLE_MAP_ID_3D=
```

`dist/`가 포함된 전달본은 npm 설치 없이 바로 실행할 수 있다. 소스나 `config/`,
`.env.local`을 바꾼 경우에는 `npm.cmd run build`를 다시 실행한다.

## 시연 순서

- **기능제어·Kill Switch(시나리오 1)**: `RUN.cmd`를 실행한다. dispatcher와
  기능제어 화면(`p1`, 3D, `http://127.0.0.1:4200`)만 뜬다. 브라우저에서
  `http://127.0.0.1:4176`을 열면 `p1` 1대가 전체 화면으로 보인다.
- **체험권 적용 후 자동 주행**: 체험권 적용 완료 카드에서 `확인`을 누르면 3초 뒤 `p1`이 스스로 주행을 시작한다(`TRIGGER.cmd start`가 필요 없다). 3초 안에 정책 해제나 `reset`이 오면 주행을 시작하지 않는다.
- **시나리오 1 종료 후**: `.\TRIGGER.cmd reset`으로 초기화한다. `p1`이 `report`·
  `driving`·알림 상태이면 다음 `start`/`b`가 `409`로 거부된다.
- **A/B Test**: `RUN.cmd`를 종료하고 `RUN-AB.cmd`를 실행한다. dispatcher와
  A/B 9대가 뜬다. 브라우저에서 `http://127.0.0.1:4176`을 열면 3×3로 한 화면에 보인다.
  Web에서 정책을 활성화하면 `a`는 A 5대(2D 주행), `b`는 B 4대(3D 전환 후 주행)에
  전달된다. 활성화 전에는 9대 모두 2D 초기 화면이다.

## 가장 빠른 실행

1. ZIP을 원하는 폴더에 압축 해제한다.
2. 시나리오 1은 `RUN.cmd`, A/B는 `RUN-AB.cmd`를 실행한다.
3. 브라우저에서 `http://127.0.0.1:4176`을 연다.
   - 시나리오 1: `p1` 1대 전체 화면
   - A/B: 9대 3×3
4. 세 번째 터미널에서 Trigger를 보낸다.

```powershell
.\TRIGGER.cmd start        # 시나리오 1: 기능제어 화면(p1) 주행 시작
.\TRIGGER.cmd start-ab     # 시나리오 2: A/B 9대 동시 주행 시작
.\TRIGGER.cmd offer        # 기능제어 화면(p1)에 체험권 제안
.\TRIGGER.cmd reset        # 전체 초기 화면
```

앱 종료는 launcher 터미널에서 `Ctrl+C`를 누른다.

## 포트와 화면

| 구분 | 포트 | 역할 |
| --- | --- | --- |
| A entry | `4174` | Web의 `a` 요청을 A 그룹으로 fan-out |
| B entry | `4175` | Web의 `b` 요청을 B 그룹으로 fan-out, `offer`/`notification`은 `p1`로 |
| control | `4176` | CLI용. `start`, `reset`, 개별 인스턴스 지정 |
| 기능제어 `p1` | `4200` | 3D. 시나리오 1 전용 |
| A/B A 5대 | `4201`~`4205` | A, 초기 2D → 주행 2D |
| A/B B 4대 | `4206`~`4209` | B, 초기 2D → 활성화 시 3D 주행 |

화면 배치는 `config/topology.json` 하나로 정한다.

```json
{
  "primary": { "id": "p1", "port": 4200, "variant": "b", "view": "3d" },
  "basePort": 4201,
  "slots": ["a", "b", "a", "b", "a", "b", "a", "b", "a"]
}
```

- A/B 화면은 모두 2D로 시작한다. `start`를 받으면 `a`는 2D 주행, `b`는 3D 전환 후
  주행한다. `reset`은 다시 2D로 돌린다.
- 5:4면 A는 `4201`~`4205`, B는 `4206`~`4209`다. A가 7,8,9,4,5 위치를 먼저 채우고 B가 6,1,2,3을 채운다.
- 다른 비율로 바꾸려면 `slots`만 수정하고 다시 실행한다. Web 요청은 그대로다.
- 비율의 기준은 `slots`다. Web은 정책의 `variants[].weight`를 `ab`의 `ratio`로 보낸다.
- SDK를 끈 기본 모드에서는 `ratio`만 사용한다. Web이 `flag`를 보내고 dispatcher의
  SDK가 준비되면 Unleash Variant 평가 결과를 쓰며, 실패 시 같은 `ratio`로 폴백한다.
- 9대를 띄우려면 `dist/`가 필요하다. 없으면 `npm.cmd run build`를 먼저 실행한다.
- `4173`(Vite preview)과 `4180`(Dashboard)은 피해서 `4200`~`4209`을 쓴다.

## Unleash SDK 모드 (선택)

`.env.local.example`을 복사해 `.env.local`에 `IVI_UNLEASH_MODE=server`와
`IVI_UNLEASH_URL`, `IVI_UNLEASH_CLIENT_TOKEN`을 넣는다. 서버 없이 확인할 때는
`IVI_UNLEASH_MODE=bootstrap`을 쓴다. 토큰은 출력하거나 커밋하지 않는다.

```powershell
npm.cmd run test:unleash
.\RUN-AB.cmd
curl.exe http://127.0.0.1:4176/health
```

`/health`의 `capabilities`에 `ab-flag`, `unleash.ready`가 `true`로 보이면 준비된
것이다. Web A/B 정책을 활성화하면 `assignment.source=sdk`와 화면별 배정을 확인할 수
있다. 폴백 사유와 전체 환경 변수는 `README.md`, `TEST-COMMANDS.md`에 정리되어 있다.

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
있다. Operation Web은 지금처럼 A entry(`4174`)에 `a`, B entry(`4175`)에 `b`를 보낸다.
dispatcher가 A 5대, B 4대에 나눠 보낸다. 활성화 전에는 9대 모두 2D이고, `b`를 받은
B 4대만 3D로 전환된다. Web 연동 주소와 예제 코드는 `README.md`의
`Web 연동 — A/B 시작`을 참고한다.

공통 이벤트(`reset`, `offer`, `driving`, `notification`, `destination`, `kill`,
`report` 등)는 dispatcher가 현재 시나리오에 참여 중인 화면으로 보낸다. `reset`은
실행 중인 화면을 모두 초기화한다.

지원 명령과 상태 제약은 `TEST-COMMANDS.md`를 참고한다.

## 개발 명령

```powershell
npm.cmd ci
npm.cmd run build
npm.cmd run dev
```

`dev`는 한 인스턴스를 직접 띄울 때만 쓴다. 9대 실행은 production build와
`RUN-AB.cmd`를 사용한다.

```powershell
$env:IVI_INSTANCE="p1"; npm.cmd run dev
$env:IVI_INSTANCE="s01"; npm.cmd run dev
$env:IVI_INSTANCE="s06"; npm.cmd run dev
```

이 앱은 정책을 평가하거나 차량 기능을 제어하지 않는다. 현재 활성 RC카 Runtime/HW
구현과도 분리된 IVI 화면 검증 자산이다.
