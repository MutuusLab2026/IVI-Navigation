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
