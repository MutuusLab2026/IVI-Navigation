// p1 policy deactivation notice (Operation Web turned the policy, or one of
// its Feature Flags, off while the activated home screen was shown). One
// card centred on the whole 1920x1080 screen (960, 540), in the legacy Kill
// "기능 중지" card format (SafeDefaultNotification: 1520 wide at x 200, rx 16,
// #1F2123, title 42/600, body 28, last line 24, no icon, no dim) with the
// three switched-off features as bullet lines and a "확인" action at the
// bottom left (text column). Server state `deactivated` stays until "확인"
// (/mock/action/deactivated-confirm) or reset, then `default`.
// The title always names the pass ("Beginner Care Pass"); the `policyName`
// Operation Web sends is kept by the server for the record only.
// Wording in one place.
export const POLICY_DEACTIVATED_COPY = {
  title: "Beginner Care Pass가 해제되었습니다",
  body: "운영 정책 변경에 따라 이번 주행부터 아래 기능이 적용되지 않습니다.",
  last: "기본 주행 기능은 그대로 이용하실 수 있습니다.",
  action: "확인",
};

// 주행 중에 정책이 꺼졌을 때(서버 `policy-end` 이벤트)의 안내. 같은 카드를 쓰되 기능 목록 없이 문구만 다르다.
// 주행과 기능은 그대로 두고 "확인"을 누를 때까지 보인다. 정책이 다시 켜지면(offer) 서버가 거둔다.
export const POLICY_END_COPY = {
  title: "Beginner Care Pass가 해제되었습니다",
  body: "정책이 비활성화되어 이번 주행까지만 기능이 적용됩니다.",
  last: "다음 정차 이후부터는 기능이 적용되지 않습니다.",
  action: "확인",
};

// Card geometry in 1920 px (v5 mockup, legacy Kill card rhythm). Baseline
// steps: top→title 80, title→body 75, body→1st bullet 60, bullet→bullet 48,
// bullet→last line 75, last line→"확인" 84, "확인"→bottom 60. Bullet dot +32,
// bullet text +60 from the text column (x 264).
const CARD_X = 200;
const CARD_W = 1520;
const TEXT_X = CARD_X + 64;
const TITLE_Y = 80;
const BODY_Y = TITLE_Y + 75;

// The card lists only the features that were ON when the policy was turned
// off, so its height (and the "확인" touch area) follows the bullet count.
function layoutFor(featureCount: number) {
  const bulletY = Array.from({ length: featureCount }, (_, index) => BODY_Y + 60 + 48 * index);
  const lastY = (featureCount > 0 ? bulletY[featureCount - 1] : BODY_Y - 15) + 75;
  const actionY = lastY + 84;
  const cardH = actionY + 60; // 530 for three bullets
  const cardTop = Math.round(540 - cardH / 2); // 275 for three bullets
  return { bulletY, lastY, actionY, cardH, cardTop };
}

// "확인" touch area, same size as the activation card's (176x70), centred on
// the word ("확인" at 28 px is about 56 wide; its visual centre sits ~10 px
// above the baseline). In 1920x1080 px; App places the TouchTarget with it.
export const policyDeactivatedActionRect = (featureCount: number) => {
  const layout = layoutFor(featureCount);
  return {
    x: TEXT_X + 28 - 176 / 2,
    y: layout.cardTop + layout.actionY - 10 - 70 / 2,
    width: 176,
    height: 70,
  };
};

type PolicyDeactivatedBannerProps = {
  // Titles of the features that were ON when the policy was turned off.
  features: readonly string[];
  // Closing after "확인": Kill card exit (warning-hun-exit, 250 ms).
  exiting?: boolean;
  // 문구(기본은 해제 안내, 주행 중 안내는 POLICY_END_COPY).
  copy?: typeof POLICY_DEACTIVATED_COPY;
};

export default function PolicyDeactivatedBanner({ features, exiting = false, copy = POLICY_DEACTIVATED_COPY }: PolicyDeactivatedBannerProps) {
  const { bulletY, lastY, actionY, cardH, cardTop } = layoutFor(features.length);
  return (
    <svg
      className="policy-off-hun"
      viewBox="0 0 1920 1080"
      role="status"
      aria-live="polite"
      aria-label={`${copy.title}. ${copy.body} ${features.join(", ")}. ${copy.last}`}
    >
      <g className={`policy-off-hun__card${exiting ? " policy-off-hun__card--exit" : ""}`}>
        <rect x={CARD_X} y={cardTop} width={CARD_W} height={cardH} rx="16" fill="#1F2123" />
        <text className="policy-off-hun__title" x={TEXT_X} y={cardTop + TITLE_Y}>{copy.title}</text>
        <text className="policy-off-hun__body" x={TEXT_X} y={cardTop + BODY_Y}>{copy.body}</text>
        {features.map((feature, index) => (
          <g key={feature}>
            <text className="policy-off-hun__body" x={TEXT_X + 32} y={cardTop + bulletY[index]}>•</text>
            <text className="policy-off-hun__body" x={TEXT_X + 60} y={cardTop + bulletY[index]}>{feature}</text>
          </g>
        ))}
        <text className="policy-off-hun__secondary" x={TEXT_X} y={cardTop + lastY}>{copy.last}</text>
        <text className="supplied-banner-action" x={TEXT_X} y={cardTop + actionY}>{copy.action}</text>
      </g>
    </svg>
  );
}
