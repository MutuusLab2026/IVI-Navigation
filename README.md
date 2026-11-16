# IVI App Mock — Direct Trigger (Dispatcher + p1 / A/B 9 화면)

## 2026-10-22 화면 시간

- 모든 IVI 화면의 상단 시계는 고정 이미지의 시간이 아니라 실행 PC의 현재 시각을 표시한다.
- A(2D)와 B(3D)는 같은 시계 컴포넌트를 사용하며 실행 중 매초 갱신한다.

이 폴더는 기존 IVI UI와 시나리오를 유지하며 Web 연동과 단독 테스트 실행 경로를 구분합니다. 서버 배치는 기능 제어 p1(4200)과 A/B 9대(4201~4209)이며 4176에서 현재 시나리오 화면만 표시합니다.

## 경계

- 포함: React IVI UI, Google Map/OSRM 경로 표현, Touch 동작, 화면 전환, 직접 Trigger
- 제외: C++ Vehicle Runtime, OpenFeature, Unleash SDK, Policy Mock, 정책 평가
- SDK 통합 버전: `../_backup/2026-10-21-pre-final-consolidation/ivi/apps/sdk-integration/` (비활성)

두 버전은 분리 시점의 동일한 UI 소스를 출발점으로 한다. 앞으로 UI 수정은 이
Direct Trigger 버전에 먼저 적용하고 확인한 뒤, 승인된 UI 파일만 SDK 통합 버전에
반영한다. `server/`와 Trigger 구현은 두 버전 사이에서 복사하지 않는다.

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

## 3D 주행 화면

주행 화면(주행 전 정차, 주행 중, 목적지 정차)은 지도 대신 코드로 그린 가상 도로 위의
3D 화면이다. 4차로 고속도로, 오른쪽으로 갈라지는 IC 진출로, 차선(실선·점선)을
Three.js로 직접 그리며 Google 지도 타일이나 API Key, 인터넷 없이 동작한다. 진출로로
빠진 뒤에는 진출로가 직선으로 계속 이어진다(약 2.4 km). 내 차량은 화면 하단 중앙에
고정되고 주변 차량과 도로가 지나간다.

- 가상 도로 설정: `config/drive-3d.json`의 `virtualRoad`(색, 차선 폭, 점선 길이, 안개
  거리, 시야각)와 `lanes`·`exit`(차로 위치, 진출로가 갈라지는 모양)
- 이전 방식(Google 벡터 지도 위 3D)으로 돌아가려면 `virtualRoad.enabled`를 `false`로
  하고, `googleMapCalibration`에 보관한 값을 `course.end`,
  `lanes.centreOffsetTable`, `exit.centreOffsetTable`에 되돌린다.
- 설정: `config/drive-3d.json` (`enabled: false`로 기존 2D 주행 지도로 복귀)
- 라벨 없는 지도 스타일: `.env.local`에 `VITE_GOOGLE_MAP_ID_3D=<Map ID>`를 추가하면
  3D 주행 화면만 그 Map ID를 사용한다. 비우면 `VITE_GOOGLE_MAP_ID`를 사용한다.
- 차량 아이콘: `assets/source/car-transparent.png`

### 지도 렌더러 v2 (M 모드 묶음 1, 2026-11-02)

가상 도로의 지도 부분(지면·도로·차로 마킹·수계·녹지·건물·나무·하늘·안개·조명)을
시나리오 맞춤 가상 지도 데이터 한 벌에서 그린다. 2D 보기(A)와 3D 보기(B, p1)는 같은
데이터·같은 렌더러(화면당 WebGL 1개)다. 경로 재생·카메라·콜백·차량·경로 띠·쉐브론·
IC/JC 강조는 기존 `Drive3DLayer` 그대로다.

- 전환: `config/drive-3d.json`의 `mapRenderer`(`"v2"` 기본, `"v1"` = 이전 직선 도로).
  URL `?map=v1|v2`가 설정보다 우선한다(비교 캡처용).
- 스타일 값: `config/map-v2.json`(2D·3D 팔레트, 안개, 조명, 청크·가시 거리, 벽면 단순화).
- 코드: `app/map/`(`worldData.ts` 데이터 로드, `buildMap3d.ts`·`buildMap2d.ts` 형상,
  `mapScene.ts` 장면 연결). 형상은 페이지당 보기별로 한 번 만들고 다시 마운트할 때 재사용한다.
- 데이터: `assets/map/m-world.pack.json`(빌드에 포함, 같은 앱 서버에서 받음). 원본
  `m-world.json`(지도 생성기 산출물)에서 `node tools/pack-map-world.mjs <m-world.json>`으로
  다시 만든다. 좌표: x = 진행 방향 오른쪽(m, `egoLateralMeters`), y = 주행 거리 s(m).

### 지도 렌더러 v2 — 카메라·2D 스타일 (M 모드 묶음 2, 2026-11-03)

