import type { Entry } from "./content";
// A new guide version must be shown once even when the user completed an older
// guide. Keeping the version in the key makes the migration explicit and lets
// future copy/layout revisions repeat the guide exactly once per version.
export const ONBOARDING_KEY = "five-intro-v4";
export const ONBOARDING_POINTS_KEY = "five-intro-points-v1";
export const ADD_BANNER_DISMISSED_DATE_KEY = "five-add-banner-dismissed-date-v1";

function shanghaiDateToday(): string {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Shanghai",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${values.year}-${values.month}-${values.day}`;
}

export function addBannerDismissedToday(): boolean {
  try {
    return wx.getStorageSync(ADD_BANNER_DISMISSED_DATE_KEY) === shanghaiDateToday();
  } catch {
    return false;
  }
}

export function markAddBannerDismissedToday(): void {
  try {
    wx.setStorageSync(ADD_BANNER_DISMISSED_DATE_KEY, shanghaiDateToday());
  } catch {
    /* The banner remains dismissible for this page even when storage is unavailable. */
  }
}
/** Shared links and timeline previews should open their content immediately. */
export function shouldIntroduce(entry: Entry, singlePage: boolean, completed: boolean): boolean {
  return !completed && !singlePage && !entry.fortuneDate && !entry.lookId && !entry.posterScene;
}
export function introductionCompleted(): boolean {
  try {
    return wx.getStorageSync(ONBOARDING_KEY) === true;
  } catch {
    return false;
  }
}
export function completeIntroduction(): void {
  try {
    wx.setStorageSync(ONBOARDING_KEY, true);
  } catch {
    /* This page still closes the guide. */
  }
}
export function markIntroductionPointsPending(): void {
  try {
    wx.setStorageSync(ONBOARDING_POINTS_KEY, true);
  } catch {
    /* The server-side idempotency key keeps a retry safe. */
  }
}
export function introductionPointsPending(): boolean {
  try {
    return wx.getStorageSync(ONBOARDING_POINTS_KEY) === true;
  } catch {
    return false;
  }
}
export function clearIntroductionPointsPending(): void {
  try {
    wx.removeStorageSync(ONBOARDING_POINTS_KEY);
  } catch {
    /* Keep the pending marker when local storage is unavailable. */
  }
}
