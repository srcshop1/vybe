"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft,
  ArrowUpRight,
  Check,
  CircleAlert,
  Coins,
  Gift,
  Info,
  LoaderCircle,
  LockKeyhole,
  Radio,
  RefreshCw,
  Sparkles,
  Wallet,
  X,
} from "lucide-react";
import {
  GiftAnimationQueue,
  type GiftAnimationEvent,
  type GiftAnimationQueueHandle,
} from "@/components/live/gift-animation-queue";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import { getAppPath } from "@/lib/supabase/paths";
import { findGiftAnimationTier, getGiftDisplaySizePercent } from "@/lib/gifts/presentation";

type GiftRecord = {
  id: string;
  code: string;
  name: string;
  emoji: string;
  token_price: number;
  rarity: string;
  animation_key: string;
  animation_duration_ms: number;
  animation_size_percent: number;
  sound_effect_url: string | null;
};

type TierRecord = {
  tier_code: string;
  minimum_tokens: number;
  maximum_tokens: number | null;
  animation_key: string;
  animation_duration_ms: number;
  animation_size_percent: number;
  overlay_enabled: boolean;
  is_enabled: boolean;
};

type PackageRecord = {
  id: string;
  code: string;
  name: string;
  token_amount: number;
  display_price: string;
  sort_order: number;
};

type StreamRecord = {
  id: string;
  host_id: string;
  title: string;
  category: string;
  started_at: string;
};

type FeatureSettings = {
  live_media_enabled: boolean;
  media_provider: string;
  gift_animations_enabled: boolean;
  wallet_store_enabled: boolean;
  wallet_purchase_enabled: boolean;
  store_notice: string;
};

type LedgerRecord = {
  id: string;
  transaction_type: string;
  token_delta: number;
  balance_after: number;
  created_at: string;
};

const DEFAULT_NOTICE = "Şu anda jeton satın alımları kapalıdır. Daha sonra tekrar deneyebilirsin.";

