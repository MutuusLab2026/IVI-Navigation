type SafeDefaultNotificationProps = {
  exiting?: boolean;
};

export default function SafeDefaultNotification({
  exiting = false,
}: SafeDefaultNotificationProps) {
  return (
    <svg
      className="safe-default-hun"
      viewBox="0 0 1920 1080"
      role="status"
      aria-live="assertive"
      aria-label="전방 안전거리 확대 안내가 중지되었습니다. 기능에 문제가 발생해 전방 안전거리 기능이 기본 상태로 전환되었습니다. 이용에 불편을 드려 죄송합니다."
    >
      <g
        className={`safe-default-hun__card${exiting ? " safe-default-hun__card--exit" : ""}`}
      >
        <rect x="200" y="360" width="1520" height="300" rx="16" fill="#1F2123" />
        <text className="safe-default-hun__title" x="264" y="440">
          전방 안전거리 확대 안내가 중지되었습니다
        </text>
        <text className="safe-default-hun__body" x="264" y="515">
          기능에 문제가 발생해 전방 안전거리 기능이 기본 상태로 전환되었습니다.
        </text>
        <text className="safe-default-hun__secondary" x="264" y="590">
          이용에 불편을 드려 죄송합니다.
        </text>
      </g>
    </svg>
  );
}
