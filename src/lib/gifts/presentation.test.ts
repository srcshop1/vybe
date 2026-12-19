import { describe, expect, it } from "vitest";
import {
  findGiftAnimationTier,
  formatGiftToast,
  getGiftDisplaySizePercent,
  getGiftTotalTokens,
  shouldUseGiftOverlay,
  type AnimationTierRange,
} from "./presentation";

const tiers: AnimationTierRange[] = [
  { tier_code: "under_100", minimum_tokens: 0, maximum_tokens: 99, animation_key: "toast", animation_duration_ms: 1800, animation_size_percent: 70, overlay_enabled: false },
  { tier_code: "standard", minimum_tokens: 100, maximum_tokens: 499, animation_key: "heart_burst", animation_duration_ms: 2400, animation_size_percent: 100, overlay_enabled: true },
  { tier_code: "plus", minimum_tokens: 500, maximum_tokens: 999, animation_key: "starfall", animation_duration_ms: 3000, animation_size_percent: 120, overlay_enabled: true },
  { tier_code: "grand", minimum_tokens: 1000, maximum_tokens: 4999, animation_key: "comet_arc", animation_duration_ms: 3600, animation_size_percent: 145, overlay_enabled: true },
  { tier_code: "mythic", minimum_tokens: 5000, maximum_tokens: 9999, animation_key: "galaxy_wave", animation_duration_ms: 4400, animation_size_percent: 175, overlay_enabled: true },
  { tier_code: "legendary", minimum_tokens: 10000, maximum_tokens: null, animation_key: "legendary_portal", animation_duration_ms: 5400, animation_size_percent: 220, overlay_enabled: true },
];

describe("gift animation presentation", () => {
  it.each([
    [0, "under_100"],
    [99, "under_100"],
    [100, "standard"],
    [499, "standard"],
    [500, "plus"],
    [999, "plus"],
    [1000, "grand"],
    [4999, "grand"],
    [5000, "mythic"],
    [9999, "mythic"],
    [10000, "legendary"],
    [25000, "legendary"],
  ])("maps %i tokens to the configured %s tier", (value, expected) => {
    expect(findGiftAnimationTier(value as number, tiers)?.tier_code).toBe(expected);
  });

  it("uses the total quantity to choose toast versus overlay at 100 tokens", () => {
    expect(getGiftTotalTokens(10, 9)).toBe(90);
    expect(getGiftTotalTokens(10, 10)).toBe(100);
    expect(shouldUseGiftOverlay(getGiftTotalTokens(10, 9))).toBe(false);
    expect(shouldUseGiftOverlay(getGiftTotalTokens(10, 10))).toBe(true);
    expect(shouldUseGiftOverlay(10000, false)).toBe(false);
  });

  it("keeps large gifts prominent while scaling size with gift and tier", () => {
    expect(getGiftDisplaySizePercent(100, 70)).toBe(100);
    expect(getGiftDisplaySizePercent(175, 100)).toBe(175);
    expect(getGiftDisplaySizePercent(220, 250)).toBe(250);
  });

  it("formats the sender, quantity, and emoji for a compact gift notice", () => {
    expect(formatGiftToast("Üveys", 5, "❤️")).toBe("Üveys 5x ❤️ gönderdi!");
  });
});
