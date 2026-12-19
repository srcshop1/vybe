"use client";

import { FormEvent, useEffect, useState } from "react";
import Image from "next/image";
import { ArrowLeft, LoaderCircle, Search, Sparkles, UserRound } from "lucide-react";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import { getAppPath } from "@/lib/supabase/paths";

type DiscoverProfile = { id: string; username: string; display_name: string; bio: string; avatar_url: string | null; is_private: boolean };
type DiscoverVideo = { id: string; owner_id: string; storage_path: string; caption: string; created_at: string; username: string; display_name: string; avatar_url: string | null; signed_url: string | null };

export default function DiscoverPage() {
  const [query, setQuery] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [profiles, setProfiles] = useState<DiscoverProfile[]>([]);
  const [videos, setVideos] = useState<DiscoverVideo[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    void Promise.resolve().then(() => {
      const initial = new URLSearchParams(window.location.search).get("q")?.slice(0, 64) ?? "";
      setDraft(initial);
      setQuery(initial);
    });
  }, []);

  useEffect(() => {
    if (query === null) return;
    const activeQuery = query;
    let active = true;
    async function load() {
      setLoading(true);
      setError("");
      const supabase = getSupabaseBrowserClient();
      if (!supabase) {
        if (active) { setError("Supabase bağlantı ayarları bulunamadı."); setLoading(false); }
        return;
      }
      try {
        const normalized = activeQuery.trim().replace(/[%,_*]/g, "").slice(0, 64);
        const profileFields = "id,username,display_name,bio,avatar_url,is_private";
        const profileQuery = () => supabase.from("vybe_profiles").select(profileFields).order("created_at", { ascending: false }).limit(12);
        const profileRequests = normalized
          ? Promise.all([
              profileQuery().ilike("username", `%${normalized}%`),
              profileQuery().ilike("display_name", `%${normalized}%`),
            ])
          : Promise.all([profileQuery(), Promise.resolve({ data: [], error: null })]);
        const videoQuery = supabase.from("vybe_videos")
          .select("id,owner_id,storage_path,caption,created_at")
          .eq("status", "published")
          .order("created_at", { ascending: false });
        const videoRequest = normalized
          ? videoQuery.ilike("caption", `%${normalized}%`).limit(18)
          : videoQuery.limit(18);
        const [[usernameResult, displayNameResult], { data: videoRows, error: videoError }] = await Promise.all([profileRequests, videoRequest]);
        const profileError = usernameResult.error ?? displayNameResult.error;
        if (profileError) throw profileError;
        if (videoError) throw videoError;

        const uniqueProfiles = new Map<string, DiscoverProfile>();
        for (const profile of [...(usernameResult.data ?? []), ...(displayNameResult.data ?? [])] as DiscoverProfile[]) uniqueProfiles.set(profile.id, profile);
        const rows = (videoRows ?? []) as Omit<DiscoverVideo, "username" | "display_name" | "avatar_url" | "signed_url">[];
        const ownerIds = [...new Set(rows.map((row) => row.owner_id))];
        const videoProfiles = ownerIds.length
          ? await supabase.from("vybe_profiles").select("id,username,display_name,avatar_url").in("id", ownerIds)
          : { data: [], error: null };
        if (videoProfiles.error) throw videoProfiles.error;
        const byId = new Map(((videoProfiles.data ?? []) as Pick<DiscoverProfile, "id" | "username" | "display_name" | "avatar_url">[]).map((profile) => [profile.id, profile]));
        const decorated = await Promise.all(rows.map(async (row) => {
          const [profile, signed] = await Promise.all([
            Promise.resolve(byId.get(row.owner_id)),
            supabase.storage.from("vybe-videos").createSignedUrl(row.storage_path, 300),
          ]);
          return {
            ...row,
            username: profile?.username ?? "vybe_user",
            display_name: profile?.display_name || profile?.username || "VYBE üyesi",
            avatar_url: profile?.avatar_url ?? null,
            signed_url: signed.error ? null : signed.data?.signedUrl ?? null,
          };
        }));
        if (active) {
          setProfiles([...uniqueProfiles.values()]);
          setVideos(decorated);
        }
      } catch (loadError) {
        if (active) setError(loadError instanceof Error ? loadError.message : "Keşfet yüklenemedi.");
      } finally {
        if (active) setLoading(false);
      }
    }
    void load();
    return () => { active = false; };
  }, [query]);

  function search(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const nextQuery = draft.trim().slice(0, 64);
    const url = new URL(window.location.href);
    if (nextQuery) url.searchParams.set("q", nextQuery);
    else url.searchParams.delete("q");
    window.history.replaceState({}, "", url);
    setQuery(nextQuery);
  }

  const searching = Boolean(query?.trim());

  return (
    <main className="min-h-screen px-5 py-6 sm:px-8 sm:py-8">
      <div className="mx-auto max-w-6xl">
        <header className="flex items-center justify-between border-b border-white/[0.08] pb-5"><a href={getAppPath("feed")} className="inline-flex items-center gap-2 text-xs text-white/45 hover:text-white"><ArrowLeft size={14} /> Akış</a><a href={getAppPath()} className="text-lg font-semibold tracking-[-.06em]">VYBE<span className="text-[#5b8cff]">.</span></a><a href={getAppPath("live")} className="text-xs text-white/50 hover:text-white">Canlı</a></header>

        <section className="py-8 sm:py-12">
          <div className="flex items-center gap-2 text-[10px] font-semibold uppercase tracking-[.2em] text-[#8caeff]"><Sparkles size={14} /> Keşfet</div>
          <h1 className="mt-3 text-3xl font-semibold tracking-[-.05em] sm:text-4xl">Yeni sesler, yeni anlar<span className="text-white/35">.</span></h1>
          <p className="mt-2 text-sm text-white/45">Yayınlanmış videolarda ve görüntüleyebildiğin profillerde ara.</p>
          <form onSubmit={search} className="mt-7 flex max-w-2xl gap-2"><label className="flex min-w-0 flex-1 items-center gap-3 rounded-xl border border-white/[0.09] bg-black/20 px-4 focus-within:border-[#759aff]/60"><Search size={17} className="shrink-0 text-white/35" /><input value={draft} onChange={(event) => setDraft(event.target.value)} maxLength={64} placeholder="Kullanıcı, isim veya video açıklaması ara" className="min-w-0 flex-1 bg-transparent py-3.5 text-sm outline-none placeholder:text-white/30" /></label><button type="submit" className="rounded-xl bg-[#5b8cff] px-5 text-xs font-semibold text-white transition hover:bg-[#709aff]">Ara</button></form>
        </section>

        {error && <div role="alert" className="mb-6 rounded-xl border border-rose-300/15 bg-rose-300/[0.04] px-4 py-3 text-xs leading-5 text-rose-100">{error}</div>}
        {loading ? <div className="grid min-h-48 place-items-center"><LoaderCircle size={22} className="animate-spin text-white/40" /></div> : <>
          {profiles.length > 0 && <section className="mb-10"><div className="mb-4 flex items-baseline justify-between"><h2 className="text-sm font-semibold">{searching ? "Kişiler" : "Öne çıkan profiller"}</h2><span className="text-[10px] text-white/35">{profiles.length} profil</span></div><div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{profiles.map((profile) => <a key={profile.id} href={`${getAppPath("profile")}?user=${encodeURIComponent(profile.id)}`} className="flex min-w-0 items-center gap-3 rounded-xl border border-white/[0.08] bg-white/[0.02] p-4 transition hover:border-white/[0.17] hover:bg-white/[0.035]"><span className="grid h-11 w-11 shrink-0 place-items-center overflow-hidden rounded-full border border-white/10 bg-white/[0.06] text-sm font-semibold text-white/65">{profile.avatar_url ? <Image src={profile.avatar_url} alt="" width={44} height={44} unoptimized className="h-full w-full object-cover" /> : profile.display_name.slice(0, 1).toUpperCase() || <UserRound size={17} />}</span><span className="min-w-0 flex-1"><strong className="block truncate text-xs font-semibold">{profile.display_name || profile.username}{profile.is_private && <span className="ml-2 text-[9px] font-normal text-white/35">Gizli</span>}</strong><span className="mt-1 block truncate text-[10px] text-white/40">@{profile.username}</span>{profile.bio && <span className="mt-1 block line-clamp-1 text-[10px] text-white/45">{profile.bio}</span>}</span><span className="shrink-0 text-[10px] text-[#9db8ff]">Görüntüle</span></a>)}</div></section>}
          {videos.length > 0 ? <section><div className="mb-4 flex items-baseline justify-between"><h2 className="text-sm font-semibold">{searching ? "Videolar" : "Son videolar"}</h2><span className="text-[10px] text-white/35">{videos.length} video</span></div><div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 lg:grid-cols-4">{videos.map((video) => <a key={video.id} href={`${getAppPath("feed")}?video=${encodeURIComponent(video.id)}`} className="group relative aspect-[9/16] overflow-hidden rounded-xl border border-white/[0.08] bg-[#11141a]">{video.signed_url ? <video src={video.signed_url} muted playsInline preload="metadata" className="h-full w-full object-cover transition duration-500 group-hover:scale-[1.025]" /> : <div className="grid h-full place-items-center px-3 text-center text-xs text-white/35">Önizleme kullanılamıyor</div>}<div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/85 to-transparent p-3"><p className="line-clamp-2 text-xs text-white/90">{video.caption || "VYBE videosu"}</p><span className="mt-2 block text-[10px] text-white/50">@{video.username}</span></div></a>)}</div></section> : <div className="rounded-2xl border border-white/[0.08] bg-white/[0.02] px-5 py-12 text-center"><p className="text-sm font-medium">{searching ? "Sonuç bulunamadı" : "Henüz keşfedilecek video yok"}</p><p className="mt-2 text-xs text-white/40">{searching ? "Daha genel bir kelimeyle tekrar dene." : "Yeni yayınlanan herkese açık videolar burada görünecek."}</p></div>}
        </>}
      </div>
    </main>
  );
}
