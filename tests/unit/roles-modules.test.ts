import { beforeAll, describe, expect, it } from "vitest";
import { inviteAdmin, setAdminDisabled } from "@/server/services/auth";
import { createProduct, listOrders } from "@/server/services/commerce";
import { createGallery, deleteGallery } from "@/server/services/galleries";
import { updateBranding, updateModules } from "@/server/services/studio";
import type { Actor } from "@/server/policy";
import { makeAdmin, makeOwner } from "../support/factories";

type Admin = Extract<Actor, { kind: "admin" }>;
let owner: Admin;
let assistant: Admin;

beforeAll(async () => {
  owner = await makeOwner();
  assistant = await makeAdmin(owner);
});

describe("owner-only actions", () => {
  it("assistants manage galleries and branding", async () => {
    const g = await createGallery(assistant, { title: "Assistant's gallery" });
    await deleteGallery(assistant, g.id);
    await expect(
      updateBranding(assistant, {
        studioName: "Lumen",
        defaultTheme: "plain",
        defaultDownloadPolicy: "web",
      }),
    ).resolves.toBeUndefined();
  });

  it("assistants can't manage people or selling", async () => {
    await expect(
      inviteAdmin(assistant, { email: "x@example.com", role: "admin" }),
    ).rejects.toMatchObject({ code: "forbidden" });
    await expect(setAdminDisabled(assistant, owner.userId, true)).rejects.toMatchObject({
      code: "forbidden",
    });
    await expect(updateModules(assistant, { commerce: false })).rejects.toMatchObject({
      code: "forbidden",
    });
  });

  it("the owner can't disable their own account", async () => {
    await expect(setAdminDisabled(owner, owner.userId, true)).rejects.toMatchObject({
      code: "validation",
    });
  });
});

describe("module enforcement in services", () => {
  it("commerce services refuse while selling is off, even for the owner", async () => {
    await expect(listOrders(owner)).rejects.toMatchObject({ code: "module_disabled" });
    await expect(
      createProduct(owner, { name: "X", kind: "photo_download", quality: "web", price: 5 }),
    ).rejects.toMatchObject({
      code: "module_disabled",
    });
  });
});
