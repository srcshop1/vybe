"use client";

import { useEffect, useMemo, useState } from "react";
import { ArrowLeft, Check, ClipboardList, LoaderCircle, ShieldAlert, UserRound } from "lucide-react";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import { getAppPath } from "@/lib/supabase/paths";

type ReportStatus = "open" | "reviewing" | "resolved" | "dismissed";
type VideoReport = { id: string; video_id: string; reporter_id: string; reason: string; details: string | null; status: ReportStatus; created_at: string; reviewed_at: string | null; resolution_note: string | null };
type LiveReport = { id: string; stream_id: string; reporter_id: string; reason: string; details: string | null; status: ReportStatus; created_at: string; reviewed_at: string | null; resolution_note: string | null };
type Person = { id: string; username: string; display_name: string };
type Action = { id: string; report_type: string; report_id: string; action_code: string; note: string | null; created_at: string; moderator_id: string };
type Draft = { status: Exclude<ReportStatus, "open">; note: string; hideVideo: boolean };
type DraftMap = Record<string, Draft>;

const REPORT_STATUS_LABELS: Record<ReportStatus, string> = { open: "Açık", reviewing: "İnceleniyor", resolved: "Çözüldü", dismissed: "Reddedildi" };

export default function ModeratorPage() {
  const [role, setRole] = useState<string | null>(null);
  const [userId, setUserId] = useState<string | null>(null);
  const [videoReports, setVideoReports] = useState<VideoReport[]>([]);
  const [liveReports, setLiveReports] = useState<LiveReport[]>([]);
  const [actions, setActions] = useState<Action[]>([]);
  const [people, setPeople] = useState<Map<string, Person>>(new Map());
  const [videoDrafts, setVideoDrafts] = useState<DraftMap>({});
  const [liveDrafts, setLiveDrafts] = useState<DraftMap>({});
  const [tab, setTab] = useState<"video" | "live" | "audit">("video");
  const [loading, setLoading] = useState(true);
  const [savingId, setSavingId] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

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
        if (active) { setError("Moderasyon paneline erişmek için giriş yap."); setLoading(false); }
        return;
      }
      if (active) setUserId(user.id);
      const { data: currentRole, error: roleError } = await supabase.rpc("vybe_current_app_role");
      if (roleError) {
        if (active) { setError(roleError.message); setLoading(false); }
        return;
      }
      if (active) setRole(currentRole as string | null);
      if (currentRole !== "owner" && currentRole !== "moderator") { if (active) setLoading(false); return; }

      const [videoResult, liveResult, actionResult] = await Promise.all([
        supabase.from("vybe_video_reports").select("id,video_id,reporter_id,reason,details,status,created_at,reviewed_at,resolution_note").order("created_at", { ascending: false }).limit(100),
        supabase.from("vybe_live_stream_reports").select("id,stream_id,reporter_id,reason,details,status,created_at,reviewed_at,resolution_note").order("created_at", { ascending: false }).limit(100),
        supabase.from("vybe_moderation_actions").select("id,report_type,report_id,action_code,note,created_at,moderator_id").order("created_at", { ascending: false }).limit(60),
      ]);
      const queueError = videoResult.error ?? liveResult.error ?? actionResult.error;
      if (queueError) {
        if (active) setError(queueError.message);
        setLoading(false);
        return;
      }
      const videos = (videoResult.data ?? []) as VideoReport[];
      const live = (liveResult.data ?? []) as LiveReport[];
      const audit = (actionResult.data ?? []) as Action[];
      const actorIds = [...new Set([...videos.map((report) => report.reporter_id), ...live.map((report) => report.reporter_id), ...audit.map((action) => action.moderator_id)])];
      const { data: profileRows, error: profileError } = actorIds.length
        ? await supabase.from("vybe_profiles").select("id,username,display_name").in("id", actorIds)
        : { data: [], error: null };
      if (profileError) {
        if (active) setError(profileError.message);
      }
      if (active) {
        setVideoReports(videos);
        setLiveReports(live);
        setActions(audit);
        setPeople(new Map(((profileRows ?? []) as Person[]).map((person) => [person.id, person])));
      }
      if (active) setLoading(false);
    }
    void load().catch((loadError) => { if (active) { setError(loadError instanceof Error ? loadError.message : "Moderasyon kuyruğu yüklenemedi."); setLoading(false); } });
    return () => { active = false; };
  }, []);

  const openVideoCount = useMemo(() => videoReports.filter((report) => report.status === "open").length, [videoReports]);
  const openLiveCount = useMemo(() => liveReports.filter((report) => report.status === "open").length, [liveReports]);

  function editDraft(type: "video" | "live", report: VideoReport | LiveReport, update: Partial<Draft>) {
    const setter = type === "video" ? setVideoDrafts : setLiveDrafts;
    setter((current) => {
      const existing = current[report.id];
      return {
        ...current,
        [report.id]: {
          status: existing?.status ?? (report.status === "open" ? "reviewing" : report.status),
          note: existing?.note ?? report.resolution_note ?? "",
          hideVideo: existing?.hideVideo ?? false,
          ...update,
        },
      };
    });
  }

  async function saveVideo(report: VideoReport) {
    const draft = videoDrafts[report.id] ?? { status: "reviewing", note: "", hideVideo: false };
    const supabase = getSupabaseBrowserClient();
    if (!supabase) return;
    setSavingId(report.id); setError(""); setSuccess("");
    const { error: saveError } = await supabase.rpc("vybe_review_video_report", { p_report_id: report.id, p_status: draft.status, p_hide_video: draft.hideVideo, p_note: draft.note });
    setSavingId(null);
    if (saveError) setError(saveError.message);
    else {
      setVideoReports((current) => current.map((item) => item.id === report.id ? { ...item, status: draft.status, resolution_note: draft.note || null, reviewed_at: new Date().toISOString() } : item));
      setActions((current) => [{ id: crypto.randomUUID(), report_type: "video", report_id: report.id, action_code: draft.hideVideo ? "video_hidden" : draft.status, note: draft.note || null, created_at: new Date().toISOString(), moderator_id: userId ?? "" }, ...current].slice(0, 60));
      setSuccess("Video raporu güncellendi; işlem denetim kaydına yazıldı.");
    }
  }

  async function saveLive(report: LiveReport) {
    const draft = liveDrafts[report.id] ?? { status: "reviewing", note: "", hideVideo: false };
    const supabase = getSupabaseBrowserClient();
    if (!supabase) return;
    setSavingId(report.id); setError(""); setSuccess("");
    const { error: saveError } = await supabase.rpc("vybe_review_live_report", { p_report_id: report.id, p_status: draft.status, p_note: draft.note });
    setSavingId(null);
    if (saveError) setError(saveError.message);
    else {
      setLiveReports((current) => current.map((item) => item.id === report.id ? { ...item, status: draft.status, resolution_note: draft.note || null, reviewed_at: new Date().toISOString() } : item));
      setActions((current) => [{ id: crypto.randomUUID(), report_type: "live", report_id: report.id, action_code: draft.status, note: draft.note || null, created_at: new Date().toISOString(), moderator_id: userId ?? "" }, ...current].slice(0, 60));
      setSuccess("Canlı yayın raporu güncellendi.");
    }
  }

  if (loading) return <main className="grid min-h-screen place-items-center"><LoaderCircle size={22} className="animate-spin text-white/40" /></main>;

  return (
    <main className="min-h-screen px-5 py-6 sm:px-8 sm:py-8">
      <div className="mx-auto max-w-6xl">
        <header className="flex items-center justify-between border-b border-white/[0.08] pb-5"><a href={getAppPath("feed")} className="inline-flex items-center gap-2 text-xs text-white/45 hover:text-white"><ArrowLeft size={14} /> Akış</a><a href={getAppPath()} className="text-lg font-semibold tracking-[-.06em]">VYBE<span className="text-[#5b8cff]">.</span></a>{role === "owner" ? <a href={getAppPath("owner")} className="text-xs text-white/50 hover:text-white">Owner paneli</a> : <span className="text-xs text-white/40">Moderasyon</span>}</header>
        {role !== "owner" && role !== "moderator" ? <section className="mx-auto max-w-lg py-20 text-center"><ShieldAlert size={28} className="mx-auto text-white/30" /><h1 className="mt-4 text-xl font-semibold">Moderasyon yetkisi gerekli</h1><p className="mt-2 text-sm leading-6 text-white/45">Bu kuyruk yalnızca Moderator ve Owner rollerine açıktır. Roller herkese açık kayıttan atanamaz.</p>{error && <p role="alert" className="mt-5 text-xs text-rose-200">{error}</p>}</section> : <>
          <section className="py-8 sm:py-10"><p className="text-[10px] font-semibold uppercase tracking-[.2em] text-[#8caeff]">Güvenlik · {role}</p><h1 className="mt-3 text-3xl font-semibold tracking-[-.05em]">Moderasyon kuyruğu</h1><p className="mt-2 max-w-2xl text-sm leading-6 text-white/45">Raporlar yalnızca yetkili roller tarafından görüntülenir. Her inceleme ve işlem rol-korumalı RPC ile denetim kaydına yazılır.</p>
            {error && <p role="alert" className="mt-5 rounded-xl border border-rose-300/15 bg-rose-300/[0.04] px-4 py-3 text-xs leading-5 text-rose-100">{error}</p>}
            {success && <p role="status" className="mt-5 inline-flex items-center gap-2 rounded-xl border border-emerald-300/15 bg-emerald-300/[0.04] px-4 py-3 text-xs text-emerald-100"><Check size={14} /> {success}</p>}
          </section>
          <div className="mb-5 flex flex-wrap gap-2">{([["video", `Videolar · ${openVideoCount}`], ["live", `Canlı · ${openLiveCount}`], ["audit", "Denetim kaydı"]] as const).map(([key, label]) => <button key={key} type="button" onClick={() => setTab(key)} className={`rounded-lg border px-4 py-2.5 text-xs transition ${tab === key ? "border-[#759aff]/40 bg-[#759aff]/[0.08] text-white" : "border-white/[0.08] text-white/50 hover:bg-white/[0.04]"}`}>{label}</button>)}</div>
          {tab === "video" && <div className="space-y-3">{videoReports.length === 0 ? <EmptyQueue /> : videoReports.map((report) => <ReportCard key={report.id} type="video" targetId={report.video_id} report={report} person={people.get(report.reporter_id)} draft={videoDrafts[report.id]} saving={savingId === report.id} onChange={(update) => editDraft("video", report, update)} onSave={() => void saveVideo(report)} />)}</div>}
          {tab === "live" && <div className="space-y-3">{liveReports.length === 0 ? <EmptyQueue /> : liveReports.map((report) => <ReportCard key={report.id} type="live" targetId={report.stream_id} report={report} person={people.get(report.reporter_id)} draft={liveDrafts[report.id]} saving={savingId === report.id} onChange={(update) => editDraft("live", report, update)} onSave={() => void saveLive(report)} />)}</div>}
          {tab === "audit" && <section className="overflow-hidden rounded-2xl border border-white/[0.08] bg-[#101216]/85"><header className="flex items-center gap-2 border-b border-white/[0.07] px-5 py-4"><ClipboardList size={15} className="text-[#8caeff]" /><h2 className="text-xs font-semibold">Son moderasyon işlemleri</h2></header>{actions.length === 0 ? <EmptyQueue /> : actions.map((action) => <div key={action.id} className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.06] px-5 py-4 last:border-b-0"><div><p className="text-xs text-white/75">{action.report_type === "video" ? "Video" : "Canlı"} · {action.action_code.replaceAll("_", " ")}</p><p className="mt-1 text-[10px] text-white/40">{people.get(action.moderator_id)?.display_name || "Moderator"} · {new Date(action.created_at).toLocaleString("tr-TR")}</p>{action.note && <p className="mt-2 text-xs leading-5 text-white/50">{action.note}</p>}</div><span className="text-[10px] text-white/35">{action.report_id.slice(0, 8)}</span></div>)}</section>}
        </>}
      </div>
    </main>
  );
}

function ReportCard({ type, targetId, report, person, draft, saving, onChange, onSave }: { type: "video" | "live"; targetId: string; report: VideoReport | LiveReport; person?: Person; draft?: Draft; saving: boolean; onChange: (update: Partial<Draft>) => void; onSave: () => void }) {
  const status = draft?.status ?? (report.status === "open" ? "reviewing" : report.status);
  const note = draft?.note ?? report.resolution_note ?? "";
  return <article className="rounded-2xl border border-white/[0.08] bg-[#101216]/85 p-5 sm:p-6"><header className="flex flex-wrap items-start justify-between gap-4"><div className="flex min-w-0 items-start gap-3"><span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-white/[0.05] text-white/45"><UserRound size={16} /></span><div className="min-w-0"><h2 className="text-sm font-semibold">{type === "video" ? "Video raporu" : "Canlı yayın raporu"}</h2><p className="mt-1 text-[10px] text-white/40">@{person?.username ?? report.reporter_id.slice(0, 8)} · {new Date(report.created_at).toLocaleString("tr-TR")}</p><p className="mt-2 text-xs text-white/75">Neden: {report.reason}</p>{report.details && <p className="mt-2 whitespace-pre-wrap break-words text-xs leading-5 text-white/50">{report.details}</p>}</div></div><span className={`rounded-full border px-2.5 py-1 text-[9px] uppercase tracking-[.13em] ${report.status === "open" ? "border-amber-200/15 text-amber-100/70" : report.status === "resolved" ? "border-emerald-200/15 text-emerald-100/65" : "border-white/[0.1] text-white/45"}`}>{REPORT_STATUS_LABELS[report.status]}</span></header>
    <div className="mt-4 flex flex-wrap items-center gap-2 rounded-lg border border-white/[0.06] bg-black/15 px-3 py-2 text-[10px] text-white/40"><span>{type === "video" ? "Video" : "Yayın"} ID</span><code className="break-all text-white/60">{targetId}</code></div>
    <div className="mt-4 grid gap-3 sm:grid-cols-[12rem_1fr]"><label className="block"><span className="mb-1.5 block text-[10px] text-white/50">İnceleme durumu</span><select value={status} onChange={(event) => onChange({ status: event.target.value as Draft["status"] })} className="w-full rounded-lg border border-white/[0.08] bg-[#0c0e13] px-3 py-2.5 text-xs outline-none focus:border-[#759aff]/50"><option value="reviewing">İnceleniyor</option><option value="resolved">Çözüldü</option><option value="dismissed">Reddedildi</option></select></label><label className="block"><span className="mb-1.5 block text-[10px] text-white/50">İç moderasyon notu</span><input value={note} onChange={(event) => onChange({ note: event.target.value })} maxLength={1000} placeholder="İşlem gerekçesi (isteğe bağlı)" className="w-full rounded-lg border border-white/[0.08] bg-black/20 px-3 py-2.5 text-xs outline-none focus:border-[#759aff]/50" /></label></div>
    {type === "video" && <label className="mt-3 flex items-start gap-2 text-[10px] leading-4 text-white/55"><input type="checkbox" checked={draft?.hideVideo ?? false} onChange={(event) => onChange({ hideVideo: event.target.checked })} className="mt-0.5 accent-[#5b8cff]" />Çözüldüğünde videoyu incelemeye al ve herkesten gizle</label>}
    <footer className="mt-4 flex items-center justify-between gap-3"><span className="text-[9px] text-white/30">{report.reviewed_at ? `Son güncelleme ${new Date(report.reviewed_at).toLocaleString("tr-TR")}` : "Henüz incelenmedi"}</span><button type="button" disabled={saving} onClick={onSave} className="inline-flex items-center gap-2 rounded-lg bg-[#5b8cff] px-3.5 py-2.5 text-[10px] font-semibold text-white disabled:opacity-40">{saving ? <LoaderCircle size={13} className="animate-spin" /> : <Check size={13} />} İşlemi kaydet</button></footer>
  </article>;
}

function EmptyQueue() {
  return <div className="rounded-2xl border border-dashed border-white/[0.1] bg-white/[0.02] px-5 py-14 text-center"><ShieldAlert size={22} className="mx-auto text-white/25" /><p className="mt-3 text-sm font-medium">Kuyruk boş</p><p className="mt-2 text-xs text-white/40">İncelenecek rapor yok.</p></div>;
}
