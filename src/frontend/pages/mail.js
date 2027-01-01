import { api, query } from "../lib/api.js";
import { action, count, el, empty, icon, loading, pageTitle, size, toast, when } from "../lib/ui.js";

const ROOT = "lumaris.fr.eu.org";
const NAMES = { main: "Principale", cloudflare_accounts: "Comptes Cloudflare", others: "Autres" };
const FILTERS = [["", "Tous"], ["unread", "Non lus"], ["important", "Importants"]];
const boxName = (box) => NAMES[box.name] || box.subdomain;

/** SPF, DKIM and DMARC: did the sender really own this domain? */
function identity(text) {
  const verdict = text?.match(/\bdmarc=(\w+)/i)?.[1]?.toLowerCase();
  if (verdict === "pass") return el("span", { class: "tag good" }, "Expéditeur vérifié");
  if (verdict) return el("span", { class: "tag bad" }, "Expéditeur non vérifié");
  return null;
}

export async function mailPage() {
  const state = { box: "main", filter: "", query: "", mails: [], next: null, open: null };
  let { boxes, budget } = await api("mail/boxes");
  let listTurn = 0;

  const sidebar = el("nav", { class: "boxes", "aria-label": "Boîtes" });
  const list = el("div", { class: "mail-list" });
  const reader = el("article", { class: "reader", tabindex: "-1", "aria-label": "Email ouvert" });
  const layout = el("div", { class: "mail" }, sidebar, list, reader);

  // ---------- Boxes ----------
  function showBoxes() {
    const entry = (box) => el("button", {
      type: "button", "aria-current": box.name === state.box && "true",
      onclick: () => { Object.assign(state, { box: box.name, open: null }); showBoxes(); showReader(null); loadList(); },
    }, el("span", {}, boxName(box)), box.unread > 0 && el("b", { "aria-label": `${box.unread} non lus` }, count(box.unread)));
    const used = boxes.reduce((sum, box) => sum + box.bytes, 0);
    const part = Math.min(100, used / budget * 100);
    sidebar.replaceChildren(
      ...boxes.filter(box => box.name === "main").map(entry),
      el("p", {}, "Sous-domaines"), ...boxes.filter(box => !box.system).map(entry), ...boxes.filter(box => box.name === "others").map(entry),
      el("p", {}, "À part"), ...boxes.filter(box => box.name === "cloudflare_accounts").map(entry),
      el("div", { class: "storage" }, el("progress", { max: "100", value: part, "aria-label": "Espace utilisé" }),
 el("small", {}, `${size(used)} sur ${size(budget)}`)));
  }

  // ---------- List ----------
  const search = el("input", { type: "search", placeholder: "Rechercher", "aria-label": "Rechercher dans cette boîte" });
  let searchTimer = 0;
  search.addEventListener("input", () => { clearTimeout(searchTimer); searchTimer = setTimeout(() => { state.query = search.value.trim(); loadList(); }, 350); });
  const filters = el("fieldset", { class: "segmented" }, el("legend", { class: "sr-only" }, "Filtrer"), FILTERS.map(([value, text]) => el("label", {},
    el("input", { type: "radio", name: "filter", value, checked: !value, onchange: () => { state.filter = value; loadList(); } }), el("span", {}, text))));
  const rows = el("div", { class: "mails" });
  list.append(el("div", { class: "list-tools" }, search, filters), rows);

  function showRows() {
    const entry = (mail) => el("button", {
      type: "button", class: mail.read_at ? "mail-row" : "mail-row unread", "aria-current": mail.id === state.open && "true",
      onclick: () => openMail(mail),
    }, el("span", { class: "from" }, mail.sender_name || mail.sender), el("time", {}, when(mail.received_at)),
    el("span", { class: "subject" }, mail.subject || "Sans objet", mail.important ? icon("star") : null, mail.attachment_count ? icon("clip") : null),
    el("span", { class: "preview" }, (mail.preview || "").replace(/\s+/g, " ")));
    rows.replaceChildren(...(state.mails.length ? state.mails.map(entry) : [empty(state.query || state.filter ? "Aucun email ne correspond." : "Aucun email dans cette boîte.")]));
    if (state.next) rows.append(el("button", { type: "button", class: "more", onclick: action(() => loadList(true)) }, "Voir plus"));
  }

  async function loadList(more = false) {
    const mine = ++listTurn;
    if (!more) rows.replaceChildren(loading());
    try {
      const result = await api(`mail/messages?${query({ box: state.box, filter: state.filter, query: state.query, before: more ? state.next : "" })}`);
      if (mine !== listTurn) return;
      state.mails = more ? [...state.mails, ...result.mails] : result.mails;
      state.next = result.next;
      showRows();
    } catch (error) {
      if (mine !== listTurn) return;
      if (more) throw error;
      rows.replaceChildren(el("div", { class: "failure" }, el("p", {}, error.message), el("button", { type: "button", onclick: () => loadList() }, "Réessayer")));
    }
  }

  // ---------- Reader ----------
  async function openMail(summary) {
    state.open = summary.id;
    const box = state.box;
    showRows();
    showReader(loading());
    try {
      const mail = await api(`mail/message?${query({ box, id: summary.id })}`);
      if (state.open !== summary.id) return;
      showMail(mail, summary);
      if (!summary.read_at) await mark(mail, summary, { read: true });
    } catch (error) { if (state.open === summary.id) showReader(el("div", { class: "failure" }, el("p", {}, error.message))); }
  }

  async function mark(mail, summary, change) {
    await api("mail/mark", { method: "POST", body: { box: mail.box, id: mail.id, ...change } });
    if ("read" in change) {
      const box = boxes.find(item => item.name === mail.box);
      if (box) box.unread += change.read ? -1 : 1;
      summary.read_at = change.read ? new Date().toISOString() : null;
      showBoxes();
    }
    if ("important" in change) summary.important = change.important ? 1 : 0;
    showRows();
  }

  function showReader(content) {
    layout.classList.toggle("reading", !!content);
    reader.replaceChildren(content || empty("Choisis un email pour le lire."));
  }

  function showMail(mail, summary) {
    const important = el("button", { type: "button", class: "quiet", "aria-pressed": String(!!summary.important), onclick: action(async () => {
      await mark(mail, summary, { important: !summary.important });
      important.setAttribute("aria-pressed", String(!!summary.important));
    }) }, icon("star"), "Important");
    const body = el("div", { class: "mail-body" });
    const showText = () => body.replaceChildren(el("pre", {}, mail.text_body || "Cet email ne contient pas de texte."));
    // Isolated document: no script, no form, no remote image.
    const showHtml = () => body.replaceChildren(el("iframe", {
      title: "Contenu de l’email", sandbox: "allow-popups allow-popups-to-escape-sandbox", referrerpolicy: "no-referrer", src: `/api/mail/html?${query({ box: mail.box, id: mail.id })}`,
    }));
    const view = mail.has_html && mail.text_body ? el("button", { type: "button", class: "quiet", onclick: () => {
      const text = view.textContent === "Texte seul";
      (text ? showText : showHtml)();
      view.textContent = text ? "Mise en page" : "Texte seul";
    } }, "Texte seul") : null;
    showReader(el("div", { class: "opened" },
      el("div", { class: "reader-tools" },
        el("button", { type: "button", class: "quiet back", onclick: () => { state.open = null; showReader(null); showRows(); } }, icon("back"), "Retour"),
        important,
 el("button", { type: "button", class: "quiet", onclick: action(async () => { await mark(mail, summary, { read: false }); toast("Marqué comme non lu."); }) }, "Non lu"),
 view,
 el("button", { type: "button", class: "quiet danger", onclick: action(async () => {
          if (!confirm(`Bloquer ${mail.sender} ? Ses prochains emails seront refusés.`)) return;
          await api("mail/blocked", { method: "POST", body: { pattern: mail.sender } });
   toast("Expéditeur bloqué.");
        }) }, "Bloquer")),
      el("h2", {}, mail.subject || "Sans objet"),
      el("dl", {},
 el("dt", {}, "De"), el("dd", {}, mail.sender_name ? `${mail.sender_name} (${mail.sender})` : mail.sender, " ", identity(mail.authentication)),
        el("dt", {}, "À"), el("dd", {}, mail.recipient),
 mail.cc && [el("dt", {}, "Copie"), el("dd", {}, mail.cc)],
        mail.reply_to && mail.reply_to !== mail.sender && [el("dt", {}, "Répondre à"), el("dd", {}, mail.reply_to)],
        el("dt", {}, "Reçu"), el("dd", {}, when(mail.received_at, { full: true }))),
      mail.attachments.length > 0 && el("ul", { class: "attachments" }, mail.attachments.map(file => el("li", {}, file.stored
        ? el("a", { href: `/api/mail/attachment?${query({ id: file.id })}`, download: file.name }, icon("clip"), file.name, el("small", {}, size(file.size)))
 : el("span", {}, icon("clip"), file.name, el("small", {}, `${size(file.size)}, trop lourd pour être gardé`))))),
      body));
    if (mail.has_html) showHtml(); else showText();
    reader.focus({ preventScroll: true });
  }

  // ---------- Addresses and blocked senders ----------
  async function openSettings() {
    const dialog = el("dialog", { class: "sheet", onclose: () => dialog.remove() });
    document.body.append(dialog);
    dialog.append(loading());
    dialog.showModal();
    async function refresh() {
      const [{ blocked }, routes] = await Promise.all([api("mail/blocked"), api("mail/addresses").catch(error => ({ error: error.message }))]);
      const address = el("input", { placeholder: `team@help.${ROOT}`, "aria-label": "Nouvelle adresse", type: "email", required: true });
      const sender = el("input", { placeholder: "pub@exemple.com ou @exemple.com", "aria-label": "Expéditeur à bloquer", required: true, autocapitalize: "none" });
      dialog.replaceChildren(
        el("header", {}, el("h2", {}, "Adresses et expéditeurs"), el("button", { type: "button", class: "quiet", onclick: () => dialog.close() }, "Fermer")),
        el("section", {}, el("h3", {}, "Adresses qui reçoivent des emails"),
          el("form", { class: "inline", onsubmit: action(async () => {
            await api("mail/addresses", { method: "POST", body: { address: address.value.trim() } });
     toast("Adresse créée.");
            ({ boxes, budget } = await api("mail/boxes"));
     showBoxes();
     await refresh();
   }) }, address, el("button", { type: "submit" }, "Créer")),
   el("p", { class: "note" }, "Avant la première adresse d’un sous-domaine, ajoute ce sous-domaine dans Cloudflare : Email Routing, Settings, Subdomains. Sans cela, aucun email n’arrive."),
   routes.error ? empty(routes.error) : el("ul", { class: "rows" }, routes.addresses.map(item => el("li", {}, el("div", {}, el("strong", {}, item.address),
     el("span", {}, !item.enabled ? "Désactivée dans Cloudflare" : item.received ? "Arrive dans cette boîte" : "Envoyée ailleurs")))))),
        el("section", {}, el("h3", {}, "Expéditeurs bloqués"),
   el("form", { class: "inline", onsubmit: action(async () => { await api("mail/blocked", { method: "POST", body: { pattern: sender.value.trim() } }); await refresh(); }) },
     sender, el("button", { type: "submit" }, "Bloquer")),
          blocked.length ? el("ul", { class: "rows" }, blocked.map(item => el("li", {}, el("div", {}, el("strong", {}, item.pattern),
     el("span", {}, item.hits ? `${count(item.hits)} refusés, le dernier ${when(item.last_hit_at)}` : "Aucun email refusé pour le moment")),
   el("button", { type: "button", class: "quiet", onclick: action(async () => { await api("mail/blocked", { method: "POST", body: { pattern: item.pattern, blocked: false } }); await refresh(); }) }, "Débloquer")))) : empty("Aucun expéditeur bloqué.")));
    }
    try { await refresh(); } catch (error) { dialog.close(); throw error; }
  }

  showBoxes();
  showReader(null);
  loadList();
  return [pageTitle("Emails", el("button", { type: "button", onclick: action(openSettings) }, "Adresses"),
    el("button", { type: "button", onclick: action(async () => { ({ boxes, budget } = await api("mail/boxes")); showBoxes(); await loadList(); }) }, "Actualiser")), layout];
}
