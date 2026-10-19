# IVI Design Input

제공받은 원본 IVI 디자인을 수정하지 않고 보관·검토하는 입력 폴더다.

## 넣을 파일

장면별 전체 화면 SVG를 이 폴더에 그대로 넣는다.

권장 파일명:

```text
01-home.svg
02-trial-offer.svg
03-trial-active.svg
04-feature-limited.svg
05-feature-recovered.svg
```

파일명이 다르거나 일부 장면만 준비된 경우에도 원래 이름을 유지해서 넣을 수 있다.
원본을 다시 편집하거나 Flatten/Rasterize하지 않는다.

별도 Font 또는 Raster Image를 SVG가 참조한다면 함께 제공한다.

```text
fonts/
images/
```

## 수령 후 확인할 항목

- SVG `width`, `height`, `viewBox` 및 기준 화면비
- 실제 지도 영역의 위치와 크기
- 지도 영역이 투명/분리 가능한지
- 지도 이미지가 Vector Path 또는 Embedded Raster로 포함됐는지
- Header, Maneuver, ETA, Banner, Touch 요소의 분리 가능성
- 외부 Font/Image/CSS 참조 여부
- Mask, Clip, Filter 등 Renderer 호환성
- Google Logo/Attribution 영역과 Overlay 충돌 여부
- Google Maps JavaScript API를 배경 Layer로 적용할 수 있는지
- Route/Maneuver 동적 값을 디자인과 동일하게 배치할 수 있는지

검토 전에는 원본 SVG를 구현용으로 변환하거나 구조를 변경하지 않는다.

