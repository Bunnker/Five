import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { beforeEach, describe, it, expect, vi } from "vitest";
import type { components } from "@five/api-contract";
import { UsersScreen } from "./users-screen";
type S = components["schemas"];
const { request, session } = vi.hoisted(() => ({
  request: vi.fn(),
  session: { state: { kind: "authenticated", session: { csrfToken: "test-csrf" } } },
}));
vi.mock("./user-api", () => ({ userAdminRequest: request }));
vi.mock("../admin-session-context", () => ({ useAdminSession: () => session }));
const profile: S["UserProfile"] = {
  id: "00000000-0000-4000-8000-000000000001",
  nickname: "张三",
  avatarDataUrl: null,
  preferences: { audience: "women", scenes: ["commute"] },
  status: "active",
  revision: 1,
  createdAt: "2026-09-17T02:00:00Z",
  lastLoginAt: "2026-09-17T02:00:00Z",
  deletionRequestedAt: null,
};
const detail: S["AdminUserDetail"] = { profile, favoriteCount: 0, feedbackCount: 0, events: [] };
beforeEach(() => {
  request.mockReset();
  session.state.kind = "authenticated";
  request.mockImplementation(async (path: string) =>
    path.includes("favorites") ? { items: [], total: 0, nextOffset: null } : detail,
  );
});
describe("User operations screens", () => {
  it("shows searchable users and distinguishes recent logins from active visitors", async () => {
    request.mockResolvedValue({
      items: [{ ...profile, favoriteCount: 2, feedbackCount: 1 }],
      total: 1,
      nextOffset: null,
      summary: { totalUsers: 1, newUsersSevenDays: 1, loggedInSevenDays: 1, pendingDeletions: 0 },
    });
    render(<UsersScreen />);
    expect(await screen.findByRole("link", { name: /张三/ })).toHaveAttribute(
      "href",
      "/admin/users/" + profile.id,
    );
    expect(screen.getByText("近7日登录人数")).toBeVisible();
    fireEvent.change(screen.getByLabelText("搜索用户"), { target: { value: "张三" } });
    fireEvent.click(screen.getByRole("button", { name: "搜索" }));
    await waitFor(() =>
      expect(request).toHaveBeenLastCalledWith(expect.stringContaining("q="), "AdminUserList"),
    );
  });
  it("does not expose account data without an administrator session", () => {
    session.state.kind = "unauthenticated";
    render(<UsersScreen />);
    expect(screen.getByRole("link", { name: "前往登录" })).toBeVisible();
    expect(request).not.toHaveBeenCalled();
  });
  it("does not show a delayed old-date recommendation after the administrator selects another date", async () => {
    let resolve: (value: S["UserRecommendation"]) => void = () => undefined;
    request.mockImplementation((path: string) =>
      path.includes("recommendations")
        ? new Promise<S["UserRecommendation"]>((r) => {
            resolve = r;
          })
        : Promise.resolve(
            path.includes("favorites") ? { items: [], total: 0, nextOffset: null } : detail,
          ),
    );
    render(<UsersScreen userId={profile.id} />);
    await screen.findByRole("heading", { name: "张三" });
    fireEvent.click(screen.getByRole("tab", { name: "推荐与收藏" }));
    const date = await screen.findByLabelText("展示日期");
    fireEvent.change(date, { target: { value: "2026-09-17" } });
    fireEvent.click(screen.getByRole("button", { name: "查看推荐" }));
    fireEvent.change(date, { target: { value: "2026-09-18" } });
    resolve({
      fortuneDate: "2026-09-17",
      contentVersion: "version-old",
      preferences: profile.preferences,
      looks: [],
      availableCount: 0,
      targetCount: 3,
      status: "insufficient",
      message: "旧日期响应不应覆盖新选择",
      excluded: [],
    });
    await waitFor(() => expect(date).toHaveValue("2026-09-18"));
    expect(screen.queryByText("旧日期响应不应覆盖新选择")).not.toBeInTheDocument();
  });
});
