import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { adminApi, type AdminApiResult } from "./admin-api";
import { AdminNavigation } from "./admin-navigation";
import { AdminSessionProvider } from "./admin-session-context";
import { AdminSidebar } from "./admin-sidebar";

const navigation = vi.hoisted(() => ({ pathname: "/admin", tab: null as string | null }));

vi.mock("next/navigation", () => ({
  usePathname: () => navigation.pathname,
  useSearchParams: () => new URLSearchParams(navigation.tab ? { tab: navigation.tab } : {}),
}));

function apiSuccess<T>(data: T): AdminApiResult<T> {
  return { data, ok: true, response: new Response(null, { status: 200 }) };
}

afterEach(() => {
  navigation.pathname = "/admin";
  navigation.tab = null;
  vi.restoreAllMocks();
});

describe("AdminNavigation", () => {
  it("keeps seven operation destinations, marks Today active, and ends the session", async () => {
    const session = {
      absoluteExpiresAt: new Date(Date.now() + 12 * 60 * 60 * 1_000).toISOString(),
      credentialRevision: 3,
      csrfToken: "csrf-token-that-is-longer-than-thirty-two-characters",
      idleExpiresAt: new Date(Date.now() + 30 * 60 * 1_000).toISOString(),
      issuedAt: new Date().toISOString(),
      username: "maintainer",
    };
    vi.spyOn(adminApi, "getSession").mockResolvedValue(apiSuccess(session));
    const logout = vi.spyOn(adminApi, "logout").mockResolvedValue(apiSuccess(null));

    render(
      <AdminSessionProvider>
        <AdminNavigation variant="header" />
      </AdminSessionProvider>,
    );

    await screen.findByRole("button", { name: "退出当前会话" });
    const nav = screen.getByRole("navigation", { name: "后台顶部导航" });
    expect(nav.querySelectorAll(".admin-primary-nav__link")).toHaveLength(7);
    expect(within(nav).getByRole("link", { name: "今日" })).toHaveAttribute("aria-current", "page");
    expect(within(nav).getByRole("link", { name: "用户" })).toHaveAttribute("href", "/admin/users");
    expect(within(nav).getByRole("link", { name: "日历" })).toHaveAttribute(
      "href",
      "/admin/calendar",
    );
    expect(within(nav).getByRole("link", { name: "异常" })).toHaveAttribute(
      "href",
      "/admin/issues",
    );
    expect(within(nav).getByRole("link", { name: "数据" })).toHaveAttribute(
      "href",
      "/admin/analytics",
    );

    fireEvent.click(screen.getByText("更多"));
    expect(screen.getByRole("link", { name: "内容版本与高级工具" })).toHaveAttribute(
      "href",
      "/admin/content",
    );
    expect(screen.queryByRole("link", { name: "高级配置" })).not.toBeInTheDocument();
    expect(within(nav).getByRole("link", { name: "搭配库" })).toHaveAttribute(
      "href",
      "/admin/library",
    );
    expect(within(nav).getByRole("link", { name: "图库" })).toHaveAttribute(
      "href",
      "/admin/library?tab=images",
    );
    expect(screen.getByRole("link", { name: "安全设置与审计" })).toHaveAttribute(
      "href",
      "/admin/security",
    );
    expect(screen.getByRole("link", { name: "紧急控制" })).toHaveAttribute(
      "href",
      "/admin/emergency",
    );
    fireEvent.click(screen.getByRole("button", { name: "退出当前会话" }));

    await waitFor(() => expect(logout).toHaveBeenCalledWith(session.csrfToken));
    expect(screen.queryByRole("button", { name: "退出当前会话" })).not.toBeInTheDocument();
  });

  it("renders the desktop sidebar variant with the active calendar destination", async () => {
    navigation.pathname = "/admin/calendar/2026-08-07";
    vi.spyOn(adminApi, "getSession").mockResolvedValue(
      apiSuccess({
        absoluteExpiresAt: new Date(Date.now() + 12 * 60 * 60 * 1_000).toISOString(),
        credentialRevision: 3,
        csrfToken: "csrf-token-that-is-longer-than-thirty-two-characters",
        idleExpiresAt: new Date(Date.now() + 30 * 60 * 1_000).toISOString(),
        issuedAt: new Date().toISOString(),
        username: "maintainer",
      }),
    );

    render(
      <AdminSessionProvider>
        <AdminNavigation variant="sidebar" />
      </AdminSessionProvider>,
    );

    const calendarLink = screen.getByRole("link", { name: "日历" });
    expect(calendarLink).toHaveAttribute("aria-current", "page");
    expect(calendarLink.querySelector("svg")).toBeInTheDocument();
    expect(await screen.findByText("maintainer")).toBeInTheDocument();
  });

  it.each([null, "templates", "images"])(
    "marks one library destination active for tab %s",
    (tab) => {
      navigation.pathname = "/admin/library";
      navigation.tab = tab;
      vi.spyOn(adminApi, "getSession").mockReturnValue(new Promise(() => {}));
      render(
        <AdminSessionProvider>
          <AdminNavigation variant="sidebar" />
        </AdminSessionProvider>,
      );
      const active = screen.getByRole("navigation").querySelectorAll('a[aria-current="page"]');
      expect(active).toHaveLength(1);
      expect(active[0]).toHaveTextContent(tab === "images" ? "图库" : "搭配库");
    },
  );

  it("marks the data report destination active", async () => {
    navigation.pathname = "/admin/analytics";
    vi.spyOn(adminApi, "getSession").mockResolvedValue(
      apiSuccess({
        absoluteExpiresAt: new Date(Date.now() + 12 * 60 * 60 * 1_000).toISOString(),
        credentialRevision: 3,
        csrfToken: "csrf-token-that-is-longer-than-thirty-two-characters",
        idleExpiresAt: new Date(Date.now() + 30 * 60 * 1_000).toISOString(),
        issuedAt: new Date().toISOString(),
        username: "maintainer",
      }),
    );

    render(
      <AdminSessionProvider>
        <AdminNavigation variant="sidebar" />
      </AdminSessionProvider>,
    );

    expect(screen.getByRole("link", { name: "数据" })).toHaveAttribute("aria-current", "page");
  });

  it("keeps the login page free of the authenticated desktop sidebar", async () => {
    navigation.pathname = "/admin/login";
    const getSession = vi.spyOn(adminApi, "getSession").mockResolvedValue(
      apiSuccess({
        absoluteExpiresAt: new Date(Date.now() + 12 * 60 * 60 * 1_000).toISOString(),
        credentialRevision: 3,
        csrfToken: "csrf-token-that-is-longer-than-thirty-two-characters",
        idleExpiresAt: new Date(Date.now() + 30 * 60 * 1_000).toISOString(),
        issuedAt: new Date().toISOString(),
        username: "maintainer",
      }),
    );

    render(
      <AdminSessionProvider>
        <AdminNavigation variant="header" />
        <AdminSidebar />
      </AdminSessionProvider>,
    );

    await waitFor(() => expect(getSession).toHaveBeenCalledOnce());
    expect(screen.queryByRole("navigation", { name: "后台顶部导航" })).not.toBeInTheDocument();
    expect(screen.queryByRole("complementary", { name: "后台侧栏" })).not.toBeInTheDocument();
  });
});
