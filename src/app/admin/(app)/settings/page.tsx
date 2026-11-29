import { emailConfigured } from "@/integrations/email";
import { listAdmins } from "@/server/services/auth";
import { twoFactorStatus } from "@/server/services/two-factor";
import { TwoFactorPanel } from "@/ui/admin/two-factor";
import { enabledModules, getSettings, stripeConfigured } from "@/server/settings";
import { FONT_PAIRINGS, THEMES, THEME_IDS } from "@/shared/themes";
import { AdminList, InviteForm } from "@/ui/admin/settings-forms";
import { ActionForm, Field, FormMessage, SubmitButton } from "@/ui/forms";
import { requireAdminPage } from "@/web/actor";
import {
  brandAssetAction,
  brandingAction,
  changePasswordAction,
  modulesAction,
  watermarkAction,
} from "../actions";

export const metadata = { title: "Settings" };

export default async function SettingsPage() {
  const admin = await requireAdminPage();
  const [s, modules, admins, twoStep] = await Promise.all([
    getSettings(),
    enabledModules(),
    listAdmins(admin),
    twoFactorStatus(admin),
  ]);
  const isOwner = admin.role === "owner";
  return (
    <div className="adm-narrow">
      <div className="adm-page-head">
        <h1>Settings</h1>
      </div>

      <section className="panel" aria-labelledby="brand-h">
        <h2 id="brand-h">Your brand</h2>
        <p className="panel-desc">
          Clients see your name, logo and colors — never GalleryKit&apos;s.
        </p>
        <ActionForm action={brandingAction}>
          <FormMessage />
          <Field name="studioName" label="Studio name" defaultValue={s.studioName} required />
          <div className="grid-2">
            <Field
              name="websiteUrl"
              label="Your website"
              type="url"
              defaultValue={s.websiteUrl}
              placeholder="https://example.com"
              hint="Shown as a link back on every gallery."
            />
            <Field
              name="websiteLinkLabel"
              label="Link text"
              defaultValue={s.websiteLinkLabel}
              placeholder="Back to example.com"
            />
          </div>
          <Field
            name="contactEmail"
            label="Email for notifications"
            type="email"
            defaultValue={s.contactEmail}
            hint="Where we tell you when a client sends their picks."
          />
          <div className="grid-2">
            <Field
              name="defaultTheme"
              label="Look for new galleries"
              defaultValue={s.defaultTheme}
              options={THEME_IDS.map((id) => ({ value: id, label: THEMES[id].name }))}
            />
            <Field
              name="fontPairing"
              label="Typography"
              defaultValue={s.brandTokens.fontPairing ?? ""}
              options={[
                { value: "", label: "Theme default" },
                ...Object.entries(FONT_PAIRINGS).map(([value, f]) => ({ value, label: f.label })),
              ]}
            />
          </div>
          <div className="grid-2">
            <Field
              name="accent"
              label="Button color"
              defaultValue={s.brandTokens.accent ?? ""}
              placeholder="#2F4F3A"
              hint="Must be dark enough for white text."
            />
            <Field
              name="defaultDownloadPolicy"
              label="Downloads for new galleries"
              defaultValue={s.defaultDownloadPolicy}
              options={[
                { value: "none", label: "No downloads" },
                { value: "web", label: "Web size" },
                { value: "original", label: "Full resolution" },
              ]}
            />
          </div>
          <label className="check">
            <input type="checkbox" name="showCredit" defaultChecked={s.showCredit} /> Show a small
            “Made with GalleryKit” credit
          </label>
          <SubmitButton variant="secondary">Save</SubmitButton>
        </ActionForm>
      </section>

      <section className="panel" aria-labelledby="logo-h">
        <h2 id="logo-h">Logo and icon</h2>
        <p className="panel-desc">PNG with a transparent background works best.</p>
        <div className="grid-2">
          <ActionForm action={brandAssetAction.bind(null, "logo")}>
            <FormMessage />
            {s.logoAssetId && (
              <img
                src={`/brand/${s.logoAssetId}`}
                alt="Current logo"
                style={{ maxHeight: 48, width: "auto" }}
              />
            )}
            <div className="field">
              <label htmlFor="logo-file">Logo</label>
              <input
                id="logo-file"
                type="file"
                name="file"
                accept="image/png,image/jpeg,image/webp"
              />
            </div>
            <div className="row">
              <SubmitButton variant="secondary">Upload logo</SubmitButton>
            </div>
          </ActionForm>
          <ActionForm action={brandAssetAction.bind(null, "favicon")}>
            <FormMessage />
            {s.faviconAssetId && (
              <img
                src={`/brand/${s.faviconAssetId}`}
                alt="Current icon"
                style={{ width: 32, height: 32 }}
              />
            )}
            <div className="field">
              <label htmlFor="fav-file">Browser tab icon</label>
              <input
                id="fav-file"
                type="file"
                name="file"
                accept="image/png,image/jpeg,image/webp"
              />
            </div>
            <SubmitButton variant="secondary">Upload icon</SubmitButton>
          </ActionForm>
        </div>
      </section>

      <section className="panel" aria-labelledby="wm-h">
        <h2 id="wm-h">Watermark</h2>
        <p className="panel-desc">
          Stamped on the previews clients see in galleries where you turn it on. Downloads you
          allow, and photos clients buy, stay clean.
        </p>
        <img
          src={`/admin/watermark-preview?v=${s.updatedAt.getTime()}`}
          alt="Example photo with your watermark"
          style={{
            width: "100%",
            maxWidth: 450,
            marginBottom: "var(--space-4)",
            background: "var(--color-photo-matte)",
          }}
        />
        <ActionForm action={watermarkAction}>
          <FormMessage />
          <Field
            name="text"
            label="Text"
            defaultValue={s.watermark.text}
            placeholder={s.studioName}
            hint="Leave empty to use your studio name."
            maxLength={60}
          />
          <label className="check">
            <input
              type="checkbox"
              name="useLogo"
              defaultChecked={s.watermark.useLogo}
              disabled={!s.logoAssetId}
            />{" "}
            Use my logo instead of text
            {!s.logoAssetId && <span className="muted"> (upload a logo first)</span>}
          </label>
          <div className="grid-2">
            <Field
              name="position"
              label="Placement"
              defaultValue={s.watermark.position}
              options={[
                { value: "tiled", label: "Repeated across the photo (hardest to crop out)" },
                { value: "center", label: "Once, in the middle" },
                { value: "corner", label: "Small, bottom-right corner" },
              ]}
            />
            <Field
              name="opacity"
              label="Strength"
              defaultValue={String(s.watermark.opacity)}
              options={[
                { value: "0.2", label: "Subtle" },
                { value: "0.35", label: "Medium" },
                { value: "0.55", label: "Strong" },
              ]}
            />
          </div>
          <SubmitButton variant="secondary">Save watermark</SubmitButton>
        </ActionForm>
      </section>

      <section className="panel" aria-labelledby="sell-h">
        <h2 id="sell-h">Selling</h2>
        <p className="panel-desc">
          {stripeConfigured()
            ? "Let clients buy downloads with Stripe. Money goes straight to your Stripe account."
            : "To sell downloads, whoever installed GalleryKit adds your Stripe keys (STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET)."}
        </p>
        {isOwner ? (
          <ActionForm action={modulesAction}>
            <FormMessage />
            <label className="check">
              <input
                type="checkbox"
                name="commerce"
                defaultChecked={modules.commerce}
                disabled={!stripeConfigured()}
              />{" "}
              Turn on selling
            </label>
            <Field
              name="currency"
              label="Currency"
              defaultValue={s.currency}
              options={[
                "usd",
                "eur",
                "gbp",
                "cad",
                "aud",
                "nzd",
                "chf",
                "sek",
                "nok",
                "dkk",
                "jpy",
                "mxn",
                "brl",
              ].map((c) => ({ value: c, label: c.toUpperCase() }))}
            />
            <SubmitButton variant="secondary">Save</SubmitButton>
          </ActionForm>
        ) : (
          <p className="muted">Only the studio owner can change this.</p>
        )}
      </section>

      <section className="panel" aria-labelledby="team-h">
        <h2 id="team-h">People with access</h2>
        <p className="panel-desc">
          Assistants can manage galleries. Only the owner manages people and selling.
        </p>
        <AdminList
          users={admins.users}
          invites={admins.invites}
          isOwner={isOwner}
          selfId={admin.userId}
        />
        {isOwner && <InviteForm emailEnabled={emailConfigured()} />}
      </section>

      <section className="panel" aria-labelledby="2fa-h">
        <h2 id="2fa-h">Two-step sign-in</h2>
        <p className="panel-desc">A code from your phone, in addition to your password.</p>
        <TwoFactorPanel enabled={twoStep.enabled} recoveryCodesLeft={twoStep.recoveryCodesLeft} />
      </section>

      <section className="panel" aria-labelledby="pw-h">
        <h2 id="pw-h">Your password</h2>
        <ActionForm action={changePasswordAction} resetOnSuccess>
          <FormMessage />
          <Field
            name="current"
            label="Current password"
            type="password"
            autoComplete="current-password"
            required
          />
          <Field
            name="next"
            label="New password"
            type="password"
            autoComplete="new-password"
            hint="At least 10 characters."
            required
          />
          <SubmitButton variant="secondary">Change password</SubmitButton>
        </ActionForm>
      </section>
    </div>
  );
}
