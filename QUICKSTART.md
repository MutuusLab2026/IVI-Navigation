# IVI 실행과 수동 테스트

최초 한 번 `npm.cmd ci`로 의존성을 준비합니다. 기존 `.env.local` 지도 설정은 유지합니다.

## 공통 실행

```powershell
.\RUN.cmd
```

Web 연동 여부와 관계없이 이 명령 하나만 사용합니다. 서버가 준비되면 브라우저에서 http://127.0.0.1:4176 을 직접 엽니다. 브라우저는 자동으로 열지 않습니다.

Web이 실행되어 있으면 기존 정책 조작을 사용합니다. 일반 정책 Flag ON은 체험권 제안, A/B 등록 성공은 9화면 초기 상태, 정책 활성화는 비율 배정·주행입니다. 체험권 수락·활성화 확인 후 p1이 5초 뒤 자동 출발합니다.

## Web 없이 또는 수동 확인

같은 RUN.cmd를 켠 상태에서 다른 터미널에 명령을 입력합니다. 별도 실행 모드 선택이나 Web 연결 확인에 따른 수동 입력 차단은 없습니다.

```powershell
.\TRIGGER.cmd offer
.\TRIGGER.cmd kill
.\TRIGGER.cmd ab 60 40
.\TRIGGER.cmd reset
```

kill은 p1 주행 중에 보냅니다. offer 뒤 수락·활성화 확인은 화면에서 수행합니다. Web과 수동 트리거는 모두 4176의 `/mock/trigger`를 사용합니다.

기존 서버가 실행 중이면 해당 RUN 창에서 Ctrl+C로 종료한 뒤 RUN.cmd를 다시 실행해야 수정된 코드가 반영됩니다. `RUN-TEST.cmd`와 모드별 차단은 제거했습니다.

[이벤트·트리거와 시연 경로](docs/events-and-triggers.md)

## Unleash SDK로 A/B 배정 (선택)

시나리오 2(A/B)만 Unleash SDK로 평가할 수 있다. 켜는 법은 `README.md`의 "Unleash SDK로 A/B 배정"과 `UNLEASH-SDK.md`를 본다.

```powershell
npm.cmd run test:unleash
curl.exe http://127.0.0.1:4176/health
```

`/health`의 `capabilities`에 `ab-flag`가 있고 `unleash.ready`가 `true`이면 준비된 것이다. 기능제어(시나리오 1)는 Unleash를 쓰지 않는다.
