# Direct Trigger 버전 실행 및 Trigger

## PC

### 터미널 1 — 앱 실행

```powershell
cd ivi/apps/direct-trigger
.\RUN-PC.cmd
```

`dist/`가 있으면 production build로, 없으면 개발 서버(`npm.cmd run dev`)로 실행된다.
소스나 `.env.local`/`config/`를 바꾼 뒤에는 `npm.cmd run build`를 다시 하거나
`npm.cmd run dev`로 직접 실행한다. 종료는 터미널 1에서 `Ctrl+C`.

### 3D 주행 화면 확인

```powershell
.\TRIGGER.cmd reset     # 초기 화면 (지도는 목적지 위치)
.\TRIGGER.cmd driving   # 3D 주행 화면, 8초 안전거리 카드(11초 위험), 23.5초 IC/JC 안내, 25.5초 차로 변경, 32.5초 진출로 진입, notification이 올 때까지 진출로 직진(30분 뒤 목적지)
.\TRIGGER.cmd destination
```

### A/B 비교 화면

실제 시연에서는 Operation Web이 A/B 정책 활성화 때 `POST http://<IVI 서버 IP>:4174/mock/trigger`
`{"event":"ab"}`를 보낸다(README `Web 연동`). 아래는 Web 없이 같은 동작을 수동으로 보내는 방법이다.

```powershell
.\TRIGGER.cmd reset
.\TRIGGER.cmd ab        # 초기 화면 또는 Kill 정차 뒤(Safe Default 안내, 목적지 화면)에서 허용. 화면 전체를 A(왼쪽, 2D)·B(오른쪽, 3D)로 나눠 처음부터 주행 시작
```

`ab` 이후 흐름은 일반 주행과 같다(안전거리 카드, IC·JC, notification → 정차 → 자동 kill → report).
`reset` 또는 `driving`을 보내면 일반 단일 화면으로 돌아간다.

### 터미널 2 — 화면 Trigger

```powershell
cd ivi/apps/direct-trigger

npm.cmd run trigger -- reset
npm.cmd run trigger -- offer
npm.cmd run trigger -- offer-manual
# 두 명령 모두 제안 화면만 표시하며 이후 단계는 화면 Touch로 진행

npm.cmd run trigger -- driving
npm.cmd run trigger -- ab
# ab는 초기 화면 또는 Kill 정차 뒤(Safe Default 안내, 목적지 화면)에서 허용, A(2D)/B(3D) 분할 화면으로 처음부터 주행 시작
# driving은 현재 화면과 관계없이 바로 주행 화면으로 전환
npm.cmd run trigger -- distance-alert
npm.cmd run trigger -- icjc
npm.cmd run trigger -- notification
npm.cmd run trigger -- destination
npm.cmd run trigger -- kill
# Kill 알림이 사라진 뒤 실행
npm.cmd run trigger -- report
```

## Jetson — PC에서 접속·실행·Trigger 전송

현재 Direct Trigger 배포 경로는 Jetson의 `/home/user/ivi-app-mock`이다. 아래 명령은
모두 PC PowerShell에서 실행한다.

### PC 터미널 1 — Jetson Production Server 실행

Jetson에 SSH로 접속한다.

```powershell
ssh user@192.168.219.100
```

접속된 Jetson 터미널에서 Production Server를 실행한다.

```bash
cd /home/user/ivi-app-mock
node server/mock-server.mjs
```

아래 로그가 나오면 정상이다.

```text
[IVI MOCK] production server
[IVI MOCK] http://0.0.0.0:4174
[IVI MOCK] screen: http://127.0.0.1:4174
[IVI MOCK] trigger from network: POST http://<Jetson IP>:4174/mock/trigger
[IVI MOCK] mode=direct-trigger
```

Operation Web은 마지막 줄 위의 `trigger from network` 주소로 `{"event":"ab"}`를 보낸다.

### PC 터미널 2 — Jetson 디스플레이에 Kiosk 실행

새 PC PowerShell에서 Jetson에 직접 접속한다.

```powershell
ssh user@192.168.219.100
```

접속된 Jetson 터미널에서 `DISPLAY=:1` Electron Kiosk를 실행한다.

```bash
env DISPLAY=:1 \
  XAUTHORITY=/run/user/1000/gdm/Xauthority \
  XDG_RUNTIME_DIR=/run/user/1000 \
  /home/user/ivi-kiosk-runtime/node_modules/.bin/electron \
  /home/user/ivi-app-mock/kiosk/electron-main.cjs
```

Jetson 화면에 IVI 앱이 전체 화면으로 표시되면 정상이다. 서버와 Kiosk는 각 터미널에서
`Ctrl+C`로 종료한다. Kiosk는 SSH 접속 후 Jetson 셸에서 직접 실행해야 해당 터미널의
`Ctrl+C`가 Electron에 정상 전달된다.

### PC 터미널 3 — Jetson 앱에 Trigger 전송

새 PC PowerShell에서 전달본의 Direct Trigger 폴더로 이동한다.

```powershell
cd ivi/apps/direct-trigger

.\scripts\send-ivi-command.ps1 reset
.\scripts\send-ivi-command.ps1 offer
.\scripts\send-ivi-command.ps1 offer-manual
.\scripts\send-ivi-command.ps1 driving
.\scripts\send-ivi-command.ps1 ab
.\scripts\send-ivi-command.ps1 distance-alert
.\scripts\send-ivi-command.ps1 icjc
.\scripts\send-ivi-command.ps1 notification
.\scripts\send-ivi-command.ps1 destination
.\scripts\send-ivi-command.ps1 kill
.\scripts\send-ivi-command.ps1 report
```

권장 전체 순서는 다음과 같다.

```text
터미널 1 Server 실행 → 터미널 2 Kiosk 실행 → 터미널 3 reset
→ offer → 1회 체험하기 Touch → 적용 중 2초 → 확인 Touch → (활성화 화면에서) driving
→ 자동 전방 안전거리 카드(8초, 11초 위험) → 자동 IC·JC(23.5초, 차로 변경 25.5초)·진출로 진입(32.5초) → 계속 직진
→ notification(Web Kill 후 RC카 자동 또는 수동 Trigger) → 3초 뒤 정차(3D 유지) → 정차 2초 뒤 자동 kill → report
```

로컬 Server에 PowerShell로 직접 보낼 때는 `-Local`을 붙인다.

```powershell
.\scripts\send-ivi-command.ps1 offer -Local
```

이 버전은 Vehicle Runtime, OpenFeature, Unleash SDK 및 Policy Mock을 실행하거나
호출하지 않는다.