- 2D(A): heading-up 정사영 카메라, 0.9 m/1920px(wall도 같은 시야), puck은 1080 화면의
  78 % 높이(`camera2d`). 파란 경로선(`route2d`, 지도 데이터의 내비 경로를 자차에서 이어 그림),
  라벨(도로명 곡선 글자·POI·공원/하천명·IC 상자·고속도로 방패, 현재 도로 pill, puck)은
  `app/map/map2dView.ts`가 같은 WebGL 안에서 두 번째 패스로 그린다(`labels2d`). 라벨은
  지도 기본 레이어라 카드가 위를 덮는다. v2에서는 DOM puck(`.drive-2d-puck`)을 숨긴다.
- 3D(p1·B): v2일 때만 `camera3d`(fov 42, 내려보기 14.6°, 자차 화면 높이 0.78, 축 거리 20 m,
  하늘·지평선이 보이는 낮은 시점). v1 폴백은 이전 카메라 그대로.
- 형상 빌드는 Web Worker(`app/map/mapWorker.ts`)에서 하고 typed array로 넘긴다
  (`mapTransfer.ts`). 9대 wall iframe이 메인 스레드 하나를 나눠 쓰므로 데이터 파싱·빌드를
  워커로 옮겨 첫 프레임이 v1 수준이 됐다. 워커를 못 쓰면 메인 스레드에서 빌드한다.
- 2D 차도 사이 좁은 틈(중앙분리대 실금, IC 진출부 홈)은 `map2dGapFillMeters`(5 m) 이하만
  도로색으로 메운다.

### 지도 렌더러 v2 — 3D 차량·경로·쉐브론 (M 모드 묶음 3, 2026-11-03)

- 3D 차량(`app/map/carModels.ts`, `vehicles3d.ts`): Quaternius CC0 GLB(세단·SUV·박스 트럭,
  `assets/cars/quaternius-cc0/`, 라이선스 `LICENSE.txt`) + 절차 버스. 지도 워커에서 한 번 굽고
  (흰 무광 클레이 주변 차, 그래파이트 자차) 타입별 InstancedMesh로 그린다. MeshStandard +
  v2 조명, PBR Neutral 톤 매핑은 차량에만. 부드러운 접지 그림자. `vehicles3d.lodMeters`
  밖(1920 160 m, wall 70 m)은 저폴리 대체 차량. v2 3D에서는 DOM 차량 스프라이트를 쓰지 않는다.
- 주변 교통(`trafficFlows.ts` + `trafficSim.ts`, `traffic3d`): 2026-11-04부터 아래
  "주변 교통·홈 갓길 정차" 절. 두 방향 고속도로·도시고속도로 차로만, 차량별 속도, 차간 유지.
- 경로·쉐브론(`routeOverlay3d.ts`, `route3d`): 자차 차로 하늘색 띠 + 띠 폭 0.22의 파란
  중앙선(p1·B), 주의·위험 시 보이는 경로 전체가 단계 색. p1·B 슬롯 공통(2026-11-03부터): 선행차 사이 단계 색
  쉐브론(정상 파랑, 위험 간격에서 약 3개), 주의·위험일 때 선행차 색, IC/JC 안내부터
  4차로 차선 변경 완료까지 목표 차로 전체 강조(완료 후 0.3 s 페이드아웃). 노면 쉐브론은 앞차 거리 경고에만 쓰고 IC/JC에는 없다.
  단계 판정·타이밍은 기존 그대로. 띠·쉐브론·목표 차로의 현재 모양은 아래 "마무리" 절.
- 진단: `?cars=off`(차량 없이), `?map=v1`(이전 도로·스프라이트).

### 지도 렌더러 v2 — 마무리 (M 모드 final, 2026-11-04)

배너·카드 디자인·상태 흐름·타이밍·트리거는 그대로다. 값은 `config/map-v2.json`.
- 3D 경로 띠(p1·B 공통, lab 경로 띠 톤 B안): 띠는 `route3d.band` `#8FD0F5`를 `bandAlpha` 0.35로 노면 위에
  반투명하게 깐다(화면 약 `#97B1C5`). 차로 마킹이 띠 아래로 살짝 비치고, 오버레이는 여전히 마킹 위에 그린다.
  주의 `#F5A524`·위험 `#F0383A`도 같은 열·같은 투명도로 띠 전체가 고른 한 톤이다(거리 감쇠·가장자리 번짐·숨쉬기 없음,
  끝 20 m만 페이드). 가운데 중앙선(`#2B6CE6`/단계 색, 띠 폭 0.22)은 불투명 그대로.
- 노면 쉐브론: 빛번짐 레이어를 없애고 단계 색 단색(`#3D7BF0`/`#F5A524`/`#F0383A`) 하나로 그린다. 거리별 흐려짐과
  위험 숨쉬기를 쉐브론 투명도에 걸지 않는다(나타남·사라짐 0.3 s 페이드만). 개수·간격 2.5 m·위치·위험 3개는 그대로.
  B 카드·화면 프레임·카드 glow의 위험 숨쉬기는 그대로다.
- IC/JC 목표 차로(2026-11-04 A1): `#4FB6EE` α0.55 반투명 채움(`laneHighlightColor`·`laneHighlightAlpha`, 노면 위 약 `#74ADD0`, 차로 마킹이 비침), 테두리 없음.
  IC/JC 안내부터 자차가 4차로로 차선 변경을 마칠 때(`egoLaneAt`가 `toLane`에 도달)까지 보이고, 그 순간부터 0.3 s(`laneHighlightFadeSeconds`) 페이드아웃 후 다시 켜지지 않는다(K 정차·재출발 포함). `?map=v1` `icjcCue` 채움도 같은 기준.
