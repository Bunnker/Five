"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import { adminApi, describeAdminApiError } from "./admin-api";
import { useAdminSession } from "./admin-session-context";
import {
  adminPrimaryDestinations as primaryLinks,
  adminAdvancedDestinations,
  isAdminDestinationActive,
} from "./admin-destinations";

type LogoutState = { kind: "error"; message: string } | { kind: "idle" } | { kind: "submitting" };

type NavigationVariant = "header" | "sidebar";

function NavigationIcon({ name }: { name: (typeof primaryLinks)[number]["icon"] | "more" }) {
  if (name === "users")
    return (
      <svg aria-hidden="true" viewBox="0 0 24 24">
        <circle cx="10" cy="8" r="3" />
        <path d="M4 21v-3a6 6 0 0 1 12 0v3M17 5a3 3 0 0 1 0 6m2 3a5 5 0 0 1 2 4v3" />
      </svg>
    );
  if (name === "outfits") {
    return (
      <svg aria-hidden="true" viewBox="0 0 24 24">
        <path d="m4 8 8-4 8 4-8 4-8-4Zm0 4 8 4 8-4M4 16l8 4 8-4" />
      </svg>
    );
  }
  if (name === "images") {
    return (
      <svg aria-hidden="true" viewBox="0 0 24 24">
        <rect x="3" y="4" width="18" height="16" rx="2" />
        <circle cx="8" cy="9" r="1.5" />
        <path d="m3 17 5-5 4 4 4-6 5 7" />
      </svg>
    );
  }
  if (name === "analytics") {
    return (
      <svg aria-hidden="true" viewBox="0 0 24 24">
        <path d="M4 19h16M6 16v-5m6 5V6m6 10V9" />
      </svg>
    );
  }
  if (name === "calendar") {
    return (
      <svg aria-hidden="true" viewBox="0 0 24 24">
        <path d="M6 3v3m12-3v3M4 9h16M5 5h14a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1Z" />
      </svg>
    );
  }
  if (name === "issues") {
    return (
      <svg aria-hidden="true" viewBox="0 0 24 24">
        <path d="m12 4 8 15H4L12 4Zm0 5v4m0 3v1" />
      </svg>
    );
  }
  if (name === "more") {
    return (
      <svg aria-hidden="true" viewBox="0 0 24 24">
        <circle cx="12" cy="12" r="9" />
        <path d="M8 12h.01M12 12h.01M16 12h.01" />
      </svg>
    );
  }
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24">
      <path d="M5 6h14v14H5V6Zm3-3v5m8-5v5M8 11h3m2 0h3m-8 4h3m2 0h3" />
    </svg>
  );
}

export function AdminNavigation({
  variant = "header",
  onNavigate,
}: {
  variant?: NavigationVariant;
  onNavigate?: () => void;
}) {
  const { clearSession, state } = useAdminSession();
  const pathname = usePathname();
  const tab = useSearchParams().get("tab");
  const [logoutState, setLogoutState] = useState<LogoutState>({ kind: "idle" });
  const moreMenu = useRef<HTMLDetailsElement>(null);

  useEffect(() => {
    if (moreMenu.current) moreMenu.current.open = false;
  }, [pathname, tab]);

  async function logoutCurrent(): Promise<void> {
    if (state.kind !== "authenticated" || logoutState.kind === "submitting") return;
    setLogoutState({ kind: "submitting" });
    const result = await adminApi.logout(state.session.csrfToken);
    if (result.ok || result.error.status === 401) {
      clearSession();
      return;
    }
    setLogoutState({
      kind: "error",
      message: describeAdminApiError(result.error, true),
    });
  }

  if (pathname === "/admin/login") return null;

  return (
    <nav
      className={`admin-primary-nav admin-primary-nav--${variant}`}
      aria-label={variant === "header" ? "后台顶部导航" : "后台侧边导航"}
      onClick={(event) => {
        if (event.target instanceof Element && event.target.closest("a")) onNavigate?.();
      }}
    >
      <div className="admin-primary-nav__items">
        {primaryLinks.map((link) => (
          <Link
            aria-current={isAdminDestinationActive(pathname, tab, link.href) ? "page" : undefined}
            className="admin-primary-nav__link"
            href={link.href}
            key={link.href}
          >
            <span className="admin-primary-nav__icon">
              <NavigationIcon name={link.icon} />
            </span>
            <span>{link.label}</span>
          </Link>
        ))}
      </div>
      <details className="admin-more-nav" ref={moreMenu}>
        <summary>
          <span className="admin-primary-nav__icon">
            <NavigationIcon name="more" />
          </span>
          <span>更多</span>
        </summary>
        <div
          onClick={(event) => {
            if (event.target instanceof Element && event.target.closest("a") && moreMenu.current)
              moreMenu.current.open = false;
          }}
        >
          {adminAdvancedDestinations.map((item) => (
            <Link key={item.href} href={item.href}>
              {item.label}
            </Link>
          ))}
          {state.kind === "authenticated" ? (
            <>
              <span className="admin-more-nav__account">当前账号：{state.session.username}</span>
              <button
                className="admin-more-nav__action"
                disabled={logoutState.kind === "submitting"}
                onClick={() => void logoutCurrent()}
                type="button"
              >
                {logoutState.kind === "submitting" ? "正在退出…" : "退出当前会话"}
              </button>
            </>
          ) : null}
          {logoutState.kind === "error" ? (
            <span className="admin-more-nav__error" role="alert">
              {logoutState.message}
            </span>
          ) : null}
        </div>
      </details>
      {variant === "sidebar" && state.kind === "authenticated" ? (
        <div className="admin-sidebar-operator">
          <span aria-hidden="true">{state.session.username.slice(0, 1).toUpperCase()}</span>
          <small>{state.session.username}</small>
        </div>
      ) : null}
    </nav>
  );
}
