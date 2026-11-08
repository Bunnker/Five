"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { adminLocationLabel } from "./admin-destinations";
import { AdminSidebar } from "./admin-sidebar";
import { useAdminSession } from "./admin-session-context";
import "./admin-shell.css";

function LocationLabel() {
  const pathname = usePathname();
  const query = useSearchParams();
  return <span>{adminLocationLabel(pathname, query.get("tab"))}</span>;
}

export function AdminShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const { state } = useAdminSession();
  const showNavigation = pathname !== "/admin/login" && state.kind !== "unauthenticated";
  const [open, setOpen] = useState(false);
  const panel = useRef<HTMLElement>(null);
  const opener = useRef<HTMLButtonElement>(null);
  const restoreFocus = useRef(true);
  const closeMenu = useCallback(() => {
    restoreFocus.current = true;
    setOpen(false);
  }, []);
  const navigate = useCallback(() => {
    restoreFocus.current = false;
    setOpen(false);
  }, []);

  useEffect(() => {
    setOpen(false);
  }, [pathname, showNavigation]);
  useEffect(() => {
    if (!open) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const controls = () =>
      [...(panel.current?.querySelectorAll<HTMLElement>("a[href],button,summary") ?? [])].filter(
        (node) => !node.hasAttribute("disabled") && node.getClientRects().length > 0,
      );
    panel.current?.querySelector<HTMLButtonElement>(".admin-menu-close")?.focus();
    function keydown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopImmediatePropagation();
        closeMenu();
        return;
      }
      if (event.key !== "Tab") return;
      const nodes = controls();
      const first = nodes[0],
        last = nodes.at(-1);
      if (!first || !last) return;
      if (!panel.current?.contains(document.activeElement)) {
        event.preventDefault();
        (event.shiftKey ? last : first).focus();
      } else if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }
    const desktop = window.matchMedia("(min-width: 901px)");
    const resize = () => {
      if (desktop.matches) closeMenu();
    };
    desktop.addEventListener("change", resize);
    window.addEventListener("keydown", keydown, true);
    return () => {
      document.body.style.overflow = previousOverflow;
      desktop.removeEventListener("change", resize);
      window.removeEventListener("keydown", keydown, true);
      if (restoreFocus.current) opener.current?.focus({ preventScroll: true });
    };
  }, [open, closeMenu]);

  return (
    <div
      className="admin-root admin-root--operations-v2 admin-root--ojo"
      data-navigation={showNavigation}
    >
      <div className="admin-frame">
        <header className="admin-masthead" inert={open}>
          {showNavigation ? (
            <button
              ref={opener}
              type="button"
              className="admin-menu-open"
              aria-label="打开后台导航"
              aria-controls="admin-menu-panel"
              aria-expanded={open}
              onClick={() => {
                restoreFocus.current = true;
                setOpen(true);
              }}
            >
              <svg aria-hidden="true" viewBox="0 0 24 24">
                <path d="M4 6h16M4 12h16M4 18h16" />
              </svg>
            </button>
          ) : (
            <Link href="/admin" className="admin-shell-login-brand">
              Five 内容管理
            </Link>
          )}
          <div className="admin-location">
            <span>Five 后台</span>
            <span aria-hidden="true">/</span>
            <Suspense fallback={<span>内容管理</span>}>
              <LocationLabel />
            </Suspense>
          </div>
          <Link className="admin-public-link" href="/">
            查看公开页面
          </Link>
        </header>
        <div className="admin-workbench-shell">
          {showNavigation ? (
            <AdminSidebar open={open} onClose={closeMenu} onNavigate={navigate} panelRef={panel} />
          ) : null}
          <main className="admin-main" inert={open}>
            {children}
          </main>
        </div>
        <footer className="admin-footer" inert={open}>
          <span>Five · 单人内容管理</span>
        </footer>
      </div>
      {open ? (
        <button
          className="admin-menu-backdrop"
          type="button"
          onClick={closeMenu}
          tabIndex={-1}
          aria-label="关闭导航遮罩"
        />
      ) : null}
    </div>
  );
}