- 3D 안개: 대기층(`.drive-3d-haze--v2`, `haze`) 상단 0.30 → 0.20, 중간 0.14 → 0.10, FogExp2 0.0026 → 0.0021.
- 2D 경로선(A): 판교IC 앞 꺾임을 `route2d.cornerSmoothMeters`(40 m) 구간에 걸쳐 둥글게(경로선 횡위치의 삼각 가중 평균,
  최대 0.21 m 이동). 도로 형상은 그대로.
- 원래 p1 카드 코드 삭제(p1 = B): `FollowingDistanceDanger` `variant="a"`, `RouteBanner` `tone="icjc"`(파란 IC 배너),
  `IcJcDoneToast`, `dangerPulseHz` 대체 분기, `icjcCue`의 흰 꺾쇠·옵션과 관련 CSS. A 슬롯 A 카드·A IC/JC,
  `createLeadCarCue`, `?map=v1` 진단용 `icjcCue` 차로 채움은 남겼다. A 슬롯 2D가 아닌 화면은 모두 B 카드를 쓴다
  (p1을 수동으로 2D로 바꿔도 B 카드, 화면 효과는 3D에서만).
- 비교 시트: `docs/design/map-realism/shots/final/`.

### 안내 문구 — 지도 정합 (M 모드 묶음 4, 2026-11-03)

문구만 바꿨다(배너·카드 모양·크기·색·위치·타이밍 무변경). p1·A·B·wall·K 재개 화면 공통.
- "판교 IC" → "판교IC"(지도 IC 상자·현재 도로 pill 표기와 같게): 경로 배너 seg1, IC/JC 배너(A·B),
  통과 카드 A·B, aria(원래 p1 배너·토스트는 2026-11-04 삭제).
- 진출 후 경로 배너(`config/drive-3d.json` seg2): "경부고속도로 일산, 서울 방면" → "분당내곡로 내곡, 서울 방면",
  다음 상자 화살표 우회전 → 직진(분당내곡로 북행에는 우측 진출로가 없다). 거리 값(361, 2561, 1.3 km)은 그대로.
  지도 pill은 정식 명칭 "분당내곡간도시고속화도로", 배너는 축약 "분당내곡로".
- 주행 첫 프레임 값(`config/guidance-preview.json`)을 3D 시작 값과 같게: 360 m / 판교IC / 우회전 / 다음 2.2 km /
  30분 / 20.0 km(이전 600 m / 판교IC 방면으로 직진 / 8.4 km / 13분 / 14.0 km가 약 50 ms 보였다).

### 지도 렌더러 v2 — 성능·라벨 폰트·wall 가독성 (M 모드 묶음 5, 2026-11-03)

디자인·배너·카드·상태 흐름·타이밍은 그대로다.
- 첫 프레임: 페이지 시작(`main.tsx` `warmDriveMap`)에 지도 워커를 띄워 지도 데이터를 미리 받고,
  `/runtime-config`를 받자마자(`Root.tsx` `preloadDriveMap`) 지도 빌드와 차량 이미지 디코드를 시작한다.
  3D 지도는 두 번에 나눠 만든다: 출발 지점 주변 청크 줄(뒤 450 m ~ 앞 1,350 m, 차량 포함)을 먼저
  만들어 첫 프레임을 그리고, 나머지 줄은 약 1초 뒤 같은 지도에 붙인다(`buildMap3d` `BuildRows`,
  `mapWorker` first/rest). 나무 배치 난수를 후보마다 고정 시드로 바꿔 나눠 빌드해도 같은 자리에 선다.
  B 슬롯(2D → `start` 때 3D)은 2D 첫 화면이 뜬 뒤 3D 지도를 미리 만든다. 차량 이미지·스프라이트는
  페이지에 한 번만 굽는다. 결과: p1 1920 첫 프레임 약 1.0 s → 0.6 s, wall B 3D 전환 약 1.6~2.8 s → 0.8~1.8 s.
- wall 프레임 간격: 30 fps를 1/30 s 격자로 맞춘다(60·120 Hz 외 주사율에서도 30 fps).
- 지도 라벨 폰트: Noto Sans KR(OFL 1.1) 가변 woff2 서브셋 69 kB(`assets/fonts/noto-sans-kr-map/`,
  `OFL.txt`·`README.txt`, 생성 `tools/map-label-font.mjs` + pyftsubset). 2D 지도 라벨에만
  `"IVI Map Noto Sans KR"` 이름으로 등록(FontFace)하므로 앱 UI 글꼴 스택은 그대로다. 지도 라벨 글자가
  바뀌면 두 명령을 다시 실행한다.
- 640 wall 가독성(wall 분기만): 2D 지도 라벨(도로명·IC 상자·공원·하천·방패) `labels2d.wallLabelScale`
  1.5 → 1.9배, 3D 쉐브론 폭 `route3d.chevron.wallHalfWidth` 1.25 → 1.45 m(가로만, 들어가는 개수 무변경).
  1920 화면은 바뀌지 않는다.
