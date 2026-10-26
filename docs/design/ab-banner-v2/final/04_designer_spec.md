# 04 Designer Spec — B(3D, Beginner Care) 전방 안전거리 카드 + 화면 효과 (최종)

- 작성: 2026-10-26, ivi-visual-designer (Phase 4)
- 입력: `00_brief.md`(끝의 **사용자 결정 1~6** 우선), `02_designer_directions.md`, `03_critic_review.md`, `01_scout_integration_map.md`(E1~E8), `01_scout_resource_pack.md`
- 목업 소스: `mockups/src/gen-final.mjs` + `mockups/src/final.css`(+ 공용 `mock.css`). v4 카드: `mockups/src/orig-card.css`(main.css 원본 복사, 수정 금지) + `mockups/src/card-v4.css`(변경분). 이 문서의 수치는 생성기 상수(`FX`, `card()`, `scene()`)와 같다.
- 최종 목업(모두 직접 열어 확인함):
  - 단계 정지: `mockups/final-b-{caution|danger|normal}-{1920|640}.png`
  - 회복 플래시 비교(옵션, 기본 off): `mockups/final-b-normal-flash-1920.png`
  - v4 카드 비교: `mockups/compare-card-orig-v4.png`(왼쪽 원본 캡처 / 오른쪽 v4, 위험·주의·정상), 재현 검증 `mockups/compare-card-orig-repro.png`, 배지 배치 `mockups/compare-badge-{beside,replace}-1920.png`
  - 타임라인 스트립: `mockups/final-b-timeline.png`(0 / 1.5 / 3.2 / 6 / 9.5 / 10.1 / 11 s, 640 wall 칸 크기). 칸별 원본 `mockups/final-b-t{ms}-640.png`
  - **v5 카드 비교**: `mockups/compare-card-v4-v5.png`(왼쪽 v4 / 오른쪽 v5, 주의·위험·정상). 본문 크기 비교 `mockups/_check/v5-body-28-vs-30.png`, 라벨 확대 `mockups/_check/v5-label-zoom-danger.png`. v4 렌더·소스·스펙은 `mockups/_v4/`에 보존
- **v6 (현재)**: 앞차 시각화 = **L1 노면 쉐브론**(사용자 결정 12, §4.1~4.7). `mockups/final-b-{caution,danger,normal}-{1920,640}.png`는 L1 반영본으로 교체했다(= `mockups/lead/L1-final-*`). 타임라인 `mockups/lead/L1-final-timeline.png`. v5 정지 렌더는 `mockups/_v5/`에 보존. `final-b-t*-640.png`, `final-b-timeline.png`, `final-b-normal-flash-1920.png`는 v5 장면(기준선·브래킷) 그대로이며 카드·프레임 타이밍 참고용으로만 쓴다.
- v5 기준: **1920 단독 화면 우선**(사용자 결정 9). 640 렌더는 갱신만 했고 품질 판단은 이번 범위 밖.
- 앱 소스 수정·커밋·4201/4206 트리거 없음.

## BLOCKERS
- 없음. 구현 전에 확인할 가정은 §12.

---

## 0. 범위와 결정 요약

| 항목 | 결정 |
|---|---|
| **A (2D, s01~ 중 2D 시연)** | **현재 화면 그대로. 카드·효과 변경 없음.** 기준 화면은 `base/a-{caution,danger,normal}-1920.png`(현행 `FollowingDistanceDanger` + 2D 지도, 효과 없음). A 목업·스펙은 만들지 않는다. |
| **B (3D, A/B 슬롯의 3D 시연)** | **원본 카드 + 3가지 변경**(§3, v4) + D3 효과 세트 약화판(§5) |
| p1(기능제어, 3D) | 변경 없음. B 판정에서 반드시 제외(§9) |
| 기능 | 단계 판정(13/20 m, floor 표시), 12 s 타임라인, 트리거, 카드 앵커 right 18 / bottom 145 현행 그대로(**B 카드 폭만 680 → 744, v5 §3.7** — 왼쪽으로 자람) |
| B 카드 | 원본 `FollowingDistanceDanger` 카드(색·배치·아이콘·진행선·단계 톤) + ① **Beginner Care Pass** 배지(태그 줄 대체) ② 칩 거리 범위 삭제 ③ v5 타입·간격: 제목 42/600, 본문 28/500 `#d0d3d7`, 칩 42/600·높이 72, "앞차와 거리" 삭제, 주의 제목 "안전 거리 주의", 폭 744·높이 307(세 단계 동일) (§3.7, 사용자 결정 8·9) |
| B 효과 | 프레임 글로우·3D 주변 감광(D3 약화판) + **앞차 시각화 L1 노면 쉐브론**(§4.1, v6). 선행차 착색·간격 구간·목표 브래킷·노면 기준선·라벨은 **v6에서 삭제**(§4.7). 파동 호는 v5에서 삭제. 카드 halo는 v4에서 제거(카드 원본 글로우로 대체, §3.5). 프레임 글로우는 추가로 줄임 |
| **앞차** | 무채색, 주변 트래픽(0.82)보다 한 단계 진한 0.60, 카드 표시 중 불투명 1.0(§4.5, v6) |
| **떠 있는 거리 태그** | **제거(사용자 결정 6).** 거리 숫자는 카드에만 있다(§5.4) |
| 단계 강도 | 정상 0 / 주의 0.5 / 위험 1.0. 위험 1.0은 D3의 75 %(프레임 글로우는 α 50 %, 좌변 25 %) (§5.1) |
| 리듬 | 모든 위험 맥동 **0.8 Hz 하나**, 위상 원천 1개(§6.3). 기존 3D 띠 1.4 Hz도 **B에서만** 0.8 Hz로 바꾼다. 공용 `dangerPulseHz`(p1이 읽음)는 그대로 둔다(§4.6) |
| 회복 플래시 | **옵션, 기본 off**(§6.4). **사용자 확인 대기(U-1)**: `final-b-normal-flash-1920.png`를 보고 결정 |

---

## 1. 토큰

### 1.1 색
| 토큰 | hex | 용도 |
|---|---|---|
| `--fd-danger` | `#F0383A` (240,56,58) | 위험: 카드 강조, 칩, 숫자, 프레임 글로우, 쉐브론 채움(v6). 3D 띠(`drive-3d.json` `distanceStages.colors.danger` `#f0383a`)와 같은 값 |
| `--fd-caution` | `#F5A524` (245,165,36) | 주의 동일. **위에 놓는 글자·아이콘은 `#1A1A1A`** |
| `--fd-normal` | `#2FBF71` (47,191,113) | 회복 플래시(옵션)만. **v4 카드 정상 톤은 원본대로 `info` 파랑 `#3d7bf0`** |
| `--fd-care` | `#3DD6C0` | Beginner Care 배지 (경고 의미 없음) |
| 카드 색 | 원본 `.hun-card` 값 그대로(§3.2) | v4에서 `--fd-card` 등 별도 카드 토큰은 쓰지 않음 |
| `--fd-t1` / `--fd-t2` | `#FFFFFF` / `rgba(255,255,255,.74)` | 본문 / 보조 |
| `--fd-shade` | `rgb(14,16,24)` | 3D 주변 감광색 |
| 쉐브론 테 | `#FFFFFF`(주의·위험) / `#3D7BF0`(정상) | 노면 쉐브론 테 링(§4.1.2, v6) |

### 1.2 형태·그림자
- v4: 카드 형태·그림자는 원본 `.hun-card` 값(§3.2). B 전용 형태는 배지 pill(반경 15, 높이 30)과 칩 패딩(16/0)뿐이다(§3.3, §3.4).

### 1.3 폰트
- 카드: 원본 `.hun-layer` 폰트 스택 `Roboto, "Noto Sans KR", "Noto Sans CJK KR", sans-serif` 그대로(v4. 목업 렌더 기기와 원본 캡처 모두 Noto Sans KR로 그려짐). 배지도 같은 스택.
- (v6) 장면 글자가 없어져 **Pretendard는 쓰지 않는다**. v5 구현에서 넣은 `Pretendard-SemiBold.subset.woff2`·`OFL.txt`·`@font-face`는 제거한다(§4.7). 이전: 노면 기준선 라벨만 Pretendard 1.3.9 subset.

---

## 2. 레이어 / z-order (가리면 안 되는 영역 확인 포함)

| z | 요소 | 위치(코드) | 내용 |
|---|---|---|---|
| 3D 씬 내부 | 노면 쉐브론 메시 1개(v6, 최대 4칸) | `leadCarCue.ts` `createLeadCarCue`(Drive3DLayer 564에서 생성), `updateScene`(754)에서 갱신 | 띠(z 0.12) 위 z 0.14, renderOrder 3, draw call 1 |
| 3D 스프라이트 층 | 선행차 무채색(0.60) 스프라이트(E3). v6: 브래킷·라벨 DOM 없음 | `carsEl`, 트래픽 루프(`spriteFor` 803) | zIndex 기존대로 |
| 1 (추천 삽입점) | **화면 효과 레이어** `.fd-fx` (프레임 글로우 + 주변 감광) | `App.tsx:410` 직후 DOM, 지도 rect(y 108~951) `overflow:hidden`, `pointer-events:none` (scout §4) | 셸(z2)·ETA(z3)·경로 배너(z4)가 구조적으로 위에 그려진다 |
| 6 | `.fd-card-glow`(위험 맥동용, 카드 뒤 형제) + B 카드 | `.following-distance-danger`(`main.css:540-547`) 안 | glow는 카드 rect + blur 72, ETA(x≤766)와 겹치지 않음 |

- 확인(목업 1920·640 6장): 상태바(y0~108), dock(y951~), 좌측 버튼(x18~102), 경로 배너(x116~760, y135~395), ETA(x123~767, y754~914) **위에 그려지는 효과 없음**. 이 영역 주변 지도에 지나가는 색은 위험 단계 최대 α .16(좌변)·.35(상변)뿐이며 버튼·배너는 불투명이라 글자 대비 변화 없음(`final-b-danger-1920.png`, critic D3 지적 완화 확인).
- 카드 rect(**v5**): x 1158~1902, y 628~935(높이 307, 세 단계 동일). 상시 UI 확인: 하단 dock y 951(16 px 여유), 좌측 ETA 카드 x 123~767·경로 배너 x 116~760(카드와 391 px 이상 떨어짐), 상태바 y 0~108(무관). 3D: 자차 스프라이트 오른쪽 끝 x≈1028, 쉐브론 x≈900~1020(띠 안) → 카드와 겹치지 않는다(`final-b-*-1920.png` v6 확인). (v4: x 1222~1902, 높이 273/313)

---

## 3. B 카드 — 원본 카드 + 변경 (v4 사용자 결정 8, **v5 사용자 결정 9 = §3.7이 §3.2~3.4의 해당 값을 덮어씀**)

