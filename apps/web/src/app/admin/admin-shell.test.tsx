import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { AdminShell } from "./admin-shell";
import { AdminSessionProvider } from "./admin-session-context";
import { adminApi } from "./admin-api";

const location = vi.hoisted(() => ({ pathname: "/admin/calendar" }));
vi.mock("next/navigation", () => ({
  usePathname: () => location.pathname,
  useSearchParams: () => new URLSearchParams(),
}));
afterEach(() => {
  location.pathname = "/admin/calendar";
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function mount() {
  vi.stubGlobal("matchMedia", () => ({
    matches: false,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
  vi.spyOn(adminApi, "getSession").mockResolvedValue({
    ok: true,
    response: new Response(null),
    data: {
      username: "operator",
      credentialRevision: 1,
      csrfToken: "test-csrf",
      issuedAt: new Date().toISOString(),
      idleExpiresAt: new Date(Date.now() + 1800000).toISOString(),
      absoluteExpiresAt: new Date(Date.now() + 43200000).toISOString(),
    },
  });
  return render(
    <AdminSessionProvider>
      <AdminShell>
        <h1>真实页面内容</h1>
      </AdminShell>
    </AdminSessionProvider>,
  );
}

it("opens navigation with a dialog, protects background content, and restores focus on Escape", async () => {
  mount();
  await screen.findByText("operator");
  const trigger = screen.getByRole("button", { name: "打开后台导航" });
  fireEvent.click(trigger);
  expect(screen.getByRole("dialog", { name: "后台导航" })).toBeInTheDocument();
  expect(trigger).toHaveAttribute("aria-expanded", "true");
  expect(document.querySelector("main")).toHaveAttribute("inert");
  expect(screen.getByRole("button", { name: "收起导航" })).toHaveFocus();
  fireEvent.keyDown(window, { key: "Escape" });
  await waitFor(() => expect(trigger).toHaveAttribute("aria-expanded", "false"));
  expect(trigger).toHaveFocus();
  expect(document.querySelector("main")).not.toHaveAttribute("inert");
});

it("keeps login free of navigation controls while preserving its content", () => {
  location.pathname = "/admin/login";
  mount();
  expect(screen.queryByRole("button", { name: "打开后台导航" })).not.toBeInTheDocument();
  expect(screen.queryByRole("navigation")).not.toBeInTheDocument();
  expect(screen.getByRole("heading", { name: "真实页面内容" })).toBeInTheDocument();
});
