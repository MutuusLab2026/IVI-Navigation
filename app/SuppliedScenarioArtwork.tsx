import type { CareFeatureCopy } from "./featureFlags";
import trialActiveUrl from "../assets/implementation/layers/source-refresh/Trial-active.svg?url";
import trialAppliedUrl from "../assets/implementation/layers/source-refresh/Trial-applied.svg?url";
import trialApplyingUrl from "../assets/implementation/layers/source-refresh/Trial-applying.svg?url";
import trialApplyingSpinnerUrl from "../assets/implementation/layers/source-refresh/Trial-applying-spinner.svg?url";
import trialOfferUrl from "../assets/implementation/layers/source-refresh/Trial-offer.svg?url";

type AnimatedArtworkProps = {
  exiting?: boolean;
};

function dialogClassName(exiting: boolean) {
  return `scene-layer trial-dialog-layer ${
    exiting ? "trial-dialog-layer--exit" : "trial-dialog-layer--enter"
  }`;
}

function typographyClassName(exiting: boolean) {
  return `${dialogClassName(exiting)} supplied-banner-typography`;
}

// The offer card lists only the Beginner Care features that are ON. The
// background drawing has three baked-in tiles, so they are covered and redrawn
// for the actual count (centred on the card).
const OFFER_TILE_W = 440;
const OFFER_TILE_GAP = 80;

function OfferTypography({ features }: { features: readonly CareFeatureCopy[] }) {
  const count = features.length;
  const total = count * OFFER_TILE_W + Math.max(count - 1, 0) * OFFER_TILE_GAP;
  const startX = 960 - total / 2;
  return (
    <g className="supplied-banner-typography" aria-hidden="true">
      <rect x="160" y="470" width="1600" height="250" fill="#1F2123" />
      {features.map((feature, index) => (
        <rect key={`tile-${feature.id}`} x={startX + index * (OFFER_TILE_W + OFFER_TILE_GAP)} y="480" width={OFFER_TILE_W} height="230" rx="12" fill="#303031" />
      ))}
      <text className="supplied-banner-title" x="280" y="275">Beginner Care Pass 1회 체험권</text>
      <text className="supplied-banner-body" x="220" y="365">처음이라 낯선 도로에서도 더 안심하고 운전하세요.</text>
      <text className="supplied-banner-body" x="220" y="420">{count > 0 ? `이번 주행 동안 초보 운전자를 위한 ${count}가지 기능을 체험할 수 있습니다.` : "이번 주행 동안 체험할 수 있는 기능이 없습니다."}</text>
      {features.map((feature, index) => {
        const x = startX + index * (OFFER_TILE_W + OFFER_TILE_GAP) + 40;
        return (
          <g key={feature.id}>
            <text className="supplied-banner-feature-title" x={x} y="545">{feature.title}</text>
            <text className="supplied-banner-feature-detail" x={x} y="605">{feature.offerLines[0]}</text>
            <text className="supplied-banner-feature-detail" x={x} y="650">{feature.offerLines[1]}</text>
          </g>
        );
      })}
      <text className="supplied-banner-action" x="220" y="850">1회 체험하기</text>
      <text className="supplied-banner-action supplied-banner-action--muted" x="425" y="850">취소</text>
    </g>
  );
}

function ApplyingTypography({ exiting }: { exiting: boolean }) {
  return (
    <svg className={typographyClassName(exiting)} viewBox="0 0 1920 1080" aria-hidden="true">
      <text className="supplied-banner-title" x="960" y="378" textAnchor="middle">Beginner Care Pass</text>
      <text className="supplied-banner-title" x="960" y="585" textAnchor="middle">차량 적용 중...</text>
      <text className="supplied-banner-body" x="960" y="657" textAnchor="middle">상품이 차량에 적용될 때까지 설치를 계속합니다.</text>
      <text className="supplied-banner-body" x="960" y="696" textAnchor="middle">적용 중에는 전방 카메라와 사운드를 포함한</text>
      <text className="supplied-banner-body" x="960" y="735" textAnchor="middle">모든 기능의 사용을 제한합니다.</text>
    </svg>
  );
}

// The applied card lists the features the operator turned ON. The background
// drawing has three baked-in rows, so they are covered and redrawn for the
// actual count (rows keep the 160 px rhythm and stay vertically centred).
// Each row ends in a switch the user can turn off, or in a lock for safety
// features (users cannot turn those off). App places touch targets on the rows
// with appliedRowTop().
export const APPLIED_ROW = { x: 570, width: 780, height: 135, pitch: 160 };
export const appliedRowTop = (count: number, index: number) => 430 + (3 - Math.min(count, 3)) * 80 + index * APPLIED_ROW.pitch;
// Switch / lock position inside a row (1920x1080 px): right end of the row.
export const APPLIED_SWITCH = { x: 1254, width: 76, height: 42 };

