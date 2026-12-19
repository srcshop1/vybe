"use client";

import { useEffect, useState } from "react";
import Image from "next/image";
import { ArrowLeft, CalendarDays, Clapperboard, Layers3, LoaderCircle, LockKeyhole, MessageCircle, Settings2, UserPlus, UserRoundCheck } from "lucide-react";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import { getAppPath } from "@/lib/supabase/paths";

type Profile = {
  id: string;
  username: string;
  display_name: string;
  bio: string;
  avatar_url: string | null;
  is_private: boolean;
  created_at: string;
};

type ProfileVideo = { id: string; storage_path: string; caption: string; created_at: string; signedUrl: string | null };
type ProfileSeries = { id: string; title: string; description: string; visibility: "public" | "followers" | "private"; status: "draft" | "published"; created_at: string };
type FollowRequest = { follower_id: string; created_at: string; username: string | null; display_name: string | null };
type Stats = { follower_count: number; following_count: number; video_count: number; total_likes: number; joined_at: string };

export default function ProfilePage() {
  const [profile, setProfile] = useState<Profile | null>(null);
  const [stats, setStats] = useState<Stats | null>(null);
  const [videos, setVideos] = useState<ProfileVideo[]>([]);
  const [series, setSeries] = useState<ProfileSeries[]>([]);
  const [userId, setUserId] = useState<string | null>(null);
  const [followState, setFollowState] = useState<"none" | "pending" | "accepted">("none");
  const [followRequests, setFollowRequests] = useState<FollowRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [requestBusyId, setRequestBusyId] = useState<string | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    async function load() {
      await Promise.resolve();
      const supabase = getSupabaseBrowserClient();
      if (!supabase) {
        if (active) { setError("Supabase bağlantı ayarları bulunamadı."); setLoading(false); }
        return;
      }

      try {
        const [{ data: sessionData }, queryId] = await Promise.all([
          supabase.auth.getSession(),
          Promise.resolve(new URLSearchParams(window.location.search).get("user")),
        ]);
        const currentUser = sessionData.session?.user ?? null;
        const profileId = queryId || currentUser?.id;
        if (!profileId) {
          if (active) setError("Profil kimliği bulunamadı.");
          return;
        }
        if (active) setUserId(currentUser?.id ?? null);

        const [{ data: profileData, error: profileError }, { data: statsData, error: statsError }, { data: videoRows, error: videosError }, { data: seriesRows, error: seriesError }] = await Promise.all([
          supabase.from("vybe_profiles").select("id,username,display_name,bio,avatar_url,is_private,created_at").eq("id", profileId).maybeSingle(),
          supabase.rpc("vybe_profile_stats", { p_profile_id: profileId }),
          supabase.from("vybe_videos").select("id,storage_path,caption,created_at").eq("owner_id", profileId).eq("status", "published").order("created_at", { ascending: false }).limit(60),
          supabase.from("vybe_video_series").select("id,title,description,visibility,status,created_at").eq("owner_id", profileId).order("created_at", { ascending: false }).limit(12),
        ]);
        if (profileError) throw profileError;
        if (statsError) throw statsError;
        if (videosError) throw videosError;
        if (seriesError) throw seriesError;
        if (!profileData) {
          if (active) setError("Bu profil bulunamadı veya gizli.");
          return;
        }

        const profileVideos = (videoRows as Omit<ProfileVideo, "signedUrl">[] | null) ?? [];
        const signedUrls = await Promise.all(profileVideos.map(async (video) => {
          const { data, error: signError } = await supabase.storage.from("vybe-videos").createSignedUrl(video.storage_path, 300);
          return { id: video.id, signedUrl: signError ? null : data?.signedUrl ?? null };
        }));

        let currentFollowState: "none" | "pending" | "accepted" = "none";
        let incomingRequests: FollowRequest[] = [];
        if (currentUser && currentUser.id !== profileId) {
          const { data: relationship } = await supabase.from("vybe_follows").select("status").eq("follower_id", currentUser.id).eq("followed_id", profileId).maybeSingle();
          currentFollowState = relationship?.status ?? "none";
        } else if (currentUser?.id === profileId) {
          const { data: requests, error: requestsError } = await supabase.from("vybe_follows").select("follower_id,created_at").eq("followed_id", profileId).eq("status", "pending").order("created_at", { ascending: false }).limit(50);
          if (requestsError) throw requestsError;
          const requestRows = (requests ?? []) as { follower_id: string; created_at: string }[];
          const requesterIds = requestRows.map((request) => request.follower_id);
          const { data: requesterProfiles, error: requesterError } = requesterIds.length
            ? await supabase.from("vybe_profiles").select("id,username,display_name").in("id", requesterIds)
            : { data: [], error: null };
          if (requesterError) throw requesterError;
          const requesterMap = new Map(((requesterProfiles ?? []) as { id: string; username: string; display_name: string }[]).map((requester) => [requester.id, requester]));
          incomingRequests = requestRows.map((request) => ({
            ...request,
            username: requesterMap.get(request.follower_id)?.username ?? null,
            display_name: requesterMap.get(request.follower_id)?.display_name ?? null,
          }));
        }
        if (!active) return;
        setProfile(profileData as Profile);
        setStats(((statsData as Stats[] | null) ?? [])[0] ?? null);
        setVideos(profileVideos.map((video) => ({ ...video, signedUrl: signedUrls.find((url) => url.id === video.id)?.signedUrl ?? null })));
        setSeries((seriesRows ?? []) as ProfileSeries[]);
        setFollowState(currentFollowState);
        setFollowRequests(incomingRequests);
      } catch (loadError) {
        if (active) setError(loadError instanceof Error ? loadError.message : "Profil yüklenemedi.");
      } finally {
        if (active) setLoading(false);
      }
    }
    void load();
    return () => { active = false; };
  }, []);

  async function toggleFollow() {
    if (!profile) return;
    const supabase = getSupabaseBrowserClient();
    if (!supabase || !userId) {
      window.location.assign(getAppPath("login"));
      return;
    }
    setBusy(true);
    if (followState === "none") {
      const { data, error: followError } = await supabase.from("vybe_follows").insert({ follower_id: userId, followed_id: profile.id }).select("status").single();
      setBusy(false);
      if (followError) setError(followError.message);
      else setFollowState(data.status);
    } else {
      const { error: unfollowError } = await supabase.from("vybe_follows").delete().eq("follower_id", userId).eq("followed_id", profile.id);
      setBusy(false);
      if (unfollowError) setError(unfollowError.message);
      else setFollowState("none");
    }
  }

  async function respondToFollowRequest(followerId: string, accept: boolean) {
    if (!profile || userId !== profile.id) return;
    const supabase = getSupabaseBrowserClient();
    if (!supabase) return;
    setRequestBusyId(followerId);
    const response = accept
      ? await supabase.rpc("vybe_accept_follow_request", { p_follower_id: followerId })
      : await supabase.from("vybe_follows").delete().eq("follower_id", followerId).eq("followed_id", profile.id);
    setRequestBusyId(null);
    if (response.error) {
      setError(response.error.message);
      return;
    }
    setFollowRequests((current) => current.filter((request) => request.follower_id !== followerId));
    if (accept) setStats((current) => current ? { ...current, follower_count: current.follower_count + 1 } : current);
  }

  if (loading) return <main className="grid min-h-screen place-items-center"><LoaderCircle size={22} className="animate-spin text-white/40" /></main>;
  if (error || !profile) return <main className="grid min-h-screen place-items-center px-5"><div className="max-w-sm text-center"><p className="text-sm font-medium">Profil görüntülenemedi</p><p className="mt-2 text-xs leading-5 text-white/45">{error || "Profil bulunamadı."}</p><a href={getAppPath("feed")} className="mt-5 inline-flex rounded-lg border border-white/10 px-4 py-2.5 text-xs text-white/70">Akışa dön</a></div></main>;

  const isOwner = userId === profile.id;

  return (
    <main className="min-h-screen px-5 py-6 sm:px-8 sm:py-8">
      <div className="mx-auto max-w-5xl">
        <header className="flex items-center justify-between border-b border-white/[0.08] pb-5"><a href={getAppPath("feed")} className="inline-flex items-center gap-2 text-xs text-white/45 hover:text-white"><ArrowLeft size={14} /> Akış</a><a href={getAppPath()} className="text-lg font-semibold tracking-[-.06em]">VYBE<span className="text-[#5b8cff]">.</span></a><span className="w-12" /></header>

        <section className="py-9 sm:py-12">
          <div className="flex flex-col gap-7 sm:flex-row sm:items-start">
            <div className="grid h-24 w-24 shrink-0 place-items-center overflow-hidden rounded-full border border-white/[0.12] bg-white/[0.05] text-3xl font-semibold text-white/70 sm:h-28 sm:w-28">
              {profile.avatar_url ? <Image src={profile.avatar_url} alt={`${profile.username} profil fotoğrafı`} width={112} height={112} unoptimized className="h-full w-full object-cover" /> : profile.display_name.slice(0, 1).toUpperCase() || "V"}
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-3"><h1 className="text-3xl font-semibold tracking-[-.05em]">{profile.display_name || profile.username}</h1>{profile.is_private && <span className="inline-flex items-center gap-1 rounded-full border border-white/[0.1] px-2.5 py-1 text-[10px] text-white/45"><LockKeyhole size={11} /> Gizli</span>}</div>
              <p className="mt-1 text-sm text-white/45">@{profile.username}</p>
              <div className="mt-5 flex flex-wrap gap-x-7 gap-y-3 text-sm"><Stat value={stats?.video_count ?? 0} label="video" /><Stat value={stats?.follower_count ?? 0} label="takipçi" /><Stat value={stats?.following_count ?? 0} label="takip" /><Stat value={stats?.total_likes ?? 0} label="beğeni" /></div>
              {profile.bio && <p className="mt-5 max-w-2xl whitespace-pre-wrap text-sm leading-6 text-white/65">{profile.bio}</p>}
              <p className="mt-4 inline-flex items-center gap-2 text-[10px] text-white/35"><CalendarDays size={13} /> {new Date(profile.created_at).toLocaleDateString("tr-TR", { year: "numeric", month: "long" })} tarihinde katıldı</p>
              <div className="mt-5 flex flex-wrap gap-2">
                {isOwner ? <a href={getAppPath("settings")} className="inline-flex items-center gap-2 rounded-lg border border-white/[0.1] px-4 py-2.5 text-xs text-white/75 transition hover:bg-white/[0.05]"><Settings2 size={14} /> Profili düzenle</a> : <button type="button" disabled={busy} onClick={() => void toggleFollow()} className="inline-flex items-center gap-2 rounded-lg bg-[#5b8cff] px-4 py-2.5 text-xs font-semibold text-white disabled:opacity-50">{followState === "accepted" ? <UserRoundCheck size={14} /> : <UserPlus size={14} />}{followState === "pending" ? "İstek gönderildi" : followState === "accepted" ? "Takip ediliyor · bırak" : "Takip et"}</button>}{!isOwner && (!profile.is_private || followState === "accepted") && <a href={`${getAppPath("messages")}?to=${encodeURIComponent(profile.id)}`} className="inline-flex items-center gap-2 rounded-lg border border-white/[0.1] px-4 py-2.5 text-xs text-white/65 transition hover:bg-white/[0.05]"><MessageCircle size={14} /> Mesaj gönder</a>}{(isOwner || series.length > 0) && <a href={`${getAppPath("series")}?user=${encodeURIComponent(profile.id)}`} className="inline-flex items-center gap-2 rounded-lg border border-white/[0.1] px-4 py-2.5 text-xs text-white/65 transition hover:bg-white/[0.05]"><Layers3 size={14} /> {isOwner ? `Seriler${series.length ? ` · ${series.length}` : " · oluştur"}` : `Seriler · ${series.length}`}</a>}
                <a href={getAppPath("upload")} className="inline-flex items-center gap-2 rounded-lg border border-white/[0.1] px-4 py-2.5 text-xs text-white/60 transition hover:bg-white/[0.05]"><Clapperboard size={14} /> Video yükle</a>
              </div>
            </div>
          </div>
        </section>

        {isOwner && followRequests.length > 0 && <section className="mb-8 rounded-2xl border border-white/[0.08] bg-white/[0.02] p-5"><div className="mb-4 flex items-center justify-between"><div><h2 className="text-sm font-semibold">Takip istekleri</h2><p className="mt-1 text-[10px] text-white/40">Onaylanan kişiler gizli profilinin paylaşımlarını görebilir.</p></div><span className="rounded-full bg-[#5b8cff]/15 px-2.5 py-1 text-[10px] text-[#b7ccff]">{followRequests.length}</span></div><div className="space-y-2">{followRequests.map((request) => <div key={request.follower_id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/[0.06] bg-black/10 px-3.5 py-3"><div className="min-w-0"><p className="truncate text-xs font-medium">{request.display_name || request.username || `VYBE üyesi ${request.follower_id.slice(0, 6)}`}</p><p className="mt-1 truncate text-[10px] text-white/40">@{request.username || request.follower_id.slice(0, 8)} · {new Date(request.created_at).toLocaleDateString("tr-TR")}</p></div><div className="flex gap-2"><button type="button" disabled={requestBusyId === request.follower_id} onClick={() => void respondToFollowRequest(request.follower_id, false)} className="rounded-lg border border-white/[0.1] px-3 py-2 text-[10px] text-white/60 disabled:opacity-40">Reddet</button><button type="button" disabled={requestBusyId === request.follower_id} onClick={() => void respondToFollowRequest(request.follower_id, true)} className="rounded-lg bg-[#5b8cff] px-3 py-2 text-[10px] font-semibold text-white disabled:opacity-40">{requestBusyId === request.follower_id ? "Bekle…" : "Onayla"}</button></div></div>)}</div></section>}

        {(series.length > 0 || isOwner) && <ProfileSeriesSection series={series} isOwner={isOwner} profileId={profile.id} />}

        <div className="flex items-center gap-2 border-b border-white/[0.08] pb-3 text-xs font-medium uppercase tracking-[.16em] text-white/70"><Clapperboard size={14} className="text-[#8caeff]" /> Videolar</div>
        {videos.length === 0 ? <div className="py-16 text-center"><p className="text-sm font-medium">Henüz video yok</p><p className="mt-2 text-xs text-white/40">Bu profilde yayınlanmış bir video bulunmuyor.</p></div> : <div className="grid grid-cols-2 gap-3 py-5 sm:grid-cols-3 sm:gap-4">{videos.map((video) => <a key={video.id} href={`${getAppPath("feed")}?video=${encodeURIComponent(video.id)}`} className="group relative aspect-[9/16] overflow-hidden rounded-xl border border-white/[0.08] bg-[#11141a]">{video.signedUrl ? <video src={video.signedUrl} muted playsInline preload="metadata" className="h-full w-full object-cover transition duration-500 group-hover:scale-[1.025]" /> : <div className="grid h-full place-items-center text-xs text-white/35">Önizleme kullanılamıyor</div>}<div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/80 to-transparent p-3"><p className="line-clamp-2 text-xs text-white/85">{video.caption || "VYBE videosu"}</p></div></a>)}</div>}
      </div>
    </main>
  );
}

function ProfileSeriesSection({ series, isOwner, profileId }: { series: ProfileSeries[]; isOwner: boolean; profileId: string }) {
  return (
    <section className="mb-9">
      <div className="mb-4 flex items-end justify-between gap-3">
        <div>
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[.16em] text-white/70">
            <Layers3 size={14} className="text-[#8caeff]" /> Seriler
          </div>
          <p className="mt-1 text-[10px] text-white/35">Temalara göre sıralanmış videolar</p>
        </div>
        <a href={`${getAppPath("series")}?user=${encodeURIComponent(profileId)}`} className="text-[10px] text-[#9db8ff] hover:text-white">
          {isOwner ? "Seri yönet" : "Tümünü gör"}
        </a>
      </div>
      {series.length === 0 ? (
        <p className="rounded-xl border border-dashed border-white/[0.1] px-4 py-6 text-center text-xs text-white/40">Henüz seri oluşturulmadı.</p>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {series.slice(0, 3).map((item) => (
            <a key={item.id} href={`${getAppPath("series")}?id=${encodeURIComponent(item.id)}`} className="rounded-xl border border-white/[0.08] bg-white/[0.02] p-4 transition hover:border-white/[0.17]">
              <div className="flex items-start justify-between gap-3">
                <h3 className="line-clamp-2 text-xs font-semibold">{item.title}</h3>
                <span className="shrink-0 rounded-full border border-white/[0.08] px-2 py-1 text-[9px] text-white/40">
                  {item.visibility === "public" ? "Açık" : item.visibility === "followers" ? "Takipçi" : item.status === "draft" ? "Taslak" : "Özel"}
                </span>
              </div>
              {item.description && <p className="mt-2 line-clamp-2 text-[10px] leading-4 text-white/45">{item.description}</p>}
              <p className="mt-3 text-[9px] text-white/30">{new Date(item.created_at).toLocaleDateString("tr-TR")} · Aç</p>
            </a>
          ))}
        </div>
      )}
    </section>
  );
}
function Stat({ value, label }: { value: number; label: string }) {
  return <p><strong className="font-semibold text-white">{value.toLocaleString("tr-TR")}</strong><span className="ml-1.5 text-white/45">{label}</span></p>;
}
