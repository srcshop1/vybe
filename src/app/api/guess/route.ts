import { NextResponse } from "next/server";

export const runtime = "nodejs";

export async function POST(request: Request) {
  const secret = "C;~BE.e@{J0ES)/})4F.j-AjKYh@3rE:'^VD(_'O1]EwSS_SSCDb,K]aS>2MQA|r+En}1x:=K+o5na$y:`r#0{N?c-FxH]ZT35r:";

  let guess: unknown;
  try {
    ({ guess } = await request.json());
  } catch {
    return NextResponse.json({ error: "Geçersiz giriş." }, { status: 400 });
  }
  if (typeof guess !== "string" || guess.length !== 100) {
    return NextResponse.json({ error: "Giriş 100 karakter olmalı." }, { status: 400 });
  }

  const remaining = new Map<string, number>();
  for (const char of secret) remaining.set(char, (remaining.get(char) ?? 0) + 1);
  const marks: ("green" | "orange" | "gray")[] = Array(100).fill("gray");
  for (let i = 0; i < 100; i++) {
    if (guess[i] === secret[i]) {
      marks[i] = "green";
      remaining.set(guess[i], (remaining.get(guess[i]) ?? 0) - 1);
    }
  }
  for (let i = 0; i < 100; i++) {
    if (marks[i] === "green") continue;
    const count = remaining.get(guess[i]) ?? 0;
    if (count > 0) {
      marks[i] = "orange";
      remaining.set(guess[i], count - 1);
    }
  }
  return NextResponse.json({ marks, won: guess === secret });
}
