# IVI 이벤트와 트리거 정리

기준: 2026-11-09 수정. 커밋 직전의 공통 전달 방식을 참고해 RUN 하나로 Web·수동 입력을 통합했다.

## 화면과 실행

| 구분 | 포트 |
| --- | --- |
| Dispatcher·브라우저 보기 | 4176 |
| 기능 제어·Kill Switch p1 | 4200 |
| A/B 테스트 s01~s09 | 4201~4209 |

RUN.cmd 하나가 p1과 A/B 서버를 함께 준비한다. 4176에는 p1 한 화면 또는 A/B 9화면만 표시한다.

| 실행 | 명령 | 외부 입력 |
| --- | --- | --- |
| Web·수동 공통 | RUN.cmd | POST :4176/mock/trigger |

실행 시 소스를 빌드하고 모든 서버를 준비한다. 브라우저는 자동으로 열지 않으며 사용자가 http://127.0.0.1:4176 을 직접 연다. 기존 RUN 창이 있으면 Ctrl+C로 종료한 뒤 다시 실행한다.

Web이 없거나 연결되지 않아도 수동 트리거를 바로 사용할 수 있다. 별도 모드 선택이나 Web 연결 검사·수동 입력 차단은 없다. Web과 수동 요청은 같은 /mock/trigger 경로를 공유한다.

## 이벤트 서버가 받는 외부 event 값

| Event | 의미 | 전달 대상 | 사용 경로 |
| --- | --- | --- | --- |
| offer | 체험권 제안. A/B 표시 중이면 초기화 후 p1 복귀 | 4200 | Web·수동 공통 |
| kill | 기능 이상 정차 요청부터 기존 Kill 흐름 시작 | 4200 | Web·수동 공통 |
| ab-prepare | 전체 초기화 후 9화면을 모두 2D 초기 상태로 표시. 주행 없음 | 전체 초기화·9화면 표시 | 수동 시험(웹은 보내지 않음) |
| ab | 전체 초기화 후 요청 비율로 9대 배정·주행. 선택 필드 flag(AB.…)가 있으면 Unleash SDK가 Variant를 평가하고 못 하면 같은 비율로 폴백 | 4201~4209 | Web·수동 공통 |
| deactivate | 정책 끄기. 상태별로 다르게 받는다(아래 "정책 끄기"). active: 해제 배너, 주행 전 카드(offer·적용 중·확인): 닫고 기본 화면, 주행 중: 주행·기능은 그대로 두고 "이번 주행까지만 적용" 안내를 몇 초만 띄움 | 4200 | Web |
| feature | Feature 하나 켜기·끄기(featureId, enabled). 화면 상태와 무관 | 4200 | Web |
| reset | 전체 초기화·출발 예약 취소·p1 초기 화면 표시 | 실행 중인 10개 화면 | Web·수동 공통 |

ab Body: {"event":"ab","ratio":{"a":60,"b":40}}. 각 비율은 0~100, 합은 100이어야 한다. A 대수는 round(9 × A / 100), B는 나머지다. 50:50→5:4, 60:40→5:4, 70:30→6:3. 지정 instance·variant는 외부 명령에서 받지 않는다.

kill은 목적지 화면에서 Safe Default로 바로 진입하던 구 명령과 의미가 다르다. dispatcher가 내부 notification으로 전달해 p1 정차 요청부터 시작한다. 주행 상태가 아니면 거절하고 정차·적용 단계를 건너뛰지 않는다.

## 트리거 이벤트를 보내는 명령과 요청

Web 연동 여부와 관계없이 먼저 RUN.cmd 하나만 실행한다.

