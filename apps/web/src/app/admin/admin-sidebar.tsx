"use client";

import { usePathname } from "next/navigation";
import Link from "next/link";
import { Suspense, type Ref } from "react";

import { AdminNavigation } from "./admin-navigation";
import { useAdminSession } from "./admin-session-context";

export function AdminSidebar({
  open = false,
  onClose,
  onNavigate,
  panelRef,
}: {
  open?: boolean;
  onClose?: () => void;
  onNavigate?: () => void;
  panelRef?: Ref<HTMLElement>;
}) {
  const pathname = usePathname();
  const { state } = useAdminSession();

  if (pathname === "/admin/login" || state.kind === "unauthenticated") return null;

  return (
    <aside
      className="admin-sidebar"
      aria-label={open ? "后台导航" : "后台侧栏"}
      id="admin-menu-panel"
      data-open={open}
      role={open ? "dialog" : undefined}
      aria-modal={open ? true : undefined}
      ref={panelRef}
    >
      <div className="admin-sidebar-heading">
        <Link
          className="admin-shell-brand"
          href="/admin"
          onClick={onNavigate}
          aria-label="Five 后台控制台"
        >
          <span aria-hidden="true">五</span>
          <span>
            <strong>Five 运营后台</strong>
            <small>日常内容与穿搭管理</small>
          </span>
        </Link>
        {onClose ? (
          <button
            className="admin-menu-close"
            type="button"
            onClick={onClose}
            aria-label="收起导航"
          >
            ×
          </button>
        ) : null}
      </div>
      <Suspense fallback={null}>
        <AdminNavigation variant="sidebar" onNavigate={onNavigate} />
      </Suspense>
    </aside>
  );
}
