import type { Metadata } from "next";
import type { ReactNode } from "react";

import { AdminSessionProvider } from "./admin-session-context";
import { AdminShell } from "./admin-shell";

export const metadata: Metadata = {
  robots: { follow: false, index: false },
  title: "Five 内容管理",
};

export default function AdminLayout({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <AdminSessionProvider>
      <AdminShell>{children}</AdminShell>
    </AdminSessionProvider>
  );
}