### 3.1 기준
- 기준은 **현행 앱 카드 그대로**다: 마크업 `IVI-Navigation/app/FollowingDistanceDanger.tsx:94-140`, 스타일 `app/styles/main.css:1147-1424`(`.hun-layer`, `.hun-card*`, `.hun-steps`, `.hun-step*`, keyframes `:1426-1474`). 실제 모습은 `base/b-{caution,danger,normal}-1920.png`.
- 목업은 이 CSS를 **그대로 복사**한 `mockups/src/orig-card.css`(수정 금지)를 쓰고, 변경분만 `mockups/src/card-v4.css`에 둔다. 재현 검증: 같은 생성기로 원본 카드를 그린 `mockups/compare-card-orig-repro.png`(왼쪽 base 캡처 / 오른쪽 목업 재현)에서 색·크기·위치·문구·아이콘·진행선이 일치한다(숫자·진행선 길이는 캡처 시각 차이).
- v1~v3의 B 카드 요소(3 px 단계색 외곽선, 상단 10 px 컬러 밴드, 상단 워시, 92 px 채움 아이콘 타일, 54 px 코칭 제목, 124 px 숫자, 연속 미터, 코칭 팁 바, 카드 halo, 아이콘·숫자 팝)는 **모두 폐기**했다.

### 3.2 원본에서 그대로 가져오는 값 (1920 기준, 코드는 `calc(n * var(--u))`)
| 항목 | 원본 값 (`main.css`) |
|---|---|
| 앵커 | `.hun-card--dock-right` right 18, bottom 145, width 680, `transform-origin: right bottom` (`:1212-1217`) |
| 카드 | 패딩 28/32/28, 반경 30, 테두리 1.5 `--accent-line`(α .6), 배경 `radial-gradient(120% 140% at 0% 0%, --accent-wash, transparent 62%)` + `linear-gradient(160deg, rgba(36,38,40,.97), rgba(22,23,25,.97))`, 그림자 `0 20 54 rgba(0,0,0,.5)` + `0 0 46 --accent-glow` (`:1160-1180`) |
| 톤 | `data-tone`: 정상 = `info`(기본 `#3d7bf0` 파랑), 주의 `#f5a524`, 위험 `#f0383a`. glow α .34/.36/.42, line/wash/soft α .6/.24/.2 (`:1161-1204`) |
| 헤드 | grid `auto 1fr auto`, 간격 24 (`:1237-1242`) |
| 아이콘 배지 | 88 원, 색 `--accent`, 배경 `--accent-soft`, inset 2 `--accent-line`, SVG 46(`WarningIcon` 외곽선 삼각형, 세 단계 모두), 링 `::after` 2 px (`:1244-1268`) |
| 문구 열 | gap 4. 태그 20/600 `--accent` 자간 .04em, 제목 33/700 줄높이 1.18 keep-all, 본문 22/400 `#c9cdd2` 1.35 (`:1270-1296`) |
| 숫자 | 62/700 `--accent` tabular-nums, 라벨 "앞차와 거리" 18 `#9aa0a6` (`:1298-1318`) |
| 칩 열 | `.hun-steps` 3열, 간격 10, 위 여백 24. 칩 반경 16, 비활성 글자 `#8a9097` 배경 `rgba(255,255,255,.06)`, 활성 `#fff` + 단계색 배경 + `0 0 26 c-glow`(α .6) (`:1350-1397`) |
| 진행선 | 높이 7, 트랙 `rgba(255,255,255,.08)`, `--accent` 채움, `scaleX 1 → 0`, `--display-ms` = 12000 ms (`:1334-1347`) |
| 문구 | 정상 "안전 거리 유지 중 / 앞차와 적정 거리를 지키고 있어요.", 주의 "앞차와 가까워지고 있어요 / 속도를 줄여 거리를 넓혀 주세요."(제목 2줄로 감김 — 원본과 같음), 위험 "안전 거리 확보 필요 / 안전 거리를 확보하세요." (`FollowingDistanceDanger.tsx:65-69`) |
| 등장·퇴장 | `hun-card-enter` 340 ms `cubic-bezier(.2,0,0,1)`, `hun-card-exit` 250 ms (`:1426-1438`) |
| 카드 rect(목업 실측) | 위험·정상 x 1222~1902, y 662~935(높이 273). 주의 y 622~935(제목 2줄, 313). **원본 캡처와 같다** |

### 3.3 변경 1 — Beginner Care 배지 (태그 줄 대체, 추천)
```diff
  <div class="hun-card__copy">
-   <span class="hun-card__tag">전방 안전거리 3단계</span>
+   <span class="fd-care"><ShieldCheckIcon/>Beginner Care Pass</span>
    <strong class="hun-card__title">…</strong>
```
```css
.hun-card--fd-care .fd-care {
  display: inline-flex; align-items: center; justify-self: start; gap: calc(6 * var(--u));
  height: calc(30 * var(--u)); padding: 0 calc(14 * var(--u)) 0 calc(8 * var(--u));
  border-radius: calc(15 * var(--u));
  color: #3dd6c0; background: rgba(61, 214, 192, .14);
  box-shadow: inset 0 0 0 calc(1.5 * var(--u)) rgba(61, 214, 192, .45);
  font-size: calc(22 * var(--u)); font-weight: 700; line-height: 1; white-space: nowrap;
}
.hun-card--fd-care .fd-care svg { width: calc(22 * var(--u)); height: calc(22 * var(--u)); }
```
- 아이콘: 방패 채움 `#3dd6c0` + 체크 스트로크 `#16181a` 2.2 (viewBox 24, 경로는 `gen-final.mjs` `CARE_ICON`). 단계와 무관하게 항상 민트(경고 의미 없음).
- 높이: 태그 줄 29 → 배지 30. 카드 높이 +1 px 이내.
- **배치 결정: 태그 대체.** 비교 `mockups/compare-badge-beside-1920.png`(태그 옆) / `compare-badge-replace-1920.png`(대체).
  - 태그 옆은 문구 열(1fr) 폭이 숫자 열에 밀려 약 360 px뿐이라 태그(≈190) + 배지(≈200)가 들어가지 않는다. 위험 "8m"에서 이미 배지 끝이 숫자와 18 px 거리이고, 두 자리 값(주의 19m 등)에서는 **배지가 숫자 "19m"에 겹친다**(`mockups/_check/beside-19m-crop.png`). 배지를 16 px 이하로 줄이면 640에서 5 px이 되어 의미가 없다.
  - 대체할 때 잃는 정보: "전방 안전거리 3단계"는 제목("안전 거리 …")과 바로 아래 3칸 칩이 이미 같은 내용을 말하고, 20 px라 640에서 7 px로 원래도 읽히지 않는다. 배지는 같은 줄·같은 높이를 쓰므로 카드 구성은 원본과 같다.
- B 분기는 modifier `.hun-card--fd-care`(+ `variant === "b"`일 때만 배지 마크업). A·p1 카드는 무변경.

### 3.4 변경 2·3 — 칩 범위 표기 삭제 + 칩 글자 확대
```diff
  <li class="hun-step …">
    <span>{step.label}</span>
-   <small>{step.range}</small>
  </li>
```
```diff
 .hun-step {            /* main.css:1359 */
-  gap: calc(2 * var(--u));
-  padding: calc(12 * var(--u)) 0 calc(10 * var(--u));
+  gap: 0;                                         /* .hun-card--fd-care 아래에서만 */
+  padding: calc(16 * var(--u)) 0;
 }
 .hun-step span {       /* main.css:1382 */
-  font-size: calc(24 * var(--u));
+  font-size: calc(44 * var(--u));
+  line-height: calc(50 * var(--u));
   font-weight: 700;
 }
```
| | 원본 | v4 |
|---|---|---|
| 칩 글자 | 24 px (640: 8 px) + 범위 16 px | **44 px (640: 약 14.7 px)**, 범위 없음 |
| 칩 높이 | 12 + 34.8 + 2 + 23.2 + 10 ≈ 82 | 16 + 50 + 16 = **82 (같음)** |
| 카드 높이·위치 | 273 / y 662 | **같음**(배지 +1 px 이내) |
- 44는 칩 높이 82 안에서 위아래 여백 16을 남기는 최대값이다(48이면 여백 13으로 칩이 꽉 차 보임). 색·배경·활성 glow는 원본 그대로.
- `STEPS`의 `range` 필드는 B 마크업에서만 쓰지 않는다(A는 그대로 표시). 단계 판정 임계값은 무변경.

### 3.5 위험 글로우 맥동 (원본 유지 + 0.8 Hz 통일)
- 원본: `.hun-card[data-tone="danger"][data-pulse="true"]`에 `hun-card-pulse 1.2s`(glow `0 0 46 α.42` ↔ 50 % `0 0 72 α.70`, `:1206-1210, 1440-1446`).
- B: 같은 두 값 사이를 **§6.3 공용 `pulse`(0.8 Hz, 단일 위상)** 로 움직인다. box-shadow 애니메이션은 성능 규칙(§10)상 쓰지 않으므로, 카드 바로 뒤 형제 요소 `.fd-card-glow`(카드와 같은 rect·반경 30, `box-shadow: 0 0 72px rgba(240,56,58,.7)`, 정적)를 두고 그 **opacity만** `(pulse − 0.7) / 0.3`(0~1)로 쓴다. 카드 자체는 원본 정적 glow(46, α.42)를 유지하므로 합성 결과가 원본 맥동의 두 끝과 같다. 기존 §5.3 halo의 ref(`fdHaloRef`)를 이 요소에 연결한다.
- `.fd-card-glow`는 카드와 같은 `hun-card-enter`/`hun-card-exit` 애니메이션을 받아 함께 움직인다. 목업은 이 합성을 카드 box-shadow 인라인 보간으로 그렸다(`gen-final.mjs` `DANGER_GLOW`; 결과 동일).
- B 카드에서는 `hun-card-pulse` 애니메이션을 끈다: `.hun-card--fd-care[data-pulse="true"] { animation: hun-card-enter 340ms cubic-bezier(.2,0,0,1) both; }`.
- 아이콘 링(`::after hun-card-ring`, 원본 1.4 s, 전 단계): B에서는 `animation-duration: 1.25s`(= 0.8 Hz). 위험 진입 +300 ms(숨쉬기 시작 프레임)에 `ring.getAnimations()[0].currentTime = 0`으로 맞춰 링 시작과 숨의 정점이 같은 순간에 오게 한다.
- `prefers-reduced-motion`: 원본 규칙(`:1465-1474`) 그대로 + `.fd-card-glow` opacity 0 고정.

### 3.6 쓰지 않는 것 (사용자 결정 8)
코칭 팁 바, 연속 거리 미터, v1~v3 B 카드의 외곽선·halo·상단 단계색 줄, 아이콘·숫자 팝, 코칭 문구(조금 가까워요 등). v5: 숫자 아래 라벨 "앞차와 거리".

### 3.7 v5 — 타입 스케일·세로 리듬·폭 (사용자 결정 9, 1920 단독 화면 기준)
기준: 칩 글자 = ETA "30분"(42), 제목 = 경로 "320 m"(42), 본문 = 경로 "판교 IC" 라벨 수준(28/500). 큰 숫자 62/700 유지.

