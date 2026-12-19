"use client";

import { useEffect, useState } from "react";
import { ArrowLeft, Check, LoaderCircle, Save, ShieldCheck, SlidersHorizontal } from "lucide-react";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import { getAppPath } from "@/lib/supabase/paths";

type LiveSettings = { live_media_enabled: boolean; gift_animations_enabled: boolean; wallet_store_enabled: boolean; wallet_purchase_enabled: boolean; store_notice: string; media_provider: string };
type Gift = { id: string; name: string; emoji: string; token_price: number; animation_key: string; animation_duration_ms: number; animation_size_percent: number; sound_effect_url: string | null; rarity: string; is_active: boolean };
type Tier = { tier_code: string; minimum_tokens: number; maximum_tokens: number | null; animation_key: string; animation_duration_ms: number; animation_size_percent: number; sound_effect_url: string | null; overlay_enabled: boolean; is_enabled: boolean };
type StatusMap = Record<string, string>;

const LEVELS = ["common", "rare", "epic", "legendary", "mythic"];
const GIFT_ANIMATIONS = ["rose_pop", "heart_burst", "star_twinkle", "diamond_shine", "crown_rise", "rocket_launch", "golden_cup", "dragon_flight", "galaxy_wave", "legendary_portal"];
const TIER_ANIMATIONS = ["heart_burst", "starfall", "comet_arc", "galaxy_wave", "legendary_portal"];

