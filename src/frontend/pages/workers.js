import { api, query } from "../lib/api.js";
import { count, el, empty, pageTitle, toast, when } from "../lib/ui.js";

const milliseconds = (value) => value === null ? "–" : `${value.toLocaleString("fr-FR", { maximumFractionDigits: 1 })} ms`;

// ---------- Global client update ----------
// Contract (admin-worker → admin-client-worker → update-client-account):
//   POST /api/accounts/update        { username, reason? } → starts the run,
//                                    resolves when every leg finished.
//   GET  /api/accounts/progress      ?username=… → { state, run_id, step,
//                                    steps, phase, done, total, label,
//                                    percent, started_at, updated_at, error? }
// `state` is "idle" | "running" | "done" | "error" | "unavailable".
const UPDATE_POLL_MS = 2000;

const PHASES = {
  "": "Préparation",
  stockage: "Structure des données",
  "passerelles IA": "Passerelles IA",
  workers: "Workers",
};

const clampPercent = (value) => Math.max(0, Math.min(100, Math.round(Number(value) || 0)));

/** Pure view-model of a progress row — unit-tested without a DOM. */
export function updateProgressView(progress) {
  const p = progress || {};
  const state = String(p.state || "idle");
  const percent = state === "done" ? 100 : clampPercent(p.percent);
  const phase = PHASES[p.phase] || (p.phase ? String(p.phase) : "");
  const label = String(p.label || "");
  const stepText = p.total > 0 ? ` (${count(p.done)}/${count(p.total)})` : "";
  const detail = state === "running"
    ? [phase, label, stepText].filter(Boolean).join(" — ") || "Démarrage…"
    : "";
  const status = {
    idle: "Aucune mise à jour en cours sur ce compte.",
    running: `Mise à jour en cours : ${detail || "en attente du premier rapport"}.`,
    done: "Mise à jour terminée.",
    error: `La mise à jour a échoué${p.error ? ` : ${p.error}` : "."}`,
    unavailable: `Progression indisponible${p.error ? ` : ${p.error}` : "."}`,
  }[state] || `État inconnu : ${state}.`;
  return { state, percent, detail, status, finished: state !== "running" && state !== "unavailable" };
}

/** The run button stays disabled until the server-side job is finished. */
export const updateFinished = (progress) => updateProgressView(progress).finished;

