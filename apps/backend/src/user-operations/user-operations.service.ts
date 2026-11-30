import sharp from "sharp";
import type { components } from "@five/api-contract";
import type { DailyContentReader } from "../today/daily-content.controller";
import type { RequestContextResolver } from "../request-context/request-context-resolver";
import {
  failure,
  success,
  type UserOperationsStore,
  type UserProfile,
  type UserResult,
  type UserWriteContext,
} from "./user-operations.store";
type Schema = components["schemas"];
export const USER_OPERATIONS = Symbol("USER_OPERATIONS");
type Store = Pick<
  UserOperationsStore,
  | "get"
  | "list"
  | "detail"
  | "updateProfile"
  | "accountRequest"
  | "adminAction"
  | "feedbackList"
  | "feedbackUser"
  | "createFeedback"
  | "updateFeedback"
>;
const audienceOptions: Schema["UserPreferenceAvailability"][] = [
  // The older client validates the presence of all three entries.
  { audience: "all", enabled: false, message: "请选择男装或女装。" },
  { audience: "women", enabled: true, message: "" },
  { audience: "men", enabled: true, message: "" },
];
const matches = (look: Schema["PublicLook"], audience: Exclude<Schema["UserAudience"], "all">) =>
  look.audience.code === "adult_unisex" ||
  look.audience.code === "adult_general" ||
  look.audience.code === (audience === "women" ? "adult_women" : "adult_men");
function preferredScene(code: string): "commute" | "casual" | null {
  if (code === "daily" || code === "casual") return "casual";
  return code === "commute" ? "commute" : null;
}
export function selectUserRecommendations(
  date: string,
  content: Schema["DailyContent"] | null,
  prefs: Schema["UserPreferences"],
): Schema["UserRecommendation"] {
  const { audience: savedAudience, scenes } = prefs;
  const audience = savedAudience === "all" ? "women" : savedAudience;
  const eligible = content?.looks.filter((l) => matches(l, audience)) ?? [];
  const scored = eligible
    .map((look, index) => ({
      look,
      index,
      score: scenes.some((scene) => scene === preferredScene(look.scenario.code)) ? 1 : 0,
    }))
    .sort((a, b) => b.score - a.score || a.index - b.index);
  const looks = scored.slice(0, 3).map((x) => x.look);
  return {
    fortuneDate: date,
    contentVersion: content?.versions.contentVersion ?? null,
    preferences: { audience: savedAudience, scenes },
    looks,
    availableCount: eligible.length,
    targetCount: 3,
    status: !content ? "unavailable" : looks.length === 3 ? "ready" : "insufficient",
    message: !content
      ? "该日期内容暂不可用。"
      : looks.length === 3
        ? "已按穿搭偏好排列三套方案。"
        : looks.length
          ? `该日期符合偏好的穿搭目前有${looks.length}套，其余图片待补充。`
          : "该日期暂无符合所选频道的穿搭。",
    excluded:
      content?.looks
        .filter((l) => !matches(l, audience))
        .map((l) => ({ lookId: l.lookId, reason: "穿搭人群不匹配" })) ?? [],
  };
}
export class UserOperationsService {
  constructor(
    readonly store: Store,
    private readonly content: DailyContentReader,
    private readonly context: RequestContextResolver,
  ) {}
  now() {
    return this.context.resolve().responseGeneratedAt;
  }
  async profile(id: string): Promise<UserResult<Schema["UserProfileResponse"]>> {
    const p = await this.store.get(id);
    return p ? success({ profile: p, audienceOptions }) : failure("USER_NOT_FOUND");
  }
  async update(
    id: string,
    input: Schema["UserProfileUpdate"],
    c: UserWriteContext,
  ): Promise<UserResult<Schema["UserProfileResponse"]>> {
    let avatar: Buffer | null | undefined;
    if (input.avatarBase64 === null) avatar = null;
    else if (input.avatarBase64 !== undefined) {
      try {
        const source = Buffer.from(input.avatarBase64, "base64");
        if (
          source.length === 0 ||
          source.length > 262144 ||
          source.toString("base64") !== input.avatarBase64
        )
          return failure("INVALID_ARGUMENT");
        const decoder = sharp(source, { limitInputPixels: 4_000_000, failOn: "warning" });
        const metadata = await decoder.metadata();
        if (!["png", "jpeg", "webp"].includes(metadata.format ?? "") || (metadata.pages ?? 1) > 1)
          return failure("INVALID_ARGUMENT");
        avatar = await decoder
          .rotate()
          .resize(256, 256, { fit: "cover" })
          .jpeg({ quality: 80 })
          .toBuffer();
        if (avatar.length > 90000) return failure("INVALID_ARGUMENT");
      } catch {
        return failure("INVALID_ARGUMENT");
      }
    }
    const updated = await this.store.updateProfile(id, input, avatar, c);
    return updated.ok ? success({ profile: updated.value, audienceOptions }) : updated;
  }
  async recommendations(
    id: string,
    date: string,
  ): Promise<UserResult<Schema["UserRecommendation"]>> {
    const p = await this.store.get(id);
    if (!p) return failure("USER_NOT_FOUND");
    if (p.status !== "active") return failure("USER_ACCOUNT_RESTRICTED");
    const { audience } = p.preferences;
    const request = { fortuneDate: date, expectedContentVersion: null };
    const result = await this.content.read({
      ...request,
      // The older client verifies the returned looks against the legacy public projection.
      ...(audience === "all" ? {} : { audience }),
    });
    let content = result.kind === "ready" ? result.body.content : null;
    if (result.kind === "missing" && audience !== "all") {
      const legacy = await this.content.read(request);
      if (legacy.kind === "ready") {
        content = { ...legacy.body.content, looks: [], outfitFormulas: [] };
      }
    }
    return success(selectUserRecommendations(date, content, p.preferences));
  }
  async accountRequest(id: string, input: Schema["UserAccountRequest"], c: UserWriteContext) {
    const result = await this.store.accountRequest(id, input, c);
    return result.ok ? success({ profile: result.value, audienceOptions }) : result;
  }
  async adminAction(id: string, input: Schema["AdminUserAction"], c: UserWriteContext) {
    const result = await this.store.adminAction(id, input, c);
    if (!result.ok) return result;
    const detail = await this.store.detail(id);
    return detail ? success(detail) : failure("USER_NOT_FOUND");
  }
  async createFeedback(id: string, input: Schema["UserFeedbackCreate"], c: UserWriteContext) {
    const result = await this.content.read({
      fortuneDate: input.fortuneDate,
      expectedContentVersion: input.contentVersion,
    });
    if (
      result.kind !== "ready" ||
      result.contentVersion !== input.contentVersion ||
      (input.lookId !== null && !result.body.content.looks.some((l) => l.lookId === input.lookId))
    )
      return failure("USER_OPERATION_CONFLICT");
    return this.store.createFeedback(id, input, c);
  }
  async updateFeedback(id: string, input: Schema["AdminUserFeedbackUpdate"], c: UserWriteContext) {
    const owner = await this.store.feedbackUser(id);
    return owner?.user_id
      ? this.store.updateFeedback(owner.user_id, id, input, c)
      : failure("USER_NOT_FOUND");
  }
}
export type { UserProfile };
