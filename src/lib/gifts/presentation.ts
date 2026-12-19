export type AnimationTierRange = {
  tier_code: string;
  minimum_tokens: number;
  maximum_tokens: number | null;
  animation_key: string;
  animation_duration_ms: number;
  animation_size_percent: number;
  sound_effect_url?: string | null;
  overlay_enabled: boolean;
};

export function findGiftAnimationTier(
  tokenPrice: number,
  tiers: readonly AnimationTierRange[],
): AnimationTierRange | undefined {
  if (!Number.isFinite(tokenPrice) || tokenPrice < 0) return undefined;
  return tiers.find((tier) =>
    tokenPrice >= tier.minimum_tokens &&
    (tier.maximum_tokens === null || tokenPrice <= tier.maximum_tokens),
  );
}

export function getGiftTotalTokens(unitTokenPrice: number, quantity: number): number {
  const safePrice = Number.isFinite(unitTokenPrice) ? Math.max(0, unitTokenPrice) : 0;
  const safeQuantity = Number.isInteger(quantity) && quantity > 0 ? quantity : 1;
  return Math.round(safePrice * safeQuantity);
}

export function getGiftDisplaySizePercent(tierSizePercent: number, giftSizePercent: number): number {
  const tierSize = Number.isFinite(tierSizePercent) ? Math.max(50, Math.min(250, tierSizePercent)) : 100;
  const giftSize = Number.isFinite(giftSizePercent) ? Math.max(50, Math.min(250, giftSizePercent)) : 100;
  return Math.max(100, Math.min(250, Math.round(tierSize * giftSize / 100)));
}

export function shouldUseGiftOverlay(totalTokens: number, tierEnabled = true): boolean {
  return totalTokens >= 100 && tierEnabled;
}

export function formatGiftToast(sender: string, quantity: number, emoji: string): string {
  const safeQuantity = Number.isInteger(quantity) && quantity > 0 ? quantity : 1;
  return `${sender} ${safeQuantity}x ${emoji} gönderdi!`;
}
