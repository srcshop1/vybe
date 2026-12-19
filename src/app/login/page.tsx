"use client";

import { FormEvent, useCallback, useEffect, useState } from "react";
import { ArrowLeft, Eye, EyeOff, LoaderCircle, Sparkles } from "lucide-react";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import { getAppPath, getAuthCallbackUrl } from "@/lib/supabase/paths";

type Mode = "sign_in" | "sign_up";

export default function LoginPage() {
  const [mode, setMode] = useState<Mode>("sign_in");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [username, setUsername] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    const supabase = getSupabaseBrowserClient();
    if (!supabase) return;
    void supabase.auth.getSession().then(({ data }) => {
      if (active && data.session) window.location.replace(getAppPath());
    });
    return () => {
      active = false;
    };
  }, []);

  const switchMode = useCallback((nextMode: Mode) => {
    setMode(nextMode);
    setMessage("");
    setError("");
  }, []);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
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

    try {
      if (mode === "sign_up") {
        if (!/^[a-z0-9._]{3,30}$/.test(username.trim().toLowerCase())) {
          setError("Kullanıcı adı 3–30 karakter olmalı; küçük harf, rakam, nokta ve alt çizgi kullan.");
          setBusy(false);
          return;
        }
        if (password.length < 8) {
          setError("Şifre en az 8 karakter olmalı.");
          setBusy(false);
          return;
        }

        const { data, error: signUpError } = await supabase.auth.signUp({
          email: email.trim(),
          password,
          options: {
            data: {
              vybe_profile: true,
              username: username.trim().toLowerCase(),
              display_name: displayName.trim().slice(0, 60),
            },
            emailRedirectTo: getAuthCallbackUrl() ?? undefined,
          },
        });
        if (signUpError) throw signUpError;
        if (data.session) {
          const { error: profileError } = await supabase.rpc("vybe_ensure_my_profile");
          if (profileError) throw profileError;
          window.location.replace(getAppPath());
        } else {
          setMessage("Hesabını tamamlamak için e-postana gönderilen doğrulama bağlantısını aç.");
        }
      } else {
        const { error: signInError } = await supabase.auth.signInWithPassword({
          email: email.trim(),
          password,
        });
        if (signInError) throw signInError;
        const { error: profileError } = await supabase.rpc("vybe_ensure_my_profile");
        if (profileError) throw profileError;
        window.location.replace(getAppPath());
      }
    } catch (submissionError) {
      setError(submissionError instanceof Error ? submissionError.message : "İşlem tamamlanamadı.");
    } finally {
      setBusy(false);
    }
  }

  async function handleGoogleSignIn() {
    setBusy(true);
    setError("");
    setMessage("");
    const supabase = getSupabaseBrowserClient();
    const redirectTo = getAuthCallbackUrl();

    if (!supabase || !redirectTo) {
      setError("Supabase bağlantı ayarları bulunamadı.");
      setBusy(false);
      return;
    }

    const { error: oauthError } = await supabase.auth.signInWithOAuth({
      provider: "google",
      options: { redirectTo },
    });
    if (oauthError) {
      setError(oauthError.message);
      setBusy(false);
    }
  }

  async function handlePasswordReset() {
    setError("");
    setMessage("");
    if (!email.trim()) {
      setError("Şifre sıfırlama bağlantısı için önce e-posta adresini yaz.");
      return;
    }
    const supabase = getSupabaseBrowserClient();
    const redirectTo = getAuthCallbackUrl();
    if (!supabase || !redirectTo) {
      setError("Supabase bağlantı ayarları bulunamadı.");
      return;
    }
    const { error: resetError } = await supabase.auth.resetPasswordForEmail(email.trim(), {
      redirectTo: `${redirectTo}?next=${encodeURIComponent(getAppPath("reset-password"))}`,
    });
    if (resetError) setError(resetError.message);
    else setMessage("Şifre sıfırlama bağlantısı e-posta adresine gönderildi.");
  }

  return (
    <main className="min-h-screen px-5 py-6 sm:px-8 sm:py-8">
      <div className="mx-auto flex min-h-[calc(100vh-3rem)] w-full max-w-6xl flex-col">
        <header className="flex items-center justify-between border-b border-white/[0.08] pb-5">
          <a href={getAppPath()} className="text-lg font-semibold tracking-[-0.06em]">VYBE<span className="text-[#5b8cff]">.</span></a>
          <a href={getAppPath()} className="inline-flex items-center gap-2 text-xs text-white/45 transition hover:text-white"><ArrowLeft size={14} /> Ana sayfa</a>
        </header>

        <section className="grid flex-1 items-center gap-12 py-12 lg:grid-cols-[1fr_.82fr] lg:gap-24">
          <div className="max-w-lg">
            <span className="inline-flex items-center gap-2 text-xs uppercase tracking-[0.22em] text-[#8caeff]"><Sparkles size={14} /> Discover Your World.</span>
            <h1 className="mt-6 text-5xl font-semibold tracking-[-0.065em] sm:text-6xl">Dünyanı keşfet.<br /><span className="text-white/40">Kendi ritminde.</span></h1>
            <p className="mt-6 max-w-md text-base leading-7 text-white/50">VYBE topluluğuna katıl; yeni sesleri, fikirleri ve insanları keşfet.</p>
          </div>

          <div className="mx-auto w-full max-w-md rounded-[1.5rem] border border-white/[0.09] bg-[#101216]/90 p-6 shadow-[0_32px_100px_rgba(0,0,0,.38)] sm:p-8">
            <div className="flex gap-6 border-b border-white/[0.08]">
              <button type="button" onClick={() => switchMode("sign_in")} className={`-mb-px border-b-2 pb-3 text-sm transition ${mode === "sign_in" ? "border-[#7aa0ff] text-white" : "border-transparent text-white/40 hover:text-white/70"}`}>Giriş yap</button>
              <button type="button" onClick={() => switchMode("sign_up")} className={`-mb-px border-b-2 pb-3 text-sm transition ${mode === "sign_up" ? "border-[#7aa0ff] text-white" : "border-transparent text-white/40 hover:text-white/70"}`}>Hesap oluştur</button>
            </div>

            <button type="button" disabled={busy} onClick={() => void handleGoogleSignIn()} className="mt-6 flex w-full items-center justify-center gap-3 rounded-xl border border-white/[0.11] bg-white/[0.035] px-4 py-3 text-sm font-medium transition hover:bg-white/[0.07] disabled:cursor-wait disabled:opacity-60">
              {busy ? <LoaderCircle size={17} className="animate-spin" /> : <GoogleMark />}
              Google ile devam et
            </button>

            <div className="my-5 flex items-center gap-3 text-[10px] uppercase tracking-[0.18em] text-white/30"><span className="h-px flex-1 bg-white/[0.08]" />veya e-posta ile<span className="h-px flex-1 bg-white/[0.08]" /></div>

            <form onSubmit={(event) => void handleSubmit(event)} className="space-y-4">
              {mode === "sign_up" && (
                <>
                  <Field label="Kullanıcı adı" value={username} onChange={setUsername} placeholder="ornek.kullanici" required autoComplete="username" maxLength={30} />
                  <Field label="Görünen ad" value={displayName} onChange={setDisplayName} placeholder="Adın" autoComplete="name" maxLength={60} />
                </>
              )}
              <Field label="E-posta" value={email} onChange={setEmail} type="email" placeholder="sen@ornek.com" required autoComplete="email" />
              <label className="block">
                <span className="mb-2 block text-xs text-white/55">Şifre</span>
                <span className="relative block">
                  <input value={password} onChange={(event) => setPassword(event.target.value)} type={showPassword ? "text" : "password"} required minLength={mode === "sign_up" ? 8 : 1} autoComplete={mode === "sign_up" ? "new-password" : "current-password"} className="w-full rounded-xl border border-white/[0.09] bg-black/20 px-3.5 py-3 pr-11 text-sm text-white outline-none transition placeholder:text-white/25 focus:border-[#759aff]/60" placeholder="••••••••" />
                  <button type="button" aria-label={showPassword ? "Şifreyi gizle" : "Şifreyi göster"} onClick={() => setShowPassword((value) => !value)} className="absolute right-3 top-1/2 -translate-y-1/2 text-white/35 hover:text-white/70">{showPassword ? <EyeOff size={16} /> : <Eye size={16} />}</button>
                </span>
              </label>

              {error && <p role="alert" className="rounded-lg border border-rose-400/20 bg-rose-400/[0.06] px-3 py-2.5 text-xs leading-5 text-rose-200">{error}</p>}
              {message && <p role="status" className="rounded-lg border border-emerald-300/20 bg-emerald-300/[0.06] px-3 py-2.5 text-xs leading-5 text-emerald-200">{message}</p>}

              <button type="submit" disabled={busy} className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#5b8cff] px-4 py-3 text-sm font-semibold text-white transition hover:bg-[#709aff] disabled:cursor-wait disabled:opacity-60">
                {busy && <LoaderCircle size={16} className="animate-spin" />}
                {mode === "sign_in" ? "Giriş yap" : "Hesap oluştur"}
              </button>
            </form>

            {mode === "sign_in" && <button type="button" onClick={() => void handlePasswordReset()} className="mt-4 w-full text-center text-xs text-white/40 transition hover:text-white/70">Şifremi unuttum</button>}
            <p className="mt-5 text-center text-[10px] leading-5 text-white/30">Devam ederek VYBE kullanım koşullarını ve gizlilik politikasını kabul etmiş olursun.</p>
          </div>
        </section>
      </div>
    </main>
  );
}

