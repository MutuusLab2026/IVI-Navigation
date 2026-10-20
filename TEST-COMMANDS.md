# Direct Trigger 버전 실행 및 Trigger — A/B 두 서버

## PC

### 터미널 1 — Variant A 서버

```powershell
cd ivi/apps/direct-trigger
.\RUN-A-PC.cmd
```

Variant A(2D)가 `http://127.0.0.1:4174`에서 실행된다. 시작 로그에
`variant=A view=2d event=a`가 표시된다.

### 터미널 2 — Variant B 서버

```powershell
cd ivi/apps/direct-trigger
.\RUN-B-PC.cmd
```

Variant B(3D)가 `http://127.0.0.1:4175`에서 실행된다. 시작 로그에
`variant=B view=3d event=b`가 표시된다.

`dist/`가 있으면 production build로, 없으면 개발 서버(`npm.cmd run dev`)로
실행된다. 소스나 `.env.local`/`config/`를 바꾼 뒤에는 `npm.cmd run build`를 다시
실행하거나 `npm.cmd run dev`로 직접 실행한다. 각 서버는 해당 터미널에서 `Ctrl+C`로
종료한다.

### 3D 주행 화면 확인

```powershell
.\TRIGGER.cmd reset     # 두 서버: 초기 화면
.\TRIGGER.cmd driving   # 두 서버: 3D/2D 주행 시작
.\TRIGGER.cmd destination
```

`driving` 이후 8초 안전거리 카드(11초 위험), 23.5초 IC/JC 안내, 25.5초 차로 변경,
32.5초 진출로 진입, notification이 올 때까지 진출로 직진(30분 뒤 목적지) 흐름이다.

### A/B 두 서버 화면

시나리오 1(기능제어·Kill Switch)은 B(4175, 3D)만 실행한다. 시나리오 1이 끝나면
B를 초기화한 뒤 A를 추가한다. `report`는 자동 전송되지 않아 보통
`destination-overview`에서 끝난다. B가 `report`·`driving`·알림 상태이면 `b`
이벤트가 `409`로 거부된다.

실제 시연에서는 Operation Web이 A/B 정책 활성화 때 두 주소로 각각 요청한다.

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

Web 없이 수동으로 확인할 때는 다음을 실행한다.

```powershell
.\TRIGGER.cmd reset b    # 시나리오 1 종료 후 B만 초기화
.\TRIGGER.cmd reset      # A를 실행한 뒤 두 서버를 함께 초기화
.\TRIGGER.cmd ab         # a→A 서버, b→B 서버 동시 전송
```

`ab`는 로컬 스크립트의 편의 명령이며 서버가 받는 이벤트가 아니다. 한쪽만 확인하려면
`.\TRIGGER.cmd a`, `.\TRIGGER.cmd b`를 사용한다.

`ab` 이후 흐름은 일반 주행과 같다(안전거리 카드, IC·JC, notification → 정차 → 자동
kill). `report`는 자동 전송되지 않아 필요할 때 직접 보낸다. 각 서버가 자기 화면의
자동 동작을 수행하므로, 공통 이벤트는 양쪽에 보내야 한다.

```powershell
.\TRIGGER.cmd notification   # 두 서버
.\TRIGGER.cmd kill           # 두 서버
.\TRIGGER.cmd report         # 두 서버
.\TRIGGER.cmd reset          # 두 서버를 초기 화면으로
```

### 터미널 3 — 화면 Trigger

```powershell
cd ivi/apps/direct-trigger

npm.cmd run trigger -- reset
npm.cmd run trigger -- offer
npm.cmd run trigger -- offer-manual
# 두 명령 모두 제안 화면만 표시하며 이후 단계는 화면 Touch로 진행

npm.cmd run trigger -- driving
npm.cmd run trigger -- a
npm.cmd run trigger -- b
npm.cmd run trigger -- ab
# a/b는 각 서버로만, ab는 a→A·b→B 동시 전송

npm.cmd run trigger -- distance-alert
npm.cmd run trigger -- icjc
npm.cmd run trigger -- notification
npm.cmd run trigger -- destination
npm.cmd run trigger -- kill
# Kill 알림이 사라진 뒤 실행
npm.cmd run trigger -- report

# 공통 이벤트를 한쪽 서버에만 보내 상태를 따로 확인할 때
npm.cmd run trigger -- reset a
npm.cmd run trigger -- reset b
```

## Jetson — PC에서 접속·실행·Trigger 전송

현재 Direct Trigger 배포 경로는 Jetson의 `/home/user/ivi-app-mock`이다. 아래 명령은
모두 PC PowerShell에서 실행한다.

### Jetson 터미널 1 — Variant A 서버

```powershell
ssh user@192.168.219.100
```

접속된 Jetson 터미널에서 실행한다.

```bash
cd /home/user/ivi-app-mock
IVI_VARIANT=a IVI_MOCK_PORT=4174 node server/mock-server.mjs
```

정상 로그:

```text
[IVI MOCK] production server
[IVI MOCK] variant=A view=2d event=a
[IVI MOCK] http://0.0.0.0:4174
[IVI MOCK] screen: http://127.0.0.1:4174
[IVI MOCK] trigger from network: POST http://<Jetson IP>:4174/mock/trigger {"event":"a"}
```

