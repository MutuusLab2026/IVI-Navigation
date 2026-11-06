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

type FeatureFlagContextValue = {
  features: FeatureFlags;
  applyFeatures: (value: unknown) => void;
};

const FeatureFlagContext = createContext<FeatureFlagContextValue>({
  features: ALL_ON,
  applyFeatures: () => {},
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
    <FeatureFlagContext.Provider value={{ features, applyFeatures }}>
      {children}
    </FeatureFlagContext.Provider>
  );
}

export const useFeatureFlags = () => useContext(FeatureFlagContext);
