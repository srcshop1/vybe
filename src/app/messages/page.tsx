"use client";

import { FormEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, Flame, LoaderCircle, MessageCircle, Send } from "lucide-react";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import { getAppPath } from "@/lib/supabase/paths";
import { getStreakBadgeText, getStreakStatusText, type ConversationStreak } from "@/lib/messages/streak";

type ConversationRow = {
  id: string;
  participant_low: string;
  participant_high: string;
  created_at: string;
  last_message_at: string;
  participant_low_read_at: string | null;
  participant_high_read_at: string | null;
};
type MessageRow = { id: string; conversation_id: string; sender_id: string; body: string; created_at: string };
type Person = { id: string; username: string; display_name: string };
type ConversationItem = ConversationRow & { otherUserId: string; otherName: string; otherUsername: string; lastMessage: MessageRow | null; unread: boolean };

export default function MessagesPage() {
  const [userId, setUserId] = useState<string | null>(null);
  const [conversations, setConversations] = useState<ConversationItem[]>([]);
  const [activeConversationId, setActiveConversationId] = useState<string | null>(null);
  const [messages, setMessages] = useState<MessageRow[]>([]);
  const [activeStreak, setActiveStreak] = useState<ConversationStreak | null>(null);
  const [draft, setDraft] = useState("");
  const [loading, setLoading] = useState(true);
  const [messagesLoading, setMessagesLoading] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const [refreshKey, setRefreshKey] = useState(0);
  const nonceRef = useRef<string | null>(null);
  const listEndRef = useRef<HTMLDivElement>(null);

  const loadConversations = useCallback(async (active: () => boolean) => {
    const supabase = getSupabaseBrowserClient();
    if (!supabase) throw new Error("Supabase bağlantı ayarları bulunamadı.");
    const { data: authData, error: authError } = await supabase.auth.getSession();
    if (authError) throw authError;
    const currentUser = authData.session?.user;
    if (!currentUser) {
      if (active()) { setError("Mesajlarını görmek için giriş yap."); setUserId(null); }
      return;
    }
    if (active()) { setUserId(currentUser.id); setError(""); }

    const requestedUser = new URLSearchParams(window.location.search).get("to");
    let newlyCreatedId: string | null = null;
    if (requestedUser && requestedUser !== currentUser.id) {
      const { data, error: createError } = await supabase.rpc("vybe_create_direct_conversation", { p_other_user_id: requestedUser });
      const url = new URL(window.location.href);
      url.searchParams.delete("to");
      if (createError) {
        if (active()) setError(createError.message);
      } else {
        newlyCreatedId = data as string;
        url.searchParams.set("conversation", newlyCreatedId);
      }
      window.history.replaceState({}, "", url);
    }

    const { data: rows, error: conversationError } = await supabase.from("vybe_conversations")
      .select("id,participant_low,participant_high,created_at,last_message_at,participant_low_read_at,participant_high_read_at")
      .order("last_message_at", { ascending: false })
      .limit(100);
    if (conversationError) throw conversationError;
    const conversationRows = (rows ?? []) as ConversationRow[];
    const ids = conversationRows.map((conversation) => conversation.id);
    if (ids.length === 0) {
      if (active()) { setConversations([]); setActiveConversationId(null); }
      return;
    }

    const otherIds = [...new Set(conversationRows.map((conversation) => conversation.participant_low === currentUser.id ? conversation.participant_high : conversation.participant_low))];
    const [profilesResult, messageResult] = await Promise.all([
      supabase.from("vybe_profiles").select("id,username,display_name").in("id", otherIds),
      supabase.from("vybe_messages").select("id,conversation_id,sender_id,body,created_at").in("conversation_id", ids).order("created_at", { ascending: false }).limit(300),
    ]);
    if (profilesResult.error) throw profilesResult.error;
    if (messageResult.error) throw messageResult.error;
    const people = new Map(((profilesResult.data ?? []) as Person[]).map((person) => [person.id, person]));
    const latestMessages = new Map<string, MessageRow>();
    for (const message of (messageResult.data ?? []) as MessageRow[]) if (!latestMessages.has(message.conversation_id)) latestMessages.set(message.conversation_id, message);
    const items = conversationRows.map((conversation) => {
      const otherUserId = conversation.participant_low === currentUser.id ? conversation.participant_high : conversation.participant_low;
      const person = people.get(otherUserId);
      const lastMessage = latestMessages.get(conversation.id) ?? null;
      const readAt = conversation.participant_low === currentUser.id ? conversation.participant_low_read_at : conversation.participant_high_read_at;
      return {
        ...conversation,
        otherUserId,
        otherName: person?.display_name || person?.username || "VYBE üyesi",
        otherUsername: person?.username || otherUserId.slice(0, 8),
        lastMessage,
        unread: Boolean(lastMessage && lastMessage.sender_id !== currentUser.id && (!readAt || lastMessage.created_at > readAt)),
      };
    });
    if (active()) {
      setConversations(items);
      const requestedConversation = new URLSearchParams(window.location.search).get("conversation");
      const nextId = newlyCreatedId ?? (requestedConversation && items.some((item) => item.id === requestedConversation) ? requestedConversation : items[0]?.id ?? null);
      setActiveConversationId(nextId);
    }
  }, []);

  useEffect(() => {
    let mounted = true;
    void Promise.resolve()
      .then(() => loadConversations(() => mounted))
      .catch((loadError) => { if (mounted) setError(loadError instanceof Error ? loadError.message : "Mesajlar yüklenemedi."); })
      .finally(() => { if (mounted) setLoading(false); });
    return () => { mounted = false; };
  }, [loadConversations]);

  useEffect(() => {
    if (!activeConversationId || !userId) return;
    let mounted = true;
    const client = getSupabaseBrowserClient();
    if (!client) return;

    async function refreshMessages() {
      const [messagesResult, streakResult] = await Promise.all([
        client!.from("vybe_messages")
          .select("id,conversation_id,sender_id,body,created_at")
          .eq("conversation_id", activeConversationId)
          .order("created_at", { ascending: true })
          .limit(200),
        client!.rpc("vybe_get_conversation_streak", { p_conversation_id: activeConversationId }),
      ]);
      if (messagesResult.error) {
        if (mounted) setError(messagesResult.error.message);
        return;
      }

      const streakRows = streakResult.error || !Array.isArray(streakResult.data)
        ? []
        : streakResult.data as ConversationStreak[];
      if (mounted) {
        setMessages((messagesResult.data ?? []) as MessageRow[]);
        setActiveStreak(streakRows[0] ?? null);
        setError("");
        if (document.visibilityState === "visible") {
          void client!.rpc("vybe_mark_conversation_read", { p_conversation_id: activeConversationId });
          setConversations((current) => current.map((item) => item.id === activeConversationId ? { ...item, unread: false } : item));
        }
      }
    }

    void Promise.resolve().then(() => {
      if (!mounted) return;
      setMessagesLoading(true);
      void refreshMessages().finally(() => { if (mounted) setMessagesLoading(false); });
    });
    const interval = window.setInterval(() => void refreshMessages(), 6000);
    return () => { mounted = false; window.clearInterval(interval); };
  }, [activeConversationId, userId, refreshKey]);

  useEffect(() => {
    listEndRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages]);

  const activeConversation = useMemo(() => conversations.find((item) => item.id === activeConversationId) ?? null, [conversations, activeConversationId]);
  const streakCount = getStreakBadgeText(activeStreak);
  const streakStatus = getStreakStatusText(activeStreak);

  function selectConversation(id: string) {
    setActiveStreak(null);
    setActiveConversationId(id);
    const url = new URL(window.location.href);
    url.searchParams.set("conversation", id);
    url.searchParams.delete("to");
    window.history.replaceState({}, "", url);
  }

  function backToConversationList() {
    setActiveStreak(null);
    setActiveConversationId(null);
    const url = new URL(window.location.href);
    url.searchParams.delete("conversation");
    window.history.replaceState({}, "", url);
  }

  async function sendMessage(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const body = draft.trim();
    if (!body || !activeConversationId || !userId || sending) return;
    const supabase = getSupabaseBrowserClient();
    if (!supabase) return;
    nonceRef.current ??= crypto.randomUUID();
    setSending(true);
    setError("");
    const { error: sendError } = await supabase.rpc("vybe_send_message", {
      p_conversation_id: activeConversationId,
      p_body: body,
      p_client_nonce: nonceRef.current,
    });
    setSending(false);
    if (sendError) {
      setError(sendError.message);
      return;
    }
    nonceRef.current = null;
    setDraft("");
    setRefreshKey((key) => key + 1);
    void loadConversations(() => true).catch(() => undefined);
  }

  if (loading) return <main className="grid min-h-screen place-items-center"><LoaderCircle size={22} className="animate-spin text-white/40" /></main>;

  return (
    <main className="min-h-screen bg-[#090a0e] px-4 py-5 sm:px-8 sm:py-8">
      <div className="mx-auto max-w-6xl">
        <header className="mb-5 flex items-center justify-between border-b border-white/[0.08] pb-4"><a href={getAppPath("feed")} className="inline-flex items-center gap-2 text-xs text-white/45 hover:text-white"><ArrowLeft size={14} /> Akış</a><a href={getAppPath()} className="text-lg font-semibold tracking-[-.06em]">VYBE<span className="text-[#5b8cff]">.</span></a><a href={getAppPath("notifications")} className="text-xs text-white/55 hover:text-white">Bildirimler</a></header>
        <div className="mb-5 flex items-end justify-between gap-3"><div><p className="text-[10px] font-semibold uppercase tracking-[.2em] text-[#8caeff]">Sohbet</p><h1 className="mt-2 text-2xl font-semibold tracking-[-.05em]">Mesajlar</h1></div><a href={getAppPath("discover")} className="rounded-lg border border-white/[0.1] px-3 py-2 text-[10px] text-white/65">Kişi keşfet</a></div>
        {error && <div role="alert" className="mb-4 rounded-xl border border-rose-300/15 bg-rose-300/[0.04] px-4 py-3 text-xs leading-5 text-rose-100">{error}{!userId && <a href={getAppPath("login")} className="ml-2 underline underline-offset-2">Giriş yap</a>}</div>}

        <div className="grid min-h-[calc(100vh-13rem)] overflow-hidden rounded-2xl border border-white/[0.08] bg-[#101216] md:grid-cols-[18rem_1fr]">
          <aside className={`${activeConversationId ? "hidden md:flex" : "flex"} flex-col border-r border-white/[0.07]`}>
            <div className="border-b border-white/[0.07] px-4 py-4"><h2 className="text-xs font-semibold">Sohbetler</h2><p className="mt-1 text-[10px] text-white/35">Açık profillere mesaj göndermek için profillerinden başla.</p></div>
            <div className="flex-1 overflow-y-auto p-2">
              {conversations.length === 0 ? <div className="px-3 py-10 text-center"><MessageCircle size={20} className="mx-auto text-white/25" /><p className="mt-3 text-xs text-white/55">Henüz mesaj yok</p><p className="mt-1 text-[10px] leading-4 text-white/35">Keşfet’ten bir profil açıp mesaj gönderebilirsin.</p></div> : conversations.map((conversation) => <button key={conversation.id} type="button" onClick={() => selectConversation(conversation.id)} className={`mb-1 flex w-full gap-3 rounded-xl px-3 py-3 text-left transition ${activeConversationId === conversation.id ? "bg-white/[0.08]" : "hover:bg-white/[0.04]"}`}><span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-[#5b8cff]/15 text-xs font-semibold text-[#b7ccff]">{conversation.otherName.slice(0, 1).toUpperCase()}</span><span className="min-w-0 flex-1"><span className="flex items-center justify-between gap-2"><strong className="truncate text-xs font-medium">{conversation.otherName}</strong><span className="shrink-0 text-[9px] text-white/30">{new Date(conversation.last_message_at).toLocaleDateString("tr-TR", { month: "short", day: "numeric" })}</span></span><span className="mt-1 flex items-center justify-between gap-2"><span className="truncate text-[10px] text-white/40">{conversation.lastMessage?.body || `@${conversation.otherUsername}`}</span>{conversation.unread && <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-[#7da1ff]" />}</span></span></button>)}
            </div>
          </aside>

          <section className={`${activeConversationId ? "flex" : "hidden md:flex"} min-h-[calc(100vh-13rem)] flex-col`}>
            {activeConversation ? <>
              <header className="flex items-center gap-3 border-b border-white/[0.07] px-4 py-3">
                <button type="button" onClick={backToConversationList} className="mr-1 text-white/40 md:hidden" aria-label="Sohbet listesine dön"><ArrowLeft size={17} /></button>
                <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-[#5b8cff]/15 text-xs font-semibold text-[#b7ccff]">{activeConversation.otherName.slice(0, 1).toUpperCase()}</span>
                <span className="min-w-0 flex-1">
                  <strong className="block truncate text-xs font-semibold">{activeConversation.otherName}</strong>
                  <a href={`${getAppPath("profile")}?user=${encodeURIComponent(activeConversation.otherUserId)}`} className="mt-0.5 block truncate text-[10px] text-white/40">@{activeConversation.otherUsername}</a>
                  <p className="mt-0.5 truncate text-[9px] text-white/35" title="Seri için iki tarafın da her gün mesaj atması gerekir; bir gün kaçarsa seri ikiniz için de biter.">{streakStatus}</p>
                </span>
                {streakCount && <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-orange-300/15 bg-orange-300/[0.06] px-2 py-1 text-[10px] font-medium text-orange-100/80" title="İkiniz de aynı gün mesaj attığınızda gün sayısı ilerler; bir gün atlanırsa seri ikiniz için de biter."><Flame size={12} />{streakCount}</span>}
              </header>
              <div className="flex-1 space-y-3 overflow-y-auto px-4 py-5 sm:px-6">{messagesLoading && messages.length === 0 ? <div className="grid h-40 place-items-center"><LoaderCircle size={18} className="animate-spin text-white/30" /></div> : messages.map((message) => <div key={message.id} className={`flex ${message.sender_id === userId ? "justify-end" : "justify-start"}`}><div className={`max-w-[82%] rounded-2xl px-3.5 py-2.5 sm:max-w-[70%] ${message.sender_id === userId ? "rounded-br-md bg-[#5b8cff] text-white" : "rounded-bl-md bg-white/[0.07] text-white/85"}`}><p className="whitespace-pre-wrap break-words text-xs leading-5">{message.body}</p><p className={`mt-1 text-right text-[9px] ${message.sender_id === userId ? "text-white/60" : "text-white/35"}`}>{new Date(message.created_at).toLocaleString("tr-TR", { hour: "2-digit", minute: "2-digit" })}</p></div></div>)}<div ref={listEndRef} /></div>
              <form onSubmit={(event) => void sendMessage(event)} className="flex items-end gap-2 border-t border-white/[0.07] p-3 sm:p-4"><textarea value={draft} onChange={(event) => { setDraft(event.target.value); nonceRef.current = null; }} maxLength={2000} rows={1} placeholder="Mesaj yaz…" className="max-h-32 min-h-11 flex-1 resize-y rounded-xl border border-white/[0.09] bg-black/20 px-3.5 py-3 text-xs leading-5 outline-none placeholder:text-white/30 focus:border-[#759aff]/60" /><button type="submit" disabled={sending || !draft.trim()} className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-[#5b8cff] text-white transition hover:bg-[#709aff] disabled:opacity-40" aria-label="Mesajı gönder">{sending ? <LoaderCircle size={16} className="animate-spin" /> : <Send size={16} />}</button></form>
            </> : <div className="grid flex-1 place-items-center px-6 text-center"><div><MessageCircle size={24} className="mx-auto text-white/25" /><p className="mt-3 text-sm font-medium">Bir sohbet seç</p><p className="mt-1 text-xs text-white/40">Mesajların burada görünür.</p></div></div>}
          </section>
        </div>
      </div>
    </main>
  );
}
