import { api } from "../lib/api.js";
import { count, el, empty, pageTitle, when } from "../lib/ui.js";

const milliseconds = (value) => value === null ? "–" : `${value.toLocaleString("fr-FR", { maximumFractionDigits: 1 })} ms`;

export async function workersPage() {
  const { workers, statistics } = await api("workers");
  const cell = (label, value, extra = "") => el("td", { "data-label": label, class: extra }, value);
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
  ];
}
