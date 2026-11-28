/**
 * Server-side Flagsmith Guardian Rollout Gate & Telemetry Forwarder.
 * Separates progressive rollout gating (pulsepilot_checkout_rollout_v1)
 * from multivariate experimentation (exp_pulsepilot_judge_checkout_v1).
 */

export const ROLLOUT_GATE_FLAG = "pulsepilot_checkout_rollout_v1";

export const SAFE_CONTROL_FALLBACK_VALUE = JSON.stringify({
  layout: "multi_step",
  title: "Multi-Step Checkout",
  expressPayment: false,
  badge: "Standard Multi-Step",
  steps: ["Shipping", "Billing", "Review"],
});

export interface RemoteFlagEntry {
  feature?: { name?: string };
  name?: string;
  enabled?: boolean;
  feature_state_value?: any;
}

// Bounded in-memory deduplication cache (key -> expiresAtMs) to prevent
// retries, rerenders, or page refreshes from double-counting checkout attempts.
const DEDUP_TTL_MS = 10 * 60 * 1000;
const recentForwardedKeys = new Map<string, number>();

export function clearTelemetryDedupCacheForTests(): void {
  recentForwardedKeys.clear();
}

function buildCheckoutDedupKey(params: {
  eventType: string;
  distinctUserId?: string;
  idempotencyKey?: string;
  properties?: Record<string, any>;
}): string {
  const { eventType, distinctUserId = "anon", idempotencyKey, properties = {} } = params;
  const txId =
    properties.orderId ||
    properties.transactionId ||
    properties.eventId ||
    idempotencyKey;
  if (txId) {
    return `${eventType}:${distinctUserId}:${String(txId)}`;
  }
  return `${eventType}:${distinctUserId}`;
}

function markAndCheckDuplicate(key: string, nowMs: number): boolean {
  if (recentForwardedKeys.size > 2000) {
    for (const [k, exp] of recentForwardedKeys.entries()) {
      if (exp <= nowMs) recentForwardedKeys.delete(k);
    }
  }
  const existingExp = recentForwardedKeys.get(key);
  if (existingExp !== undefined && existingExp > nowMs) {
    return true;
  }
  recentForwardedKeys.set(key, nowMs + DEDUP_TTL_MS);
  return false;
}

/**
 * Determines whether a user passed the dedicated rollout gate flag.
 * Supports both single-variant multivariate ("off" default / "on" option)
 * and standard boolean Flagsmith flags. Fails closed if disabled or missing.
 */
export function isRolloutGatePassed(gateFlag: RemoteFlagEntry | null | undefined): boolean {
  if (!gateFlag || !gateFlag.enabled) {
    return false;
  }
  const rawVal = gateFlag.feature_state_value;
  if (rawVal === null || rawVal === undefined || rawVal === "") {
    return true;
  }
  if (typeof rawVal === "boolean") {
    return rawVal;
  }
  const normalized = String(rawVal).trim().toLowerCase();
  if (normalized === "off" || normalized === "false" || normalized === "0" || normalized === "control") {
    return false;
  }
  return normalized === "on" || normalized === "true" || normalized === "1";
}

export interface GuardianTelemetryForwardResult {
  forwarded: boolean;
  duplicate?: boolean;
  reason?: string;
  statusCode?: number;
}

/**
 * Forwards real checkout request/error counts to Guardian's POST /metrics/ingest
 * strictly server-side using GUARDIAN_URL and GUARDIAN_API_TOKEN.
 *
 * Semantics:
 * - checkout_completed => metric: "checkout", requests: 1, errors: 0
 * - checkout_failed    => metric: "checkout", requests: 1, errors: 1
 * - checkout_abandoned => NOT counted as a technical error against "checkout"
 */
export async function forwardCheckoutTelemetryToGuardian(params: {
  eventType: string;
  distinctUserId?: string;
  idempotencyKey?: string;
  properties?: Record<string, any>;
  fetchImpl?: typeof fetch;
  nowMs?: number;
}): Promise<GuardianTelemetryForwardResult> {
  const { eventType, distinctUserId, idempotencyKey, properties = {}, fetchImpl = fetch, nowMs = Date.now() } = params;

  if (properties.isSynthetic === true) {
    return { forwarded: false, reason: "synthetic_ignored" };
  }

  // checkout_abandoned is a normal funnel drop-off, NOT a technical/transaction failure
  if (eventType === "checkout_abandoned") {
    return { forwarded: false, reason: "abandonment_excluded_from_error_rate" };
  }

  const isCheckoutOutcome = eventType === "checkout_completed" || eventType === "checkout_failed";
  if (!isCheckoutOutcome) {
    return { forwarded: false, reason: "non_outcome_event" };
  }

  const dedupKey = buildCheckoutDedupKey({ eventType, distinctUserId, idempotencyKey, properties });
  if (markAndCheckDuplicate(dedupKey, nowMs)) {
    return { forwarded: false, duplicate: true, reason: "duplicate_checkout_attempt" };
  }

  const guardianUrl = (process.env.GUARDIAN_URL || "").trim().replace(/\/$/, "");
  const guardianToken = (process.env.GUARDIAN_API_TOKEN || "").trim();
  if (!guardianUrl || !guardianToken) {
    return { forwarded: false, reason: "guardian_not_configured" };
  }

  const isError =
    eventType === "checkout_failed" ||
    properties.error === true ||
    properties.status === "error";

  try {
    const res = await fetchImpl(`${guardianUrl}/metrics/ingest`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${guardianToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        metric: "checkout",
        requests: 1,
        errors: isError ? 1 : 0,
      }),
    });
    return { forwarded: res.ok, statusCode: res.status };
  } catch (err: any) {
    return { forwarded: false, reason: err?.message || "network_error" };
  }
}
