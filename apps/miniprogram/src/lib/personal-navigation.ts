import { normalizeEntry, type Entry } from "./content";
export type PersonalPage =
  "mine" | "favorites" | "profile" | "settings" | "feedback" | "support" | "today";
export function personalEntry(options: Record<string, string | undefined> = {}): Entry {
  return normalizeEntry(options) ?? {};
}
export function personalPageUrl(page: PersonalPage, entry: Entry = {}, section?: string): string {
  const values = [
    ["fortuneDate", entry.fortuneDate],
    ["expectedContentVersion", entry.expectedContentVersion],
    ["lookId", page === "today" ? undefined : entry.lookId],
    ["audience", page === "today" && entry.followAccountAudience ? undefined : entry.audience],
    ["followAccountAudience", page !== "today" && entry.followAccountAudience ? "1" : undefined],
    ["section", section],
  ].filter((pair): pair is [string, string] => typeof pair[1] === "string" && pair[1].length > 0);
  const query = values.map(([key, value]) => `${key}=${encodeURIComponent(value)}`).join("&");
  return `/pages/${page}/index${query ? `?${query}` : ""}`;
}
export function personalBack(entry: Entry = {}): void {
  void wx.navigateBack({ fail: () => void wx.reLaunch({ url: personalPageUrl("mine", entry) }) });
}