| 항목 | v4 | **v5** |
|---|---|---|
| 배지 | "Beginner Care" 22/700, pill 30 | **"Beginner Care Pass"** 22/700, pill 30, nowrap (폭 258) |
| 제목 | 33/700 lh 1.18, 주의 2줄 | **42/600 lh 48**, nowrap. 주의 **"안전 거리 주의"**(명사형, "안전 거리 확보 필요"·"안전 거리 유지 중"과 병렬 — 사용자 확정) → 세 단계 모두 1줄 |
| 본문 | 22/400 `#c9cdd2` lh 1.35 | **28/500 `#d0d3d7` lh 36**, nowrap(문구 원본 유지). 카드 배경(≈#1c1d1f) 대비 약 12.6:1 |
| 숫자 라벨 "앞차와 거리" | 18 `#9aa0a6` | **삭제**(B 마크업에서 생략) |
| 칩 | 44/700, 높이 82(패딩 16) | **42/600 lh 48, 높이 72**(`height:72; padding:0; place-content:center` → 위아래 12) |
| 카드 폭 | 680 | **744** (right 18 고정, 왼쪽으로 64 px 자람) |
| 카드 높이 | 273(위험·정상) / 313(주의) | **307(세 단계 동일)**, bottom 145 고정 → top y 628 |

세로 리듬(1920 px, 실측 = 지정값):

| 구간 | 값 |
|---|---|
| 카드 위 패딩 → 배지 | 32 (+테두리 1.5) |
| 배지(30) → 제목 | **16** |
| 제목(48) → 본문 | **12** |
| 본문(36) → 칩 | **28** |
| 칩(72) → 진행선 | 24 (원본) |
| 진행선 7 / 아래 패딩 28 | 원본(진행선이 아래 패딩을 상쇄, 카드 바닥에 붙음) |

- 문구 열 = 배지 30 + 16 + 48 + 12 + 36 = 142. 헤드 grid `align-items:center`라 아이콘 원(88)과 숫자(62)가 이 142 높이의 가운데에 온다(원본 정렬 그대로).
- 간격 근거: 배지↔제목은 사용자 지적("너무 가깝다", v4는 gap 4)으로 칩 사이 10보다 확실히 큰 16. 제목↔본문은 한 덩어리 문장이라 12. 본문↔칩은 문장 덩어리와 상태 칩 그룹을 나누는 경계라 가장 큰 28(원본 24 + 4).

**폭 근거 (680 → 744)**: 가장 긴 본문 "앞차와 적정 거리를 지키고 있어요." 28/500 = 401 px(헤드리스 Chrome, 원본 폰트 스택 Noto Sans KR 실측), "속도를 줄여 거리를 넓혀 주세요." 375 px. 문구 열 폭 = 카드 폭 − 패딩 64 − 아이콘 88 − 간격 24×2 − 숫자 열. 숫자 열 최대는 두 자리 "16m"/"21m" 133 px(tabular-nums) → 680에서는 345 px라 1줄에 안 들어간다. 744 → 문구 열 411 px(여유 10 px). 8 pt 단위로 맞춘 최소값이다. 한 자리("8m", 96 px)일 때 문구 열은 446 px.
- 30 px 비교(`_check/v5-body-28-vs-30.png`): 30/500이면 429 px → 폭 768(x 1134~). 읽기 차이는 작은데 카드가 24 px 더 넓어지고 제목(42)과의 비가 1.4로 좁아져 위계가 흐려진다. **추천 28**(경로 배너 "판교 IC"와 같은 크기 → 화면 전체 타입 스케일 일치).

```css
/* B only, after main.css. 1920 px values, code uses calc(n * var(--u)) */
.hun-card--dock-right.hun-card--fd-care { width: calc(744 * var(--u)); }
.hun-card--fd-care { padding-top: calc(32 * var(--u)); }
.hun-card--fd-care .hun-card__copy { gap: 0; }
.hun-card--fd-care .hun-card__title { margin-top: calc(16 * var(--u)); font-size: calc(42 * var(--u)); line-height: calc(48 * var(--u)); font-weight: 600; white-space: nowrap; }
.hun-card--fd-care .hun-card__text { margin-top: calc(12 * var(--u)); font-size: calc(28 * var(--u)); line-height: calc(36 * var(--u)); font-weight: 500; color: #d0d3d7; white-space: nowrap; }
.hun-card--fd-care .hun-steps { margin-top: calc(28 * var(--u)); }
.hun-card--fd-care .hun-step { height: calc(72 * var(--u)); padding: 0; gap: 0; place-content: center; }
.hun-card--fd-care .hun-step span { font-size: calc(42 * var(--u)); line-height: calc(48 * var(--u)); font-weight: 600; }
```
```diff
  // FollowingDistanceDanger.tsx (B variant only)
- caution: { title: "앞차와 가까워지고 있어요", ... }
+ caution: { title: "안전 거리 주의", ... }          // body unchanged
- <span className="hun-card__value-label">앞차와 거리</span>   // omitted when variant === "b"
```
- 주의 제목 변경은 **B 문구에만** 적용한다(A·p1은 원본 문구 유지). variant별 문구 맵으로 분기한다.
- 실측 rect(1920, 세 단계 동일): 카드 x 1158 y 628 744×307 / 배지 y 661 / 제목 y 707 / 본문 y 767 / 칩 y 831 높이 72 / 진행선 y 927. 제목·본문 넘침 0.

---

## 4. 3D 장면 요소 (Three.js 월드 좌표, m)

기호: `ego` = `egoDistance`, `half = drive3d.leadCar.carLengthMeters / 2 = 2.3`, `rel` = `leadCar.rel`(중심간 거리, `drive3dModel.ts:264` 기준 = 간격 + 4.6). 거리 = 진행 방향 코스 거리, 위치는 `poseAtLateral(d, egoLateral, anchor)`로 구한다(띠와 같은 방식, `Drive3DLayer.tsx:349-357`).

### 4.1 앞차 시각화 = L1 노면 쉐브론 (v6, 사용자 결정 12)
- 기준 목업: `mockups/lead/L1-final-{caution,danger,normal}-{1920,640}.png`(= `final-b-*`), 타임라인 `mockups/lead/L1-final-timeline.png`(칸별 원본 `mockups/lead/_tl/L1-final-t{ms}-1920.png`). 선택 근거와 비교는 `07_designer_lead_options.md` L1.
- 의미: 자차 앞 노면에 5 m 간격으로 전진 방향(∧) 쉐브론을 깔고, **개수 = 남은 여유**로 읽게 한다. 장면에는 숫자와 글자가 없다(거리 숫자는 카드에만 둔다, 결정 6 유지).
- 장면에 남는 앞차 관련 요소는 **쉐브론과 무채색 앞차(§4.5)** 두 가지다. 기존 띠(§4.6), 프레임 글로우, 감광, 카드는 v5 그대로다.

#### 4.1.1 형상 (월드 m, 슬롯 기준 로컬 좌표)
- 로컬 좌표 `(x, y)`: x = 자차 차로 중심에서의 횡 오프셋(+ 오른쪽), y = 슬롯 거리 `s`에서 진행 방향(+ 앞) 오프셋.
- **채움 6각형** (∧, 꼭짓점이 앞):

| 점 | P0 | P1 (앞 꼭짓점) | P2 | P3 | P4 (안쪽 꼭짓점) | P5 |
|---|---|---|---|---|---|---|
| x | −1.25 | 0 | 1.25 | 1.25 | 0 | −1.25 |
| y | 0 | 1.30 | 0 | −0.70 | 0.60 | −0.70 |

  - 폭 2.5 m(±1.25, 띠 반폭 1.3 안), 앞뒤 전체 길이 2.0 m(y −0.70 ~ +1.30), 팔 두께(진행 방향) 0.70 m.
  - 삼각형 4개: (P0,P1,P4) (P0,P4,P5) (P1,P2,P3) (P1,P3,P4).
- **테 링**: 채움을 바깥으로 0.07 m 마이터 오프셋한 6각형 O0~O5에서 채움을 뺀 고리다. 1920 화면에서 약 3 px로, 목업 SVG 테 3 px와 같은 인상이다.

| 점 | O0 | O1 | O2 | O3 | O4 | O5 |
|---|---|---|---|---|---|---|
| x | −1.32 | 0 | 1.32 | 1.32 | 0 | −1.32 |
| y | 0.028 | 1.401 | 0.028 | −0.874 | 0.499 | −0.874 |

  - 고리 사각형 6개 = 삼각형 12개: i = 0..5에 대해 (Oi, Oi+1, Pi+1), (Oi, Pi+1, Pi) (인덱스 mod 6).
- **슬롯 거리** `s` (자차 앞범퍼 기준, m): **5 / 9 / 13 / 17** (4 m 간격, 최대 4칸). v6.1: 2.5/7.5/12.5/17.5는 자차 스프라이트 지붕(앞범퍼 앞 약 2.9 m까지 가림)에 첫 칸이 가려져 사용자 승인으로 변경.
- 월드 정점: `poseAtLateral(ego + 2.3 + s + y, egoLateral + x, anchor)`, z **0.14**(띠 0.12 위, 이전 간격 구간 자리). 정점마다 `poseAtLateral`을 쓰므로 굽은 길과 차로 변경에서도 띠를 따라 휜다.
- 화면 크기(1920, 직선 구간): 2.5 m 칸 약 110×34 px, 7.5 m 약 100×30, 12.5 m 약 86×24, 17.5 m 약 76×20.

#### 4.1.2 색·불투명도
| 단계 | 채움 | 채움 α | 테 링 | 테 α | 맥동 |
|---|---|---|---|---|---|
| 주의 | `#f5a524` | .95 | `#ffffff` | 1 | 없음 |
| 위험 | `#f0383a` | .95 | `#ffffff` | 1 | **× pulse**(§6.3, 0.70~1.00) |
| 정상 | `#ffffff` | .90 | `#3d7bf0`(카드 info) | 1 | 없음 |
- 띠 톤(v3, 앱 값 그대로)과의 관계: 띠는 반투명 단계색이다(근거리 실측 주의 ≈ (205,135,92), 위험 ≈ (197,93,103)). 쉐브론은 같은 색 계열의 불투명 단계색에 흰 테를 두른다. 흰 테가 "띠 위의 같은 색"(D4 호박 위 호박)을 분리하므로 띠를 더 진하게 하지 않는다. 위험일수록 쉐브론이 적어 화면 속 단계색 면적이 줄어들고, 이는 v3 톤 의도와 맞는다.
- 정상은 흰 채움에 파랑 테를 쓴다(파란 띠 위에서 흰 형태가 보이게). 정상 쉐브론은 카드가 남아 있는 동안만 보이고 카드 퇴장과 함께 사라진다.

#### 4.1.3 개수 규칙 (확정)
- **개수 = min(단계 상한, 들어가는 칸 수)**. 두 조건을 모두 적용한다.
  - 단계 상한(카드 단계 `fdStageRef` 기준, 카드와 일치 우선): **정상 4 / 주의 3 / 위험 1**. 슬롯은 항상 가까운 칸부터 채운다(상한 1이면 2.5 m 칸만).
  - 들어가는 칸: 앞차 **실제 위치**(스프링 후 `leadCar.rel`)의 뒷범퍼까지 간격 `g = rel − 4.6`을 쓴다. 슬롯 `s`는 `s + 1.30 ≤ g − 1.0`(채움 앞끝이 뒷범퍼에서 1.0 m 이상 떨어짐)일 때 켜진다. 켜진 칸은 `s + 1.30 > g − 0.7`일 때 꺼진다(0.3 m 히스테리시스로 앞차 흔들림에 따른 깜빡임을 막는다).
  - 결과적으로 칸이 켜지는 경계 간격은 g = 4.8 / 9.8 / 14.8 / 19.8 m다.
- **클리핑(하드 규칙)**: `s + 1.401 > g`(테 앞끝이 뒷범퍼를 넘음)인 칸은 페이드 중이라도 그 프레임에서 alpha 0으로 만든다. 앞차를 넘어가는 쉐브론은 어떤 경우에도 없다. 앞차가 없으면(`leadCar` null) 전부 끈다.
- 12 s 시나리오에서 실제로 보이는 개수(스프링 지연 ≈ 0.5 s 근사, `L1-final-timeline.png`):

| 카드 시각 | 카드 단계 | 앞차 실제 간격 | 개수 |
|---|---|---|---|
| 0 ~ 2.55 s | 주의 | 19.5 → 14.8 m | 3 |
| 2.55 ~ 3.08 s | 주의 | 14.8 → 13.5 m | 2 (앞차가 3번째 칸에 닿음) |
| 3.08 ~ 9.56 s | 위험 | 8 ~ 13.5 m | 1 |
| 9.56 ~ 10.25 s | 주의 | 10 → 14.8 m | 2 |
| 10.25 ~ 10.72 s | 주의 | 14.8 → 18.9 m | 3 |
| 10.72 ~ 11.15 s | 정상 | 18.9 → 19.8 m | 3 |
| 11.15 ~ 12.0 s | 정상 | 19.8 → 21 m | 4 |
| 12.0 ~ 12.3 s | 퇴장 | — | 4 → 0 |
- 정지 목업 값(스프링 정착 위치): 정상 21 m → 4, 주의 16.35 m → 3, 위험 8 m → 1.
- 간격이 4.8 m 미만인 위험(이 시나리오에는 없음)에서는 0개가 정상 동작이다. 그때 장면 신호는 빨강 띠, 프레임 글로우, 카드가 맡는다.

#### 4.1.4 3D 구현
- 메시: **`Mesh` 1개 + `BufferGeometry` 1개 + `ShaderMaterial` 1개 = draw call 1.** 4칸 × (테 링 12정점[O 6 + P 복사 6] + 채움 6정점) = **72정점, 삼각형 64개**다. 인덱스는 init 때 한 번 만들고, 위치만 매 프레임 갱신한다(`gapZone.update`와 같은 방식).
  - `InstancedMesh`(07 문서 초안)는 쓰지 않는다. 칸마다 다른 alpha 페이드, 굽은 길 추종, 테·채움 2색을 한 draw call에 담으려면 정점 속성 방식이 더 단순하다.
- 속성: `position`(vec3), `part`(float, 0 = 테, 1 = 채움, init 고정), `alpha`(float, 칸별 페이드 값을 그 칸의 18정점에 기록).
- 셰이더(띠 셰이더 확장):
  - 유니폼 `fillColor`, `ringColor`(vec3), `fillOpacity`(float), `opacityScale`(float, 위험이면 pulse, 그 밖에는 1).
  - `gl_FragColor = vec4(mix(ringColor, fillColor, vPart), vA * mix(1.0, fillOpacity, vPart) * opacityScale)`.
  - `transparent: true`, `depthWrite: false`, `side: DoubleSide`, `fog: false`, `renderOrder` 3(띠 위), `frustumCulled: false`.
- 테는 고리라서 채움과 겹치지 않는다. 맥동이나 페이드로 alpha가 낮아져도 흰 바탕이 채움 밑으로 비치지 않는다.
- 앞차와의 관계: 앞차 스프라이트는 DOM(`carsEl`)이라 캔버스 위에 그려진다. 그래도 차체 밑으로 쉐브론이 들어가지 않도록 메시에서 §4.1.3 클리핑을 지킨다. 스프링 지연 동안에는 개수가 카드 단계보다 늦게 줄거나 늘 수 있다(U-2 (a) 수용, §12-2). 칸 위치는 자차 기준이라 앞차 지연과 관계없이 고정이다.
- 배치: `leadCarCue.ts` 교체 단위 안에 둔다. 공개 인터페이스(`createLeadCarCue(scene, carsEl, baseSprites)` → `updateScene` / `spriteFor` / `updateOverlay` / `dispose`)는 그대로 유지한다.
  - `updateScene(on, frame)`: 쉐브론 메시를 갱신한다. 앞차 실제 간격이 필요하므로 `LeadCueSceneFrame`에 **`leadGap: number | null`**(= `leadCar.rel − carLengthMeters`, 앞차 없으면 null)과 **`pulse: number`**(위험 숨쉬기 값, 위험이 아니면 1)를 추가한다. Drive3DLayer 호출부(754 근처)에서 채운다. 이때 `breath`는 현재 tick 뒤쪽(973~)에서 계산되므로 직전 프레임 값을 써도 된다(1프레임 차이, 시각 무관).
  - `spriteFor(baseSrc, stage)`: 무채색 앞차 스프라이트를 돌려준다(§4.5).
  - `updateOverlay`: **할 일이 없다**(라벨·브래킷 DOM 제거). 빈 함수로 남겨도 되고 호출을 지워도 된다(엔지니어 판단).
  - `dispose`: 메시, 지오메트리, 머티리얼을 해제한다.

### 4.2 노면 기준선 + 라벨 — 삭제 (v6)
- 13/20 m 기준선 메시 4개(흰 바탕 2 + 단계색 2)와 SVG 라벨 2개(`fd-ref-label`)를 만들지 않는다. 근거: 선이 임계값이라 현재 거리와 모순되고(D2), 차체를 관통하며(D3), 노면 임계값 라벨은 양산 사례가 없다(07 문서 공통).
- 이로써 장면에 글자가 없다. **Pretendard 라벨 폰트는 더 이상 필요 없다**(§1.3, §9).

### 4.3 간격 구간 — 삭제 (v6)
- 자차~앞차 사이 quad(채움 near→far + 양옆 테두리)를 만들지 않는다. L1 목업에 없고, 그 자리의 "남은 거리" 정보는 쉐브론 개수가 맡는다. `beginnerCare3d.ts`의 `createGapZone`과 Drive3DLayer의 `zoneLevel` / `zoneColour` / `gapZone.update` 경로를 제거한다.

### 4.4 파동 호 — 삭제 (v5, 사용자 결정 9)
- 자차 앞 노면 원호 3개는 만들지 않는다.

### 4.5 앞차 — 무채색, 주변보다 한 단계 진하게 (v6)
- **착색, 외곽광, 목표 브래킷은 삭제한다.** 앞차에는 단계색을 쓰지 않는다.
- 명도: 주변 트래픽은 `vehicle.trafficGray` **0.82**, 앞차는 **0.60**이다. 처리 방법은 기존 `bakeSprite(image, gray)`와 같은 휘도 × 계수 식(`min(255, (0.3R + 0.59G + 0.11B) × 0.60)`, R=G=B)이며, 목업 필터(`feColorMatrix` 휘도 × 0.6)와 같은 값이다.
  - init 때 **3장**을 한 번 bake한다(후면 / 좌 각도 / 우 각도). 이전 틴트 6장(주의·위험 × 3)과 canvas `shadowBlur` 외곽광 bake를 대체한다.
  - 교체 방식은 지금과 같다. `spriteFor()`가 기본(0.82) src를 정해 `el.dataset.src`에 저장하고, lead 차량만 `leadCue.spriteFor(src, stage)`가 0.60 사본으로 **매핑**해 `el.src` / `el.dataset.shown`에 넣는다.
  - 적용 구간: 카드 표시 중 **세 단계 모두**(주의·위험·정상, `stage !== null`). 카드 퇴장(12 s)이 시작되는 프레임에 0.82로 되돌린다(즉시 교체, 불투명도 복귀 400 ms와 같은 시점).
- 불투명도: `distanceStages.beginnerCare.leadMinOpacity`를 **0.85 → 1.0**으로 바꾼다(목업 값). 카드 표시 중에는 `max(trafficOpacity, 1.0)` = 1.0이고, 퇴장 후에는 `leadRestoreSeconds` 0.4 s 동안 선형으로 복귀한다(기존 로직). 시각 전용이며 판정(`leadInLane`)은 원래 불투명도를 쓴다(변경 없음).
- 주변 차와의 대비: 앞차 차체(목업 실측 약 (110,110,112))가 0.82 주변 차와 밝은 노면 사이에서 가장 진하다. 근거는 R42(Tesla 짙은 선행 트럭), R50(현대 무채색 실루엣).

### 4.7 제거 대상 목록 (v6, 엔지니어 체크용)
| 대상 | 위치 | 조치 |
|---|---|---|
| 13/20 m 기준선 메시(흰 바탕 + 색 선) | `leadCarCue.ts` `quad()`, `lines` | 삭제 → 쉐브론 메시로 대체 |
| 기준선 라벨 SVG | `leadCarCue.ts` `fd-ref-label`, `getComputedTextLength`, `document.fonts.ready` | 삭제 |
| 차체 착색 + 외곽광 bake | `leadCarCue.ts` `bakeTinted` | 삭제 → 0.60 무채색 bake(§4.5) |
| 목표 브래킷 SVG | `leadCarCue.ts` `fd-lead-bracket`, 브래킷 pulse 기록 | 삭제 |
| 간격 구간 | `beginnerCare3d.ts` `createGapZone`, `Drive3DLayer.tsx` `gapZone` / `zoneLevel` / `zoneColour`(562-563, 756-763, 1003-1010 부근) | 삭제 |
| CSS | `main.css` `.fd-ref-label, .fd-lead-bracket`(1651~) | 삭제 |
| 폰트 | `main.css:1-7` Pretendard `@font-face`, `assets/fonts/Pretendard-SemiBold.subset.woff2`, `assets/fonts/OFL.txt` | 삭제(앱 내 다른 사용처 없음, grep 결과 라벨 config뿐). README 자산 언급도 정리 |
| config 키 | `distanceStages.beginnerCare.gapZone` 전체, `leadCue.refLines`, `leadCue.line`, `leadCue.label`, `leadCue.tint`, `leadCue.bracket` | 삭제 → 아래 새 `leadCue` |
| 유지 | `leadCue.fadeSeconds`(0.3, 의미 변경: 칸 페이드인), `leadMinOpacity`(값 1.0), `leadRestoreSeconds`, `pulseHz`, `pulseAmplitude`, `riseSeconds`, `recoveryFlash` | 유지 |

- 새 config (`config/drive-3d.json` `distanceStages.beginnerCare.leadCue`, 값은 이 절과 같음):

```json
"leadCue": {
  "note": "L1 road chevrons + neutral lead car (spec v6 §4.1, §4.5). Replaceable unit: app/leadCarCue.ts. Metres unless noted.",
  "fadeSeconds": 0.3,
  "fadeOutSeconds": 0.12,
  "exitFadeSeconds": 0.3,
  "staggerSeconds": 0.06,
  "colourFadeSeconds": 0.3,
  "chevron": {
    "slotsMeters": [5, 9, 13, 17],
    "maxByStage": { "normal": 4, "caution": 3, "danger": 1 },
    "halfWidth": 1.25, "apex": 1.3, "thickness": 0.7, "ringWidth": 0.07,
    "onClearanceMeters": 1.0, "offClearanceMeters": 0.7,
    "z": 0.14,
    "tone": {
      "caution": { "fill": "#f5a524", "ring": "#ffffff", "fillOpacity": 0.95 },
      "danger":  { "fill": "#f0383a", "ring": "#ffffff", "fillOpacity": 0.95 },
      "normal":  { "fill": "#ffffff", "ring": "#3d7bf0", "fillOpacity": 0.9 }
    }
  },
  "leadGray": 0.6
}
```
- 형상 정점(§4.1.1 표)은 `halfWidth` / `apex` / `thickness` / `ringWidth`에서 계산해도 되고 상수 표를 그대로 써도 된다. P는 표의 채움 6점이고, O는 P를 `ringWidth`만큼 바깥으로 마이터 오프셋한 것이다(표 값은 0.07일 때의 결과).

### 4.6 기존 3D 띠 (E2)
- 색 lerp(`:862-870`) 그대로. **B에서만** 위험 맥동을 바꾼다.
- **공용 값은 바꾸지 않는다.** `drive-3d.json:127` `distanceStages.dangerPulseHz`(1.4)와 `:872`의 진폭 0.25는 p1(3D)도 읽으므로 그대로 둔다(사용자 결정 5).
- B 전용 값은 새 키 `distanceStages.beginnerCare: { "pulseHz": 0.8, "pulseAmplitude": 0.15 }`로 `drive-3d.json`에 추가한다. 기존 키는 수정하지 않는다.
- 분기: `:871-873`에서 `beginnerCareRef.current`가 true일 때만 §6.3의 공용 `pulse`(같은 0.8 Hz, 같은 위상)를 쓴다.
  - B: `opacityScale = 1.15 + (pulse − 0.85)` → 1.00~1.30(±.15). 숨의 정점이 `.fd-fx`·카드 glow(§3.5)와 같은 순간에 온다.
  - p1(그 밖): 현행식 `1.15 + 0.25·sin(clock·2π·dangerPulseHz)` 그대로.
- `beginnerCare`는 **ref로 읽는다**(`beginnerCareRef.current = beginnerCare`, `alertActiveRef` 패턴, `:390-392`). 메인 effect deps(`:963` `[playbackKey, playbackStartMs, playbackEndMs, view]`)에 넣지 않는다. 넣으면 판정값이 바뀔 때 주행이 다시 시작되기 때문이다.

---

## 5. 화면 효과와 단계 강도

### 5.1 강도 표 (위험 = 1.0 기준, D3 대비)
| 요소 | D3 위험 | **최종 위험(1.0)** | D3 대비 | **주의(0.5)** | 정상 |
|---|---|---|---|---|---|
| 프레임 글로우 상변 | α .70, 깊이 30 %(253 px) | **α .35, 깊이 20 %(169 px)** | α 50 %, 깊이 67 % | α .175 | 0 |
| 프레임 글로우 우변(카드 쪽) | α .70, 20 %(384 px) | **α .35, 14 %(269 px)** | 50 % / 70 % | α .175 | 0 |
| 프레임 글로우 하변 | α .595, 24 %(202 px) | **α .30, 16 %(135 px)** | 50 % / 67 % | α .15 | 0 |
| 프레임 글로우 좌변(상시 UI 쪽) | α .63, 16 %(307 px) | **α .16, 8 %(154 px)** | 25 % / 50 % | α .08 | 0 |
| 3D 주변 감광 | 최대 22 % | **최대 16 %** | 73 % | 8 % | 0 |
| 간격 구간 near→far | .18 → .62 | **삭제(v6)** | — | — | — |
| 간격 구간 테두리 | α .95, 0.18 m | **삭제(v6)** | — | — | — |
| 파동 호 3개 | α 1 / .72 / .44 | **삭제(v5, 사용자 결정 9)** — 생성기 `FX.arcs` 삭제 | — | — | — |
| 목표 브래킷 | (D3 A에만) | **삭제(v6)** | — | — | — |
| 카드 halo | α .55 | **제거(v4)** — 카드 원본 glow + `.fd-card-glow`(§3.5) | — | 카드 원본 glow(주의 α .36) | 카드 원본 glow(info α .34) |
| 선행차 | 100 % 단계색 착색 | **무채색 0.60, 불투명 1.0**(v6, 착색 삭제) | — | 같음(정보) | 같음(정보, 카드 표시 중) |
| 선행차 외곽광 | 10 px α .95 | **삭제(v6)** | — | — | — |
| 노면 기준선·라벨 | 항상 1 | **삭제(v6)** | — | — | — |
| **노면 쉐브론(v6)** | — | **빨강 채움 α .95 + 흰 테, 최대 1칸, × pulse** | — | 호박 채움 α .95 + 흰 테, 최대 3칸, 맥동 없음 | 흰 채움 α .90 + 파랑 테, 최대 4칸 (카드 표시 중만) |
| 거리 태그 | 56 px pill | **제거** | — | — | — |
| 3D 띠 위험 맥동(기존) | 1.4 Hz ±.25 | **0.8 Hz ±.15 (B에서만, `distanceStages.beginnerCare`)** | — | 맥동 없음 | 기존 |
| 3D 띠 색·불투명도(기존, v3 명시) | — | **앱 값 그대로**: `distanceStages.colors.danger #f0383a`, `laneHighlight.maxOpacity .6 × (1 − d/140)`, 위험 `opacityScale` 평균 1.15 | — | `#f5a524`, 같은 α, scale 1 | `#3d7bf0` |
- 규칙: **주의 = 위험의 50 %**, 정상 = 0. "정보" 요소(v6: 쉐브론 형태·개수, 무채색 앞차)는 단계 강도와 무관하게 같은 세기로 둔다. 강도가 아니라 **색**이 단계를 말한다.
- (v6) U-3 해소: 착색·외곽광·기준선·라벨이 없어졌다. 쉐브론은 세 단계 모두 같은 α를 쓰고 **색과 개수**로 단계를 말한다(위험만 맥동). 정상에도 쉐브론이 보이는 것은 "정상 = 효과 없음"(결정 4)의 예외이며, 사용자가 고른 L1 정상 목업을 따른다(화면 효과 레이어 `.fd-fx`는 정상 0 그대로).
- 전방 경로 시각화 톤(v3, 사용자 요청 "원본대로 톤을 죽여"): 3D 띠는 앱 값을 바꾸지 않는다(띠 위에 새 색·알파를 덧칠하지 않음). (v3의 간격 구간·테두리 값은 v6에서 구간 삭제로 무의미.) 위험 근거리 띠 화면색 실측: 원본 캡처 (197,93,103) / v2 목업 (240,56,58) / v3 목업 (204,87,95). 주의: 원본 (205,135,92) / v2 (233,161,48) / v3 (207,136,88).
- 전체 약화: 위험 1.0 자체를 D3의 75 %로 내렸고, 프레임 글로우는 사용자 지시대로 그보다 더(α 50 %, 좌변 25 %) 줄였다.

### 5.2 프레임 글로우·감광 구현 (z1 레이어 `.fd-fx`)
- 자식 2개, 둘 다 `position:absolute; inset:0`:
  1. 감광: `radial-gradient(70% 62% at 50% 55%, rgba(14,16,24,0) 55%, rgba(14,16,24,var(--fd-shade-a)) 100%)`
  2. 글로우: 네 개의 `linear-gradient`(to bottom / to left / to top / to right, 단계색 α → 0, 깊이 %는 표 값)를 한 `background`에 겹침.
- 단계색·α는 `data-stage`별 CSS 변수로 정적으로 정의하고, 변화는 **레이어 `opacity`만** 애니메이션(scout C-0: box-shadow·gradient 자체 애니메이션 금지).
  - 구현 형태: 위험용 레이어와 주의용 레이어를 따로 두지 말고, 한 레이어의 `background`를 위험 값(1.0)으로 고정하고 opacity로 단계를 표현한다(주의 = .5).
  - 주의·정상·등장·퇴장의 정적 opacity(0 / .5)는 CSS(`data-stage`별 값 + `transition: opacity 300ms linear`)가 맡는다.
  - 위험 중에는 `Drive3DLayer` 프레임 루프가 이 요소의 `style.opacity = level × pulse`를 직접 쓴다(§6.3). 위험을 벗어나면 인라인 opacity를 지워(`style.opacity = ""`) CSS 값으로 300 ms 전환한다. 색이 바뀌는 순간(주의↔위험)은 색 변수 교체 + 300 ms opacity 전환(§6.2).
- 레이어 수: 효과 레이어 1개(자식 2) + `.fd-card-glow` 1개(카드 크기, 위험 때만 보임). 풀스크린 반투명 2장(scout 추천 조합 수준).

### 5.3 카드 halo — 제거 (v4)
- v1~v3의 카드 뒤 radial halo(764×540)는 쓰지 않는다(사용자 결정 8). 위험 단계 카드 주변 빛은 원본 카드 glow와 그 맥동(§3.5)이 맡는다.

### 5.4 떠 있는 거리 태그 — 제거 (사용자 결정 6)
- D3 B의 "선행차 위 56 px 거리 pill(꼬리 포함)"은 **만들지 않는다**.
- 영향: 현재 간격(숫자)은 **카드에서만** 전달된다. 장면은 "얼마나 가까운가"를 **쉐브론 개수(5 m 칸)와 색**(v6)으로 **숫자 없이** 보여 준다. 카드 숫자와 장면 숫자가 3D 스프링 지연(~0.5 s)으로 어긋나 보일 위험(critic D3-3)은 이로써 사라진다.
- 640 wall에서 숫자 판독은 원본 카드 숫자(62 px → 약 21 px)로 읽힌다(v4)(`final-b-danger-640.png`).

---

## 6. 모션

### 6.1 단계 경계 (현행 `alertGapMeters` 곡선에서 계산, 카드 표시 기준 s)
| 구간 | 단계 | 비고 |
|---|---|---|
| 0 ~ 3.08 | 주의 | 19.5 → 13.2 m |
| 3.08 ~ 9.56 | 위험 | 9.0~9.56 s 동안도 아직 위험(12.x m) |
| 9.56 ~ 10.715 | 주의 | |
| 10.715 ~ 12.0 | 정상 | 20 → 21 m |
| 12.0 ~ 12.25 | 퇴장 | `hunExitMs` 250 |
- 브리프의 "9~10.5 s 주의 / 10.5 s 이후 정상"은 근사다. 효과는 위 실제 경계(카드의 `stageFor` 결과)에 묶는다.

### 6.2 전환
| 이벤트 | 카드 | 효과 |
|---|---|---|
| 등장 0 s | 원본 `hun-card-enter`(translateY 26 + scale .96 + opacity, 340 ms `cubic-bezier(.2,0,0,1)`, 우하단 기준). `.fd-card-glow`도 같은 애니메이션 | `.fd-fx` opacity 0 → 0.5, 300 ms linear. 쉐브론: 가까운 칸부터 60 ms 간격으로 칸마다 300 ms 페이드인(상한 3). 앞차 0.60·불투명 1.0 즉시 |
| 주의 → 위험 | 원본대로 `data-tone` 교체(테두리·glow 250 ms transition, 칩 배경·색 250 ms). 팝 없음 | 300 ms linear opacity .5 → 1, 그 뒤 숨쉬기 시작(카드 glow·쉐브론 포함). 쉐브론 색 호박 → 빨강 300 ms, 상한 1을 넘는 칸 120 ms 소거 |
| 위험 → 주의 | 원본대로 톤 교체 | 숨쉬기 중지, `.fd-card-glow` 0, 300 ms → .5 정적. 쉐브론 빨강 → 호박 300 ms, 앞차가 멀어지며 칸이 조건을 만족하면 300 ms 페이드인 |
| 주의 → 정상 | 원본대로 `info` 파랑 톤, 문구 "안전 거리 유지 중" | `.fd-fx` 300 ms → 0. 쉐브론 채움 → 흰색, 테 → 파랑 300 ms 크로스페이드, 상한 4(4번째 칸은 앞차 실제 간격 ≥ 19.8 m에서 등장). 앞차 0.60·불투명 1.0 유지 |
| 퇴장 12 s | 250 ms `cubic-bezier(.4,0,1,1)`(현행) | 남은 효과 0. 쉐브론 전부 300 ms 소거. 앞차 0.82 스프라이트로 교체 + 불투명도 400 ms 원래 페이드로 복귀 |

### 6.2.1 쉐브론 칸 페이드 규칙 (v6)
- 칸마다 alpha 0~1을 따로 둔다. 목표가 켜짐이면 +dt/0.3(300 ms 페이드인), 꺼짐이면 −dt/0.12(120 ms 소거). 카드 퇴장 시에는 −dt/0.3.
- 소거를 120 ms로 짧게 둔 이유: 꺼짐 조건(앞끝 여유 0.7 m)에서 하드 클리핑(테 앞끝 = 뒷범퍼)까지 남은 거리 0.6 m를 최대 상대속도 4.5 m/s(`leadCar.maxRelativeSpeedMs`)로 0.133 s에 지나므로, 그 전에 다 사라지게 했다.
- 등장 스태거: 알림 시작(카드 등장) 직후 한 번만, 칸 i는 0.06·i s 뒤부터 켜질 수 있다. 이후 개수 변화에는 스태거가 없다.
- 색: 단계가 바뀌면 `fillColor`·`ringColor`·`fillOpacity`를 이전 값에서 새 단계 값으로 300 ms 선형 보간한다(전환 도중 다시 바뀌면 현재 보간값에서 출발).
- 반복 애니메이션(흐르는 쉐브론 등)은 없다. 움직임은 칸 켜짐/꺼짐과 위험 숨쉬기뿐이다.
- reduced-motion: 스태거 없음, 페이드 1 프레임, pulse 1(§6.3).

### 6.3 위험 숨쉬기 (단일 리듬)
- 주파수 **0.8 Hz**(1.25 s 주기, `distanceStages.beginnerCare.pulseHz`).
- **위상 원천은 하나다.** `Drive3DLayer` 프레임 루프(`:871` 근처, `clock` 갱신 `:774` 이후)에서 프레임마다 한 번만 계산한다. `beginnerCareRef.current`가 false이면 계산하지 않는다.
  - 위험 시작 시각: 카드 단계(App이 넘긴 `fdStageRef.current`, 카드 `stageFor` 결과)가 위험으로 바뀌는 프레임의 `clock`을 `dangerStartClock`에 저장한다. 위험을 벗어나면 지운다.
  - `u = clock − dangerStartClock`(초)
  - `level = 0.5 + 0.5·min(1, u / 0.3)` (주의 .5 → 위험 1.0, 300 ms 상승)
  - `pulse = 0.85 + 0.15·cos(2π·0.8·max(0, u − 0.3))` → 0.70~1.00. 상승이 끝난 뒤 정점(1.0)에서 숨쉬기를 시작한다.
- **쓰기 대상(이 값 하나를 모두 쓴다)**:
  - 3D 띠: `opacityScale = 1.15 + (pulse − 0.85)`(§4.6)
  - 노면 쉐브론(v6): 머티리얼 `opacityScale = pulse`(0.70~1.00). 같은 0.8 Hz, 같은 위상(`dangerBreath` 결과 하나를 공유). 위험이 아니면 1. (v5 브래킷 대상은 삭제)
  - `.fd-fx`: App이 넘긴 `fdFxRef`에 `style.opacity = String(level × pulse)`를 직접 쓴다. `.fd-card-glow`(v4, 이전 halo 자리의 `fdHaloRef`): `style.opacity = String(max(0, (pulse − 0.7) / 0.3))`(위험 상승 300 ms 동안은 `× min(1, u/0.3)`).
  - 아이콘 링: 숨쉬기 시작 프레임(u = 0.3)에 한 번 `currentTime = 0`(§3.5). CSS 변수를 거치지 않는다.
- 위험이 아닐 때와 `beginnerCare`가 false일 때는 `.fd-fx`·`.fd-card-glow`에 아무것도 쓰지 않는다(위험 이탈 프레임에 한 번 `style.opacity = ""`로 지움). 이때 opacity는 CSS가 정한다(§5.2).
- **쓰지 않는 방식**: 루트(또는 상위 요소)에 `--fd-pulse` 같은 상속 CSS 변수를 매 프레임 쓰는 방식은 하위 트리 전체의 style recalc를 9칸 × 30 fps로 일으키므로 쓰지 않는다. CSS 애니메이션으로 따로 돌리는 방식도 3D 띠와 위상을 맞출 수 없으므로 쓰지 않는다.
- 단계 원천 차이: 3D 띠 색은 기존 `stageNow`(`:861`)를 따르고 맥동 위상은 카드 단계 기준이다. 두 단계 원천은 100 ms 이하로 차이 나며, 띠는 `stageNow === "danger"`인 동안만 `pulse`를 적용한다.
- 점멸 기준: 0.8 Hz ≤ 3 Hz, opacity 변화폭 ≤ .30 → 광과민 안전.
- `prefers-reduced-motion`: 숨쉬기·팝 끔(현행 `main.css:1465-1474` 패턴), 단계 정적 값만.

### 6.4 회복 플래시 (옵션, **기본 off**, 사용자 확인 대기 U-1)
- `final-b-normal-flash-1920.png`(정상 진입 +150 ms)가 켰을 때 모습. "정상 = 효과 없음" 결정과 충돌하므로 기본값은 끈다.
- 켤 경우: 정상 진입 시 1회, 600 ms(150 ms 상승 → 450 ms 감쇠), 프레임 글로우를 초록(`--fd-normal`)으로 **주의 강도(0.5)** 까지. 반복 없음(v4: halo 제거로 카드 쪽 초록 빛 없음).
- 설정: B 전용 플래그 `recoveryFlash: false`(config 또는 컴포넌트 상수).

---

## 7. 단계별 상태 표 (한 장 요약)

| 상태 | 카드 (원본 + v4·v5 변경) | 숫자 예 | 화면 효과 level | 3D 장면 |
|---|---|---|---|---|
| 주의 | 원본 호박 톤, 외곽선 경고 아이콘, 배지 Beginner Care Pass, "안전 거리 주의 / 속도를 줄여 거리를 넓혀 주세요.", 칩 "주의" 활성(42 px) | 19→13 | 0.5 정적 | 띠 호박(기존), 호박 쉐브론 + 흰 테 최대 3칸(앞차가 14.8 m 안이면 2칸), 앞차 무채색 0.60 |
| 위험 | 원본 빨강 톤 + glow 0.8 Hz 숨쉬기(46/α.42 ↔ 72/α.70), "안전 거리 확보 필요 / 안전 거리를 확보하세요.", 칩 "위험" 활성 | 8~12 | 1.0 × 0.8 Hz 숨쉬기 | 띠 빨강(앱 톤, 0.8 Hz ±.15), 빨강 쉐브론 + 흰 테 1칸(2.5 m, 0.8 Hz 숨쉬기), 앞차 무채색 0.60 |
| 정상 | 원본 info 파랑 톤, "안전 거리 유지 중 / 앞차와 적정 거리를 지키고 있어요.", 칩 "정상" 활성 | 20~21 | 0 | 띠 파랑(기존), 흰 쉐브론 + 파랑 테 최대 4칸(카드 퇴장 시 소거), 앞차 무채색 0.60 |

---

## 8. A/B 공통 지점과 분기 지점

| 공통(변경 금지) | 위치 |
|---|---|
| 거리 곡선 `alertGapMeters`, `distanceSequence` | `FollowingDistanceDanger.tsx:7-38` |
| 단계 판정 `stageFor`, floor 표시 | `:50-57`, `:88-89` |
| 카드 마운트/퇴장, 12 s 표시, 250 ms 퇴장 | `App.tsx:601-606`, `:222-226`, `config/scenario-timing.json` |
| 3D 선행차 이동·판정(`leadCarTargetRel`, `leadInLane`, `distanceStageFor`) | `drive3dModel.ts:232-265`, `Drive3DLayer.tsx:843-874` |
| 카드 앵커 right 18 / bottom 145 (폭은 A 680 유지, B만 744 — §3.7) | `main.css:1212-1217` |

| 분기(B만) | 방법 |
|---|---|
| 카드 마크업·스타일 | `FollowingDistanceDanger`에 `variant: "a" \| "b"`(p1은 "a"와 같은 현행 마크업) — B일 때만 §3의 diff 3개(배지가 태그 대체, 칩 `<small>` 생략, 카드 뒤 `.fd-card-glow` 형제), `.hun-card--fd-care` modifier(공용 `.hun-card*` 스타일 오염 방지, scout §1 주의) |
| 화면 효과 레이어 | B일 때만 `.fd-fx` 렌더 |
| 3D 장면 요소·선행차 오버라이드·띠 맥동 | `Drive3DLayer`에 `beginnerCare` prop(=B) 전달. 컴포넌트 안에서는 `beginnerCareRef`(ref)로 읽고, 메인 effect deps(`:963`)에 넣지 않는다(§4.6). 3D 쉐브론 메시와 무채색 앞차 스프라이트는 init 때 항상 만들어 두고 `beginnerCareRef.current`가 false이면 `visible = false`로 둔다 |
| 화면 효과 opacity | App이 `fdFxRef`·`fdHaloRef`(DOM ref)와 `fdStageRef`(카드 단계)를 `Drive3DLayer`에 넘긴다. 위험 중 opacity는 Drive3DLayer 프레임 루프가 쓴다(§6.3) |
| 단계 훅 | E1: `stageEl.dataset.distanceStage`(`Drive3DLayer.tsx:874`)는 3D에서 이미 기록됨. 카드 `stage`는 App 상태로 올려 `.scene-layers[data-fd-stage]`에 기록하고 `fdStageRef`에도 넣는다(카드가 단계의 원천, 3D는 ≤100 ms 차이) |
- **B 판정식(확정)**: `/^s\d+$/.test(instance) && currentView === "3d"`. `view === "3d"`만 쓰면 p1이 바뀐다.
  - `instance`는 `/runtime-config`가 이미 준다(`mock-server.mjs:304-305`, `Root.tsx:5` `RuntimeConfig.instance`). `Root.tsx:74`에서 App으로 `instance`만 전달한다. **서버 변경 없음.**
  - 현재 `config/topology.json`은 p1을 slot 밖의 primary로 두므로(`topology.mjs:83-107`) p1은 이 식에 걸리지 않는다.
  - `role` 필드 추가는 하지 않는다. primary가 slot 안에 있는 legacy 토폴로지(`topology.mjs:108-`)를 다시 쓸 때만 선택 사항으로 검토한다.
- **A**: 아무 것도 바꾸지 않는다. 현행 카드(`FollowingDistanceDanger.tsx:94-140`, 칩 3개·진행선·box-shadow 맥동), 2D 지도 효과 없음. 기준 화면 `base/a-*`.

---

## 9. 자원

| 자원 | 파일 | 라이선스 |
|---|---|---|
| 폰트 | 카드: 원본 스택(추가 자원 없음). **v6: Pretendard 불필요**(장면 라벨 삭제) — 앱의 subset woff2·OFL.txt·@font-face 제거 | — |
| 아이콘 | 카드 경고 아이콘은 원본 `HunIcons.tsx` `WarningIcon`. 배지 방패 체크는 `gen-final.mjs` `CARE_ICON` 인라인 SVG(자체 작성) — `HunIcons.tsx` 패턴으로 추가 | 자체 |
| 차 스프라이트 | 기존 `assets/source/car-transparent.png`(앱 공급 자산), 앞차 0.60 무채색본은 init 1회 bake(v6) | 프로젝트 자산 |
| 외부 패키지 | 추가 없음 | — |

---

## 10. 성능 예산 (9대 wall)
- DOM: 효과 레이어 1(opacity만) + `.fd-card-glow` 1(opacity만). v6에서 브래킷 SVG 1 + 라벨 SVG 2 제거(라벨 `getComputedTextLength`·transform 갱신도 없어짐). 메인 스레드 증가는 scout 추천 조합(+31 ms/s, 9칸 합) 이하 예상.
- 3D: draw call **+1**(쉐브론 메시 1개, 72정점·64삼각형, 매 프레임 위치 갱신). v5의 +5(간격 구간 1 + 기준선 4)에서 순감. 포스트프로세싱 없음. 스프라이트 bake는 init 1회 3장(v5 틴트 6장 + 외곽광에서 감소).
- 금지: `filter`/`drop-shadow` 런타임 애니메이션, box-shadow 애니메이션, backdrop-filter.
- 게이트: 구현 후 wall(4176)에서 30 fps 유지 확인(GPU 없는 환경은 풀스크린 반투명 2장 합성 비용 주의, scout C-0).

---

## 11. 구현 체크리스트 (엔지니어)
1. B 판정 `/^s\d+$/.test(instance) && currentView === "3d"`(§8, 서버 변경 없음) → `variant`/`beginnerCare` 전달. p1·A 화면 무변경을 캡처로 확인.
2. B 카드: 원본 마크업·CSS 유지 + §3.3·§3.4 diff + **§3.7 v5 CSS·문구**(`.hun-card--fd-care` 아래, 폭 744·높이 307). 위험 맥동은 §3.5(`hun-card-pulse` 끄고 `.fd-card-glow` opacity). 원본 캡처 `base/b-*`와 카드 rect가 같은지 확인.
3. `.fd-fx` 레이어(App.tsx:410 직후) + `.fd-card-glow`(카드 레이어). 정적 opacity는 `data-stage` CSS, 위험 중 opacity는 Drive3DLayer가 ref로 직접 기록(§5.2, §6.3). CSS 변수 `--fd-pulse`는 만들지 않는다.
4. 3D (v6): `leadCarCue.ts`를 L1로 교체 — 쉐브론 메시 1개(§4.1.1~4.1.4), 개수 규칙·히스테리시스·하드 클리핑(§4.1.3), 칸 페이드·색 보간(§6.2.1), 위험 `opacityScale = pulse`(§6.3), 앞차 0.60 bake 3장과 매핑(§4.5), `leadMinOpacity` 1.0. `LeadCueSceneFrame`에 `leadGap`·`pulse` 추가. §4.7 제거 목록(기준선·라벨·착색·외곽광·브래킷·간격 구간·CSS·폰트·config 키) 모두 삭제. `place()` 반환 확장은 그대로 둬도 무방.
5. 띠 맥동: `drive-3d.json`에 `distanceStages.beginnerCare { pulseHz: 0.8, pulseAmplitude: 0.15 }` 추가, `beginnerCareRef.current`일 때만 공용 `pulse` 적용(§4.6). 기존 `dangerPulseHz`는 수정 금지. p1 3D 띠가 1.4 Hz 그대로인지 확인.
6. 캡처 검증: 단계 정지 3장 × 1920을 `final-b-*`(v6 = `lead/L1-final-*`)와 나란히 비교. 쉐브론 개수(정상 4 / 주의 3 / 위험 1), 쉐브론이 앞차 뒷범퍼를 넘지 않는지, 앞차가 주변 차보다 진한지. 시나리오 2.6~3.0 s(주의 2칸)와 10.8~11.1 s(정상 3칸)도 한 장씩 확인(§4.1.3 표).

---

## 12. 남은 가정 / 확인 필요
1. **선행차 최소 불투명도 .85는 시각 전용**(critic 가정 1). 판정(`leadInLane`)은 원래 불투명도로 계산한다. 구현이 이를 지키는지 코드 리뷰로 확인.
2. **3D 스프링 지연 — 사용자 확인 대기(U-2)**: 선행차 위치는 스크립트 간격보다 약 0.5 s 늦다(scout §3). 단계가 바뀌는 순간 장면 기하와 카드 숫자가 어긋난다(3.2 s: 카드 "위험 12 m"인데 차는 13 m선 바깥, 10.1 s: 카드 "주의 17 m"인데 차는 13 m선 근처, `final-b-t10100-640.png`). (v6) 기준선은 없어졌고, 지연은 쉐브론 개수가 카드 단계보다 늦게 바뀌는 형태로만 보인다(§4.1.3 표: 주의 2칸 구간, 정상 진입 후 3칸 0.4 s). 숫자·선과 직접 비교되지 않아 v5보다 덜 눈에 띈다. 선택지: (a) 그대로 수용(기능 공통 영역 무변경), (b) B에서만 선행차 표시 위치를 목표값 쪽으로 당기는 시각 보정(판정 무관, 추가 작업), (c) `leadCar.maxRelativeSpeedMs`(4.5) 조정(p1·A 공통이라 범위 밖). **현 기본값은 (a)** 이며, 확인 전까지 이 스펙은 (a)를 따른다.
3. 목업의 화면 좌표는 base 캡처 3점(0/8/16 m)을 원근식 `y = −362.6 + 51101/(d + 52.2)`로 맞춘 값이다. 쉐브론 칸 앞끝 화면 y(직선): 2.5 m칸 ≈ y550, 7.5 m ≈ y475, 12.5 m ≈ y411, 17.5 m ≈ y357. 구현은 월드 m 좌표로 놓고 캡처로 ±10 px 안인지 확인한다(v5 구현에서 기준선이 목업보다 약 +30 px였으므로 같은 차이가 나면 원근식 오차로 보고 월드 좌표를 따른다).
4. 목업의 3D 띠 색(v3)은 `b-driving`의 파란 띠 픽셀을 마스크로 잡고, 원본 앱 캡처 `b-caution`/`b-danger`에서 x 940/960 행별로 샘플한 실제 띠 색으로 다시 칠한 것이다(선행차에 가린 행은 보간). v2는 마스크 알파가 1로 포화돼 단계색 100 %로 칠해져 앱보다 훨씬 쨍했다. 앱 코드는 원래 원본 톤이므로 구현 변경은 없다. 다른 차량 배치는 `b-driving` 캡처 그대로.
5. (해소, v6 무관) 브래킷·라벨 px 좌표계 — 두 요소 모두 삭제.
6. (해소) `/runtime-config`에 `role` 추가: 하지 않는다. `instance`만 쓴다(§8).
7. **회복 플래시 on/off — 사용자 확인 대기(U-1)**. 기본 off(§6.4).
8. (v6 해소) U-3 주의 단계 정보 요소 강도 — 착색·기준선 삭제로 대상이 없어짐. 쉐브론은 단계 공통 α(§5.1).
9. (v6) 쉐브론 테는 목업에서 SVG 링(바깥 0.07 m 오프셋 − 채움)으로 그려 구현 메시와 같은 형상이다. 0.60 무채색 앞차는 목업 `feColorMatrix`와 앱 `bakeSprite` 식이 같다.

## 변경 기록
- 2026-10-26 v1: 최초 작성. 사용자 결정(A 무변경, B만, D1/D2 카드 + D3 효과 약화, 정상 0 / 주의 0.5 / 위험 1.0) 반영. 진행 중 추가 결정 반영: ① 선행차 위 떠 있는 거리 태그 제거(결정 6) — 최종 목업은 태그 없이 렌더, ② 회복 플래시는 옵션(기본 off) + 비교 목업 1장. critic FIX 반영: 기준선 월드 좌표화와 위치 정정(13 m y445→421, 20 m y368→345), 라벨 36→40 px, 정상 ↑ 화살표 삭제, 맥동 0.8 Hz 단일화(띠 1.4→0.8 Hz), 프레임 글로우 좌변 α .16으로 상시 UI 주변 대비 저하 완화, 정상 단계 장면 효과 없음(FIX-D2-6 해소). 렌더 확인 중 수정: 브래킷이 20 m선·라벨과 겹쳐 여백 14→10·팔 .30→.24·선 6→5, 정지 목업은 선행차를 스프링 정착 위치로, 정상 진입 미터 "다시 차오름" 연출 삭제(노브 이동만 — 20 m 숫자와 노브가 어긋나 보였음).
- 2026-10-26 v2: critic Phase 4 재검수(`03_critic_review.md` §Phase 4) 반영. 문서만 수정했고 목업은 다시 렌더하지 않았다.
  - FIX-1(p1 보호): 공용 `dangerPulseHz` 변경 지시를 삭제했다. B 전용 키 `distanceStages.beginnerCare { pulseHz 0.8, pulseAmplitude 0.15 }`를 추가하고 `beginnerCareRef.current`로 분기한다. 반영 절: §0 리듬, §4.6, §5.1 띠 행, §11-5.
  - FIX-2(맥동 위상 단일 원천): Drive3DLayer 프레임 루프에서 `level`·`pulse`를 한 번 계산해 3D 띠·호·브래킷과 `.fd-fx`/`.fd-halo` ref의 `style.opacity`에 직접 쓴다. 루트 `--fd-pulse` 변수와 CSS 애니메이션 대안은 삭제했다. 반영 절: §5.2, §6.3, §8 분기 표, §11-3.
  - FIX-3(조건문 → 확정문): ① 브래킷·라벨 px는 항상 ÷k(§4.2, §4.5), ② `place()`가 `{ centre, imgW, imgH }` 반환하고 `:701` 호출부 수정(§4.5), ③ `beginnerCare`는 ref로 읽고 effect deps에 넣지 않음(§4.6, §8), ④ B 판정 `/^s\d+$/.test(instance) && currentView === "3d"`, 서버 변경 없음, `role` 추가 안 함(§8, §11-1, §12-6).
  - 제안 반영: 브래킷 가로 bbox를 `vehicle.iconBodyWidthFraction`에서 계산, 위 여백 10 → 6 px(§4.5).
  - 사용자 확인 대기 표시: U-1 회복 플래시(§0, §6.4, §12-7), U-2 스프링 지연(§12-2, 기본 (a) 수용), U-3 주의 정보 요소 강도(§5.1, §12-8). 모두 현 기본값 유지.
- 2026-10-26 v3: 사용자 수정 요청 "전방 경로 시각화 색상은 원본대로 조금 톤을 죽여줘"(B만). 카드·선행차 착색·기준선·프레임 글로우·halo는 무변경.
  - 3D 띠(목업만): v2 목업은 띠를 단계색 불투명 α≈.92~1로 칠해 앱보다 쨍했다. v3는 원본 앱 캡처의 행별 띠 색을 그대로 재현(`RIB_DEEPEN = 0`). 앱 값(`#f5a524`/`#f0383a`, `maxOpacity .6`, B 위험 scale 1.00~1.30)은 원래 이 톤이므로 스펙·구현 변경 없음. §5.1에 띠 행을 명시로 추가, §12-4 갱신.
  - 간격 구간: 위험 near→far .14→.46 → **.06→.20**, 주의 .07→.23 → **.03→.10**.
  - 간격 구간 테두리: 위험 α .70 → **.40**, 주의 .35 → **.20**, 굵기 0.18 m(목업 5 px) → **0.15 m(4 px)**.
  - 파동 호(위험, 같은 노면 레이어): α .75/.54/.33 → **.60/.43/.26**.
  - 재렌더: `mockups/final-b-{caution,danger,normal}-{1920,640}.png`, `final-b-normal-flash-1920.png`, `final-b-t*-640.png`, `final-b-timeline.png`. 비교: `mockups/compare-b-ribbon-v3.png`(원본/v2/v3). v2 렌더는 `mockups/_v2/`에 보존.
  - 제안(미적용): 띠가 원본 톤으로 내려가면서 선행차 85 % 착색·외곽광과 위험 프레임 글로우(상변 α .35)가 장면에서 상대적으로 가장 진한 요소가 됐다. 같은 톤 계열로 맞추려면 착색 85 → 70 %, 외곽광 α .70 → .55, 위험 프레임 상·우변 α .35 → .28 정도를 검토할 수 있다. 사용자 확인 전까지 현 값 유지.
- 2026-10-26 v4: 사용자 수정 요청 v4(`00_brief.md` 사용자 결정 8) — **B 카드를 원본 카드 기반으로**. 화면 효과(프레임 글로우·감광·띠·간격 구간·착색·기준선·브래킷·파동 호)는 v3 그대로.
  - §3 전면 재작성: 기준 = 현행 `FollowingDistanceDanger` + `main.css:1147-1474` 값 그대로(앵커 right 18 / bottom 145 / 680, 정상 info 파랑, 원본 문구·WarningIcon·진행선). 목업은 `orig-card.css`(원본 CSS 복사) + `card-v4.css`(변경분)로 렌더하고 `compare-card-orig-repro.png`로 재현 일치를 확인.
  - 변경 1: Beginner Care 배지(방패 체크 + 민트, 22 px / pill 30) — **태그 "전방 안전거리 3단계"를 대체**(추천). 태그 옆 배치는 문구 열 폭(≈360 px) 부족으로 두 자리 숫자("19m")와 겹침(`compare-badge-beside-1920.png`, `_check/beside-19m-crop.png`).
  - 변경 2: 칩 거리 범위(`20m 이상`·`13~20m`·`13m 미만`) 삭제(B만).
  - 변경 3: 칩 글자 24 → **44 px**(640 ≈ 14.7 px), 줄높이 50, 패딩 16/0 → 칩 높이 82 유지, 카드 높이·위치 원본과 같음.
  - 위험 맥동: 원본 glow 값(46/α.42 ↔ 72/α.70)을 유지하되 공용 0.8 Hz `pulse`로 구동(`.fd-card-glow` opacity, §3.5, §6.3). 아이콘 링 1.4 → 1.25 s, 숨쉬기 시작에 위상 정렬.
  - 삭제: v1~v3 B 카드(외곽선·10 px 밴드·워시·타일·코칭 제목·124 px 숫자·미터·팁 바·팝)와 카드 halo(§5.1 표, §5.3). §0·§1·§2·§6.2·§6.3·§6.4·§7·§8·§9·§10·§11 관련 행 갱신.
  - 재렌더: `mockups/final-b-{caution,danger,normal}-{1920,640}.png`, `final-b-normal-flash-1920.png`, `final-b-t*-640.png`, `final-b-timeline.png`, 신규 `compare-badge-{beside,replace}-1920.png`, `compare-card-orig-v4.png`, `compare-card-orig-repro.png`. v3 렌더·소스는 `mockups/_v3/`에 보존.
- 2026-10-26 v5: 사용자 결정 9(`00_brief.md`) + 진행 중 추가 결정. **1920 단독 화면 기준**(640은 갱신만, 판단 생략).
  - 카드(§3.7 신설, §0·§2·§7·§8·§11 갱신): 배지 "Beginner Care" → **"Beginner Care Pass"**(태그 대체, 22 px nowrap). 제목 33/700 → **42/600**. 본문 22/400 → **28/500 `#d0d3d7`**(24는 작다는 의견 → "판교 IC"급 28, 30과 비교 후 28 추천). 칩 44/700·82 → **42/600·72**. "앞차와 거리" 삭제. 주의 제목 → **"안전 거리 주의"**(확정, 본문 원본 유지).
  - 간격: 배지↔제목 4 → **16**, 제목↔본문 4 → **12**, 본문↔칩 24 → **28**, 위 패딩 28 → 32.
  - 폭 680 → **744**(긴 본문 401 px 1줄 + 두 자리 숫자 133 px). 높이 273/313 → **307(세 단계 동일)**, bottom 145 고정, x 1158~1902, y 628~935. 상시 UI·3D 앞차·라벨과 겹침 없음 확인.
  - 파동 호 삭제(§4.4, §5.1, §6.2, §6.3, §7, §10, 생성기 `FX.arcs`·arcs 블록 삭제).
  - 노면 라벨(§4.2 재작성): pill 삭제 → **단계색 글씨 + 흰 헤일로 6 px, 26/600**, 20 m `#b87400`(3.79:1) / 13 m `#d92b2d`(4.85:1), 선 끝 +12 px, 선 중심 세로 정렬. (중간안 "짙은 글씨 #1F2123 + 헤일로 5 px"는 사용자 변경으로 대체.)
  - 재렌더: `mockups/final-b-{caution,danger,normal}-1920.png`(+640), `final-b-normal-flash-1920.png`, `final-b-t*-640.png`, `final-b-timeline.png`. 신규 `mockups/compare-card-v4-v5.png`, `_check/v5-body-28-vs-30.png`, `_check/v5-body30-*-1920.png`, `_check/v5-label-zoom-danger.png`. v4 렌더·소스·스펙은 `mockups/_v4/`.
- 2026-10-26 v6: 사용자 결정 12(`00_brief.md`) — **앞차 시각화 = L1 노면 쉐브론** 확정. 카드·프레임 글로우·감광·띠는 v5 그대로.
  - §4.1 재작성(쉐브론): 채움 6각형 폭 2.5 m(±1.25)·꼭짓점 1.30 m·팔 두께 0.70 m, 흰 테 링 0.07 m(정점 표), 슬롯 2.5/7.5/12.5/17.5 m, z 0.14. 색: 주의 `#f5a524`/위험 `#f0383a` 채움 α .95 + 흰 테, 정상 흰 채움 α .90 + `#3d7bf0` 테. 위험만 공용 0.8 Hz pulse.
  - 개수 규칙 확정(§4.1.3): **min(단계 상한 정상 4·주의 3·위험 1, 앞차 실제 위치까지 들어가는 칸)**, 켜짐 여유 1.0 m / 꺼짐 0.7 m, 하드 클리핑(테 앞끝 > 뒷범퍼면 즉시 0). 12 s 시나리오 개수 표.
  - 3D 구현(§4.1.4): Mesh 1 + ShaderMaterial(`part`·`alpha` 속성, `fillColor`/`ringColor`/`fillOpacity`/`opacityScale`), draw call 1, `InstancedMesh` 안 씀. 인터페이스 유지, `LeadCueSceneFrame`에 `leadGap`·`pulse` 추가, `updateOverlay` 무작업.
  - 삭제(§4.2, §4.3, §4.7): 13/20 m 기준선·라벨, 간격 구간, 차체 착색·외곽광, 목표 브래킷, 관련 CSS, Pretendard 폰트, config 키(`gapZone`, `leadCue.refLines/line/label/tint/bracket`). 새 `leadCue` config 블록.
  - 앞차(§4.5): 무채색 0.60(주변 0.82), bake 3장, 카드 표시 중 세 단계 모두, `leadMinOpacity` 0.85 → 1.0.
  - 모션(§6.2, §6.2.1 신설, §6.3): 등장 스태거 60 ms·칸 페이드인 300 ms·소거 120 ms(근거: 4.5 m/s 상대속도), 색 300 ms 보간, 퇴장 300 ms. 숨쉬기 대상 브래킷 → 쉐브론.
  - 갱신 절: 헤더, §0, §1.1, §1.3, §2, §4.1~4.5, §4.7(신설), §5.1(표·U-3 해소), §5.4, §6.2, §6.2.1, §6.3, §7, §8, §9, §10, §11-4·6, §12-2·3·5·8·9.
  - 렌더: `mockups/lead/L1-final-{caution,danger,normal}-{1920,640}.png`, `mockups/lead/L1-final-timeline.png`(+ `_tl/` 10장). `mockups/final-b-{caution,danger,normal}-{1920,640}.png`를 L1 반영본으로 교체(v5는 `mockups/_v5/`). 생성기 `mockups/src/gen-lead.mjs`(`L1F` 변형 추가, 이전본 `gen-lead.mjs.bak-v1`), `mockups/src/lead-L1F-sheet.mjs`.

- v6.1 (2026-10-26): 쉐브론 슬롯 5/9/13/17 m로 변경(사용자 승인). 켜짐 간격 7.3/11.3/15.3/19.3 m, 단계 상한 개수 유지. 구현 config 반영·재빌드·캡처(shots/impl3-*).
