import { createServer, type IncomingMessage } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { strToU8, zipSync } from "fflate";
import { providerAddress } from "@/lib/ai/address";
import { askForObject, readObject } from "@/lib/ai/client";
import { extractRequirement } from "@/lib/ai/extract-requirement";
import { canEncrypt, decrypt, encrypt } from "@/lib/crypto";
import { enquiryBody, type EmailRequirement } from "@/lib/enquiry-email";
import { isSimilar, keywords } from "@/lib/matching";
import { BLANK, requirementForm, toValues, type Extracted } from "@/lib/requirement";
import { readSource } from "@/lib/source-file";
import {
  buildVendorWorkbook,
  cleanWebsite,
  parseVendorWorkbook,
  splitList,
} from "@/lib/vendor-workbook";
import { vendorOptions } from "@/lib/vendor-suggestions";
import { importVendors } from "@/lib/vendors";
import { actAs, actAsOwner, addUser, inTransaction, refused, sql } from "./db";
import { docx, eml, msg, pdf, REQUIREMENT_TEXT } from "./fixtures";

afterAll(() => sql.end());

const extracted: Extracted = {
  account: "Example Account",
  course: "FDE",
  topics: ["Python", " "],
  trainer_profile: null,
  start_date: "2027-02-30",
  end_date: "2027-01-20",
  dates_text: "mid January",
  duration: "5 days",
  mode: null,
  location: null,
  participants: 20,
  lab_requirements: null,
  additional_instructions: null,
};

describe("requirement fields", () => {
  it("drops an impossible date instead of correcting it, and defaults the mode to virtual", () => {
    const v = toValues(extracted);
    expect(v).toMatchObject({
      start_date: "",
      end_date: "2027-01-20",
      mode: "Virtual",
      topics: "Python",
      trainer_profile: "",
    });
  });

  it("removes a location from a virtual training and keeps blanks blank", () => {
    const form = { ...BLANK, course: "Java", location: "Pune", intake_source: "manual" };
    expect(requirementForm.parse(form)).toMatchObject({
      location: null,
      participants: null,
      account: null,
      topics: [],
    });
    expect(requirementForm.parse({ ...form, mode: "In person" }).location).toBe("Pune");
  });

  it("refuses dates in the wrong order and a missing course", () => {
    const form = { ...BLANK, course: "Java", intake_source: "manual" };
    expect(
      requirementForm.safeParse({ ...form, start_date: "2027-01-05", end_date: "2027-01-04" })
        .success,
    ).toBe(false);
    expect(requirementForm.safeParse({ ...form, course: " " }).success).toBe(false);
    expect(requirementForm.safeParse({ ...form, participants: "20-25" }).success).toBe(false);
  });
});

describe("enquiry email", () => {
  const base: EmailRequirement = {
    course: "Java Full Stack",
    topics: [],
    trainer_profile: null,
    start_date: null,
    end_date: null,
    dates_text: null,
    duration: null,
    mode: "Virtual",
    location: "Pune",
    participants: null,
    lab_requirements: null,
    additional_instructions: null,
  };
  const options = { greeting: "Dear Asha,", sender: "Nia" };

  it("asks for everything in the brief and leaves out what is not known", () => {
    const body = enquiryBody(base, options);
    for (const ask of [
      "Profile of the proposed trainer",
      "Table of Contents (TOC)",
      "Commercials per hour",
      "Lab costs",
      "training duration",
    ])
      expect(body).toContain(ask);
    expect(body).toContain("Mode: Virtual");
    expect(body).not.toMatch(/Location|Pune|Participants|Tentative dates:|null|undefined/);
  });

  it("names the location only for in-person training", () => {
    expect(enquiryBody({ ...base, mode: "In person" }, options)).toContain("Location: Pune");
    expect(enquiryBody({ ...base, mode: "In person", location: null }, options)).not.toContain(
      "Location",
    );
  });

  it("mentions an earlier training only when there is one", () => {
    expect(enquiryBody(base, options)).not.toContain("earlier");
    expect(enquiryBody(base, { ...options, pastCourse: "Core Java" })).toContain(
      '"Core Java" with us earlier',
    );
  });
});