- 버스 뒷면: 뒷유리·등 블록·범퍼(클레이 회색). 박스 트럭 모델은 원래 뒷면(셔터·등·번호판)이 있어 그대로.
- 스크립트 줄바꿈: `.gitattributes`에 `*.cmd`·`*.bat`·`*.ps1` `text eol=crlf`. `.cmd`/`.bat`/`.ps1`은 모두 ASCII.

### 주변 교통·홈 갓길 정차 (M 모드, 2026-11-04)

배너·카드 디자인, 상태 흐름, 시나리오 타이밍(`scenario-timing.json`, 서버), 선행차 대본·단계 판정은 그대로다.

- **차로**: 주행 도로의 두 방향만 — 고속도로 A-N(같은 방향 4차로)·A-S(반대 4차로), 진출 뒤 도시고속도로
  B-N·B-S. 일반 도로(교차로·고가 아래·지하 통과) 차량은 없앴다. A-N 4차로는 직진 / 판교IC 램프 → B-N 오른쪽 차로 /
  램프 → 620–700 m에서 추가되는 왼쪽 차로로 가는 세 경로가 같은 차로를 나눠 써서, 램프 시작에서 차가 갑자기 나타나지 않는다.
  B-S는 B→A 연결로를 지나 A-S 5·6차로로 이어지고 출발 지점 뒤(화면 밖)에서 끝난다. 갓길은 비운다.
- **속도**(`traffic3d.lanesKmh`, 명목 km/h × `sceneKmhPerNominal` 0.4301 = 자차 40 km/h가 3차로 93에 해당):
  1–4차로 105/100/93/85, 램프 70, B-N 오른쪽/왼쪽 75/82, B-S 82/75. 차마다 ±5 % 고정 계수 + 25–60 s 주기 ±4.5 % 속도
  물결(가감속)이라 옆 차로끼리 앞지르고 뒤처진다. IDM 차간 유지 + 최소 범퍼 간격 1.5 m 강제(겹침 없음).
- **자차·선행차**: 시뮬레이션하지 않고(대본 그대로) 그 차로의 장애물로 둔다. 뒤차는 따라오고, 자차 앞 같은 차로 차는 항상 20 m 이상 떨어져 있도록 250 m 안에서 자차 속도보다 조금 빨리 달리며(진출 뒤 B 차로가 자차보다 느려도 꼬리 물기 없음, 차선 변경 대상 차로는 10 s 전부터),
  둘이 한 차로에 있으면 한 구간이라 사이에 끼어드는 차가 없다(앞차 경고·쉐브론 개수 무변경). 차선 변경 대상 차로는
  6 s 전부터 미리 비운다. 선행차는 진출 뒤 직선으로 고속도로를 가로지르지 않고 지도의 A-N 3차로를 따라간다(그림만).
- **재현**: 교통 시간은 3D 화면 마운트부터(홈 포함) 고정 스텝 0.05 s. 같은 시드 + 같은 트리거 시각이면 같은 장면.
  `?trafficCheck=1`이면 간격·겹침 통계를 `window.__vehicles3dStats().traffic`에, 속도 표는 `window.__traffic.speedTable(y0, y1)`.
- **홈 갓길 정차**(`drive-3d.json` `homeStop`, 시작부터 주행하는 화면 전부): 주행 전 홈(체험권·활성·비활성화 화면 포함)에서
  자차는 시작 지점 근처 A-N 오른쪽 갓길(3 m)에 정차하고 옆 차로로 교통이 계속 지나간다(p1 3D; paused여도 교통만 움직임,
  주행 종료 뒤 paused에서는 기존처럼 정지). 선행차는 앞쪽 갓길(대본 간격)에 서 있다.
  start → 기다리지 않고 출발: 0 → 40 km/h를 `accelSeconds` 6 s에 고르게 가속하며 4차로를 건너 3차로로 들어간다.
  정차 위치를 가속 거리의 절반(33.3 m) 앞에 두어 6 s에 대본 거리·속도와 정확히 만난다. 배너·리포트·도착 거리는 대본 거리를 쓰므로
  모든 이벤트 시각·문구 거리가 이전과 같다. 지나가는 차와 화면 안에서 겹칠 것 같으면 옆 이동만 최대 2 s 늦추고,
  그래도 만날 차는 시작 순간 한 번 뺀다. A(2D)는 puck만 같은 갓길 위치·같은 합류 경로. reset하면 다시 갓길 정차.
  K 정차·재출발은 기존 그대로(재출발 때 만날 차만 빼는 방식으로 바뀜).
- **차량 크리스**(`vehicles3d.creaseDeg`): 승용·SUV·자차 45°, 박스 트럭 35°, 원거리 저폴리·버스 35°.
- 검증 도구(앱 밖): `_workspace/ivi-map/lab/traffic-home/` (`harness.ts` node 교통 검사, `p1flow-th.mjs`, `ab-th.mjs`, `wall-th.mjs`).
  캡처 `docs/design/map-realism/shots/traffic-home/`.

## Web 연동

