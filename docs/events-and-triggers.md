# IVI 이벤트와 트리거 정리

기준: 2026-11-09 Web 연동·단독 테스트 분리 구현.

## 화면과 실행 모드

| 구분 | 포트 |
| --- | --- |
| Dispatcher·브라우저 보기 | 4176 |
| 기능 제어·Kill Switch p1 | 4200 |
| A/B 테스트 s01~s09 | 4201~4209 |

두 모드 모두 p1과 A/B 서버를 함께 준비하지만, 4176에는 p1 한 화면 또는 A/B 9화면만 표시한다.

| 모드 | 실행 명령 | 외부 입력 |
| --- | --- | --- |
| Web 연동 | RUN.cmd | POST :4176/mock/trigger |
| IVI 단독 테스트 | RUN-TEST.cmd | POST :4176/mock/test-trigger |

실행 시 소스를 빌드하고 모든 서버가 준비되면 Edge에서 4176을 연다. --kiosk는 키오스크, --no-browser는 서버만 실행한다. 모드 전환 전 기존 실행 창에서 Ctrl+C로 종료한다. 두 모드는 동시에 실행하지 않는다.

Web 모드는 테스트 입력 경로를, 단독 모드는 Web 입력 경로를 HTTP 403으로 거절한다. 단독 모드는 localhost에만 열고 RC SSE를 구독하지 않는다. 실행 경로 분리이며 인증을 대신하는 기능은 아니다.

## 이벤트 서버가 받는 외부 event 값

| Event | 의미 | 전달 대상 | 허용 모드 |
| --- | --- | --- | --- |
| offer | 체험권 제안. A/B 표시 중이면 초기화 후 p1 복귀 | 4200 | Web·단독 |
| kill | 기능 이상 정차 요청부터 기존 Kill 흐름 시작 | 4200 | Web·단독 |
| ab-prepare | 전체 초기화 후 9화면 초기 상태 표시. 주행 없음 | 전체 초기화·9화면 표시 | Web |
| ab | 전체 초기화 후 요청 비율로 9대 배정·주행 | 4201~4209 | Web·단독 |
| deactivate | 활성화된 체험권의 정책 해제 안내. active에서만 허용 | 4200 | Web |
| reset | 전체 초기화·출발 예약 취소·p1 초기 화면 표시 | 실행 중인 10개 화면 | Web·단독 |

ab Body: {"event":"ab","ratio":{"a":60,"b":40}}. 각 비율은 0~100, 합은 100이어야 한다. A 대수는 round(9 × A / 100), B는 나머지다. 50:50→5:4, 60:40→5:4, 70:30→6:3. 지정 instance·variant는 외부 명령에서 받지 않는다.

kill은 목적지 화면에서 Safe Default로 바로 진입하던 구 명령과 의미가 다르다. dispatcher가 내부 notification으로 전달해 p1 정차 요청부터 시작한다. 주행 상태가 아니면 거절하고 정차·적용 단계를 건너뛰지 않는다.

## 트리거 이벤트를 보내는 명령과 요청

단독 테스트는 먼저 RUN-TEST.cmd를 실행한다.