describe("vendor matching", () => {
  it("ignores filler words and keeps technical names", () => {
    expect([...keywords("Advanced C# and .NET Training for beginners")]).toEqual([
      "c#",
      ".net",
      "beginners",
    ]);
    expect(isSimilar("Java Full Stack", "Full Stack Java Bootcamp")).toBe(true);
    expect(isSimilar("Java Full Stack", "JavaScript Basics")).toBe(false);
    expect(isSimilar("Training", "Any Training")).toBe(false);
  });

  it("puts a vendor with similar work first and never shows a price nobody quoted", () =>
    inTransaction(async (tx) => {
      const [a] = await tx`insert into vendors (name) values ('Zz Unrelated') returning id`;
      const [b] =
        await tx`insert into vendors (name, specializations) values ('Zz Kafka People', ${["Kafka"]}) returning id`;
      const [none] = await tx`insert into vendors (name) values ('Zz No contact') returning id`;
      for (const v of [a, b])
        await tx`insert into vendor_contacts (vendor_id, name, email) values (${v.id}, 'C', 'c@example.test')`;
      await tx`insert into training_batches (course_title, vendor_id, status_key) values
        ('Kafka Streams', ${b.id}, 'completed'), ('Kafka Streams', ${b.id}, 'cancelled')`;
      const options = (
        await vendorOptions(tx, { course: "Kafka Streams Advanced", topics: [] })
      ).filter((v) => v.name.startsWith("Zz"));
      expect(options.map((o) => o.name)).toEqual(["Zz Kafka People", "Zz Unrelated"]);
      expect(options[0]).toMatchObject({
        similarDeliveries: 1,
        deliveries: 1,
        quote: null,
        trainerScore: null,
        evaluations: null,
      });
      expect(options[1]).toMatchObject({ score: 0, reasons: [] });
      expect(options.some((o) => o.id === none.id)).toBe(false);
    }));
});

describe("source files", () => {
  it("reads Word, PDF, Excel, email and text", async () => {
    expect((await readSource(docx(["Kafka training", "20 people"]), "a.docx")).text).toBe(
      "Kafka training\n20 people",
    );
    expect(
      (await readSource(pdf("Kafka training needed for twenty engineers in January"), "a.pdf"))
        .text,
    ).toContain("twenty engineers");
    expect((await readSource(Buffer.from(REQUIREMENT_TEXT), "a.txt")).text).toBe(REQUIREMENT_TEXT);
    const sheet = await buildVendorWorkbook([["Acme", null, "Java"]]);
    expect((await readSource(sheet, "a.xlsx")).text).toMatch(
      /Sheet: Vendors\nVendor Name\t.*\nAcme\t\tJava/,
    );
    const mail = await readSource(eml, "a.eml");
    expect(mail.text).toBe("Subject: Java requirement\n\nJava & Spring for 12 people");
    expect(mail.notes[0]).toContain("toc.pdf");
    expect((await readSource(msg("Java requirement", "Java for 12 people"), "a.msg")).text).toBe(
      "Subject: Java requirement\n\nJava for 12 people",
    );
  });

  it("hands a scanned PDF and images to the AI as they are", async () => {
    expect((await readSource(pdf(""), "scan.pdf")).input.pdf).toBeTruthy();
    const png = Buffer.from("89504e470d0a1a0a0000", "hex");
    expect((await readSource(png, "x.docx")).input.image?.mediaType).toBe("image/png");
  });

  it("goes by content, not by name, and refuses what it cannot read", async () => {
    await expect(readSource(Buffer.from("MZ\0\0program"), "a.txt")).rejects.toThrow(
      "not supported",
    );
    await expect(readSource(Buffer.from("hello"), "a.pdf")).rejects.toThrow("not supported");
    await expect(readSource(Buffer.alloc(0), "a.txt")).rejects.toThrow("empty");
    await expect(readSource(Buffer.alloc(5 * 1024 * 1024, 65), "a.txt")).rejects.toThrow("4 MB");
    const bomb = Buffer.from(zipSync({ "word/document.xml": new Uint8Array(110 * 1024 * 1024) }));
    expect(bomb.length).toBeLessThan(1024 * 1024);
    await expect(readSource(bomb, "a.docx")).rejects.toThrow("too large");
    const other = Buffer.from(zipSync({ "a.txt": strToU8("x") }));
    await expect(readSource(other, "a.docx")).rejects.toThrow("not supported");
  });
});

