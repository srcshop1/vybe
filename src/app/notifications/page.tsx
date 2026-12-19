"use client";

import { useEffect, useState } from "react";
import { ArrowLeft, Bell, Check, LoaderCircle, MessageCircle, UserRound } from "lucide-react";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import { getAppPath } from "@/lib/supabase/paths";

type NotificationRow = { id: string; actor_id: string; kind: "new_follower" | "follow_request" | "follow_accepted" | "video_like" | "video_comment" | "direct_message"; entity_id: string; created_at: string; read_at: string | null };
type Person = { id: string; username: string; display_name: string };
type InboxItem = NotificationRow & { username: string; display_name: string };

export default function NotificationsPage() {
  const [items, setItems] = useState<InboxItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [userId, setUserId] = useState<string | null>(null);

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
        if (active) { setError("Bildirimlerini görmek için giriş yap."); setLoading(false); }
        return;
      }
      if (active) setUserId(user.id);
      const { data, error: notificationError } = await supabase.from("vybe_notifications")
        .select("id,actor_id,kind,entity_id,created_at,read_at")
        .eq("recipient_id", user.id)
        .order("created_at", { ascending: false })
        .limit(100);
      if (notificationError) {
        if (active) setError(notificationError.message);
        setLoading(false);
        return;
      }
      const rows = (data ?? []) as NotificationRow[];
      const actorIds = [...new Set(rows.map((item) => item.actor_id))];
      const { data: profileRows, error: profilesError } = actorIds.length
        ? await supabase.from("vybe_profiles").select("id,username,display_name").in("id", actorIds)
        : { data: [], error: null };
      if (profilesError) {
        if (active) setError(profilesError.message);
        setLoading(false);
        return;
      }
      const profiles = new Map(((profileRows ?? []) as Person[]).map((person) => [person.id, person]));
      if (active) setItems(rows.map((item) => {
        const person = profiles.get(item.actor_id);
        return { ...item, username: person?.username ?? item.actor_id.slice(0, 8), display_name: person?.display_name || person?.username || "VYBE üyesi" };
      }));
      if (active) setLoading(false);
    }
    void load().catch((loadError) => { if (active) { setError(loadError instanceof Error ? loadError.message : "Bildirimler yüklenemedi."); setLoading(false); } });
    return () => { active = false; };
  }, []);

  async function markRead(id: string) {
    if (!userId) return;
    const supabase = getSupabaseBrowserClient();
    if (!supabase) return;
    const { error: updateError } = await supabase.from("vybe_notifications").update({ read_at: new Date().toISOString() }).eq("id", id).eq("recipient_id", userId);
    if (updateError) setError(updateError.message);
    else setItems((current) => current.map((item) => item.id === id ? { ...item, read_at: item.read_at ?? new Date().toISOString() } : item));
  }

  async function markAllRead() {
    if (!userId) return;
    const supabase = getSupabaseBrowserClient();
    if (!supabase) return;
    setBusy(true);
    const now = new Date().toISOString();
    const { error: updateError } = await supabase.from("vybe_notifications").update({ read_at: now }).eq("recipient_id", userId).is("read_at", null);
    setBusy(false);
    if (updateError) setError(updateError.message);
    else setItems((current) => current.map((item) => ({ ...item, read_at: item.read_at ?? now })));
  }

  function getNotificationText(item: InboxItem): string {
    const name = item.display_name;
    switch (item.kind) {
      case "new_follower": return `${name} seni takip etmeye başladı.`;
      case "follow_request": return `${name} takip isteği gönderdi.`;
      case "follow_accepted": return `${name} takip isteğini kabul etti.`;
      case "video_like": return `${name} videonu beğendi.`;
      case "video_comment": return `${name} videona yorum yaptı.`;
      case "direct_message": return `${name} sana bir mesaj gönderdi.`;
    }
  }

  function getNotificationLink(item: InboxItem): string {
    if (item.kind === "direct_message") return `${getAppPath("messages")}?conversation=${encodeURIComponent(item.entity_id)}`;
    if (item.kind === "video_like" || item.kind === "video_comment") return `${getAppPath("feed")}?video=${encodeURIComponent(item.entity_id)}`;
    const profileId = item.kind === "follow_accepted" ? item.entity_id : item.actor_id;
    return `${getAppPath("profile")}?user=${encodeURIComponent(profileId)}`;
  }

  const unreadCount = items.filter((item) => !item.read_at).length;

  if (loading) return <main className="grid min-h-screen place-items-center"><LoaderCircle size={22} className="animate-spin text-white/40" /></main>;

  return (
    <main className="min-h-screen px-5 py-6 sm:px-8 sm:py-8">
      <div className="mx-auto max-w-3xl">
        <header className="flex items-center justify-between border-b border-white/[0.08] pb-5"><a href={getAppPath("feed")} className="inline-flex items-center gap-2 text-xs text-white/45 hover:text-white"><ArrowLeft size={14} /> Akış</a><a href={getAppPath()} className="text-lg font-semibold tracking-[-.06em]">VYBE<span className="text-[#5b8cff]">.</span></a><a href={getAppPath("messages")} className="text-xs text-white/50 hover:text-white">Mesajlar</a></header>
        <section className="py-8 sm:py-10">
          <div className="flex items-end justify-between gap-4"><div><div className="flex items-center gap-2 text-[10px] font-semibold uppercase tracking-[.2em] text-[#8caeff]"><Bell size={14} /> Bildirimler</div><h1 className="mt-3 text-3xl font-semibold tracking-[-.05em]">Gelen kutusu</h1><p className="mt-2 text-xs text-white/40">Sosyal etkileşimlerden gelen bildirimler.</p></div>{unreadCount > 0 && <button type="button" disabled={busy} onClick={() => void markAllRead()} className="inline-flex items-center gap-2 rounded-lg border border-white/[0.1] px-3 py-2.5 text-[10px] text-white/65 disabled:opacity-40"><Check size={13} /> Tümünü okundu işaretle</button>}</div>
          {error && <div role="alert" className="mt-6 rounded-xl border border-rose-300/15 bg-rose-300/[0.04] px-4 py-3 text-xs leading-5 text-rose-100">{error}{!userId && <a href={getAppPath("login")} className="ml-2 underline underline-offset-2">Giriş yap</a>}</div>}
          {items.length === 0 ? <div className="mt-7 rounded-2xl border border-white/[0.08] bg-white/[0.02] px-5 py-14 text-center"><Bell size={22} className="mx-auto text-white/25" /><p className="mt-3 text-sm font-medium">Henüz bildirim yok</p><p className="mt-2 text-xs text-white/40">Takipler, beğeniler, yorumlar ve mesajlar burada görünür.</p></div> : <div className="mt-6 overflow-hidden rounded-2xl border border-white/[0.08] bg-[#101216]">{items.map((item) => <div key={item.id} className={`flex gap-3 border-b border-white/[0.06] p-4 last:border-b-0 sm:gap-4 sm:px-5 ${item.read_at ? "" : "bg-[#5b8cff]/[0.04]"}`}><span className="grid h-10 w-10 shrink-0 place-items-center rounded-full border border-white/[0.08] bg-white/[0.04] text-white/55">{item.kind === "direct_message" ? <MessageCircle size={16} /> : <UserRound size={16} />}</span><div className="min-w-0 flex-1"><a href={getNotificationLink(item)} onClick={() => { if (!item.read_at) void markRead(item.id); }} className="block text-xs leading-5 text-white/80 hover:text-white">{getNotificationText(item)}</a><p className="mt-1 text-[10px] text-white/35">@{item.username} · {new Date(item.created_at).toLocaleString("tr-TR", { dateStyle: "medium", timeStyle: "short" })}</p></div>{!item.read_at && <button type="button" onClick={() => void markRead(item.id)} aria-label="Okundu işaretle" className="grid h-8 w-8 shrink-0 place-items-center rounded-lg text-[#9db8ff] hover:bg-white/[0.06]"><Check size={15} /></button>}</div>)}</div>}
        </section>
      </div>
    </main>
  );
}