| Trigger | 보내는 이벤트 또는 요청 | 대상 |
| --- | --- | --- |
| TRIGGER.cmd offer | {"event":"offer"} | 4176 → 4200 |
| TRIGGER.cmd kill | {"event":"kill"} | 4176 → 4200 |
| TRIGGER.cmd ab 60 40 | {"event":"ab","ratio":{"a":60,"b":40}} | 4176 → 4201~4209 |
| TRIGGER.cmd reset | {"event":"reset"} | 4176 → 전체 |
| npm.cmd run trigger -- 명령 | 위 TRIGGER.cmd와 동일 | 단독 테스트 입력 경로 |
| scripts/send-ivi-command.ps1 -Command offer | offer | 단독 테스트 입력 경로 |
| scripts/send-ivi-command.ps1 -Command ab -A 60 -B 40 | ab + 비율 | 단독 테스트 입력 경로 |
| Web A/B 등록 성공 | {"event":"ab-prepare"} | 초기화 후 9화면 표시 |
| Web A/B 정책 활성화 | {"event":"ab","ratio":{"a":...,"b":...}} | 9대 배정·주행 |
| Web 일반 정책 Flag ON·Kill 요청 | offer·kill. RC 연결 시 완료 SSE 사용 | 4200 |
| POST :4176/mock/trigger | Web 모드의 외부 이벤트 | Dispatcher가 대상 결정 |
| POST :4176/mock/test-trigger | 단독 모드의 offer·kill·ab·reset | Dispatcher가 대상 결정 |
| /mock/action/* | 별도 event Body 없음 | 해당 화면 내부 UI 동작 |

사용자용 테스트 명령은 offer·kill·ab·reset 네 개다. start·start-ab·notification·offer-manual·driving·distance-alert·icjc·destination·report·수동 deactivate·개별 대상 지정은 사용자용 테스트 명령에서 제거했다. RUN-AB.cmd와 이전 실행 별칭도 제거했다.

## Web 연동 기준

A/B의 현재 Web 버튼은 ‘등록하기’와 ‘정책 활성화’다. 등록 화면 진입이나 입력 중에는 IVI를 바꾸지 않고, 등록 성공 시에만 ab-prepare를 보낸다. 활성화 시 기존 정책 비율을 전송한다. A/B 비활성화에는 이번 작업에서 새 IVI 동작을 추가하지 않았다.

일반 정책은 배포 승인 요청 자체가 아니라 배포 완료 후 정책 Flag ON에서 offer 전달 경로가 시작된다. 정책 Flag OFF는 기존 deactivate와 선택 policyName을 사용한다. Web 데모 초기화는 reset이다.

## 내부 이벤트와 UI 액션

화면 서버의 start·notification 등은 기존 화면 흐름을 위한 내부 처리다. 외부 테스트 명령과 구분한다. 기존 내부 목적지·리포트 처리와 UI 액션도 사용자용 명령 제거와 별개로 보존한다.

| 내부 동작 | 역할 |
| --- | --- |
| trial-accept | 수락 → 적용 중 |
| activation-confirm | 활성화 완료 확인 → active·5초 출발 예약 |
| notice-stopped | 화면에서 정차 완료 → kill-applying |
| open-navigation·icjc-progress·playback-stopped 등 | 기존 화면·내비게이션 동작 유지 |

Jetson의 기존 SSE 계약은 변경하지 않았다. Web 모드 dispatcher 하나가 구독해 offer는 그대로, legacy notification은 kill로 변환한다. 화면 서버에서 중복 구독하지 않는다. RC카 소스는 수정하지 않았다.

## 실제 시연 경로 기능 제어와 Kill Switch

1. RUN.cmd → 빌드·서버 준비·브라우저 p1 초기 화면.
2. Web 일반 정책 배포 완료 후 정책 Flag ON.
3. RC 연결: Jetson 완료 SSE offer. 미연결: Web 직접 offer.
4. IVI ‘1회 체험하기’ 터치 → 적용 중 → 기존 2초 뒤 활성화 완료 안내.
5. IVI 확인 터치 → active → 약 5초 뒤 자동 3D 주행. 별도 start 없음.
6. 기존 전방 안전거리·IC/JC 안내와 주행 유지.
7. Web Kill Switch 요청 → RC 완료 SSE 연동 또는 Web 직접 kill.
8. 정차 요청 안내 → 기존 화면 로직으로 정차 → notice-stopped.
9. Kill 적용 중 5초 → 적용 완료 4초 → safe-default-driving으로 같은 경로 주행 재개.
10. 일반 주행 유지. Web 데모 초기화 reset으로 종료.

Kill 후 목적지 화면·리포트로 자동 복귀하는 흐름이 아니다. 기존 p1 K 흐름을 유지한다. 예약 출발 전 reset·deactivate 또는 다른 상태 전환이 발생하면 예약을 취소한다.

## 실제 시연 경로 A/B 테스트

1. 같은 RUN.cmd를 계속 사용. RUN-AB나 재시작 불필요.
2. Web A/B 등록 성공 → ab-prepare → 전체 초기화 → 9개 2D 초기 화면.
3. Web 정책 활성화 → ab + 설정 비율.
4. A=2D·B=3D 배정 → 9대 동시 주행.
5. Web 데모 초기화 → 전체 초기화·p1 표시.

단독 테스트에서는 RUN-TEST.cmd 뒤 TRIGGER.cmd ab 60 40으로 준비·배정·주행을 한 번에 확인한다. Web 정책 생성이나 Unleash SDK 평가를 검증한 것으로 보지 않는다.

## 상태 확인과 검증

GET :4176/health의 mode·displayMode·instances로 확인한다.

- npm.cmd run build
- npm.cmd run test:integration
