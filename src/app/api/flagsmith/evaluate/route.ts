import { NextResponse } from "next/server";
import { flagsmithMockStore } from "@/lib/flagsmith/flagsmith-mock";
import { evaluateBetaTesterSegment } from "@/lib/flagsmith/flagsmith-admin";
import {
  checkProductionEvaluationGuard,
  checkProductionRemoteFetchGuard,
} from "@/lib/flagsmith/production-guards";
import {
  ROLLOUT_GATE_FLAG,
  SAFE_CONTROL_FALLBACK_VALUE,
  isRolloutGatePassed,
} from "@/lib/flagsmith/guardian-telemetry";

const getApiUrl = () =>
  (process.env.FLAGSMITH_API_URL || "https://api.flagsmith.com/api/v1").replace(/\/$/, "");

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const flag = searchParams.get("flag") || "exp_checkout_layout_v2";
  const identity = searchParams.get("identity") || "demo_visitor_1";

  const envKey =
    process.env.FLAGSMITH_SERVER_SIDE_API_KEY ||
    process.env.FLAGSMITH_ENVIRONMENT_KEY;

  // 1. Live Remote Evaluation via Flagsmith Identities Endpoint
  if (envKey && envKey !== "mock") {
    try {
      const apiUrl = getApiUrl();
      const res = await fetch(
        `${apiUrl}/identities/?identifier=${encodeURIComponent(identity)}`,
        {
          method: "GET",
          headers: {
            "X-Environment-Key": envKey,
            "Content-Type": "application/json",
          },
          cache: "no-store",
        }
      );

      if (res.ok) {
        const data = await res.json();
        const remoteFlags = Array.isArray(data.flags) ? data.flags : [];
        const traits = Array.isArray(data.traits) ? data.traits : [];
        const isBeta = evaluateBetaTesterSegment(traits);
        const segments = isBeta ? ["Beta Testers"] : ["Standard Users"];

        // 1a. Enforce dedicated rollout gate BEFORE evaluating experiment flag
        const gateFlag = remoteFlags.find(
          (f: any) => f.feature?.name === ROLLOUT_GATE_FLAG || f.name === ROLLOUT_GATE_FLAG
        );
        const gatePassed = isRolloutGatePassed(gateFlag);

        if (!gatePassed && flag !== ROLLOUT_GATE_FLAG) {
          let fallbackParsed: any = {};
          try {
            fallbackParsed = JSON.parse(SAFE_CONTROL_FALLBACK_VALUE);
          } catch {
            fallbackParsed = {};
          }
          return NextResponse.json({
            flag,
            identity,
            enabled: false,
            variantKey: "control",
            value: SAFE_CONTROL_FALLBACK_VALUE,
            parsedValue: fallbackParsed,
            traits,
            segments,
            isBetaTester: isBeta,
            rolloutGateFlag: ROLLOUT_GATE_FLAG,
            rolloutGatePassed: false,
            experimentEvaluated: false,
            source: "flagsmith_remote_api",
          });
        }

        const matched = remoteFlags.find(
          (f: any) => f.feature?.name === flag || f.name === flag
        );

        if (matched) {
          let parsedValue: any = matched.feature_state_value;
          try {
            if (typeof parsedValue === "string" && (parsedValue.startsWith("{") || parsedValue.startsWith("["))) {
              parsedValue = JSON.parse(parsedValue);
            }
          } catch {
            // Keep as string
          }

          return NextResponse.json({
            flag,
            identity,
            enabled: matched.enabled,
            variantKey: typeof parsedValue === "object" && parsedValue?.layout ? parsedValue.layout : (matched.feature_state_value || "control"),
            value: matched.feature_state_value,
            parsedValue,
            traits,
            segments,
            isBetaTester: isBeta,
            rolloutGateFlag: ROLLOUT_GATE_FLAG,
            rolloutGatePassed: gatePassed,
            experimentEvaluated: true,
            source: "flagsmith_remote_api",
          });
        }
      }
    } catch (err: any) {
      console.warn("[Flagsmith Remote Evaluation Error]:", err.message);
      const fetchGuard = checkProductionRemoteFetchGuard(err);
      if (!fetchGuard.allowed) {
        return NextResponse.json(
          {
            error: fetchGuard.error,
            code: fetchGuard.code,
            source: "error",
          },
          { status: fetchGuard.statusCode || 502 }
        );
      }
    }
  }

  // Production check: reject missing credentials without falling back to mock
  const evalGuard = checkProductionEvaluationGuard(envKey);
  if (!evalGuard.allowed) {
    return NextResponse.json(
      {
        error: evalGuard.error,
        code: evalGuard.code,
        source: "error",
      },
      { status: evalGuard.statusCode || 503 }
    );
  }

  // 2. Local Fallback with Deterministic MurmurHash3 (Development / Sandbox / Testing Only)
  const gateMock = flagsmithMockStore.evaluateForIdentity(ROLLOUT_GATE_FLAG, identity);
  const gatePassed = isRolloutGatePassed({
    enabled: gateMock.enabled,
    feature_state_value: gateMock.value,
  });

  if (!gatePassed && flag !== ROLLOUT_GATE_FLAG) {
    return NextResponse.json({
      flag,
      identity,
      enabled: false,
      variantKey: "control",
      value: SAFE_CONTROL_FALLBACK_VALUE,
      traits: gateMock.traits,
      segments: gateMock.segments,
      isBetaTester: gateMock.segments.includes("Beta Testers"),
      rolloutGateFlag: ROLLOUT_GATE_FLAG,
      rolloutGatePassed: false,
      experimentEvaluated: false,
      source: "local_deterministic_fallback",
    });
  }

  const result = flagsmithMockStore.evaluateForIdentity(flag, identity);

  return NextResponse.json({
    flag,
    identity,
    enabled: result.enabled,
    variantKey: result.variantKey,
    value: result.value,
    traits: result.traits,
    segments: result.segments,
    isBetaTester: result.segments.includes("Beta Testers"),
    rolloutGateFlag: ROLLOUT_GATE_FLAG,
    rolloutGatePassed: gatePassed,
    experimentEvaluated: true,
    source: "local_deterministic_fallback",
  });
}