function Field({
  label,
  value,
  onChange,
  placeholder,
  type = "text",
  required = false,
  autoComplete,
  maxLength,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  type?: string;
  required?: boolean;
  autoComplete?: string;
  maxLength?: number;
}) {
  return (
    <label className="block">
      <span className="mb-2 block text-xs text-white/55">{label}</span>
      <input value={value} onChange={(event) => onChange(event.target.value)} type={type} placeholder={placeholder} required={required} autoComplete={autoComplete} maxLength={maxLength} className="w-full rounded-xl border border-white/[0.09] bg-black/20 px-3.5 py-3 text-sm text-white outline-none transition placeholder:text-white/25 focus:border-[#759aff]/60" />
    </label>
  );
}

function GoogleMark() {
  return <svg aria-hidden="true" viewBox="0 0 24 24" className="h-[17px] w-[17px]"><path fill="#4285F4" d="M21.6 12.23c0-.7-.06-1.37-.18-2.02H12v3.82h5.38a4.6 4.6 0 0 1-2 3.02v2.47h3.24c1.9-1.75 2.98-4.33 2.98-7.29Z"/><path fill="#34A853" d="M12 22c2.7 0 4.96-.9 6.62-2.46l-3.24-2.47c-.9.6-2.04.96-3.38.96-2.6 0-4.8-1.76-5.59-4.12H3.06v2.55A10 10 0 0 0 12 22Z"/><path fill="#FBBC05" d="M6.41 13.91a6 6 0 0 1 0-3.82V7.54H3.06a10 10 0 0 0 0 8.92l3.35-2.55Z"/><path fill="#EA4335" d="M12 5.97c1.47 0 2.8.5 3.84 1.52l2.88-2.88C16.96 2.99 14.7 2 12 2a10 10 0 0 0-8.94 5.54l3.35 2.55C7.2 7.73 9.4 5.97 12 5.97Z"/></svg>;
}
