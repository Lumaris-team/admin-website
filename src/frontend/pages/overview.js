import { api } from "../lib/api.js";
import { count, el, pageTitle } from "../lib/ui.js";
import { journal } from "./security.js";

const figure = (href, value, label, note, alert = false) => el("a", { class: alert ? "figure alert" : "figure", href },
  el("strong", {}, value), el("span", {}, label), note && el("small", {}, note));

export async function overviewPage() {
  // One unavailable service must not hide the others.
  const [boxes, workers, security] = await Promise.all(["mail/boxes", "workers", "security"].map(path => api(path).catch(() => null)));
  const unread = boxes?.boxes.reduce((sum, box) => sum + box.unread, 0);
  const requests = workers?.workers.reduce((sum, worker) => sum + worker.requests, 0);
  const errors = workers?.workers.reduce((sum, worker) => sum + worker.errors, 0);
  const missing = "Indisponible pour le moment";
  const statistics = workers?.statistics;
  return [
    pageTitle("Aperçu"),
    el("section", { class: "figures", "aria-label": "Chiffres" },
      figure("#/mail", boxes ? count(unread) : "–", unread === 1 ? "email non lu" : "emails non lus", !boxes && missing),
      figure("#/workers", statistics ? count(requests) : "–", "requêtes en 24 h", !statistics && missing),
      figure("#/workers", statistics ? count(errors) : "–", "erreurs en 24 h", !statistics && missing, errors > 0),
      figure("#/security", security ? count(security.blocked.length) : "–", "adresses bloquées", !security && missing)),
    security && el("section", {}, el("h2", {}, "Activité récente"), journal(security.log.slice(0, 8))),
  ].filter(Boolean);
}