describe("vendor workbook", () => {
  const row = (
    vendor: string,
    name = "",
    email = "",
    primary = "",
    extra: Partial<Record<"web" | "skills", string>> = {},
  ) =>
    [vendor, extra.web ?? "", extra.skills ?? "", "", name, email, "", "", primary].map(
      (v) => v || null,
    );

  it("reports every bad row at once", async () => {
    const { problems } = await parseVendorWorkbook(
      await buildVendorWorkbook([
        row("", "Asha", "a@example.test"),
        row("Acme", "Asha", "not-an-email"),
        row("Acme", "", "a@example.test"),
        row("Acme", "Asha", "a@example.test", "maybe"),
        row("Acme", "Asha", "a@example.test", "", { web: "javascript:alert(1)" }),
      ]),
    );
    expect(problems.map((p) => p.split(":")[0])).toEqual([
      "Row 2",
      "Row 3",
      "Row 4",
      "Row 5",
      "Row 6",
    ]);
  });

  it("changes nothing on a second import and never erases with a blank", () =>
    inTransaction(async (tx) => {
      const boss = await addUser(tx, "super_admin");
      await actAs(tx, boss);
      const load = async (rows: (string | null)[][]) =>
        importVendors(tx, (await parseVendorWorkbook(await buildVendorWorkbook(rows))).rows, boss);
      const first = await load([
        row("Zz Acme", "Asha", "asha@example.test", "", {
          web: "acme.example",
          skills: "Java, Kafka",
        }),
        row("Zz Acme", "Ben", "ben@example.test", "Yes"),
      ]);
      expect(first).toMatchObject({ newVendors: ["Zz Acme"], newContacts: 2 });
      expect(
        await load([
          row("zz acme", "Asha", "ASHA@example.test"),
          row("Zz Acme", "Ben", "ben@example.test", "Yes"),
        ]),
      ).toMatchObject({
        newVendors: [],
        updatedVendors: [],
        newContacts: 0,
        updatedContacts: 0,
        unchanged: 2,
      });
      await load([row("Zz Acme", "", "", "", { skills: "java, Spark" })]);
      const [v] = await tx`select website, specializations from vendors where name = 'Zz Acme'`;
      expect(v).toEqual({
        website: "https://acme.example/",
        specializations: ["Java", "Kafka", "Spark"],
      });
      const primary =
        await tx`select name from vendor_contacts where is_primary and vendor_id = (select id from vendors where name = 'Zz Acme')`;
      expect(primary.map((p) => p.name)).toEqual(["Ben"]);
    }));

  it("cleans lists and web addresses", () => {
    expect(splitList("Java; java,\n Kafka ")).toEqual(["Java", "Kafka"]);
    expect(cleanWebsite("javascript:alert(1)")).toBeUndefined();
    expect(cleanWebsite("")).toBeNull();
  });
});

describe("access", () => {
  it("lets an admin draft an enquiry but not change vendors or read AI keys", () =>
    inTransaction(async (tx) => {
      const [vendor] = await tx`insert into vendors (name) values ('Zz V') returning id`;
      const [contact] = await tx`insert into vendor_contacts (vendor_id, name, email)
        values (${vendor.id}, 'C', 'c@example.test') returning id`;
      await actAs(tx, await addUser(tx, "admin"));
      const [account] =
        await tx`insert into accounts (name) values ('Zz New account') returning id`;
      const [r] =
        await tx`insert into training_requirements (course_title, account_id) values ('X', ${account.id}) returning id`;
      const [e] = await tx`insert into vendor_enquiries (requirement_id, mode, subject, body)
        values (${r.id}, 'group', 's', 'b') returning id`;
      await tx`insert into enquiry_recipients (enquiry_id, contact_id) values (${e.id}, ${contact.id})`;
      expect(await refused(tx, (s) => s`insert into vendors (name) values ('Zz W')`)).toMatch(
        /row-level/,
      );
      expect(await refused(tx, (s) => s`select * from integration_credentials`)).toMatch(/denied/);
      await actAsOwner(tx);
      await actAs(tx, await addUser(tx, "viewer"));
      expect(await tx`select 1 from vendor_enquiries`).toHaveLength(0);
      expect(await refused(tx, (s) => s`insert into accounts (name) values ('Zz Other')`)).toMatch(
        /row-level/,
      );
    }));
});

