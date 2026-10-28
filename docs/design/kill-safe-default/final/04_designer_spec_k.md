# 04 Designer Spec K — Kill Switch 흐름 카드 (K3 최종)

- 작성: 2026-10-28, ivi-visual-designer (K 모드, Phase 4)
- 확정 방향: **K3 본판 + 상태줄** (사용자 선택). 근거·검수: `02_designer_directions_k.md` §4, `03_critic_review_k.md` 2차 PASS
- 우선 문서: `constraints-k.md` > `in-app-tokens.md` > `constraints.md` §2~§6
- 사용자 결정 반영: 정차 요청 문구 "임시" 포함 유지 · 적용 로딩 ~~2초~~ **5초(2026-10-28 사용자 변경)** · 완료 안내 4초 · report 무시 · Safe Default 주행 중 notification 재수신 불가 · **주행 길이는 기존 데모 그대로(endless ref·도로 순환 없음)**
- 범위: 시나리오 1 / p1 / 3D. A/B 슬롯(s01~s09)·p1 다른 흐름 무변경. 이 문서는 앱 소스를 수정하지 않는다.

## BLOCKERS
없음.

## 0. 최종 목업
| 파일 (`_workspace/ivi-banner-k/mockups/`) | 상태 | 비고 |
|---|---|---|
| `final-k3-notice-1920.png` | 정차 요청 (주행 중 배경 t02) | **재렌더**: 상태줄 28/500 흰 단일 크기, 상태 아이콘 박스 32 |
| `final-k3-applying-1920.png` | 적용 중 50% (정차 배경 t39) | 재렌더 |
| `final-k3-done-1920.png` | 적용 완료 (정차 배경 t39) | 재렌더 |
| `final-k3-flow.png` | 흐름 시트 ①~⑥ | 재렌더 |
| `k3-resumed-1920.png` (02) | 재개 | **참고용 합성**(카드 없음, 바뀐 것 없음). 최종 증명은 엔지니어 실캡처 `qa-k-resumed-1920.png` |

생성기: `k-card.html?d=k3f&s={notice|applying|done}&p=0..1`, `k-flow.html?d=k3f`. (02의 `d=k3`는 v2 기록용으로 그대로 둔다.)

02 대비 바뀐 것은 §6 "잔여 메모 처리" 세 가지뿐이다. 레이아웃·문구·색은 그대로.

---

## 1. 컴포넌트·DOM

새 컴포넌트 `app/KillFlowCard.tsx` (이름 제안). `FeatureProblemNotification`(SVG 이미지 카드)을 대체한다. `SafeDefaultNotification`은 수동 `destination-overview → safe-default` 경로용으로 **남긴다**(이 흐름에서는 쓰지 않음).

```tsx
<div className="hun-layer kill-flow-layer">               {/* --u, 폰트 스택 재사용 */}
  <section className="kill-flow-card [kill-flow-card--exit]"
           data-stage="request|applying|applied"
           role="status" aria-live="polite">
    <div className="kill-flow-card__main" key={stage}>    {/* stage 바뀌면 내용만 다시 마운트 → 200ms 페이드 */}
      <span className="kill-flow-card__icon">{BigIcon}</span>
      <div className="kill-flow-card__copy">
        <div className="kill-flow-card__title">{title}</div>
        <div className="kill-flow-card__body">{line1}<br />{line2}</div>
      </div>
    </div>
    <div className="kill-flow-card__row">
      {/* (삭제 2026-10-28) __fill 진행 채움 없음 */}
      <div className="kill-flow-card__row-content" key={stage}>
        <span className="kill-flow-card__row-icon">{RowIcon}</span>
        <span className="kill-flow-card__row-text">{label} · {status}</span>
      </div>
    </div>
  </section>
</div>
```

- **카드 `<section>`은 세 단계 동안 같은 React 요소로 유지**한다(조건부 렌더를 단계별로 나누지 말 것). 카드 틀은 다시 등장하지 않고 내용만 바뀐다.
- 렌더 조건: `scenario ∈ {feature-problem-notification, kill-applying, kill-applied}` 그리고 A/B 인스턴스가 아닐 것(`!/^s\d+$/.test(instance)`, 방어용).
- stage 매핑: `feature-problem-notification → request`, `kill-applying → applying`, `kill-applied → applied`.
- `exiting` = `transientExitScenario === "kill-applied"` (서버 `transient-exit` 이벤트, §4).

