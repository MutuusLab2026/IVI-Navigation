import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";

// Feature flags owned by the p1 screens. Defaults stay ON so a drive triggered
// only through TRIGGER.cmd behaves exactly as before the per-Feature control.
export const FEATURE_IDS = ["FEAT-00022", "FEAT-00023", "FEAT-00024"] as const;
export type FeatureId = (typeof FEATURE_IDS)[number];
export type FeatureFlags = Record<FeatureId, boolean>;

const ALL_ON: FeatureFlags = {
  "FEAT-00022": true,
  "FEAT-00023": true,
  "FEAT-00024": true,
};

// Wording of the Beginner Care Pass features, in the order the cards list them.
// The offer/applied/active cards and the deactivation notice list only the
// features that are ON, so a policy turned on with two of three features does
// not promise the third one.
export type CareFeatureCopy = {
  id: FeatureId;
  title: string;
  offerLines: readonly [string, string];
  detail: string;
  // 안전 기능(ASIL 등급이 있는 기능): 사용자가 차량 화면에서 끌 수 없다. 끌 수 있는 것은 비안전 기능(QM)뿐이다.
  safety: boolean;
};

export const CARE_FEATURE_COPY: readonly CareFeatureCopy[] = [
  { id: "FEAT-00023", title: "급가속 억제", offerLines: ["부드러운 출발로", "안전한 주행을 도와줍니다."], detail: "부드러운 출발로 안전한 주행을 도와줍니다.", safety: true },
  { id: "FEAT-00022", title: "전방 안전거리 확대 안내", offerLines: ["적절한 차간거리를 유지하도록", "안전하게 미리 알려줍니다."], detail: "적절한 차간거리를 유지하도록 안전하게 미리 안내합니다.", safety: true },
  { id: "FEAT-00024", title: "IC·JC 경로 사전 안내", offerLines: ["복잡한 분기점도", "미리 알려드립니다."], detail: "복잡한 분기점도 미리 알려드립니다.", safety: false },
];

export const careFeaturesOf = (ids: readonly string[]) => CARE_FEATURE_COPY.filter((feature) => ids.includes(feature.id));
export const careFeaturesOn = (features: FeatureFlags) => CARE_FEATURE_COPY.filter((feature) => features[feature.id]);

type FeatureFlagContextValue = {
  // 실제로 동작하는 기능: 운영자 Flag(operatorFeatures)에서 사용자가 직접 끈 기능(userDisabled)을 뺀 값.
  features: FeatureFlags;
  operatorFeatures: FeatureFlags;
  // 사용자가 차량 화면(체험권 적용 완료 카드)에서 끈 기능(서버 `user-features` event).
  userDisabled: FeatureId[];
  applyUserDisabled: (value: unknown) => void;
  applyFeatures: (value: unknown) => void;
  // Features that were ON when Operation Web turned the policy off (server
  // `policy-features` event). The deactivation notice lists these.
  deactivatedFeatures: FeatureId[];
  applyDeactivatedFeatures: (value: unknown) => void;
};

const FeatureFlagContext = createContext<FeatureFlagContextValue>({
  features: ALL_ON,
  operatorFeatures: ALL_ON,
  userDisabled: [],
  applyUserDisabled: () => {},
  applyFeatures: () => {},
  deactivatedFeatures: [...FEATURE_IDS],
  applyDeactivatedFeatures: () => {},
});

export function normalizeFeatureFlags(value: unknown): FeatureFlags {
  const next = { ...ALL_ON };
  if (!value || typeof value !== "object" || Array.isArray(value)) return next;
  for (const id of FEATURE_IDS) {
    const candidate = (value as Record<string, unknown>)[id];
    if (typeof candidate === "boolean") next[id] = candidate;
  }
  return next;
}

// One provider for the whole app: the initial GET /mock/features covers a
// reload, then App forwards the SSE `features` event through applyFeatures.
export function FeatureFlagProvider({ children }: { children: ReactNode }) {
  const [operatorFeatures, setFeatures] = useState<FeatureFlags>(ALL_ON);
  const [userDisabled, setUserDisabled] = useState<FeatureId[]>([]);
  const applyUserDisabled = useCallback((value: unknown) => {
    if (!Array.isArray(value)) return;
    setUserDisabled(FEATURE_IDS.filter((id) => value.includes(id)));
  }, []);
  const features = useMemo<FeatureFlags>(() => {
    const effective = { ...operatorFeatures };
    for (const id of userDisabled) effective[id] = false;
    return effective;
  }, [operatorFeatures, userDisabled]);
  const [deactivatedFeatures, setDeactivatedFeatures] = useState<FeatureId[]>([...FEATURE_IDS]);
  const applyDeactivatedFeatures = useCallback((value: unknown) => {
    if (!Array.isArray(value)) return;
    setDeactivatedFeatures(FEATURE_IDS.filter((id) => value.includes(id)));
  }, []);
  const applyFeatures = useCallback((value: unknown) => {
    setFeatures(normalizeFeatureFlags(value));
  }, []);

  useEffect(() => {
    let cancelled = false;
    void fetch("/mock/features", { cache: "no-store" })
      .then(async (response) => {
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        return (await response.json()) as unknown;
      })
      .then((value) => {
        if (!cancelled) applyFeatures(value);
      })
      .catch(() => {
        // The mock server always starts with every feature ON.
      });
    return () => {
      cancelled = true;
    };
  }, [applyFeatures]);

  return (
    <FeatureFlagContext.Provider value={{ features, operatorFeatures, userDisabled, applyUserDisabled, applyFeatures, deactivatedFeatures, applyDeactivatedFeatures }}>
      {children}
    </FeatureFlagContext.Provider>
  );
}

export const useFeatureFlags = () => useContext(FeatureFlagContext);
