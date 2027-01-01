const MESSAGES = {
  sign_in_refused: "Connexion refusée. Vérifie chaque élément, y compris le fichier-clé ou le certificat.",
  address_blocked: "Trop d’essais : cette adresse est bloquée pour le moment.",
  admin_not_configured: "Les secrets de l’administration ne sont pas encore installés.",
  sign_in_required: "La session est terminée. Reconnecte-toi.",
  recent_sign_in_required: "Par sécurité, déconnecte-toi puis reconnecte-toi avant ce changement.",
  passkey_invalid: "Cette passkey n’a pas pu être vérifiée.",
  passkey_exists: "Cette passkey est déjà enregistrée.",
  cloudflare_token_missing: "Le secret ADMIN_CLOUDFLARE_TOKEN n’est pas installé.",
  cloudflare_permission_missing: "Le token Cloudflare n’a pas la permission nécessaire.",
  cloudflare_unavailable: "Cloudflare n’a pas répondu correctement.",
  address_invalid: "Cette adresse n’est pas valide.",
  address_exists: "Cette adresse reçoit déjà des emails.",
  address_is_yours: "C’est ton adresse actuelle : tu te bloquerais toi-même.",
  subdomain_invalid: "Un sous-domaine contient des lettres, des chiffres et des tirets, et commence par une lettre.",
  subdomain_too_deep: "Trois niveaux de sous-domaine au maximum.",
  subdomain_reserved: "Ce nom est réservé.",
  sender_invalid: "Écris une adresse complète, ou @domaine.fr pour tout un domaine.",
  mail_not_found: "Cet email n’existe plus.",
  attachment_not_found: "Cette pièce jointe n’a pas été gardée.",
};

/** Called when the session ends while the page is open. */
let onSignedOut = () => {};
export const whenSignedOut = (callback) => { onSignedOut = callback; };

export async function api(path, { method = "GET", body } = {}) {
  let response;
  try {
    response = await fetch(`/api/${path}`, {
      method, cache: "no-store", credentials: "same-origin",
      ...(method === "GET" ? {} : { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body || {}) }),
    });
  } catch { throw new Error("Connexion impossible. Vérifie le réseau."); }
  const result = await response.json().catch(() => null);
  if (response.ok && result) return result;
  if (result?.error === "sign_in_required") onSignedOut();
  throw Object.assign(new Error(MESSAGES[result?.error] || "Le service n’a pas répondu correctement. Réessaie dans un instant."), { code: result?.error });
}

export const query = (values) => new URLSearchParams(Object.entries(values).filter(([, value]) => value)).toString();

// ---------- Passkeys ----------
const toBytes = (text) => Uint8Array.from(atob(text.replaceAll("-", "+").replaceAll("_", "/")), char => char.charCodeAt(0));
const toText = (buffer) => btoa(String.fromCharCode(...new Uint8Array(buffer))).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
const descriptors = (ids) => ids.map(id => ({ type: "public-key", id: toBytes(id) }));

async function askDevice(request) {
  try { return await request(); }
  catch (error) {
    if (error.name === "InvalidStateError") throw new Error(MESSAGES.passkey_exists);
    throw new Error(error.name === "NotAllowedError" ? "La passkey a été annulée." : "Cet appareil n’a pas pu utiliser la passkey.");
  }
}

export async function signInWithPasskey(username, password) {
  const start = await api("session/start", { method: "POST", body: { method: "passkey", username, password } });
  const credential = await askDevice(() => navigator.credentials.get({
    publicKey: {
      challenge: toBytes(start.challenge), rpId: start.rpId, allowCredentials: descriptors(start.credentials),
      userVerification: "required", timeout: 120_000,
    },
  }));
  return api("session/passkey", {
    method: "POST",
    body: {
      ticket: start.ticket,
      credential: {
 id: credential.id, clientDataJSON: toText(credential.response.clientDataJSON),
        authenticatorData: toText(credential.response.authenticatorData), signature: toText(credential.response.signature),
      },
    },
  });
}

export async function createPasskey(name) {
  const start = await api("security/passkeys/start", { method: "POST" });
  const credential = await askDevice(() => navigator.credentials.create({
    publicKey: {
      challenge: toBytes(start.challenge), rp: { id: start.rpId, name: "Administration Lumaris" },
      user: { id: new TextEncoder().encode("lumaris-admin"), name: start.username, displayName: start.username },
      pubKeyCredParams: [{ type: "public-key", alg: -7 }], excludeCredentials: descriptors(start.exclude),
      authenticatorSelection: { residentKey: "preferred", userVerification: "required" }, attestation: "none", timeout: 120_000,
    },
  }));
  return api("security/passkeys", {
    method: "POST",
    body: {
      ticket: start.ticket, name,
      credential: {
        id: credential.id, clientDataJSON: toText(credential.response.clientDataJSON),
        authenticatorData: toText(credential.response.getAuthenticatorData()), publicKey: toText(credential.response.getPublicKey()),
      },
    },
  });
}
