import notificationUrl from "../assets/implementation/layers/Feature-problem-notification.svg?url";

const sceneWidth = 1920;
const horizontalSafeMargin = 18;
const bottomGuide = 935;
const sourceWidth = 701;
const sourceHeight = 214;
const notificationX = sceneWidth - horizontalSafeMargin - sourceWidth;
const notificationY = bottomGuide - sourceHeight;

export default function FeatureProblemNotification() {
  return (
    <svg
      className="feature-problem-notification"
      viewBox="0 0 1920 1080"
      role="alert"
      aria-live="assertive"
      aria-label="전방 안전거리 3단계 기능에 문제가 발생했습니다. 안전을 위해 가까운 안전한 곳에 차량을 정차해 주세요."
    >
      <g className="feature-problem-notification__card">
        <image
          href={notificationUrl}
          x={notificationX}
          y={notificationY}
          width={sourceWidth}
          height={sourceHeight}
          preserveAspectRatio="xMidYMid meet"
        />
      </g>
    </svg>
  );
}
