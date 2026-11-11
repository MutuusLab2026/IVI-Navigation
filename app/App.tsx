import { useCallback, useEffect, useRef, useState } from "react";
import defaultStaticShellUrl from "../assets/implementation/layers/Default-static-shell.svg?url";
import defaultMapOverlayUrl from "../assets/implementation/layers/Default-map-overlay.svg?url";
import destinationDialogPanelUrl from "../assets/implementation/layers/Destination-dialog-panel.svg?url";
import destinationSearchPanelUrl from "../assets/implementation/layers/Destination-search-panel.svg?url";
import drivingStaticShellUrl from "../assets/implementation/layers/Driving-static-shell.svg?url";
import mapOverviewStaticShellUrl from "../assets/implementation/layers/Map-overview-static-shell.svg?url";
import userAvatarUrl from "../assets/implementation/icons/Aosp-default-user.svg?url";
import drivingReportPreview from "../config/driving-report-preview.json";
import followingDistancePreview from "../config/following-distance-preview.json";
import guidancePreview from "../config/guidance-preview.json";
import icjcPreview from "../config/icjc-preview.json";
import scenarioTiming from "../config/scenario-timing.json";
import drive3dConfig from "../config/drive-3d.json";
import Drive3DLayer, { type BeginnerCareRefs, type Drive3DStatus } from "./Drive3DLayer";
import { careFeaturesOf, careFeaturesOn, useFeatureFlags } from "./featureFlags";
import DrivingReport, { type DrivingReportData } from "./DrivingReport";
import DecorativeTouchLayer, {
  type DecorativeTouchVariant,
} from "./DecorativeTouchLayer";
import FollowingDistanceDanger, { type Stage as FollowingStage } from "./FollowingDistanceDanger";
import GoogleMapLayer from "./GoogleMapLayer";
import KillFlowCard, { type KillFlowStage } from "./KillFlowCard";
import PolicyDeactivatedBanner, { POLICY_END_COPY, policyDeactivatedActionRect } from "./PolicyDeactivatedBanner";
import {
  ICJC_DONE_HOLD_MS,
  IcJcDoneCardA,
  IcJcDoneCardB,
  useIcJcStage,
  type IcJcStage,
} from "./IcJcGuidance";
import RouteBanner, { RouteBannerIcJcA, RouteBannerIcJcB, type BannerManeuver } from "./RouteBanner";
import { guidanceAfterIcjcPassed } from "./drive3dModel";
import type { NavigationGuidanceData } from "./navigationGuidanceModel";
import NavigationGuidance from "./NavigationGuidance";
import SafeDefaultNotification from "./SafeDefaultNotification";
import SystemClock from "./SystemClock";
import {
  TrialActiveArtwork,
  TrialAppliedArtwork,
  TrialApplyingArtwork,
  TrialOfferArtwork,
  APPLIED_ROW,
  APPLIED_SWITCH,
  appliedRowTop,
} from "./SuppliedScenarioArtwork";
import TouchTarget from "./TouchTarget";

// The dispatcher opens each cell of the 3×3 wall with `?wall=1`.
const wallMode =
  typeof window !== "undefined" &&
  new URLSearchParams(window.location.search).get("wall") === "1";

type ScenarioState =
  | "default"
  | "panel-reference"
  | "offer"
  | "activation-applying"
  | "activation-confirmed"
  | "active"
  | "deactivated"
  | "map-overview"
  | "destination-overview"
  | "driving"
  | "icjc-approach"
  | "following-distance-alert"
  | "feature-problem-notification"
  | "kill-applying"
  | "kill-applied"
  | "safe-default-driving"
  | "safe-default"
  | "driving-report";

const scenarioStates = new Set<ScenarioState>([
  "default",
  "panel-reference",
  "offer",
  "activation-applying",
  "activation-confirmed",
  "active",
  "deactivated",
  "map-overview",
  "destination-overview",
  "driving",
  "icjc-approach",
  "following-distance-alert",
  "feature-problem-notification",
  "kill-applying",
  "kill-applied",
  "safe-default-driving",
  "safe-default",
  "driving-report",
]);

const interactionExitDurationMs: Partial<Record<ScenarioState, number>> = {
  offer: 180,
  "activation-applying": 180,
  "activation-confirmed": 180,
  active: 180,
  // Policy notice "확인": the Kill card exit (warning-hun-exit) before default.
  deactivated: scenarioTiming.hunExitMs,
  "driving-report": 200,
};

const waitFor = (durationMs: number) =>
  new Promise<void>((resolve) => window.setTimeout(resolve, durationMs));

