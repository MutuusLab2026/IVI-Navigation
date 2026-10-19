# IVI Mock Navigation Research

## 1. 조사 목적

Jetson Ubuntu에서 실행되는 IVI Mock이 AOSP/AAOS Navigation 화면과 유사한 형태로
실제 Google 지도, 지정 출발지와 목적지의 경로, 경로 진행 및 좌·우회전 안내를
표현할 수 있는지 검토한다.

이 문서는 기술 조사 결과다. 조사 결과 중 Google Maps JavaScript API와 Routes
API를 `ivi/apps/direct-trigger/`의 1차 구현 경로로 채택했다. 이 선택은 독립 IVI Mock에만
적용하며 프로젝트 최종 UI Framework, Runtime/Platform 통신 또는 배포 방식의 승인
기록이 아니다. API Key/Billing과 실제 시연 경로는 별도 로컬 설정으로 둔다.

## 2. AOSP, AAOS, GAS 구분

- AOSP Automotive는 차량용 Android OS와 Reference Car Launcher를 제공한다.
- AOSP Car Launcher는 `TaskView`에 지도 App content를 호스팅하고 Home Card를
  조합하는 Reference 구조를 제공한다.
- AAOS Navigation App은 Car App Library의 `NavigationTemplate` 또는
  `MapWithContentTemplate`을 사용하고, Host가 제공하는 `Surface`에 지도를 그린다.
- Navigation App은 `Trip`, `Step`, `Maneuver`, `TravelEstimate`를
  `NavigationManager.updateTrip()`으로 Host에 갱신할 수 있다.
- Google Maps, Google Play, Google Assistant는 AOSP 자체가 아니라 Google
  Automotive Services(GAS)에 포함되는 별도 Google 서비스다.
- 따라서 AOSP 소스만으로 Google Maps for Automotive의 실제 화면과 내부 구현을
  그대로 가져올 수 없다.

## 3. AAOS Navigation 화면의 역할 분리

```text
AAOS Car Launcher / Host
├─ 지도 App을 위한 화면 영역 제공
├─ Navigation Template UI
├─ Stable/Visible Area 전달
└─ Cluster/HUD에 Navigation 정보 전달 가능

Navigation App
├─ 지도 Surface Rendering
├─ Route 계산 또는 Navigation SDK 사용
├─ 현재 Step/Maneuver/TravelEstimate 생성
├─ Turn-by-turn 정보 갱신
└─ Navigation Alert 요청
```

현재 Jetson Mock에서는 AAOS Host와 Android Car App Library를 구현하지 않는다.
대신 같은 사용자 장면을 단일 IVI Presentation 안에서 재현한다.

## 4. Jetson용 Google 지도 재현 후보

Android용 Google Navigation SDK는 Android Library이며 현재 Jetson Ubuntu 앱에
직접 사용할 수 없다. 또한 Google 정책상 Embedded Device 사용은 별도 동의가
필요할 수 있으므로 이번 Mock의 기본 경로로 가정하지 않는다.

Jetson Web/Kiosk 후보는 다음 조합이다.

```text
Google Maps JavaScript API
    └─ 실제 Google 지도 표시 및 Style

Google Routes API 또는 Maps JavaScript Routes Library
    ├─ 지정 출발지/목적지 Route
    ├─ Route Path / Polyline
    ├─ Route Leg / Step
    ├─ Step distance/duration
    └─ Step maneuver/instructions

IVI Mock Scenario/Navigation Player
    ├─ 실제 GPS 대신 Route 진행을 Mock 재생
    ├─ 현재 Route Step 선택
    ├─ 좌회전/우회전 등 Maneuver Overlay 표시
    ├─ 남은 거리/시간 표현
    └─ Beginner Care Pass 배너와 알림 결합
```

Routes 응답의 각 Step은 경로 한 구간과 하나의 Navigation instruction에 대응하며,
`TURN_LEFT`, `TURN_RIGHT` 등의 maneuver, 안내 문구, 구간 거리, 시간 및 path를
제공할 수 있다.

## 5. PoC에서 구현할 Navigation 범위

### 포함

- 시나리오가 지정한 실제 출발지와 목적지
- Google 지도 표시
- 실제 Route 계산 및 Route Polyline 표시
- 출발지/목적지 Marker
- Route 전체 또는 현재 구간에 맞춘 Camera 이동
- Route Step 기반 좌회전/우회전/직진 등 Maneuver 안내
- 다음 안내까지 남은 거리 표현
- Mock 속도 또는 수동 Step Trigger를 이용한 경로 진행
- 경로 진행 중 Beginner Care Pass 제안/수락/제한/정상화 Overlay

