import { supabase } from "./supabase.js";
import { showStatus } from "./ui.js";

const form = document.getElementById("reset-form");
const btn = document.getElementById("submit-btn");
const statusEl = document.getElementById("status");
const show = (m, k) => showStatus(statusEl, m, k);
let shown = false;

function messageFor(error) {
  switch (error && error.code) {
    case "same_password":
      return "Choisissez un mot de passe différent de l'ancien.";
    case "weak_password":
      return "Mot de passe trop faible : utilisez au moins 8 caractères.";
    case "reauthentication_needed":
    case "session_not_found":
    case "not_authenticated":
      return "Ce lien n'est plus valide. Demandez-en un nouveau.";
    case "over_request_rate_limit":
      return "Trop de tentatives. Réessayez dans quelques minutes.";
    default:
      return "Une erreur est survenue. Réessayez dans un instant.";
  }
}

function showForm() {
  if (shown) return;
  shown = true;
  form.hidden = false;
  show("", "");
  // Retire les jetons de l'adresse affichée dans le navigateur
  try { history.replaceState(null, "", location.pathname); } catch (e) { /* facultatif */ }
}

function expired() {
  form.hidden = true;
  show("Ce lien n'est plus valide : il a expiré ou a déjà été utilisé.", "error");
}

form.addEventListener("submit", async (e) => {
  e.preventDefault();
  const p1 = document.getElementById("password").value;
  const p2 = document.getElementById("password2").value;
  if (p1.length < 8) return show("Le mot de passe doit contenir au moins 8 caractères.", "error");
  if (p1.length > 72) return show("Le mot de passe ne doit pas dépasser 72 caractères.", "error");
  if (p1 !== p2) return show("Les deux mots de passe ne sont pas identiques.", "error");

  btn.disabled = true;
  show("Enregistrement…", "");
  const { error } = await supabase.auth.updateUser({ password: p1 });
  btn.disabled = false;
  if (error) {
    console.error(error.code || error.message);
    show(messageFor(error), "error");
    return;
  }
  form.hidden = true;
  show("Mot de passe modifié. Redirection…", "");
  setTimeout(() => { location.href = "index.html"; }, 1500);
});

async function init() {
  if (!supabase) {
    show("Configuration manquante : renseignez l'adresse et la clé publique dans js/config.js.", "error");
    return;
  }
  supabase.auth.onAuthStateChange((event, session) => {
    if (event === "PASSWORD_RECOVERY" || (event === "SIGNED_IN" && session)) setTimeout(showForm, 0);
  });
  const h = new URLSearchParams(location.hash.replace(/^#/, ""));
  if (h.get("error_code") || h.get("error")) {
    expired();
    return;
  }
  show("Vérification du lien…", "");
  const { data } = await supabase.auth.getSession();
  if (data.session) {
    showForm();
    return;
  }
  setTimeout(() => { if (!shown) expired(); }, 2500);
}

init();