## 2. 치수 (1920 좌표, 코드에서는 `calc(n * var(--u))`)

| 요소 | 값 | 1920 실좌표 |
|---|---|---|
| 카드 | `position:absolute; right 18; bottom 145; width 744; height 272; box-sizing:border-box; overflow:hidden` | x 1158~1902, y 663~935 |
| 카드 테두리 | 1 solid `#444746`, 반경 18 | |
| 본판 `__main` | height 194, `display:flex; align-items:center; gap 30; padding 0 32 0 34` | y 664~858 |
| 큰 아이콘 `__icon` | 64×64, `flex:none`, `color: var(--stage)` | x 1193~1257 |
| 글자 영역 `__copy` | 폭 = 744-2-34-32-64-30 = **582**, `min-width:0` | x 1287~ |
| 제목 `__title` | 42 / 600 / line-height 48, `white-space:nowrap` | |
| 본문 `__body` | 28 / 500 / line-height 38, margin-top 6, 2줄 고정(`<br>`), `nowrap` | |
| 상태줄 `__row` | height 76(윗변 포함), `border-top:1 solid #444746`, 배경 `#16181A`, `position:relative; display:flex; align-items:center; padding 0 32 0 34` | y 858~934 |
| 상태줄 내용 `__row-content` | `position:relative; display:flex; align-items:center; gap 12`  | |
| 상태 아이콘 `__row-icon` | **박스 32×32**(방패 모양 높이 약 28), `flex:none` | x 1193~1225 |
| 상태 글자 `__row-text` | **28 / 500 / line-height 38, `#fff`, 한 크기**, `nowrap` | 가장 긴 줄 오른쪽 끝 x≈1790 |
| 스피너 `__spinner` (applying만, `__main` 안 맨 오른쪽) | 56×56, `flex:none; margin-left:auto`(본판 오른쪽 padding 32). SVG r25 선 6: 트랙 `#444746` 전체 원 + 호 1/4 `#007BE4` round cap. `rotate 360° 1s linear infinite` | x 1813~1869, y 733~789(본판 세로 중앙). 본문 오른쪽 끝 x 1706과 간격 107 — 겹침 없음(실측) |

가리지 않을 영역(목업 재확인): 상태바 y≤108, 좌측 버튼 x≤102, 경로 배너 x117~759·y136~394, ETA x123~767·y755~913, dock y≥951 — 모두 겹침 없음. 정차한 내 차(x≈1005~1140)와 18px 이상 떨어짐.

z-order: 기존 `FeatureProblemNotification`과 같은 자리(App의 hun 카드 레이어). 경로 배너·ETA보다 위, 상태바·dock보다 아래(기존 hun 카드와 동일).

## 3. 토큰

### 3-1. A1 공유 (값 그대로 복제, `.fd-std-card` 클래스는 재사용하지 않음 — A1 회귀 방지)
| 토큰 | 값 | 출처 |
|---|---|---|
| 카드 면 | `#1F2123` 불투명 | A1 `.fd-std-card`, 경로 배너 |
| 테두리·구분선 | 1px `#444746` | A1 |
| 반경 | 18 | A1 |
| 앵커 | right 18 / bottom 145 | A1·B·p1 원본 공통 |
| 글자 | 42/600 · 28/500 흰 `#fff` (24/400 `#c7c7c7`는 이 카드에서 **쓰지 않음**) | A1 |
| 폰트 | `.hun-layer` 스택 `Roboto, "Noto Sans KR", "Noto Sans CJK KR", sans-serif` | |
| 주의색 | `#F2B33D` | A1 caution |
| 완료색 | `#5BBF6B` | A1 normal / ETA |
| 큰 경고 아이콘 | `WarningSolidIcon` 64 (`currentColor`, 구멍 `#1F2123`) | `HunIcons.tsx` |
| 등장·퇴장 | opacity 250 ms ease-out / 250 ms ease-in | A1 `fd-std-fade-in/out` (keyframe 재사용 가능) |
| 그림자·글로우·그라데이션·맥동 | 없음 | A1 |

