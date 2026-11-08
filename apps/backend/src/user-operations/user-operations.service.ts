import sharp from "sharp";
import type { components } from "@five/api-contract";
import type { DailyContentReader } from "../today/daily-content.controller";
import { PublicContentContextResolver } from "../public-content/public-content-context-resolver";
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
const matches = (look: Schema["PublicLook"], audience: Schema["UserAudience"]) =>
  audience === "all" ||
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
  const eligible = content?.looks.filter((l) => matches(l, prefs.audience)) ?? [];
  const scored = eligible
    .map((look, index) => ({
      look,
      index,
      score: prefs.scenes.some((scene) => scene === preferredScene(look.scenario.code)) ? 1 : 0,
    }))
    .sort((a, b) => b.score - a.score || a.index - b.index);
  const looks = scored.slice(0, 3).map((x) => x.look);
  return {
    fortuneDate: date,
    contentVersion: content?.versions.contentVersion ?? null,
    preferences: prefs,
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
          : "该日期暂无符合所选人群的穿搭，可在偏好中选择都看。",
    excluded:
      content?.looks
        .filter((l) => !matches(l, prefs.audience))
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
  private async availability(): Promise<Schema["UserPreferenceAvailability"][]> {
    const request = this.context.resolve();
    const date = new PublicContentContextResolver().resolve(request).servedFortuneDate;
    const results = await Promise.all(
      (["all", "women", "men"] as const).map(async (audience) => {
        const response = await this.content.read({
          fortuneDate: date,
          expectedContentVersion: null,
          ...(audience === "all" ? {} : { audience }),
        });
        return [audience, response.kind === "ready" ? response.body.content.looks.length : 0] as const;
      }),
    );
    return results.map(([audience, count]) => {
      const enabled = audience === "all" || count >= 3;
      return {
        audience,
        enabled,
        message: enabled ? "" : `当前该人群可用穿搭${count}套，补齐三套后开放。`,
      };
    });
  }
  async profile(id: string): Promise<UserResult<Schema["UserProfileResponse"]>> {
    const p = await this.store.get(id);
    return p
      ? success({ profile: p, audienceOptions: await this.availability() })
      : failure("USER_NOT_FOUND");
  }
  async update(
    id: string,
    input: Schema["UserProfileUpdate"],
    c: UserWriteContext,
  ): Promise<UserResult<Schema["UserProfileResponse"]>> {
    const current = await this.store.get(id);
    if (!current) return failure("USER_NOT_FOUND");
    if (
      input.preferences.audience !== current.preferences.audience &&
      !(await this.availability()).find((a) => a.audience === input.preferences.audience)?.enabled
    )
      return failure("USER_PREFERENCE_UNAVAILABLE");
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
    return updated.ok
      ? success({ profile: updated.value, audienceOptions: await this.availability() })
      : updated;
  }
  async recommendations(
    id: string,
    date: string,
  ): Promise<UserResult<Schema["UserRecommendation"]>> {
    const p = await this.store.get(id);
    if (!p) return failure("USER_NOT_FOUND");
    if (p.status !== "active") return failure("USER_ACCOUNT_RESTRICTED");
    const result = await this.content.read({
      fortuneDate: date,
      expectedContentVersion: null,
      ...(p.preferences.audience === "all" ? {} : { audience: p.preferences.audience }),
    });
    return success(
      selectUserRecommendations(
        date,
        result.kind === "ready" ? result.body.content : null,
        p.preferences,
      ),
    );
  }
  async accountRequest(id: string, input: Schema["UserAccountRequest"], c: UserWriteContext) {
    const result = await this.store.accountRequest(id, input, c);
    return result.ok
      ? success({ profile: result.value, audienceOptions: await this.availability() })
      : result;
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
