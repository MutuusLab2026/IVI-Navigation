# IVI 단독 테스트 명령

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
