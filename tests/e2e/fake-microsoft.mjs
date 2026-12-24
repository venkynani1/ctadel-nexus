// Stands in for Microsoft sign-in and Microsoft Graph in browser tests. It checks what Microsoft
// checks: PKCE, the client secret, replaced refresh tokens, permissions and upload headers.
// Start the app with MICROSOFT_LOGIN_URL=http://localhost:9200 and
// MICROSOFT_GRAPH_URL=http://localhost:9200/v1.0
import { createHash, randomUUID } from "node:crypto";
import { createServer } from "node:http";

const TENANT = "11111111-1111-4111-8111-111111111111";
const CLIENT = "22222222-2222-4222-8222-222222222222";
const SECRET = "test-client-secret-9876";
const SITE = `example.sharepoint.com,${randomUUID()},${randomUUID()}`;
const ORIGIN = "http://localhost:9200";
// Another host name, so a redirected download must arrive without the sign-in header.
const FILES = "http://127.0.0.1:9200";

let codes, grants, access, uploads, drives, rows, faults, refreshes, seen;
function reset() {
  codes = new Map();
  grants = new Map();
  access = new Map();
  uploads = new Map();
  faults = {};
  refreshes = 0;
  seen = [];
  drives = {
    "b!site-drive": { name: "Documents", items: new Map() },
    "b!my-drive": { name: "OneDrive", items: new Map() },
  };
  for (const [id, d] of Object.entries(drives)) {
    d.items.set(`${id}-root`, { id: `${id}-root`, name: "root", folder: true, parent: null });
    d.items.set(`${id}-f1`, {
      id: `${id}-f1`,
      name: "Training files",
      folder: true,
      parent: `${id}-root`,
    });
  }
  rows = [];
}
reset();

const json = (res, status, body, headers = {}) => {
  res.writeHead(status, { "content-type": "application/json", ...headers });
  res.end(JSON.stringify(body));
};
const fail = (res, status, code, headers) =>
  json(res, status, { error: { code, message: "Details for developers only" } }, headers);
const b64 = (v) => Buffer.from(JSON.stringify(v)).toString("base64url");

function issue(res, grant, nonce) {
  const token = randomUUID();
  const refresh = randomUUID();
  access.set(token, { scope: grant.scope, until: Date.now() + 3600_000 });
  grants.set(refresh, grant);
  json(res, 200, {
    token_type: "Bearer",
    access_token: token,
    refresh_token: refresh,
    expires_in: 3600,
    scope: grant.scope,
    ...(nonce && {
      id_token: `${b64({ alg: "none" })}.${b64({
        aud: CLIENT,
        tid: faults.tenant ?? TENANT,
        oid: "33333333-3333-4333-8333-333333333333",
        nonce,
        exp: Date.now() / 1000 + 600,
        preferred_username: "training@example.test",
      })}.x`,
    }),
  });
}

const show = (driveId, i) => ({
  id: i.id,
  name: i.name,
  size: i.versions?.at(-1).data.length ?? 0,
  webUrl: `https://example.sharepoint.com/open/${i.id}`,
  lastModifiedDateTime: "2026-12-20T05:00:00Z",
  ...(i.parent && {
    parentReference: {
      id: i.parent,
      path: `/drives/${driveId}/root:${i.parent.endsWith("root") ? "" : "/Training%20files"}`,
    },
  }),
  ...(i.folder
    ? { folder: { childCount: 0 } }
    : {
        file: { mimeType: "application/octet-stream" },
        cTag: `"c:{${i.id}},${i.versions.length}"`,
      }),
});

function put(drive, parent, name, data, behavior) {
  let existing = [...drive.items.values()].find((i) => i.parent === parent && i.name === name);
  if (existing && behavior === "fail") return null;
  if (existing && behavior === "replace") {
    existing.versions.push({ data });
    return existing;
  }
  for (let n = 1; existing; n++) {
    const next = name.replace(/(\.\w+)$/, ` ${n}$1`);
    existing = [...drive.items.values()].find((i) => i.parent === parent && i.name === next);
    if (!existing) name = next;
  }
  const item = { id: `item-${randomUUID()}`, name, parent, versions: [{ data }] };
  drive.items.set(item.id, item);
  return item;
}

const COLUMNS = [
  { name: "Title", displayName: "Training name", text: {} },
  { name: "Q1", displayName: "Administration", number: {} },
  { name: "Q2", displayName: "Material", number: {} },
  { name: "Q3", displayName: "Trainer", text: {} },
  { name: "Comments", displayName: "Your comments", text: {} },
  { name: "Email", displayName: "Respondent email", text: {} },
  { name: "Created", displayName: "Created", dateTime: {}, readOnly: true },
];

