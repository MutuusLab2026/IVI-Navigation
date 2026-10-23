# IVI RC카 자동 연결·배너 업데이트 — 2026-10-14

> 이 문서는 2026-10-14 업데이트 이력이다. 현재 전달본의 A/B 두 서버 실행은
> `RUN-A-PC.cmd`와 `RUN-B-PC.cmd`를 사용한다. 아래의 단일 `RUN-PC.cmd` 실행은
> 당시 기준이다.

이 패키지는 기존 IVI 앱에 덮어쓰는 업데이트입니다. 전체 앱이 아닙니다.
검증 기준은 `ivi-app-mock-trigger-3d-2026-10-14` 전달본입니다.
UI, 지도, SVG, dist, node_modules, .env.local은 포함하거나 변경하지 않습니다.

## 적용

1. 기존 IVI 실행 터미널에서 Ctrl+C로 서버를 종료합니다.
2. 기존 앱의 RUN-PC.cmd와 server/mock-server.mjs를 복사해 백업합니다.
3. ZIP을 풀고 RUN-PC.cmd, server 폴더, scripts 폴더를 기존 앱의
   RUN-PC.cmd가 있는 위치에 복사합니다. 같은 이름의 파일은 덮어씁니다.
   server/scripts 폴더 전체를 삭제하거나 교체하지 말고 내용만 병합합니다.
4. 기존 앱 폴더에서 RUN-PC.cmd를 실행하고 http://127.0.0.1:4174를 엽니다.
   npm 재설치와 build는 필요하지 않습니다(기존 실행 가능 전달본 기준).

복사 후 위치:

```text
기존 IVI 앱/
├─ RUN-PC.cmd                         덮어쓰기
├─ server/
│  ├─ mock-server.mjs                 덮어쓰기
│  └─ rc-event-stream.mjs             추가
└─ scripts/
   └─ check-rc-link.mjs               추가
```

## 동작

IVI 서버가 http://192.168.219.100:8080/ivi/events로 먼저 연결합니다.
PC IP 등록이나 TCP 4174 외부 접근 허용은 필요하지 않습니다.
RC카와 PC는 같은 네트워크에 있어야 합니다. Jetson에는 2026-10-14 배포한
SSE 지원 HTTP 서버가 필요합니다(현재 Demo Jetson에는 배포 완료).

- Web 상품 정책(policy) → RC카 LED 종료 → 초기 홈에서 offer 자동 표시
- Web Kill(kill) → RC카 LED 종료 → 주행 화면에서 notification 자동 표시
- fault/reset은 IVI 배너를 보내지 않습니다.
- 주행 시작은 `TRIGGER.cmd start`(시나리오 1)/`start-ab`(시나리오 2), 초기화는
  `TRIGGER.cmd reset`입니다.
- 연결이 끊기면 2초마다 자동 재연결합니다. 연결이 없던 동안의 이벤트는 재생하지 않습니다.
- 여러 PC의 IVI가 연결되어 있으면 모두 이벤트를 받습니다.

화면이 조건에 맞지 않으면 `[RC LINK] rejected` 로그가 표시됩니다.
LED 종료는 Jetson의 공유 시작 시각과 현재 펌웨어의 13초 동작 길이로 계산합니다.
실제 ECU의 동작 완료 ACK를 받는 방식은 아닙니다.

## 연결 확인

앱 폴더의 PowerShell에서:

```powershell
node .\scripts\check-rc-link.mjs
```

`connected: true`면 연결 정상입니다. 실행 중인 앱은
http://127.0.0.1:4174/health의 rcLink.connected로도 확인할 수 있습니다.

Jetson 주소가 바뀌면 실행 전 다음 환경변수를 설정합니다. PC 주소가 바뀔 때는
설정 변경이 필요하지 않습니다. 이 앱은 Jetson IP를 자동 검색하지 않습니다.

```powershell
$env:IVI_RC_EVENTS_URL = "http://<Jetson-IP>:8080/ivi/events"
.\RUN-PC.cmd
```

기존 IVI 서버가 백그라운드에 남아 있으면 종료한 뒤 하나만 실행하세요.
이 업데이트는 SDK 통합 버전에 적용하지 않습니다. 더 오래된 전달본은 서버의
상태/타이밍 계약이 다를 수 있으므로 위 검증 기준 버전과 구분해야 합니다.