describe("AI connection", () => {
  it("takes a long random text as the encryption key, and refuses a short one", () => {
    const before = process.env.CREDENTIALS_KEY;
    try {
      process.env.CREDENTIALS_KEY = "q8!vR2-mZ7_tK4xW9pL3sN6bH1cJ5dF0gY-aE2uTqMe";
      expect(decrypt(encrypt("sk-secret", "ai"), "ai")).toBe("sk-secret");
      process.env.CREDENTIALS_KEY = "too-short";
      expect(canEncrypt()).toBe(false);
      expect(() => encrypt("sk-secret", "ai")).toThrow(/40 random characters/);
    } finally {
      process.env.CREDENTIALS_KEY = before;
    }
  });

  it("encrypts keys and refuses a changed or moved value", () => {
    vi.stubEnv("CREDENTIALS_KEY", Buffer.alloc(32, 7).toString("base64"));
    const stored = encrypt("sk-secret", "ai");
    expect(stored.toString("latin1")).not.toContain("sk-secret");
    expect(decrypt(stored, "ai")).toBe("sk-secret");
    expect(() => decrypt(stored, "sharepoint")).toThrow();
    stored[stored.length - 1] ^= 1;
    expect(() => decrypt(stored, "ai")).toThrow();
    vi.unstubAllEnvs();
  });

  it("accepts only public https addresses", () => {
    expect(providerAddress("https://api.example.com/v1/")).toBe("https://api.example.com/v1");
    for (const bad of [
      "http://api.example.com",
      "https://127.0.0.1/v1",
      "https://localhost",
      "https://[::1]/",
      "https://2130706433/",
      "https://db.internal/",
      "https://u:p@api.example.com",
      "nonsense",
    ])
      expect(providerAddress(bad), bad).toBeNull();
  });

  it("refuses an answer that does not fit the fields", async () => {
    const { extractedSchema } = await import("@/lib/requirement");
    expect(() => readObject("not json", extractedSchema)).toThrow("unusable");
    expect(() => readObject(JSON.stringify({ course: "X" }), extractedSchema)).toThrow("unusable");
  });

  describe("requests", () => {
    let status = 200;
    let reply: unknown;
    let seen: { url?: string; headers: IncomingMessage["headers"]; body: Record<string, never> };
    const server = createServer(async (req, res) => {
      let text = "";
      for await (const chunk of req) text += chunk;
      seen = { url: req.url, headers: req.headers, body: JSON.parse(text) };
      res.writeHead(status, { "content-type": "application/json" });
      res.end(JSON.stringify(reply));
    });
    let base = "";
    beforeAll(async () => {
      await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
      base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
      vi.stubEnv("ANTHROPIC_BASE_URL", base);
    });
    afterAll(() => {
      vi.unstubAllEnvs();
      server.close();
    });
    const claude = {
      provider: "anthropic" as const,
      model: "claude-opus-5-6",
      baseUrl: null,
      apiKey: "k-1",
    };
    const message = (text: string, stop_reason = "end_turn") => ({
      id: "msg_1",
      type: "message",
      role: "assistant",
      model: "claude-opus-5-6",
      stop_reason,
      stop_sequence: null,
      content: [{ type: "text", text }],
      usage: { input_tokens: 1, output_tokens: 1 },
    });

    it("sends text to Claude with a schema and reads the fields back", async () => {
      status = 200;
      reply = message(JSON.stringify(extracted));
      expect(await extractRequirement(claude, { text: "need training" })).toEqual(extracted);
      expect(seen.headers.authorization).toBe("Bearer k-1");
      const body = JSON.stringify(seen.body);
      expect(body).toContain("json_schema");
      expect(body).toContain("<source>\\nneed training\\n</source>");
    });

    it("explains a rejected key, a refusal and a cut-off answer", async () => {
      status = 401;
      reply = { type: "error", error: { type: "authentication_error", message: "bad" } };
      await expect(extractRequirement(claude, { text: "x" })).rejects.toThrow("rejected the key");
      status = 200;
      reply = message("", "refusal");
      await expect(extractRequirement(claude, { text: "x" })).rejects.toThrow("could not complete");
      reply = message('{"account":', "max_tokens");
      await expect(extractRequirement(claude, { text: "x" })).rejects.toThrow("could not complete");
    });

    it("sends an image to a compatible provider, and says when it cannot read a scan", async () => {
      const other = {
        provider: "compatible" as const,
        model: "m",
        baseUrl: `${base}/v1`,
        apiKey: "k-2",
      };
      status = 200;
      reply = { choices: [{ message: { content: JSON.stringify(extracted) } }] };
      const image = { mediaType: "image/png" as const, data: "AAAA" };
      expect(await extractRequirement(other, { image })).toEqual(extracted);
      expect(seen.url).toBe("/v1/chat/completions");
      expect(seen.headers.authorization).toBe("Bearer k-2");
      expect(JSON.stringify(seen.body)).toContain("data:image/png;base64,AAAA");
      await expect(extractRequirement(other, { pdf: "AAAA" })).rejects.toThrow("scan");
      status = 429;
      const { extractedSchema } = await import("@/lib/requirement");
      await expect(
        askForObject(other, {
          system: "s",
          input: { text: "x" },
          schema: extractedSchema,
          name: "n",
        }),
      ).rejects.toThrow("busy");
    });
  });
});
