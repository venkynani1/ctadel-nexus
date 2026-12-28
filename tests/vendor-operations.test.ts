import { createServer, type IncomingMessage } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { strToU8, zipSync } from "fflate";
import { providerAddress } from "@/worker/ai/address";
import { askForObject, readObject } from "@/worker/ai/client";
import { extractRequirement } from "@/worker/ai/extract-requirement";
import { canEncrypt, decrypt, encrypt } from "@/worker/crypto";
import { enquiryBody, type EmailRequirement } from "@/lib/enquiry-email";
import { keywords } from "@/lib/matching";
import { BLANK, requirementForm, toValues, type Extracted } from "@/lib/requirement";
import { readSource } from "@/lib/source-file";
import { actAs, actAsOwner, addUser, inTransaction, refused, sql } from "./db";
import { requirementWorkbook } from "./requirement-fixture";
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
  it("asks for everything in the brief and leaves out what is not known", () => {
    const body = enquiryBody(base, "Nia");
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
    expect(enquiryBody({ ...base, mode: "In person" }, "Nia")).toContain("Location: Pune");
    expect(enquiryBody({ ...base, mode: "In person", location: null }, "Nia")).not.toContain(
      "Location",
    );
  });
});

describe("title words", () => {
  it("ignores filler words and keeps technical names", () => {
    expect([...keywords("Advanced C# and .NET Training for beginners")]).toEqual([
      "c#",
      ".net",
      "beginners",
    ]);
  });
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
    const sheet = requirementWorkbook({ year: ["Oct|CTaDel|Java|Acme"] });
    expect((await readSource(sheet, "a.xlsx")).text).toMatch(
      /Sheet: 2026\nMonth\t.*\nOct\tCTaDel\tJava\tAcme/,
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
    });
    afterAll(() => {
      server.close();
    });
    const claude = () => ({
      anthropicUrl: base,
      provider: "anthropic" as const,
      model: "claude-opus-5-6",
      baseUrl: null,
      apiKey: "k-1",
    });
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
      expect(await extractRequirement(claude(), { text: "need training" })).toEqual(extracted);
      expect(seen.headers.authorization).toBe("Bearer k-1");
      const body = JSON.stringify(seen.body);
      expect(body).toContain("json_schema");
      expect(body).toContain("<source>\\nneed training\\n</source>");
    });

    it("puts a scan into the request exactly as it came", async () => {
      status = 200;
      reply = message(JSON.stringify(extracted));
      const base64 = Buffer.from("JVBERi0xLjcK");
      await extractRequirement(claude(), { file: { type: "application/pdf", base64 } });
      expect(JSON.stringify(seen.body)).toContain(
        '{"type":"document","source":{"type":"base64","media_type":"application/pdf","data":"JVBERi0xLjcK"}}',
      );
    });

    it("explains a rejected key, a refusal and a cut-off answer", async () => {
      status = 401;
      reply = { type: "error", error: { type: "authentication_error", message: "bad" } };
      await expect(extractRequirement(claude(), { text: "x" })).rejects.toThrow("rejected the key");
      status = 200;
      reply = message("", "refusal");
      await expect(extractRequirement(claude(), { text: "x" })).rejects.toThrow(
        "could not complete",
      );
      reply = message('{"account":', "max_tokens");
      await expect(extractRequirement(claude(), { text: "x" })).rejects.toThrow(
        "could not complete",
      );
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
      const base64 = Buffer.from("AAAA");
      expect(await extractRequirement(other, { file: { type: "image/png", base64 } })).toEqual(
        extracted,
      );
      expect(seen.url).toBe("/v1/chat/completions");
      expect(seen.headers.authorization).toBe("Bearer k-2");
      expect(JSON.stringify(seen.body)).toContain("data:image/png;base64,AAAA");
      await expect(
        extractRequirement(other, { file: { type: "application/pdf", base64 } }),
      ).rejects.toThrow("scan");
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
