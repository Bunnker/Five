import type { BatchPlan, BatchTemplate } from "./male-plan-batch-validation";

export class MalePlanAdminClient {
  private cookie = "";
  private csrf = "";
  constructor(
    private readonly baseUrl: URL,
    private readonly origin: string,
  ) {}

  private async request(
    path: string,
    init: RequestInit,
    expectedStatus: number,
  ): Promise<{ body: unknown; response: Response }> {
    const headers = new Headers(init.headers);
    headers.set("Accept", "application/json");
    headers.set("Origin", this.origin);
    if (this.cookie) headers.set("Cookie", this.cookie);
    const response = await fetch(new URL(path, this.baseUrl), {
      ...init,
      headers,
      redirect: "error",
    });
    const body = response.status === 204 ? null : await response.json().catch(() => null);
    if (response.status !== expectedStatus) {
      const code =
        typeof body === "object" &&
        body !== null &&
        "error" in body &&
        typeof body.error === "object" &&
        body.error !== null &&
        "code" in body.error
          ? body.error.code
          : null;
      throw new Error(
        `Admin API ${init.method ?? "GET"} ${path} failed with ${response.status}${code ? ` ${code}` : ""}`,
      );
    }
    return { body, response };
  }

  private writeHeaders(idempotencyKey: string, ifMatch?: string): Headers {
    if (!this.csrf || !this.cookie) throw new Error("admin session not established");
    const headers = new Headers({
      "Content-Type": "application/json",
      "Idempotency-Key": idempotencyKey,
      "X-CSRF-Token": this.csrf,
    });
    if (ifMatch !== undefined) headers.set("If-Match", ifMatch);
    return headers;
  }

  async login(username: string, password: string): Promise<void> {
    const { body, response } = await this.request(
      "/admin/api/v1/auth/sessions",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username, password }),
      },
      201,
    );
    if (
      typeof body !== "object" ||
      body === null ||
      !("csrfToken" in body) ||
      typeof body.csrfToken !== "string"
    )
      throw new Error("Admin API returned no CSRF token");
    const cookie = response.headers
      .get("set-cookie")
      ?.match(/(?:^|,\s*)five_admin_session=([^;,\s]+)/u)?.[1];
    if (cookie === undefined) throw new Error("Admin API returned no session cookie");
    this.csrf = body.csrfToken;
    this.cookie = `five_admin_session=${cookie}`;
  }

  async createTemplate(
    item: BatchTemplate,
    key: string,
  ): Promise<{ value: unknown; etag: string }> {
    const { body, response } = await this.request(
      "/admin/api/v1/outfit-templates",
      {
        method: "POST",
        headers: this.writeHeaders(key),
        body: JSON.stringify(item.request),
      },
      201,
    );
    const etag = response.headers.get("etag");
    if (etag === null) throw new Error(`template ${item.templateRef} response has no ETag`);
    return { value: body, etag };
  }

  async getTemplate(templateId: string): Promise<{ value: unknown; etag: string }> {
    const { body, response } = await this.request(
      `/admin/api/v1/outfit-templates/${encodeURIComponent(templateId)}`,
      { method: "GET" },
      200,
    );
    const etag = response.headers.get("etag");
    if (etag === null) throw new Error(`template ${templateId} readback has no ETag`);
    return { value: body, etag };
  }

  async freezeTemplate(
    templateId: string,
    etag: string,
    key: string,
  ): Promise<{ value: unknown; etag: string }> {
    const { body, response } = await this.request(
      `/admin/api/v1/outfit-templates/${encodeURIComponent(templateId)}/versions`,
      {
        method: "POST",
        headers: this.writeHeaders(key, etag),
        body: JSON.stringify({ enabled: true, reason: "男装男女频道平衡批次冻结模板版本。" }),
      },
      200,
    );
    const nextEtag = response.headers.get("etag");
    if (nextEtag === null) throw new Error(`template ${templateId} freeze response has no ETag`);
    return { value: body, etag: nextEtag };
  }

  async createPlan(item: BatchPlan, templateVersion: string, key: string): Promise<unknown> {
    const body = { ...item.request, templateVersion };
    const result = await this.request(
      "/admin/api/v1/outfit-plans",
      {
        method: "POST",
        headers: this.writeHeaders(key),
        body: JSON.stringify(body),
      },
      201,
    );
    return result.body;
  }

  async listPlans(): Promise<readonly unknown[]> {
    const items: unknown[] = [];
    let cursor: string | undefined;
    for (let page = 0; page < 100; page += 1) {
      const query = new URLSearchParams({ limit: "50" });
      if (cursor !== undefined) query.set("cursor", cursor);
      const { body } = await this.request(
        `/admin/api/v1/outfit-plans?${query.toString()}`,
        { method: "GET" },
        200,
      );
      if (
        typeof body !== "object" ||
        body === null ||
        !("items" in body) ||
        !Array.isArray(body.items)
      )
        throw new Error("Admin API returned an invalid outfit plan page");
      items.push(...body.items);
      if (!("nextCursor" in body) || body.nextCursor === null) return items;
      if (typeof body.nextCursor !== "string" || body.nextCursor.length === 0)
        throw new Error("Admin API returned an invalid outfit plan cursor");
      cursor = body.nextCursor;
    }
    throw new Error("Admin API returned more than 100 outfit plan pages");
  }
}
