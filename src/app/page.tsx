"use client";

import { FormEvent, useState } from "react";

const MAX_TRIES = 50;
const LENGTH = 100;
type Mark = "green" | "orange" | "gray";
type Attempt = { text: string; marks: Mark[] };

export default function Home() {
  const [guess, setGuess] = useState("");
  const [attempts, setAttempts] = useState<Attempt[]>([]);
  const [busy, setBusy] = useState(false);
  const [won, setWon] = useState(false);
  const [message, setMessage] = useState("");
  const exhausted = attempts.length >= MAX_TRIES;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (guess.length !== LENGTH || busy || won || exhausted) return;
    setBusy(true);
    setMessage("");
    try {
      const response = await fetch("/api/guess", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ guess }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "Bir hata oluştu.");
      setAttempts((current) => [...current, { text: guess, marks: result.marks }]);
      setWon(result.won);
      setGuess("");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Bir hata oluştu.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="game-shell">
      <section className="game-card" aria-label="Şifre oyunu">
        <div className="game-mark" aria-hidden="true"><span /></div>
        <h1>Şifreyi bul.</h1>
        <p className="subtitle">100 karakter</p>
        <form onSubmit={submit} className="guess-form">
          <label className="sr-only" htmlFor="guess">Şifre tahmini</label>
          <input
            id="guess"
            type="password"
            autoComplete="off"
            spellCheck={false}
            maxLength={LENGTH}
            value={guess}
            onChange={(event) => setGuess(event.target.value)}
            placeholder=""
            disabled={busy || won || exhausted}
            aria-describedby="length-info"
          />
          <button type="submit" disabled={guess.length !== LENGTH || busy || won || exhausted} aria-label="Tahmini gönder">↗</button>
        </form>
        <div id="length-info" className="length-info">{guess.length} / 100</div>
        <div className="attempts" aria-live="polite">
          {attempts.map((attempt, row) => (
            <div className="attempt-row" key={row} aria-label={`Tahmin ${row + 1}`}>
              {attempt.marks.map((mark, index) => <span key={index} className={`tile ${mark}`} title={mark === "green" ? "Doğru karakter ve konum" : mark === "orange" ? "Doğru karakter, yanlış konum" : "Karakter yok"}>{attempt.text[index]}</span>)}
            </div>
          ))}
        </div>
        <div className={`feedback${won ? " success" : ""}`} aria-live="polite">
          {won ? "Buldun." : exhausted ? "Hakların bitti." : message}
        </div>
      </section>
      <div className="tries-count" aria-live="polite">{MAX_TRIES - attempts.length} / {MAX_TRIES}</div>
    </main>
  );
}
