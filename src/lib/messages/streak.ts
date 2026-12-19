export type ConversationStreak = {
  streak_days: number;
  qualifying_days: number;
  current_user_messaged_today: boolean;
  other_user_messaged_today: boolean;
};

export function getStreakBadgeText(streak: ConversationStreak | null): string | null {
  if (!streak) return null;
  if (streak.streak_days > 0) return `${streak.streak_days} gün`;
  if (streak.qualifying_days > 0) return `${streak.qualifying_days}/3`;
  return null;
}

export function getStreakStatusText(streak: ConversationStreak | null): string {
  if (!streak) return "Seri, 3 gün üst üste ikiniz de mesaj atınca başlar";

  const { streak_days, qualifying_days, current_user_messaged_today, other_user_messaged_today } = streak;
  if (streak_days > 0) {
    if (current_user_messaged_today && other_user_messaged_today) return "Bugün ikiniz de mesajlaştınız";
    if (current_user_messaged_today) return "Bugün karşı tarafın mesajı bekleniyor";
    if (other_user_messaged_today) return "Bugün senin mesajın bekleniyor";
    return "Seriyi korumak için bugün ikiniz de yazın";
  }

  if (current_user_messaged_today && !other_user_messaged_today) {
    return qualifying_days > 0
      ? `Bugün karşı tarafın mesajı bekleniyor · ${qualifying_days}/3`
      : "Bugün karşı tarafın mesajı bekleniyor · 3 gün üst üste gerekir";
  }
  if (other_user_messaged_today && !current_user_messaged_today) {
    return qualifying_days > 0
      ? `Bugün senin mesajın bekleniyor · ${qualifying_days}/3`
      : "Bugün senin mesajın bekleniyor · 3 gün üst üste gerekir";
  }
  if (qualifying_days > 0) return `Seri ${qualifying_days}/3 · bugün ikiniz de yazarsanız başlar`;
  return "Seri, 3 gün üst üste ikiniz de mesaj atınca başlar";
}
