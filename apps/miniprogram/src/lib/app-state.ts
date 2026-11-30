import type { components } from "@five/api-contract";
import type { WechatAuthSession } from "./wechat-auth";

type OutfitSetupChecks = {
  handled: Set<string>;
  pending: Map<string, Promise<components["schemas"]["UserProfile"] | null>>;
};
type AppState = {
  auth?: WechatAuthSession;
  outfitSetup?: WeakMap<WechatAuthSession, OutfitSetupChecks>;
};

const fallbackState: AppState = {};

/** Pages are built as separate bundles, so share live state through the App instance. */
export function getAppState(): AppState {
  const app = typeof getApp === "function" ? getApp<{ globalData: AppState }>() : undefined;
  return app?.globalData ?? fallbackState;
}