### 3-2. K 전용
| 토큰 | 값 | 이유 |
|---|---|---|
| 폭 744 / 높이 272 | B v5 폭 + 상태줄 76 | 본문 2줄·상태줄 한 줄이 들어가는 최소 폭(curator §6 계산) |
| 상태줄 면 `#16181A` | `#1F2123`보다 한 단계 어두움 | 본판(말)과 상태줄(시스템 상태) 분리. `#01080F`는 경로 배너 "다음 안내" 의미라 금지 |
| 적용 중색 `#007BE4` | 셸 파랑(경로 화살표) 단일 | 적용 중 큰 아이콘 + 스피너 호. `#0762C7` 쓰지 않음 |
| 무채색 상태 아이콘 `#E1E3E1` | ETA 닫기 아이콘 색 | 상태 아이콘은 강조색을 쓰지 않음 |
| 단계 내용 페이드 | opacity 0→1, 200 ms ease-out | 카드 틀은 유지, 내용만 교체 |
| 진행 | 무한 스피너 1 회전/s (2026-10-28 사용자 변경: 진행 채움 → 스피너) | 서버 전이까지 계속 회전 |

빨강 사용 안 함(충돌 임박 경고와 혼동 방지).

### 3-3. 아이콘 (모두 인라인 SVG, 외부 라이선스 없음)
| 쓰임 | 컴포넌트 | 재사용 여부 | 크기 | 색 / 구멍 |
|---|---|---|---|---|
| 정차 요청 큰 아이콘 | `WarningSolidIcon` | **재사용** | 64 | `#F2B33D` / `#1F2123` |
| 적용 중 큰 아이콘 | `ShieldPowerSolidIcon` | **신규** | 64 | `#007BE4` / `#1F2123` |
| 완료 큰 아이콘 | `ShieldCheckSolidIcon` | **신규** | 64 | `#5BBF6B` / `#1F2123` |
| 상태줄 (정차 요청) | `ShieldPowerSolidIcon` | 신규(위와 같은 컴포넌트) | 32 | `#E1E3E1` / `#16181A` |
| 상태줄 (적용 중) | `ShieldPowerSolidIcon` | 〃 | 32 | `#E1E3E1` / `#16181A` (2026-10-28: 다른 단계와 같은 형태) |
| 상태줄 (완료) | `ShieldCheckSolidIcon` | 〃 | 32 | `#E1E3E1` / `#16181A` |

- 쓰지 않는 것: `CheckSolidIcon`(원+체크 — K3 완료는 방패 계열로 통일), `ShieldIcon`(선형), `ShieldCheckIcon`(B 민트 배지, Beginner Care 의미).
- 신규 두 아이콘은 구멍 색이 단계마다 달라서 **`cut` prop**(기본 `#1F2123`)을 받는다. 채움은 `currentColor`. 기존 `WarningSolidIcon`·`CheckSolidIcon`은 건드리지 않는다.
- SVG (viewBox 0 0 64 64, 목업 `k-card.html`과 동일):
  ```
  shield : M32 4 57 13V31C57 45 47 55 32 60 17 55 7 45 7 31V13Z            fill=currentColor
  power  : M24.5 24.5A11 11 0 1 0 39.5 24.5  stroke=cut sw=5(64) / 6(32) round, fill none
           M32 19V31                          stroke=cut 같은 굵기 round   (32 박스는 M32 18V31)
  check  : M21 32l8 8 15-16 (64) / M20 32l9 9 15-16 (32)  stroke=cut sw=6(64) / 7(32) round join round
  ```
  32 박스용 굵기는 `size="small"` prop으로 나누거나 굵기를 64 값으로 통일해도 된다(차이 1px, 눈으로 구분 불가). 상태 아이콘 **박스는 32**, 방패 모양 높이 ≈28.
- ~~(채움 삭제로 해당 없음)~~ 적용 중 상태 아이콘 구멍이 `#007BE4`라 진행 0~9%(약 180 ms) 동안 채움이 아이콘 밑을 지나기 전에는 구멍이 어두운 바닥 위 파랑으로 보인다. 짧아서 허용(목업 확인).

