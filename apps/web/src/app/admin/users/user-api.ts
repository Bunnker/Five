import { isContractSchema } from "@five/api-contract/outfit-library";
import type { components } from "@five/api-contract";
type Name = Parameters<typeof isContractSchema>[0];
export async function userAdminRequest<N extends Name>(
  path: string,
  schema: N,
  body?: unknown,
  csrf?: string,
  key?: string,
): Promise<components["schemas"][N]> {
  const response = await fetch("/admin/api/v1/" + path, {
    method: body === undefined ? "GET" : path.startsWith("user-feedback/") ? "PUT" : "POST",
    cache: "no-store",
    credentials: "same-origin",
    headers: {
      Accept: "application/json",
      ...(body === undefined
        ? {}
        : {
            "Content-Type": "application/json",
            "X-CSRF-Token": csrf ?? "",
            "Idempotency-Key": key ?? crypto.randomUUID(),
          }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const data: unknown = await response.json();
  if (!response.ok) {
    const message =
      data &&
      typeof data === "object" &&
      "error" in data &&
      data.error &&
      typeof data.error === "object" &&
      "message" in data.error
        ? String(data.error.message)
        : "用户管理暂不可用。";
    throw new Error(message);
  }
  if (!isContractSchema(schema, data)) throw new Error("返回的信息不完整，请刷新重试。");
  return data;
}
