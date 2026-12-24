import { afterAll, describe, expect, it } from "vitest";
import { averages, readResponse, type Answers } from "@/lib/microsoft/forms";
import { graphId, remoteName, siteAddress } from "@/lib/microsoft/graph";
import { MicrosoftError, readIdToken, signInProblem, startSignIn } from "@/lib/microsoft/oauth";
import { actAs, actAsOwner, addUser, inTransaction, refused, sql } from "./db";

afterAll(() => sql.end());

const app = {
  tenantId: "11111111-1111-4111-8111-111111111111",
  clientId: "22222222-2222-4222-8222-222222222222",
  clientSecret: "never-in-a-url",
  siteAccess: "selected" as const,
};

describe("Microsoft sign-in", () => {
  process.env.APP_URL ??= "http://localhost:3000";
  it("asks for the smallest permissions and never puts a secret in the address", () => {
    const user = "44444444-4444-4444-8444-444444444444";
    const { url, saved } = startSignIn(app, "sharepoint", user);
    const q = new URL(url).searchParams;
    expect(q.get("scope")).toBe("openid profile offline_access Sites.Selected");
    expect(q.get("code_challenge_method")).toBe("S256");
    expect(url).not.toContain(app.clientSecret);
    expect(url).not.toContain(saved.verifier);
    const drive = new URL(startSignIn(app, "onedrive", user).url).searchParams;
    expect(drive.get("scope")).toBe("openid profile offline_access Files.ReadWrite");
    expect(drive.get("state")).not.toBe(q.get("state"));
  });

  it("refuses an account of another organization, app or sign-in", () => {
    const claims = {
      aud: app.clientId,
      tid: app.tenantId,
      oid: "o",
      nonce: "n",
      exp: Date.now() / 1000 + 60,
      preferred_username: "a@example.test",
    };
    const token = (over = {}) =>
      `x.${Buffer.from(JSON.stringify({ ...claims, ...over })).toString("base64url")}.x`;
    expect(readIdToken(token(), app, "n").label).toBe("a@example.test");
    for (const over of [{ aud: "x" }, { tid: "x" }, { nonce: "x" }, { exp: 1 }])
      expect(() => readIdToken(token(over), app, "n")).toThrow(MicrosoftError);
    expect(() => readIdToken("rubbish", app, "n")).toThrow(MicrosoftError);
  });

  it("knows which problems need a new sign-in", () => {
    expect(signInProblem("invalid_grant").signInAgain).toBe(true);
    expect(signInProblem("invalid_client").signInAgain).toBe(false);
    expect(signInProblem("invalid_client").message).toContain("client secret");
  });
});

describe("addresses and names sent to Microsoft", () => {
  it("accepts SharePoint sites only", () => {
    expect(siteAddress("https://Acme.sharepoint.com/sites/Training/Shared%20Documents/x")).toEqual({
      host: "acme.sharepoint.com",
      path: "/sites/Training",
    });
    expect(siteAddress("https://acme.sharepoint.com/")).toEqual({
      host: "acme.sharepoint.com",
      path: "",
    });
    for (const bad of [
      "http://acme.sharepoint.com/sites/T",
      "https://acme.sharepoint.com.evil.test/sites/T",
      "https://evil.test/?x=.sharepoint.com",
      "Training",
    ])
      expect(siteAddress(bad)).toBeNull();
  });

  it("refuses IDs that could change the address", () => {
    expect(graphId("b!Ab-_1")).toBe("b!Ab-_1");
    for (const bad of ["a/b", "..", "a?b", "a:b", "", null, "a b", "a%2Fb"])
      expect(() => graphId(bad)).toThrow(MicrosoftError);
  });

  it("makes names SharePoint accepts and keeps the file type", () => {
    expect(remoteName('Kafka: "Intro" 50%/Q1?.docx')).toBe("Kafka- -Intro- 50--Q1-.docx");
    expect(remoteName("~$x.pdf")).toBe("x.pdf");
    expect(remoteName("CTaDel Report Oct 2026.pptx")).toBe("CTaDel Report Oct 2026.pptx");
  });
});