### 제외

- 실제 차량 GPS 위치 취득
- 실제 도로 주행에 따른 위치 보정
- Sensor fusion 및 Map matching
- 실제 경로 이탈 판정과 자동 재탐색
- 음성 안내
- Cluster/HUD 실제 연동
- AAOS Car App Library 또는 GAS App 구현
- 양산 Navigation 안정성 및 안전 요구

따라서 결과물은 **실제 Google Route Data를 사용하는 Navigation Simulation**이지,
실차용 Navigation System 또는 Google Maps for Automotive 복제물이 아니다.

## 6. 화면 동일성 판단

Google Maps JavaScript API를 사용하면 실제 Google 지도 Content를 표시할 수 있고
Cloud-based Map Styling으로 색상, Label 및 지도 요소의 표시를 조정할 수 있다.

하지만 Google Maps for Automotive App의 전체 UI는 GAS 구현이며 Web Google Map과
동일한 제품이 아니다. 다음은 별도로 구현해야 한다.

- Maneuver Header
- 좌·우회전 Icon
- 남은 거리와 도로명
- ETA / Remaining Time
- Vehicle Marker
- Route 진행 Camera
- Product/Feature Overlay

제공 SVG와 위 동적 요소의 위치, 크기, 폰트, 색상 및 전환 명세가 모두 있어야
목표 화면과의 시각적 동일성을 검증할 수 있다. 화면 Capture만 있거나 SVG가 일부
장면만 제공되면 전체 흐름의 동일성은 확정할 수 없다.

Google 지도 Logo/Attribution은 숨기거나 변형하지 않고 Provider 정책대로 유지해야
한다. 이 영역까지 가리는 SVG는 사용할 수 없다.

## 7. 권고 UI Layer

```text
Chromium Kiosk IVI Window
├─ Google Map Layer
│  ├─ Base map
│  ├─ Route Polyline
│  ├─ Vehicle/Origin/Destination Marker
│  └─ Camera transition
├─ AOSP-style SVG Chrome
│  ├─ Status/Header
│  ├─ Navigation frame
│  └─ Non-functional IVI elements
├─ Navigation Guidance Layer
│  ├─ Maneuver icon
│  ├─ Distance to next maneuver
│  └─ Instruction/road text
└─ Feature Scenario Overlay
   ├─ Trial offer
   ├─ Accept touch
   ├─ Limited notification
   └─ Recovery notification
```

## 8. 검증 Gate

다음 항목이 실제로 통과돼야 구현 가능이 확정된다.

1. 제공 SVG와 Target viewport/font를 사용한 Screenshot 비교
2. Google Maps JavaScript API가 Jetson Chromium에서 Render됨
3. 지정 출발지/목적지에 대해 실제 Route가 반환됨
4. Route path가 지도에 표시됨
5. Route Step의 maneuver/instructions가 반환됨
6. Mock 진행 중 현재 Step과 좌·우회전 안내가 일치함
7. Google Attribution이 가려지지 않음
8. 배너/Touch가 지도와 Navigation 안내를 의도대로 Overlay함

## 9. 공식 참고

- AOSP Car Launcher:
  <https://android.googlesource.com/platform/packages/apps/Car/Launcher/>
- Android for Cars Navigation App:
  <https://developer.android.com/training/cars/apps/navigation>
- Android for Cars Map Surface:
  <https://developer.android.com/training/cars/apps/library/draw-maps>
- Google Automotive Services 구분:
  <https://developers.google.com/cars>
- Google Routes response:
  <https://developers.google.com/maps/documentation/routes/understand-route-response>
- Maps JavaScript Routes data:
  <https://developers.google.com/maps/documentation/javascript/reference/route>
- Google Maps styling:
  <https://developers.google.com/maps/documentation/javascript/cloud-customization/map-styles>
- Google API 정책:
  <https://developers.google.com/maps/documentation/routes/policies>

## 10. 2026-09-28 Google Navigation SDK 재검토

사용자가 제공한 Codelab 예시처럼 Google Navigation SDK for Android의 기본
Navigation Experience는 Route line, 현재 위치 Marker/Chevron, Turn-by-turn UI와
Camera follow를 함께 제공한다.