`RUN.cmd`로 기능 제어와 A/B 서버를 함께 준비합니다. Web A/B 등록 성공은 `ab-prepare`, 활성화는 `ab`와 정책 비율을 보냅니다. 일반 정책 Flag ON은 `offer`, Kill Switch는 `kill`을 전달합니다. RC 연결 시 dispatcher가 Jetson 완료 SSE를 한 번 구독합니다.

Web과 수동 트리거 모두 4176의 `/mock/trigger`를 사용합니다. 별도 모드 선택이나 수동 입력 차단은 없습니다. [전체 이벤트와 시연 경로](docs/events-and-triggers.md)를 참고합니다.

## A/B 화면

- 기본 배치는 A 5대(2D 내비게이션) + B 4대(초기 2D → A/B 활성화 시 3D 주행)다.
  각 화면은 독립된 서버 프로세스에서 실행되며, 같은 시나리오 상태와 주행 시간표를 따른다.
- 기능제어 화면(`p1`, 3D, `4200`)은 A/B 9대와 분리되어 있다. 시나리오 1에서만 사용한다.
- `reset`은 모든 화면을 초기화하고 p1을 표시한다. A/B 화면은 2D 초기 상태로 돌아간다.
- A의 2D 지도 설정: `config/drive-3d.json`의 `map2d`(축척, 카메라 높이, 경로선 색·폭,
  퍽 크기·색, 블록·건물 생성 값). 건물 배치는 고정 Seed로 만든 가상 배치다.
- 정상 3D 가상 도로는 Google 지도/API Key/인터넷 없이 동작한다. 다만 화면 아래의
  Google 지도 레이어는 키가 있으면 로드되므로, 키의 웹사이트 제한에 화면 포트
  (`http://127.0.0.1:4200`~`4209`)를 추가해야 할 수 있다. 3D가 실패해 Google 지도
  폴백을 실제로 사용할 때만 필요하다.

### B 전방 안전거리 카드·화면 효과 (2026-10-26, Beginner Care)

- 적용 대상(2026-11-03 변경): 현재 뷰가 3D인 모든 화면 = B 슬롯과 기능제어 `p1`.
  판정식은 `App.tsx`의 `beginnerCare = currentView === "3d"`다. p1은 체험권 활성화 여부와 무관하게 처음부터
  B안이다(카드·화면 효과·노면 쉐브론·선행차 색·IC/JC B 카드·차로 강조 모두). A(2D)는 아래 A 카드. 단계 판정(13/20 m),
  14초 타임라인, 거리 곡선(`alertGapMeters`, 3D 앞차의 목표)은 A/B/p1 공통이다.
- 거리 곡선(v6.3, `app/FollowingDistanceDanger.tsx` `ALERT_CURVE`): 카드 등장 후 초 기준으로
  0~5.4초 19.5→9 m 접근(3.1초에 13 m 통과 = 위험), 5.4~6.9초 9→8.4 m, 6.9~13.4초 8.4→21.5 m
  후퇴(9.5초 13 m = 주의, 12초 20 m = 정상), 이후 21.5 m 유지(정상 약 2초) → 14초 퇴장.
  구간마다 코사인 이징(양 끝 속도 0)이라 곡선 최대 변화율 약 3.2 m/s, 가속도 약 1.8 m/s²로
  앞차 한계(`leadCar.maxRelativeSpeedMs` 4.5, `maxAccelerationMs2` 2.4) 안이다. 숫자는 floor로
  단계와 모순되지 않는다. 카드와 3D 띠 색은 곡선 단계를 쓴다(카드가 앞차 실제 위치를 읽던 v6.2는 철회).
- 앞차 추종(v6.3, `drive3dModel.ts` `leadCarTargetRel`): 알림 전 접근과 알림 중에는 목표에 곡선
  변화율 / `positionGainPerSecond`를 더하는 feed-forward로 앞차 위치 제어의 약 0.9초 지연을 없앴다.
  실측(B s06, GPU 60 fps): 곡선과 그려진 앞차 간격 차이 최대 0.05 m, 13/20 m 통과 시점 차이 0.02초.
- B 카드(`FollowingDistanceDanger` `variant="b"`): 원본 카드 기반, 태그 대신
  `Beginner Care Pass` 배지, 제목 42/600, 본문 28/500, 칩 42/600·높이 72(거리 범위 없음),
  "앞차와 거리" 없음, 주의 제목 "안전 거리 주의", 폭 744(right 18 / bottom 145 고정).
- B 화면 효과: 지도 영역 프레임 글로우 + 주변 감광(`.fd-fx`, 주의 50 % / 위험 100 % /
  정상 0), 위험 숨쉬기 0.8 Hz 한 위상(3D 띠·프레임·카드 glow·노면 쉐브론,
  `Drive3DLayer` 프레임 루프가 opacity를 직접 기록). p1도 같다. v2 지도의 3D 띠·노면 쉐브론은 2026-11-04부터 숨쉬지 않는다
  (단색 유지, 아래 "마무리" 절). p1 전용 대체값 `dangerPulseHz`(1.4 Hz)는 2026-11-04 삭제.