export default function OwnerPage() {
  const [role, setRole] = useState<string | null>(null);
  const [settings, setSettings] = useState<LiveSettings | null>(null);
  const [gifts, setGifts] = useState<Gift[]>([]);
  const [tiers, setTiers] = useState<Tier[]>([]);
  const [loading, setLoading] = useState(true);
  const [savingSettings, setSavingSettings] = useState(false);
  const [giftStatuses, setGiftStatuses] = useState<StatusMap>({});
  const [tierStatuses, setTierStatuses] = useState<StatusMap>({});
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    let active = true;
    async function load() {
      await Promise.resolve();
      const supabase = getSupabaseBrowserClient();
      if (!supabase) {
        if (active) { setError("Supabase bağlantı ayarları bulunamadı."); setLoading(false); }
        return;
      }
      const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
      const user = sessionData.session?.user;
      if (sessionError || !user) {
        if (active) { setError("Owner paneline erişmek için giriş yap."); setLoading(false); }
        return;
      }
      const { data: currentRole, error: roleError } = await supabase.rpc("vybe_current_app_role");
      if (roleError) {
        if (active) { setError(roleError.message); setLoading(false); }
        return;
      }
      if (active) setRole(currentRole as string | null);
      if (currentRole !== "owner") { if (active) setLoading(false); return; }

      const [settingsResult, giftResult, tierResult] = await Promise.all([
        supabase.from("vybe_live_settings").select("live_media_enabled,gift_animations_enabled,wallet_store_enabled,wallet_purchase_enabled,store_notice,media_provider").eq("singleton", true).single(),
        supabase.from("vybe_gift_catalog").select("id,name,emoji,token_price,animation_key,animation_duration_ms,animation_size_percent,sound_effect_url,rarity,is_active").order("token_price"),
        supabase.from("vybe_gift_animation_tiers").select("tier_code,minimum_tokens,maximum_tokens,animation_key,animation_duration_ms,animation_size_percent,sound_effect_url,overlay_enabled,is_enabled").order("minimum_tokens"),
      ]);
      const loadError = settingsResult.error ?? giftResult.error ?? tierResult.error;
      if (loadError) {
        if (active) setError(loadError.message);
      } else if (active) {
        setSettings({ ...(settingsResult.data as LiveSettings), wallet_purchase_enabled: false });
        setGifts((giftResult.data ?? []) as Gift[]);
        setTiers((tierResult.data ?? []) as Tier[]);
      }
      if (active) setLoading(false);
    }
    void load().catch((loadError) => { if (active) { setError(loadError instanceof Error ? loadError.message : "Owner ayarları yüklenemedi."); setLoading(false); } });
    return () => { active = false; };
  }, []);

  async function saveSettings() {
    if (!settings) return;
    const supabase = getSupabaseBrowserClient();
    if (!supabase) return;
    setError("");
    setNotice("");
    setSavingSettings(true);
    const { error: saveError } = await supabase.rpc("vybe_owner_update_live_settings", {
      p_live_media_enabled: settings.live_media_enabled,
      p_gift_animations_enabled: settings.gift_animations_enabled,
      p_wallet_store_enabled: settings.wallet_store_enabled,
      p_wallet_purchase_enabled: false,
      p_store_notice: settings.store_notice,
    });
    setSavingSettings(false);
    if (saveError) setError(saveError.message);
    else setNotice("Canlı yayın ve mağaza ayarları kaydedildi. Satın alma ve para çekme özellikleri kapalıdır.");
  }

  async function saveGift(gift: Gift) {
    const supabase = getSupabaseBrowserClient();
    if (!supabase) return;
    setGiftStatuses((current) => ({ ...current, [gift.id]: "saving" }));
    setError("");
    const { error: saveError } = await supabase.rpc("vybe_owner_update_gift", {
      p_gift_id: gift.id,
      p_animation_key: gift.animation_key.trim().toLowerCase(),
      p_animation_duration_ms: gift.animation_duration_ms,
      p_animation_size_percent: gift.animation_size_percent,
      p_sound_effect_url: gift.sound_effect_url?.trim() || null,
      p_animation_level: gift.rarity,
      p_is_active: gift.is_active,
    });
    setGiftStatuses((current) => ({ ...current, [gift.id]: saveError ? "error" : "saved" }));
    if (saveError) setError(`${gift.name}: ${saveError.message}`);
  }

  async function saveTier(tier: Tier) {
    const supabase = getSupabaseBrowserClient();
    if (!supabase) return;
    setTierStatuses((current) => ({ ...current, [tier.tier_code]: "saving" }));
    setError("");
    const { error: saveError } = await supabase.rpc("vybe_owner_update_animation_tier", {
      p_tier_code: tier.tier_code,
      p_minimum_tokens: tier.minimum_tokens,
      p_maximum_tokens: tier.maximum_tokens,
      p_animation_key: tier.animation_key.trim().toLowerCase(),
      p_animation_duration_ms: tier.animation_duration_ms,
      p_animation_size_percent: tier.animation_size_percent,
      p_sound_effect_url: tier.sound_effect_url?.trim() || null,
      p_overlay_enabled: tier.overlay_enabled,
      p_is_enabled: tier.is_enabled,
    });
    setTierStatuses((current) => ({ ...current, [tier.tier_code]: saveError ? "error" : "saved" }));
    if (saveError) setError(`${tier.tier_code}: ${saveError.message}`);
  }

  function updateGift<K extends keyof Gift>(id: string, key: K, value: Gift[K]) {
    setGifts((current) => current.map((gift) => gift.id === id ? { ...gift, [key]: value } : gift));
    setGiftStatuses((current) => ({ ...current, [id]: "" }));
  }

  function updateTier<K extends keyof Tier>(code: string, key: K, value: Tier[K]) {
    setTiers((current) => current.map((tier) => tier.tier_code === code ? { ...tier, [key]: value } : tier));
    setTierStatuses((current) => ({ ...current, [code]: "" }));
  }

  if (loading) return <main className="grid min-h-screen place-items-center"><LoaderCircle size={22} className="animate-spin text-white/40" /></main>;

  return (
    <main className="min-h-screen px-5 py-6 sm:px-8 sm:py-8">
      <div className="mx-auto max-w-6xl">
        <header className="flex items-center justify-between border-b border-white/[0.08] pb-5"><a href={getAppPath("feed")} className="inline-flex items-center gap-2 text-xs text-white/45 hover:text-white"><ArrowLeft size={14} /> Akış</a><a href={getAppPath()} className="text-lg font-semibold tracking-[-.06em]">VYBE<span className="text-[#5b8cff]">.</span></a><a href={getAppPath("moderator")} className="text-xs text-white/50 hover:text-white">Moderasyon</a></header>

        {role !== "owner" ? <section className="mx-auto max-w-lg py-20 text-center"><ShieldCheck size={28} className="mx-auto text-white/30" /><h1 className="mt-4 text-xl font-semibold">Owner erişimi gerekli</h1><p className="mt-2 text-sm leading-6 text-white/45">Bu hesapta Owner erişimi bulunmuyor. Owner rolü yalnızca yetkili yönetici tarafından atanabilir; herkese açık kayıt ekranı Owner rolü veremez.</p>{error && <p role="alert" className="mt-5 text-xs text-rose-200">{error}</p>}</section> : <>
          <section className="py-8 sm:py-10"><p className="text-[10px] font-semibold uppercase tracking-[.2em] text-[#8caeff]">Yönetim · Owner</p><h1 className="mt-3 text-3xl font-semibold tracking-[-.05em]">Canlı ve hediye ayarları</h1><p className="mt-2 max-w-2xl text-sm leading-6 text-white/45">Değişiklikler rol-korumalı Supabase RPC’leriyle kaydedilir. Satın alma ve para çekme kapalıdır; bu panel bunları etkinleştiremez.</p>
            {error && <p role="alert" className="mt-5 rounded-xl border border-rose-300/15 bg-rose-300/[0.04] px-4 py-3 text-xs leading-5 text-rose-100">{error}</p>}
            {notice && <p role="status" className="mt-5 inline-flex items-center gap-2 rounded-xl border border-emerald-300/15 bg-emerald-300/[0.04] px-4 py-3 text-xs text-emerald-100"><Check size={14} /> {notice}</p>}
          </section>

          {settings && <section className="rounded-2xl border border-white/[0.08] bg-[#101216]/85 p-5 sm:p-7"><div className="flex items-center gap-3"><span className="grid h-10 w-10 place-items-center rounded-xl bg-[#5b8cff]/10 text-[#a9c0ff]"><SlidersHorizontal size={18} /></span><div><h2 className="text-base font-semibold">Ürün kontrolleri</h2><p className="mt-1 text-[10px] text-white/40">Akış servisi: {settings.media_provider}</p></div></div>
            <div className="mt-6 grid gap-3 sm:grid-cols-2">{[
              ["live_media_enabled", "Canlı medyayı aç", "Yayın sağlayıcısı yapılandırılmadan etkinleştirilemez."],
              ["gift_animations_enabled", "Hediye animasyonları", "Kapalıysa canlı hediye animasyonları gösterilmez."],
              ["wallet_store_enabled", "Token mağazasını göster", "Kapalıysa kullanıcılar mağaza paketlerini görmez. Satın alma yine de kapalı kalır."],
            ].map(([field, title, description]) => <ToggleCard key={field} title={title} description={description} value={settings[field as keyof LiveSettings] as boolean} onChange={(value) => setSettings((current) => current ? { ...current, [field]: value } : current)} />)}</div>
            <label className="mt-5 block"><span className="mb-2 flex items-center justify-between text-xs text-white/55"><span>Mağazada gösterilecek açıklama</span><span className="text-white/30">{settings.store_notice.length}/300</span></span><textarea value={settings.store_notice} onChange={(event) => setSettings((current) => current ? { ...current, store_notice: event.target.value } : current)} maxLength={300} rows={2} className="w-full resize-y rounded-xl border border-white/[0.09] bg-black/20 px-3.5 py-3 text-xs leading-5 outline-none focus:border-[#759aff]/60" /></label>
            <p className="mt-3 text-[10px] leading-5 text-amber-100/65">Satın alma düğmesi her durumda “Şu anda jeton satın alımları kapalıdır. Daha sonra tekrar deneyebilirsin.” mesajını gösterir. Bu panel satın alma veya para çekme özelliğini açamaz.</p>
            <button type="button" disabled={savingSettings} onClick={() => void saveSettings()} className="mt-5 inline-flex items-center gap-2 rounded-xl bg-[#5b8cff] px-4 py-3 text-xs font-semibold text-white disabled:opacity-50">{savingSettings ? <LoaderCircle size={14} className="animate-spin" /> : <Save size={14} />} Kontrolleri kaydet</button>
          </section>}

          <section className="mt-10"><div className="mb-4"><p className="text-[10px] font-semibold uppercase tracking-[.18em] text-[#8caeff]">Hediye kataloğu</p><h2 className="mt-2 text-xl font-semibold">Animasyon ve hediye seviyesi</h2><p className="mt-1 text-xs text-white/40">Ses için yalnızca HTTPS URL kabul edilir. Efekt süresi 0,5–15 saniye; boyut yüzde 50–250.</p></div><div className="grid gap-3 lg:grid-cols-2">{gifts.map((gift) => <GiftEditor key={gift.id} gift={gift} status={giftStatuses[gift.id] ?? ""} onChange={(key, value) => updateGift(gift.id, key, value)} onSave={() => void saveGift(gift)} />)}</div></section>

          <section className="mt-10"><div className="mb-4"><p className="text-[10px] font-semibold uppercase tracking-[.18em] text-[#8caeff]">Efekt eşikleri</p><h2 className="mt-2 text-xl font-semibold">Token kademeleri</h2><p className="mt-1 text-xs text-white/40">Eşik aralıkları çakışamaz. 100 token altındaki hediyeler küçük ve kısa bildirim olarak kalır.</p></div><div className="grid gap-3 lg:grid-cols-2">{tiers.map((tier) => <TierEditor key={tier.tier_code} tier={tier} status={tierStatuses[tier.tier_code] ?? ""} onChange={(key, value) => updateTier(tier.tier_code, key, value)} onSave={() => void saveTier(tier)} />)}</div></section>

          <section className="mt-10 rounded-2xl border border-amber-200/10 bg-amber-200/[0.025] p-5 text-xs leading-5 text-amber-100/60">Gerçek ödeme toplama ve para çekme özellikleri bu panelde bulunmaz. Jeton satın alma/dönüştürme RPC’si yoktur; ödeme sağlayıcısı ve yasal gereklilikler tamamlanana kadar bakiye artışı ve gerçek para hareketi mümkün değildir.</section>
        </>}
      </div>
    </main>
  );
}