### Jetson 터미널 2 — Variant B 서버

새 SSH 세션에서 실행한다.

```bash
cd /home/user/ivi-app-mock
IVI_VARIANT=b IVI_MOCK_PORT=4175 node server/mock-server.mjs
```

정상 로그:

```text
[IVI MOCK] production server
[IVI MOCK] variant=B view=3d event=b
[IVI MOCK] http://0.0.0.0:4175
[IVI MOCK] screen: http://127.0.0.1:4175
[IVI MOCK] trigger from network: POST http://<Jetson IP>:4175/mock/trigger {"event":"b"}
```

Operation Web은 위 두 주소로 각각 `{"event":"a"}`, `{"event":"b"}`를 보낸다.

### Jetson 디스플레이에 Kiosk 실행

디스플레이가 두 개라면 각 디스플레이에 A/B Kiosk를 하나씩 띄운다. `IVI_VARIANT`에
맞춰 기본 URL이 4174/4175로 선택된다.

```bash
# Variant A Kiosk
env DISPLAY=:1 \
  IVI_VARIANT=a \
  XAUTHORITY=/run/user/1000/gdm/Xauthority \
  XDG_RUNTIME_DIR=/run/user/1000 \
  /home/user/ivi-kiosk-runtime/node_modules/.bin/electron \
  /home/user/ivi-app-mock/kiosk/electron-main.cjs
```

```bash
# Variant B Kiosk (두 번째 디스플레이 또는 별도 세션)
env DISPLAY=:2 \
  IVI_VARIANT=b \
  XAUTHORITY=/run/user/1000/gdm/Xauthority \
  XDG_RUNTIME_DIR=/run/user/1000 \
  /home/user/ivi-kiosk-runtime/node_modules/.bin/electron \
  /home/user/ivi-app-mock/kiosk/electron-main.cjs
```

특정 URL을 강제하려면 `IVI_KIOSK_URL`을 사용한다.

```bash
IVI_KIOSK_URL=http://127.0.0.1:4175
```

서버와 Kiosk는 각 터미널에서 `Ctrl+C`로 종료한다. Kiosk는 SSH 접속 후 Jetson 셸에서
직접 실행해야 해당 터미널의 `Ctrl+C`가 Electron에 정상 전달된다.

### PC 터미널 — Jetson 앱에 Trigger 전송

새 PC PowerShell에서 전달본의 Direct Trigger 폴더로 이동한다.

```powershell
cd ivi/apps/direct-trigger

.\scripts\send-ivi-command.ps1 reset
.\scripts\send-ivi-command.ps1 offer
.\scripts\send-ivi-command.ps1 offer-manual
.\scripts\send-ivi-command.ps1 driving
.\scripts\send-ivi-command.ps1 a
.\scripts\send-ivi-command.ps1 b
.\scripts\send-ivi-command.ps1 ab
.\scripts\send-ivi-command.ps1 distance-alert
.\scripts\send-ivi-command.ps1 icjc
.\scripts\send-ivi-command.ps1 notification
.\scripts\send-ivi-command.ps1 destination
.\scripts\send-ivi-command.ps1 kill
.\scripts\send-ivi-command.ps1 report
```

- `a`/`b`/`ab`는 각각 A만, B만, A+B를 시작한다.
- 공통 이벤트는 기본으로 두 서버에 모두 전송한다. 한쪽만 보내려면
  `-Target a` 또는 `-Target b`를 붙인다.
- 포트를 바꿨다면 `-PortA`, `-PortB`로 지정한다.

```powershell
.\scripts\send-ivi-command.ps1 notification -Target a
.\scripts\send-ivi-command.ps1 reset -PortA 5174 -PortB 5175
```

로컬 Server에 PowerShell로 직접 보낼 때는 `-Local`을 붙인다.

```powershell
.\scripts\send-ivi-command.ps1 offer -Local
.\scripts\send-ivi-command.ps1 ab -Local
```

시나리오 1은 B만 실행하고, 종료 후 `reset b` → A 실행 → `reset` → `ab` 순서로
A/B Test에 들어간다.

권장 전체 순서:

```text
A/B 서버 두 개 실행 → Kiosk 두 개 실행 → reset
→ offer → 1회 체험하기 Touch → 적용 중 2초 → 확인 Touch → (활성화 화면에서) driving
→ 자동 전방 안전거리 카드(8초, 11초 위험) → 자동 IC·JC(23.5초, 차로 변경 25.5초)·진출로 진입(32.5초) → 계속 직진
→ notification(Web Kill 후 RC카 자동 또는 수동 Trigger) → 3초 뒤 정차(3D 유지) → 정차 2초 뒤 자동 kill
→ Safe Default 8초 표시 → 목적지 화면으로 자동 복귀
→ report는 목적지 화면 복귀 후 필요할 때 직접 Trigger로 실행
```

이 버전은 Vehicle Runtime, OpenFeature, Unleash SDK 및 Policy Mock을 실행하거나
호출하지 않는다.