- 앞차 시각화(v6, L1 노면 쉐브론): 자차 앞 차로에 전진 방향 쉐브론(채움 + 테)을 5/9/13/17 m 칸에 깔고
  **개수 = 남은 여유**로 읽게 한다. 개수 = min(단계 상한 정상 4 / 주의 3 / 위험 1, 앞차 실제 위치
  앞에 들어가는 칸 수), 앞차 뒷범퍼를 넘는 칸은 그리지 않는다. 색은 주의 호박·위험 빨강(흰 테,
  위험만 숨쉬기)·정상 흰색(파랑 테). 장면에 글자는 없고 거리 숫자는 카드에만 있다.
  카드 표시 중 앞차는 단계색 없이 주변 차(0.82)보다 진한 무채색(0.60)·불투명 1.0으로 그린다.
  쉐브론은 메시 1개(draw call 1)다. 기준선·라벨·브래킷·차체 착색·간격 구간은 v6에서 삭제했다.
- 교체 단위: `app/leadCarCue.ts` 한 파일(`createLeadCarCue` → `updateScene` / `spriteFor` /
  `dispose`)과 `config/drive-3d.json`의 `distanceStages.beginnerCare.leadCue`(칸 거리,
  단계 상한, 형상, 여유 거리, 색, 페이드 시간, `leadGray`).
- B 설정: `distanceStages.beginnerCare`(맥동 Hz·진폭, 선행차 최소 불투명도 1.0,
  `recoveryFlash` 기본 `false`, `leadCue`). 폰트 번들은 없다(v5의 Pretendard 라벨 폰트 삭제).

### A 전방 안전거리 카드 (A1, 2026-10-26)

- 적용 대상: `instance`가 `s01`~`s09`이고 현재 뷰가 2D인 화면(A). 판정식은 `App.tsx`의
  `/^s\d+$/.test(instance) && currentView === "2d"`, `FollowingDistanceDanger` `variant="a-std"`.
  곡선·단계·14초 타임라인·등장 시점은 B·p1과 공통이고 UI만 다르다. `p1`은 B 카드(`variant="b"`)를 쓴다(원본 `variant="a"`는 대체값으로만 남음).
- 형태: 좌상단 경로 배너와 같은 문법(Google AAOS 계열). 642×196, right 18 / bottom 145,
  `#1F2123` 불투명 + `#444746` 1px, 반경 18. 아이콘 64(주의·위험 채운 경고 삼각형, 정상 채운 체크 원,
  `HunIcons` `WarningSolidIcon`/`CheckSolidIcon`)에만 단계색 1개(주의 `#F2B33D`, 위험 `#EE4B4B`, 정상 `#5BBF6B`).
- 글자: `{n} m` 42/600 흰색 · `{단계} · {행동}` 28/500 흰색 · `앞차와 거리 · Beginner Care Pass` 24/400 `#c7c7c7`.
  행동 문구: 주의 "속도를 줄여 거리를 넓혀 주세요", 위험 "안전 거리를 확보하세요", 정상 "안전 거리 유지 중".
- 효과 없음: 그림자·글로우·그라데이션·맥동·칩·진행선·화면 효과·지도 표시 없음. 등장/퇴장은 opacity 250 ms.
  스타일은 `main.css` `.fd-std-card*`.
- 캡처: `docs/design/ab-banner-a/shots/` (A 단계별, B·p1·wall 회귀).

### A IC/JC 안내 (J1, 2026-10-26)

- 적용 대상: A 판정 화면(`s01`~`s09` + 2D)만. 단계(`useIcJcStage`: 접근 0~55 %, 진입 55~85 %, 완료 85~100 % of
  `icjcDisplayMs`)·거리·타이밍은 B·p1과 공통이고 UI만 다르다. 컴포넌트 `RouteBanner.tsx` `RouteBannerIcJcA`,
  `IcJcGuidance.tsx` `IcJcDoneCardA`.
- 접근·진입: 일반 경로 배너(`#1F2123`, `#444746` 1px, r18) + 42/28/24 문구("판교IC" / 접근 "오른쪽 차로로 미리 이동",
  진입 "오른쪽 출구로 진입", 24/400 `#c7c7c7`) + 아래 차로 화살표 줄(642×94, `#01080F`, 일반 차로 직진 `#8E9194`,
  목표 차로 우회전 `#007BE4`, 점선 구분 `#444746`). 큰 화살표는 두 단계 모두 RIGHT. 파란 면·그림자·글로우 없음.
- 통과: 토스트 자리(x125 y639 641×93)에 `#1F2123` 평판 + "판교IC 통과" 28/500 텍스트만(아이콘 없음).
  공용 완료 구간이 끝난 뒤 1.2 s 더 표시(`ICJC_DONE_HOLD_MS`, 마지막 250 ms 페이드). 다른 시나리오가 시작되면 즉시 사라짐.
- 캡처: `docs/design/ab-banner-a/shots/icjc/`.

### B IC/JC 안내 (K1v2, 2026-10-26, Beginner Care)

- 적용 대상: B 판정 화면(3D = B 슬롯과 `p1`, `beginnerCare`). 단계·거리·타이밍은 공통.
  컴포넌트 `RouteBannerIcJcB`, `IcJcDoneCardB`, 3D 노면 표시 `app/icjcCue.ts`.
