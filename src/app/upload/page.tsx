"use client";

import { ChangeEvent, FormEvent, useEffect, useState } from "react";
import { ArrowLeft, Check, Clapperboard, LoaderCircle, UploadCloud, X } from "lucide-react";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import { getAppPath } from "@/lib/supabase/paths";
import { compressVideoForUpload } from "@/lib/supabase/video-compression";
import { getVideoExtension, uploadVideoWithProgress, validateVideoFile } from "@/lib/supabase/video-upload";

type Visibility = "public" | "followers" | "private";
type UploadState = "idle" | "compressing" | "uploading" | "saving" | "complete" | "error";

export default function UploadPage() {
  const [file, setFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [caption, setCaption] = useState("");
  const [visibility, setVisibility] = useState<Visibility>("public");
  const [uploadState, setUploadState] = useState<UploadState>("idle");
  const [progress, setProgress] = useState(0);
  const [preparedSize, setPreparedSize] = useState<number | null>(null);
  const [error, setError] = useState("");
  const [signedIn, setSignedIn] = useState<boolean | null>(null);

  useEffect(() => {
    let active = true;
    const supabase = getSupabaseBrowserClient();
    if (!supabase) {
      void Promise.resolve().then(() => { if (active) setSignedIn(false); });
      return () => { active = false; };
    }
    void supabase.auth.getSession().then(({ data, error: sessionError }) => {
      if (active) setSignedIn(!sessionError && Boolean(data.session));
    });
    return () => { active = false; };
  }, []);

  useEffect(() => () => {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
  }, [previewUrl]);

  function selectFile(event: ChangeEvent<HTMLInputElement>) {
    const nextFile = event.target.files?.[0] ?? null;
    setError("");
    setPreparedSize(null);
    setProgress(0);
    setUploadState("idle");
    if (!nextFile) return;
    const validationError = validateVideoFile(nextFile);
    if (validationError) {
      setFile(null);
      setPreviewUrl(null);
      setError(validationError);
      return;
    }
    setFile(nextFile);
    setPreviewUrl(URL.createObjectURL(nextFile));
  }

  function clearFile() {
    setFile(null);
    setPreviewUrl(null);
    setPreparedSize(null);
    setProgress(0);
    setUploadState("idle");
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    if (!file) {
      setError("Yüklemek için önce bir video seç.");
      return;
    }
    const fileError = validateVideoFile(file);
    if (fileError) {
      setError(fileError);
      return;
    }

    const supabase = getSupabaseBrowserClient();
    if (!supabase) {
      setError("Supabase bağlantı ayarları bulunamadı.");
      return;
    }

    const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
    const user = sessionData.session?.user;
    if (sessionError || !user) {
      setError("Video yüklemek için giriş yap.");
      return;
    }

    const { error: profileError } = await supabase.rpc("vybe_ensure_my_profile");
    if (profileError) {
      setError(profileError.message);
      return;
    }

    let uploadedObjectPath: string | null = null;
    let uploadCompleted = false;
    setPreparedSize(null);
    setUploadState("compressing");
    setProgress(0);

    try {
      const uploadFile = await compressVideoForUpload(file, setProgress);
      setPreparedSize(uploadFile.size);

      const extension = getVideoExtension(uploadFile.type);
      if (!extension) throw new Error("Dönüştürülmüş video biçimi desteklenmiyor.");

      const objectPath = `${user.id}/${crypto.randomUUID()}.${extension}`;
      uploadedObjectPath = objectPath;
      setUploadState("uploading");
      setProgress(0);
      await uploadVideoWithProgress(uploadFile, objectPath, setProgress);
      uploadCompleted = true;
      setUploadState("saving");

      const { error: insertError } = await supabase.from("vybe_videos").insert({
        owner_id: user.id,
        storage_path: objectPath,
        caption: caption.trim(),
        visibility,
        comments_enabled: true,
      });
      if (insertError) throw insertError;

      setUploadState("complete");
      setProgress(100);
      window.location.assign(getAppPath("feed"));
    } catch (uploadError) {
      if (uploadCompleted && uploadedObjectPath) {
        await supabase.storage.from("vybe-videos").remove([uploadedObjectPath]);
      }
      setUploadState("error");
      setError(uploadError instanceof Error ? uploadError.message : "Video yüklenemedi.");
    }
  }

  const isBusy = uploadState === "compressing" || uploadState === "uploading" || uploadState === "saving";

  return (
    <main className="min-h-screen px-5 py-6 sm:px-8 sm:py-8">
      <div className="mx-auto max-w-5xl">
        <header className="flex items-center justify-between border-b border-white/[0.08] pb-5">
          <a href={getAppPath("feed")} className="inline-flex items-center gap-2 text-xs text-white/50 hover:text-white"><ArrowLeft size={14} /> Akışa dön</a>
          <a href={getAppPath()} className="text-lg font-semibold tracking-[-.06em]">VYBE<span className="text-[#5b8cff]">.</span></a>
        </header>

        <div className="mx-auto grid max-w-4xl gap-8 py-8 lg:grid-cols-[1fr_.9fr] lg:py-12">
          <div>
            <div className="inline-flex items-center gap-2 text-xs uppercase tracking-[.18em] text-[#8caeff]"><Clapperboard size={15} /> Studio · Upload</div>
            <h1 className="mt-4 text-4xl font-semibold tracking-[-.06em]">Bir anını paylaş<span className="text-white/35">.</span></h1>
            <p className="mt-3 max-w-lg text-sm leading-6 text-white/50">MP4, WebM veya MOV · en fazla 50 MB. Yüklemeden önce video tarayıcıda 720p · Dengeli (30 fps, yaklaşık 1,7 Mbps video) olarak MP4’e dönüştürülür. Sıkıştırma ve yükleme süresi cihaza, videoya ve internet hızına bağlıdır; 3–4 saniye garanti edilemez.</p>

            {signedIn === false && <div className="mt-6 rounded-xl border border-amber-200/15 bg-amber-200/[0.04] p-4 text-xs leading-5 text-amber-100/80">Video yüklemek için <a href={getAppPath("login")} className="font-semibold text-amber-100 underline underline-offset-2">giriş yapman</a> gerekiyor.</div>}

            <form onSubmit={(event) => void submit(event)} className="mt-7 space-y-5">
              {!file ? (
                <label className="flex min-h-48 cursor-pointer flex-col items-center justify-center rounded-2xl border border-dashed border-white/[0.15] bg-white/[0.02] px-6 py-8 text-center transition hover:border-[#759aff]/40 hover:bg-[#759aff]/[0.025]">
                  <input type="file" accept="video/mp4,video/webm,video/quicktime" onChange={selectFile} className="sr-only" />
                  <span className="grid h-12 w-12 place-items-center rounded-2xl bg-[#5b8cff]/10 text-[#8caeff]"><UploadCloud size={22} /></span>
                  <span className="mt-4 text-sm font-medium">Video seç veya buraya bırak</span>
                  <span className="mt-1.5 text-xs text-white/40">MP4 · WebM · MOV · 50 MB’a kadar</span>
                </label>
              ) : (
                <div className="rounded-2xl border border-white/[0.1] bg-[#101216] p-3">
                  <div className="flex items-center justify-between gap-3 px-1 pb-3">
                    <div className="min-w-0"><p className="truncate text-xs font-medium">{file.name}</p><p className="mt-1 text-[10px] text-white/40">Kaynak {(file.size / (1024 * 1024)).toFixed(1)} MB · {file.type}{preparedSize !== null && <> → MP4 {(preparedSize / (1024 * 1024)).toFixed(1)} MB</>}</p></div>
                    {!isBusy && <button type="button" onClick={clearFile} aria-label="Videoyu kaldır" className="rounded-lg p-2 text-white/40 hover:bg-white/[0.06] hover:text-white"><X size={15} /></button>}
                  </div>
                  {previewUrl && <video src={previewUrl} controls playsInline muted className="max-h-[26rem] w-full rounded-xl bg-black object-contain" />}
                </div>
              )}

              <label className="block">
                <span className="mb-2 flex items-center justify-between text-xs text-white/55"><span>Açıklama</span><span className="text-white/30">{caption.length}/2200</span></span>
                <textarea value={caption} onChange={(event) => setCaption(event.target.value)} maxLength={2200} rows={4} placeholder="Videonun hikâyesini anlat…" className="w-full resize-y rounded-xl border border-white/[0.09] bg-black/20 px-3.5 py-3 text-sm leading-6 outline-none placeholder:text-white/25 focus:border-[#759aff]/60" />
              </label>

              <fieldset>
                <legend className="mb-2 text-xs text-white/55">Gizlilik</legend>
                <div className="grid grid-cols-3 gap-2">
                  {([
                    ["public", "Herkese açık"],
                    ["followers", "Takipçiler"],
                    ["private", "Yalnızca ben"],
                  ] as const).map(([value, label]) => <button key={value} type="button" onClick={() => setVisibility(value)} className={`rounded-xl border px-3 py-2.5 text-xs transition ${visibility === value ? "border-[#759aff]/50 bg-[#759aff]/[0.09] text-white" : "border-white/[0.08] bg-white/[0.02] text-white/45 hover:border-white/20"}`}>{label}</button>)}
                </div>
              </fieldset>

              {isBusy && <div className="rounded-xl border border-white/[0.08] bg-white/[0.025] p-4"><div className="flex items-center justify-between text-xs"><span className="inline-flex items-center gap-2 text-white/65">{uploadState === "compressing" || uploadState === "saving" ? <LoaderCircle size={14} className="animate-spin" /> : <UploadCloud size={14} />} {uploadState === "compressing" ? "720p dengeli sıkıştırılıyor…" : uploadState === "saving" ? "Yayın kaydı oluşturuluyor…" : "Video yükleniyor…"}</span><span className="tabular-nums text-white/45">{progress}%</span></div><div className="mt-3 h-1.5 overflow-hidden rounded-full bg-white/[0.08]"><div className="h-full rounded-full bg-[#6e98ff] transition-[width] duration-200" style={{ width: `${progress}%` }} /></div></div>}
              {error && <p role="alert" className="rounded-lg border border-rose-300/15 bg-rose-300/[0.04] px-3.5 py-3 text-xs leading-5 text-rose-100">{error}</p>}
              {uploadState === "complete" && <p role="status" className="inline-flex items-center gap-2 text-xs text-emerald-200"><Check size={14} /> Video yüklendi.</p>}

              <button type="submit" disabled={isBusy || !file || signedIn === false} className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#5b8cff] px-4 py-3.5 text-sm font-semibold text-white transition hover:bg-[#709aff] disabled:cursor-not-allowed disabled:opacity-40">
                {isBusy ? <LoaderCircle size={16} className="animate-spin" /> : <UploadCloud size={16} />}
                {uploadState === "saving" ? "Yayınlanıyor…" : "Videoyu paylaş"}
              </button>
            </form>
          </div>

          <aside className="space-y-4 lg:pt-20">
            <div className="rounded-2xl border border-white/[0.08] bg-[#101216]/80 p-5">
              <h2 className="text-sm font-semibold">Yükleme güvenliği</h2>
              <ul className="mt-4 space-y-3 text-xs leading-5 text-white/45">
                <li>Dosya türü tarayıcıda doğrulanır; Supabase bucket yalnızca video formatlarını kabul eder.</li>
                <li>Her dosya kullanıcıya ait klasöre yüklenir; depolama erişimi RLS ile denetlenir.</li>
                <li>Yükleme hatasında tamamlanmış dosya temizlenir; eksik video kaydı yayınlanmaz.</li>
                <li>720p · Dengeli dönüştürme tarayıcıda yapılır; ayrı bir sunucu transcoding/CDN hattı bağlı değildir. Dönüştürme süresi cihaz performansına göre değişir.</li>
              </ul>
            </div>
            <div className="rounded-2xl border border-blue-200/10 bg-blue-200/[0.035] p-5 text-xs leading-5 text-blue-100/60">Kullanıcı tarafından seçilen gizlilik ayarı veritabanında uygulanır. Gizli takipçi içerikleri ve depolama dosyaları yalnızca izin verilen oturumlara imzalı bağlantı alır.</div>
          </aside>
        </div>
      </div>
    </main>
  );
}
