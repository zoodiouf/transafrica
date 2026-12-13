import { supabase } from "./supabase.js";
import { showStatus } from "./ui.js";

const form = document.getElementById("forgot-form");
const input = document.getElementById("email");
const btn = document.getElementById("submit-btn");
const statusEl = document.getElementById("status");
const show = (m, k) => showStatus(statusEl, m, k);

function cooldown(seconds) {
  let left = seconds;
  btn.disabled = true;
  const tick = () => {
    if (left <= 0) {
      btn.disabled = false;
      btn.textContent = "Envoyer le lien";
      return;
    }
    btn.textContent = "Patientez " + left + " s";
    left -= 1;
    setTimeout(tick, 1000);
  };
  tick();
}

form.addEventListener("submit", async (e) => {
  e.preventDefault();
  const email = input.value.trim().toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || email.length > 254) {
    show("Saisissez une adresse e-mail valide.", "error");
    return;
  }
  btn.disabled = true;
  show("Envoi en cours…", "");
  const { error } = await supabase.auth.resetPasswordForEmail(email, {
    redirectTo: location.origin + "/reset_password.html"
  });
  if (error) {
    console.error(error.code || error.message);
    btn.disabled = false;
    const c = error.code || "";
    if (c === "over_email_send_rate_limit" || c === "over_request_rate_limit") {
      show("Trop de demandes. Réessayez dans quelques minutes.", "error");
    } else if (c === "email_address_not_authorized") {
      show("L'envoi d'e-mails n'est pas encore ouvert à cette adresse.", "error");
    } else {
      show("Une erreur est survenue. Réessayez dans un instant.", "error");
    }
    return;
  }
  // Même message, que l'adresse ait un compte ou non
  show("Si cette adresse correspond à un compte, un e-mail vient de partir. Pensez à vérifier vos courriers indésirables.", "");
  cooldown(60);
});

if (!supabase) {
  show("Configuration manquante : renseignez l'adresse et la clé publique dans js/config.js.", "error");
  form.hidden = true;
}
