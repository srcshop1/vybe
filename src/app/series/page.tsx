"use client";

import { FormEvent, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowLeft, Clapperboard, Layers3, LoaderCircle, Plus, Trash2, Video } from "lucide-react";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import { getAppPath } from "@/lib/supabase/paths";

type SeriesRecord = { id: string; owner_id: string; title: string; description: string; visibility: "public" | "followers" | "private"; status: "draft" | "published"; created_at: string };
type OwnerVideo = { id: string; caption: string; created_at: string };
type VideoStorageRow = OwnerVideo & { storage_path: string };
type SeriesItem = OwnerVideo & { position: number; signedUrl: string | null };
type Visibility = SeriesRecord["visibility"];

export default function SeriesPage() {
  const router = useRouter();
  const [userId, setUserId] = useState<string | null>(null);
  const [profileId, setProfileId] = useState<string | null>(null);
  const [seriesList, setSeriesList] = useState<SeriesRecord[]>([]);
  const [series, setSeries] = useState<SeriesRecord | null>(null);
  const [items, setItems] = useState<SeriesItem[]>([]);
  const [ownerVideos, setOwnerVideos] = useState<OwnerVideo[]>([]);
  const [selectedVideoIds, setSelectedVideoIds] = useState<string[]>([]);
  const [addVideoId, setAddVideoId] = useState("");
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [visibility, setVisibility] = useState<Visibility>("public");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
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
      try {
        const [{ data: sessionData }, queryState] = await Promise.all([
          supabase.auth.getSession(),
          Promise.resolve({
            seriesId: new URLSearchParams(window.location.search).get("id"),
            queryProfileId: new URLSearchParams(window.location.search).get("user"),
          }),
        ]);
        const user = sessionData.session?.user ?? null;
        const profileTarget = queryState.queryProfileId || user?.id || null;
        if (active) { setUserId(user?.id ?? null); setProfileId(profileTarget); }

        if (queryState.seriesId) {
          const { data: seriesData, error: seriesError } = await supabase.from("vybe_video_series")
            .select("id,owner_id,title,description,visibility,status,created_at")
            .eq("id", queryState.seriesId)
            .maybeSingle();
          if (seriesError) throw seriesError;
          if (!seriesData) throw new Error("Seri bulunamadı veya bu seriyi görüntüleyemezsin.");
          const record = seriesData as SeriesRecord;
          const [seriesItems, ownVideos] = await Promise.all([
            loadSeriesItems(supabase, record.id),
            user?.id === record.owner_id ? loadOwnerVideos(supabase, record.owner_id) : Promise.resolve([]),
          ]);
          if (active) {
            setSeries(record);
            setItems(seriesItems);
            setOwnerVideos(ownVideos);
            setProfileId(record.owner_id);
          }
        } else if (profileTarget) {
          const { data, error: listError } = await supabase.from("vybe_video_series")
            .select("id,owner_id,title,description,visibility,status,created_at")
            .eq("owner_id", profileTarget)
            .order("created_at", { ascending: false })
            .limit(50);
          if (listError) throw listError;
          const ownVideos = user?.id === profileTarget ? await loadOwnerVideos(supabase, profileTarget) : [];
          if (active) {
            setSeriesList((data ?? []) as SeriesRecord[]);
            setOwnerVideos(ownVideos);
          }
        } else if (active) {
          setError("Serileri görüntülemek için bir profil seç veya giriş yap.");
        }
      } catch (loadError) {
        if (active) setError(loadError instanceof Error ? loadError.message : "Seriler yüklenemedi.");
      } finally {
        if (active) setLoading(false);
      }
    }
    void load();
    return () => { active = false; };
  }, []);

  const isOwner = Boolean(userId && profileId && userId === profileId);
  const availableVideos = useMemo(() => ownerVideos.filter((video) => !items.some((item) => item.id === video.id)), [ownerVideos, items]);

  async function createSeries(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!userId) {
      router.push(getAppPath("login"));
      return;
    }
    const supabase = getSupabaseBrowserClient();
    if (!supabase) return;
    setSaving(true); setError(""); setNotice("");
    const { data, error: createError } = await supabase.rpc("vybe_create_series", {
      p_title: title.trim(),
      p_description: description.trim(),
      p_visibility: visibility,
      p_video_ids: selectedVideoIds,
    });
    if (createError) { setSaving(false); setError(createError.message); return; }
    try {
      const createdId = data as string;
      const { data: createdSeries, error: readError } = await supabase.from("vybe_video_series").select("id,owner_id,title,description,visibility,status,created_at").eq("id", createdId).single();
      if (readError) throw readError;
      setSeries(createdSeries as SeriesRecord);
      setItems(await loadSeriesItems(supabase, createdId));
      setSeriesList([]);
      setProfileId(userId);
      setSelectedVideoIds([]);
      setNotice("Seri oluşturuldu.");
      const url = new URL(window.location.href);
      url.searchParams.set("id", createdId);
      url.searchParams.delete("user");
      window.history.pushState({}, "", url);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Seri açıldı ancak içerikleri yüklenemedi.");
    } finally {
      setSaving(false);
    }
  }

  async function addVideo() {
    if (!series || !addVideoId) return;
    const supabase = getSupabaseBrowserClient();
    if (!supabase) return;
    setSaving(true); setError("");
    const { error: addError } = await supabase.rpc("vybe_series_add_video", { p_series_id: series.id, p_video_id: addVideoId });
    if (addError) setError(addError.message);
    else {
      setItems(await loadSeriesItems(supabase, series.id));
      setAddVideoId("");
      setNotice("Video seriye eklendi.");
    }
    setSaving(false);
  }

  async function removeVideo(videoId: string) {
    if (!series) return;
    const supabase = getSupabaseBrowserClient();
    if (!supabase) return;
    setSaving(true); setError("");
    const { error: removeError } = await supabase.rpc("vybe_series_remove_video", { p_series_id: series.id, p_video_id: videoId });
    if (removeError) setError(removeError.message);
    else {
      setItems((current) => current.filter((item) => item.id !== videoId));
      setNotice("Video seriden çıkarıldı.");
    }
    setSaving(false);
  }

  function toggleSelectedVideo(id: string) {
    setSelectedVideoIds((current) => current.includes(id) ? current.filter((item) => item !== id) : current.length < 30 ? [...current, id] : current);
  }

  if (loading) return <main className="grid min-h-screen place-items-center"><LoaderCircle size={22} className="animate-spin text-white/40" /></main>;

  return (
    <main className="min-h-screen px-5 py-6 sm:px-8 sm:py-8">
      <div className="mx-auto max-w-6xl">
        <header className="flex items-center justify-between border-b border-white/[0.08] pb-5"><a href={getAppPath("profile") + (profileId ? `?user=${encodeURIComponent(profileId)}` : "")} className="inline-flex items-center gap-2 text-xs text-white/45 hover:text-white"><ArrowLeft size={14} /> Profil</a><a href={getAppPath()} className="text-lg font-semibold tracking-[-.06em]">VYBE<span className="text-[#5b8cff]">.</span></a><a href={getAppPath("feed")} className="text-xs text-white/50 hover:text-white">Akış</a></header>

        {error && <p role="alert" className="mt-6 rounded-xl border border-rose-300/15 bg-rose-300/[0.04] px-4 py-3 text-xs leading-5 text-rose-100">{error}{!userId && <a href={getAppPath("login")} className="ml-2 underline underline-offset-2">Giriş yap</a>}</p>}
        {notice && <p role="status" className="mt-6 rounded-xl border border-emerald-300/15 bg-emerald-300/[0.04] px-4 py-3 text-xs text-emerald-100">{notice}</p>}

        {series ? <>
          <section className="py-8 sm:py-11"><div className="flex flex-wrap items-start justify-between gap-4"><div><div className="flex items-center gap-2 text-[10px] font-semibold uppercase tracking-[.2em] text-[#8caeff]"><Layers3 size={14} /> Video serisi · {series.visibility === "public" ? "Herkese açık" : series.visibility === "followers" ? "Takipçiler" : "Yalnızca ben"}</div><h1 className="mt-3 text-3xl font-semibold tracking-[-.05em]">{series.title}</h1>{series.description && <p className="mt-3 max-w-2xl whitespace-pre-wrap text-sm leading-6 text-white/55">{series.description}</p>}<p className="mt-3 text-[10px] text-white/35">{items.length} video · {new Date(series.created_at).toLocaleDateString("tr-TR")}</p></div>{isOwner && <span className="rounded-lg border border-white/[0.1] px-3 py-2 text-[10px] text-white/55">Senin serin</span>}</div></section>
          {isOwner && <section className="mb-6 flex flex-wrap items-end gap-2 rounded-xl border border-white/[0.08] bg-white/[0.02] p-4"><label className="min-w-[14rem] flex-1"><span className="mb-1.5 block text-[10px] text-white/50">Seriye video ekle</span><select value={addVideoId} onChange={(event) => setAddVideoId(event.target.value)} className="w-full rounded-lg border border-white/[0.08] bg-[#0c0e13] px-3 py-2.5 text-xs outline-none focus:border-[#759aff]/50"><option value="">Video seç…</option>{availableVideos.map((video) => <option key={video.id} value={video.id}>{video.caption || `Video ${video.id.slice(0, 8)}`}</option>)}</select></label><button type="button" disabled={!addVideoId || saving} onClick={() => void addVideo()} className="inline-flex items-center gap-2 rounded-lg bg-[#5b8cff] px-4 py-2.5 text-xs font-semibold text-white disabled:opacity-40"><Plus size={14} /> Ekle</button></section>}
          {items.length === 0 ? <EmptySeries message="Bu seride henüz video yok." /> : <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 lg:grid-cols-4">{items.map((item, index) => <article key={item.id} className="group relative overflow-hidden rounded-xl border border-white/[0.08] bg-[#11141a]"><a href={`${getAppPath("feed")}?video=${encodeURIComponent(item.id)}`} className="relative block aspect-[9/16]">{item.signedUrl ? <video src={item.signedUrl} muted playsInline preload="metadata" className="h-full w-full object-cover transition duration-500 group-hover:scale-[1.025]" /> : <div className="grid h-full place-items-center text-xs text-white/35">Video önizlemesi yok</div>}<span className="absolute left-2 top-2 grid h-7 w-7 place-items-center rounded-full bg-black/50 text-[10px] font-semibold text-white">{index + 1}</span><div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/85 to-transparent p-3"><p className="line-clamp-2 text-xs text-white/90">{item.caption || "VYBE videosu"}</p></div></a>{isOwner && <button type="button" disabled={saving} onClick={() => void removeVideo(item.id)} aria-label="Videoyu seriden çıkar" className="absolute right-2 top-2 grid h-8 w-8 place-items-center rounded-full bg-black/65 text-white/75 hover:text-rose-200 disabled:opacity-50"><Trash2 size={14} /></button>}</article>)}</div>}
        </> : <>
          <section className="py-8 sm:py-11"><div className="flex items-start justify-between gap-4"><div><div className="flex items-center gap-2 text-[10px] font-semibold uppercase tracking-[.2em] text-[#8caeff]"><Layers3 size={14} /> Creator series</div><h1 className="mt-3 text-3xl font-semibold tracking-[-.05em]">Video serileri</h1><p className="mt-2 max-w-2xl text-sm leading-6 text-white/45">Bir temayı veya hikâyeyi sıralı videolarla bir araya getir. Her serinin ve videosunun görünürlüğü RLS ile korunur.</p></div>{isOwner && <span className="rounded-lg border border-white/[0.1] px-3 py-2 text-[10px] text-white/55">Kendi profilin</span>}</div></section>
          {seriesList.length === 0 ? <EmptySeries message={isOwner ? "Henüz seri oluşturmadın." : "Bu profilde görüntülenebilir seri yok."} /> : <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{seriesList.map((item) => <a key={item.id} href={`${getAppPath("series")}?id=${encodeURIComponent(item.id)}`} className="rounded-2xl border border-white/[0.08] bg-[#101216]/85 p-5 transition hover:border-white/[0.17]"><div className="flex items-start justify-between gap-3"><span className="grid h-10 w-10 place-items-center rounded-xl bg-[#5b8cff]/10 text-[#a9c0ff]"><Layers3 size={17} /></span><span className="rounded-full border border-white/[0.08] px-2.5 py-1 text-[9px] uppercase tracking-[.12em] text-white/40">{item.status === "draft" ? "Taslak" : item.visibility === "public" ? "Açık" : item.visibility === "followers" ? "Takipçi" : "Özel"}</span></div><h2 className="mt-4 line-clamp-2 text-sm font-semibold">{item.title}</h2>{item.description && <p className="mt-2 line-clamp-2 text-xs leading-5 text-white/45">{item.description}</p>}<p className="mt-4 text-[10px] text-white/35">{new Date(item.created_at).toLocaleDateString("tr-TR")} · Seriyi görüntüle</p></a>)}</section>}
          {isOwner && <section className="mt-10 rounded-2xl border border-white/[0.08] bg-[#101216]/85 p-5 sm:p-7"><div className="flex items-center gap-3"><span className="grid h-10 w-10 place-items-center rounded-xl bg-[#5b8cff]/10 text-[#a9c0ff]"><Plus size={18} /></span><div><h2 className="text-base font-semibold">Yeni seri oluştur</h2><p className="mt-1 text-[10px] text-white/40">Bir seriye en fazla 30 yayınlanmış videonu ekleyebilirsin.</p></div></div>
            <form onSubmit={(event) => void createSeries(event)} className="mt-6 space-y-4"><label className="block"><span className="mb-2 block text-xs text-white/55">Başlık</span><input value={title} onChange={(event) => setTitle(event.target.value)} maxLength={100} required className="w-full rounded-xl border border-white/[0.09] bg-black/20 px-3.5 py-3 text-sm outline-none focus:border-[#759aff]/60" /></label><label className="block"><span className="mb-2 flex items-center justify-between text-xs text-white/55"><span>Açıklama</span><span className="text-white/30">{description.length}/1000</span></span><textarea value={description} onChange={(event) => setDescription(event.target.value)} maxLength={1000} rows={3} className="w-full resize-y rounded-xl border border-white/[0.09] bg-black/20 px-3.5 py-3 text-sm leading-6 outline-none focus:border-[#759aff]/60" /></label>
              <fieldset><legend className="mb-2 text-xs text-white/55">Görünürlük</legend><div className="flex flex-wrap gap-2">{([["public", "Herkese açık"], ["followers", "Takipçiler"], ["private", "Yalnızca ben"]] as const).map(([value, label]) => <button key={value} type="button" onClick={() => setVisibility(value)} className={`rounded-lg border px-3 py-2 text-[10px] transition ${visibility === value ? "border-[#759aff]/50 bg-[#759aff]/[0.09] text-white" : "border-white/[0.08] text-white/45 hover:bg-white/[0.04]"}`}>{label}</button>)}</div></fieldset>
              <div><div className="mb-2 flex items-center justify-between"><p className="text-xs text-white/55">Videolar <span className="text-white/30">({selectedVideoIds.length}/30)</span></p>{ownerVideos.length > 0 && <button type="button" onClick={() => setSelectedVideoIds(ownerVideos.slice(0, 30).map((video) => video.id))} className="text-[10px] text-[#9db8ff]">İlk 30 videoyu seç</button>}</div>{ownerVideos.length === 0 ? <p className="rounded-xl border border-dashed border-white/[0.1] px-4 py-6 text-center text-xs text-white/40">Seri eklemeden önce bir video yükle.</p> : <div className="grid max-h-64 gap-2 overflow-y-auto sm:grid-cols-2">{ownerVideos.map((video) => <label key={video.id} className="flex cursor-pointer items-center gap-3 rounded-lg border border-white/[0.07] bg-black/15 px-3 py-2.5"><input type="checkbox" checked={selectedVideoIds.includes(video.id)} onChange={() => toggleSelectedVideo(video.id)} className="accent-[#5b8cff]" /><Video size={14} className="shrink-0 text-white/40" /><span className="line-clamp-1 text-[10px] text-white/65">{video.caption || `Video ${video.id.slice(0, 8)}`}</span></label>)}</div>}</div>
              <button type="submit" disabled={saving || !title.trim()} className="inline-flex items-center gap-2 rounded-xl bg-[#5b8cff] px-5 py-3 text-xs font-semibold text-white disabled:cursor-not-allowed disabled:opacity-40">{saving ? <LoaderCircle size={14} className="animate-spin" /> : <Clapperboard size={14} />} Seriyi oluştur</button>
            </form>
          </section>}
        </>}
      </div>
    </main>
  );
}

async function loadOwnerVideos(supabase: NonNullable<ReturnType<typeof getSupabaseBrowserClient>>, ownerId: string): Promise<OwnerVideo[]> {
  const { data, error } = await supabase.from("vybe_videos").select("id,caption,created_at").eq("owner_id", ownerId).eq("status", "published").order("created_at", { ascending: false }).limit(100);
  if (error) throw error;
  return (data ?? []) as OwnerVideo[];
}

async function loadSeriesItems(supabase: NonNullable<ReturnType<typeof getSupabaseBrowserClient>>, seriesId: string): Promise<SeriesItem[]> {
  const { data: entryRows, error: entryError } = await supabase.from("vybe_series_videos").select("video_id,position").eq("series_id", seriesId).order("position", { ascending: true });
  if (entryError) throw entryError;
  const entries = (entryRows ?? []) as { video_id: string; position: number }[];
  if (!entries.length) return [];
  const videoIds = entries.map((entry) => entry.video_id);
  const { data: videoRows, error: videoError } = await supabase.from("vybe_videos").select("id,storage_path,caption,created_at").in("id", videoIds);
  if (videoError) throw videoError;
  const videoMap = new Map(((videoRows ?? []) as VideoStorageRow[]).map((video) => [video.id, video]));
  const urls = await Promise.all(videoIds.map(async (id) => {
    const video = videoMap.get(id);
    if (!video?.storage_path) return { id, url: null };
    const signed = await supabase.storage.from("vybe-videos").createSignedUrl(video.storage_path, 300);
    return { id, url: signed.error ? null : signed.data?.signedUrl ?? null };
  }));
  return entries.flatMap((entry) => {
    const video = videoMap.get(entry.video_id);
    if (!video) return [];
    return [{ ...video, position: entry.position, signedUrl: urls.find((url) => url.id === entry.video_id)?.url ?? null }];
  });
}

function EmptySeries({ message }: { message: string }) {
  return <div className="rounded-2xl border border-dashed border-white/[0.1] bg-white/[0.02] px-5 py-14 text-center"><Layers3 size={23} className="mx-auto text-white/25" /><p className="mt-3 text-sm font-medium">{message}</p></div>;
}
