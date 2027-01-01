// Small helpers shared by the pages. Text always goes through the DOM, never
// through innerHTML: an email subject cannot become markup.

/** el("button", { class: "primary", onclick }, "Texte", otherNode) */
export function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [name, value] of Object.entries(props)) {
    if (value === undefined || value === null || value === false) continue;
    if (name.startsWith("on")) node.addEventListener(name.slice(2), value);
    else if (name === "class") node.className = value;
    else if (name === "value") node.value = value;
    else node.setAttribute(name, value === true ? "" : value);
  }
  node.append(...children.flat(3).filter(child => child !== null && child !== undefined && child !== false));
  return node;
}

const ICONS = {
  overview: "M4 13h6V4H4zM14 20h6V4h-6zM4 20h6v-4H4z",
  mail: "M3.5 6h17v12h-17zM4 6.5l8 6.5 8-6.5",
  workers: "M8 4l-5 8 5 8M16 4l5 8-5 8M13.5 4l-3 16",
  security: "M12 3l7.5 3v5.5c0 4.5-3 7.8-7.5 9.5-4.500-1.700-7.500-5-7.500-9.500V6z",
  star: "M12 4l2.400 5.200 5.600.700-4.100 3.900 1.100 5.600-5-2.800-5 2.800 1.100-5.600L4 9.900l5.600-.700z",
  back: "M15 5l-7 7 7 7",
  clip: "M18.500 11.500l-7 7a4.200 4.200 0 01-6-6l7.500-7.500a2.800 2.800 0 014 4l-7.300 7.300a1.400 1.400 0 01-2-2l6.500-6.500",
};

export function icon(name) {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("aria-hidden", "true");
  svg.classList.add("icon");
  const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
  path.setAttribute("d", ICONS[name]);
  svg.append(path);
  return svg;
}

let toastTimer = 0;
export function toast(text, isError = false) {
  const node = document.getElementById("toast");
  node.textContent = text;
  node.className = isError ? "visible error" : "visible";
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { node.className = ""; }, isError ? 7000 : 3500);
}

/** Runs an action from a button: disabled meanwhile, errors shown once. */
export const action = (run) => async (event) => {
  event.preventDefault();
  const button = event.submitter || event.currentTarget;
  if (button.disabled) return;
  button.disabled = true;
  try { await run(event); }
  catch (error) { toast(error.message, true); }
  finally { button.disabled = false; }
};

const number = new Intl.NumberFormat("fr-FR");
export const count = (value) => number.format(value || 0);

export function size(bytes) {
  const [value, unit] = bytes >= 1024 ** 2 ? [bytes / 1024 ** 2, "Mo"] : bytes >= 1024 ? [bytes / 1024, "Ko"] : [bytes || 0, "octets"];
  return `${value.toLocaleString("fr-FR", { maximumFractionDigits: value < 10 ? 1 : 0 })} ${unit}`;
}

export function when(value, { full = false } = {}) {
  const date = new Date(value);
  if (!value || Number.isNaN(date.getTime())) return "Date inconnue";
  if (full) return date.toLocaleString("fr-FR", { dateStyle: "full", timeStyle: "short" });
  const today = new Date().toDateString() === date.toDateString();
  if (today) return date.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });
  const sameYear = new Date().getFullYear() === date.getFullYear();
  return date.toLocaleDateString("fr-FR", { day: "numeric", month: "short", ...(sameYear ? {} : { year: "numeric" }) });
}

export const pageTitle = (title, ...actions) => el("header", { class: "page-title" }, el("h1", {}, title), el("div", { class: "actions" }, actions));
export const empty = (text) => el("p", { class: "empty" }, text);
export const loading = () => el("p", { class: "empty", role: "status" }, "Chargement…");
