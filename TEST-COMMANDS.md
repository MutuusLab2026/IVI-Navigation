# Direct Trigger 실행 및 Trigger — Dispatcher + 10 화면

## PC

### 시나리오 1 — 기능제어 1대

```powershell
cd ivi/apps/direct-trigger
.\RUN.cmd
```

dispatcher(`4174`/`4175`/`4176`)와 기능제어 화면(`p1`, 3D, `http://127.0.0.1:4200`)가
실행된다. 시작 로그:

```text
[IVI] profile=single ...
[IVI] dispatcher entries: a=4174 b=4175 control=4176
[IVI] p1 b/3d http://127.0.0.1:4200 started PRIMARY
[dispatcher] [DISPATCH] entry=a listening=http://0.0.0.0:4174
[p1] [IVI MOCK] instance=p1 variant=B view=3d event=start
[p1] [IVI MOCK] screen: http://127.0.0.1:4200
```

브라우저에서 `http://127.0.0.1:4176`을 열면 `p1` 1대가 전체 화면으로 보인다.

### A/B — 9대

```powershell
.\RUN-AB.cmd
```

dispatcher와 `s01`~`s09`이 실행된다. 기본 배치는 A 5대(`4201`~`4205`),
B 4대(`4206`~`4209`)다. **모두 2D로 시작한다.**

```text
[IVI] s01 a/2d->2d http://127.0.0.1:4201 started
...
[IVI] s06 b/2d->3d http://127.0.0.1:4206 started
...
[IVI] s08 b/2d->3d http://127.0.0.1:4208 started
```

브라우저에서 `http://127.0.0.1:4176`을 열면 실행 중인 화면만 자동으로 배치된다.
A/B 9대는 3×3 전체다.
`dist/`가 없으면 `npm.cmd run build`를 먼저 실행한다.

### Trigger

```powershell
.\TRIGGER.cmd start          # 시나리오 1: 기능제어 화면(p1) 주행 시작
.\TRIGGER.cmd start-ab       # 시나리오 2: A/B 9대 동시 주행 시작
.\TRIGGER.cmd offer          # 기능제어 화면(p1)에 체험권 제안
.\TRIGGER.cmd reset          # 전체 초기화 (미실행 화면은 건너뜀)
```

시나리오 이벤트:

```powershell
.\TRIGGER.cmd notification   # 기능제어 화면(p1) 알림
.\TRIGGER.cmd kill           # Kill Switch
.\TRIGGER.cmd report         # 주행 리포트
```

Web entry(`4174`/`4175`)는 Web이 직접 호출한다. CLI에서는 `start-ab`가 같은 경로를
사용한다. `a`/`b`는 화면 서버가 받는 이벤트가 아니고, dispatcher가 `start`로 변환한다.

### 상태 확인

```powershell
# dispatcher가 합친 기능제어 1대 + A/B 9대 상태
curl.exe http://127.0.0.1:4176/health

# 화면 한 대의 설정과 상태
curl.exe http://127.0.0.1:4200/runtime-config
curl.exe http://127.0.0.1:4201/runtime-config
curl.exe http://127.0.0.1:4206/runtime-config
```

`/runtime-config` 예 (A/B는 초기 2d, B는 start 후 3d):

```json
{"instance":"p1","variant":"b","view":"3d","port":4200,"acceptedEvent":"start"}
{"instance":"s01","variant":"a","view":"2d","port":4201,"acceptedEvent":"start"}
{"instance":"s06","variant":"b","view":"2d","port":4206,"acceptedEvent":"start"}
```

### Web 요청 직접 확인

```http
POST http://<IVI PC IP>:4174/mock/trigger
Content-Type: application/json

{"event":"a"}
```

```http
POST http://<IVI PC IP>:4175/mock/trigger
Content-Type: application/json

{"event":"b"}
```

- 성공: `200`, `delivered=5`(A), `delivered=4`(B), `failed=0`.
- A entry에 `b`, B entry에 `a`를 보내면 `409`.
- 일부 화면이 꺼져 있으면 `502`와 `results`에 실패 화면이 온다.
- `offer`/`notification`은 B entry(`4175`)로 보내면 기능제어 화면(`p1`, `4200`)에 전달된다.

### 동적 A/B 비율 — 제어 포트 4176

```http
POST http://<IVI PC IP>:4176/mock/trigger
Content-Type: application/json

{"event":"ab","ratio":{"a":70,"b":30}}
```

