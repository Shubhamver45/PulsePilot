import assert from "node:assert/strict";
import {
  ROLLOUT_GATE_FLAG,
  isRolloutGatePassed,
  forwardCheckoutTelemetryToGuardian,
  clearTelemetryDedupCacheForTests,
} from "../src/lib/flagsmith/guardian-telemetry.ts";
import { flagsmithMockStore } from "../src/lib/flagsmith/flagsmith-mock.ts";

async function runTests() {
  console.log("=== Testing PulsePilot Dedicated Rollout Gate & Guardian Telemetry ===");

  // 1. Gate fails closed when missing, disabled, or "off"
  assert.equal(isRolloutGatePassed(null), false);
  assert.equal(isRolloutGatePassed({ enabled: false, feature_state_value: "on" }), false);
  assert.equal(isRolloutGatePassed({ enabled: true, feature_state_value: "off" }), false);
  assert.equal(isRolloutGatePassed({ enabled: true, feature_state_value: "on" }), true);
  assert.equal(isRolloutGatePassed({ enabled: true, feature_state_value: null }), true);

  // 2. Users outside 0% rollout do NOT enter experiment; variant weights remain unchanged
  const originalExp = flagsmithMockStore.getFlag("exp_pulsepilot_judge_checkout_v1");
  assert.ok(originalExp, "exp_pulsepilot_judge_checkout_v1 must exist");
  const initialWeights = originalExp.multivariateOptions.map((o) => [o.key, o.trafficAllocation]);

  for (const pct of [0, 1, 5, 25, 100]) {
    flagsmithMockStore.setFlag({
      name: ROLLOUT_GATE_FLAG,
      enabled: pct > 0,
      type: "MULTIVARIATE",
      value: "off",
      multivariateOptions: [{ key: "on", trafficAllocation: pct, value: "on" }],
    });

    const expAfter = flagsmithMockStore.getFlag("exp_pulsepilot_judge_checkout_v1");
    assert.deepEqual(
      expAfter?.multivariateOptions.map((o) => [o.key, o.trafficAllocation]),
      initialWeights,
      `Variant weights must remain unchanged at ${pct}% rollout`
    );
  }

  // 3. Consistent deterministic assignment for same user across repeated calls
  flagsmithMockStore.setFlag({
    name: ROLLOUT_GATE_FLAG,
    enabled: true,
    type: "MULTIVARIATE",
    value: "off",
    multivariateOptions: [{ key: "on", trafficAllocation: 25, value: "on" }],
  });
  const g1 = flagsmithMockStore.evaluateForIdentity(ROLLOUT_GATE_FLAG, "user_consistent_42");
  const g2 = flagsmithMockStore.evaluateForIdentity(ROLLOUT_GATE_FLAG, "user_consistent_42");
  assert.equal(g1.value, g2.value);

  // At 100%, user enters experiment consistently
  flagsmithMockStore.setFlag({
    name: ROLLOUT_GATE_FLAG,
    enabled: true,
    type: "MULTIVARIATE",
    value: "off",
    multivariateOptions: [{ key: "on", trafficAllocation: 100, value: "on" }],
  });
  const gate100 = flagsmithMockStore.evaluateForIdentity(ROLLOUT_GATE_FLAG, "user_consistent_42");
  assert.equal(isRolloutGatePassed({ enabled: gate100.enabled, feature_state_value: gate100.value }), true);
  const exp1 = flagsmithMockStore.evaluateForIdentity("exp_pulsepilot_judge_checkout_v1", "user_consistent_42");
  const exp2 = flagsmithMockStore.evaluateForIdentity("exp_pulsepilot_judge_checkout_v1", "user_consistent_42");
  assert.equal(exp1.variantKey, exp2.variantKey);

  // Rollback (enabled: false) blocks exposure immediately
  flagsmithMockStore.setFlag({
    name: ROLLOUT_GATE_FLAG,
    enabled: false,
    type: "MULTIVARIATE",
    value: "off",
    multivariateOptions: [{ key: "on", trafficAllocation: 0, value: "on" }],
  });
  const gateRollback = flagsmithMockStore.evaluateForIdentity(ROLLOUT_GATE_FLAG, "user_consistent_42");
  assert.equal(isRolloutGatePassed({ enabled: gateRollback.enabled, feature_state_value: gateRollback.value }), false);

  // 4. Real telemetry forwarding to Guardian (server-side Bearer auth, ignores synthetic,
  //    excludes checkout_abandoned from technical errors, and deduplicates retries)
  clearTelemetryDedupCacheForTests();
  process.env.GUARDIAN_URL = "https://guardian.test";
  process.env.GUARDIAN_API_TOKEN = "secret-guardian-token";
  const calls: Array<{ url: string; init: RequestInit }> = [];
  const mockFetch = (async (url: any, init?: RequestInit) => {
    calls.push({ url: String(url), init: init || {} });
    return new Response(JSON.stringify({ status: "ingested" }), { status: 200 });
  }) as typeof fetch;

  const syn = await forwardCheckoutTelemetryToGuardian({
    eventType: "checkout_completed",
    distinctUserId: "u1",
    properties: { isSynthetic: true, orderId: "ORD-1" },
    fetchImpl: mockFetch,
  });
  assert.equal(syn.forwarded, false);
  assert.equal(calls.length, 0);

  // checkout_abandoned must NOT count as a technical error
  const abandoned = await forwardCheckoutTelemetryToGuardian({
    eventType: "checkout_abandoned",
    distinctUserId: "u1",
    properties: { isSynthetic: false },
    fetchImpl: mockFetch,
  });
  assert.equal(abandoned.forwarded, false);
  assert.equal(abandoned.reason, "abandonment_excluded_from_error_rate");
  assert.equal(calls.length, 0);

  const okRes = await forwardCheckoutTelemetryToGuardian({
    eventType: "checkout_completed",
    distinctUserId: "u1",
    properties: { isSynthetic: false, orderId: "ORD-100" },
    fetchImpl: mockFetch,
  });
  assert.equal(okRes.forwarded, true);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, "https://guardian.test/metrics/ingest");
  assert.equal((calls[0].init.headers as Record<string, string>)["Authorization"], "Bearer secret-guardian-token");
  assert.deepEqual(JSON.parse(String(calls[0].init.body)), { metric: "checkout", requests: 1, errors: 0 });

  // Duplicate retry with same orderId must be deduplicated
  const dupRes = await forwardCheckoutTelemetryToGuardian({
    eventType: "checkout_completed",
    distinctUserId: "u1",
    properties: { isSynthetic: false, orderId: "ORD-100" },
    fetchImpl: mockFetch,
  });
  assert.equal(dupRes.forwarded, false);
  assert.equal(dupRes.duplicate, true);
  assert.equal(calls.length, 1);

  const errRes = await forwardCheckoutTelemetryToGuardian({
    eventType: "checkout_failed",
    distinctUserId: "u2",
    properties: { error: true, transactionId: "TX-200" },
    fetchImpl: mockFetch,
  });
  assert.equal(errRes.forwarded, true);
  assert.equal(calls.length, 2);
  assert.deepEqual(JSON.parse(String(calls[1].init.body)), { metric: "checkout", requests: 1, errors: 1 });

  console.log("✅ ALL PULSEPILOT ROLLOUT GATE & GUARDIAN TELEMETRY TESTS PASSED!");
}

runTests().catch((err) => {
  console.error(err);
  process.exit(1);
});
