import { api, createPasskey } from "../lib/api.js";
import { action, el, empty, pageTitle, toast, when } from "../lib/ui.js";

const EVENTS = {
  sign_in: "Connexion réussie", sign_in_refused: "Connexion refusée", sign_in_blocked: "Connexion bloquée",
  passkey_added: "Passkey ajoutée", passkey_removed: "Passkey retirée", session_closed: "Session fermée",
  address_blocked: "Adresse IP bloquée", address_unblocked: "Adresse IP débloquée",
  sender_blocked: "Expéditeur bloqué", sender_unblocked: "Expéditeur débloqué", address_added: "Adresse email créée",
};
const WARNINGS = new Set(["sign_in_refused", "sign_in_blocked"]);

export const journal = (rows) => rows.length ? el("ul", { class: "rows" }, rows.map(row => el("li", {},
  el("div", {}, el("strong", { class: WARNINGS.has(row.event) ? "alert" : "" }, EVENTS[row.event] || row.event),
    el("span", {}, [row.detail, row.ip].filter(Boolean).join(" · "))),
  el("time", { datetime: new Date(row.at).toISOString(), title: when(row.at, { full: true }) }, when(row.at))))) : empty("Rien pour le moment.");

/** « Mozilla/5.0 (iPhone; …) Safari » → « iPhone · Safari » */
function device(agent) {
  const system = ["iPhone", "iPad", "Android", "Macintosh", "Windows", "Linux"].find(name => agent.includes(name));
  const browser = [["Edg/", "Edge"], ["Firefox/", "Firefox"], ["Chrome/", "Chrome"], ["Safari/", "Safari"]].find(([mark]) => agent.includes(mark))?.[1];
  return [system === "Macintosh" ? "Mac" : system, browser].filter(Boolean).join(" · ") || "Appareil inconnu";
}

const row = (title, detail, button) => el("li", {}, el("div", {}, el("strong", {}, title), el("span", {}, detail)), button);

export async function securityPage() {
  const root = el("div", { class: "stack" });
  async function refresh() {
    const data = await api("security");
    const remove = (path, body, text, confirmation) => el("button", {
      type: "button", class: "quiet",
      onclick: action(async () => {
        if (confirmation && !confirm(confirmation)) return;
 await api(path, { method: path === "security/addresses" ? "POST" : "DELETE", body });
        await refresh();
      }),
    }, text);
    const address = el("input", { name: "address", placeholder: "203.0.113.4", "aria-label": "Adresse IP à bloquer", required: true, autocapitalize: "none", spellcheck: "false" });
    root.replaceChildren(
      pageTitle("Sécurité"),
      el("section", {},
 el("h2", {}, "Passkeys", el("button", { type: "button", onclick: action(async () => {
   const name = prompt("Nom de cette passkey", device(navigator.userAgent));
          if (name === null) return;
   await createPasskey(name);
   toast("Passkey ajoutée.");
   await refresh();
        }) }, "Ajouter")),
 el("p", { class: "lead" }, data.certificate ? "Le certificat est reconnu sur cet appareil." : "Le certificat n’est pas reconnu sur cet appareil : une passkey seule ne suffira pas pour se connecter ici."),
        data.passkeys.length ? el("ul", { class: "rows" }, data.passkeys.map(item => row(item.name,
   item.last_used_at ? `Dernière utilisation : ${when(item.last_used_at)}` : `Ajoutée : ${when(item.created_at)}, jamais utilisée`,
   remove("security/passkeys", { id: item.id }, "Retirer", `Retirer la passkey « ${item.name} » ?`)))) : empty("Aucune passkey. Ajoutes-en une pour te connecter sans fichier-clé.")),
      el("section", {}, el("h2", {}, "Sessions ouvertes"),
        el("ul", { class: "rows" }, data.sessions.map(item => row(device(item.device), `${item.ip} · active ${when(item.last_seen)}`,
          item.current ? el("span", { class: "tag" }, "Cette session") : remove("security/sessions", { id: item.id }, "Fermer"))))),
      el("section", {}, el("h2", {}, "Adresses bloquées"),
        el("form", { class: "inline", onsubmit: action(async () => {
   await api("security/addresses", { method: "POST", body: { address: address.value.trim() } });
          await refresh();
        }) }, address, el("button", { type: "submit" }, "Bloquer")),
        data.blocked.length ? el("ul", { class: "rows" }, data.blocked.map(item => row(item.network,
          `${item.reason} · ${item.permanent ? "jusqu’au déblocage" : `jusqu’à ${when(item.blocked_until)}`}`,
   remove("security/addresses", { address: item.network, blocked: false }, "Débloquer")))) : empty("Aucune adresse bloquée.")),
      el("section", {}, el("h2", {}, "Journal"), journal(data.log)));
  }
  await refresh();
  return root;
}
