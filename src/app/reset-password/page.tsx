"use client";

import { FormEvent, useState } from "react";
import { LoaderCircle } from "lucide-react";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import { getAppPath } from "@/lib/supabase/paths";

export default function ResetPasswordPage() {
  const [password, setPassword] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    setMessage("");
    const supabase = getSupabaseBrowserClient();
    if (!supabase) {
      setError("Supabase bağlantı ayarları bulunamadı.");
      setBusy(false);
      return;
    }
    const { error: updateError } = await supabase.auth.updateUser({ password });
    setBusy(false);
    if (updateError) setError(updateError.message);
    else setMessage("Şifren güncellendi. Artık yeni şifrenle giriş yapabilirsin.");
  }

  return (
    <main className="grid min-h-screen place-items-center px-5">
      <form onSubmit={(event) => void submit(event)} className="w-full max-w-md rounded-2xl border border-white/[0.09] bg-[#101216] p-7 sm:p-9">
        <a href={getAppPath()} className="text-lg font-semibold tracking-[-0.06em]">VYBE<span className="text-[#5b8cff]">.</span></a>
        <h1 className="mt-8 text-2xl font-semibold tracking-tight">Yeni şifre belirle</h1>
        <p className="mt-2 text-sm leading-6 text-white/50">E-posta bağlantısını bu cihazda açtıktan sonra yeni şifreni oluştur.</p>
        <label className="mt-6 block">
          <span className="mb-2 block text-xs text-white/55">Yeni şifre</span>
          <input type="password" minLength={8} required autoComplete="new-password" value={password} onChange={(event) => setPassword(event.target.value)} className="w-full rounded-xl border border-white/[0.09] bg-black/20 px-3.5 py-3 text-sm outline-none focus:border-[#759aff]/60" />
        </label>
        {error && <p role="alert" className="mt-4 rounded-lg border border-rose-400/20 bg-rose-400/[0.06] px-3 py-2.5 text-xs text-rose-200">{error}</p>}
        {message && <p role="status" className="mt-4 rounded-lg border border-emerald-300/20 bg-emerald-300/[0.06] px-3 py-2.5 text-xs leading-5 text-emerald-200">{message}</p>}
        <button type="submit" disabled={busy} className="mt-5 flex w-full items-center justify-center gap-2 rounded-xl bg-[#5b8cff] px-4 py-3 text-sm font-semibold disabled:opacity-50">
          {busy && <LoaderCircle size={16} className="animate-spin" />}Şifreyi kaydet
        </button>
        <a href={getAppPath("login")} className="mt-4 block text-center text-xs text-white/40 hover:text-white/70">Giriş ekranına dön</a>
      </form>
    </main>
  );
}
