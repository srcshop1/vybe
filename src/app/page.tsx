"use client";

import { FormEvent, useState } from "react";
import { GAME_SECRET } from "@/lib/game-secret";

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
    const remaining = new Map<string, number>();
    for (const char of GAME_SECRET) remaining.set(char, (remaining.get(char) ?? 0) + 1);
    const marks: Mark[] = Array(LENGTH).fill("gray");
    for (let index = 0; index < LENGTH; index++) {
      if (guess[index] === GAME_SECRET[index]) {
        marks[index] = "green";
        remaining.set(guess[index], (remaining.get(guess[index]) ?? 0) - 1);
      }
    }
    for (let index = 0; index < LENGTH; index++) {
      if (marks[index] === "green") continue;
      const available = remaining.get(guess[index]) ?? 0;
      if (available > 0) {
        marks[index] = "orange";
        remaining.set(guess[index], available - 1);
      }
    }
    setAttempts((current) => [...current, { text: guess, marks }]);
    setWon(guess === GAME_SECRET);
    setGuess("");
    setBusy(false);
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