## 4. 단계별 상태 표

### 4-1. 내용
| stage | `--stage` | 큰 아이콘 64 | 제목 42/600 | 본문 28/500 (2줄) | 상태줄 아이콘 32 | 상태줄 28/500 흰 | 상태줄 면 |
|---|---|---|---|---|---|---|---|
| `request` | `#F2B33D` | WarningSolidIcon | 잠시 근처에 정차해 주세요 | 현재 Feature에 이상이 감지되어 / 기본 안전 동작으로 임시 수행 중입니다. | 방패+전원 `#E1E3E1` | Kill Switch · 정차 후 적용됩니다 | `#16181A` |
| `applying` | `#007BE4` | ShieldPowerSolidIcon | Kill Switch 적용 중 | 정차 상태를 잠시 유지해 주세요. / Safe Default로 전환하는 중입니다. | 방패+전원 `#E1E3E1` | Kill Switch · 적용 중 | `#16181A` (채움 없음). 본판 오른쪽에 스피너 |
| `applied` | `#5BBF6B` | ShieldCheckSolidIcon | Safe Default 전환 완료 | Kill Switch가 적용되어 / Safe Default로 전환되었습니다. | 방패+체크 `#E1E3E1` | Safe Default (2026-10-28: " · 잠시 후 같은 경로로 출발합니다" 삭제) | `#16181A` (채움 없음) |

- 문구는 위 글자 그대로(띄어쓰기·마침표 포함). 가운뎃점은 `U+00B7 ·` 앞뒤 공백 1칸. 상태줄은 끝에 마침표 없음, 본문은 마침표 있음.
- 정차 요청 단계에는 "Safe Default" 단어가 없다(규칙). "자동 정차 중", "기능 복구" 금지.
- 문구는 컴포넌트 상수 한 곳(예: `KILL_FLOW_COPY`)에 모아 수정 가능하게 둔다.

### 4-2. 모션
| 시점 | 대상 | 속성 | 길이 / easing | 비고 |
|---|---|---|---|---|
| `feature-problem-notification` 진입 | 카드 전체 | opacity 0→1 | 250 ms ease-out | 거리 카드가 떠 있었다면 그 카드는 기존 규칙대로 사라지고 K 카드가 등장(겹쳐 그리지 않음) |
| 정차 요청 유지(약 40초) | — | 변화 없음 | — | 맥동·점멸·재등장 0, 닫기 버튼 없음 |
| `kill-applying` 진입 | `__main`·`__row-content` | opacity 0→1 (key 교체) | 200 ms ease-out | 카드 틀·위치·크기 불변 |
| 〃 | `__spinner` | `transform: rotate(0→360°)` | **1 s linear infinite** | 서버 `kill-applied` 수신까지 계속 회전 |
| `kill-applied` 진입 | `__main`·`__row-content` | opacity 0→1 | 200 ms ease-out | 스피너는 `__main` 교체와 함께 사라짐 |
| `transient-exit`(kill-applied 3750 ms) | 카드 전체 | opacity 1→0 (`--exit`) | 250 ms ease-in | 서버 `exitBeforeMs = hunExitMs(250)` |
| `safe-default-driving` | — | 카드 없음 | — | |
| `reset` (어느 단계든) | 카드 | 즉시 언마운트 | 0 | 퇴장 애니메이션 없음 |

- 진행 동기화: 스피너는 시간 정보가 없어 동기화 불필요. 상태 전이(완료 카드)는 **서버 `kill-applied` 수신 시점**에만 일어난다. 서버가 상태 진입 시각(`stateSince`)을 SSE/`/health`로 주면 `animation-delay: -(now - stateSince)ms`로 맞추고, 없으면 `applying` 마운트 시점부터 0으로 그린다(SSE 재연결 시 0부터 다시 차도 허용).
- `prefers-reduced-motion: reduce`: 등장·퇴장·페이드 1 ms. 스피너는 **회전 유지**(점멸 아님), 2 s/회전으로 느리게.
- 점멸 0 Hz, 화면 효과(외곽 글로우·장면 강조) 없음.

