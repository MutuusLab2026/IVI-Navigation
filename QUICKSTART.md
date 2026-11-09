# IVI 빠른 실행

Node.js와 npm이 준비된 PC에서 최초 한 번 `npm.cmd ci`를 실행합니다. 기존 `.env.local` 지도 설정은 유지합니다. 내장 3D 도로는 지도 키 없이 동작합니다.

## Web 연동

```powershell
.\RUN.cmd
```

서버 준비 후 http://127.0.0.1:4176 을 브라우저로 엽니다. 일반 정책 Flag ON과 A/B 등록·활성화는 Web에서 조작합니다. 체험권 활성화 확인 뒤 5초 후 자동 출발합니다. A/B 등록 성공 시 9화면 초기 상태, 정책 활성화 시 9대 주행입니다. 수동 트리거는 사용하지 않습니다.

## IVI 단독 테스트

```powershell
.\RUN-TEST.cmd
```

다른 터미널에서 필요한 명령을 보냅니다.

```powershell
.\TRIGGER.cmd offer
.\TRIGGER.cmd kill
.\TRIGGER.cmd ab 60 40
.\TRIGGER.cmd reset
```

kill은 p1 주행 중에 사용합니다. 수락·활성화 확인은 화면에서 수행합니다. 모드 전환 전 기존 실행 창에서 Ctrl+C로 종료합니다. `--kiosk`는 키오스크, `--no-browser`는 서버만 실행합니다.

상세 이벤트·트리거·시연 경로는 [이벤트와 트리거 정리](docs/events-and-triggers.md)에 있습니다.