createServer(async (req, res) => {
  const parts = [];
  for await (const part of req) parts.push(part);
  const body = Buffer.concat(parts);
  const url = new URL(req.url, ORIGIN);
  const path = decodeURIComponent(url.pathname);

  // Test controls ----------------------------------------------------------
  if (path === "/control") {
    const c = JSON.parse(body.toString());
    if (c.reset) reset();
    if (c.faults) faults = c.faults;
    if (c.rows) rows.push(...c.rows);
    if (c.expireAccess) access.clear();
    if (c.revoke) grants.clear();
    if (c.file)
      put(
        drives[c.file.drive],
        `${c.file.drive}-f1`,
        c.file.name,
        Buffer.from(c.file.data, "base64"),
        "replace",
      );
    return json(res, 200, {
      refreshes,
      seen,
      files: Object.values(drives).flatMap((d) =>
        [...d.items.values()]
          .filter((i) => !i.folder)
          .map((i) => ({
            name: i.name,
            versions: i.versions.length,
            sha256: createHash("sha256").update(i.versions.at(-1).data).digest("hex"),
          })),
      ),
    });
  }

  // Sign-in ----------------------------------------------------------------
  if (path === `/${TENANT}/oauth2/v2.0/authorize`) {
    const q = Object.fromEntries(url.searchParams);
    const back = new URL(q.redirect_uri);
    back.searchParams.set("state", faults.state ?? q.state);
    if (faults.signIn) back.searchParams.set("error", faults.signIn);
    else {
      const code = randomUUID();
      codes.set(code, q);
      back.searchParams.set("code", code);
    }
    res.writeHead(302, { location: back.toString() });
    return res.end();
  }
  if (path === `/${TENANT}/oauth2/v2.0/token`) {
    const f = Object.fromEntries(new URLSearchParams(body.toString()));
    if (f.client_id !== CLIENT || f.client_secret !== SECRET)
      return json(res, 401, { error: "invalid_client", error_description: "AADSTS7000215" });
    if (f.grant_type === "authorization_code") {
      const q = codes.get(f.code);
      codes.delete(f.code);
      const challenge = createHash("sha256")
        .update(f.code_verifier ?? "")
        .digest("base64url");
      if (!q || q.redirect_uri !== f.redirect_uri || q.code_challenge !== challenge)
        return json(res, 400, { error: "invalid_grant" });
      return issue(res, { scope: q.scope }, q.nonce);
    }
    // Stricter than Microsoft: an old refresh token stops working at once.
    const grant = grants.get(f.refresh_token);
    if (!grant) return json(res, 400, { error: "invalid_grant", error_description: "AADSTS70008" });
    grants.delete(f.refresh_token);
    refreshes++;
    return issue(res, grant);
  }

  // Addresses that carry their own permission ------------------------------
  if (path.startsWith("/upload/")) {
    const u = uploads.get(path.slice(8));
    if (req.headers.authorization) return fail(res, 401, "unauthenticated");
    if (!u || req.headers["content-range"] !== `bytes 0-${body.length - 1}/${body.length}`)
      return fail(res, 400, "invalidRequest");
    const item = put(drives[u.drive], u.parent, u.name, body, u.behavior);
    return item ? json(res, 201, show(u.drive, item)) : fail(res, 409, "nameAlreadyExists");
  }
  if (path.startsWith("/content/")) {
    if (req.headers.authorization) return fail(res, 400, "authorizationNotAllowed");
    const [, , drive, item, v] = path.split("/");
    res.writeHead(200);
    return res.end(drives[drive].items.get(item).versions[Number(v)].data);
  }

  // Graph ------------------------------------------------------------------
  const token = access.get(req.headers.authorization?.replace("Bearer ", ""));
  if (!token) return fail(res, 401, "InvalidAuthenticationToken");
  seen.push(`${req.method} ${path}${decodeURIComponent(url.search)}`);
  if (faults.busy) {
    faults.busy--;
    return fail(res, 429, "tooManyRequests", { "retry-after": "1" });
  }
  if (faults.graph) return fail(res, faults.graph.status, faults.graph.code);
  const sites = /Sites\./.test(token.scope);
  const p = path.replace("/v1.0", "");
  if (p === "/me/drive")
    return sites
      ? fail(res, 403, "accessDenied")
      : json(res, 200, {
          id: "b!my-drive",
          name: "OneDrive",
          webUrl: "https://example.sharepoint.com/my",
        });
  const site = {
    id: SITE,
    displayName: "Training team",
    webUrl: "https://example.sharepoint.com/sites/Training",
  };
  if (p.startsWith("/sites/")) {
    if (!sites) return fail(res, 403, "accessDenied");
    if (p === "/sites/example.sharepoint.com:/sites/Training" || p === `/sites/${SITE}`)
      return json(res, 200, site);
    if (p === `/sites/${SITE}/drives`)
      return json(res, 200, {
        value: [
          { id: "b!site-drive", name: "Documents", webUrl: "https://example.sharepoint.com/docs" },
        ],
      });
    const list = {
      id: "list-1",
      displayName: "Training feedback responses",
      webUrl: "https://example.sharepoint.com/lists/1",
      list: { hidden: false, template: "genericList" },
    };
    if (p === `/sites/${SITE}/lists`)
      return json(res, 200, {
        value: [
          list,
          {
            ...list,
            id: "list-2",
            displayName: "Documents",
            list: { template: "documentLibrary" },
          },
        ],
      });
    if (p === `/sites/${SITE}/lists/list-1`) return json(res, 200, list);
    if (p === `/sites/${SITE}/lists/list-1/columns`) return json(res, 200, { value: COLUMNS });
    if (p === `/sites/${SITE}/lists/list-1/items`) {
      const wanted = /\$select=([^)]*)/.exec(url.searchParams.get("$expand"))[1].split(",");
      const skip = Number(url.searchParams.get("$skiptoken") ?? 0);
      const value = rows.slice(skip, skip + 2).map((r, i) => ({
        id: String(skip + i + 1),
        createdDateTime: "2026-10-09T10:00:00Z",
        fields: Object.fromEntries(Object.entries(r).filter(([k]) => wanted.includes(k))),
      }));
      const next = new URL(url);
      next.searchParams.set("$skiptoken", String(skip + 2));
      return json(res, 200, {
        value,
        ...(skip + 2 < rows.length && { "@odata.nextLink": next.toString() }),
      });
    }
    return fail(res, 404, "itemNotFound");
  }
  const m = /^\/drives\/([^/]+)(\/root|\/items\/([^/:]+))?(.*)$/.exec(p);
  const drive = m && drives[m[1]];
  if (!drive) return fail(res, 404, "itemNotFound");
  if (sites !== (m[1] === "b!site-drive")) return fail(res, 403, "accessDenied");
  if (!m[2])
    return json(res, 200, {
      id: m[1],
      name: drive.name,
      webUrl: "https://example.sharepoint.com/docs",
    });
  const id = m[2] === "/root" || m[3] === "root" ? `${m[1]}-root` : m[3];
  const item = drive.items.get(id);
  if (!item) return fail(res, 404, "itemNotFound");
  const rest = m[4];
  if (!rest) return json(res, 200, show(m[1], item));
  if (rest === "/children")
    return json(res, 200, {
      value: [...drive.items.values()].filter((i) => i.parent === id).map((i) => show(m[1], i)),
    });
  if (rest === "/versions")
    return json(res, 200, {
      value: item.versions
        .map((v, n) => ({
          id: `${n + 1}.0`,
          size: v.data.length,
          lastModifiedDateTime: "2026-12-20T05:00:00Z",
          lastModifiedBy: { user: { displayName: "Asha Example" } },
        }))
        .reverse(),
    });
  const content = /^(?:\/versions\/(\d+)\.0)?\/content$/.exec(rest);
  if (content) {
    const n = content[1] ? Number(content[1]) - 1 : item.versions.length - 1;
    res.writeHead(302, { location: `${FILES}/content/${m[1]}/${id}/${n}` });
    return res.end();
  }
  const session = /^:\/(.+):\/createUploadSession$/.exec(rest);
  if (session && req.method === "POST") {
    if (/["*:<>?/\\|#%]/.test(session[1])) return fail(res, 400, "invalidRequest");
    const key = randomUUID();
    uploads.set(key, {
      drive: m[1],
      parent: id,
      name: session[1],
      behavior: JSON.parse(body.toString()).item["@microsoft.graph.conflictBehavior"],
    });
    return json(res, 200, {
      uploadUrl: `${ORIGIN}/upload/${key}`,
      expirationDateTime: "2030-01-01T00:00:00Z",
    });
  }
  return fail(res, 400, "invalidRequest");
}).listen(9200);
