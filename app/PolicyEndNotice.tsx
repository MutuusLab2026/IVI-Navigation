import { ShieldPowerSolidIcon } from "./HunIcons";

// 주행 중에 정책이 꺼졌을 때(서버 `policy-end` 이벤트)의 안내. 주행과 기능은 그대로 두고 잠깐 보여 준다.
// 정차 중 정책 해제 안내는 적용 완료 카드와 같은 모양의 큰 카드(PolicyOffArtwork, SuppliedScenarioArtwork.tsx)로 따로 있다.
// 모양은 Kill 카드(KillFlowCard)와 같다: 어두운 카드(#1f2123), 얇은 테두리(#444746), 둥근 모서리, 왼쪽 위의 전원 방패 아이콘(그 아래는 비워 둔다),
// 오른쪽에 제목과 본문을 같은 왼쪽 선으로 정렬, 부드러운 나타남. 내비게이션을 가리지 않게 화면 위쪽 오른쪽 끝에 붙여 두고 확인 버튼은 없다.
// 서버가 몇 초(IVI_POLICY_END_NOTICE_MS, 기본 10초) 뒤에 스스로 거둔다.
// 문구는 한곳에 모은다(Kill 카드처럼 부드러운 해요체).
export const POLICY_END_COPY = {
  title: "Beginner Care Pass가 해제되었어요",
  body: ["이번 주행까지는 기능이 그대로 적용돼요.", "다음 정차 이후부터는 적용되지 않아요."],
};

export default function PolicyEndNotice() {
  const { title, body } = POLICY_END_COPY;
  return (
    <div className="hun-layer policy-end-layer">
      <section className="policy-end-card" role="status" aria-live="polite" aria-label={`${title}. ${body.join(" ")}`}>
        <span className="policy-end-card__icon"><ShieldPowerSolidIcon /></span>
        <div className="policy-end-card__copy">
          <div className="policy-end-card__title">{title}</div>
          <div className="policy-end-card__body">
            {body.map((line) => <div key={line}>{line}</div>)}
          </div>
        </div>
      </section>
    </div>
  );
}
