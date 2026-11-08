export const adminPrimaryDestinations = [
  { href: "/admin", icon: "today", label: "今日" },
  { href: "/admin/calendar", icon: "calendar", label: "日历" },
  { href: "/admin/library", icon: "outfits", label: "搭配库" },
  { href: "/admin/library?tab=images", icon: "images", label: "图库" },
  { href: "/admin/users", icon: "users", label: "用户" },
  { href: "/admin/analytics", icon: "analytics", label: "数据" },
  { href: "/admin/issues", icon: "issues", label: "异常" },
] as const;

export const adminAdvancedDestinations = [
  { href: "/admin/content", label: "内容版本与高级工具" },
  { href: "/admin/security", label: "安全设置与审计" },
  { href: "/admin/emergency", label: "紧急控制" },
] as const;

export function isAdminDestinationActive(pathname: string, tab: string | null, href: string) {
  if (href.startsWith("/admin/library")) {
    return pathname === "/admin/library" && (tab === "images") === href.includes("tab=images");
  }
  return href === "/admin" ? pathname === href : pathname.startsWith(href);
}

export function adminLocationLabel(pathname: string, tab: string | null) {
  if (pathname === "/admin/login") return "后台登录";
  if (pathname.startsWith("/admin/calendar/")) return "日期工作台";
  if (pathname.startsWith("/admin/content/drafts/")) return "内容草稿";
  if (pathname.startsWith("/admin/content/versions/")) return "内容版本";
  return (
    [...adminPrimaryDestinations, ...adminAdvancedDestinations].find((item) =>
      isAdminDestinationActive(pathname, tab, item.href),
    )?.label ?? "内容管理"
  );
}
