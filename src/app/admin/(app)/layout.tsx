import Link from "next/link";
import type { ReactNode } from "react";
import "@/ui/admin/admin.css";
import { env } from "@/server/env";
import { quickStatus } from "@/server/services/health";
import { enabledModules, getSettings } from "@/server/settings";
import { AdminNav } from "@/ui/admin/nav";
import { requireAdminPage } from "@/web/actor";
import { logoutAction } from "../(auth)/actions";

export default async function AdminLayout({ children }: { children: ReactNode }) {
  const admin = await requireAdminPage();
  const [settings, modules, status] = await Promise.all([
    getSettings(),
    enabledModules(),
    quickStatus(admin),
  ]);
  const links = [
    { href: "/admin", label: "Galleries" },
    { href: "/admin/clients", label: "Clients" },
    ...(modules.commerce ? [{ href: "/admin/orders", label: "Orders" }] : []),
    { href: "/admin/settings", label: "Settings" },
  ];
  return (
    <div className="adm">
      <a className="skip-link" href="#main">
        Skip to content
      </a>
      {env().DEMO_MODE && (
        <div className="banner" data-tone="warning" style={{ margin: 0, borderRadius: 0 }}>
          Demo mode: you can look around, but changes aren&apos;t saved.
        </div>
      )}
      <header className="adm-header">
        <Link className="adm-brand" href="/admin">
          {settings.studioName}
        </Link>
        <AdminNav links={links} />
        <div className="adm-header-end">
          <Link className="adm-status" href="/admin/system" title="System status">
            <span className="adm-dot" data-status={status.status} aria-hidden="true" />
            <span>{status.label}</span>
          </Link>
          <form action={logoutAction}>
            <button className="btn btn-quiet btn-sm" type="submit">
              Sign out
            </button>
          </form>
        </div>
      </header>
      <main id="main" className="adm-main">
        {children}
      </main>
    </div>
  );
}
