import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent,
} from "react";

const RIPPLE_DURATION_MS = 330;
const RIPPLE_EDGE_INSET_DP = 10;

type TouchTargetProps = {
  className: string;
  label: string;
  disabled?: boolean;
  style?: CSSProperties;
  onActivate: () => void;
};

type Ripple = {
  id: number;
  x: number;
  y: number;
  diameter: number;
  edgeInset: number;
};

export default function TouchTarget({
  className,
  label,
  disabled = false,
  style,
  onActivate,
}: TouchTargetProps) {
  const [ripple, setRipple] = useState<Ripple | null>(null);
  const [activationPending, setActivationPending] = useState(false);
  const activationTimer = useRef<number | null>(null);

  useEffect(
    () => () => {
      if (activationTimer.current !== null) {
        window.clearTimeout(activationTimer.current);
      }
    },
    [],
  );

  const handlePointerDown = (event: PointerEvent<HTMLButtonElement>) => {
    if (disabled || activationPending) {
      return;
    }

    const bounds = event.currentTarget.getBoundingClientRect();
    const sceneWidth = event.currentTarget.closest(".scene-layers")
      ?.getBoundingClientRect().width;
    const logicalScale = sceneWidth ? sceneWidth / 1920 : 1;
    const edgeInset = Math.min(
      RIPPLE_EDGE_INSET_DP * logicalScale,
      bounds.height / 4,
    );
    const innerWidth = Math.max(1, bounds.width - edgeInset * 2);
    const innerHeight = Math.max(1, bounds.height - edgeInset * 2);
    const requestedX = event.clientX - bounds.left - edgeInset;
    const centeredX = Math.min(innerWidth, Math.max(0, requestedX));
    const centeredY = innerHeight / 2;
    const farthestX = Math.max(centeredX, innerWidth - centeredX);
    const farthestY = Math.max(centeredY, innerHeight - centeredY);
    const diameter = Math.max(24 * logicalScale, 2 * Math.hypot(farthestX, farthestY));

    setRipple({
      id: event.timeStamp,
      x: centeredX,
      y: centeredY,
      diameter,
      edgeInset,
    });
  };

  const handleClick = () => {
    if (disabled || activationPending) {
      return;
    }

    setActivationPending(true);
    activationTimer.current = window.setTimeout(() => {
      activationTimer.current = null;
      onActivate();
      setActivationPending(false);
    }, RIPPLE_DURATION_MS);
  };

  return (
    <button
      className={`touch-target ${className}`}
      type="button"
      aria-label={label}
      disabled={disabled || activationPending}
      style={style}
      onPointerDown={handlePointerDown}
      onClick={handleClick}
    >
      {ripple && (
        <span
          className="touch-ripple-boundary"
          style={{ inset: ripple.edgeInset }}
        >
          <span
            key={ripple.id}
            className="touch-ripple"
            style={{
              left: ripple.x,
              top: ripple.y,
              width: ripple.diameter,
              height: ripple.diameter,
            }}
            onAnimationEnd={() => setRipple(null)}
          />
        </span>
      )}
    </button>
  );
}
