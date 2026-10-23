import { useEffect, useState } from "react";

const formatClock = (date: Date) =>
  new Intl.DateTimeFormat("ko-KR", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(date);

export default function SystemClock() {
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  return (
    <svg
      className="system-clock"
      viewBox="0 0 1920 1080"
      role="timer"
      aria-label={`현재 시간 ${formatClock(now)}`}
    >
      <rect x="870" y="12" width="180" height="64" fill="#000" />
      <text x="960" y="60" textAnchor="middle">
        {formatClock(now)}
      </text>
    </svg>
  );
}
