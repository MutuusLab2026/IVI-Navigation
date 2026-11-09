import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";

// Feature flags owned by the p1 screens. Defaults stay ON so a drive triggered
// only through TRIGGER.cmd behaves exactly as before the Unleash integration.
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
};

export const CARE_FEATURE_COPY: readonly CareFeatureCopy[] = [
  { id: "FEAT-00023", title: "급가속 억제", offerLines: ["부드러운 출발로", "안전한 주행을 도와줍니다."], detail: "부드러운 출발로 안전한 주행을 도와줍니다." },
  { id: "FEAT-00022", title: "전방 안전거리 확대 안내", offerLines: ["적절한 차간거리를 유지하도록", "안전하게 미리 알려줍니다."], detail: "적절한 차간거리를 유지하도록 안전하게 미리 안내합니다." },
  { id: "FEAT-00024", title: "IC·JC 경로 사전 안내", offerLines: ["복잡한 분기점도", "미리 알려드립니다."], detail: "복잡한 분기점도 미리 알려드립니다." },
];

export const careFeaturesOf = (ids: readonly string[]) => CARE_FEATURE_COPY.filter((feature) => ids.includes(feature.id));
export const careFeaturesOn = (features: FeatureFlags) => CARE_FEATURE_COPY.filter((feature) => features[feature.id]);

type FeatureFlagContextValue = {
  features: FeatureFlags;
  applyFeatures: (value: unknown) => void;
  // Features that were ON when Operation Web turned the policy off (server
  // `policy-features` event). The deactivation notice lists these.
  deactivatedFeatures: FeatureId[];
  applyDeactivatedFeatures: (value: unknown) => void;
};

const FeatureFlagContext = createContext<FeatureFlagContextValue>({
  features: ALL_ON,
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
  const [features, setFeatures] = useState<FeatureFlags>(ALL_ON);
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
    <FeatureFlagContext.Provider value={{ features, applyFeatures, deactivatedFeatures, applyDeactivatedFeatures }}>
      {children}
    </FeatureFlagContext.Provider>
  );
}

export const useFeatureFlags = () => useContext(FeatureFlagContext);
