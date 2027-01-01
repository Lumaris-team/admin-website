import { api, signInWithPasskey, whenSignedOut } from "./api.js";
import { mailPage } from "../pages/mail.js";
import { overviewPage } from "../pages/overview.js";
import { securityPage } from "../pages/security.js";
import { workersPage } from "../pages/workers.js";
import { action, el, icon, loading, toast } from "./ui.js";

const PAGES = {
  overview: { title: "Aperçu", render: overviewPage },
  mail: { title: "Emails", render: mailPage },
  workers: { title: "Workers", render: workersPage },
  security: { title: "Sécurité", render: securityPage },
};

const app = document.getElementById("app");
let signedIn = false;
let turn = 0;

// ---------- Sign-in ----------
function signInPage(certificate) {
  signedIn = false;
  document.title = "Connexion · Administration Lumaris";
  const username = el("input", { name: "username", autocomplete: "username", autocapitalize: "none", spellcheck: "false", required: true });
  const password = el("input", { name: "password", type: "password", autocomplete: "current-password", required: true });
  const file = el("input", { type: "file", name: "key" });
  const fileField = el("label", { class: "field" }, "Fichier-clé de 512 caractères", file);
  const certificateNote = el("p", { class: "note" }, certificate
    ? "Certificat reconnu sur cet appareil. La passkey sera demandée ensuite."
    : "Aucun certificat reconnu sur cet appareil. Utilise le fichier-clé, ou installe le certificat.");
  const choice = (value, text, checked) => el("label", {}, el("input", { type: "radio", name: "method", value, checked, onchange: showMethod }), el("span", {}, text));
  const form = el("form", {
    class: "sign-in",
    onsubmit: action(async () => {
      if (method() === "passkey") await signInWithPasskey(username.value.trim(), password.value);
      else {
        if (!file.files[0]) throw new Error("Choisis ton fichier-clé.");
        if (file.files[0].size > 2048) throw new Error("Ce fichier n’est pas le fichier-clé.");
        const key = await file.files[0].text();
        await api("session/start", { method: "POST", body: { method: "key", username: username.value.trim(), password: password.value, key } });
      }
      password.value = ""; file.value = "";
      openSite();
    }),
  },
  el("h1", {}, "Lumaris", el("span", {}, "Administration")),
  el("label", { class: "field" }, "Identifiant", username),
  el("label", { class: "field" }, "Mot de passe", password),
  el("fieldset", { class: "segmented" }, el("legend", { class: "sr-only" }, "Deuxième vérification"),
    choice("passkey", "Passkey", certificate), choice("key", "Fichier-clé", !certificate)),
  fileField, certificateNote,
  el("button", { class: "primary", type: "submit" }, "Se connecter"));
  function method() { return form.elements.method.value; }
  function showMethod() { fileField.hidden = method() !== "key"; certificateNote.hidden = method() === "key" && certificate; }
  app.replaceChildren(el("main", { class: "sign-in-page" }, form));
  showMethod();
  username.focus();
}

// ---------- Pages ----------
const currentPage = () => {
  const name = location.hash.slice(2).split("/")[0];
  return Object.hasOwn(PAGES, name) ? name : "overview";
};

function shell() {
  const links = Object.entries(PAGES).map(([name, { title }]) => el("a", { href: `#/${name}`, "data-page": name }, icon(name), el("span", {}, title)));
  app.replaceChildren(
    el("nav", { class: "rail", "aria-label": "Administration" },
      el("p", { class: "brand" }, "Lumaris"), el("div", { class: "links" }, links),
      el("button", { class: "quiet sign-out", type: "button", onclick: action(async () => { await api("session/logout", { method: "POST" }); start(); }) }, "Se déconnecter")),
    el("main", { id: "page", tabindex: "-1" }));
}

async function showPage() {
  if (!signedIn) return;
  const name = currentPage();
  const mine = ++turn;
  for (const link of document.querySelectorAll(".rail a")) {
    if (link.dataset.page === name) link.setAttribute("aria-current", "page"); else link.removeAttribute("aria-current");
  }
  document.title = `${PAGES[name].title} · Administration Lumaris`;
  const page = document.getElementById("page");
  page.className = `page-${name}`;
  page.replaceChildren(loading());
  try {
    const content = await PAGES[name].render();
    // Another page may have been opened meanwhile.
    if (mine === turn && signedIn) page.replaceChildren(...[content].flat());
  } catch (error) {
    if (mine !== turn || !signedIn) return;
    page.replaceChildren(el("div", { class: "failure" }, el("p", {}, error.message), el("button", { type: "button", onclick: showPage }, "Réessayer")));
  }
}

function openSite() {
  signedIn = true;
  shell();
  showPage();
}

async function start() {
  signedIn = false;
  try {
    const session = await api("session");
    if (session.authenticated) openSite(); else signInPage(session.certificate === true);
  } catch (error) {
    app.replaceChildren(el("main", { class: "sign-in-page" }, el("div", { class: "failure" }, el("p", {}, error.message), el("button", { type: "button", onclick: start }, "Réessayer"))));
  }
}

whenSignedOut(() => {
  if (!signedIn) return;
  toast("La session est terminée. Reconnecte-toi.", true);
  start();
});
addEventListener("hashchange", showPage);
start();