공식 문서에서 확인한 기능:

- `SupportNavigationFragment` 또는 `NavigationView`가 지도와 Turn-by-turn UI를 렌더링
- `GoogleMap.followMyLocation()`이 장치/차량 위치를 따라가며 진행 방향으로 Camera 회전
- Navigation viewport가 차량 Chevron의 중심 위치와 Route line 표시 영역을 결정
- `Navigator.getSimulator().simulateLocationsAlongExistingRoute()`로 실제 GPS 없이
  Route 위의 차량 진행을 재생 가능
- Simulator speed multiplier 지원
- Android Auto는 별도 `NavigationViewForAuto`와 Car App Navigation Template 사용

현재 프로젝트 적용 판단:

1. Navigation SDK는 Android/iOS 계열 SDK이며 Web SDK가 아니다.
2. 현재 구현은 Jetson Ubuntu의 Chromium에서 실행되는 React Web App이므로
   Android AAR인 Navigation SDK를 직접 포함할 수 없다.
3. Android Auto 연계는 전화기의 Android App과 차량 Head Unit projection 구조이며
   현재 Jetson 단독 Kiosk 구조와 다르다.
4. Google 정책상 Embedded Device 적용은 별도 서면 동의가 필요할 수 있다.
5. 공식 Coverage 표에서 대한민국의 Navigation SDK 기능은 지원되지 않는다.

따라서 현재 IVI Mock에는 Navigation SDK를 직접 도입하지 않는다. 지원 지역의 실제
Google Route path/Step은 지금처럼 Maps JavaScript Routes Library에서 받고,
차량 Chevron 위치 보간, 진행 방향 회전, Camera follow 및 Step 전환은 Web Mock의
Navigation Player가 구현해야 한다. 이 방식은 Navigation SDK의 내장 UI를 사용하는
것이 아니라 PoC용 Route Simulation이다.

공식 근거:

- Navigation SDK overview:
  <https://developers.google.com/maps/documentation/navigation/android-sdk/overview>
- Follow-my-location camera:
  <https://developers.google.com/maps/documentation/navigation/android-sdk/camera>
- Route simulator:
  <https://developers.google.com/maps/documentation/navigation/android-sdk/route>
- Navigation layout and vehicle Chevron viewport:
  <https://developers.google.com/maps/documentation/navigation/android-sdk/customize-layout>
- Android Auto integration:
  <https://developers.google.com/maps/documentation/navigation/android-sdk/android-auto>
- Country/region coverage:
  <https://developers.google.com/maps/documentation/navigation/android-sdk/coverage-nav-sdk>
- Policies and embedded-device restriction:
  <https://developers.google.com/maps/documentation/navigation/android-sdk/policies>

## 11. 2026-09-28 비 Google Navigation 대안 검토

### 결론

현재 Jetson Ubuntu + Chromium Web App 구조에서 차량 Chevron, Route 진행, Camera
follow 및 Turn-by-turn UI를 모두 완성형으로 제공하는 비 Google Web Navigation SDK는
확인되지 않았다. 완성형 Navigation SDK는 카카오모빌리티, Mapbox, HERE, TomTom 모두
주로 Android/iOS Native 대상이다. 따라서 플랫폼을 유지하면 다음 조합이 현실적이다.

```text
국내 자동차 Route/Guide 데이터: Kakao Mobility Directions REST API
지도 렌더링: Web에서 사용 가능한 별도 Map SDK
주행 재생: IVI Mock Navigation Player
차량 Chevron/Camera/안내 Overlay: 사용자 제공 자산 + 앱 동작 코드
```

카카오모빌리티 자동차 길찾기 API는 국내 출발지/목적지에 대해 Route의 도로별
`vertexes`, 거리/시간/교통 상태와 `guides`의 좌표, 거리, 안내 타입 및 한국어 안내
문구를 반환한다. 따라서 한국 경로선과 우회전 같은 안내 데이터는 현재 Google
지원 지역 우회보다 PoC 목적에 더 적합하다. 단 REST API 자체가 차량 Chevron,
Camera follow 또는 완성된 Navigation 화면을 렌더링하지는 않는다.

### 대안별 판단