| Trigger | 보내는 이벤트 또는 요청 | 대상 |
| --- | --- | --- |
| TRIGGER.cmd offer | {"event":"offer"} | 4176 → 4200 |
| TRIGGER.cmd kill | {"event":"kill"} | 4176 → 4200 |
| TRIGGER.cmd ab 60 40 | {"event":"ab","ratio":{"a":60,"b":40}} | 4176 → 4201~4209 |
| TRIGGER.cmd reset | {"event":"reset"} | 4176 → 전체 |
| npm.cmd run trigger -- 명령 | 위 TRIGGER.cmd와 동일 | 공통 /mock/trigger |
| scripts/send-ivi-command.ps1 -Command offer | offer | 공통 /mock/trigger |
| scripts/send-ivi-command.ps1 -Command ab -A 60 -B 40 | ab + 비율 | 공통 /mock/trigger |
| Web A/B 등록 성공 | {"event":"ab-preload"} (`ab-preload` capability가 있을 때만. `ab-prepare`는 수동 시험용으로 남아 있음) | 보이는 화면은 그대로, 9화면은 뷰어가 보이지 않게 미리 띄워 둠 |
| Web A/B 정책 활성화 | {"event":"ab","ratio":{"a":...,"b":...},"flag":"AB.…"} (flag는 ab-flag capability가 있을 때만) | 9대 배정·주행 |
| Web 일반 정책 Flag ON·Kill 요청 | offer·kill. RC 연결 시 완료 SSE 사용 | 4200 |
| Web Feature별 켜기·끄기 | {"event":"feature","featureId":"FEAT-00022","enabled":false} | 4176 → 4200 |
| Web Kill Switch 요청 | {"event":"kill","featureId":"FEAT-00022","featureName":"…"} (두 필드는 선택) | 4176 → 4200 |
| POST :4176/mock/trigger | Web·수동 공통 외부 이벤트 | Dispatcher가 대상 결정 |
| /mock/action/* | 별도 event Body 없음 | 해당 화면 내부 UI 동작 |

사용자용 테스트 명령은 offer·kill·ab·reset 네 개다. start·start-ab·notification·offer-manual·driving·distance-alert·icjc·destination·report·수동 deactivate·개별 대상 지정은 사용자용 테스트 명령에서 제거했다. RUN-AB.cmd와 이전 실행 별칭도 제거했다.

## Web 연동 기준

A/B의 현재 Web 버튼은 ‘등록하기’와 ‘정책 활성화’다. 등록 화면 진입이나 입력 중에는 IVI를 바꾸지 않고, 등록 성공 시에만 `ab-preload`를 보내 9화면을 보이지 않게 미리 준비한다(운영자 확정 2026-11-16). 활성화 시 기존 정책 비율을 전송해 9화면으로 바꾸고 A/B를 배정하며 주행을 시작한다. `ab-prepare`는 9화면을 보이게 대기시키는 수동 시험용이다. A/B 비활성화에는 이번 작업에서 새 IVI 동작을 추가하지 않았다.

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

1. RUN.cmd → 빌드·서버 준비 → 브라우저에서 4176을 직접 열어 p1 확인.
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
2. Web A/B 등록 성공 → ab-preload → 9화면만 처음 상태로 돌려 두고 뷰어가 보이지 않게 미리 띄워 둔다(보이는 화면은 그대로).
3. Web 정책 활성화 → ab + 설정 비율(+ Unleash가 없으면 정책 요약). 미리 띄워 둔 9화면이 다시 로드하지 않고 바로 보이고 주행이 시작된다.
4. A=2D·B=3D 배정 → 9대 동시 주행.
5. Web 데모 초기화 → 전체 초기화·p1 표시.

Web 없이도 같은 RUN.cmd 뒤 TRIGGER.cmd ab 60 40으로 준비·배정·주행을 한 번에 확인한다. Web 정책 생성이나 Unleash SDK 평가를 검증한 것으로 보지 않는다.

## 상태 확인과 검증

GET :4176/health의 displayMode·instances로 확인한다. mode=auto는 공통 실행을 뜻하며 실제 Web 연결 검사의 결과가 아니다.

- npm.cmd run build
- npm.cmd run test:integration

## RC 중계 (기능제어, 2026-11-10)

RC가 연결되면 기능제어(시나리오 1)의 모든 이벤트가 RC를 거쳐 오고, 연결되지 않으면 Web이 4176으로 직접 보낸다. A/B Test는 RC를 쓰지 않는다.
dispatcher는 RC의 SSE(`IVI_RC_EVENTS_URL`, 기본 `http://192.168.219.100:8080/ivi/events`)에서 받은 이벤트를 공개 명령으로 바꿔 같은 처리 함수로 보낸다.

| RC가 SSE로 보내는 이벤트 | dispatcher 명령 | LED | 도착 시점 | 추가 필드 |
| --- | --- | --- | --- | --- |
| offer | offer | O | LED 연출 후 약 20초 | 없음 |
| notification | kill | O | 약 20초 | featureId, featureName |
| deactivate | deactivate | X | 즉시. 대기 중인 offer는 RC가 취소 | policyName |
| feature | feature | X | 즉시 | featureId, enabled |

- 이벤트별로 허용된 추가 필드만 넘기고(나머지는 버림) 값의 형식 검증은 `parseTriggerBody`가 한다. 잘못된 값은 p1에 전달되지 않는다.
- 알 수 없는 이벤트(`fault`, `reset`, `policy` 등)는 무시한다.
- `deactivate`는 목적지·리포트처럼 이미 정차한 화면과 Kill 흐름 중에는 받지 않거나 무시한다(아래 "정책 끄기" 표). 받지 않는 상태에서는 409로 거절되고 로그에 `[RC LINK] delivery failed: INVALID_STATE`가 남는다.
- 테스트: `npm.cmd run test:rc`(6개).

## 정책 끄기(deactivate)의 상태별 동작 (2026-11-11)

웹이 정책 Flag를 끄면 p1에 `deactivate`(선택 필드 `policyName`)가 간다. p1 화면 상태에 따라 아래처럼 받는다.

| p1 상태 | 동작 |
| --- | --- |
| `active`(체험권 적용 중 카드, 활성화 직후 5초 정차) | 해제 안내(`deactivated`): 적용 완료 카드와 같은 모양의 가운데 큰 카드(위쪽 원형 전원 아이콘, 제목 `Beginner Care Pass가 해제되었어요`, `이번 주행부터 아래 기능이 적용되지 않아요.`, 그 시점에 켜져 있던 기능 줄(조작하지 않는 창이라 스위치 없음), 아래 가운데 `확인`)를 보인다. `확인`을 누르거나 `reset`이 와야 닫히고 기본 화면으로 돌아간다(`app/SuppliedScenarioArtwork.tsx`의 `PolicyOffArtwork`) |
| `offer`, `activation-applying`, `activation-confirmed`(주행 전 카드) | 카드를 닫고 기본 화면(`default`)으로. 진행 중이던 적용·자동 출발 예약과 사용자가 끈 기능 선택도 지운다 |
| `driving`, `following-distance-alert`, `icjc-approach`, `safe-default-driving`(주행 중) | 주행과 기능은 그대로 두고 안내 배너를 띄운다. 서버 SSE `policy-end`(`{"show": true}`)와 `/health`의 `policyEnd: {pending, acknowledged}`로 알린다 |
| `destination-overview`, `safe-default`, `driving-report`(이미 정차) | 받기만 하고 바꾸지 않는다(`ignored: true`) |
| 그 밖(Kill 흐름 중 등) | 409 |

주행 중 안내(`app/PolicyEndNotice.tsx`):

- 문구(해요체): 제목 `Beginner Care Pass가 해제되었어요`, 본문 `이번 주행까지는 기능이 그대로 적용돼요.` / `다음 정차 이후부터는 적용되지 않아요.`
- 모양(주행 중 안내): Kill 카드와 같은 모양(어두운 카드 `#1f2123`, 얇은 테두리 `#444746`, 둥근 모서리, 왼쪽 위의 전원 방패 아이콘(Kill 카드와 같은 계열, 회색, 그 아래는 비워 둠), 부드러운 나타남)에 글자를 크게(제목 46px, 본문 36px, 제목과 본문이 같은 왼쪽 선) 한 카드를 화면 위쪽 오른쪽 끝에 붙여 길 안내 카드·도로·아래쪽 카드를 가리지 않는다. 터치 대상이 아니고 확인 버튼이 없다(2026-11-11). 정차 중 안내는 위 표처럼 적용 완료 카드와 같은 큰 카드다.
- 서버가 `IVI_POLICY_END_NOTICE_MS`(기본 10000) 뒤에 안내를 거둔다(`policy-end` `show:false`). 주행·기능은 그대로이고, 종료 예정 표시(`/health`의 `policyEnd.pending`)는 정차할 때까지 남아 있다. 같은 정책 끄기가 또 와도 안내를 다시 띄우지 않는다. `POST /mock/action/policy-end-confirm`은 남아 있어(수동 시험용) 안내를 바로 거둘 수 있고, 거둘 안내가 없으면 409다.
- 안내가 떠 있는 동안이나 거둔 뒤에 정책이 다시 켜져 `offer`가 오면(주행 중에는 원래 409) 안내와 종료 예정 표시를 거두고 그대로 진행한다(`policyEnd: "withdrawn"`). 종료 예정 표시가 없을 때의 `offer`는 지금까지처럼 409다.
- 정차해 기본 화면·목적지·리포트 등 주행이 끝나는 상태로 가거나 `reset`이 오면 안내와 종료 예정 표시가 사라진다. Kill 흐름에 들어가도 표시는 유지된다.
- 새로 연결한 화면(SSE)도 현재 안내 상태를 받는다.
- 테스트: `test/policy-end.test.mjs`(12개)와 `test/policy-end-auto.test.mjs`(주행 중 안내가 저절로 거두어지는 것), `npm.cmd run test:features`에 포함.

## A/B 시작·종료: Unleash를 따르는 방식 (2026-11-11)

Unleash(SDK)를 쓸 수 있으면 A/B의 켜짐·꺼짐·대상 그룹·적용 기간은 Unleash가 정하고 IVI(dispatcher)가 그 상태를 따라간다. 이벤트는 "지금 시작" 신호일 뿐이다.

| 상황 | 동작 |
| --- | --- |
| 웹 정책 등록 | `ab-preload`: 9화면만 처음 상태로 돌리고 뷰어가 숨긴 채 로드해 둔다. 보이는 화면(`displayMode`)은 바꾸지 않고, 이미 9화면이 보이는 중이면(A/B 모드) 아무것도 하지 않는다. `/health`의 `abPrepared`가 true가 된다(reset·offer가 끈다). 수동 시험용 `ab-prepare`는 전체를 초기화한 뒤 9화면을 모두 2D 초기 상태로 보이게 대기시킨다(주행 없음, `displayMode`는 `ab`) |
| 웹 `정책 활성화` | Unleash에서 Flag를 켠 뒤 `ab`(비율, `flag`, 정책 요약 `policy`)를 보낸다. 9화면 모드로 바뀌고(미리 띄워 둔 화면이면 다시 로드하지 않고 바로 보인다) 배정·주행이 시작된다. Flag를 감시하는 쪽이 같은 Flag·비율로 먼저 시작했으면(3초 안) 다시 시작하지 않는다 |
| 웹 `정책 비활성화`·삭제 (Unleash) | 웹은 Unleash의 Flag만 끈다(또는 지운다). dispatcher가 SDK로 1초마다 Flag를 보다가(`IVI_AB_WATCH_MS`) 꺼지거나 지워진 것을 알면 9화면을 처음 상태로 돌리고 뷰어를 단일 화면으로 되돌린다. SDK 동기화 때문에 끈 뒤 약 2~3초 걸린다 |
| Unleash 관리 화면에서 직접 끄기·켜기 | 위와 같다. 꺼지면 끝나고, **시작한 뒤에 새로** 켜진 A/B Flag는 Flag의 Variant 가중치로 비율을 정해 dispatcher가 스스로 시작한다. dispatcher를 켤 때 이미 켜져 있던 Flag는 자동으로 시작하지 않는다 |
| 적용 기간·대상 그룹 | `ab`를 받을 때 SDK가 평가한다. Flag는 켜져 있어도 화면의 사용자 정보가 대상 그룹이나 기간에 맞지 않으면 정책을 적용하지 않는다(모든 화면이 A, 2D) |
| 웹이 `ab`를 보냈는데 Flag가 꺼져 있음 | 시작하지 않고 9화면을 처음 상태로 둔다(`assignment.reason`: `flag-disabled`) |

Unleash를 쓸 수 없을 때(`IVI_UNLEASH_MODE=off`, 준비 전, Unleash에 없는 정책)는 dispatcher가 스스로 판단하고, 웹이 직접 알린다.

- `ab`의 선택 필드 `policy`: `{"conditions":[{"field":"ageGroup","operator":"IN","value":"20대"}],"validFrom":"YYYY-MM-DD","validTo":"YYYY-MM-DD"}`. 조건은 화면의 사용자 정보(`config/unleash-context.json`)와 비교한다(연산자 `IN`, `NOT_IN`, `NUM_EQ/LT/LTE/GT/GTE`). 기간은 한국 시간 날짜 기준이고 마지막 날을 포함한다. 맞지 않으면 모든 화면이 A다(`assignment.source: "local"`, `reason`: `segment-mismatch` 또는 `out-of-period`, `off: true`). 맞으면 비율대로 배정한다. `policy`가 없으면 예전처럼 비율만 쓴다(`source: "ratio"`).
- `{"event":"ab-stop"}`: 9화면을 처음 상태로 돌리고 뷰어를 단일 화면으로 되돌린다(p1은 건드리지 않는다). 웹이 Unleash 없이 동작할 때 정책을 끄거나 지우면 이것을 보낸다.
- `/health`: `capabilities`에 `ab-policy`, `ab-stop`, `ab-follow`, `ab-preload`가 추가됐고, `abSession`(`flag`, `source`, `ratio`)으로 돌고 있는 A/B를 알 수 있다.
- 웹: Unleash로 동작하면 Flag를 보내고 비활성화·삭제 때는 아무것도 보내지 않는다. Unleash 없이(Mock) 동작하면 Flag 없이 `ab`와 `policy`를 보내고, 끌 때 `ab-stop`을 보낸다.
- 뷰어(`GET /`): 기능제어 화면(p1)용 `wall`과 9화면용 `abwall`을 따로 두고 보이는 쪽만 바꾼다. iframe을 다시 만들지 않아서 `abPrepared`로 미리 띄워 둔 9화면은 활성화 때 로드 없이 바로 보인다. 9화면이 아직 로드되지 않았으면 로드가 끝날 때까지(최대 5초) 기능제어 화면을 계속 보여 준다.
- 테스트: `test/ab-follow.test.mjs`(14개), `npm.cmd run test:unleash`에 포함.