## 5. 상태·타이밍 표 (constraints-k §3 확정본)

### 5-1. 흐름
| 상태 | 들어오는 조건 | 길이 | 카드 | 경로 배너 | ETA | Search 바 | 차량(Drive3D) |
|---|---|---|---|---|---|---|---|
| `driving` | 기존 | — | 없음(원본 거리·IC/JC 카드 기존대로) | 표시 | 표시 | 없음 | 주행 |
| `feature-problem-notification` | `notification` (from `drivingStates`, 기존 규칙) | 정차까지(관찰 약 38~40초) | `request` | 표시 | 표시 | 없음 | 주행 → `brakeFrom` 래치 → 6초 감속·갓길 → 정지 |
| `kill-applying` | 클라이언트 `POST /mock/action/notice-stopped` (from `feature-problem-notification`) — **완전 정지 프레임**에 1회 | **5000 ms** (서버 transient) | `applying` + 스피너 | 표시 | 표시(시간 계속 흐름) | 없음 | 정지 |
| `kill-applied` | 서버 transient 만료 `returnTo` | **4000 ms** (서버, 마지막 250 ms 퇴장) | `applied` | 표시 | 표시 | 없음 | 정지 |
| `safe-default-driving` | 서버 transient 만료 `returnTo` | reset까지 | 없음 | 표시 | 표시 | 없음 | 정차 지점에서 같은 경로로 재출발(재가속 6초 + 차로 복귀), 이후 일반 주행과 같은 화면 |

### 5-2. 구현 지점 (scout 통합 지도 권장안 채택, endless 제외)
| 항목 | 결정 |
|---|---|
| 서버 `transientRules` | `kill-applying` `{dismissAfterMs: killApplyingMs 5000, exitBeforeMs: 0, returnTo: "kill-applied"}`, `kill-applied` `{dismissAfterMs: killAppliedDisplayMs 4000, exitBeforeMs: hunExitMs 250, returnTo: "safe-default-driving"}` — 체인. 기존 `broadcast`→`clearTransientTimers`로 reset 시 자동 해제 |
| `scheduleTransientDismiss` | `kill-applying` 만료 시 `safeDefaultReceived = true`, `scenarioPhase = "kill-applied"`; `kill-applied` 만료 시 `scenarioPhase = "safe-default-driving"` |
| 진입 액션 | `touchActions`에 `/mock/action/notice-stopped` from `feature-problem-notification` → `kill-applying`. 처리 시 `clearDrivingSequenceTimers()`. 중복 POST는 409(멱등) |
| `kill` 규칙 | from에서 `feature-problem-notification` **제거** → `destination-overview`만. 수동 `safe-default` 8초 경로 유지(A/B 무변경) |
| `drivingStates` | 새 세 상태 **넣지 않음** (→ notification·distance-alert·icjc·playback-stopped 자동 409) |
| `reportReadyStates` | 변경 없음 (→ report 409) |
| `config/scenario-timing.json` | 키 추가만: `"killApplyingMs": 5000`, `"killAppliedDisplayMs": 4000`. 기존 값 불변 |
| `config/drive-3d.json` `stopOnNotice` | `killAfterStopSeconds: 2 → 0`(정지 프레임 = 로딩 시작), `resumeSeconds: 6` 추가. 다른 키 불변 |
| App `ScenarioState`·`scenarioStates` | 새 세 상태 추가(없으면 SSE에서 무시됨) |
| App `isDriving` | 새 세 상태 **포함** → 주행 셸·경로 배너·ETA 유지, Search 바·overview 셸 없음, Drive3D `paused=false` |
| `handleStoppedForNotice` | `/mock/trigger kill` → `POST /mock/action/notice-stopped` |
| Drive3D `resumeRequested` | 새 prop, ref로 보관(**effect deps에 넣지 않음**). 값 `scenario === "safe-default-driving"`(방어: 정차 래치 후 kill 흐름 3상태가 아니면 재개). 재가속 램프 + 시간 이동은 scout §2-2 스케치대로 |
| 주행 끝 처리 | **변경 없음**(사용자 결정). `endless` ref·클램프 해제·도로 순환 추가하지 않음. 30분 재생 끝에서 차가 서면 클라이언트가 `playback-stopped`를 보내지만 서버가 409로 거부 → **destination 전이 없음**, Safe Default 상태 유지. 새 destination 전이를 만들지 않는다 |

