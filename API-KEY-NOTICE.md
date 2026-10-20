# API Key 포함 전달본 주의

`ivi-app-mock-trigger-3d-ab-2026-10-15.zip`은 요청에 따라 현재 Demo용 Google Maps 설정이
담긴 `.env.local`을 포함한다.

- `VITE_GOOGLE_MAPS_API_KEY`: Google Maps JavaScript API Key
- `VITE_GOOGLE_MAP_ID`: 홈·목적지 등 2D 지도용 Map ID
- `VITE_GOOGLE_MAP_ID_3D`: 3D 주행 화면 전용 Map ID (도로 라벨·아이콘을 끈 스타일)

- 승인된 PoC 시연 환경에서만 사용한다.
- ZIP과 `.env.local`을 공개 저장소, 메신저 공개 채널 또는 외부 배포처에 올리지 않는다.
- Google Cloud Console의 Website restriction과 API restriction을 유지한다.
  (현재 키는 `http://127.0.0.1:4174` 기준이다. Variant A는 4174, Variant B는 4175를
  사용한다.)
- 정상 3D 가상 도로와 2D 가상 지도는 Google 키를 사용하지 않는다. Variant B(4175)의
  초기 Google 지도 화면이나 3D 실패 시 폴백을 사용할 때만 Website restriction에
  `http://127.0.0.1:4175`를 추가한다.
- 전달 대상과 시연이 끝나면 해당 키를 회전하거나 폐기한다.
- 수신자가 별도 키를 사용할 경우 `.env.local`의 세 값을 교체하고 `npm.cmd run build`를
  다시 실행한다. (`dist/`에는 빌드 시점의 값이 들어 있다.)

이 키는 IVI Mock의 Google 지도 표시에만 사용하며 Vehicle Runtime, OpenFeature,
Unleash 또는 RC카 제어와 관계가 없다.