- dispatcher가 9대에 A 6대 / B 3대를 배정한다.
- A는 2D, B는 3D로 **동시에** 출발한다.
- 이미 주행 중이면 먼저 9대를 reset한 뒤 새 비율로 다시 출발한다.
- `ratio`는 퍼센트이며 합이 100이어야 한다.
- 50/50은 9대라 `5/4`, 70/30은 `6/3`, 0/100은 `0/9`로 배정된다.
- `a`/`b` entry는 구버전/fallback 경로다.

### Unleash SDK 배정 — 선택

기본값은 `off`이며 이때 위 `ratio` 동작과 결과가 같다. `.env.local`에 아래 값을 넣고
dispatcher를 다시 시작하면 Web이 보낸 `flag`를 실제 Unleash 정책으로 평가한다.
클라이언트 토큰은 화면·로그·보고서에 출력하지 않는다.

```dotenv
IVI_UNLEASH_MODE=server
IVI_UNLEASH_URL=http://localhost:4242/unleash/api/
IVI_UNLEASH_CLIENT_TOKEN=<client-token>
IVI_UNLEASH_APP_NAME=ivi-ccs-gateway
IVI_UNLEASH_REFRESH_MS=2000
IVI_UNLEASH_METRICS_MS=5000
IVI_UNLEASH_READY_TIMEOUT_MS=3000
IVI_UNLEASH_CONTEXT_FILE=config/unleash-context.json
```

서버가 없으면 `IVI_UNLEASH_MODE=bootstrap`으로 `config/unleash-bootstrap.json`을 쓴다.
`flag`는 `ab`에서만 허용되며 `AB.`로 시작하고 120자 이하여야 한다.

```powershell
npm.cmd run test:unleash
curl.exe http://127.0.0.1:4176/health
```

```http
POST http://<IVI PC IP>:4176/mock/trigger
Content-Type: application/json

{"event":"ab","ratio":{"a":50,"b":50},"flag":"AB.FEAT-99999.1"}
```

성공 응답은 기존 `ok`·`target`·`requested`·`delivered`·`results`를 유지하고
`assignment:{source:"sdk",flag,aCount,bCount,perScreen}`를 추가한다. `/health`는
`capabilities:["ab-flag"]`, 정제된 `unleash` 상태, `lastAbAssignment`를 포함한다.
SDK가 꺼졌거나 준비되지 않았거나 Flag/Segment/Variant를 평가할 수 없으면
`source:"ratio"`로 폴백하고 `reason`에 `sdk-off`, `sdk-not-ready`, `flag-missing`,
`stickiness-not-userid`, `variant-not-found`, `seed-search-failed`,
`context-not-matched`, `evaluation-error` 중 하나를 남긴다.

### 시나리오 1 → A/B 전환

1. `RUN.cmd`로 시나리오 1을 진행한다.
2. `.\TRIGGER.cmd reset`으로 기능제어 화면(`p1`)을 초기화한다.
3. `RUN.cmd`를 `Ctrl+C`로 종료한다.
4. `RUN-AB.cmd`를 실행한다.
5. Web에서 A/B 정책을 활성화한다. Web은 `ab` + ratio를 4176으로 보낸다.
   dispatcher가 비율에 따라 A/B를 배정하고 9대를 동시에 출발시킨다.
   (구버전은 `a`→4174, `b`→4175 fallback)

`RUN.cmd`에서는 A 그룹이 없으므로 `a`를 보내면 `502`다. 공통 이벤트는
`p1`에만 보낸다.

## Jetson — PC에서 접속·실행·Trigger 전송

현재 Direct Trigger 배포 경로는 Jetson의 `/home/user/ivi-app-mock`이다. 아래 명령은
모두 PC PowerShell에서 실행한다.

### Jetson에서 실행

```powershell
ssh user@192.168.219.100
```

```bash
cd /home/user/ivi-app-mock

# 시나리오 1: dispatcher + 기능제어 화면
node scripts/run-topology.mjs single

# A/B: dispatcher + 9대
node scripts/run-topology.mjs ab
```

`dist/`가 없으면 먼저 `npm.cmd run build`(Jetson에서는 `npm run build`)를 실행한다.
`config/topology.json`의 `slots`가 화면 수와 variant 배치를 정한다.

수동으로 한 대만 띄울 때:

```bash
# dispatcher
node server/trigger-dispatcher.mjs

# 기능제어 화면
IVI_INSTANCE=p1 IVI_MOCK_PORT=4200 IVI_INITIAL_VIEW=3d node server/mock-server.mjs
```

정상 로그:

```text
[IVI MOCK] instance=p1 variant=B view=3d event=start
[IVI MOCK] http://0.0.0.0:4200
[IVI MOCK] screen: http://127.0.0.1:4200
[IVI MOCK] trigger from network: POST http://<Jetson IP>:4200/mock/trigger {"event":"start"}
```