function UserSwitch({ top, on }: { top: number; on: boolean }) {
  const { x, width, height } = APPLIED_SWITCH;
  const y = top + 68 - height / 2;
  const thumbX = on ? x + width - height / 2 : x + height / 2;
  return (
    <g>
      <rect x={x} y={y} width={width} height={height} rx={height / 2} fill={on ? "#64B5F6" : "#55595E"} />
      <circle cx={thumbX} cy={y + height / 2} r={height / 2 - 4} fill={on ? "#FFFFFF" : "#C7C7C7"} />
    </g>
  );
}

function SafetyLock({ top }: { top: number }) {
  const cx = APPLIED_SWITCH.x + APPLIED_SWITCH.width / 2;
  const cy = top + 68;
  return (
    <g>
      <circle cx={cx} cy={cy} r="21" fill="#3A3D40" />
      <rect x={cx - 10} y={cy - 1} width="20" height="14" rx="3" fill="#9AA0A6" />
      <path d={`M${cx - 6} ${cy - 1} v-4.5 a6 6 0 0 1 12 0 v4.5`} fill="none" stroke="#9AA0A6" strokeWidth="3" strokeLinecap="round" />
    </g>
  );
}

function AppliedTypography({ features, userDisabled }: { features: readonly CareFeatureCopy[]; userDisabled: readonly string[] }) {
  const hasSwitch = features.some((feature) => !feature.safety);
  const hasLock = features.some((feature) => feature.safety);
  const note = [hasSwitch ? "스위치로 기능을 켜고 끌 수 있습니다." : "", hasLock ? "안전 기능은 끌 수 없습니다." : ""].filter(Boolean).join(" ");
  return (
    <g className="supplied-banner-typography" aria-hidden="true">
      <rect x="560" y="420" width="800" height="480" fill="#1F2123" />
      {features.map((feature, index) => {
        const top = appliedRowTop(features.length, index);
        return (
          <g key={feature.id}>
            <rect x={APPLIED_ROW.x} y={top} width={APPLIED_ROW.width} height={APPLIED_ROW.height} rx="12" fill="#303031" />
            {feature.safety ? <SafetyLock top={top} /> : <UserSwitch top={top} on={!userDisabled.includes(feature.id)} />}
          </g>
        );
      })}
      <text className="supplied-banner-title" x="960" y="315" textAnchor="middle">Beginner Care Pass가 적용되었습니다</text>
      <text className="supplied-banner-body" x="960" y="375" textAnchor="middle">이번 주행 동안 아래 기능이 활성화됩니다.</text>
      {features.map((feature, index) => {
        const top = appliedRowTop(features.length, index);
        const off = !feature.safety && userDisabled.includes(feature.id);
        return (
          <g key={`text-${feature.id}`} opacity={off ? 0.55 : 1}>
            <text className="supplied-banner-feature-title" x="640" y={top + 50}>{feature.title}</text>
            <text className="supplied-banner-feature-detail" x="640" y={top + 100}>{feature.detail}</text>
          </g>
        );
      })}
      {note && <text className="supplied-banner-note" x="960" y="922" textAnchor="middle">{note}</text>}
      <text className="supplied-banner-action" x="960" y="970" textAnchor="middle">확인</text>
    </g>
  );
}

function ActiveTypography({ exiting, featureCount }: { exiting: boolean; featureCount: number }) {
  const animationClass = exiting ? "trial-active-layer--exit" : "trial-active-layer--enter";
  return (
    <svg className={`scene-layer supplied-banner-typography ${animationClass}`} viewBox="0 0 1920 1080" aria-hidden="true">
      <text className="trial-active-title" x="95" y="665">Beginner Care Pass</text>
      <text className="supplied-banner-state" x="95" y="715">1회 체험권 사용 중</text>
      <text className="supplied-banner-detail" x="95" y="765">사용 일자 · 2026-10-07</text>
      <text className="supplied-banner-detail" x="95" y="810">사용 기능 · 주행 지원 {featureCount}개 기능</text>
    </svg>
  );
}

type FeatureArtworkProps = AnimatedArtworkProps & { features: readonly CareFeatureCopy[] };

export function TrialOfferArtwork({ exiting = false, features }: FeatureArtworkProps) {
  return (
    <svg className={dialogClassName(exiting)} viewBox="0 0 1920 1080" role="img" aria-label="Beginner Care Pass 1회 체험권 제안">
      <image href={trialOfferUrl} x="0" y="0" width="1920" height="1080" preserveAspectRatio="xMidYMid meet" />
      <OfferTypography features={features} />
    </svg>
  );
}

