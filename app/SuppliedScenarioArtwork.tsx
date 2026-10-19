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

function OfferTypography() {
  return (
    <g className="supplied-banner-typography" aria-hidden="true">
      <text className="supplied-banner-title" x="280" y="275">Beginner Care Pass 1회 체험권</text>
      <text className="supplied-banner-body" x="220" y="365">처음이라 낯선 도로에서도 더 안심하고 운전하세요.</text>
      <text className="supplied-banner-body" x="220" y="420">이번 주행 동안 초보 운전자를 위한 3가지 기능을 체험할 수 있습니다.</text>
      <text className="supplied-banner-feature-title" x="260" y="545">급가속 억제</text>
      <text className="supplied-banner-feature-detail" x="260" y="605">부드러운 출발로</text>
      <text className="supplied-banner-feature-detail" x="260" y="650">안전한 주행을 도와줍니다.</text>
      <text className="supplied-banner-feature-title" x="780" y="545">전방 안전거리 확대 안내</text>
      <text className="supplied-banner-feature-detail" x="780" y="605">적절한 차간거리를 유지하도록</text>
      <text className="supplied-banner-feature-detail" x="780" y="650">안전하게 미리 알려줍니다.</text>
      <text className="supplied-banner-feature-title" x="1300" y="545">IC·JC 경로 사전 안내</text>
      <text className="supplied-banner-feature-detail" x="1300" y="605">복잡한 분기점도</text>
      <text className="supplied-banner-feature-detail" x="1300" y="650">미리 알려드립니다.</text>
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

function AppliedTypography() {
  return (
    <g className="supplied-banner-typography" aria-hidden="true">
      <text className="supplied-banner-title" x="960" y="315" textAnchor="middle">Beginner Care Pass가 적용되었습니다</text>
      <text className="supplied-banner-body" x="960" y="375" textAnchor="middle">이번 주행 동안 아래 기능이 활성화됩니다.</text>
      <text className="supplied-banner-feature-title" x="640" y="480">급가속 억제</text>
      <text className="supplied-banner-feature-detail" x="640" y="530">부드러운 출발로 안전한 주행을 도와줍니다.</text>
      <text className="supplied-banner-feature-title" x="640" y="640">전방 안전거리 확대 안내</text>
      <text className="supplied-banner-feature-detail" x="640" y="690">적절한 차간거리를 유지하도록 안전하게 미리 안내합니다.</text>
      <text className="supplied-banner-feature-title" x="640" y="800">IC·JC 경로 사전 안내</text>
      <text className="supplied-banner-feature-detail" x="640" y="850">복잡한 분기점도 미리 알려드립니다.</text>
      <text className="supplied-banner-action" x="960" y="970" textAnchor="middle">확인</text>
    </g>
  );
}

function ActiveTypography({ exiting }: { exiting: boolean }) {
  const animationClass = exiting ? "trial-active-layer--exit" : "trial-active-layer--enter";
  return (
    <svg className={`scene-layer supplied-banner-typography ${animationClass}`} viewBox="0 0 1920 1080" aria-hidden="true">
      <text className="trial-active-title" x="95" y="665">Beginner Care Pass</text>
      <text className="supplied-banner-state" x="95" y="715">1회 체험권 사용 중</text>
      <text className="supplied-banner-detail" x="95" y="765">사용 일자 · 2026-10-07</text>
      <text className="supplied-banner-detail" x="95" y="810">사용 기능 · 주행 지원 3개 기능</text>
      <text className="supplied-banner-detail" x="95" y="865">기존 사용</text>
      <rect className="trial-active-subscription-button" x="195" y="832" width="140" height="46" rx="8" />
      <text className="trial-active-subscription-action" x="265" y="863" textAnchor="middle">구독 전환</text>
    </svg>
  );
}

export function TrialOfferArtwork({ exiting = false }: AnimatedArtworkProps) {
  return (
    <svg className={dialogClassName(exiting)} viewBox="0 0 1920 1080" role="img" aria-label="Beginner Care Pass 1회 체험권 제안">
      <image href={trialOfferUrl} x="0" y="0" width="1920" height="1080" preserveAspectRatio="xMidYMid meet" />
      <OfferTypography />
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

export function TrialAppliedArtwork({ exiting = false }: AnimatedArtworkProps) {
  return (
    <svg className={`${dialogClassName(exiting)} supplied-artwork-stage`} viewBox="0 0 1920 1080" role="img" aria-label="Beginner Care Pass 적용 완료">
      <image href={trialAppliedUrl} x="0" y="0" width="1920" height="1080" preserveAspectRatio="xMidYMid meet" />
      <AppliedTypography />
    </svg>
  );
}

export function TrialActiveArtwork({ exiting = false }: AnimatedArtworkProps) {
  const animationClass = exiting ? "trial-active-layer--exit" : "trial-active-layer--enter";
  return (
    <>
      <img className={`scene-layer trial-active-layer ${animationClass}`} src={trialActiveUrl} alt="" draggable={false} />
      <ActiveTypography exiting={exiting} />
    </>
  );
}