Operation Web은 `<Jetson IP>:4174`에 `{"event":"a"}`, `<Jetson IP>:4175`에
`{"event":"b"}`를 보낸다. dispatcher가 A/B 9대에 나눠 보낸다.

### Jetson 디스플레이에 Kiosk 실행

Kiosk는 `IVI_INSTANCE`로 해당 화면의 포트를 `config/topology.json`에서 찾는다.
9대를 각 디스플레이에 띄울 때는 디스플레이마다 인스턴스 ID를 다르게 준다.

```bash
# 기능제어 화면 (p1, 3D)
env DISPLAY=:1 \
  IVI_INSTANCE=p1 \
  XAUTHORITY=/run/user/1000/gdm/Xauthority \
  XDG_RUNTIME_DIR=/run/user/1000 \
  /home/user/ivi-kiosk-runtime/node_modules/.bin/electron \
  /home/user/ivi-app-mock/kiosk/electron-main.cjs
```

```bash
# A 화면 예시 (s01, 2D)
env DISPLAY=:2 \
  IVI_INSTANCE=s01 \
  XAUTHORITY=/run/user/1000/gdm/Xauthority \
  XDG_RUNTIME_DIR=/run/user/1000 \
  /home/user/ivi-kiosk-runtime/node_modules/.bin/electron \
  /home/user/ivi-app-mock/kiosk/electron-main.cjs
```

특정 URL을 강제하려면 `IVI_KIOSK_URL`을 사용한다.

```bash
IVI_KIOSK_URL=http://127.0.0.1:4200
```

서버와 Kiosk는 각 터미널에서 `Ctrl+C`로 종료한다. Kiosk는 SSH 접속 후 Jetson 셸에서
직접 실행해야 해당 터미널의 `Ctrl+C`가 Electron에 정상 전달된다.

### PC 터미널 — Jetson 앱에 Trigger 전송

```powershell
cd ivi/apps/direct-trigger

.\scripts\send-ivi-command.ps1 reset
.\scripts\send-ivi-command.ps1 offer
.\scripts\send-ivi-command.ps1 driving
.\scripts\send-ivi-command.ps1 a
.\scripts\send-ivi-command.ps1 b
.\scripts\send-ivi-command.ps1 ab
.\scripts\send-ivi-command.ps1 notification
.\scripts\send-ivi-command.ps1 start -Target a
.\scripts\send-ivi-command.ps1 start -Target all
```

- `a`/`b`/`ab`는 외부 entry(`4174`/`4175`)로 보낸다.
- `start`는 `-Target a|b|all`이 필요하다.
- 공통 이벤트는 기본(`-Target default`)으로 dispatcher의 기본 라우팅을 쓴다.
  `-Target a`/`-Target b`로 그룹을 지정한다.
- 포트를 바꿨다면 `-PortA`, `-PortB`, `-ControlPort`로 지정한다.

```powershell
.\scripts\send-ivi-command.ps1 notification -Target a
.\scripts\send-ivi-command.ps1 reset -PortA 5174 -PortB 5175 -ControlPort 5176
```

로컬 서버에 직접 보낼 때는 `-Local`을 붙인다.

```powershell
.\scripts\send-ivi-command.ps1 offer -Local
.\scripts\send-ivi-command.ps1 start -Target all -Local
```

권장 전체 순서:

```text
RUN → 4176 화면 → reset → offer → 1회 체험하기 Touch
→ 적용 중 2초 → 확인 Touch → driving
→ 자동 전방 안전거리 카드(8초, 11초 위험) → 자동 IC·JC(23.5초, 차로 변경 25.5초)·진출로 진입(32.5초) → 계속 직진
→ notification(Web Kill 후 RC카 자동 또는 수동 Trigger) → 3초 뒤 정차(3D 유지) → 정차 2초 뒤 자동 kill
→ Safe Default 8초 표시 → 목적지 화면으로 자동 복귀
→ report는 목적지 화면 복귀 후 필요할 때 직접 Trigger로 실행

→ reset → RUN-AB → 4201~4208 화면(모두 2D) → Web A/B 활성화
  (A 5대는 2D 주행, B 4대는 3D 전환 후 주행)
```

이 버전은 Vehicle Runtime, OpenFeature, Policy Mock을 실행하거나 호출하지 않는다.
Unleash SDK는 dispatcher에서 `IVI_UNLEASH_MODE=server|bootstrap`일 때만 사용하며,
기본값 `off`에서는 SDK를 만들지 않는다.