function ToggleCard({ title, description, value, onChange }: { title: string; description: string; value: boolean; onChange: (value: boolean) => void }) {
  return <button type="button" role="switch" aria-checked={value} onClick={() => onChange(!value)} className="flex items-start justify-between gap-4 rounded-xl border border-white/[0.08] bg-white/[0.02] p-4 text-left"><span><strong className="block text-xs font-medium">{title}</strong><span className="mt-1 block text-[10px] leading-4 text-white/40">{description}</span></span><span className={`relative mt-0.5 h-5 w-9 shrink-0 rounded-full transition ${value ? "bg-[#5b8cff]" : "bg-white/15"}`}><span className={`absolute top-0.5 h-4 w-4 rounded-full bg-white transition ${value ? "left-[18px]" : "left-0.5"}`} /></span></button>;
}

function GiftEditor({ gift, status, onChange, onSave }: { gift: Gift; status: string; onChange: <K extends keyof Gift>(key: K, value: Gift[K]) => void; onSave: () => void }) {
  return <article className="rounded-2xl border border-white/[0.08] bg-[#101216]/85 p-5"><header className="flex items-center justify-between gap-3"><div className="flex min-w-0 items-center gap-3"><span className="text-2xl">{gift.emoji}</span><div><h3 className="text-sm font-semibold">{gift.name}</h3><p className="mt-1 text-[10px] text-white/40">{gift.token_price.toLocaleString("tr-TR")} TOKEN · {gift.rarity}</p></div></div><Toggle value={gift.is_active} label={`${gift.name} etkin`} onChange={(value) => onChange("is_active", value)} /></header>
    <div className="mt-4 grid gap-3 sm:grid-cols-2"><SelectField label="Animasyon" value={gift.animation_key} options={GIFT_ANIMATIONS} onChange={(value) => onChange("animation_key", value)} /><SelectField label="Seviye" value={gift.rarity} options={LEVELS} onChange={(value) => onChange("rarity", value)} /><NumberField label="Süre (ms)" value={gift.animation_duration_ms} min={500} max={15000} onChange={(value) => onChange("animation_duration_ms", value)} /><NumberField label="Boyut (%)" value={gift.animation_size_percent} min={50} max={250} onChange={(value) => onChange("animation_size_percent", value)} /><div className="sm:col-span-2"><TextField label="Ses HTTPS URL (isteğe bağlı)" value={gift.sound_effect_url ?? ""} onChange={(value) => onChange("sound_effect_url", value || null)} /></div></div>
    <SaveRow status={status} onSave={onSave} />
  </article>;
}