function formatDuration(durationSeconds: number) {
  const roundedSeconds = Math.round(durationSeconds);
  const minutes = Math.floor(roundedSeconds / 60);
  const seconds = roundedSeconds % 60;
  return `${minutes}분 ${seconds}초`;
}

function buildDrivingReport(
  durationSeconds: number,
  distanceMeters: number,
): DrivingReportData {
  const rapidAccelerationCount = 0;
  const suppressionInterventionCount = 0;
  const followingCautionCount = 1;
  const followingDangerCount = 0;
  const icjcGuidanceCount = 1;
  const icjcCorrectEntryCount = 1;
  const missedIcjcEntryCount = Math.max(
    0,
    icjcGuidanceCount - icjcCorrectEntryCount,
  );

  // Demo-only score: 100 - rapid acceleration 5 - caution 3
  // - danger 10 - missed IC/JC entry 5. Counts come from this fixed scenario.
  const score = Math.max(
    0,
    100 -
      rapidAccelerationCount * 5 -
      followingCautionCount * 3 -
      followingDangerCount * 10 -
      missedIcjcEntryCount * 5,
  );

  return {
    scoreText: String(score),
    durationText: formatDuration(durationSeconds),
    distanceText: `${(distanceMeters / 1000).toFixed(1)} km`,
    rapidAccelerationCountText: String(rapidAccelerationCount),
    suppressionInterventionCountText: String(suppressionInterventionCount),
    followingCautionCountText: String(followingCautionCount),
    followingDangerCountText: String(followingDangerCount),
    icjcGuidanceCountText: String(icjcGuidanceCount),
    icjcCorrectEntryCountText: String(icjcCorrectEntryCount),
  };
}

const toBannerManeuver = (maneuver: string): BannerManeuver =>
  /RIGHT/i.test(maneuver) ? "RIGHT" : /LEFT/i.test(maneuver) ? "LEFT" : "STRAIGHT";

type AppProps = {
  // Driving map: "2d" on A screens (variant a), "3d" on B screens (variant b).
  view?: "3d" | "2d";
  // Screen instance from /runtime-config: p1 (feature control) or s01..s09
  // (A/B slots).
  instance?: string;
};