function updateSection(accounts) {
  const select = el("select", { "aria-label": "Compte client à mettre à jour" });
  for (const account of accounts) {
    const flagged = account.flagged_minor === 1 || account.flagged_minor === true;
    select.append(el("option", { value: account.username },
      `${account.username} — ${account.status || "?"}${flagged ? " (compte mineur)" : ""}`));
  }
  const reason = el("input", {
    type: "text", maxlength: "300", autocomplete: "off",
    placeholder: "Motif de l'intervention (obligatoire pour un compte mineur)",
  });
  const button = el("button", { class: "primary", type: "button" }, "Lancer la mise à jour globale");
  const bar = el("progress", { max: "100", value: "0", "aria-label": "Progression de la mise à jour globale" });
  const percentText = el("span", { class: "update-percent" }, "0 %");
  const detail = el("p", { class: "note update-detail" });
  const status = el("p", { class: "note", role: "status", "aria-live": "polite" }, "Aucune mise à jour lancée.");

  let running = false;
  let timer = 0;
  let lastSignature = "";
  const username = () => select.value;

  const render = (progress) => {
    const view = updateProgressView(progress);
    bar.value = view.percent;
    bar.dataset.state = view.state;
    percentText.textContent = `${view.percent} %`;
    detail.textContent = view.detail;
    // The button stays disabled while a job is in flight — started here or
    // elsewhere — and becomes clickable again only once it is finished.
    button.disabled = running || view.state === "running" || !username();
    // aria-live only announces real changes, not identical poll ticks.
    const signature = `${view.state}|${view.percent}|${view.detail}|${view.status}`;
    if (signature !== lastSignature) {
      lastSignature = signature;
      status.textContent = view.status;
    }
    return view;
  };

  const stopPolling = () => { if (timer) { clearInterval(timer); timer = 0; } };
  const poll = async () => {
    if (!username()) return;
    try {
      const progress = await api(`accounts/progress?${query({ username: username() })}`);
      const view = render(progress);
      if (view.finished) { stopPolling(); running = false; button.disabled = false; }
    } catch {
      // Transient read failure: keep polling; sign_in_required already
      // redirects through api() → whenSignedOut.
    }
  };

  button.addEventListener("click", async () => {
    const account = username();
    if (!account || running) return;
    running = true;
    button.disabled = true;
    lastSignature = "";
    render({ state: "running", percent: 0, phase: "", label: "", done: 0, total: 0 });
    status.textContent = "Mise à jour demandée, démarrage…";
    timer = setInterval(poll, UPDATE_POLL_MS);
    try {
      const result = await api("accounts/update", {
        method: "POST",
        body: { username: account, reason: reason.value.trim() },
      });
      // The POST resolves when the whole run is over; the progress row holds
      // the final state (done or error).
      const progress = await api(`accounts/progress?${query({ username: account })}`).catch(() => null);
      render(progress || { state: "done" });
      const failures = Array.isArray(result?.errors) ? result.errors.filter(Boolean) : [];
      if (failures.length) {
        status.textContent = `Mise à jour terminée avec des erreurs : ${failures.join(" ; ")}`;
        status.classList.add("alert");
      }
    } catch (error) {
      render({ state: "error", error: error.message });
      toast(error.message, true);
    } finally {
      stopPolling();
      running = false;
      button.disabled = false;
    }
  });

  // Show the last known state of the selected account; keep polling while a
  // run is still active so the page never shows a stale « running » forever.
  select.addEventListener("change", () => {
    status.classList.remove("alert");
    lastSignature = "";
    if (!username()) { render({ state: "idle" }); return; }
    api(`accounts/progress?${query({ username: username() })}`)
      .then((progress) => {
        const view = render(progress);
        if (view.state === "running" && !timer) timer = setInterval(poll, UPDATE_POLL_MS);
      })
      .catch(() => render({ state: "unavailable" }));
  });

  const element = el("section", { class: "panel update-panel", "aria-labelledby": "update-title" },
    el("h2", { id: "update-title" }, "Mise à jour globale d'un compte client"),
    el("p", { class: "note" }, "Déploie le stockage, les passerelles IA puis tous les workers du compte choisi. La progression est réelle : elle avance phase par phase, worker par worker."),
    el("div", { class: "update-controls" },
      el("label", { class: "field update-account" }, "Compte client", select),
      el("label", { class: "field update-reason" }, "Motif", reason)),
    el("div", { class: "update-bar" }, bar, percentText),
    detail,
    status,
    el("div", {}, button));

  const addAccount = (account) => {
    if (!account?.username || [...select.options].some(option => option.value === account.username)) return;
    const flagged = account.flagged_minor === 1 || account.flagged_minor === true;
    select.append(el("option", { value: account.username },
      `${account.username} — ${account.status || "ready"}${flagged ? " (compte mineur)" : ""}`));
    select.value = account.username;
    select.dispatchEvent(new Event("change"));
    button.disabled = false;
  };

  return { element, addAccount };
}

const toBase64 = (bytes) => btoa(String.fromCharCode(...bytes));

/** Hashes credentials with the same PBKDF2 format as authentication-client-worker. */
export async function hashClientPassword(password) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  let key = new TextEncoder().encode(password);
  for (let round = 0; round < 6; round++) {
    const material = await crypto.subtle.importKey("raw", key, "PBKDF2", false, ["deriveBits"]);
    key = new Uint8Array(await crypto.subtle.deriveBits(
      { name: "PBKDF2", hash: "SHA-256", salt, iterations: 100_000 }, material, 256));
  }
  return `pbkdf2-sha256$6$100000$${toBase64(salt)}$${toBase64(key)}`;
}

const INSTALL_STEP_LABELS = {
  prepare: "Préparer les services du compte",
  updater: "Installer le worker de mise à jour",
  entry: "Installer le worker d’administration client",
  storage: "Synchroniser le stockage D1",
  gateway: "Configurer les passerelles IA",
};