function TierEditor({ tier, status, onChange, onSave }: { tier: Tier; status: string; onChange: <K extends keyof Tier>(key: K, value: Tier[K]) => void; onSave: () => void }) {
  return (
    <article className="rounded-2xl border border-white/[0.08] bg-[#101216]/85 p-5">
      <header className="flex items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold uppercase tracking-[.08em]">{tier.tier_code.replaceAll("_", " ")}</h3>
          <p className="mt-1 text-[10px] text-white/40">Aralık, özel efekt seviyesi ve görünürlük</p>
        </div>
        <div className="flex gap-3">
          <Toggle value={tier.overlay_enabled} label={`${tier.tier_code} overlay`} onChange={(value) => onChange("overlay_enabled", value)} />
          <Toggle value={tier.is_enabled} label={`${tier.tier_code} etkin`} onChange={(value) => onChange("is_enabled", value)} />
        </div>
      </header>
      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        <NumberField label="En az token" value={tier.minimum_tokens} min={0} max={2147483647} onChange={(value) => onChange("minimum_tokens", value)} />
        <label className="block">
          <span className="mb-1.5 block text-[10px] text-white/50">En çok token (boş = sınırsız)</span>
          <input type="number" min={tier.minimum_tokens} value={tier.maximum_tokens ?? ""} onChange={(event) => onChange("maximum_tokens", event.target.value === "" ? null : Number(event.target.value))} className="w-full rounded-lg border border-white/[0.08] bg-black/20 px-3 py-2.5 text-xs outline-none focus:border-[#759aff]/50" />
        </label>
        <SelectField label="Kademe animasyonu" value={tier.animation_key} options={TIER_ANIMATIONS} onChange={(value) => onChange("animation_key", value)} />
        <NumberField label="Süre (ms)" value={tier.animation_duration_ms} min={500} max={15000} onChange={(value) => onChange("animation_duration_ms", value)} />
        <NumberField label="Boyut (%)" value={tier.animation_size_percent} min={50} max={250} onChange={(value) => onChange("animation_size_percent", value)} />
        <div className="sm:col-span-2">
          <TextField label="Ses HTTPS URL (isteğe bağlı)" value={tier.sound_effect_url ?? ""} onChange={(value) => onChange("sound_effect_url", value || null)} />
        </div>
      </div>
      <SaveRow status={status} onSave={onSave} />
    </article>
  );
}

