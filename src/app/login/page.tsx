"use client";

import { FormEvent, useCallback, useEffect, useState } from "react";
import { Eye, EyeOff, LoaderCircle, Sparkles } from "lucide-react";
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

    try {
      const { error: oauthError } = await supabase.auth.signInWithOAuth({
        provider: "google",
        options: { redirectTo },
      });
      if (oauthError) throw oauthError;
    } catch (oauthError) {
      setError(oauthError instanceof Error ? oauthError.message : "Google ile giriş başlatılamadı.");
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
    try {
      const { error: resetError } = await supabase.auth.resetPasswordForEmail(email.trim(), {
        redirectTo: `${redirectTo}?next=${encodeURIComponent(getAppPath("reset-password"))}`,
      });
      if (resetError) throw resetError;
      setMessage("Şifre sıfırlama bağlantısı e-posta adresine gönderildi.");
    } catch (resetError) {
      setError(resetError instanceof Error ? resetError.message : "Şifre sıfırlama isteği tamamlanamadı.");
    }
  }

  return (
    <main className="relative min-h-[100svh] overflow-hidden bg-[#08090c] px-4 py-5 sm:px-6">
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 -z-10 overflow-hidden">
        <div className="absolute -top-40 left-1/2 h-[28rem] w-[36rem] -translate-x-1/2 rounded-full bg-[#5b8cff]/[0.12] blur-[120px]" />
        <div className="absolute bottom-[-12rem] left-[-8rem] h-[24rem] w-[24rem] rounded-full bg-violet-500/[0.06] blur-[100px]" />
      </div>
      <div className="mx-auto flex min-h-[calc(100svh-2.5rem)] w-full max-w-md flex-col">
        <header className="flex items-center justify-between border-b border-white/[0.08] pb-4">
          <a href={getAppPath()} className="inline-flex items-baseline gap-1 text-xl font-bold tracking-[-0.07em]" aria-label="VYBE ana sayfa">
            VYBE<span className="text-[#5b8cff]">.</span>
          </a>
          <a href={getAppPath()} className="text-xs text-white/45 transition hover:text-white">Ana sayfa</a>
        </header>

        <section className="flex flex-1 flex-col justify-center py-8">
          <div className="mb-7 text-center">
            <span className="mx-auto grid h-12 w-12 place-items-center rounded-2xl border border-[#7ca1ff]/20 bg-[#5b8cff]/10 text-[#a8c0ff] shadow-[0_12px_40px_rgba(91,140,255,.14)]">
              <Sparkles size={19} />
            </span>
            <p className="mt-5 text-[10px] font-semibold uppercase tracking-[0.24em] text-[#8caeff]">Discover Your World.</p>
            <h1 className="mt-2 text-3xl font-bold tracking-[-0.055em] sm:text-4xl">
              {mode === "sign_in" ? "VYBE’ye giriş yap" : "VYBE’ye katıl"}
            </h1>
            <p className="mx-auto mt-3 max-w-xs text-sm leading-6 text-white/45">
              Kısa videoları keşfet, içerik üreticilerini takip et ve kendi serini oluştur.
            </p>
          </div>

          <div className="rounded-[1.6rem] border border-white/[0.09] bg-[#101216]/95 p-5 shadow-[0_28px_90px_rgba(0,0,0,.45)] backdrop-blur sm:p-7">
            <div role="tablist" aria-label="Oturum seçeneği" className="mb-6 grid grid-cols-2 border-b border-white/[0.08]">
              <button
                id="sign-in-tab"
                type="button"
                role="tab"
                aria-selected={mode === "sign_in"}
                aria-controls="auth-form-panel"
                onClick={() => switchMode("sign_in")}
                className={`relative -mb-px px-3 pb-3 text-sm font-semibold transition ${mode === "sign_in" ? "text-white after:absolute after:inset-x-5 after:bottom-0 after:h-0.5 after:rounded-full after:bg-[#7da1ff]" : "text-white/40 hover:text-white/70"}`}
              >Giriş yap</button>
              <button
                id="sign-up-tab"
                type="button"
                role="tab"
                aria-selected={mode === "sign_up"}
                aria-controls="auth-form-panel"
                onClick={() => switchMode("sign_up")}
                className={`relative -mb-px px-3 pb-3 text-sm font-semibold transition ${mode === "sign_up" ? "text-white after:absolute after:inset-x-5 after:bottom-0 after:h-0.5 after:rounded-full after:bg-[#7da1ff]" : "text-white/40 hover:text-white/70"}`}
              >Hesap oluştur</button>
            </div>

            <button type="button" disabled={busy} onClick={() => void handleGoogleSignIn()} className="flex w-full items-center justify-center gap-3 rounded-xl border border-white/[0.11] bg-white/[0.035] px-4 py-3 text-sm font-semibold transition hover:bg-white/[0.07] disabled:cursor-wait disabled:opacity-60">
              {busy ? <LoaderCircle size={17} className="animate-spin" /> : <GoogleMark />}
              Google ile devam et
            </button>

            <div className="my-5 flex items-center gap-3 text-[10px] uppercase tracking-[0.18em] text-white/30"><span className="h-px flex-1 bg-white/[0.08]" />veya e-posta ile<span className="h-px flex-1 bg-white/[0.08]" /></div>

            <div id="auth-form-panel" role="tabpanel" aria-labelledby={mode === "sign_in" ? "sign-in-tab" : "sign-up-tab"}>
              <form onSubmit={(event) => void handleSubmit(event)} className="space-y-4">
                {mode === "sign_up" && (
                  <>
                    <Field label="Kullanıcı adı" value={username} onChange={setUsername} placeholder="ornek.kullanici" required autoComplete="username" maxLength={30} />
                    <Field label="Görünen ad" value={displayName} onChange={setDisplayName} placeholder="Adın" autoComplete="name" maxLength={60} />
                  </>
                )}
                <Field label="E-posta" value={email} onChange={setEmail} type="email" placeholder="sen@ornek.com" required autoComplete="email" />
                <label className="block">
                  <span className="mb-2 block text-xs font-medium text-white/60">Şifre</span>
                  <span className="relative block">
                    <input value={password} onChange={(event) => setPassword(event.target.value)} type={showPassword ? "text" : "password"} required minLength={mode === "sign_up" ? 8 : 1} autoComplete={mode === "sign_up" ? "new-password" : "current-password"} className="w-full rounded-xl border border-white/[0.09] bg-black/25 px-3.5 py-3 pr-11 text-sm text-white outline-none transition placeholder:text-white/25 focus:border-[#759aff]/60" placeholder="••••••••" />
                    <button type="button" aria-label={showPassword ? "Şifreyi gizle" : "Şifreyi göster"} onClick={() => setShowPassword((value) => !value)} className="absolute right-3 top-1/2 -translate-y-1/2 text-white/35 hover:text-white/70">{showPassword ? <EyeOff size={16} /> : <Eye size={16} />}</button>
                  </span>
                </label>

                {error && <p role="alert" className="rounded-lg border border-rose-400/20 bg-rose-400/[0.06] px-3 py-2.5 text-xs leading-5 text-rose-200">{error}</p>}
                {message && <p role="status" className="rounded-lg border border-emerald-300/20 bg-emerald-300/[0.06] px-3 py-2.5 text-xs leading-5 text-emerald-200">{message}</p>}

                <button type="submit" disabled={busy} className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#5b8cff] px-4 py-3.5 text-sm font-bold text-white transition hover:bg-[#709aff] disabled:cursor-wait disabled:opacity-60">
                  {busy && <LoaderCircle size={16} className="animate-spin" />}
                  {mode === "sign_in" ? "Giriş yap" : "Hesap oluştur"}
                </button>
              </form>

              {mode === "sign_in" && <button type="button" onClick={() => void handlePasswordReset()} className="mt-4 w-full text-center text-xs font-medium text-white/40 transition hover:text-white/75">Şifremi unuttum</button>}
            </div>
          </div>

          <p className="mx-auto mt-5 max-w-xs text-center text-[10px] leading-5 text-white/30">Giriş veya kayıt sırasında sorun yaşarsan e-posta adresini doğru yazdığını kontrol et.</p>
        </section>

        <footer className="border-t border-white/[0.08] pt-4 text-center text-[10px] text-white/30">
          Güvenli oturum açma · VYBE
        </footer>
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
