export type DrivingReportData = {
  scoreText: string;
  durationText: string;
  distanceText: string;
  rapidAccelerationCountText: string;
  suppressionInterventionCountText: string;
  followingCautionCountText: string;
  followingDangerCountText: string;
  icjcGuidanceCountText: string;
  icjcCorrectEntryCountText: string;
};

type DrivingReportProps = {
  exiting?: boolean;
  report: DrivingReportData;
};

export default function DrivingReport({
  report,
  exiting = false,
}: DrivingReportProps) {
  return (
    <svg
      className={`driving-report ${
        exiting ? "driving-report--exit" : "driving-report--enter"
      }`}
      viewBox="0 0 1920 1080"
      role="img"
      aria-label="Beginner Care Pass 주행 리포트"
    >
      <text className="driving-report__title" x="193" y="208">
        Driving Report
      </text>
      <text className="driving-report__subtitle" x="193" y="263">
        Beginner Care Pass 1회 체험 결과
      </text>

      <text className="driving-report__summary-label" x="193" y="337">
        종합 점수
      </text>
      <text className="driving-report__summary-value" x="193" y="389">
        {report.scoreText} 점
      </text>
      <text className="driving-report__summary-label" x="500" y="337">
        주행 시간
      </text>
      <text className="driving-report__summary-value" x="500" y="389">
        {report.durationText}
      </text>
      <text className="driving-report__summary-label" x="807" y="337">
        주행 거리
      </text>
      <text className="driving-report__summary-value" x="807" y="389">
        {report.distanceText}
      </text>

      <text className="driving-report__section-title" x="193" y="483">
        주행 지원 기능 요약
      </text>

      <text className="driving-report__feature-title" x="193" y="542">
        급가속 억제
      </text>
      <text className="driving-report__feature-detail" x="193" y="586">
        급가속 발생 {report.rapidAccelerationCountText}회
      </text>
      <text className="driving-report__feature-detail" x="193" y="626">
        억제 개입 {report.suppressionInterventionCountText}회
      </text>

      <text className="driving-report__feature-title" x="700" y="542">
        전방 안전거리 확대 안내
      </text>
      <text className="driving-report__feature-detail" x="700" y="586">
        주의 진입 {report.followingCautionCountText}회
      </text>
      <text className="driving-report__feature-detail" x="700" y="626">
        위험 진입 {report.followingDangerCountText}회
      </text>

      <text className="driving-report__feature-title" x="1210" y="542">
        IC·JC 경로 사전안내
      </text>
      <text className="driving-report__feature-detail" x="1210" y="586">
        안내 {report.icjcGuidanceCountText}회
      </text>
      <text className="driving-report__feature-detail" x="1210" y="626">
        정상 경로 진입 {report.icjcCorrectEntryCountText}회
      </text>

      <text className="driving-report__subscription-question" x="193" y="800">
        Beginner Care Pass 정식 구독으로 전환하시겠습니까?
      </text>
      <text
        className="driving-report__action"
        x="303"
        y="868"
        textAnchor="middle"
      >
        구독 전환하기
      </text>
      <text
        className="driving-report__action"
        x="500"
        y="868"
        textAnchor="middle"
      >
        나중에
      </text>
    </svg>
  );
}