function TextField({ label, value, onChange }: { label: string; value: string; onChange: (value: string) => void }) {
  return <label className="block"><span className="mb-1.5 block text-[10px] text-white/50">{label}</span><input value={value} onChange={(event) => onChange(event.target.value)} maxLength={2048} className="w-full rounded-lg border border-white/[0.08] bg-black/20 px-3 py-2.5 text-xs outline-none focus:border-[#759aff]/50" /></label>;
}

function NumberField({ label, value, min, max, onChange }: { label: string; value: number; min: number; max: number; onChange: (value: number) => void }) {
  return <label className="block"><span className="mb-1.5 block text-[10px] text-white/50">{label}</span><input type="number" value={value} min={min} max={max} onChange={(event) => onChange(Number(event.target.value))} className="w-full rounded-lg border border-white/[0.08] bg-black/20 px-3 py-2.5 text-xs outline-none focus:border-[#759aff]/50" /></label>;
}

function SelectField({ label, value, options, onChange }: { label: string; value: string; options: string[]; onChange: (value: string) => void }) {
  return <label className="block"><span className="mb-1.5 block text-[10px] text-white/50">{label}</span><select value={value} onChange={(event) => onChange(event.target.value)} className="w-full rounded-lg border border-white/[0.08] bg-[#0c0e13] px-3 py-2.5 text-xs outline-none focus:border-[#759aff]/50">{options.map((option) => <option key={option} value={option}>{option}</option>)}</select></label>;
}

function Toggle({ value, label, onChange }: { value: boolean; label: string; onChange: (value: boolean) => void }) {
  return <button type="button" role="switch" aria-checked={value} aria-label={label} onClick={() => onChange(!value)} className={`relative h-5 w-9 shrink-0 rounded-full transition ${value ? "bg-[#5b8cff]" : "bg-white/15"}`}><span className={`absolute top-0.5 h-4 w-4 rounded-full bg-white transition ${value ? "left-[18px]" : "left-0.5"}`} /></button>;
}

function SaveRow({ status, onSave }: { status: string; onSave: () => void }) {
  return <div className="mt-4 flex items-center justify-end gap-3">{status === "saved" && <span className="inline-flex items-center gap-1 text-[10px] text-emerald-200"><Check size={12} /> Kaydedildi</span>}{status === "error" && <span className="text-[10px] text-rose-200">Kaydedilemedi</span>}<button type="button" disabled={status === "saving"} onClick={onSave} className="inline-flex items-center gap-2 rounded-lg border border-white/[0.1] px-3 py-2 text-[10px] font-medium text-white/70 hover:bg-white/[0.05] disabled:opacity-40">{status === "saving" ? <LoaderCircle size={13} className="animate-spin" /> : <Save size={13} />} Kaydet</button></div>;
}