- 배너: 기존 IC 배너(`BigArrow` RIGHT, `#0A375B`, 원근 4차로 `LanePanel`)를 유지하고 좌상단 파랑 워시, Beginner Care Pass
  배지, 28px 안내(핵심어 700 흰색: 접근 "**오른쪽 끝 차로**로 미리 이동하세요", 진입 "**오른쪽 출구**로 나가세요"),
  현재 차로 하이라이트(접근 3차로 `#A2CEFF`, 진입 출구 차로 흰색 바닥선, 240 ms 전환), 테두리 1.5px `rgba(122,176,255,.72)`,
  글로우 44px `rgba(61,123,240,.32)`(접근 단계 0.5 Hz 숨쉬기). 차량 아이콘 없음.
- 목표(출구) 차로 칸 깜빡임: 접근 단계만 opacity 0.75↔1.0, 0.8 Hz. reduced-motion이면 정지.
- 노면(3D): 목표 차로 강조(v2 지도는 `routeOverlay3d` 4차로 반투명 채움(테두리 없음), `?map=v1` 대체 도로는 `icjcCue` `#3D7BF0` 채움 + 양 끝선)와
  경로선의 계획 경로(차로 변경·출구) 추종. 흰 채움·파랑 테 쉐브론 4개는 2026-11-03 화면에서 빼고
  2026-11-04 코드도 지웠다(노면 쉐브론은 앞차 거리 경고 전용). 차선 변경 완료 시 페이드 아웃(v2 0.3 s, v1 250 ms). 접근 단계에는 화면 우측 120px
  파랑 가장자리 유도(`.icjc-edge`, 0.8 Hz α .6~1).
- 통과: 좌측(x125 y545 641×190) 민트 완료 카드 — 체크 원 88 + 배지 + "판교IC 통과" 42/600 +
  "잘하셨어요! 다음 안내까지 {다음 안내 거리}" 28/500. A와 같이 1.2 s 더 표시.
- 캡처: `docs/design/ab-banner-v2/shots/icjc/` (B 단계별 + p1 회귀).

`p1`도 IC/JC는 위 B 배너·통과 카드를 쓴다(2026-11-03). 원래 p1의 파란 IC 배너·초록 통과 토스트는 2026-11-04에 지웠다.

### p1 = B안 통합 (2026-11-03)

- p1은 B 슬롯과 같은 앞차 거리 B 카드·화면 효과·노면 쉐브론·선행차 색, IC/JC B 배너·통과 카드·4차로 강조를 쓴다.
  표시 조건은 기존 p1 카드와 같다: 앞차 카드·효과는 `following-distance-alert`에서만, IC/JC는 `icjc-approach`
  (+ 통과 카드 1.2 s). K 흐름(정차 요청·적용 중·완료)과 재개 후(`safe-default-driving`)에는 두 상태로 갈 수 없어(`409`)
  B 카드·효과가 나오지 않는다.
- 앞차 B 카드와 K 카드는 같은 우하단 자리지만 서로 다른 상태라 동시에 뜨지 않는다. 체험권·비활성화 안내는 주행 전 화면이다.
- 캡처·비교 시트: `docs/design/map-realism/shots/p1-b-unify/`.

- 버그 수정(공통, A/B/p1): IC/JC 완료 후 일반 경로 배너에 이미 지난 "170 m 판교IC"가 남던 문제 — 완료 시점부터는
  `drive3dModel.ts` `guidanceAfterIcjcPassed`로 다음 안내 지점("2.2 km 분당내곡로 내곡, 서울 방면", 다음 1.3 km 직진)을 보여 준다.

### 화면 보기 (4176)

`RUN.cmd`로 서버를 준비하고 브라우저는 사용자가 직접 엽니다. 처음에는 p1만 표시하고 A/B 준비·시작 요청에 따라 9화면 3×3으로 전환합니다. p1과 9화면은 동시에 표시하지 않습니다. 기존 A/B `?wall=1` 렌더링과 30fps는 유지합니다. reset은 p1 초기 화면으로 복귀합니다.

## 기능별 제어 (시나리오 1, Unleash 없음)

기능제어 화면(p1)의 Feature 3개는 Operation Web이 정한 값을 `feature` 이벤트에 실어 보내서 켜고 끈다. Unleash를 쓰지 않으며 값의 정본은 웹이 보낸 마지막 명령이다(기본 ON).
Unleash는 A/B Test(시나리오 2)에만 쓴다.

| Feature | 끄면 IVI에서 일어나는 일 |
| --- | --- |
| `FEAT-00189` 전방 안전거리 3단계 | 전방 안전거리 경고 카드·단계 색상이 나오지 않는다 |
| `FEAT-00187` 급가속 억제 | 화면에는 영향이 없다(상태만 기록) |
| `FEAT-00188` IC·JC 경로 사전 안내 | 친절한 IC·JC 사전 안내가 나오지 않는다(일반 경로 안내는 유지) |

```http
POST http://127.0.0.1:4176/mock/trigger
Content-Type: application/json

{"event":"feature","featureId":"FEAT-00189","enabled":false}
```

