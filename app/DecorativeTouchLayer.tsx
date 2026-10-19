import type { CSSProperties } from "react";
import TouchTarget from "./TouchTarget";

export type DecorativeTouchVariant = "home" | "overview" | "driving" | "report";

type Bounds = {
  x: number;
  y: number;
  width: number;
  height: number;
};

type TargetShape = "round" | "pill" | "card" | "rounded";

type DecorativeTarget = {
  id: string;
  label: string;
  bounds: Bounds;
  shape: TargetShape;
};

type DecorativeTouchLayerProps = {
  variant: DecorativeTouchVariant;
};

const commonTargets: DecorativeTarget[] = [
  { id: "status-bluetooth", label: "Bluetooth", bounds: { x: 56, y: 37, width: 34, height: 34 }, shape: "round" },
  { id: "status-signal", label: "통신 상태", bounds: { x: 148.667, y: 37, width: 34, height: 34 }, shape: "round" },
  { id: "status-brightness", label: "화면 밝기", bounds: { x: 241.333, y: 37, width: 34, height: 34 }, shape: "round" },
  { id: "status-volume", label: "음량", bounds: { x: 345, y: 37, width: 34, height: 34 }, shape: "round" },
  { id: "status-notifications", label: "알림", bounds: { x: 1738.5, y: 37, width: 34, height: 34 }, shape: "round" },
  { id: "status-profile", label: "사용자 프로필", bounds: { x: 1817, y: 30.5, width: 47, height: 47 }, shape: "round" },
  { id: "dock-left-control", label: "차량 기능", bounds: { x: 49.5, y: 992, width: 47, height: 47 }, shape: "rounded" },
  { id: "climate-driver-minus", label: "운전석 온도 낮추기", bounds: { x: 279.75, y: 992, width: 47, height: 47 }, shape: "round" },
  { id: "climate-driver-plus", label: "운전석 온도 높이기", bounds: { x: 444.75, y: 992, width: 47, height: 47 }, shape: "round" },
  { id: "dock-apps", label: "앱 목록", bounds: { x: 682.5, y: 992, width: 47, height: 47 }, shape: "round" },
  { id: "dock-map", label: "지도", bounds: { x: 758.75, y: 972, width: 87, height: 87 }, shape: "round" },
  { id: "dock-assistant", label: "음성 비서", bounds: { x: 884, y: 972, width: 87, height: 87 }, shape: "round" },
  { id: "dock-meet", label: "영상 통화", bounds: { x: 1009.25, y: 972, width: 87, height: 87 }, shape: "round" },
  { id: "dock-media", label: "미디어", bounds: { x: 1134.5, y: 972, width: 87, height: 87 }, shape: "round" },
  { id: "climate-passenger-minus", label: "동승석 온도 낮추기", bounds: { x: 1421.25, y: 992, width: 47, height: 47 }, shape: "round" },
  { id: "climate-passenger-plus", label: "동승석 온도 높이기", bounds: { x: 1586.25, y: 992, width: 47, height: 47 }, shape: "round" },
  { id: "dock-microphone", label: "마이크", bounds: { x: 1825, y: 992, width: 47, height: 47 }, shape: "round" },
];

const homeTargets: DecorativeTarget[] = [
  { id: "home-destination", label: "Home 목적지", bounds: { x: 49, y: 153, width: 82, height: 82 }, shape: "round" },
  { id: "work-destination", label: "Work 목적지", bounds: { x: 49, y: 284, width: 82, height: 82 }, shape: "round" },
  { id: "weather-card", label: "날씨", bounds: { x: 33, y: 421, width: 515, height: 120 }, shape: "card" },
  { id: "home-map-search", label: "지도 검색", bounds: { x: 611, y: 163, width: 501, height: 89 }, shape: "pill" },
];

const mapControlTargets: DecorativeTarget[] = [
  { id: "map-settings", label: "지도 설정", bounds: { x: 18, y: 124, width: 84, height: 84 }, shape: "round" },
  { id: "map-volume", label: "지도 안내 음량", bounds: { x: 18, y: 218, width: 84, height: 83 }, shape: "round" },
  { id: "map-compass", label: "지도 나침반", bounds: { x: 18, y: 311, width: 84, height: 84 }, shape: "round" },
  { id: "map-zoom-in", label: "지도 확대", bounds: { x: 18, y: 732, width: 84, height: 101.5 }, shape: "rounded" },
  { id: "map-zoom-out", label: "지도 축소", bounds: { x: 18, y: 833.5, width: 84, height: 101.5 }, shape: "rounded" },
];

const overviewTargets: DecorativeTarget[] = [
  ...mapControlTargets,
  { id: "overview-search", label: "목적지 검색", bounds: { x: 128, y: 130, width: 501, height: 89 }, shape: "pill" },
];

const drivingTargets: DecorativeTarget[] = [
  ...mapControlTargets,
  { id: "route-cancel", label: "경로 안내 종료", bounds: { x: 160, y: 819, width: 124, height: 79 }, shape: "pill" },
  { id: "route-alternatives", label: "대체 경로", bounds: { x: 389.833, y: 839.031, width: 36, height: 39.938 }, shape: "rounded" },
  { id: "route-search", label: "경로 검색", bounds: { x: 553.167, y: 841, width: 34.969, height: 34.969 }, shape: "round" },
  { id: "route-destination", label: "목적지 위치", bounds: { x: 720.531, y: 839.031, width: 27.938, height: 39.938 }, shape: "rounded" },
];

const reportTargets: DecorativeTarget[] = [
  { id: "report-subscribe", label: "Beginner Care Pass 구독 전환하기", bounds: { x: 200, y: 836, width: 206, height: 44 }, shape: "pill" },
];

function toStyle(bounds: Bounds): CSSProperties {
  return {
    left: `${(bounds.x / 1920) * 100}%`,
    top: `${(bounds.y / 1080) * 100}%`,
    width: `${(bounds.width / 1920) * 100}%`,
    height: `${(bounds.height / 1080) * 100}%`,
  };
}

function targetsFor(variant: DecorativeTouchVariant) {
  if (variant === "home") return [...commonTargets, ...homeTargets];
  if (variant === "overview") return [...commonTargets, ...overviewTargets];
  if (variant === "driving") return [...commonTargets, ...drivingTargets];
  return [...commonTargets, ...reportTargets];
}

export default function DecorativeTouchLayer({ variant }: DecorativeTouchLayerProps) {
  return (
    <div className="decorative-touch-layer" aria-label="IVI 보조 터치 영역">
      {targetsFor(variant).map((target) => (
        <TouchTarget
          key={target.id}
          className={`decorative-touch-target decorative-touch-target--${target.shape}`}
          label={target.label}
          style={toStyle(target.bounds)}
          onActivate={() => undefined}
        />
      ))}
    </div>
  );
}
