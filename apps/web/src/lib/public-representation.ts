const MAX_REUSE_MS = 60_000;
const TRANSPORT_MARGIN_MS = 1_000;

export function representationTtl(
  response: { headers: Record<string, string | number>; elapsedMs: number },
  historicalRead = false,
): number {
  const headers = Object.fromEntries(
    Object.entries(response.headers).map(([key, value]) => [key.toLowerCase(), String(value)]),
  );
  const cache = headers["cache-control"] ?? "";
  const match = cache.match(/(?:^|,)\s*s-maxage=(\d+)(?:\s*,|\s*$)/i);
  const age = Number(headers.age ?? "0");
  if (
    !match ||
    /(?:no-store|private)/i.test(cache) ||
    !Number.isFinite(age) ||
    age < 0 ||
    !Number.isFinite(response.elapsedMs) ||
    response.elapsedMs < 0
  )
    return 0;
  // 历史接口的 200 + s-maxage=0 是新读取的安全内容，不能当作无内容。
  // 它不进入缓存；本次前台展示仍最多 60 秒即重新确认版本与撤回状态。
  if (historicalRead && Number(match[1]) === 0 && age === 0) {
    return Math.max(0, MAX_REUSE_MS - response.elapsedMs - TRANSPORT_MARGIN_MS);
  }
  // 服务端已把日期、时辰和内容窗口折算成 s-maxage；这里只消费期限，不再推算边界。
  return Math.max(
    0,
    Math.min(MAX_REUSE_MS, Number(match[1]) * 1_000) -
      age * 1_000 -
      response.elapsedMs -
      TRANSPORT_MARGIN_MS,
  );
}
