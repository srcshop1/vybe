import { describe, expect, it } from "vitest";
import { getStreakBadgeText, getStreakStatusText, type ConversationStreak } from "./streak";

const noStreak: ConversationStreak = {
  streak_days: 0,
  qualifying_days: 0,
  current_user_messaged_today: false,
  other_user_messaged_today: false,
};

describe("mutual chat streak presentation", () => {
  it("starts only after three consecutive mutual days", () => {
    expect(getStreakBadgeText(null)).toBeNull();
    expect(getStreakBadgeText({ ...noStreak, qualifying_days: 2 })).toBe("2/3");
    expect(getStreakStatusText({ ...noStreak, qualifying_days: 2 })).toContain("bugün ikiniz de yazarsanız başlar");
    expect(getStreakBadgeText({ ...noStreak, streak_days: 3 })).toBe("3 gün");
  });

  it("keeps today's mutual message requirement clear for both people", () => {
    expect(getStreakStatusText({ ...noStreak, current_user_messaged_today: true })).toContain("karşı tarafın mesajı bekleniyor");
    expect(getStreakStatusText({ ...noStreak, other_user_messaged_today: true })).toContain("senin mesajın bekleniyor");
    expect(getStreakStatusText({ ...noStreak, streak_days: 3 })).toContain("bugün ikiniz de yazın");
  });

  it("marks a completed mutual day on an active streak", () => {
    expect(getStreakStatusText({
      ...noStreak,
      streak_days: 3,
      current_user_messaged_today: true,
      other_user_messaged_today: true,
    })).toBe("Bugün ikiniz de mesajlaştınız");
  });
});