export default function App({ view = "3d", instance = "" }: AppProps) {
  const { features, operatorFeatures, userDisabled, applyUserDisabled, applyFeatures, deactivatedFeatures, applyDeactivatedFeatures } = useFeatureFlags();
  // Cards list only the Beginner Care features that are ON (offer, applied,
  // active); the deactivation notice lists the ones that were ON when the
  // policy was turned off.
  const careFeatures = careFeaturesOn(features);
  // The applied card lists everything the operator turned ON (also what the user switched off,
  // so it can be switched back on).
  const operatorCareFeatures = careFeaturesOn(operatorFeatures);
  const deactivatedCareFeatures = careFeaturesOf(deactivatedFeatures);
  const deactivatedActionRect = policyDeactivatedActionRect(deactivatedCareFeatures.length);
  const followingDistanceEnabled = features["FEAT-00022"];
  const icjcEnabled = features["FEAT-00024"];
  const [scenario, setScenario] = useState<ScenarioState>("default");
  // 주행 중 정책이 꺼졌다는 안내(서버 `policy-end`). 주행·기능은 그대로 두고 "확인"까지 배너만 보인다.
  const [policyEndVisible, setPolicyEndVisible] = useState(false);
  const policyEndActionRect = policyDeactivatedActionRect(0);
  const [navigationGuidance, setNavigationGuidance] =
    useState<NavigationGuidanceData>(guidancePreview);
  const [drivingReport, setDrivingReport] =
    useState<DrivingReportData>(drivingReportPreview);
  const [touchPending, setTouchPending] = useState(false);
  const [interactionExitScenario, setInteractionExitScenario] =
    useState<ScenarioState | null>(null);
  const [transientExitScenario, setTransientExitScenario] =
    useState<ScenarioState | null>(null);
  const [drive3dStatus, setDrive3dStatus] = useState<Drive3DStatus>("loading");
  // A/B 화면은 2d로 시작하고, 서버가 start에서 보내는 view 이벤트로 3d로 전환한다.
  const [currentView, setCurrentView] = useState<"3d" | "2d">(view);
  useEffect(() => {
    setCurrentView(view);
  }, [view]);
  const isAbSlot = /^s\d+$/.test(instance);
  // B (Beginner Care) design: every screen showing the 3D view, i.e. the B
  // slots and p1 (feature control, always 3D, B from the start whether the
  // trial pass is active or not). Same card, screen effects, road chevrons,
  // lead-car colour and IC/JC card + lane highlight on both.
  const beginnerCare = currentView === "3d";
  // A screen: an A/B slot showing the 2D view. Plain route-banner style card,
  // no screen effects. Every other screen uses the B cards (the original p1
  // cards were removed 2026-11-04); the B screen effects need the 3D view
  // (`beginnerCare`), so p1 on a manual 2D view gets the B cards only.
  const abStandard = isAbSlot && currentView === "2d";
  // Following-distance card stage, lifted for the B screen effects. The 3D
  // frame loop reads it through the ref and writes the danger breathing.
  const [fdStage, setFdStage] = useState<FollowingStage | null>(null);
  const [fdTone, setFdTone] = useState<"caution" | "danger">("caution");
  const [fdFlash, setFdFlash] = useState(0);
  // Distance (m) to the lead car reported by the 3D view; the card shows it so card and lane colour agree.
  const [followingGap, setFollowingGap] = useState<number | null>(null);
  const fdStageRef = useRef<FollowingStage | null>(null);
  const fdFxRef = useRef<HTMLDivElement>(null);
  const fdCardGlowRef = useRef<HTMLDivElement>(null);
  const fdCardRef = useRef<HTMLDivElement>(null);
  const icjcStageRef = useRef<IcJcStage | null>(null);
  const [beginnerCareRefs] = useState<BeginnerCareRefs>(() => ({
    stage: fdStageRef,
    fx: fdFxRef,
    cardGlow: fdCardGlowRef,
    card: fdCardRef,
    icjcStage: icjcStageRef,
  }));
  const handleFdStage = useCallback((stage: FollowingStage | null) => {
    const previous = fdStageRef.current;
    fdStageRef.current = stage;
    setFdStage(stage);
    if (stage === "caution" || stage === "danger") setFdTone(stage);
    // Optional green flash once on recovering to normal (default off).
    if (stage === "normal" && previous && previous !== "normal" && drive3dConfig.distanceStages.beginnerCare.recoveryFlash) {
      setFdFlash((count) => count + 1);
    }
  }, []);
  // Turning the following-distance feature off drops the current card stage so
  // the B cue, road colour and card glow return to the normal drive at once.
  useEffect(() => {
    if (followingDistanceEnabled) return;
    fdStageRef.current = null;
    setFdStage(null);
    setFdTone("caution");
  }, [followingDistanceEnabled]);
  const handlePlaybackStop = useCallback(
    ({
      durationSeconds,
      distanceMeters,
    }: {
      durationSeconds: number;
      distanceMeters: number;
    }) => {
      setDrivingReport(buildDrivingReport(durationSeconds, distanceMeters));
      void fetch("/mock/action/playback-stopped", { method: "POST" }).then(
        (response) => {
          if (!response.ok) {
            throw new Error(`HTTP ${response.status}`);
          }
        },
      ).catch((error: unknown) => {
        console.error("[IVI MOCK] Playback-stop action failed.", error);
      });
    },
    [],
  );

  const handleProgressChange = useCallback(
    ({
      durationSeconds,
      distanceMeters,
    }: {
      durationSeconds: number;
      distanceMeters: number;
    }) => {
      setDrivingReport(buildDrivingReport(durationSeconds, distanceMeters));
    },
    [],
  );

  // Car has come to a full stop after the feature-problem notice: the server
  // starts applying the Kill Switch (5 s), shows the done notice (4 s) and
  // then resumes the drive as safe-default-driving.
  const handleStoppedForNotice = useCallback(() => {
    void fetch("/mock/action/notice-stopped", { method: "POST" }).then((response) => {
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
    }).catch((error: unknown) => {
      console.error("[IVI MOCK] Notice-stopped action failed.", error);
    });
  }, []);

  // User turns a non-safety feature on/off on the applied card. The server answers with the new
  // list through the `user-features` event; a rejected request (409) changes nothing.
  const postUserFeature = useCallback(async (featureId: string, enabled: boolean) => {
    try {
      const response = await fetch("/mock/action/user-feature", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ featureId, enabled }),
      });
      if (!response.ok && response.status !== 409) throw new Error(`HTTP ${response.status}`);
    } catch (error: unknown) {
      console.error("[IVI MOCK] User feature action failed.", error);
    }
  }, []);

  const handleIcjcApproach = useCallback(() => {
    void fetch("/mock/action/icjc-progress", { method: "POST" }).then(
      (response) => {
        if (!response.ok) {
          throw new Error(`HTTP ${response.status}`);
        }
      },
    ).catch((error: unknown) => {
      console.error("[IVI MOCK] IC/JC progress action failed.", error);
    });
  }, []);

  useEffect(() => {
    const events = new EventSource("/events");
    const updateScenario = (event: MessageEvent<string>) => {
      if (scenarioStates.has(event.data as ScenarioState)) {
        setInteractionExitScenario(null);
        setTransientExitScenario(null);
        setScenario(event.data as ScenarioState);
      }
    };
    const startTransientExit = (event: MessageEvent<string>) => {
      if (scenarioStates.has(event.data as ScenarioState)) {
        setTransientExitScenario(event.data as ScenarioState);
      }
    };
    const updateView = (event: MessageEvent<string>) => {
      if (event.data === "2d" || event.data === "3d") {
        setCurrentView(event.data);
      }
    };
    const updateFeatures = (event: MessageEvent<string>) => {
      try {
        applyFeatures(JSON.parse(event.data) as unknown);
      } catch {
        // Keep the last known flags when the payload is not JSON.
      }
    };
    events.addEventListener("scenario", updateScenario as EventListener);
    events.addEventListener("transient-exit", startTransientExit as EventListener);
    events.addEventListener("view", updateView as EventListener);
    events.addEventListener("features", updateFeatures as EventListener);
    const updatePolicyFeatures = (event: MessageEvent<string>) => {
      try {
        applyDeactivatedFeatures(JSON.parse(event.data) as unknown);
      } catch {
        // Keep the last known list when the payload is not JSON.
      }
    };
    events.addEventListener("policy-features", updatePolicyFeatures as EventListener);
    const updateUserFeatures = (event: MessageEvent<string>) => {
      try {
        applyUserDisabled(JSON.parse(event.data) as unknown);
      } catch {
        // Keep the last known list when the payload is not JSON.
      }
    };
    events.addEventListener("user-features", updateUserFeatures as EventListener);
    const updatePolicyEnd = (event: MessageEvent<string>) => {
      try {
        setPolicyEndVisible((JSON.parse(event.data) as { show?: unknown }).show === true);
      } catch {
        setPolicyEndVisible(false);
      }
    };
    events.addEventListener("policy-end", updatePolicyEnd as EventListener);
    return () => {
      // The server's `policy-name` event (policy Operation Web turned off) is
      // not shown: the notice title always names Beginner Care Pass.
      events.removeEventListener("scenario", updateScenario as EventListener);
      events.removeEventListener("transient-exit", startTransientExit as EventListener);
      events.removeEventListener("view", updateView as EventListener);
      events.removeEventListener("features", updateFeatures as EventListener);
      events.removeEventListener("policy-features", updatePolicyFeatures as EventListener);
      events.removeEventListener("user-features", updateUserFeatures as EventListener);
      events.removeEventListener("policy-end", updatePolicyEnd as EventListener);
      events.close();
    };
  }, [applyFeatures, applyDeactivatedFeatures, applyUserDisabled]);

  const postTouchAction = async (
    path: string,
    exitingScenario?: ScenarioState,
  ) => {
    if (touchPending) {
      return;
    }

    setTouchPending(true);
    try {
      const exitDuration = exitingScenario
        ? interactionExitDurationMs[exitingScenario] ?? 0
        : 0;
      if (exitingScenario && exitDuration > 0) {
        setInteractionExitScenario(exitingScenario);
        await waitFor(exitDuration);
      }

      const response = await fetch(path, { method: "POST" });
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }
    } catch (error) {
      setInteractionExitScenario(null);
      console.error("[IVI MOCK] Touch action failed.", error);
    } finally {
      setTouchPending(false);
    }
  };

  // Kill Switch flow after the stop (p1): the driving screen stays (route
  // banner, ETA, 3D view); the car stands, then drives on along the same route.
  const isKillFlowAfterStop =
    scenario === "kill-applying" ||
    scenario === "kill-applied" ||
    scenario === "safe-default-driving";
  const killFlowStage: KillFlowStage | null =
    isAbSlot
      ? null
      : scenario === "feature-problem-notification"
        ? "request"
        : scenario === "kill-applying"
          ? "applying"
          : scenario === "kill-applied"
            ? "applied"
            : null;
  const isDriving =
    scenario === "driving" ||
    scenario === "icjc-approach" ||
    scenario === "following-distance-alert" ||
    scenario === "feature-problem-notification" ||
    isKillFlowAfterStop;
  const icjc = useIcJcStage(icjcEnabled && scenario === "icjc-approach", icjcPreview, navigationGuidance.icjcRemainingMeters);
  // Blue IC/JC banner while approaching and entering; once passed, the normal
  // banner (next road) is shown again.
  const showIcJcBanner = icjcEnabled && scenario === "icjc-approach" && icjc.stage !== "complete";
  const icjcComplete = icjcEnabled && scenario === "icjc-approach" && icjc.stage === "complete";
  // Once the IC/JC guidance is complete the IC counts as passed for the rest of
  // the drive: the banner moves on to the next guidance point instead of the
  // IC it has just confirmed ("170 m 판교IC"). All screens (A/B/p1).
  const [icjcPassed, setIcjcPassed] = useState(false);
  if (icjcComplete && !icjcPassed) setIcjcPassed(true);
  const routeGuidance = icjcPassed ? guidanceAfterIcjcPassed(navigationGuidance) : navigationGuidance;
  // A/B pass card stays ICJC_DONE_HOLD_MS after the complete stage ends (UI
  // only), the last hunExitMs as a fade-out. Dropped at once if another
  // scenario starts, so it never overlaps the next notice.
  const [icjcDoneHold, setIcjcDoneHold] = useState<"shown" | "exit" | null>(null);
  useEffect(() => {
    if (icjcComplete) {
      setIcjcDoneHold("shown");
      return;
    }
    const exitTimer = window.setTimeout(
      () => setIcjcDoneHold((hold) => hold && "exit"),
      ICJC_DONE_HOLD_MS - scenarioTiming.hunExitMs,
    );
    const endTimer = window.setTimeout(() => setIcjcDoneHold(null), ICJC_DONE_HOLD_MS);
    return () => {
      window.clearTimeout(exitTimer);
      window.clearTimeout(endTimer);
    };
  }, [icjcComplete]);
  const showIcjcDoneCard = icjcEnabled && icjcDoneHold !== null && (icjcComplete || scenario === "driving");
  // B road cue (target lane + chevrons) reads the stage from the frame loop.
  useEffect(() => {
    icjcStageRef.current = icjcEnabled && scenario === "icjc-approach" ? icjc.stage : null;
  }, [scenario, icjc.stage, icjcEnabled]);
  const playbackKey = "standard-driving";
  // Back on the home screen after a drive (report closed or reset), the 3D view
  // starts over from the start position.
  const [driveCycle, setDriveCycle] = useState(0);
  const [lastSceneGroup, setLastSceneGroup] = useState<"pre" | "other">("pre");
  const sceneGroup =
    scenario === "default" || scenario === "offer" || scenario === "activation-applying" ||
    scenario === "activation-confirmed" || scenario === "active" ||
    scenario === "deactivated"
      ? "pre"
      : "other";
  if (sceneGroup !== lastSceneGroup) {
    setLastSceneGroup(sceneGroup);
    if (sceneGroup === "pre") {
      setDriveCycle((count) => count + 1);
      setIcjcPassed(false);
    }
  }
  // Check aid: `?from=60` starts the standard drive at 60 s (to look at a
  // later part of the course without driving there first).
  const checkFromMs = Number(new URLSearchParams(window.location.search).get("from") ?? 0) * 1000 || 0;
  const playbackStartMs = checkFromMs;
  const isDestinationOverviewScene =
    scenario === "destination-overview" ||
    scenario === "safe-default" ||
    scenario === "driving-report";
  // Home, trial offer and activation screens (the 2D map would be in "home").
  const isPreDriveScene =
    !isDriving && !isDestinationOverviewScene && scenario !== "map-overview";
  // The 3D view is also shown before the drive (car stopped at the start) and
  // after it (destination, Kill notice, report: car stopped where it ended), so
  // the screen never switches between the 2D map and the 3D view.
  const show3dDriving =
    (isDriving || isPreDriveScene || isDestinationOverviewScene) && drive3dConfig.enabled;
  // The 3D drive owns the scenario (banners, IC/JC, report, arrival) unless it
  // failed to start, in which case the 2D route playback takes over.
  const use3dPlayback = isDriving && show3dDriving && drive3dStatus !== "failed";
  const playbackEndMs = scenarioTiming.drivingEndMs;
  const isDestinationOverview = isDestinationOverviewScene;
  const isMapOverview = scenario === "map-overview" || isDestinationOverview;
  const decorativeTouchVariant: DecorativeTouchVariant =
    scenario === "driving-report"
      ? "report"
      : isDriving
        ? "driving"
        : isMapOverview
          ? "overview"
          : "home";
  const showDecorativeTouchLayer =
    scenario !== "offer" &&
    scenario !== "deactivated" &&
    scenario !== "activation-applying" &&
    scenario !== "activation-confirmed" &&
    scenario !== "panel-reference";
  const shellVariant = isDriving
    ? "driving"
    : isMapOverview
      ? "overview"
      : "home";
  const shellUrl = isDriving
    ? drivingStaticShellUrl
    : isMapOverview
      ? mapOverviewStaticShellUrl
      : defaultStaticShellUrl;
  const [shellTransition, setShellTransition] = useState(() => ({
    current: { key: shellVariant, url: shellUrl },
    previous: null as { key: string; url: string } | null,
  }));

  useEffect(() => {
    if (shellTransition.current.key === shellVariant) {
      return;
    }

    setShellTransition((current) => ({
      current: { key: shellVariant, url: shellUrl },
      previous: current.current,
    }));

    const cleanupTimer = window.setTimeout(() => {
      setShellTransition((current) => ({ ...current, previous: null }));
    }, 300);

    return () => window.clearTimeout(cleanupTimer);
  }, [shellUrl, shellVariant]);

  return (
    <main className="scene-stage" aria-label="IVI 기본 화면">
      <div
        className="scene-layers"
        data-guidance-mode={isDriving ? "straight-preview" : "hidden"}
        data-fd-stage={beginnerCare ? (followingDistanceEnabled ? fdStage ?? "off" : "off") : undefined}
      >
        {/* The wall shows nine screens in one browser process. Each Google
            vector map takes a WebGL context next to the virtual 3D view, so
            nine screens exceed Chrome's context budget and the oldest maps go
            blank. The virtual map already draws the wall, so the Google layer
            is only mounted there when the 3D view has failed. */}
        {(!wallMode || drive3dStatus === "failed") && (
          <GoogleMapLayer
            playbackKey={playbackKey}
            suspendDrivingVisuals={show3dDriving && drive3dStatus !== "failed"}
            scene={
              isDriving
                ? "driving"
                : isDestinationOverview
                  ? "destination"
                  : isMapOverview
                    ? "overview"
                    : "home"
            }
            playbackDisabled={use3dPlayback}
            onGuidanceChange={setNavigationGuidance}
            onProgressChange={handleProgressChange}
            onPlaybackStop={handlePlaybackStop}
            onIcjcApproach={handleIcjcApproach}
            icjcEnabled={icjcEnabled}
            playbackStartMs={playbackStartMs}
          />
        )}

        {/* 3D driving view over the map area. The 2D layer underneath keeps
            running the route playback that feeds guidance, IC/JC and report,
            but is hidden while driving unless the 3D view fails to start. */}
        {show3dDriving && (
          <Drive3DLayer
            playbackKey={`${playbackKey}-${driveCycle}`}
            playbackStartMs={playbackStartMs}
            followingAlertActive={followingDistanceEnabled && scenario === "following-distance-alert"}
            icjcActive={icjcEnabled && scenario === "icjc-approach"}
            followingDistanceEnabled={followingDistanceEnabled}
            onFollowingGapChange={setFollowingGap}
            playbackEndMs={playbackEndMs}
            onGuidanceChange={setNavigationGuidance}
            onProgressChange={handleProgressChange}
            onPlaybackStop={handlePlaybackStop}
            onIcjcApproach={handleIcjcApproach}
            onStatusChange={setDrive3dStatus}
            paused={!isDriving}
            stopRequested={scenario === "feature-problem-notification"}
            resumeRequested={
              scenario !== "feature-problem-notification" &&
              scenario !== "kill-applying" &&
              scenario !== "kill-applied"
            }
            onStoppedForNotice={handleStoppedForNotice}
            layout={isPreDriveScene ? "home" : "driving"}
            view={currentView}
            beginnerCare={beginnerCare}
            beginnerCareRefs={beginnerCareRefs}
          />
        )}

        {/* B screen effect layer over the driving map (below the shell and
            the guidance): frame glow + vignette. Static stage opacity in CSS;
            during danger the 3D frame loop writes the breathing opacity. */}
        {beginnerCare && followingDistanceEnabled && (
          <div
            ref={fdFxRef}
            className="fd-fx"
            data-stage={
              scenario === "following-distance-alert" &&
              transientExitScenario !== "following-distance-alert"
                ? fdStage ?? "off"
                : "off"
            }
            data-tone={fdTone}
            aria-hidden="true"
          >
            <div className="fd-fx__shade" />
            <div className="fd-fx__frame" />
          </div>
        )}
        {/* B IC/JC: right-edge blue guide while approaching (K1 §1.2). */}
        {beginnerCare && icjcEnabled && scenario === "icjc-approach" && icjc.stage === "approach" && (
          <div className="icjc-edge" aria-hidden="true" />
        )}
        {beginnerCare && followingDistanceEnabled && fdFlash > 0 && (
          <div key={fdFlash} className="fd-fx fd-fx--flash" aria-hidden="true">
            <div className="fd-fx__frame" />
          </div>
        )}

        {shellTransition.previous && (
          <img
            key={`previous-${shellTransition.previous.key}`}
            className="scene-layer scene-shell scene-shell--exit"
            src={shellTransition.previous.url}
            alt=""
            draggable={false}
          />
        )}
        <img
          key={shellTransition.current.key}
          className="scene-layer scene-shell scene-shell--enter"
          src={shellTransition.current.url}
          alt=""
          draggable={false}
        />

        <SystemClock />

        {isMapOverview && (
          <img
            className="map-overview-search map-overview-search--enter"
            src={defaultMapOverlayUrl}
            alt=""
            draggable={false}
          />
        )}

        <img
          className="user-avatar-icon"
          src={userAvatarUrl}
          alt=""
          draggable={false}
        />

        {showDecorativeTouchLayer && (
          <DecorativeTouchLayer variant={decorativeTouchVariant} />
        )}

        {isDriving && <NavigationGuidance guidance={navigationGuidance} />}

        {/* One top-left banner for the whole drive; the IC/JC guidance only
            changes its contents (A: lane arrow row, B: blue lane panel). */}
        {isDriving && (
          showIcJcBanner && abStandard ? (
            <RouteBannerIcJcA stage={icjc.stage} distanceText={icjc.distanceText} />
          ) : showIcJcBanner ? (
            <RouteBannerIcJcB stage={icjc.stage} distanceText={icjc.distanceText} />
          ) : (
            <RouteBanner
              distanceText={routeGuidance.currentDistanceText}
              label={routeGuidance.labelText ?? routeGuidance.instruction}
              maneuver={toBannerManeuver(routeGuidance.currentManeuver)}
              next={routeGuidance.nextDistanceText
                ? { text: routeGuidance.nextDistanceText, maneuver: toBannerManeuver(routeGuidance.nextManeuver) }
                : undefined}
            />
          )
        )}

        {/* IC/JC pass confirmation: A card (A screen) / B card (B slots and
            p1), held a little longer than the complete stage. */}
        {abStandard && showIcjcDoneCard && <IcJcDoneCardA exiting={icjcDoneHold === "exit"} />}
        {!abStandard && showIcjcDoneCard && (
          <IcJcDoneCardB exiting={icjcDoneHold === "exit"} nextText={routeGuidance.currentDistanceText} />
        )}

        {scenario === "offer" && (
          <>
            <div
              className={`dialog-scrim ${
                interactionExitScenario === "offer"
                  ? "dialog-scrim--exit"
                  : "dialog-scrim--enter"
              }`}
              aria-hidden="true"
            />
            <TrialOfferArtwork
              exiting={interactionExitScenario === "offer"}
              features={careFeatures}
            />
            <TouchTarget
              className="trial-accept"
              label="Beginner Care Pass 1회 체험하기"
              disabled={touchPending}
              onActivate={() =>
                void postTouchAction("/mock/action/trial-accept", "offer")
              }
            />
            <TouchTarget
              className="trial-dismiss"
              label="Beginner Care Pass 나중에"
              disabled={touchPending}
              onActivate={() =>
                void postTouchAction("/mock/action/trial-dismiss", "offer")
              }
            />
          </>
        )}

        {scenario === "panel-reference" && (
          <img
            className="scene-layer"
            src={destinationDialogPanelUrl}
            alt=""
            draggable={false}
          />
        )}

        {scenario === "driving-report" && (
          <>
            <img
              className={`scene-layer report-panel-layer ${
                interactionExitScenario === "driving-report"
                  ? "report-panel-layer--exit"
                  : "report-panel-layer--enter"
              }`}
              src={destinationSearchPanelUrl}
              alt=""
              draggable={false}
            />
            <DrivingReport
              report={drivingReport}
              exiting={interactionExitScenario === "driving-report"}
            />
            <TouchTarget
              className="report-dismiss"
              label="Driving Report 나중에"
              disabled={touchPending}
              onActivate={() =>
                void postTouchAction(
                  "/mock/action/report-dismiss",
                  "driving-report",
                )
              }
            />
          </>
        )}

        {scenario === "activation-applying" && (
          <>
            <div
              className={`dialog-scrim ${
                interactionExitScenario === "activation-applying"
                  ? "dialog-scrim--exit"
                  : "dialog-scrim--enter"
              }`}
              aria-hidden="true"
            />
            <TrialApplyingArtwork
              exiting={interactionExitScenario === "activation-applying"}
            />
          </>
        )}

        {scenario === "activation-confirmed" && (
          <>
            <div
              className={`dialog-scrim ${
                interactionExitScenario === "activation-confirmed"
                  ? "dialog-scrim--exit"
                  : "dialog-scrim--enter"
              }`}
              aria-hidden="true"
            />
            <TrialAppliedArtwork
              exiting={interactionExitScenario === "activation-confirmed"}
              features={operatorCareFeatures}
              userDisabled={userDisabled}
            />
            {operatorCareFeatures.map((feature, index) => {
              if (feature.safety) return null;
              const top = appliedRowTop(operatorCareFeatures.length, index);
              return (
                <TouchTarget
                  key={feature.id}
                  className="user-feature-toggle"
                  label={`${feature.title} ${userDisabled.includes(feature.id) ? "켜기" : "끄기"}`}
                  disabled={touchPending}
                  style={{
                    left: `${((APPLIED_SWITCH.x - 60) / 1920) * 100}%`,
                    top: `${(top / 1080) * 100}%`,
                    width: `${((APPLIED_SWITCH.width + 80) / 1920) * 100}%`,
                    height: `${(APPLIED_ROW.height / 1080) * 100}%`,
                  }}
                  onActivate={() => void postUserFeature(feature.id, userDisabled.includes(feature.id))}
                />
              );
            })}
            <TouchTarget
              className="activation-confirm"
              label="Beginner Care Pass 체험 시작 확인"
              disabled={touchPending}
              onActivate={() =>
                void postTouchAction(
                  "/mock/action/activation-confirm",
                  "activation-confirmed",
                )
              }
            />
          </>
        )}

        {/* The map-icon touch that opened the route overview is removed:
            the demo goes from this active state straight to `driving`. */}
        {/* Policy deactivation: the pass card fades out (180 ms) as the
            notice comes in, so under the notice the screen is already the
            inactive home screen it returns to. */}
        {(scenario === "active" || scenario === "deactivated") && (
          <TrialActiveArtwork
            exiting={interactionExitScenario === "active" || scenario === "deactivated"}
            featureCount={scenario === "deactivated" ? deactivatedCareFeatures.length : careFeatures.length}
          />
        )}

        {followingDistanceEnabled && scenario === "following-distance-alert" && (
          <FollowingDistanceDanger
            warning={followingDistancePreview}
            gapMeters={followingGap}
            exiting={transientExitScenario === "following-distance-alert"}
            variant={abStandard ? "a-std" : "b"}
            onStageChange={handleFdStage}
            cardRef={fdCardRef}
            glowRef={fdCardGlowRef}
          />
        )}

        {killFlowStage && (
          <KillFlowCard
            stage={killFlowStage}
            exiting={transientExitScenario === "kill-applied"}
          />
        )}

        {/* Policy deactivation notice: stays until "확인" (or reset); "확인"
            closes it with the Kill card exit and goes back to default. */}
        {scenario === "deactivated" && (
          <>
            <PolicyDeactivatedBanner
              features={deactivatedCareFeatures.map((feature) => feature.title)}
              exiting={interactionExitScenario === "deactivated"}
            />
            <TouchTarget
              className="policy-off-confirm"
              label="정책 비활성화 안내 확인"
              disabled={touchPending}
              style={{
                left: `${(deactivatedActionRect.x / 1920) * 100}%`,
                top: `${(deactivatedActionRect.y / 1080) * 100}%`,
                width: `${(deactivatedActionRect.width / 1920) * 100}%`,
                height: `${(deactivatedActionRect.height / 1080) * 100}%`,
              }}
              onActivate={() =>
                void postTouchAction("/mock/action/deactivated-confirm", "deactivated")
              }
            />
          </>
        )}

        {/* 주행 중 정책이 꺼졌다는 안내: 주행과 기능은 그대로 두고 "확인"을 누를 때까지 보인다.
            정책이 다시 켜지면 서버가 거두고(`policy-end` show=false), 정차해 기본 화면 등으로 가면 사라진다. */}
        {policyEndVisible && (scenario === "driving" || scenario === "following-distance-alert" || scenario === "icjc-approach" || scenario === "safe-default-driving") && (
          <>
            <PolicyDeactivatedBanner features={[]} copy={POLICY_END_COPY} />
            <TouchTarget
              className="policy-off-confirm"
              label="정책 비활성화 안내 확인"
              style={{
                left: `${(policyEndActionRect.x / 1920) * 100}%`,
                top: `${(policyEndActionRect.y / 1080) * 100}%`,
                width: `${(policyEndActionRect.width / 1920) * 100}%`,
                height: `${(policyEndActionRect.height / 1080) * 100}%`,
              }}
              onActivate={() => {
                void fetch("/mock/action/policy-end-confirm", { method: "POST" }).catch((error: unknown) => {
                  console.error("[IVI MOCK] Policy end confirm failed.", error);
                });
              }}
            />
          </>
        )}

        {scenario === "safe-default" && (
          <SafeDefaultNotification
            exiting={transientExitScenario === "safe-default"}
          />
        )}

      </div>
    </main>
  );
}
