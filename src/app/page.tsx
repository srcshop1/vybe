"use client";

import { useCallback, useEffect, useState } from "react";
import {
  Activity,
  ArrowDownRight,
  ArrowUpRight,
  Check,
  CircleAlert,
  Database,
  KeyRound,
  LoaderCircle,
  RefreshCw,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import { getSupabasePublicConfig } from "@/lib/supabase/config";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import { getAppPath } from "@/lib/supabase/paths";

type ConnectionState = "checking" | "missing_config" | "connected" | "migration_missing" | "unavailable";
type ConnectionCheck = { state: ConnectionState; detail?: string };

const connectionCopy: Record<ConnectionState, { title: string; detail: string }> = {
  checking: {
    title: "Bağlantı kontrol ediliyor",
    detail: "Supabase API'sine güvenli, salt okunur bir kontrol yapılıyor.",
  },
  missing_config: {
    title: "Bağlantı bilgisi eksik",
    detail: "Dağıtım ortamında Supabase URL ve publishable key tanımlı değil.",
  },
  connected: {
    title: "Supabase hazır",
    detail: "VYBE şeması erişilebilir. TrapRoom tablolarına dokunulmadı.",
  },
  migration_missing: {
    title: "Şema kurulumu bekleniyor",
    detail: "Supabase yanıt veriyor; VYBE başlangıç migration'ı bulunamadı.",
  },
  unavailable: {
    title: "Bağlantı doğrulanamadı",
    detail: "URL/key ayarını ve Supabase API durumunu kontrol edip yeniden deneyin.",
  },
};

function sanitizeConnectionDetail(message: string) {
  return message
    .replace(/https?:\/\/\S+/g, "Supabase API")
    .replace(/sb_(?:publishable|secret)_[A-Za-z0-9_-]+/g, "[anahtar gizlendi]")
    .slice(0, 180);
}

async function getConnectionState(): Promise<ConnectionCheck> {
  if (!getSupabasePublicConfig()) {
    return { state: "missing_config", detail: "NEXT_PUBLIC_SUPABASE_URL veya public key bulunamadı." };
  }

  try {
    const supabase = getSupabaseBrowserClient();
    if (!supabase) {
      return { state: "missing_config", detail: "İstemci Supabase ayarlarını başlatamadı." };
    }

    const { error } = await supabase
      .from("vybe_profiles")
      .select("id", { head: true })
      .limit(1);

    if (!error) return { state: "connected" };
    const detail = sanitizeConnectionDetail([error.code, error.message].filter(Boolean).join(": "));
    if (error.code === "PGRST205" || error.code === "42P01") return { state: "migration_missing", detail };
    return { state: "unavailable", detail };
  } catch (connectionError) {
    const message = connectionError instanceof Error ? connectionError.message : "Bilinmeyen bağlantı hatası.";
    return { state: "unavailable", detail: sanitizeConnectionDetail(message) };
  }
}

export default function Home() {
  const [state, setState] = useState<ConnectionState>("checking");
  const [connectionDetail, setConnectionDetail] = useState("");
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [userId, setUserId] = useState<string | null>(null);
  const [isAuthLoading, setIsAuthLoading] = useState(() => Boolean(getSupabasePublicConfig()));
  const [appRole, setAppRole] = useState<string | null>(null);
  const isConfigured = Boolean(getSupabasePublicConfig());
  const isPagesDeployment = process.env.NEXT_PUBLIC_PAGES_DEPLOYED === "true";

  const checkConnection = useCallback(async () => {
    setIsRefreshing(true);
    const result = await getConnectionState();
    setState(result.state);
    setConnectionDetail(result.detail ?? "");
    setIsRefreshing(false);
  }, []);

  useEffect(() => {
    let isActive = true;
    void getConnectionState().then((result) => {
      if (isActive) {
        setState(result.state);
        setConnectionDetail(result.detail ?? "");
      }
    });
    return () => {
      isActive = false;
    };
  }, []);

  useEffect(() => {
    const supabase = getSupabaseBrowserClient();
    if (!supabase) return;

    let isActive = true;
    let authEventSeen = false;
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      authEventSeen = true;
      if (isActive) {
        setUserId(session?.user.id ?? null);
        setAppRole(null);
        setIsAuthLoading(false);
      }
    });

    void supabase.auth.getSession()
      .then(({ data, error }) => {
        if (isActive && !authEventSeen) {
          setUserId(error ? null : data.session?.user.id ?? null);
          setAppRole(null);
          setIsAuthLoading(false);
        }
      })
      .catch(() => {
        if (isActive && !authEventSeen) {
          setUserId(null);
          setAppRole(null);
          setIsAuthLoading(false);
        }
      });

    return () => {
      isActive = false;
      subscription.unsubscribe();
    };
  }, []);

  useEffect(() => {
    const supabase = getSupabaseBrowserClient();
    if (!supabase || !userId) return;

    let isActive = true;
    const loadAppRole = async () => {
      const { data, error } = await supabase.rpc("vybe_current_app_role");
      let role = error ? null : typeof data === "string" ? data : null;

      if (!role) {
        const { data: roleRow } = await supabase
          .from("vybe_user_roles")
          .select("role")
          .eq("user_id", userId)
          .maybeSingle();
        role = typeof roleRow?.role === "string" ? roleRow.role : null;
      }

      if (isActive) setAppRole(role);
    };

    void loadAppRole().catch(() => {
      if (isActive) setAppRole(null);
    });

    return () => {
      isActive = false;
    };
  }, [userId]);

  const isReady = state === "connected";
  const statusIcon =
    state === "connected" ? Check :
    state === "checking" ? LoaderCircle :
    state === "unavailable" || state === "migration_missing" ? CircleAlert :
    KeyRound;
  const StatusIcon = statusIcon;

  return (
    <main className="relative min-h-screen overflow-hidden px-5 pb-12 pt-6 sm:px-8 sm:pt-8">
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 -z-10 overflow-hidden">
        <div className="absolute -top-48 left-1/2 h-[28rem] w-[42rem] -translate-x-1/2 rounded-full bg-blue-500/[0.07] blur-[120px]" />
        <div className="absolute inset-0 bg-[linear-gradient(rgba(255,255,255,0.018)_1px,transparent_1px),linear-gradient(90deg,rgba(255,255,255,0.018)_1px,transparent_1px)] bg-[size:64px_64px] [mask-image:linear-gradient(to_bottom,black,transparent_72%)]" />
      </div>

      <div className="mx-auto flex min-h-[calc(100vh-3rem)] w-full max-w-6xl flex-col">
        <header className="flex items-center justify-between border-b border-white/[0.08] pb-5">
          <a href="#top" className="group inline-flex items-baseline gap-1 text-lg font-semibold tracking-[-0.06em]" aria-label="VYBE ana sayfa">
            <span>VYBE</span>
            <span className="h-1.5 w-1.5 rounded-full bg-[#5b8cff] transition-transform group-hover:scale-125" />
          </a>
          <div className="flex items-center gap-3 sm:gap-5">
            <a href={getAppPath("feed")} className="text-xs text-white/50 transition hover:text-white">Akış</a>
            <a href={getAppPath("discover")} className="hidden text-xs text-white/50 transition hover:text-white sm:block">Keşfet</a>
            <a href={getAppPath("live")} className="hidden text-xs text-white/50 transition hover:text-white sm:block">Canlı · Hediyeler</a>
            {isAuthLoading ? (
              <span aria-label="Oturum kontrol ediliyor" className="h-8 w-20 animate-pulse rounded-full border border-white/[0.08] bg-white/[0.03]" />
            ) : userId ? (
              <>
                {appRole === "owner" && <a href={getAppPath("owner")} className="inline-flex items-center gap-1 rounded-full border border-[#7da1ff]/25 bg-[#5b8cff]/10 px-3 py-2 text-xs text-[#b7ccff] transition hover:bg-[#5b8cff]/15"><ShieldCheck size={13} /> Owner</a>}
                <a href={getAppPath("profile")} className="rounded-full border border-white/[0.12] px-3.5 py-2 text-xs text-white/75 transition hover:border-white/25 hover:text-white">Profilim</a>
              </>
            ) : (
              <a href={getAppPath("login")} className="rounded-full border border-white/[0.12] px-3.5 py-2 text-xs text-white/75 transition hover:border-white/25 hover:text-white">Giriş yap</a>
            )}
            <div className="hidden items-center gap-2 rounded-full border border-white/[0.09] bg-white/[0.025] px-3 py-1.5 text-[10px] font-medium uppercase tracking-[0.18em] text-white/55 sm:inline-flex sm:text-[11px]">
              <span className="h-1.5 w-1.5 rounded-full bg-[#5b8cff] shadow-[0_0_12px_rgba(91,140,255,.8)]" />
              Ürün geliştirme
            </div>
          </div>
        </header>

        <section id="top" className="grid flex-1 items-center gap-12 py-14 lg:grid-cols-[1.03fr_.97fr] lg:gap-16 lg:py-20">
          <div className="max-w-xl">
            <div className="mb-6 inline-flex items-center gap-2 text-xs font-medium uppercase tracking-[0.22em] text-[#87aaff]">
              <Sparkles size={14} strokeWidth={1.7} />
              Discover Your World.
            </div>
            <h1 className="max-w-[12ch] text-5xl font-semibold leading-[0.98] tracking-[-0.065em] sm:text-6xl lg:text-[4.5rem]">
              Anlarını paylaş. <span className="text-white/40">Dünyanı keşfet.</span>
            </h1>
            <p className="mt-6 max-w-lg text-base leading-7 text-white/55 sm:text-lg sm:leading-8">
              Kısa videolar, yaratıcı topluluklar ve canlı yayın kültürü için VYBE’yi keşfet. Platform geliştirme aşamasında; yalnızca gerçek Supabase verileri gösterilir, örnek kullanıcı veya sahte istatistik kullanılmaz.
            </p>
            <div className="mt-8 flex flex-wrap gap-3"><a href={getAppPath("feed")} className="rounded-xl bg-[#5b8cff] px-5 py-3 text-sm font-semibold text-white transition hover:bg-[#709aff]">Akışı keşfet</a><a href={getAppPath("discover")} className="rounded-xl border border-white/[0.12] px-5 py-3 text-sm text-white/75 transition hover:bg-white/[0.05]">Kişi ve video ara</a></div>

            <div className="mt-9 flex flex-wrap items-center gap-x-6 gap-y-3 text-xs text-white/45">
              <span className="inline-flex items-center gap-2"><ShieldCheck size={15} className="text-[#82a4ff]" /> RLS korumalı</span>
              <span className="inline-flex items-center gap-2"><Database size={15} className="text-[#82a4ff]" /> VYBE’ye özel şema</span>
              <span className="inline-flex items-center gap-2"><Activity size={15} className="text-[#82a4ff]" /> Statik Pages uyumlu</span>
            </div>
          </div>

          <div className="w-full rounded-[1.6rem] border border-white/[0.09] bg-[#101216]/90 p-5 shadow-[0_32px_100px_rgba(0,0,0,.38)] backdrop-blur sm:p-7">
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-white/35">SİSTEM KONTROLÜ</p>
                <h2 className="mt-2 text-xl font-semibold tracking-[-0.035em]">Supabase bağlantısı</h2>
              </div>
              <div className={`grid h-10 w-10 place-items-center rounded-xl border ${isReady ? "border-emerald-300/15 bg-emerald-300/[0.08] text-emerald-300" : "border-blue-300/15 bg-blue-300/[0.07] text-blue-300"}`}>
                <StatusIcon size={18} className={state === "checking" ? "animate-spin" : ""} />
              </div>
            </div>

            <div className="mt-7 rounded-xl border border-white/[0.07] bg-black/20 p-4 sm:p-5">
              <div className="flex items-center gap-3">
                <span className={`h-2 w-2 rounded-full ${isReady ? "bg-emerald-400 shadow-[0_0_12px_rgba(52,211,153,.65)]" : state === "checking" ? "animate-pulse bg-blue-400" : "bg-amber-300"}`} />
                <p className="text-sm font-medium">{connectionCopy[state].title}</p>
              </div>
              <p className="mt-2 pl-5 text-xs leading-5 text-white/45">{connectionCopy[state].detail}</p>
              {connectionDetail && <p className="mt-2 break-words pl-5 text-[10px] leading-4 text-amber-100/60">Teknik ayrıntı: {connectionDetail}</p>}
            </div>

            <div className="mt-5 flex items-center justify-between gap-4 border-b border-white/[0.07] pb-5">
              <div className="flex items-center gap-3 text-xs text-white/50">
                <span className="grid h-8 w-8 place-items-center rounded-lg bg-white/[0.045] text-white/65"><KeyRound size={15} /></span>
                <span>Herkese açık anahtar <span className="text-white/80">{isConfigured ? "ayarlı" : "eksik"}</span></span>
              </div>
              <button
                type="button"
                onClick={() => void checkConnection()}
                disabled={isRefreshing}
                className="inline-flex items-center gap-2 rounded-lg border border-white/[0.09] px-3 py-2 text-xs text-white/65 transition hover:border-white/20 hover:text-white disabled:cursor-wait disabled:opacity-50"
              >
                <RefreshCw size={13} className={isRefreshing ? "animate-spin" : ""} />
                Yenile
              </button>
            </div>

            <div className="mt-5 space-y-4">
              <SetupRow number="01" title="Supabase projesi" detail="URL ve public key ayarlı" done={isConfigured} />
              <SetupRow number="02" title="VYBE başlangıç şeması" detail="Profiller ve korunan roller" done={isReady} />
              <SetupRow number="03" title="GitHub Pages dağıtımı" detail="GitHub Actions ile statik çıktı" done={isPagesDeployment} pending={!isPagesDeployment} />
            </div>

            <p className="mt-6 rounded-lg border border-white/[0.06] bg-white/[0.025] px-3.5 py-3 text-[11px] leading-5 text-white/40">
              Service-role anahtarı istemciye verilmez. Hassas işlemler RLS ve rol-korumalı Supabase veritabanı fonksiyonlarıyla doğrulanır.
            </p>
          </div>
        </section>

        <footer className="flex flex-col gap-3 border-t border-white/[0.08] pt-5 text-[11px] text-white/35 sm:flex-row sm:items-center sm:justify-between">
          <span>VYBE · Private foundation</span>
          <span className="inline-flex items-center gap-1.5">No mock data <ArrowDownRight size={12} /></span>
        </footer>
      </div>
    </main>
  );
}

function SetupRow({
  number,
  title,
  detail,
  done,
  pending = false,
}: {
  number: string;
  title: string;
  detail: string;
  done: boolean;
  pending?: boolean;
}) {
  return (
    <div className="flex items-center gap-3">
      <span className={`grid h-8 w-8 shrink-0 place-items-center rounded-lg border text-[10px] font-medium ${done ? "border-emerald-300/15 bg-emerald-300/[0.07] text-emerald-300" : "border-white/[0.07] bg-white/[0.025] text-white/35"}`}>
        {done ? <Check size={14} /> : number}
      </span>
      <div className="min-w-0 flex-1">
        <p className={`text-xs font-medium ${done ? "text-white/80" : "text-white/55"}`}>{title}</p>
        <p className="mt-0.5 text-[10px] text-white/35">{detail}</p>
      </div>
      {pending ? (
        <span className="rounded-full border border-white/[0.08] px-2 py-1 text-[9px] uppercase tracking-[0.14em] text-white/35">Sırada</span>
      ) : done ? (
        <ArrowUpRight size={14} className="text-emerald-300/60" />
      ) : null}
    </div>
  );
}