describe("Forms responses", () => {
  const columns = {
    training: "T",
    admin: "A",
    material: "M",
    trainer: "R",
    overall: null,
    submitted: "S",
    comments: ["C", "D"],
  };

  it("keeps wording, and shows answers that are not scores instead of guessing", () => {
    const r = readResponse(
      {
        T: "  Kafka   Basics ",
        A: 5,
        M: "4.5",
        R: "Excellent",
        S: "2026-10-09T10:00:00Z",
        C: '<div class="x">Good labs.<br>More time!</div>',
        D: "",
        Email: "person@example.test",
      },
      columns,
    );
    expect(r.training).toBe("Kafka Basics");
    expect(r.answers).toEqual({
      admin: 5,
      material: 4.5,
      trainer: null,
      overall: null,
      comments: ["Good labs.\nMore time!"],
      unreadable: ["Trainer: Excellent"],
    });
    expect(JSON.stringify(r)).not.toContain("person@example.test");
    expect(readResponse({ A: 9, M: -1 }, columns).answers.unreadable).toEqual([
      "Administration: 9",
      "Material: -1",
    ]);
    expect(readResponse({ T: "a < b" }, columns).training).toBe("a < b");
  });

  it("averages only the answers that were given", () => {
    const a = (admin: number | null, material: number | null, trainer: number | null): Answers => ({
      admin,
      material,
      trainer,
      overall: null,
      comments: [],
      unreadable: [],
    });
    expect(averages([a(5, 4, 5), a(4, null, 5), a(4, 4, 5)])).toEqual({
      score_admin: 4.33,
      score_material: 4,
      score_trainer: 5,
      score_overall: 4.44,
    });
    expect(averages([a(5, null, 5)]).score_overall).toBeNull();
    expect(averages([{ ...a(1, 1, 1), overall: 4 }]).score_overall).toBe(4);
  });
});

describe("copies and access in the database", () => {
  it("queues a copy only when a folder is chosen, and never for a workbook that came from there", () =>
    inTransaction(async (tx) => {
      await tx`delete from file_copies`;
      await tx`delete from storage_locations`;
      const document = (kind: string) =>
        tx`insert into documents ${tx({ kind, file_name: "a.pdf", storage_path: crypto.randomUUID(), content_type: "x", size_bytes: 1, sha256: "x" })}`;
      const copies = async () =>
        (await tx`select purpose from file_copies order by purpose`).map((r) => r.purpose);
      await document("training_feedback");
      expect(await copies()).toEqual([]);
      for (const purpose of ["documents", "reports", "workbooks"])
        await tx`insert into storage_locations ${tx({ purpose, integration_key: "sharepoint", drive_id: "d", folder_id: "f", label: "x" })}`;
      await document("training_feedback");
      await document("monthly_excel");
      await document("vendor_quotation");
      expect(await copies()).toEqual(["documents", "reports"]);
      for (const origin of ["upload", "sharepoint"]) {
        const [v] = await tx`
          insert into workbook_versions (workbook_id, version_no, file_name, storage_path, sha256, size_bytes, status, origin)
          select id, 9000 + ${origin.length}, 'w.xlsx', ${crypto.randomUUID()}, 'x', 1, 'preview', ${origin}
          from master_workbooks where kind = 'ctadel_metrics' returning id`;
        await tx`update workbook_versions set status = 'applied' where id = ${v.id}`;
      }
      expect(await copies()).toEqual(["documents", "reports", "workbooks"]);
    }));

  it("lets nobody read a sign-in, and only managers choose folders", () =>
    inTransaction(async (tx) => {
      const boss = await addUser(tx, "super_admin");
      const admin = await addUser(tx, "admin");
      const row = {
        purpose: "reports",
        integration_key: "onedrive",
        drive_id: "d",
        folder_id: "f",
        label: "x",
      };
      await tx`delete from storage_locations`;
      for (const id of [boss, admin]) {
        await actAs(tx, id);
        await refused(tx, (t) => t`select ciphertext from integration_credentials`);
      }
      await refused(tx, (t) => t`insert into storage_locations ${t(row)}`);
      await refused(tx, (t) => t`update file_copies set status = 'saved'`);
      await actAs(tx, boss);
      await tx`insert into storage_locations ${tx(row)}`;
      await actAsOwner(tx);
      expect((await tx`select 1 from storage_locations`).length).toBe(1);
    }));
});
