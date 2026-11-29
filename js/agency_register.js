import { supabase } from "./supabase.js";
import { el, showStatus, fmtDate, userMessage, requireSession } from "./ui.js";

const $ = (id) => document.getElementById(id);
const statusEl = $("status"), existing = $("existing"), form = $("register-form");
const submitBtn = $("submit-btn"), countrySel = $("country"), citySel = $("city");
const STATUS = { PENDING: "en attente d'examen", ACTIVE: "approuvée", SUSPENDED: "suspendue", REJECTED: "refusée" };
const show = (m, k) => showStatus(statusEl, m, k);

async function fillCities() {
  citySel.replaceChildren(new Option("Choisir une ville", ""));
  if (!countrySel.value) return;
  const { data, error } = await supabase.from("cities").select("id, name")
    .eq("country_id", countrySel.value).eq("is_active", true).order("name");
  if (error) {
    console.error(error.code || error.message);
    show("Impossible de charger les villes. Réessayez dans un instant.", "error");
    return;
  }
  for (const c of data) citySel.append(new Option(c.name, c.id));
}
countrySel.addEventListener("change", fillCities);

form.addEventListener("submit", async (e) => {
  e.preventDefault();
  const name = $("name").value.trim(), phone = $("phone").value.trim(), email = $("email").value.trim();
  if (name.length < 2) return show("Saisissez le nom de l'agence.", "error");
  if (!countrySel.value || !citySel.value) return show("Choisissez le pays et la ville.", "error");
  if (!/^\+?[0-9 ]{8,20}$/.test(phone)) return show("Saisissez un téléphone valide, par exemple +221 77 000 00 00.", "error");
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return show("Saisissez une adresse e-mail valide.", "error");

  submitBtn.disabled = true;
  show("Envoi de la demande…", "");
  const { error } = await supabase.rpc("register_agency", {
    p_name: name,
    p_legal_name: $("legal").value.trim() || null,
    p_country_id: countrySel.value,
    p_city_id: citySel.value,
    p_address: $("address").value.trim() || null,
    p_phone: phone,
    p_email: email,
    p_registration_number: $("rccm").value.trim() || null
  });
  submitBtn.disabled = false;
  if (error) {
    console.error(error.code || error.message);
    show(userMessage(error), "error");
    return;
  }
  form.hidden = true;
  existing.replaceChildren(
    el("p", "ok-text", "Demande envoyée."),
    el("p", "note", "L'agence « " + name + " » est en attente d'examen. Vous serez prévenu dans l'application (cloche en haut de page)."));
  existing.hidden = false;
  show("", "");
});

async function init() {
  if (!supabase) {
    show("Configuration manquante : renseignez l'adresse et la clé publique dans js/config.js.", "error");
    return;
  }
  const session = await requireSession(supabase, "agency_register.html");
  if (!session) return;

  const { data: p, error: pe } = await supabase.from("profiles")
    .select("role, agency_id").eq("id", session.user.id).maybeSingle();
  if (pe || !p) {
    if (pe) console.error(pe.code || pe.message);
    show("Impossible de charger votre profil. Réessayez dans un instant.", "error");
    return;
  }
  if (p.role !== "CUSTOMER" || p.agency_id) {
    show("Votre compte est déjà rattaché à une agence ou à la plateforme : vous ne pouvez pas déposer une nouvelle demande.", "");
    return;
  }

  const mine = await supabase.from("agencies").select("name, status, created_at")
    .eq("owner_id", session.user.id).order("created_at", { ascending: false }).limit(1);
  const last = !mine.error && mine.data && mine.data[0];
  if (last) {
    existing.replaceChildren(
      el("p", "ok-text", "Votre dernière demande"),
      el("div", "route", last.name),
      el("div", "meta", "Statut : " + (STATUS[last.status] || last.status) + " · déposée le " + fmtDate.format(new Date(last.created_at))));
    existing.hidden = false;
    if (last.status !== "REJECTED") return;
    existing.append(el("p", "note", "Vous pouvez déposer une nouvelle demande ci-dessous."));
  }

  const { data: countries, error } = await supabase.from("countries")
    .select("id, name").eq("is_active", true).order("name");
  if (error) {
    console.error(error.code || error.message);
    show("Impossible de charger les pays. Réessayez dans un instant.", "error");
    return;
  }
  for (const c of countries) countrySel.append(new Option(c.name, c.id));
  await fillCities();
  form.hidden = false;
}

init();
