// Icons for the notification cards (see `.hun-card` in main.css). They take
// their colour from `currentColor`.

export function WarningIcon() {
  return (
    <svg viewBox="0 0 48 48" aria-hidden="true">
      <path
        d="M24 6 43 40H5Z"
        fill="none"
        stroke="currentColor"
        strokeWidth="3.4"
        strokeLinejoin="round"
      />
      <path d="M24 18v10" stroke="currentColor" strokeWidth="3.8" strokeLinecap="round" />
      <circle cx="24" cy="34" r="2.3" fill="currentColor" />
    </svg>
  );
}

export function BranchIcon() {
  return (
    <svg viewBox="0 0 48 48" aria-hidden="true">
      <path
        d="M14 42V27Q14 19 22 19H31M25 9l10 10-10 10"
        fill="none"
        stroke="currentColor"
        strokeWidth="4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function CheckIcon() {
  return (
    <svg viewBox="0 0 48 48" aria-hidden="true">
      <path
        d="M10 25l9 9 19-21"
        fill="none"
        stroke="currentColor"
        strokeWidth="4.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function ShieldIcon() {
  return (
    <svg viewBox="0 0 48 48" aria-hidden="true">
      <path
        d="M24 5l16 6v12c0 10-7 17-16 20C15 40 8 33 8 23V11z"
        fill="none"
        stroke="currentColor"
        strokeWidth="3.6"
        strokeLinejoin="round"
      />
      <path
        d="M17 24l5 5 9-10"
        fill="none"
        stroke="currentColor"
        strokeWidth="3.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function StraightArrowIcon() {
  return (
    <svg viewBox="0 0 40 46" aria-hidden="true">
      <path d="M20 5 33 20H25V41H15V20H7Z" fill="currentColor" />
    </svg>
  );
}

export function RightArrowIcon() {
  return (
    <svg viewBox="0 0 40 46" aria-hidden="true">
      <path
        d="M10 42V27Q10 19 18 19H26M21 8l10 11-10 11"
        fill="none"
        stroke="currentColor"
        strokeWidth="5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

// Beginner Care Pass mark (B card badge): mint shield with a check. Fixed
// colours, independent of the card stage.
export function ShieldCheckIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M12 2.5l7.5 3v6c0 4.7-3.1 8.6-7.5 10-4.4-1.4-7.5-5.3-7.5-10v-6z" fill="#3dd6c0" />
      <path
        d="M8.2 12.2l2.6 2.6 5-5"
        fill="none"
        stroke="#16181a"
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

// A screen card (A1): solid stage-colour shapes with the mark cut out in the
// card colour, like the route banner's solid turn arrow.
export function WarningSolidIcon() {
  return (
    <svg viewBox="0 0 64 64" aria-hidden="true">
      <path
        d="M32 5 61 57H3Z"
        fill="currentColor"
        stroke="currentColor"
        strokeWidth="4"
        strokeLinejoin="round"
      />
      <rect x="29" y="22" width="6" height="19" rx="3" fill="#1F2123" />
      <circle cx="32" cy="48" r="3.6" fill="#1F2123" />
    </svg>
  );
}

export function CheckSolidIcon() {
  return (
    <svg viewBox="0 0 64 64" aria-hidden="true">
      <circle cx="32" cy="32" r="29" fill="currentColor" />
      <path
        d="M19 33l9 9 18-19"
        fill="none"
        stroke="#1F2123"
        strokeWidth="6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

// Kill Switch flow card (p1, K3): filled shield with the mark cut out. The cut
// colour changes with the surface underneath (card, status row or the blue
// progress fill), so it is a prop. `small` uses slightly heavier strokes for
// the 32 px status-row box.
const SHIELD_PATH = "M32 4 57 13V31C57 45 47 55 32 60 17 55 7 45 7 31V13Z";

type ShieldSolidIconProps = { cut?: string; small?: boolean };

export function ShieldPowerSolidIcon({ cut = "#1F2123", small = false }: ShieldSolidIconProps) {
  const width = small ? 6 : 5;
  return (
    <svg viewBox="0 0 64 64" aria-hidden="true">
      <path d={SHIELD_PATH} fill="currentColor" />
      <path
        d="M24.5 24.5A11 11 0 1 0 39.5 24.5"
        fill="none"
        stroke={cut}
        strokeWidth={width}
        strokeLinecap="round"
      />
      <path d={small ? "M32 18V31" : "M32 19V31"} stroke={cut} strokeWidth={width} strokeLinecap="round" />
    </svg>
  );
}

export function ShieldCheckSolidIcon({ cut = "#1F2123", small = false }: ShieldSolidIconProps) {
  return (
    <svg viewBox="0 0 64 64" aria-hidden="true">
      <path d={SHIELD_PATH} fill="currentColor" />
      <path
        d={small ? "M20 32l9 9 15-16" : "M21 32l8 8 15-16"}
        fill="none"
        stroke={cut}
        strokeWidth={small ? 7 : 6}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
