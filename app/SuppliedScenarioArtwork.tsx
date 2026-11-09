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

// The applied card lists only the features that are ON. The background drawing
// has three baked-in rows, so they are covered and redrawn for the actual count
// (rows keep the 160 px rhythm and stay vertically centred).
function AppliedTypography({ features }: { features: readonly CareFeatureCopy[] }) {
  const firstTop = 430 + (3 - Math.min(features.length, 3)) * 80;
  return (
    <g className="supplied-banner-typography" aria-hidden="true">
      <rect x="560" y="420" width="800" height="480" fill="#1F2123" />
      {features.map((feature, index) => {
        const top = firstTop + index * 160;
        return (
          <g key={feature.id}>
            <rect x="570" y={top} width="780" height="135" rx="12" fill="#303031" />
            <circle cx="1270" cy={top + 68} r="19.5" fill="#64B5F6" />
            <path d={`M1262 ${top + 68} l5.5 5.5 l11 -11`} fill="none" stroke="#FFFFFF" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round" />
          </g>
        );
      })}
      <text className="supplied-banner-title" x="960" y="315" textAnchor="middle">Beginner Care Pass가 적용되었습니다</text>
      <text className="supplied-banner-body" x="960" y="375" textAnchor="middle">이번 주행 동안 아래 기능이 활성화됩니다.</text>
      {features.map((feature, index) => (
        <g key={`text-${feature.id}`}>
          <text className="supplied-banner-feature-title" x="640" y={firstTop + 50 + index * 160}>{feature.title}</text>
          <text className="supplied-banner-feature-detail" x="640" y={firstTop + 100 + index * 160}>{feature.detail}</text>
        </g>
      ))}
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

export function TrialAppliedArtwork({ exiting = false, features }: FeatureArtworkProps) {
  return (
    <svg className={`${dialogClassName(exiting)} supplied-artwork-stage`} viewBox="0 0 1920 1080" role="img" aria-label="Beginner Care Pass 적용 완료">
      <image href={trialAppliedUrl} x="0" y="0" width="1920" height="1080" preserveAspectRatio="xMidYMid meet" />
      <AppliedTypography features={features} />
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
