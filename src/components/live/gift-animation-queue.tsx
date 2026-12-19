"use client";

import { getGiftTotalTokens, shouldUseGiftOverlay, formatGiftToast } from "@/lib/gifts/presentation";
import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
  type CSSProperties,
} from "react";

export type GiftAnimationEvent = {
  id: string;
  senderName: string;
  giftName: string;
  emoji: string;
  quantity: number;
  tokenPrice: number;
  animationKey: string;
  durationMs: number;
  sizePercent: number;
  rarity: string;
  tierCode?: string;
  tierAnimationKey?: string;
  overlayEnabled?: boolean;
  soundEffectUrl?: string | null;
  preview?: boolean;
};

export type GiftAnimationQueueHandle = {
  enqueue: (event: GiftAnimationEvent) => void;
};

const MAX_QUEUED_ANIMATIONS = 30;

export const GiftAnimationQueue = forwardRef<GiftAnimationQueueHandle>(function GiftAnimationQueue(_props, ref) {
  const queue = useRef<GiftAnimationEvent[]>([]);
  const playing = useRef(false);
  const animationTimer = useRef<number | null>(null);
  const toastTimer = useRef<number | null>(null);
  const advancePending = useRef(false);
  const [active, setActive] = useState<GiftAnimationEvent | null>(null);
  const [toast, setToast] = useState<GiftAnimationEvent | null>(null);

  const playNext = useCallback(() => {
    if (playing.current || advancePending.current) return;
    const next = queue.current.shift();
    if (!next) return;

    playing.current = true;
    setActive(next);
    playGiftSound(next.soundEffectUrl);
    animationTimer.current = window.setTimeout(() => {
      setActive(null);
      playing.current = false;
      advancePending.current = true;
      animationTimer.current = window.setTimeout(() => {
        advancePending.current = false;
        playNext();
      }, 140);
    }, Math.max(900, Math.min(next.durationMs, 15000)));
  }, []);

  const enqueue = useCallback((event: GiftAnimationEvent) => {
    const totalTokens = getGiftTotalTokens(event.tokenPrice, event.quantity);
    if (!shouldUseGiftOverlay(totalTokens, event.overlayEnabled ?? true)) {
      setToast(event);
      if (toastTimer.current !== null) window.clearTimeout(toastTimer.current);
      toastTimer.current = window.setTimeout(() => setToast(null), 2400);
      return;
    }

    if (queue.current.length >= MAX_QUEUED_ANIMATIONS) return;
    queue.current.push(event);
    if (!playing.current) playNext();
  }, [playNext]);

  useImperativeHandle(ref, () => ({ enqueue }), [enqueue]);

  useEffect(() => () => {
    if (animationTimer.current !== null) window.clearTimeout(animationTimer.current);
    if (toastTimer.current !== null) window.clearTimeout(toastTimer.current);
    queue.current = [];
  }, []);

  const tier = active?.tierCode ?? getTier((active?.tokenPrice ?? 0) * (active?.quantity ?? 1));
  const animationClass = active ? `vybe-gift-animation-${safeAnimationName(active.animationKey)}` : "";
  const levelClass = active ? `vybe-gift-level-${safeAnimationName(active.rarity)}` : "";
  const style = active ? {
    "--gift-size": `${Math.max(0.7, Math.min(active.sizePercent / 100, 2.5))}`,
    "--gift-duration": `${Math.max(900, Math.min(active.durationMs, 15000))}ms`,
  } as CSSProperties : undefined;

  return (
    <div className="pointer-events-none fixed inset-0 z-[90]" aria-live="polite">
      {toast && (
        <div key={toast.id} className="vybe-gift-toast absolute left-1/2 top-5 flex max-w-[calc(100vw-2rem)] -translate-x-1/2 items-center gap-3 rounded-full border border-white/10 bg-[#11141b]/95 px-4 py-2.5 text-xs text-white shadow-2xl backdrop-blur-md">
          <span className="text-lg leading-none">{toast.emoji}</span>
          <span className="truncate">{formatGiftToast(toast.senderName, toast.quantity, toast.emoji)} {toast.preview ? "· Önizleme" : ""}</span>
        </div>
      )}
      {active && (
        <div key={active.id} data-tier-animation={safeAnimationName(active.tierAnimationKey ?? active.animationKey)} className={`vybe-gift-showcase vybe-gift-tier-${tier} ${levelClass} ${animationClass}`} style={style}>
          <div className="vybe-gift-glow" />
          <div className="vybe-gift-sigil" aria-hidden="true">{active.emoji}</div>
          <div className="vybe-gift-caption">
            <span className="vybe-gift-rarity">{active.preview ? "ÖNİZLEME" : `${active.rarity.toUpperCase()} · ${tier.toUpperCase()}`}</span>
            <strong>{active.giftName} · {active.quantity}x</strong>
            <span>{active.senderName} gönderdi</span>
          </div>
        </div>
      )}
    </div>
  );
});

function safeAnimationName(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9_-]/g, "") || "default";
}

function playGiftSound(url: string | null | undefined): void {
  if (!url) return;
  try {
    const parsed = new URL(url, window.location.origin);
    if (parsed.protocol !== "https:") return;
    const audio = new Audio(parsed.toString());
    audio.volume = 0.35;
    void audio.play().catch(() => undefined);
  } catch {
    // A missing or blocked sound must not interrupt the animation queue.
  }
}

function getTier(tokenPrice: number): "standard" | "plus" | "grand" | "mythic" | "legendary" {
  if (tokenPrice >= 10000) return "legendary";
  if (tokenPrice >= 5000) return "mythic";
  if (tokenPrice >= 1000) return "grand";
  if (tokenPrice >= 500) return "plus";
  return "standard";
}