function createAccountSection(onCreated) {
  const username = el("input", { required: true, maxlength: "40", autocomplete: "off", pattern: "[a-z0-9](?:[a-z0-9-]{0,38}[a-z0-9])?", placeholder: "nom-du-compte" });
  const token = el("input", { required: true, type: "password", autocomplete: "new-password", placeholder: "Token Cloudflare du compte client" });
  const firstName = el("input", { maxlength: "60", autocomplete: "given-name", placeholder: "Prénom (facultatif)" });
  const password = el("input", { required: true, type: "password", minlength: "12", autocomplete: "new-password" });
  const passwordConfirmation = el("input", { required: true, type: "password", minlength: "12", autocomplete: "new-password" });
  const parentsPassword = el("input", { type: "password", minlength: "12", autocomplete: "new-password" });
  const minor = el("input", { type: "checkbox" });
  const minorReason = el("input", { type: "text", maxlength: "300", autocomplete: "off", placeholder: "Motif de protection du compte mineur" });
  const minorReasonWrap = el("label", { class: "field create-minor-reason", hidden: true }, "Motif de signalement", minorReason);
  const cloudflareAccount = el("select", { required: true }, el("option", { value: "" }, "Choisir le compte Cloudflare"));
  const cloudflareAccountWrap = el("label", { class: "field create-cloudflare-choice", hidden: true }, "Compte Cloudflare", cloudflareAccount);
  const button = el("button", { class: "primary", type: "submit" }, "Créer le compte Lumaris");
  const form = el("form", { class: "create-form" },
    el("div", { class: "create-grid" },
      el("label", { class: "field" }, "Identifiant du compte Lumaris", username),
      el("label", { class: "field" }, "Token Cloudflare client", token),
      cloudflareAccountWrap,
      el("label", { class: "field" }, "Prénom", firstName),
      el("label", { class: "field" }, "Mot de passe client (12 caractères minimum)", password),
      el("label", { class: "field" }, "Confirmer le mot de passe", passwordConfirmation),
      el("label", { class: "field" }, "Mot de passe parent (facultatif)", parentsPassword)),
    el("label", { class: "create-minor-check" }, minor, " Signaler ce compte comme appartenant à un mineur"),
    minorReasonWrap,
    button);
  const bar = el("progress", { max: "100", value: "0", "aria-label": "Progression de la création du compte" });
  const percentText = el("span", { class: "update-percent" }, "0 %");
  const status = el("p", { class: "note", role: "status", "aria-live": "polite" }, "Les mots de passe sont hachés dans le navigateur avant leur envoi.");

  minor.addEventListener("change", () => {
    minorReasonWrap.hidden = !minor.checked;
    minorReason.required = minor.checked;
  });

  const setProgress = (done, total, message, state = "running") => {
    const percent = total ? Math.round(done / total * 100) : 0;
    bar.value = percent;
    bar.dataset.state = state;
    percentText.textContent = `${percent} %`;
    status.textContent = message;
  };

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (password.value !== passwordConfirmation.value) {
      toast("Les deux mots de passe client ne correspondent pas.", true);
      return;
    }
    if (minor.checked && !minorReason.value.trim()) {
      toast("Renseigne le motif pour signaler le compte comme mineur.", true);
      return;
    }
    button.disabled = true;
    cloudflareAccountWrap.hidden = true;
    setProgress(0, 1, "Validation des informations et préparation du compte…");
    try {
      const passwordHash = await hashClientPassword(password.value);
      const parentsPasswordHash = parentsPassword.value ? await hashClientPassword(parentsPassword.value) : "";
      const base = {
        username: username.value.trim().toLowerCase(),
        token: token.value.trim(),
        ...(cloudflareAccount.value ? { account_id: cloudflareAccount.value } : {}),
      };
      const created = await api("accounts", { method: "POST", body: base });
      if (Array.isArray(created.choose)) {
        cloudflareAccount.replaceChildren(
          el("option", { value: "" }, "Choisir le compte Cloudflare"),
          ...created.choose.map(account => el("option", { value: account.id }, `${account.name} (${account.id})`)));
        cloudflareAccountWrap.hidden = false;
        bar.dataset.state = "idle";
        status.textContent = "Le token contient plusieurs comptes. Choisis le compte client puis relance la création.";
        button.disabled = false;
        return;
      }

      const steps = Array.isArray(created.steps) ? created.steps : [];
      const total = steps.length + 3;
      setProgress(1, total, "Compte Cloudflare créé. Enregistrement des accès Lumaris…");
      const reason = minor.checked ? minorReason.value.trim() : undefined;
      if (minor.checked) {
        const flagged = await api("accounts/flag", {
          method: "POST", body: { username: base.username, flagged: true, reason },
        });
        if (flagged.notice) status.textContent = flagged.notice;
      }
      await api("accounts/secrets", {
        method: "POST",
        body: {
          username: base.username,
          password: passwordHash,
          ...(parentsPasswordHash ? { parents_password: parentsPasswordHash } : {}),
          ...(firstName.value.trim() ? { first_name: firstName.value.trim() } : {}),
          ...(reason ? { reason } : {}),
        },
      });
      password.value = "";
      passwordConfirmation.value = "";
      parentsPassword.value = "";
      setProgress(2, total, "Accès enregistrés. Installation des workers client…");

      for (let index = 0; index < steps.length; index++) {
        const step = steps[index];
        const label = INSTALL_STEP_LABELS[step] || `Déployer ${step}`;
        status.textContent = `${Math.round((index + 2) / total * 100)} % — ${label} (${index + 1}/${steps.length})`;
        await api("accounts/step", {
          method: "POST", body: { username: base.username, step, ...(reason ? { reason } : {}) },
        });
        setProgress(index + 3, total, `${label} terminé (${index + 1}/${steps.length}).`);
      }
      await api("accounts/step", {
        method: "POST", body: { username: base.username, step: "done", ...(reason ? { reason } : {}) },
      });
      setProgress(total, total, `Compte ${base.username} créé et initialisé.`, "done");
      token.value = "";
      cloudflareAccount.value = "";
      onCreated?.({ username: base.username, status: "ready", flagged_minor: minor.checked });
      toast(`Le compte ${base.username} est prêt.`);
    } catch (error) {
      bar.dataset.state = "error";
      status.textContent = `Création interrompue : ${error.message}`;
      toast(error.message, true);
    } finally {
      button.disabled = false;
    }
  });

  return el("section", { class: "panel create-panel", "aria-labelledby": "create-title" },
    el("h2", { id: "create-title" }, "Créer un compte client"),
    el("p", { class: "note" }, "Le token Cloudflare sert à installer les workers dans le compte client. Les mots de passe sont hachés dans ce navigateur puis enregistrés comme secrets."),
    form,
    el("div", { class: "update-bar" }, bar, percentText),
    status);
}

