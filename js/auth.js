import { supabase } from "./supabase.js";

const statusEl = document.getElementById("status");
const submitBtn = document.getElementById("submit-btn");
const NEXT_RE = /^(index|notifications|bookings|shipments|shipment_new|agency|driver|scan|agency_shipments|agency_shipment_new|agency_vehicles|agency_drivers|agency_routes|agency_trips|agency_rates|agency_team|agency_sale|agency_bookings|agency_finance|agency_register|join|admin|admin_agencies|admin_payouts|admin_users|admin_settings|admin_audit)\.html$|^(trip|booking|tickets|luggage|manifest)\.html\?id=[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const COOLDOWN_MS = 60000;
let resendUntil = 0;

function show(message, kind) {
  if (!statusEl) return;
  statusEl.textContent = message;
  statusEl.className = "status" + (kind ? " " + kind : "");
  statusEl.hidden = !message;
}

function nextPage() {
  const n = new URLSearchParams(location.search).get("next");
  return n && NEXT_RE.test(n) ? n : "index.html";
}

function messageFor(error) {
  switch (error && error.code) {
    case "invalid_credentials":
      return "E-mail ou mot de passe incorrect.";
    case "email_not_confirmed":
      return "Votre adresse e-mail n'est pas encore confirmée. Ouvrez le lien reçu par e-mail.";
    case "user_already_exists":
    case "email_exists":
      return "Cette adresse e-mail est déjà utilisée. Essayez de vous connecter.";
    case "weak_password":
      return "Mot de passe trop faible : utilisez au moins 8 caractères.";
    case "over_email_send_rate_limit":
    case "over_request_rate_limit":
    case "over_sms_send_rate_limit":
      return "Trop de tentatives. Réessayez dans quelques minutes.";
    case "signup_disabled":
      return "Les inscriptions sont momentanément fermées.";
    case "email_address_invalid":
      return "Cette adresse e-mail n'est pas acceptée.";
    case "email_address_not_authorized":
      return "L'envoi d'e-mails n'est pas encore ouvert à cette adresse.";
    default:
      return "Une erreur est survenue. Réessayez dans un instant.";
  }
}

function value(id) {
  const node = document.getElementById(id);
  return node ? node.value : "";
}

function offerResend(email) {
  const old = document.getElementById("resend-box");
  if (old) old.remove();
  const box = document.createElement("div");
  box.id = "resend-box";
  box.className = "stack";
  const b = document.createElement("button");
  b.type = "button";
  b.className = "btn btn-secondary";
  b.textContent = "Renvoyer l'e-mail de confirmation";
  b.addEventListener("click", async () => {
    if (Date.now() < resendUntil) {
      show("Patientez une minute avant de redemander un e-mail.", "error");
      return;
    }
    b.disabled = true;
    const { error } = await supabase.auth.resend({
      type: "signup", email, options: { emailRedirectTo: location.origin + "/login.html" }
    });
    if (error) {
      console.error(error.code || error.message);
      show(messageFor(error), "error");
      b.disabled = false;
      return;
    }
    resendUntil = Date.now() + COOLDOWN_MS;
    show("Si cette adresse attend une confirmation, un e-mail vient de partir. Vérifiez aussi vos courriers indésirables.", "");
    setTimeout(() => { b.disabled = false; }, COOLDOWN_MS);
  });
  box.append(b);
  statusEl.after(box);
}

async function init() {
  if (!supabase) {
    show("Configuration manquante : renseignez l'adresse et la clé publique dans js/config.js.", "error");
    return;
  }

  const { data } = await supabase.auth.getSession();
  if (data.session) {
    location.replace(nextPage());
    return;
  }

  const hash = new URLSearchParams(location.hash.replace(/^#/, ""));
  if (hash.get("error_code") || hash.get("error")) {
    show("Ce lien n'est plus valide : il a expiré ou a déjà été utilisé. Connectez-vous : si votre adresse n'est pas confirmée, vous pourrez renvoyer l'e-mail.", "error");
  }

  const loginForm = document.getElementById("login-form");
  if (loginForm) {
    loginForm.addEventListener("submit", async (e) => {
      e.preventDefault();
      const email = value("email").trim();
      const password = value("password");
      if (!email || !password) {
        show("Saisissez votre e-mail et votre mot de passe.", "error");
        return;
      }
      submitBtn.disabled = true;
      show("Connexion en cours…", "");
      const { error } = await supabase.auth.signInWithPassword({ email, password });
      submitBtn.disabled = false;
      if (error) {
        console.error(error.code || error.message);
        show(messageFor(error), "error");
        if (error.code === "email_not_confirmed") offerResend(email);
        return;
      }
      location.href = nextPage();
    });
  }

  const signupForm = document.getElementById("signup-form");
  if (signupForm) {
    signupForm.addEventListener("submit", async (e) => {
      e.preventDefault();
      const fullName = value("full_name").trim();
      const phone = value("phone").trim();
      const email = value("email").trim();
      const password = value("password");
      const password2 = value("password2");

      if (fullName.length < 2 || fullName.length > 100) {
        show("Saisissez votre nom complet (2 à 100 caractères).", "error");
        return;
      }
      if (!/^\+?[0-9 ]{8,20}$/.test(phone)) {
        show("Saisissez un numéro de téléphone valide, par exemple +221 77 000 00 00.", "error");
        return;
      }
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
        show("Saisissez une adresse e-mail valide.", "error");
        return;
      }
      if (password.length < 8) {
        show("Le mot de passe doit contenir au moins 8 caractères.", "error");
        return;
      }
      if (password !== password2) {
        show("Les deux mots de passe ne sont pas identiques.", "error");
        return;
      }

      submitBtn.disabled = true;
      show("Création du compte…", "");
      const { data: res, error } = await supabase.auth.signUp({
        email,
        password,
        options: {
          data: { full_name: fullName, phone },
          emailRedirectTo: location.origin + "/login.html"
        }
      });
      submitBtn.disabled = false;
      if (error) {
        console.error(error.code || error.message);
        show(messageFor(error), "error");
        return;
      }
      if (res.session) {
        location.href = nextPage();
        return;
      }
      // Même message, que l'adresse soit nouvelle ou déjà utilisée
      show("Presque terminé : si cette adresse n'a pas encore de compte, un e-mail de confirmation vient de partir. Ouvrez le lien pour activer votre compte. Si elle en a déjà un, connectez-vous ou utilisez « Mot de passe oublié ».", "");
      offerResend(email);
    });
  }
}

init();
