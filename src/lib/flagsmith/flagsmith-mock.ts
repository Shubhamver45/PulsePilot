/**
 * High-Fidelity In-Memory Flagsmith Mock Adapter
 * PulsePilot AI — Offline & Judging Resilience
 */

export interface MockFeatureFlag {
  name: string;
  enabled: boolean;
  type: "MULTIVARIATE" | "BOOLEAN";
  value: string;
  multivariateOptions: {
    key: string;
    trafficAllocation: number;
    value: string;
  }[];
}

export interface MockIdentityTrait {
  trait_key: string;
  trait_value: any;
}

class FlagsmithMockStore {
  private flags: Map<string, MockFeatureFlag> = new Map();
  private identityTraits: Map<string, MockIdentityTrait[]> = new Map();

  constructor() {
    this.seedDefaultFlags();
    this.seedDefaultIdentities();
  }

  private seedDefaultIdentities() {
    this.identityTraits.set("user_alex_dev", [
      { trait_key: "plan", trait_value: "enterprise" },
      { trait_key: "beta_tester", trait_value: true },
      { trait_key: "device", trait_value: "desktop" },
    ]);
    this.identityTraits.set("user_elena_ai", [
      { trait_key: "plan", trait_value: "standard" },
      { trait_key: "beta_tester", trait_value: false },
      { trait_key: "device", trait_value: "mobile" },
    ]);
  }

  private seedDefaultFlags() {
    this.flags.set("exp_checkout_social_proof", {
      name: "exp_checkout_social_proof",
      enabled: true,
      type: "MULTIVARIATE",
      value: JSON.stringify({ badge: "Standard", cta: "Subscribe Now" }),
      multivariateOptions: [
        {
          key: "control",
          trafficAllocation: 50,
          value: JSON.stringify({ badge: "Standard", cta: "Subscribe Now" }),
        },
        {
          key: "variant_social_proof",
          trafficAllocation: 50,
          value: JSON.stringify({
            badge: "Loved by 10,000+ teams",
            cta: "Join 10,000+ Happy Teams",
            testimonial: "PulsePilot doubled our team's experiment cadence.",
          }),
        },
      ],
    });

    this.flags.set("exp_pricing_annual_default", {
      name: "exp_pricing_annual_default",
      enabled: true,
      type: "MULTIVARIATE",
      value: JSON.stringify({ default: "monthly" }),
      multivariateOptions: [
        { key: "control", trafficAllocation: 50, value: JSON.stringify({ default: "monthly" }) },
        { key: "variant_annual", trafficAllocation: 50, value: JSON.stringify({ default: "annual", badge: "Save 20%" }) },
      ],
    });

    this.flags.set("exp_checkout_layout_v2", {
      name: "exp_checkout_layout_v2",
      enabled: true,
      type: "MULTIVARIATE",
      value: JSON.stringify({
        layout: "multi_step",
        title: "Standard Multi-Step Checkout",
        expressPayment: false,
        steps: ["Shipping", "Billing", "Review"],
      }),
      multivariateOptions: [
        {
          key: "control",
          trafficAllocation: 50,
          value: JSON.stringify({
            layout: "multi_step",
            title: "Standard Multi-Step Checkout",
            expressPayment: false,
            badge: "Control (3-Step Wizard)",
            steps: ["Shipping", "Billing", "Review"],
          }),
        },
        {
          key: "variant_single_page",
          trafficAllocation: 50,
          value: JSON.stringify({
            layout: "single_page",
            title: "Single-Page Express Checkout",
            expressPayment: true,
            badge: "Treatment (1-Page Express)",
            coupon: "GROWTH20",
          }),
        },
      ],
    });

    this.flags.set("checkout_experience", {
      name: "checkout_experience",
      enabled: true,
      type: "MULTIVARIATE",
      value: JSON.stringify({
        layout: "multi_step",
        title: "Multi-Step Checkout",
        expressPayment: false,
        steps: ["Shipping", "Billing", "Review"],
      }),
      multivariateOptions: [
        {
          key: "control",
          trafficAllocation: 34,
          value: JSON.stringify({
            layout: "multi_step",
            title: "Multi-Step Checkout",
            expressPayment: false,
            badge: "Standard Multi-Step",
            steps: ["Shipping", "Billing", "Review"],
          }),
        },
        {
          key: "variant_single_page",
          trafficAllocation: 33,
          value: JSON.stringify({
            layout: "single_page",
            title: "Single-Page Checkout",
            expressPayment: true,
            badge: "Streamlined 1-Page Layout",
            coupon: "GROWTH20",
          }),
        },
        {
          key: "variant_express",
          trafficAllocation: 33,
          value: JSON.stringify({
            layout: "express",
            title: "Express Checkout",
            expressPayment: true,
            badge: "1-Click Apple Pay & Google Pay",
            expressBrand: "Apple Pay / GPay",
          }),
        },
      ],
    });

    this.flags.set("pulsepilot_checkout_rollout_v1", {
      name: "pulsepilot_checkout_rollout_v1",
      enabled: true,
      type: "MULTIVARIATE",
      value: "off",
      multivariateOptions: [
        { key: "on", trafficAllocation: 0, value: "on" },
      ],
    });

    this.flags.set("exp_pulsepilot_judge_checkout_v1", {
      name: "exp_pulsepilot_judge_checkout_v1",
      enabled: true,
      type: "MULTIVARIATE",
      value: JSON.stringify({
        layout: "multi_step",
        title: "Multi-Step Checkout",
        expressPayment: false,
        steps: ["Shipping", "Billing", "Review"],
      }),
      multivariateOptions: [
        {
          key: "control",
          trafficAllocation: 34,
          value: JSON.stringify({
            layout: "multi_step",
            title: "Multi-Step Checkout",
            expressPayment: false,
            badge: "Standard Multi-Step",
            steps: ["Shipping", "Billing", "Review"],
          }),
        },
        {
          key: "single_page",
          trafficAllocation: 33,
          value: JSON.stringify({
            layout: "single_page",
            title: "Single-Page Checkout",
            expressPayment: true,
            badge: "Streamlined 1-Page Layout",
            coupon: "GROWTH20",
          }),
        },
        {
          key: "express",
          trafficAllocation: 33,
          value: JSON.stringify({
            layout: "express",
            title: "Express Checkout",
            expressPayment: true,
            badge: "1-Click Apple Pay & Google Pay",
            expressBrand: "Apple Pay / GPay",
          }),
        },
      ],
    });
  }