### 5-3. 이벤트 허용/무시
| 이벤트 | `feature-problem-notification` | `kill-applying` | `kill-applied` | `safe-default-driving` |
|---|---|---|---|---|
| `notification` | 기존대로 허용(같은 상태 재방송, 카드 재등장 없어야 함) | 409 무시 | 409 무시 | **409 무시**(정차 요청 흐름 재시작 금지) |
| `report` | 409 무시 | 409 무시 | 409 무시 | 409 무시 |
| `kill` | 409 무시(규칙에서 제거) | 409 | 409 | 409 |
| `distance-alert` | 409 | 409 | 409 | 409 (원본 거리 카드 안 뜸 = 의도) |
| `icjc-progress`, `playback-stopped`, destination 계열 | 409 | 409 | 409 | 409 |
| `notice-stopped` | 허용 → `kill-applying` | 409 | 409 | 409 |
| `reset` | 허용 → `default`, 카드 즉시 제거, 타이머 잔류 없음 | 〃 | 〃 | 〃 |
| SSE 재연결 | 현재 상태 즉시 수신 | 스피너 회전, 전이는 서버 시각 | 완료 카드, 남은 시간은 서버 타이머 | 카드 없음 |

`notification`이 `feature-problem-notification`에서 재수신될 때: 같은 상태 broadcast라도 카드 `<section>`이 다시 마운트되지 않게(등장 애니메이션 재생 금지) 한다.

## 6. 2차 검수 잔여 메모 처리 (확정)
| 메모 | 결정 |
|---|---|
| 방패 상태 아이콘이 목업에서 22~24px로 작음 | 상태 아이콘 **박스 32**, 방패 모양 높이 ≈28로 확정. 큰 아이콘은 64 그대로. `final-k3-*` 재렌더 |
| 재개 프레임이 합성 | 재개 상태에는 **카드가 없다**. 02 합성 `k3-resumed-1920.png`는 참고용. 실제 증명은 엔지니어 QA 캡처(§7 Q6)로 하고 K8은 그때 판정 |
| 상태줄 24 회색 vs 28 흰색 | **28/500 흰색 한 크기로 확정**(세 단계 모두). "정차 후 적용됩니다"가 본문과 같은 위계로 읽혀 적용 전 신호가 분명해진다. 줄 오른쪽 끝 최장 x≈1790 < 1870 확인. 이 카드에서 24/400 `#c7c7c7`는 쓰지 않는다 |
| "임시" 문구 | 사용자 결정대로 유지 |

## 7. 수용 기준 (엔지니어 QA)

### 7-1. 체크리스트
- [ ] 세 단계 카드가 x 1158~1902, y 663~935(±2)에 같은 rect로 그려진다. 단계 전환 때 카드가 다시 등장하지 않는다.
- [ ] 문구가 §4-1과 글자 단위로 같다. 본문은 2줄, 넘침·말줄임 없음.
- [ ] 정지 프레임에서 즉시 `kill-applying`(정지 후 2초 지연 없음), 5.0 s 후 `kill-applied`, 4.0 s 후 `safe-default-driving`(`/health` 로그로 시각 확인, 허용 오차 ±150 ms).
- [ ] 적용 중 본판 오른쪽 스피너가 계속 회전하고 본문과 겹치지 않는다. 상태줄 채움 없음.
- [ ] 완료 카드는 서버 `kill-applied` 수신 때만 나타난다(클라이언트 애니메이션 종료로 바뀌지 않음).
- [ ] 정차 중·완료 중·재개 후 모두 경로 배너·ETA 표시, Search 바·overview 셸 없음.
- [ ] 재개 후 차가 갓길에서 차로 중앙으로 복귀하며 출발하고, 경로 리본이 다시 켜진다. 3D가 처음부터 다시 그려지지 않는다.
- [ ] §5-3 표의 409 항목 전부: 응답 409, 화면 불변. 특히 `safe-default-driving`에서 `notification`·`report`.
- [ ] 각 상태에서 `reset` → 카드 즉시 사라짐, 5초·4초 뒤에도 상태 불변(타이머 잔류 없음), 이어서 새 주행에서 정상 정차.
- [ ] 맥동·글로우·빨강 없음. reduced-motion에서 페이드 1 ms, 스피너 회전 유지.
- [ ] A/B 회귀: s01(A 2D)·s06(B 3D) caution/danger/normal·IC/JC 캡처가 이전 최종과 같다. 수동 `destination-overview → kill → safe-default` 8초 경로가 그대로 동작. p1 체험권 offer·활성화, 원본 거리 카드, IC/JC 원본, 정상 종료 report 흐름 그대로.
- [ ] `npm.cmd run build` 통과, 콘솔 오류 없음.