export async function workersPage() {
  const [{ workers, statistics }, accountList] = await Promise.all([
    api("workers"),
    api("accounts").then(result => result.accounts || []).catch(() => null),
  ]);
  const cell = (label, value, extra = "") => el("td", { "data-label": label, class: extra }, value);
  const accounts = accountList || [];
  const update = updateSection(accounts);
  return [
    pageTitle("Workers"),
    el("p", { class: "lead" }, statistics ? "Compte admin, activité des dernières 24 heures." : "Compte admin. Les statistiques sont indisponibles : le token n’a peut-être pas la permission Account Analytics."),
    workers.length ? el("table", {},
      el("thead", {}, el("tr", {}, ["Worker", "Requêtes", "Erreurs", "CPU médian", "CPU 99 %", "Déployé"].map(title => el("th", { scope: "col" }, title)))),
      el("tbody", {}, workers.map(worker => el("tr", {},
        el("th", { scope: "row" }, worker.name),
        cell("Requêtes", statistics ? count(worker.requests) : "–"),
        cell("Erreurs", statistics ? count(worker.errors) : "–", worker.errors ? "alert" : ""),
        cell("CPU médian", milliseconds(worker.cpu_p50)),
        cell("CPU 99 %", milliseconds(worker.cpu_p99)),
        cell("Déployé", when(worker.modified_at)))))) : empty("Aucun worker sur ce compte."),
    createAccountSection((account) => update.addAccount(account)),
    accountList === null
      ? el("p", { class: "note" }, "La liste des comptes existants est indisponible; la création reste disponible.")
      : null,
    update.element,
  ];
}