- `featureId`와 `enabled`는 `feature` 이벤트에서만 허용한다. 대상은 p1 하나이며 화면 상태와 무관하게 받는다. 알 수 없는 `featureId`나 boolean이 아닌 값은 400이다.
- 응답은 기존 필드에 `featureId`, `enabled`, `applied`, `source`(`push`)를 더한다. `/health`의 `capabilities`에 `feature-flag`, `kill-feature`가 있고 `features`에 현재 값과 `source`(`default`/`push`)가 있다.
- dispatcher는 웹이 마지막으로 보낸 값을 기억한다. p1이 다시 시작되어 모든 Feature가 ON으로 돌아오거나 p1이 잠시 응답하지 않아 명령이 실패해도, p1이 돌아오면 그 값으로 맞춘다(약 1초 간격 확인).
- `reset`(데모 초기화)을 받으면 모든 Feature가 기본값 ON으로 돌아가고 p1에도 바로 반영된다.
- 정책 단위의 켜기·끄기는 기존 `offer`/`deactivate`다. `deactivate`는 상태에 따라 달리 받는다: 적용 중 카드(`active`, 정차 중)는 적용 완료 카드와 같은 모양의 해제 안내(그 시점에 켜져 있던 기능 줄, `확인`을 눌러야 닫힘), 주행 전 카드(offer·적용 중·확인)는 닫고 기본 화면, 주행 중에는 주행·기능을 그대로 두고 "이번 주행까지만 기능이 적용됩니다" 안내(위쪽 오른쪽의 큰 글씨 카드, 확인 버튼 없이 약 10초 뒤 사라짐, 정책이 다시 켜지면 바로 거둠)를 띄운다. 자세한 표는 [`docs/events-and-triggers.md`](docs/events-and-triggers.md)의 "정책 끄기"에 있다.
- `kill`에는 `featureId`(`FEAT-NNNNN`)와 `featureName`(60자 이하)을 선택으로 실을 수 있고, 서버는 값을 받아 `kill-feature` 이벤트로 내보내지만, 지금 p1 Kill 카드는 main과 같은 기본 문구만 보여 주고 이름은 쓰지 않는다(문구 논의 뒤 다시 쓸 수 있게 필드는 남겨 둠, 2026-11-10). Kill Switch 적용 뒤 정상 주행 중에도 `kill`을 한 번 더 받는다(두 번째 Kill Switch).
- 사용자 직접 끄기: 체험권 "적용되었습니다" 카드에서 안전 기능(FEAT-00189, FEAT-00187)은 잠겨 있고 FEAT-00188만 끌 수 있다. 우선순위는 Kill Switch·Safe Default > 운영자 정책 > 사용자 설정이며, 운영자가 꺼 둔 기능은 사용자가 켤 수 없다. IVI 안에서만 동작하며 웹과 동기화하지 않는다(`POST /mock/action/user-feature`).
- 테스트: `npm.cmd run test:features`.

## Unleash SDK로 A/B 배정 (시나리오 2, 선택)

A/B Test의 대상군 배정을 dispatcher의 Unleash Node SDK로 평가할 수 있다. 기본값은 `off`라서 SDK 없이도 `ratio` 배정으로 똑같이 동작한다.
기능제어(시나리오 1)는 Unleash를 쓰지 않는다. 실행법·폴백 사유·검증은 [`UNLEASH-SDK.md`](UNLEASH-SDK.md)에 있다.

1. `.env.local.example`을 참고해 `.env.local`에 `IVI_UNLEASH_MODE=server`, `IVI_UNLEASH_URL`(예: `http://localhost:4242/unleash/api/`), `IVI_UNLEASH_CLIENT_TOKEN`을 넣는다(`bootstrap`은 `config/unleash-bootstrap.json`만 쓰며 네트워크가 필요 없다). 토큰은 저장소·로그·화면에 남기지 않는다.
2. `RUN.cmd`를 다시 실행한 뒤 `curl.exe http://127.0.0.1:4176/health`에서 `capabilities`에 `ab-flag`, `unleash.ready=true`가 보이는지 확인한다.
3. 웹이 `ab`에 정책 ID를 `flag`로 보내면 dispatcher가 실제 정책 Variant를 평가해 화면별 2D/3D를 정한다. 응답의 `assignment`와 `/health`의 `lastAbAssignment`에서 `source`(`sdk`/`ratio`)와 폴백 `reason`을 확인한다.

```http
POST http://127.0.0.1:4176/mock/trigger
Content-Type: application/json

{"event":"ab","ratio":{"a":50,"b":50},"flag":"AB.FEAT-99999.1"}
```

- `flag`는 `ab`에서만 허용되고 `AB.`로 시작해야 한다. SDK가 꺼져 있거나 평가할 수 없으면 같은 `ratio`로 폴백하므로 A/B 대수는 같다(50/50 → A 5, B 4).
- 정책을 켠 직후에도 평가되도록, Flag가 아직 안 보이면 `IVI_UNLEASH_FLAG_WAIT_MS`(기본 2500ms)까지 기다린 뒤에 폴백한다.
- 테스트: `npm.cmd run test:unleash`(SDK 평가기와 dispatcher A/B).

## 빌드

```powershell
npm.cmd run build
```

Jetson 원격 Trigger 명령은 `TEST-COMMANDS.md`를 따른다.
