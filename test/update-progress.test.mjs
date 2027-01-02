// Tests for the global client update block on the Workers page.
// workers.js is a browser ES module inside a package without "type":
// "module", so it is loaded through a data: URL with its imports stubbed —
// the pure helpers under test never touch the DOM.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const SOURCE = readFileSync(new URL("../src/frontend/pages/workers.js", import.meta.url), "utf8");
const CSS = readFileSync(new URL("../src/frontend/styles/admin.css", import.meta.url), "utf8");

const stubs = `
const api = () => Promise.resolve({});
const query = (values) => new URLSearchParams(Object.entries(values).filter(([, v]) => v)).toString();
const count = (v) => String(v ?? 0);
const el = () => ({});
const empty = () => ({});
const pageTitle = () => ({});
const toast = () => {};
const when = () => "";
`;
const body = SOURCE.replace(/^import[^\n]*\n/gm, "");
const { updateProgressView, updateFinished, hashClientPassword } = await import(
  "data:text/javascript;charset=utf-8," + encodeURIComponent(stubs + body)
);

test("idle progress reports 0 % and a finished state", () => {
  const view = updateProgressView({ state: "idle" });
  assert.equal(view.percent, 0);
  assert.equal(view.finished, true);
  assert.match(view.status, /Aucune mise à jour/);
});

test("running progress shows phase, label and counters", () => {
  const view = updateProgressView({
    state: "running", percent: 42.4, step: 1, steps: 3,
    phase: "workers", label: "main-client-worker", done: 3, total: 7,
  });
  assert.equal(view.percent, 42);
  assert.equal(view.finished, false);
  assert.match(view.detail, /Workers/);
  assert.match(view.detail, /main-client-worker/);
  assert.match(view.detail, /3\/7/);
  assert.match(view.status, /Mise à jour en cours/);
});

test("done forces 100 % and finishes the run", () => {
  const view = updateProgressView({ state: "done", percent: 87 });
  assert.equal(view.percent, 100);
  assert.equal(view.finished, true);
  assert.equal(updateFinished(view), true);
});

test("error surfaces the server message and finishes the run", () => {
  const view = updateProgressView({ state: "error", error: "wrangler deploy failed" });
  assert.equal(view.finished, true);
  assert.match(view.status, /wrangler deploy failed/);
});

test("unavailable is neither finished nor an error state", () => {
  const view = updateProgressView({ state: "unavailable", error: "timeout" });
  assert.equal(view.finished, false);
  assert.match(view.status, /indisponible/);
});

test("percent is clamped to 0–100 and junk becomes 0", () => {
  assert.equal(updateProgressView({ state: "running", percent: 140 }).percent, 100);
  assert.equal(updateProgressView({ state: "running", percent: -5 }).percent, 0);
  assert.equal(updateProgressView({ state: "running", percent: "abc" }).percent, 0);
  assert.equal(updateProgressView(null).state, "idle");
});

test("unknown phase falls back to its raw name", () => {
  const view = updateProgressView({ state: "running", phase: "files" });
  assert.match(view.detail, /files/);
});

// ---------- Static contract checks ----------

test("page calls the documented admin-worker routes only", () => {
  assert.match(SOURCE, /api\("accounts\/update"/);
  assert.match(SOURCE, /api\(`accounts\/progress\?/);
  assert.doesNotMatch(SOURCE, /innerHTML|outerHTML|insertAdjacentHTML|document\.write/);
  // Every call goes through the admin API (session, audit and role checks
  // stay enforced server-side); nothing talks to the client workers directly.
  const calls = [...SOURCE.matchAll(/api\("([^"]+)"|api\(`([^`]+)`/g)].map((m) => m[1] || m[2]);
  assert.ok(calls.length >= 4);
  assert.ok(calls.every((path) => /^(workers|accounts)(\/|\?|$)/.test(path)), calls.join(", "));
  assert.doesNotMatch(SOURCE, /fetch\(|workers\.dev/);
});

test("progress UI is a real progressbar with a live status", () => {
  assert.match(SOURCE, /el\("progress"/);
  assert.match(SOURCE, /role: "status", "aria-live": "polite"/);
  assert.match(SOURCE, /aria-label": "Progression de la mise à jour globale"/);
});

test("the run button is guarded while a job is in flight", () => {
  assert.match(SOURCE, /if \(!account \|\| running\) return;/);
  assert.match(SOURCE, /button\.disabled = true/);
  assert.match(SOURCE, /stopPolling\(\)/);
  assert.match(SOURCE, /UPDATE_POLL_MS = 2000/);
});

test("a motive field is sent for flagged (minor) accounts", () => {
  assert.match(SOURCE, /reason: reason\.value\.trim\(\)/);
  assert.match(SOURCE, /flagged_minor/);
});

test("account creation hashes both passwords in the browser and runs each installation step", () => {
  assert.match(SOURCE, /export async function hashClientPassword\(password\)/);
  assert.match(SOURCE, /name: "PBKDF2", hash: "SHA-256", salt, iterations: 100_000/);
  assert.match(SOURCE, /pbkdf2-sha256\$6\$100000\$/);
  assert.match(SOURCE, /api\("accounts", \{ method: "POST", body: base \}\)/);
  assert.match(SOURCE, /api\("accounts\/secrets"/);
  assert.match(SOURCE, /api\("accounts\/step"/);
  assert.match(SOURCE, /api\("accounts\/flag"/);
  assert.match(SOURCE, /onCreated\?\.\(/);
});

test("browser password hash uses the authentication worker wire format", async () => {
  const hash = await hashClientPassword("correct horse battery staple");
  assert.match(hash, /^pbkdf2-sha256\$6\$100000\$[A-Za-z0-9+/]{22}==\$[A-Za-z0-9+/]{43}=$/);
});

test("stylesheet covers account creation and the update panel at mobile width", () => {
  for (const selector of [".create-panel", ".create-form", ".create-grid", ".create-minor-check"]) {
    assert.ok(CSS.includes(selector), `missing ${selector}`);
  }
  for (const selector of [".update-panel", ".update-controls", ".update-bar", ".update-percent", ".update-detail"]) {
    assert.ok(CSS.includes(selector), `missing ${selector}`);
  }
  assert.match(CSS, /@media \(max-width: 720px\)[\s\S]*\.create-grid \{ grid-template-columns: 1fr; \}/);
  assert.match(CSS, /progress\[data-state="done"\]/);
  assert.match(CSS, /progress\[data-state="error"\]/);
});
