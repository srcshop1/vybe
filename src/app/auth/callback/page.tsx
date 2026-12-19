"use client";

import { useEffect, useState } from "react";
import { LoaderCircle } from "lucide-react";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import { getAppPath } from "@/lib/supabase/paths";

type CallbackState = { kind: "loading" | "error"; message: string };

export default function AuthCallbackPage() {
  const [state, setState] = useState<CallbackState>({ kind: "loading", message: "Giriş doğrulanıyor…" });

  useEffect(() => {
    let active = true;

    async function finishAuthentication() {
      // Let the browser mount before the callback updates React state.
      await Promise.resolve();
      const query = new URLSearchParams(window.location.search);
      const code = query.get("code");
      const nextPath = query.get("next");
      const safeNextPath = nextPath?.startsWith(getAppPath("")) ? nextPath : getAppPath();
      const supabase = getSupabaseBrowserClient();

      if (!supabase) {
        if (active) setState({ kind: "error", message: "Supabase bağlantı ayarları bulunamadı." });
        return;
      }

      if (!code) {
        if (active) setState({ kind: "error", message: "Giriş bağlantısı geçersiz veya süresi dolmuş." });
        return;
      }

      const { error } = await supabase.auth.exchangeCodeForSession(code);
      if (error) {
        if (active) setState({ kind: "error", message: error.message });
        return;
      }

      const { error: profileError } = await supabase.rpc("vybe_ensure_my_profile");
      if (profileError) {
        if (active) setState({ kind: "error", message: profileError.message });
        return;
      }

      window.location.replace(safeNextPath);
    }

    void finishAuthentication();
    return () => {
      active = false;
    };
  }, []);

  return (
    <main className="grid min-h-screen place-items-center px-5">
      <div className="w-full max-w-sm rounded-2xl border border-white/[0.09] bg-[#101216] p-7 text-center">
        {state.kind === "loading" ? <LoaderCircle size={24} className="mx-auto animate-spin text-[#8caeff]" /> : <div className="mx-auto grid h-10 w-10 place-items-center rounded-full bg-rose-300/10 text-rose-200">!</div>}
        <h1 className="mt-4 text-lg font-semibold">{state.kind === "loading" ? "VYBE’ye bağlanıyor" : "Giriş tamamlanamadı"}</h1>
        <p role={state.kind === "error" ? "alert" : "status"} className="mt-2 text-sm leading-6 text-white/50">{state.message}</p>
        {state.kind === "error" && <a href={getAppPath("login")} className="mt-5 inline-flex rounded-lg bg-white/[0.07] px-4 py-2.5 text-xs font-medium text-white/75 hover:bg-white/[0.11]">Girişe dön</a>}
      </div>
    </main>
  );
}