| 후보 | 완성형 Navigation 동작 | 현재 Jetson Web 직접 적용 | 판단 |
| --- | --- | --- | --- |
| Kakao Mobility 길찾기 SDK with UI | 지도, 위치, 경로, 안내 UI 제공 | 불가: Android/iOS Native | Android 전환 시 국내 최우선 후보 |
| Kakao Mobility 자동차 길찾기 REST API | 국내 Route 좌표와 상세 Guide 제공 | 가능: 서버측 호출 필요 | 현재 구조의 최우선 Route 데이터 후보 |
| Mapbox Navigation SDK | Location puck, Route progress, Camera follow, Replay 제공 | 불가: Android/iOS Native | Android 전환 시 강한 후보 |
| HERE SDK Navigate | Arrow 자동 렌더링, 보간, Camera 방향, Simulator 제공 | 불가: 공개 문서는 Android/iOS 대상 | Native 전환 시 후보 |
| TomTom Maps and Navigation SDK | Turn-by-turn, Progress, Simulation, Route-follow Camera 제공 | 불가: Android/iOS Native | Native 전환 시 후보 |

### 적용 전 확인 Gate

1. Kakao Developers 앱과 REST API Key 발급
2. 고정된 국내 Demo 출발지/목적지 선정
3. 실제 API에서 `roads.vertexes`와 `guides` 반환 확인
4. Route 데이터를 표시할 Web Map Provider와 사용 조건 확정
5. Browser에서 REST Key를 노출하지 않도록 Mock Server Proxy 적용
6. 사용자 제공 Chevron SVG 확보
7. Route 좌표 보간, 방향각, Camera follow 및 Guide 전환 구현
8. 목표 SVG Shell 위 Screenshot 정합성 검증

### 공식 근거

- Kakao Mobility 길찾기 SDK 종류:
  <https://developers.kakaomobility.com/product/navisdk>
- Kakao Mobility Android UI SDK 요구 사항:
  <https://developers.kakaomobility.com/guide/android-ui/start.html>
- Kakao Mobility 자동차 길찾기 REST API:
  <https://developers.kakaomobility.com/guide/navi-api/directions>
- Mapbox Navigation SDK location/replay:
  <https://docs.mapbox.com/android/navigation/guides/device-location/>
- Mapbox Navigation Camera:
  <https://docs.mapbox.com/android/navigation/guides/ui-components/camera/>
- HERE SDK Navigation:
  <https://docs.here.com/here-sdk/docs/android-navigation>
- TomTom Navigation quickstart:
  <https://docs.tomtom.com/navigation/android/guides/navigation/quickstart>
- TomTom Camera follow modes:
  <https://docs.tomtom.com/navigation/android/guides/map-display/map-display-for-views/camera-and-animations>

## 12. 2026-09-28 Jetson Web/Linux 대안 재검토

카카오모빌리티의 앱/사업자 등록 부담을 피하면서 Jetson Ubuntu에서 동작할 수 있는
대안을 Web과 Linux Native로 다시 검토했다.

### 12.1 현재 구조의 최우선 후보

```text
MapLibre GL JS
    └─ Jetson Chromium의 WebGL 지도 렌더링

OpenFreeMap
    └─ 가입/API Key 없는 OpenStreetMap Vector Basemap

Valhalla Routing API
    ├─ 자동차 Route shape
    ├─ Maneuver와 shape index
    ├─ 거리와 예상 시간
    └─ 도로명

IVI Mock Navigation Player
    ├─ Route 위 차량 Chevron 보간/회전
    ├─ Camera follow
    ├─ Maneuver 전환
    └─ SVG Navigation 안내 갱신
```

이 조합은 브라우저에서 동작하므로 현재 React/TypeScript IVI Mock과 Jetson Chromium
Kiosk 구조를 유지할 수 있다. OpenFreeMap 공개 Basemap은 등록과 API Key가 없으며,
Valhalla는 OpenStreetMap 기반 오픈소스 Routing Engine이다.

2026-09-28 공개 Valhalla Demo Server에 서울 좌표 두 개를 직접 요청해 다음 응답을
확인했다.

- 자동차 Route 성공
- 총 거리 1.411 km, 예상 시간 약 285초
- `선릉로`, `테헤란로`, `삼성역` 도로/지점 명칭
- 좌회전, 유턴, 도착에 대응하는 Maneuver
- Route encoded shape와 각 Maneuver의 `begin_shape_index`/`end_shape_index`

