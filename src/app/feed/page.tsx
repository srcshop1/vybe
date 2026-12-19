"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Image from "next/image";
import {
  ArrowLeft,
  Bell,
  Flag,
  Heart,
  LoaderCircle,
  MessageCircle,
  Play,
  Search,
  Send,
  Share2,
  ShieldCheck,
  UserRound,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import { getAppPath } from "@/lib/supabase/paths";

type VideoRow = {
  id: string;
  owner_id: string;
  storage_path: string;
  thumbnail_path: string | null;
  caption: string;
  visibility: "public" | "followers" | "private";
  created_at: string;
};

type ProfileRow = {
  id: string;
  username: string;
  display_name: string;
  avatar_url: string | null;
};

type FeedVideo = VideoRow & {
  videoUrl: string | null;
  username: string;
  displayName: string;
  avatarUrl: string | null;
  likeCount: number;
  commentCount: number;
  viewCount: number;
  likedByMe: boolean;
  followState: "none" | "pending" | "accepted";
};

type CommentRow = {
  id: string;
  video_id: string;
  user_id: string;
  parent_id: string | null;
  body: string;
  created_at: string;
};

type CommentItem = CommentRow & { username: string; displayName: string };

export default function FeedPage() {
  const [videos, setVideos] = useState<FeedVideo[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [userId, setUserId] = useState<string | null>(null);
  const [appRole, setAppRole] = useState<string | null>(null);
  const [activeVideoId, setActiveVideoId] = useState<string | null>(null);
  const [muted, setMuted] = useState(true);
  const [commentVideo, setCommentVideo] = useState<FeedVideo | null>(null);
  const [comments, setComments] = useState<CommentItem[]>([]);
  const [commentDraft, setCommentDraft] = useState("");
  const [replyTo, setReplyTo] = useState<CommentItem | null>(null);
  const [commentBusy, setCommentBusy] = useState(false);
  const [reportVideo, setReportVideo] = useState<FeedVideo | null>(null);
  const [reportReason, setReportReason] = useState("Spam veya yanıltıcı içerik");
  const [reportDetails, setReportDetails] = useState("");
  const [reportBusy, setReportBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const feedRef = useRef<HTMLDivElement>(null);
  const videoRefs = useRef(new Map<string, HTMLVideoElement>());

  useEffect(() => {
    const supabase = getSupabaseBrowserClient();
    let active = true;
    if (!supabase) {
      void Promise.resolve().then(() => {
        if (active) {
          setUserId(null);
          setAppRole(null);
        }
      });
      return () => { active = false; };
    }

    let authEventSeen = false;
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      authEventSeen = true;
      if (active) {
        setUserId(session?.user.id ?? null);
        setAppRole(null);
      }
    });

    void supabase.auth.getSession()
      .then(({ data, error: sessionError }) => {
        if (active && !authEventSeen) {
          setUserId(sessionError ? null : data.session?.user.id ?? null);
          setAppRole(null);
        }
      })
      .catch(() => {
        if (active && !authEventSeen) {
          setUserId(null);
          setAppRole(null);
        }
      });

    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, []);

  useEffect(() => {
    if (!userId) return;

    const supabase = getSupabaseBrowserClient();
    if (!supabase) return;

    let active = true;
    const loadRole = async () => {
      const { data, error: roleError } = await supabase.rpc("vybe_current_app_role");
      let role = roleError ? null : typeof data === "string" ? data : null;

      if (!role) {
        const { data: roleRow } = await supabase
          .from("vybe_user_roles")
          .select("role")
          .eq("user_id", userId)
          .maybeSingle();
        role = typeof roleRow?.role === "string" ? roleRow.role : null;
      }

      if (active) setAppRole(role);
    };

    void loadRole().catch(() => {
      if (active) setAppRole(null);
    });

    return () => { active = false; };
  }, [userId]);

  const loadFeed = useCallback(async () => {
    const supabase = getSupabaseBrowserClient();
    if (!supabase) throw new Error("Supabase bağlantı ayarları bulunamadı.");

    const requestedVideoId = new URLSearchParams(window.location.search).get("video");
    const videoQuery = supabase.from("vybe_videos")
      .select("id,owner_id,storage_path,thumbnail_path,caption,visibility,created_at")
      .eq("status", "published");
    const videosRequest = requestedVideoId
      ? videoQuery.eq("id", requestedVideoId).limit(1)
      : videoQuery.order("created_at", { ascending: false }).limit(30);
    const [{ data: sessionData }, { data: rows, error: videoError }] = await Promise.all([
      supabase.auth.getSession(),
      videosRequest,
    ]);
    if (videoError) throw videoError;

    const videoRows = (rows as VideoRow[] | null) ?? [];
    const signed = await Promise.all(videoRows.map(async (row) => {
      const { data, error: signError } = await supabase.storage.from("vybe-videos").createSignedUrl(row.storage_path, 300);
      return { id: row.id, videoUrl: signError ? null : data?.signedUrl ?? null };
    }));

    const ids = videoRows.map((video) => video.id);
    const ownerIds = [...new Set(videoRows.map((video) => video.owner_id))];
    const user = sessionData.session?.user ?? null;

    if (ids.length === 0) return [] as FeedVideo[];

    const [profileResult, statsResult, likesResult, followsResult] = await Promise.all([
      supabase.from("vybe_profiles").select("id,username,display_name,avatar_url,is_private").in("id", ownerIds),
      supabase.rpc("vybe_video_stats", { p_video_ids: ids }),
      user ? supabase.from("vybe_video_likes").select("video_id").eq("user_id", user.id).in("video_id", ids) : Promise.resolve({ data: [], error: null }),
      user ? supabase.from("vybe_follows").select("followed_id,status").eq("follower_id", user.id).in("followed_id", ownerIds) : Promise.resolve({ data: [], error: null }),
    ]);
    const relationshipError = profileResult.error ?? statsResult.error ?? likesResult.error ?? followsResult.error;
    if (relationshipError) throw relationshipError;

    const profiles = new Map(((profileResult.data as ProfileRow[] | null) ?? []).map((profile) => [profile.id, profile]));
    const stats = new Map(((statsResult.data as { video_id: string; like_count: number; comment_count: number; view_count: number }[] | null) ?? []).map((item) => [item.video_id, item]));
    const likedIds = new Set(((likesResult.data as { video_id: string }[] | null) ?? []).map((item) => item.video_id));
    const followStates = new Map<string, "pending" | "accepted">(((followsResult.data as { followed_id: string; status: "pending" | "accepted" }[] | null) ?? []).map((item) => [item.followed_id, item.status]));
    const signedUrls = new Map(signed.map((item) => [item.id, item.videoUrl]));

    return videoRows.map((video) => {
      const profile = profiles.get(video.owner_id);
      const counts = stats.get(video.id);
      const followState: FeedVideo["followState"] = followStates.get(video.owner_id) ?? "none";
      return {
        ...video,
        videoUrl: signedUrls.get(video.id) ?? null,
        username: profile?.username ?? "vybe_user",
        displayName: profile?.display_name || profile?.username || "VYBE üyesi",
        avatarUrl: profile?.avatar_url ?? null,
        likeCount: Number(counts?.like_count ?? 0),
        commentCount: Number(counts?.comment_count ?? 0),
        viewCount: Number(counts?.view_count ?? 0),
        likedByMe: likedIds.has(video.id),
        followState,
      };
    });
  }, []);

  useEffect(() => {
    let active = true;
    async function initialize() {
      await Promise.resolve();
      try {
        const result = await loadFeed();
        if (active) setVideos(result);
      } catch (feedError) {
        if (active) setError(feedError instanceof Error ? feedError.message : "Akış yüklenemedi.");
      } finally {
        if (active) setLoading(false);
      }
    }
    void initialize();
    return () => { active = false; };
  }, [loadFeed]);

  useEffect(() => {
    const root = feedRef.current;
    if (!root || videos.length === 0) return;
    const observer = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        const videoElement = entry.target as HTMLVideoElement;
        const id = videoElement.dataset.videoId;
        if (entry.intersectionRatio >= 0.65) {
          void videoElement.play().catch(() => undefined);
          if (id) setActiveVideoId(id);
        } else {
          videoElement.pause();
        }
      }
    }, { root, threshold: [0, 0.35, 0.65, 0.9] });

    for (const video of root.querySelectorAll<HTMLVideoElement>("video[data-video-id]")) observer.observe(video);
    return () => observer.disconnect();
  }, [videos]);

  useEffect(() => {
    if (!activeVideoId || !userId) return;
    const video = videoRefs.current.get(activeVideoId);
    const supabase = getSupabaseBrowserClient();
    if (!video || !supabase) return;

    let lastRecordedMs = 0;
    const timer = window.setInterval(() => {
      const watchMs = Math.min(3_600_000, Math.round(video.currentTime * 1000));
      if (watchMs >= lastRecordedMs + 4000) {
        lastRecordedMs = watchMs;
        void supabase.rpc("vybe_record_video_view", {
          p_video_id: activeVideoId,
          p_watch_ms: watchMs,
          p_completed: false,
        });
      }
    }, 5000);
    const onEnded = () => {
      void supabase.rpc("vybe_record_video_view", {
        p_video_id: activeVideoId,
        p_watch_ms: Math.min(3_600_000, Math.round(video.currentTime * 1000)),
        p_completed: true,
      });
    };
    video.addEventListener("ended", onEnded);
    return () => {
      window.clearInterval(timer);
      video.removeEventListener("ended", onEnded);
    };
  }, [activeVideoId, userId]);

  const activeComments = useMemo(() => commentVideo?.commentCount ?? 0, [commentVideo]);

  async function toggleLike(video: FeedVideo) {
    const supabase = getSupabaseBrowserClient();
    if (!supabase || !userId) {
      window.location.assign(getAppPath("login"));
      return;
    }
    const operation = video.likedByMe
      ? supabase.from("vybe_video_likes").delete().eq("video_id", video.id).eq("user_id", userId)
      : supabase.from("vybe_video_likes").insert({ video_id: video.id, user_id: userId });
    const { error: likeError } = await operation;
    if (likeError) {
      setNotice(likeError.message);
      return;
    }
    setVideos((current) => current.map((item) => item.id === video.id ? {
      ...item,
      likedByMe: !item.likedByMe,
      likeCount: Math.max(0, item.likeCount + (item.likedByMe ? -1 : 1)),
    } : item));
  }

  async function toggleFollow(video: FeedVideo) {
    const supabase = getSupabaseBrowserClient();
    if (!supabase || !userId) {
      window.location.assign(getAppPath("login"));
      return;
    }
    if (video.owner_id === userId) return;

    const currentState = video.followState;
    const result = currentState === "none"
      ? await supabase.from("vybe_follows").insert({ follower_id: userId, followed_id: video.owner_id }).select("status").single()
      : await supabase.from("vybe_follows").delete().eq("follower_id", userId).eq("followed_id", video.owner_id);

    if (result.error) {
      setNotice(result.error.message);
      return;
    }
    const nextState = currentState === "none" ? ((result.data as { status: "pending" | "accepted" } | null)?.status ?? "accepted") : "none";
    setVideos((current) => current.map((item) => item.owner_id === video.owner_id ? { ...item, followState: nextState } : item));
    if (nextState === "pending") setNotice("Takip isteği gönderildi.");
  }

  async function openComments(video: FeedVideo) {
    setCommentVideo(video);
    setComments([]);
    setReplyTo(null);
    setCommentDraft("");
    const supabase = getSupabaseBrowserClient();
    if (!supabase) return;

    const { data, error: commentError } = await supabase.from("vybe_video_comments")
      .select("id,video_id,user_id,parent_id,body,created_at")
      .eq("video_id", video.id)
      .eq("is_hidden", false)
      .order("created_at", { ascending: true })
      .limit(100);
    if (commentError) {
      setNotice(commentError.message);
      return;
    }
    const rows = (data as CommentRow[] | null) ?? [];
    const userIds = [...new Set(rows.map((row) => row.user_id))];
    const profiles = userIds.length
      ? await supabase.from("vybe_profiles").select("id,username,display_name,avatar_url").in("id", userIds)
      : { data: [], error: null };
    const profileMap = new Map(((profiles.data as ProfileRow[] | null) ?? []).map((profile) => [profile.id, profile]));
    setComments(rows.map((row) => {
      const profile = profileMap.get(row.user_id);
      return { ...row, username: profile?.username ?? "vybe_user", displayName: profile?.display_name || profile?.username || "VYBE üyesi" };
    }));
  }

  async function submitComment(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const body = commentDraft.trim();
    if (!commentVideo || !body) return;
    const supabase = getSupabaseBrowserClient();
    if (!supabase || !userId) {
      window.location.assign(getAppPath("login"));
      return;
    }
    setCommentBusy(true);
    const { data: authData } = await supabase.auth.getSession();
    const user = authData.session?.user;
    if (!user) {
      setCommentBusy(false);
      window.location.assign(getAppPath("login"));
      return;
    }
    const { error: insertError } = await supabase.from("vybe_video_comments").insert({
      video_id: commentVideo.id,
      user_id: user.id,
      parent_id: replyTo?.id ?? null,
      body,
    });
    setCommentBusy(false);
    if (insertError) {
      setNotice(insertError.message);
      return;
    }
    setCommentDraft("");
    setReplyTo(null);
    setVideos((current) => current.map((item) => item.id === commentVideo.id ? { ...item, commentCount: item.commentCount + 1 } : item));
    setCommentVideo((current) => current ? { ...current, commentCount: current.commentCount + 1 } : current);
    await openComments({ ...commentVideo, commentCount: commentVideo.commentCount + 1 });
  }

  async function submitVideoReport(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!reportVideo) return;
    const supabase = getSupabaseBrowserClient();
    if (!supabase || !userId) {
      window.location.assign(getAppPath("login"));
      return;
    }
    setReportBusy(true);
    const { error: reportError } = await supabase.rpc("vybe_report_video", {
      p_video_id: reportVideo.id,
      p_reason: reportReason,
      p_details: reportDetails.trim() || null,
    });
    setReportBusy(false);
    if (reportError) {
      setNotice(reportError.message);
      return;
    }
    setReportVideo(null);
    setReportDetails("");
    setNotice("Raporun alındı; moderasyon ekibi değerlendirecek.");
  }

  async function shareVideo(video: FeedVideo) {
    const url = new URL(getAppPath("feed"), window.location.origin);
    url.searchParams.set("video", video.id);
    try {
      if (navigator.share) await navigator.share({ title: "VYBE video", text: video.caption, url: url.toString() });
      else {
        await navigator.clipboard.writeText(url.toString());
        setNotice("Video bağlantısı panoya kopyalandı.");
      }
    } catch {
      // A canceled native share sheet is not an error.
    }
  }

  return (
    <main className="h-screen overflow-hidden bg-[#08090c]">
      {notice && <div role="status" className="fixed left-1/2 top-5 z-[100] flex -translate-x-1/2 items-center gap-3 rounded-xl border border-white/10 bg-[#141721] px-4 py-3 text-xs text-white shadow-xl"><span>{notice}</span><button type="button" onClick={() => setNotice("")} aria-label="Bildirimi kapat"><X size={14} /></button></div>}
      <header className="relative z-20 flex h-16 items-center justify-between border-b border-white/[0.08] px-4 sm:px-7">
        <a href={getAppPath()} aria-label="VYBE ana sayfa" className="inline-flex items-center gap-2 text-xs text-white/45 hover:text-white"><ArrowLeft size={14} /> <span className="hidden sm:inline">VYBE</span></a>
        <div className="hidden items-center gap-3 sm:flex">
          <span className="text-sm font-semibold tracking-[-.04em]">VYBE <span className="font-normal text-white/35">akış</span></span>
        </div>
        <div className="flex items-center gap-1.5">
          <a href={getAppPath("discover")} aria-label="Keşfet" className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.1] px-2 py-2 text-xs text-white/70 transition hover:bg-white/[0.05] sm:px-3"><Search size={14} /><span className="hidden sm:inline">Keşfet</span></a>
          <a href={getAppPath("messages")} aria-label="Mesajlar" className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.1] px-2 py-2 text-xs text-white/70 transition hover:bg-white/[0.05] sm:px-2.5"><MessageCircle size={14} /><span className="hidden sm:inline">Mesajlar</span></a>
          <a href={getAppPath("notifications")} aria-label="Bildirimler" className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.1] px-2 py-2 text-xs text-white/70 transition hover:bg-white/[0.05] sm:px-2.5"><Bell size={14} /><span className="hidden sm:inline">Bildirimler</span></a>
          <a href={userId ? `${getAppPath("profile")}?user=${encodeURIComponent(userId)}` : getAppPath("login")} aria-label={userId ? "Profil" : "Giriş yap"} className="inline-flex items-center justify-center rounded-lg border border-white/[0.1] px-2 py-2 text-xs text-white/70 transition hover:bg-white/[0.05] sm:px-3"><UserRound size={14} className="sm:hidden" /><span className="hidden sm:inline">{userId ? "Profil" : "Giriş"}</span></a>
          <a href={getAppPath("live")} className="hidden rounded-lg border border-white/[0.1] px-3 py-2 text-xs text-white/70 transition hover:bg-white/[0.05] sm:inline-flex">Canlı</a>
          {(appRole === "owner" || appRole === "moderator") && <a href={getAppPath("moderator")} className="hidden rounded-lg border border-white/[0.1] px-3 py-2 text-xs text-white/70 transition hover:bg-white/[0.05] sm:inline-flex">Moderasyon</a>}
          {appRole === "owner" && <a href={getAppPath("owner")} aria-label="Owner paneli" title="Owner paneli" className="inline-flex items-center gap-1 rounded-lg border border-[#7da1ff]/25 bg-[#5b8cff]/10 px-2 py-2 text-[10px] text-[#b7ccff] transition hover:bg-[#5b8cff]/15 sm:text-xs"><ShieldCheck size={14} /> Owner</a>}
          <a href={getAppPath("upload")} className="rounded-lg bg-[#5b8cff] px-2.5 py-2 text-xs font-semibold text-white transition hover:bg-[#709aff] sm:px-3.5">Yükle</a>
        </div>
      </header>

      {loading ? (
        <div className="grid h-[calc(100vh-4rem)] place-items-center"><LoaderCircle size={24} className="animate-spin text-white/40" /></div>
      ) : error ? (
        <div className="mx-auto grid h-[calc(100vh-4rem)] max-w-lg place-content-center px-6 text-center"><p className="text-sm font-medium">Akış açılamadı</p><p className="mt-2 text-xs leading-5 text-white/45">{error}</p><button type="button" onClick={() => window.location.reload()} className="mx-auto mt-5 rounded-lg border border-white/10 px-4 py-2 text-xs text-white/70">Tekrar dene</button></div>
      ) : videos.length === 0 ? (
        <div className="grid h-[calc(100vh-4rem)] place-items-center px-5">
          <div className="max-w-md text-center">
            <span className="mx-auto grid h-14 w-14 place-items-center rounded-2xl border border-white/[0.08] bg-white/[0.025] text-white/45"><Play size={20} /></span>
            <h1 className="mt-5 text-xl font-semibold">Akışta henüz video yok</h1>
            <p className="mt-2 text-sm leading-6 text-white/45">Gerçek kullanıcı videoları yayımlandığında burada görünecek. İlk videonu yükleyerek başlayabilirsin.</p>
            <a href={getAppPath("upload")} className="mt-6 inline-flex rounded-xl bg-[#5b8cff] px-5 py-3 text-sm font-semibold text-white">Video yükle</a>
          </div>
        </div>
      ) : (
        <div ref={feedRef} className="h-[calc(100vh-4rem)] snap-y snap-mandatory overflow-y-auto overscroll-contain">
          {videos.map((video) => (
            <article key={video.id} className="relative mx-auto flex h-[calc(100vh-4rem)] w-full max-w-6xl snap-start items-center justify-center overflow-hidden bg-[#08090c] sm:px-4 sm:py-4">
              <div className="relative flex h-full w-full items-center justify-center overflow-hidden sm:rounded-2xl sm:border sm:border-white/[0.07] sm:bg-black">
                {video.videoUrl ? <video
                  ref={(element) => { if (element) videoRefs.current.set(video.id, element); else videoRefs.current.delete(video.id); }}
                  data-video-id={video.id}
                  src={video.videoUrl}
                  poster={undefined}
                  muted={muted}
                  playsInline
                  loop
                  preload="metadata"
                  className="h-full w-full object-contain"
                /> : <div className="grid h-full w-full place-items-center px-6 text-center text-sm text-white/45">Video dosyasına güvenli bağlantı alınamadı.<br /><span className="mt-2 text-xs">Dosya görünürlüğünü kontrol et.</span></div>}

                <div className="pointer-events-none absolute inset-x-0 bottom-0 h-64 bg-gradient-to-t from-black/85 via-black/25 to-transparent" />
                <div className="absolute inset-x-0 bottom-0 flex items-end justify-between gap-5 p-5 sm:p-7">
                  <div className="min-w-0 max-w-[min(70vw,34rem)] text-white">
                    <div className="flex items-center gap-3">
                      <div className="grid h-10 w-10 shrink-0 place-items-center overflow-hidden rounded-full border border-white/15 bg-white/10 text-xs font-semibold text-white/80">
                        {video.avatarUrl ? <Image src={video.avatarUrl} alt="" width={40} height={40} unoptimized className="h-full w-full object-cover" /> : video.displayName.slice(0, 1).toUpperCase()}
                      </div>
                      <div className="min-w-0"><a href={`${getAppPath("profile")}?user=${encodeURIComponent(video.owner_id)}`} className="block truncate text-sm font-semibold">@{video.username}</a><p className="mt-0.5 text-[10px] text-white/55">{video.displayName}</p></div>
                      {userId !== video.owner_id && <button type="button" onClick={() => void toggleFollow(video)} className="rounded-full border border-white/50 px-3 py-1.5 text-[10px] font-semibold text-white transition hover:bg-white/10">{video.followState === "pending" ? "İstek gönderildi" : video.followState === "accepted" ? "Takip ediliyor" : "Takip et"}</button>}
                    </div>
                    {video.caption && <p className="mt-3 line-clamp-3 whitespace-pre-wrap text-sm leading-5">{video.caption}</p>}
                    <p className="mt-2 text-[10px] text-white/45">{new Date(video.created_at).toLocaleDateString("tr-TR")} · {video.visibility === "public" ? "Herkese açık" : video.visibility === "followers" ? "Takipçiler" : "Özel"}</p>
                  </div>

                  <div className="flex shrink-0 flex-col items-center gap-5 text-white">
                    <ActionButton label={video.likedByMe ? "Beğenildi" : "Beğen"} count={video.likeCount} active={video.likedByMe} onClick={() => void toggleLike(video)}><Heart size={23} fill={video.likedByMe ? "currentColor" : "none"} /></ActionButton>
                    <ActionButton label="Yorumlar" count={video.commentCount} onClick={() => void openComments(video)}><MessageCircle size={22} /></ActionButton>
                    <ActionButton label="Görüntülenme" count={video.viewCount} onClick={() => setNotice("Görüntülenme sayısı gerçek izleme kayıtlarından hesaplanır.")}><Play size={21} fill="currentColor" /></ActionButton>
                    <ActionButton label="Paylaş" onClick={() => void shareVideo(video)}><Share2 size={21} /></ActionButton>
                    {userId !== video.owner_id && <ActionButton label="Raporla" onClick={() => { if (!userId) window.location.assign(getAppPath("login")); else { setReportReason("Spam veya yanıltıcı içerik"); setReportDetails(""); setReportVideo(video); } }}><Flag size={19} /></ActionButton>}
                    <button type="button" onClick={() => setMuted((value) => !value)} aria-label={muted ? "Sesi aç" : "Sesi kapat"} className="grid h-11 w-11 place-items-center rounded-full bg-black/35 backdrop-blur transition hover:bg-black/55">{muted ? <VolumeX size={20} /> : <Volume2 size={20} />}</button>
                  </div>
                </div>
              </div>
            </article>
          ))}
        </div>
      )}

      {commentVideo && <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/55 sm:items-center sm:p-6" onClick={() => setCommentVideo(null)}>
        <section role="dialog" aria-modal="true" aria-label="Yorumlar" onClick={(event) => event.stopPropagation()} className="flex max-h-[85vh] w-full max-w-lg flex-col rounded-t-2xl border border-white/[0.1] bg-[#101216] sm:rounded-2xl">
          <header className="flex items-center justify-between border-b border-white/[0.08] px-5 py-4"><div><h2 className="text-sm font-semibold">Yorumlar</h2><p className="mt-1 text-[10px] text-white/40">{activeComments.toLocaleString("tr-TR")} yorum</p></div><button type="button" onClick={() => setCommentVideo(null)} aria-label="Yorumları kapat" className="text-white/45 hover:text-white"><X size={18} /></button></header>
          <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4">
            {comments.length === 0 ? <p className="py-8 text-center text-xs text-white/40">Henüz yorum yok. İlk yorumu sen yaz.</p> : comments.map((comment) => <div key={comment.id} className="flex gap-3"><span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-white/[0.07] text-[10px] text-white/70">{comment.displayName.slice(0,1).toUpperCase()}</span><div className="min-w-0 flex-1"><p className="text-xs"><strong className="font-medium text-white/85">@{comment.username}</strong><span className="ml-2 text-[10px] text-white/35">{new Date(comment.created_at).toLocaleString("tr-TR")}</span></p><p className="mt-1 whitespace-pre-wrap break-words text-xs leading-5 text-white/65">{comment.body}</p><button type="button" onClick={() => setReplyTo(comment)} className="mt-1 text-[10px] text-white/35 hover:text-white/70">Yanıtla</button></div></div>)}
          </div>
          {replyTo && <div className="mx-5 mb-2 flex items-center justify-between rounded-lg bg-white/[0.04] px-3 py-2 text-[10px] text-white/55"><span>@{replyTo.username} yorumuna yanıt veriyorsun</span><button type="button" onClick={() => setReplyTo(null)} aria-label="Yanıtı iptal et"><X size={13} /></button></div>}
          <form onSubmit={(event) => void submitComment(event)} className="flex gap-2 border-t border-white/[0.08] p-4"><input value={commentDraft} onChange={(event) => setCommentDraft(event.target.value)} maxLength={1000} placeholder="Yorum ekle…" className="min-w-0 flex-1 rounded-xl border border-white/[0.08] bg-black/20 px-3.5 py-3 text-xs outline-none placeholder:text-white/30 focus:border-[#759aff]/50" /><button type="submit" disabled={commentBusy || !commentDraft.trim()} aria-label="Yorumu gönder" className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-[#5b8cff] text-white disabled:opacity-40">{commentBusy ? <LoaderCircle size={16} className="animate-spin" /> : <Send size={16} />}</button></form>
        </section>
      </div>}

      {reportVideo && <div className="fixed inset-0 z-[60] grid place-items-center bg-black/65 px-4" onClick={() => setReportVideo(null)}>
        <section role="dialog" aria-modal="true" aria-label="Videoyu bildir" onClick={(event) => event.stopPropagation()} className="w-full max-w-md rounded-2xl border border-white/[0.1] bg-[#101216] p-5 sm:p-6">
          <header className="flex items-center justify-between"><div><h2 className="text-sm font-semibold">Videoyu bildir</h2><p className="mt-1 text-[10px] text-white/40">Rapor yalnızca yetkili moderatörler tarafından incelenir.</p></div><button type="button" onClick={() => setReportVideo(null)} aria-label="Bildirimi kapat" className="text-white/45 hover:text-white"><X size={17} /></button></header>
          <form onSubmit={(event) => void submitVideoReport(event)} className="mt-5 space-y-4"><label className="block"><span className="mb-2 block text-xs text-white/55">Neden</span><select value={reportReason} onChange={(event) => setReportReason(event.target.value)} className="w-full rounded-xl border border-white/[0.09] bg-[#0c0e13] px-3.5 py-3 text-xs outline-none focus:border-[#759aff]/60"><option>Spam veya yanıltıcı içerik</option><option>Taciz veya zorbalık</option><option>Nefret söylemi</option><option>Şiddet veya tehlikeli içerik</option><option>Telif hakkı ihlali</option><option>Diğer</option></select></label><label className="block"><span className="mb-2 block text-xs text-white/55">Ayrıntı <span className="text-white/30">(isteğe bağlı)</span></span><textarea value={reportDetails} onChange={(event) => setReportDetails(event.target.value)} maxLength={1000} rows={4} className="w-full resize-y rounded-xl border border-white/[0.09] bg-black/20 px-3.5 py-3 text-xs leading-5 outline-none focus:border-[#759aff]/60" placeholder="İçeriğin neden sorun oluşturduğunu açıkla." /></label><div className="flex justify-end gap-2"><button type="button" onClick={() => setReportVideo(null)} className="rounded-lg border border-white/[0.1] px-4 py-2.5 text-xs text-white/60">İptal</button><button type="submit" disabled={reportBusy} className="inline-flex items-center gap-2 rounded-lg bg-[#5b8cff] px-4 py-2.5 text-xs font-semibold text-white disabled:opacity-50">{reportBusy && <LoaderCircle size={13} className="animate-spin" />} Raporu gönder</button></div></form>
        </section>
      </div>}
    </main>
  );
}

function ActionButton({
  children,
  label,
  count,
  active,
  onClick,
}: {
  children: React.ReactNode;
  label: string;
  count?: number;
  active?: boolean;
  onClick: () => void;
}) {
  return <button type="button" aria-label={label} onClick={onClick} className={`flex flex-col items-center gap-1.5 transition ${active ? "text-rose-300" : "text-white hover:text-white/80"}`}><span className="grid h-11 w-11 place-items-center rounded-full bg-black/35 backdrop-blur hover:bg-black/55">{children}</span>{count !== undefined && <span className="text-[10px] font-medium tabular-nums">{count.toLocaleString("tr-TR")}</span>}</button>;
}
