import { env, APP_VERSION } from "@/server/env";
import { systemHealth, overallStatus } from "@/server/services/health";
import { requireAdminPage } from "@/web/actor";

export const metadata = { title: "System" };

export default async function SystemPage({
  searchParams,
}: {
  searchParams: Promise<{ deep?: string }>;
}) {
  const admin = await requireAdminPage();
  const deep = (await searchParams).deep === "1";
  const checks = await systemHealth(admin, { deep });
  const overall = overallStatus(checks);
  return (
    <div className="adm-narrow">
      <div className="adm-page-head">
        <div>
          <h1>System</h1>
          <p className="adm-meta">
            {overall === "ok"
              ? "Everything is working."
              : overall === "warning"
                ? "Working, with something to look at."
                : "Something needs fixing."}{" "}
            · GalleryKit {APP_VERSION}
          </p>
        </div>
        <div className="adm-actions">
          <a className="btn" href="/admin/system?deep=1">
            Run full check
          </a>
        </div>
      </div>
      <section className="panel">
        <div className="health-list">
          {checks.map((c) => (
            <div key={c.id} className="health-item">
              <span className="adm-dot" data-status={c.status} aria-hidden="true" />
              <strong>
                {c.label}
                <span className="sr-only"> — {c.status}</span>
              </strong>
              <div>
                <div>{c.detail}</div>
                {c.fix && <div className="muted">{c.fix}</div>}
              </div>
            </div>
          ))}
        </div>
      </section>
      <section className="panel">
        <h2>Installation</h2>
        <p className="panel-desc">For whoever looks after this server.</p>
        <dl className="stack" style={{ margin: 0 }}>
          <div>
            <dt className="muted">Address</dt>
            <dd style={{ margin: 0 }} className="mono">
              {env().APP_URL}
            </dd>
          </div>
          <div>
            <dt className="muted">Background jobs</dt>
            <dd style={{ margin: 0 }}>
              {env().JOB_RUNNER_MODE === "worker"
                ? "Worker process (pnpm worker)"
                : env().JOB_RUNNER_MODE === "embedded"
                  ? "Inside the web server"
                  : "Scheduled tick (/api/jobs/tick)"}
            </dd>
          </div>
          <div>
            <dt className="muted">Storage</dt>
            <dd style={{ margin: 0 }}>
              {env().STORAGE_DRIVER === "s3"
                ? `S3-compatible · ${env().S3_BUCKET}`
                : "Local disk (development)"}
            </dd>
          </div>
        </dl>
      </section>
    </div>
  );
}