### 7-2. 캡처 목록 (`_workspace/ivi-banner-k/shots/`, 1920, p1 3D 실화면)
| # | 파일 | 시점 | 비교 대상 |
|---|---|---|---|
| Q1 | `qa-k-notice-drive-1920.png` | notification 후 2초(주행 중) | `final-k3-notice-1920.png` |
| Q2 | `qa-k-notice-stopping-1920.png` | 감속·갓길 이동 중 | 카드 불변 확인 |
| Q3 | `qa-k-applying-1920.png` | `kill-applying` 진입 약 1초 (+ `qa-k-applying-3s-1920.png` 3초) | 스피너 회전 확인. `final-k3-applying-1920.png`는 변경 전 목업(채움) — 실캡처가 기준 |
| Q4 | `qa-k-applied-1920.png` | `kill-applied` 진입 약 1초 | `final-k3-done-1920.png` |
| Q5 | `qa-k-applied-exit-1920.png` (선택) | 3.8~3.9 s 퇴장 중 | opacity 감소 |
| Q6 | `qa-k-resumed-1920.png` | `safe-default-driving` 진입 +8초(재가속 끝) | `base/p1-driving-after-icjc-1920.png`과 같은 요소 구성(배너·ETA·리본·차로 중앙, 카드·Search 바 없음) |
| Q7 | `qa-k-resumed-notification-1920.png` | Q6 상태에서 `notification` 보낸 뒤 2초 | Q6와 같음(카드 없음) + 응답 409 로그 |
| Q8 | `qa-k-reset-1920.png` | `kill-applying` 중 reset 후 3초 | 초기 화면 |
| Q9 | `qa-k-flow.png` | Q1·Q3·Q4·Q6 이어붙인 시트 | `final-k3-flow.png` |
| R1~ | `qa-ab-{a,b}-{caution,danger,normal}-1920.png` | A/B 회귀 | 기존 최종 캡처 |

빠른 재현: `?from=60`으로 시작하면 notification 후 3+6초에 정지한다(scout §1).

## 변경 기록
- 2026-10-28 사용자 변경(구현 후): 적용 중 하단 진행 채움 삭제 → 본판 오른쪽 무한 스피너(56, 선 6, `#444746` 트랙 + `#007BE4` 1/4 호, 1 s/회전), 적용 중 상태줄 아이콘을 다른 단계와 같은 `#E1E3E1`/`#16181A`로, 적용 시간 2초 → **5초**(`killApplyingMs` 5000), 완료 상태줄 문구 "Safe Default"만. 완료 4초 후 자동 재출발은 그대로. `final-k3-applying`·`final-k3-done`·`final-k3-flow` 목업은 변경 전 그림이며 최신 기준은 `shots/qa-k-applying-1920.png`·`qa-k-applying-3s-1920.png`·`qa-k-applied-1920.png`·`qa-k-flow.png`.
- 2026-10-28 초판(Phase 4). 02 K3 v2 대비 변경: 상태줄 글자 28/500 흰 한 크기(24 회색 보조 폐지), 상태 아이콘 박스 32(방패 높이 ≈28), 재개 프레임은 참고용 지정·QA 캡처로 증명. 목업 `final-k3-{notice,applying,done}-1920.png`, `final-k3-flow.png` 재렌더(`k-card.html`·`k-flow.html`에 `d=k3f` 추가). 주행 끝 처리는 사용자 결정대로 기존 데모 그대로(endless 없음).