export function TrialApplyingArtwork({ exiting = false }: AnimatedArtworkProps) {
  return (
    <>
      <img className={`${dialogClassName(exiting)} supplied-artwork-stage`} src={trialApplyingUrl} alt="" draggable={false} />
      <ApplyingTypography exiting={exiting} />
      <svg className="scene-layer trial-applying-progress" viewBox="0 0 1920 1080" aria-hidden="true">
        <rect className="trial-applying-progress__fill" x="620" y="800" width="680" height="4" fill="#64B5F6" />
        <circle className="trial-applying-progress__thumb" cx="620" cy="802" r="8" fill="#64B5F6" />
      </svg>
      <img className="scene-layer trial-applying-spinner" src={trialApplyingSpinnerUrl} alt="" draggable={false} />
    </>
  );
}

export function TrialAppliedArtwork({ exiting = false, features, userDisabled = [] }: FeatureArtworkProps & { userDisabled?: readonly string[] }) {
  return (
    <svg className={`${dialogClassName(exiting)} supplied-artwork-stage`} viewBox="0 0 1920 1080" role="img" aria-label="Beginner Care Pass 적용 완료">
      <image href={trialAppliedUrl} x="0" y="0" width="1920" height="1080" preserveAspectRatio="xMidYMid meet" />
      <AppliedTypography features={features} userDisabled={userDisabled} />
    </svg>
  );
}

// 정차 중 정책 해제 안내(서버 상태 `deactivated`): 적용 완료 카드(TrialAppliedArtwork)와 같은 모양의 큰 가운데 카드.
// 위쪽 원형 아이콘(여기서는 전원이 꺼진 회색 원), 가운데 제목과 한 줄 설명, 해제된 기능 줄(적용 완료 카드와 같은 줄 모양, 이 창에서는 조작하지 않으므로 스위치 없음),
// 아래 가운데 `확인`. 패널은 배경 그림을 쓰지 않고 같은 크기·색으로 직접 그린다(제목·아이콘이 달라서 배경 그림의 글자와 겹치지 않게).
// 위치와 줄 간격은 적용 완료 카드와 같고(appliedRowTop), `확인`의 터치 영역도 같다(App이 `.activation-confirm`을 둔다).
export const POLICY_OFF_COPY = {
  title: "Beginner Care Pass가 해제되었어요",
  body: "이번 주행부터 아래 기능이 적용되지 않아요.",
  confirm: "확인",
};

export function PolicyOffArtwork({ exiting = false, features }: FeatureArtworkProps) {
  const { title, body, confirm } = POLICY_OFF_COPY;
  return (
    <svg
      className={`${dialogClassName(exiting)} supplied-artwork-stage`}
      viewBox="0 0 1920 1080"
      role="img"
      aria-label={`${title}. ${body} ${features.map((feature) => feature.title).join(", ")}`}
    >
      <defs>
        <filter id="policy-off-shadow" x="420" y="60" width="1080" height="970" filterUnits="userSpaceOnUse">
          <feDropShadow dx="0" dy="4" stdDeviation="6" floodColor="#000000" floodOpacity="0.45" />
        </filter>
      </defs>
      <g className="supplied-banner-typography">
        <rect x="440" y="80" width="1040" height="930" rx="16" fill="#1F2123" stroke="#1A202C" filter="url(#policy-off-shadow)" />
        <g transform="translate(960 208)" aria-hidden="true">
          <circle r="38.5" fill="#55595E" />
          <path d="M-11 -11 A16 16 0 1 0 11 -11" fill="none" stroke="#FFFFFF" strokeWidth="5" strokeLinecap="round" />
          <path d="M0 -22 V-3" fill="none" stroke="#FFFFFF" strokeWidth="5" strokeLinecap="round" />
        </g>
        <text className="supplied-banner-title" x="960" y="315" textAnchor="middle">{title}</text>
        <text className="supplied-banner-body" x="960" y="375" textAnchor="middle">{body}</text>
        {features.map((feature, index) => {
          const top = appliedRowTop(features.length, index);
          return (
            <g key={feature.id}>
              <rect x={APPLIED_ROW.x} y={top} width={APPLIED_ROW.width} height={APPLIED_ROW.height} rx="12" fill="#303031" />
              <text className="supplied-banner-feature-title" x="640" y={top + 50}>{feature.title}</text>
              <text className="supplied-banner-feature-detail" x="640" y={top + 100}>{feature.detail}</text>
            </g>
          );
        })}
        <text className="supplied-banner-action" x="960" y="970" textAnchor="middle">{confirm}</text>
      </g>
    </svg>
  );
}

export function TrialActiveArtwork({ exiting = false, featureCount }: AnimatedArtworkProps & { featureCount: number }) {
  const animationClass = exiting ? "trial-active-layer--exit" : "trial-active-layer--enter";
  return (
    <>
      <img className={`scene-layer trial-active-layer ${animationClass}`} src={trialActiveUrl} alt="" draggable={false} />
      <ActiveTypography exiting={exiting} featureCount={featureCount} />
    </>
  );
}
