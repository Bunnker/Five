import type { components } from "@five/api-contract";
import { OUTFIT_PREFERENCE_CONFIRMATION_VERSION } from "@five/api-contract/user-account";
import type { Entry } from "./content";
import { getAppState } from "./app-state";
import { personalPageUrl } from "./personal-navigation";
import { UserAccountApi } from "./user-account";
import type { WechatAuthSession } from "./wechat-auth";

export type OutfitAudience = Exclude<components["schemas"]["UserAudience"], "all">;
export const DEFAULT_OUTFIT_AUDIENCE: OutfitAudience = "women";
export const OUTFIT_AUDIENCE_LABELS: Record<OutfitAudience, string> = {
  women: "女装",
  men: "男装",
};
type Profile = components["schemas"]["UserProfile"];

export function isOutfitAudience(value: unknown): value is OutfitAudience {
  return value === "women" || value === "men";
}

export function hasConfirmedOutfitPreference(preferences: Profile["preferences"]): boolean {
  return (
    isOutfitAudience(preferences.audience) &&
    (preferences.audienceConfirmationVersion ?? 0) >= OUTFIT_PREFERENCE_CONFIRMATION_VERSION
  );
}

export async function openOutfitSetupIfNeeded(
  auth: WechatAuthSession,
  entry: Entry | undefined,
  isActive: () => boolean,
  knownProfile?: Profile,
): Promise<void> {
  const accountId = auth.accountId;
  if (!accountId || !isActive()) return;
  const state = getAppState();
  const setupChecks = (state.outfitSetup ??= new WeakMap());
  let check = setupChecks.get(auth);
  if (!check) {
    check = { handled: new Set(), pending: new Map() };
    setupChecks.set(auth, check);
  }
  const { handled, pending } = check;
  if (handled.has(accountId)) return;
  let profile = knownProfile;
  if (!profile) {
    let request = pending.get(accountId);
    if (!request) {
      request = new UserAccountApi(auth)
        .profile()
        .then((result) => result.profile)
        .catch(() => null)
        .finally(() => pending.delete(accountId));
      pending.set(accountId, request);
    }
    profile = (await request) ?? undefined;
  }
  if (
    profile?.id !== accountId ||
    auth.accountId !== accountId ||
    handled.has(accountId) ||
    !isActive()
  )
    return;
  handled.add(accountId);
  if (hasConfirmedOutfitPreference(profile.preferences)) return;
  void wx.navigateTo({
    url: personalPageUrl("profile", entry, "outfit-setup"),
    fail: () => handled.delete(accountId),
  });
}