  public getFlag(name: string): MockFeatureFlag | undefined {
    return this.flags.get(name);
  }

  public getAllFlags(): MockFeatureFlag[] {
    return Array.from(this.flags.values());
  }

  public setFlag(flag: MockFeatureFlag) {
    this.flags.set(flag.name, flag);
  }

  public getTraits(identity: string): MockIdentityTrait[] {
    return this.identityTraits.get(identity) || [];
  }

  public setTraits(identity: string, traits: MockIdentityTrait[]) {
    const existing = this.identityTraits.get(identity) || [];
    const traitMap = new Map(existing.map((t) => [t.trait_key, t.trait_value]));
    for (const t of traits) {
      traitMap.set(t.trait_key, t.trait_value);
    }
    const updated = Array.from(traitMap.entries()).map(([trait_key, trait_value]) => ({
      trait_key,
      trait_value,
    }));
    this.identityTraits.set(identity, updated);
    return updated;
  }

  public getSegmentsForIdentity(identity: string): string[] {
    const traits = this.getTraits(identity);
    const isBeta = traits.some(
      (t) => t.trait_key === "beta_tester" && (t.trait_value === true || t.trait_value === "true")
    );
    return isBeta ? ["Beta Testers"] : ["Standard Users"];
  }

  /**
   * Evaluates which variant an identity receives based on deterministic hashing.
   */
  public evaluateForIdentity(
    flagName: string,
    identity: string
  ): {
    enabled: boolean;
    value: string;
    variantKey: string;
    traits: MockIdentityTrait[];
    segments: string[];
  } {
    const traits = this.getTraits(identity);
    const segments = this.getSegmentsForIdentity(identity);

    const flag = this.flags.get(flagName);
    if (!flag || !flag.enabled) {
      return { enabled: false, value: flag?.value ?? "", variantKey: "control", traits, segments };
    }

    if (flag.type === "BOOLEAN" || flag.multivariateOptions.length === 0) {
      return { enabled: true, value: flag.value, variantKey: "control", traits, segments };
    }

    // Deterministic hash based on identity string (e.g. 0 to 99)
    let hash = 0;
    for (let i = 0; i < identity.length; i++) {
      hash = (hash * 31 + identity.charCodeAt(i)) % 100;
    }

    let cumulative = 0;
    for (const opt of flag.multivariateOptions) {
      cumulative += opt.trafficAllocation;
      if (hash < cumulative) {
        return { enabled: true, value: opt.value, variantKey: opt.key, traits, segments };
      }
    }

    return {
      enabled: true,
      value: flag.multivariateOptions[0].value,
      variantKey: flag.multivariateOptions[0].key,
      traits,
      segments,
    };
  }

  public rolloutWinner(flagName: string, winningVariantKey: string) {
    const flag = this.flags.get(flagName);
    if (!flag) return;

    const winnerOpt = flag.multivariateOptions.find((o) => o.key === winningVariantKey);
    if (winnerOpt) {
      flag.value = winnerOpt.value;
      flag.multivariateOptions = flag.multivariateOptions.map((o) => ({
        ...o,
        trafficAllocation: o.key === winningVariantKey ? 100 : 0,
      }));
      this.flags.set(flagName, flag);
    }
  }

  public updateGradualRollout(flagName: string, winningVariantKey: string, percentage: number) {
    const flag = this.flags.get(flagName);
    if (!flag) return;

    const winnerOpt = flag.multivariateOptions.find((o) => o.key === winningVariantKey);
    const controlOpt = flag.multivariateOptions.find((o) => o.key !== winningVariantKey) || flag.multivariateOptions[0];

    if (winnerOpt) {
      const clampedPct = Math.max(0, Math.min(100, percentage));
      flag.multivariateOptions = flag.multivariateOptions.map((o) => {
        if (o.key === winningVariantKey) {
          return { ...o, trafficAllocation: clampedPct };
        }
        if (controlOpt && o.key === controlOpt.key) {
          return { ...o, trafficAllocation: 100 - clampedPct };
        }
        return { ...o, trafficAllocation: 0 };
      });
      flag.enabled = true;
      this.flags.set(flagName, flag);
    }
  }

  public rollbackToControl(flagName: string) {
    const flag = this.flags.get(flagName);
    if (!flag) return;

    const controlOpt = flag.multivariateOptions.find((o) => o.key === "control" || o.key.includes("control")) || flag.multivariateOptions[0];
    if (controlOpt) {
      flag.value = controlOpt.value;
      flag.multivariateOptions = flag.multivariateOptions.map((o) => ({
        ...o,
        trafficAllocation: o.key === controlOpt.key ? 100 : 0,
      }));
      this.flags.set(flagName, flag);
    }
  }

  public toggleKillSwitch(flagName: string, enabled: boolean) {
    const flag = this.flags.get(flagName);
    if (flag) {
      flag.enabled = enabled;
      this.flags.set(flagName, flag);
    }
  }
}

export const flagsmithMockStore = new FlagsmithMockStore();