Valhalla 공식 지원 언어 목록에는 현재 한국어가 없다. 따라서 도로명은 응답의
한국어 OSM 명칭을 사용하되, 안내 문장은 Maneuver type을 프로젝트의 한국어 문구로
매핑해야 한다. 이는 Route를 임의 생성하는 것이 아니라 실제 Maneuver 데이터의
Presentation 변환이다.

공개 Valhalla Server는 Demo/Fair-use 용도이고 SLA가 없다. PoC 검증에는 사용할 수
있지만 안정된 전시가 필요해지면 동일한 Valhalla를 PC 또는 Jetson에 자체 호스팅하고
한국 지역 OSM Graph를 준비하는 단계가 필요하다.

### 12.2 Web 상용 후보

#### HERE Maps API for JavaScript + Routing API v8

- Web 지도와 Turn-by-turn instruction 제공
- 한국 전용 `KR` Region과 한국용 Map/Routing Endpoint 제공
- 계정, App 등록 및 API Key 필요
- 완성형 주행 UI와 차량 Chevron follow는 Web App에서 구현해야 함
- Limited/Base Plan 제외 사용 사례가 있어 실제 차량/자산 추적 용도는 약관 확인 필요

#### Mapbox GL JS + Directions API

- React Web과 Jetson Chromium에 적용 가능
- Route geometry와 Step/Maneuver/Turn-by-turn instruction 제공
- 카드 없이 시험 계정 생성 가능
- 공식 문서도 Web은 Route preview와 written directions 중심으로 설명하며, 완성형
  실시간 Navigation UI는 Android/iOS Navigation SDK 영역임
- 국내 Route 품질은 실제 후보 경로로 별도 검증해야 함

### 12.3 Web이 아닌 Jetson Linux 후보

| 후보 | Jetson 실행성 | PoC 적용 판단 |
| --- | --- | --- |
| Navit | Linux에서 동작하는 오픈소스 차량 Navigation App | Turn-by-turn은 빠르게 볼 수 있으나 제공 SVG와 동일한 IVI 화면으로 통합하기 어려움 |
| MapLibre Native Qt + Valhalla | Linux/Qt/C++로 구성 가능 | 기술적으로 가능하지만 Qt 6.5+, Native Build 및 UI 재구성이 필요해 현재 Web보다 느림 |
| Organic Maps Desktop | Linux/Qt 6 build 지원 | 전체 App Build와 의존성이 크고 현재 SVG 기반 Mock에 넣기 어려움 |

따라서 Web을 버리면 완성형 Linux Navigation App을 빨리 실행하는 것은 가능하지만,
사용자 제공 SVG 화면을 그대로 유지하면서 Feature 배너를 합성하는 목적에는 적합하지
않다. 현재 PoC에는 Web 구조 유지가 가장 짧은 구현 경로다.

### 12.4 현재 권고와 Gate

1. `MapLibre GL JS + OpenFreeMap + Valhalla Demo API`로 별도 최소 검증 화면 작성
2. 서울 고정 Route의 지도, 경로선, Maneuver 목록을 현재 Google 결과와 비교
3. 사용자 제공 Chevron SVG로 Route 진행과 Camera follow 확인
4. 화면 품질이 수용 가능하면 기존 Google Layer를 위 조합으로 교체
5. 수용 불가하면 HERE Web의 한국 Region을 2순위로 검증
6. Provider 선택 전 기존 Google 구현은 제거하지 않음

### 공식 근거

- MapLibre GL JS:
  <https://maplibre.org/maplibre-gl-js/docs/>
- OpenFreeMap:
  <https://github.com/hyperknot/openfreemap>
- Valhalla:
  <https://github.com/valhalla/valhalla>
- Valhalla Routing OpenAPI:
  <https://github.com/valhalla/valhalla/blob/master/docs/docs/api/openapi.yaml>
- Valhalla 언어 목록:
  <https://github.com/valhalla/valhalla-docs/blob/master/turn-by-turn/api-reference.md>
- HERE JavaScript API:
  <https://www.here.com/developer/javascript-api>
- HERE 한국 Region:
  <https://docs.here.com/maps-api-for-js/docs/map-region-specifics>
- Mapbox Web Navigation 범위:
  <https://docs.mapbox.com/help/getting-started/navigation/>
- MapLibre Native Qt:
  <https://github.com/maplibre/maplibre-native-qt>
- Navit:
  <https://www.navit-project.org/>
- Organic Maps Linux Build:
  <https://github.com/organicmaps/organicmaps/blob/master/docs/INSTALL.md>