export default function LivePage() {
  const [gifts, setGifts] = useState<GiftRecord[]>([]);
  const [tiers, setTiers] = useState<TierRecord[]>([]);
  const [packages, setPackages] = useState<PackageRecord[]>([]);
  const [streams, setStreams] = useState<StreamRecord[]>([]);
  const [settings, setSettings] = useState<FeatureSettings | null>(null);
  const [balance, setBalance] = useState<number | null>(null);
  const [ledger, setLedger] = useState<LedgerRecord[]>([]);
  const [username, setUsername] = useState<string | null>(null);
  const [notice, setNotice] = useState("");
  const [loadError, setLoadError] = useState("");
  const [loading, setLoading] = useState(true);
  const queueRef = useRef<GiftAnimationQueueHandle>(null);

  const orderedTiers = useMemo(() => [...tiers].sort((a, b) => a.minimum_tokens - b.minimum_tokens), [tiers]);

  useEffect(() => {
    let active = true;
    const supabase = getSupabaseBrowserClient();

    if (!supabase) {
      void Promise.resolve().then(() => {
        if (active) {
          setLoadError("Supabase bağlantı ayarları bulunamadı.");
          setLoading(false);
        }
      });
      return () => {
        active = false;
      };
    }

    async function loadLiveModule() {
      try {
        const [featureResult, giftsResult, tiersResult, packagesResult, streamsResult, sessionResult] = await Promise.all([
          supabase!.rpc("vybe_public_feature_settings"),
          supabase!.from("vybe_gift_catalog").select("id,code,name,emoji,token_price,rarity,animation_key,animation_duration_ms,animation_size_percent,sound_effect_url").eq("is_active", true).order("token_price"),
          supabase!.from("vybe_gift_animation_tiers").select("tier_code,minimum_tokens,maximum_tokens,animation_key,animation_duration_ms,animation_size_percent,overlay_enabled,is_enabled").eq("is_enabled", true).order("minimum_tokens"),
          supabase!.from("vybe_coin_packages").select("id,code,name,token_amount,display_price,sort_order").eq("is_active", true).order("sort_order"),
          supabase!.from("vybe_live_streams").select("id,host_id,title,category,started_at").eq("status", "live").order("started_at", { ascending: false }).limit(24),
          supabase!.auth.getSession(),
        ]);

        if (!active) return;
        const firstError = featureResult.error ?? giftsResult.error ?? tiersResult.error ?? packagesResult.error ?? streamsResult.error;
        if (firstError) throw firstError;

        setSettings((featureResult.data?.[0] as FeatureSettings | undefined) ?? null);
        setGifts((giftsResult.data as GiftRecord[] | null) ?? []);
        setTiers((tiersResult.data as TierRecord[] | null) ?? []);
        setPackages((packagesResult.data as PackageRecord[] | null) ?? []);
        setStreams((streamsResult.data as StreamRecord[] | null) ?? []);

        const user = sessionResult.data.session?.user;
        if (user) {
          setUsername(user.user_metadata?.username ?? user.user_metadata?.name ?? user.email ?? "VYBE üyesi");
          const { error: profileError } = await supabase!.rpc("vybe_ensure_my_profile");
          if (profileError) throw profileError;
          const [walletResult, ledgerResult] = await Promise.all([
            supabase!.from("vybe_wallet_balances").select("token_balance").eq("user_id", user.id).maybeSingle(),
            supabase!.from("vybe_wallet_transactions").select("id,transaction_type,token_delta,balance_after,created_at").order("created_at", { ascending: false }).limit(6),
          ]);
          if (!active) return;
          if (walletResult.error) throw walletResult.error;
          if (ledgerResult.error) throw ledgerResult.error;
          setBalance(Number(walletResult.data?.token_balance ?? 0));
          setLedger((ledgerResult.data as LedgerRecord[] | null) ?? []);
        }
      } catch (error) {
        if (active) setLoadError(error instanceof Error ? error.message : "Canlı yayın modülü yüklenemedi.");
      } finally {
        if (active) setLoading(false);
      }
    }

    void loadLiveModule();
    return () => {
      active = false;
    };
  }, []);

  const purchaseNotice = DEFAULT_NOTICE;
  const storeNotice = settings?.store_notice?.trim() || DEFAULT_NOTICE;
  const mediaReady = settings?.live_media_enabled === true;

  function previewGift(gift: GiftRecord) {
    if (settings?.gift_animations_enabled === false) {
      setNotice("Hediye animasyonları şu anda kapalı.");
      return;
    }
    const tier = findGiftAnimationTier(gift.token_price, orderedTiers);
    const preview: GiftAnimationEvent = {
      id: `preview-${gift.code}-${crypto.randomUUID()}`,
      senderName: "Önizleme",
      giftName: gift.name,
      emoji: gift.emoji,
      quantity: 1,
      tokenPrice: gift.token_price,
      animationKey: gift.animation_key,
      durationMs: Math.round(((tier?.animation_duration_ms ?? gift.animation_duration_ms) + gift.animation_duration_ms) / 2),
      sizePercent: getGiftDisplaySizePercent(tier?.animation_size_percent ?? 100, gift.animation_size_percent),
      rarity: gift.rarity,
      tierCode: tier?.tier_code,
      tierAnimationKey: tier?.animation_key,
      overlayEnabled: tier?.overlay_enabled ?? gift.token_price >= 100,
      soundEffectUrl: gift.sound_effect_url ?? tier?.sound_effect_url,
      preview: true,
    };
    queueRef.current?.enqueue(preview);
  }

  async function signOut() {
    const supabase = getSupabaseBrowserClient();
    await supabase?.auth.signOut();
    window.location.assign(getAppPath("login"));
  }

  return (
    <main className="min-h-screen px-4 py-5 sm:px-7 sm:py-7">
      <GiftAnimationQueue ref={queueRef} />
      {notice && <div role="status" className="fixed bottom-5 left-1/2 z-[100] flex w-[min(94vw,30rem)] -translate-x-1/2 items-start gap-3 rounded-xl border border-blue-200/15 bg-[#131824] p-4 text-sm text-white shadow-2xl"><Info size={17} className="mt-0.5 shrink-0 text-[#8caeff]" /><span className="flex-1 leading-6">{notice}</span><button type="button" onClick={() => setNotice("")} aria-label="Bildirimi kapat" className="text-white/45 hover:text-white"><X size={16} /></button></div>}

      <div className="mx-auto max-w-7xl">
        <header className="flex items-center justify-between border-b border-white/[0.08] pb-5">
          <a href={getAppPath()} className="inline-flex items-center gap-3 text-sm text-white/55 transition hover:text-white"><ArrowLeft size={15} /><span>VYBE</span></a>
          <div className="flex items-center gap-3">
            {username ? <span className="hidden max-w-40 truncate text-xs text-white/45 sm:block">{username}</span> : <a href={getAppPath("login")} className="text-xs text-white/55 hover:text-white">Giriş yap</a>}
            {username && <button type="button" onClick={() => void signOut()} className="text-xs text-white/45 hover:text-white">Çıkış</button>}
            <span className="inline-flex items-center gap-2 rounded-full border border-white/[0.09] bg-white/[0.025] px-3 py-1.5 text-[10px] uppercase tracking-[.16em] text-white/45"><span className="h-1.5 w-1.5 rounded-full bg-[#5b8cff]" /> LIVE · TOKEN</span>
          </div>
        </header>

        <section className="grid gap-8 py-8 lg:grid-cols-[1.25fr_.75fr] lg:gap-10 lg:py-12">
          <div>
            <div className="flex items-center gap-2 text-xs font-medium uppercase tracking-[.2em] text-[#8caeff]"><Radio size={15} /> VYBE LIVE</div>
            <h1 className="mt-4 text-4xl font-semibold tracking-[-.06em] sm:text-5xl">Canlı keşfet<span className="text-white/35">.</span></h1>
            <p className="mt-4 max-w-2xl text-sm leading-6 text-white/50">Gerçek yayınlar, gerçek hediye hareketleri. Medya sağlayıcısı bağlanana kadar canlı yayın açılmaz ve sahte yayın gösterilmez.</p>

            <div className={`mt-7 flex items-start gap-3 rounded-2xl border p-4 sm:p-5 ${mediaReady ? "border-emerald-300/15 bg-emerald-300/[0.04]" : "border-amber-200/15 bg-amber-200/[0.035]"}`}>
              {mediaReady ? <Check size={18} className="mt-0.5 shrink-0 text-emerald-300" /> : <CircleAlert size={18} className="mt-0.5 shrink-0 text-amber-200" />}
              <div>
                <p className="text-sm font-medium">{mediaReady ? "Canlı medya servisi etkin" : "Canlı yayın sağlayıcısı bağlanmadı"}</p>
                <p className="mt-1 text-xs leading-5 text-white/45">{mediaReady ? `Sağlayıcı: ${settings?.media_provider ?? "—"}` : "Gerçek video akışı için LiveKit, Mux veya Agora gibi bir medya hizmeti ve sunucu tarafı anahtarları gerekir. Şu anda canlı yayın başlatma güvenlik nedeniyle kapalıdır."}</p>
              </div>
              <button type="button" disabled={!mediaReady || loading} onClick={() => setNotice("Yayın başlatma akışı, medya sağlayıcısı sunucu tarafında kurulduktan sonra açılacak.")} className="ml-auto shrink-0 rounded-lg border border-white/10 px-3 py-2 text-xs text-white/45 disabled:cursor-not-allowed disabled:opacity-50">Yayın aç</button>
            </div>

            {loadError && <p role="alert" className="mt-5 rounded-lg border border-rose-300/15 bg-rose-300/[0.04] px-4 py-3 text-xs leading-5 text-rose-100">Veriler yüklenemedi: {loadError}</p>}

            <div className="mt-8 flex items-center justify-between">
              <div>
                <h2 className="text-lg font-semibold tracking-tight">Şu anda canlı</h2>
                <p className="mt-1 text-xs text-white/40">Yalnızca veritabanındaki gerçek aktif yayınlar.</p>
              </div>
              <span className="rounded-full border border-white/[0.08] px-3 py-1 text-xs text-white/45">{streams.length} yayın</span>
            </div>

            {loading ? (
              <div className="mt-4 grid min-h-48 place-items-center rounded-2xl border border-white/[0.08] bg-white/[0.02]"><LoaderCircle size={21} className="animate-spin text-white/35" /></div>
            ) : streams.length === 0 ? (
              <div className="mt-4 rounded-2xl border border-dashed border-white/[0.11] bg-white/[0.02] px-5 py-10 text-center sm:py-14">
                <span className="mx-auto grid h-12 w-12 place-items-center rounded-2xl bg-white/[0.045] text-white/45"><Radio size={20} /></span>
                <h3 className="mt-4 text-sm font-medium">Şu an yayında kimse yok</h3>
                <p className="mx-auto mt-2 max-w-sm text-xs leading-5 text-white/40">Medya sağlayıcısı bağlanınca gerçek yayınlar burada listelenecek.</p>
              </div>
            ) : (
              <div className="mt-4 grid gap-3 sm:grid-cols-2">
                {streams.map((stream) => <div key={stream.id} className="rounded-xl border border-white/[0.08] bg-white/[0.025] p-4"><span className="text-[10px] uppercase tracking-[.15em] text-rose-200">LIVE</span><p className="mt-2 text-sm font-medium">{stream.title}</p><p className="mt-1 text-xs text-white/40">{stream.category}</p></div>)}
              </div>
            )}

            <div className="mt-8 rounded-2xl border border-white/[0.08] bg-[#101216]/80 p-5 sm:p-6">
              <div className="flex items-center justify-between gap-4">
                <div>
                  <p className="text-[10px] uppercase tracking-[.18em] text-white/35">Local preview · no database write</p>
                  <h2 className="mt-2 text-lg font-semibold">Hediye animasyonlarını dene</h2>
                </div>
                <Sparkles size={18} className="text-[#9ab4ff]" />
              </div>
              <p className="mt-2 text-xs leading-5 text-white/45">Düşük jetonlu hediyeler kısa bildirim; 100+ jetonlu hediyeler sıraya alınan özel animasyon gösterir. Bu önizleme bakiye veya gerçek hediye geçmişini değiştirmez.</p>
              <div className="mt-5 grid grid-cols-2 gap-2 sm:grid-cols-3">
                {gifts.map((gift) => <button key={gift.id} type="button" onClick={() => previewGift(gift)} className="flex min-w-0 items-center gap-3 rounded-xl border border-white/[0.07] bg-black/20 p-3 text-left transition hover:border-white/20 hover:bg-white/[0.035]">
                  <span className="text-2xl">{gift.emoji}</span>
                  <span className="min-w-0 flex-1"><span className="block truncate text-xs font-medium">{gift.name}</span><span className="mt-1 block text-[10px] text-white/40">{gift.token_price.toLocaleString("tr-TR")} TOKEN</span></span>
                  <ArrowUpRight size={13} className="shrink-0 text-white/25" />
                </button>)}
              </div>
              {gifts.length === 0 && !loading && <p className="mt-4 text-xs text-white/40">Hediye kataloğu henüz yüklenemedi.</p>}
            </div>
          </div>

          <aside className="space-y-5">
            <div className="rounded-2xl border border-white/[0.08] bg-[#101216]/85 p-5 sm:p-6">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2 text-sm font-medium"><Wallet size={16} className="text-[#8caeff]" /> VYBE TOKEN</div>
                <span className="rounded-md border border-white/[0.07] px-2 py-1 text-[9px] font-semibold uppercase tracking-[.15em] text-amber-200/75">Satın alım kapalı</span>
              </div>
              <div className="mt-6 flex items-end justify-between">
                <div><p className="text-[10px] uppercase tracking-[.16em] text-white/35">Bakiyen</p><p className="mt-1 text-3xl font-semibold tracking-[-.05em]">{balance === null ? "—" : balance.toLocaleString("tr-TR")} <span className="text-sm font-normal text-white/40">TOKEN</span></p></div>
                <Coins size={23} className="mb-1 text-[#8caeff]" />
              </div>
              {!username && <p className="mt-4 text-xs leading-5 text-white/40">Kişisel bakiyeni görmek için <a href={getAppPath("login")} className="text-[#9ab4ff] hover:text-white">giriş yap</a>.</p>}
              {username && balance === null && <p className="mt-4 text-xs text-white/40">Cüzdan yükleniyor…</p>}
            </div>

            {settings?.wallet_store_enabled !== false && <div className="rounded-2xl border border-white/[0.08] bg-[#101216]/85 p-5 sm:p-6">
              <div className="flex items-center justify-between gap-3">
                <div><p className="text-[10px] uppercase tracking-[.18em] text-white/35">VYBE TOKEN</p><h2 className="mt-2 text-lg font-semibold">Jeton mağazası</h2></div>
                <span className="rounded-lg bg-white/[0.045] p-2 text-white/55"><Coins size={17} /></span>
              </div>
              <p className="mt-2 text-xs leading-5 text-white/45">Paketler yalnızca gösterim içindir. Kart bilgisi alınmaz ve ödeme denenmez.</p>
              <p className="mt-2 text-[10px] leading-5 text-white/40">{storeNotice}</p>
              <div className="mt-5 space-y-2">
                {packages.map((pack) => <div key={pack.id} className="flex items-center justify-between gap-3 rounded-xl border border-white/[0.07] bg-black/15 p-3.5">
                  <div><p className="text-xs font-medium">{pack.name}</p><p className="mt-1 text-[10px] text-white/40">{pack.token_amount.toLocaleString("tr-TR")} TOKEN</p></div>
                  <div className="flex items-center gap-3"><span className="text-xs font-medium text-white/75">{pack.display_price.endsWith("**") ? pack.display_price : `${pack.display_price}**`}</span><button type="button" onClick={() => setNotice(purchaseNotice)} className="rounded-lg border border-white/[0.08] px-3 py-2 text-[10px] text-white/55 transition hover:border-white/20 hover:text-white">Satın al</button></div>
                </div>)}
                {packages.length === 0 && !loading && <p className="text-xs text-white/40">Paket bilgisi yüklenemedi.</p>}
              </div>
              <p className="mt-4 text-[10px] leading-5 text-white/40">** Satın alımlar şu anda kullanıma kapalıdır.</p>
              <button type="button" onClick={() => setNotice(purchaseNotice)} className="mt-3 flex w-full items-center justify-center gap-2 rounded-xl bg-white/[0.06] px-4 py-3 text-xs font-medium text-white/55 transition hover:bg-white/[0.1]">
                <LockKeyhole size={14} /> Satın alma kapalı
              </button>
            </div>}

            <div className="rounded-2xl border border-white/[0.08] bg-[#101216]/85 p-5 sm:p-6">
              <div className="flex items-center justify-between"><div className="flex items-center gap-2 text-sm font-medium"><Gift size={16} className="text-[#8caeff]" /> Son bakiye hareketleri</div><RefreshCw size={14} className="text-white/30" /></div>
              {!username ? <p className="mt-4 text-xs text-white/40">Hareketlerini görmek için giriş yap.</p> : ledger.length === 0 ? <p className="mt-4 text-xs leading-5 text-white/40">Henüz cüzdan hareketi yok. Satın alımlar kapalı olduğu için bakiye yüklenemez.</p> : <div className="mt-4 space-y-3">{ledger.map((item) => <div key={item.id} className="flex items-center justify-between gap-3 text-xs"><span className="text-white/50">{transactionLabel(item.transaction_type)} · {new Date(item.created_at).toLocaleDateString("tr-TR")}</span><span className={item.token_delta > 0 ? "text-emerald-200" : "text-white/75"}>{item.token_delta > 0 ? "+" : ""}{item.token_delta.toLocaleString("tr-TR")}</span></div>)}</div>}
              {balance !== null && <p className="mt-4 border-t border-white/[0.07] pt-3 text-[10px] text-white/35">Gerçek para çekme özelliği kapalıdır; üretici kazançları nakit değildir.</p>}
            </div>
          </aside>
        </section>

        <section className="border-t border-white/[0.08] py-8">
          <div className="flex items-end justify-between gap-4">
            <div><p className="text-[10px] uppercase tracking-[.18em] text-white/35">Animasyon kademeleri</p><h2 className="mt-2 text-lg font-semibold">Hediye büyüdükçe efekt de büyür</h2></div>
            <p className="hidden text-xs text-white/35 sm:block">{settings?.gift_animations_enabled === false ? "Animasyonlar kapalı" : "Kuyruk: aynı anda tek büyük efekt"}</p>
          </div>
          <div className="mt-5 grid gap-2 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
            {orderedTiers.map((tier) => <div key={tier.tier_code} className="rounded-xl border border-white/[0.07] bg-white/[0.02] p-3.5"><p className="text-[10px] font-semibold uppercase tracking-[.14em] text-[#9ab4ff]">{tier.tier_code.replaceAll("_", " ")}</p><p className="mt-2 text-xs font-medium">{tier.minimum_tokens.toLocaleString("tr-TR")}+ TOKEN</p><p className="mt-1 text-[10px] text-white/40">{tier.overlay_enabled ? `${tier.animation_duration_ms / 1000}s · ${tier.animation_size_percent}% boyut` : "Küçük bildirim · overlay yok"}</p></div>)}
          </div>
        </section>

        <footer className="flex flex-col gap-2 border-t border-white/[0.08] py-5 text-[10px] text-white/35 sm:flex-row sm:items-center sm:justify-between">
          <span>Satın alımlar kapalı · Gerçek tahsilat yapılmaz</span>
          <span>{settings?.media_provider === "unconfigured" ? "Canlı medya servisi yapılandırılmadı" : `Medya: ${settings?.media_provider ?? "bekleniyor"}`}</span>
        </footer>
      </div>
    </main>
  );
}

function transactionLabel(type: string): string {
  if (type === "gift_spend") return "Hediye gönderimi";
  if (type === "test_adjustment") return "Test ayarı";
  return "Cüzdan hareketi";
}
