"use client";

import { FormEvent, useEffect, useState } from "react";
import { ArrowLeft, Check, LoaderCircle, LockKeyhole, Save, ShieldCheck } from "lucide-react";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import { getAppPath } from "@/lib/supabase/paths";

type EditableProfile = { username: string; display_name: string; bio: string; is_private: boolean };

export default function SettingsPage() {
  const [userId, setUserId] = useState<string | null>(null);
  const [profile, setProfile] = useState<EditableProfile>({ username: "", display_name: "", bio: "", is_private: false });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);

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
        if (active) { setError("Profili düzenlemek için giriş yap."); setLoading(false); }
        return;
      }
      const { error: ensureError } = await supabase.rpc("vybe_ensure_my_profile");
      if (ensureError) {
        if (active) { setError(ensureError.message); setLoading(false); }
        return;
      }
      const { data, error: profileError } = await supabase.from("vybe_profiles").select("username,display_name,bio,is_private").eq("id", user.id).single();
      if (profileError) {
        if (active) { setError(profileError.message); setLoading(false); }
        return;
      }
      if (active) {
        setUserId(user.id);
        setProfile(data as EditableProfile);
        setLoading(false);
      }
    }
    void load();
    return () => { active = false; };
  }, []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!userId) return;
    setError("");
    setSaved(false);
    const username = profile.username.trim().toLowerCase();
    if (!/^[a-z0-9._]{3,30}$/.test(username)) {
      setError("Kullanıcı adı 3–30 karakter olmalı; küçük harf, rakam, nokta ve alt çizgi kullan.");
      return;
    }
    setSaving(true);
    const supabase = getSupabaseBrowserClient();
    const { error: updateError } = await supabase!.from("vybe_profiles").update({
      username,
      display_name: profile.display_name.trim().slice(0, 60),
      bio: profile.bio.trim().slice(0, 160),
      is_private: profile.is_private,
    }).eq("id", userId);
    setSaving(false);
    if (updateError) setError(updateError.message);
    else {
      setProfile((current) => ({ ...current, username }));
      setSaved(true);
    }
  }

  if (loading) return <main className="grid min-h-screen place-items-center"><LoaderCircle size={22} className="animate-spin text-white/40" /></main>;

  return (
    <main className="min-h-screen px-5 py-6 sm:px-8 sm:py-8">
      <div className="mx-auto max-w-3xl">
        <header className="flex items-center justify-between border-b border-white/[0.08] pb-5"><a href={getAppPath("profile")} className="inline-flex items-center gap-2 text-xs text-white/45 hover:text-white"><ArrowLeft size={14} /> Profile dön</a><a href={getAppPath()} className="text-lg font-semibold tracking-[-.06em]">VYBE<span className="text-[#5b8cff]">.</span></a><span className="w-20" /></header>
        <section className="mx-auto max-w-xl py-10 sm:py-14">
          <p className="text-[10px] font-semibold uppercase tracking-[.2em] text-[#8caeff]">Hesap</p>
          <h1 className="mt-3 text-3xl font-semibold tracking-[-.05em]">Profili düzenle</h1>
          <p className="mt-2 text-sm leading-6 text-white/45">Değişiklikler Supabase profilinde saklanır; rol ve rozet alanları istemciden değiştirilemez.</p>

          {error && <p role="alert" className="mt-6 rounded-lg border border-rose-300/15 bg-rose-300/[0.04] px-4 py-3 text-xs leading-5 text-rose-100">{error}</p>}
          {saved && <p role="status" className="mt-6 inline-flex items-center gap-2 rounded-lg border border-emerald-300/15 bg-emerald-300/[0.04] px-4 py-3 text-xs text-emerald-100"><Check size={14} /> Profil kaydedildi.</p>}

          <form onSubmit={(event) => void submit(event)} className="mt-7 space-y-5">
            <label className="block"><span className="mb-2 block text-xs text-white/55">Kullanıcı adı</span><span className="flex items-center rounded-xl border border-white/[0.09] bg-black/20 px-3.5 focus-within:border-[#759aff]/60"><span className="text-sm text-white/35">@</span><input value={profile.username} onChange={(event) => setProfile((current) => ({ ...current, username: event.target.value }))} maxLength={30} autoComplete="username" className="w-full bg-transparent px-2 py-3 text-sm outline-none" /></span></label>
            <label className="block"><span className="mb-2 block text-xs text-white/55">Görünen ad</span><input value={profile.display_name} onChange={(event) => setProfile((current) => ({ ...current, display_name: event.target.value }))} maxLength={60} className="w-full rounded-xl border border-white/[0.09] bg-black/20 px-3.5 py-3 text-sm outline-none focus:border-[#759aff]/60" /></label>
            <label className="block"><span className="mb-2 flex items-center justify-between text-xs text-white/55"><span>Biyografi</span><span className="text-white/30">{profile.bio.length}/160</span></span><textarea value={profile.bio} onChange={(event) => setProfile((current) => ({ ...current, bio: event.target.value }))} maxLength={160} rows={4} className="w-full resize-y rounded-xl border border-white/[0.09] bg-black/20 px-3.5 py-3 text-sm leading-6 outline-none focus:border-[#759aff]/60" /></label>

            <button type="button" role="switch" aria-checked={profile.is_private} onClick={() => setProfile((current) => ({ ...current, is_private: !current.is_private }))} className="flex w-full items-center justify-between rounded-xl border border-white/[0.08] bg-white/[0.02] p-4 text-left">
              <span className="flex items-start gap-3"><span className="mt-0.5 text-white/55">{profile.is_private ? <LockKeyhole size={16} /> : <ShieldCheck size={16} />}</span><span><strong className="block text-xs font-medium">Gizli hesap</strong><span className="mt-1 block text-[10px] leading-4 text-white/40">Açık hesapta herkese açık videolar görünür. Gizli hesapta yalnızca onaylı takipçiler erişebilir.</span></span></span>
              <span className={`relative h-5 w-9 shrink-0 rounded-full transition ${profile.is_private ? "bg-[#5b8cff]" : "bg-white/15"}`}><span className={`absolute top-0.5 h-4 w-4 rounded-full bg-white transition ${profile.is_private ? "left-[18px]" : "left-0.5"}`} /></span>
            </button>

            <button type="submit" disabled={saving || !userId} className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#5b8cff] px-4 py-3.5 text-sm font-semibold text-white transition hover:bg-[#709aff] disabled:cursor-not-allowed disabled:opacity-50">{saving ? <LoaderCircle size={16} className="animate-spin" /> : <Save size={16} />} Değişiklikleri kaydet</button>
          </form>
        </section>
      </div>
    </main>
  );
}
