import { isOutfitSchema } from "./outfit-library.validation";

/** Resolve explicit channel identity from the draft, never from a plan or a cover. */
export function resolveOutfitSelectionChannel(modules: unknown, requestedCode?: string) {
  if (!isOutfitSchema("DraftModules", modules))
    return { kind: "invalid_state" as const, message: "当天草稿尚未准备完整，无法选用搭配。" };
  if (modules.audience_channels === undefined) {
    if (requestedCode !== undefined)
      return {
        kind: "invalid_state" as const,
        message: "当天尚未建立该穿搭频道，请先准备频道内容。",
      };
    return {
      kind: "selected" as const,
      audience: undefined,
      looks: modules.visual_and_rights?.looks ?? [],
    };
  }
  if (requestedCode === undefined)
    return { kind: "invalid_state" as const, message: "请选择女装或男装频道后再选用搭配。" };
  const matching = modules.audience_channels.filter(
    (channel) => channel.audience.code === requestedCode,
  );
  const channel = matching[0];
  if (
    matching.length !== 1 ||
    channel === undefined ||
    !isOutfitSchema("ProductionChannelAudience", channel.audience)
  )
    return { kind: "invalid_state" as const, message: "当天尚未建立唯一的目标穿搭频道。" };
  return {
    kind: "selected" as const,
    audience: channel.audience,
    looks: channel.visual_and_rights.looks,
  };
}
