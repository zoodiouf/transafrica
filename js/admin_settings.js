import { supabase } from "./supabase.js";
import { el, showStatus } from "./ui.js";
import { requireRole, field, input, parseInteger, dbMessage } from "./pro.js";
import { parseNumber } from "./labels.js";

const statusEl = document.getElementById("status");
const formEl = document.getElementById("form");
const show = (m, k) => showStatus(statusEl, m, k);

let current = null;
const dec = (n) => String(Number(n)).replace(".", ",");

function check(label) {
  const i = document.createElement("input");
  i.type = "checkbox";
  const l = el("label", "chk");
  l.append(i, document.createTextNode(" " + label));
  return { wrap: l, input: i };
}

const fHold = input("text", { mode: "numeric", max: 2 });
const fComm = input("text", { mode: "decimal", max: 5 });
const fPhone = input("tel", { max: 30, mode: "tel" });
const cSim = check("Paiements simulés actifs (réservé aux tests)");
const cBook = check("Réservations ouvertes");
const cShip = check("Envois de colis ouverts");
const saveGeneral = el("button", "btn", "Enregistrer les réglages");
saveGeneral.type = "submit";
formEl.autocomplete = "off";
formEl.append(el("h2", "h2", "Réglages généraux"),
  field("Durée de blocage des sièges (minutes, 1 à 60)", fHold),
  field("Commission par défaut de la plateforme (%)", fComm),
  field("Téléphone du support (facultatif)", fPhone),
  cSim.wrap, cBook.wrap, cShip.wrap, saveGeneral);

const fFull = input("text", { mode: "numeric", max: 3 });
const fCut = input("text", { mode: "numeric", max: 2 });
const fLate = input("text", { mode: "decimal", max: 5 });
const explainEl = el("p", "note", "");
const saveRefund = el("button", "btn", "Enregistrer les règles de remboursement");
saveRefund.type = "submit";
const rform = el("form", "card");
rform.noValidate = true;
rform.autocomplete = "off";
rform.append(el("h2", "h2", "Règles de remboursement"),
  field("Remboursement total jusqu'à (heures avant le départ)", fFull),
  field("Annulation impossible pour le client à moins de (heures avant le départ)", fCut),
  field("Pourcentage remboursé entre les deux (%)", fLate),
  explainEl, saveRefund);
formEl.after(rform);

function explain() {
  const full = parseInteger(fFull.value, 1, 720);
  const cut = parseInteger(fCut.value, 0, 72);
  const pct = parseNumber(fLate.value);
  if (full === null || cut === null || pct === null) {
    explainEl.textContent = "";
    return;
  }
  explainEl.textContent = "Plus de " + full + " h avant le départ : 100 % remboursé. Entre " + cut + " h et " + full
    + " h : " + dec(pct) + " %. Moins de " + cut + " h : annulation impossible pour le client "
    + "(l'agence peut toujours annuler et rembourser à 100 %).";
}
for (const f of [fFull, fCut, fLate]) f.addEventListener("input", explain);

function fill() {
  fHold.value = String(current.hold_duration_minutes);
  fComm.value = dec(current.default_commission_rate);
  fPhone.value = current.support_phone || "";
  cSim.input.checked = !!current.simulated_payments_enabled;
  cBook.input.checked = !!current.bookings_enabled;
  cShip.input.checked = !!current.shipments_enabled;
  fFull.value = String(current.refund_full_hours);
  fCut.value = String(current.refund_cutoff_hours);
  fLate.value = dec(current.refund_late_percent);
  explain();
}

async function loadSettings(message) {
  const { data, error } = await supabase.from("platform_settings")
    .select("hold_duration_minutes, default_commission_rate, simulated_payments_enabled, bookings_enabled, shipments_enabled, support_phone, refund_full_hours, refund_cutoff_hours, refund_late_percent")
    .maybeSingle();
  if (error || !data) {
    if (error) console.error(error.code || error.message);
    show("Impossible de charger les réglages : " + (error ? (error.code || "") + " " + (error.message || "") : "aucune donnée"), "error");
    return false;
  }
  current = data;
  fill();
  setTimeout(fill, 300);
  show(message || "", "");
  return true;
}

formEl.addEventListener("submit", async (e) => {
  e.preventDefault();
  const hold = parseInteger(fHold.value, 1, 60);
  const comm = parseNumber(fComm.value);
  if (hold === null) return show("La durée de blocage doit être comprise entre 1 et 60 minutes.", "error");
  if (comm === null || comm < 0 || comm > 100) return show("La commission doit être comprise entre 0 et 100 %.", "error");

  const sim = cSim.input.checked, book = cBook.input.checked, ship = cShip.input.checked;
  if (sim !== current.simulated_payments_enabled) {
    const text = sim
      ? "Activer les paiements simulés ? N'importe quel client connecté pourra « payer » sans argent réel."
      : "Désactiver les paiements simulés ? Plus aucun paiement ne sera possible tant que les vrais paiements ne sont pas branchés.";
    if (!confirm(text)) return;
  }
  if (!book && current.bookings_enabled && !confirm("Fermer les réservations ? Plus aucun client ni agent ne pourra réserver.")) return;
  if (!ship && current.shipments_enabled && !confirm("Fermer les envois de colis ?")) return;

  saveGeneral.disabled = true;
  show("Enregistrement…", "");
  const { error } = await supabase.rpc("update_platform_settings", {
    p_hold_duration_minutes: hold, p_default_commission_rate: comm,
    p_simulated_payments_enabled: sim, p_bookings_enabled: book,
    p_shipments_enabled: ship, p_support_phone: fPhone.value.trim()
  });
  saveGeneral.disabled = false;
  if (error) {
    console.error(error.code || error.message);
    show(dbMessage(error, { "23514": "Valeurs invalides pour ces réglages." }), "error");
    return;
  }
  await loadSettings("Réglages enregistrés.");
});

rform.addEventListener("submit", async (e) => {
  e.preventDefault();
  const full = parseInteger(fFull.value, 1, 720);
  const cut = parseInteger(fCut.value, 0, 72);
  const pct = parseNumber(fLate.value);
  if (full === null) return show("Le délai de remboursement total doit être compris entre 1 et 720 heures.", "error");
  if (cut === null) return show("Le délai limite doit être compris entre 0 et 72 heures.", "error");
  if (pct === null || pct < 0 || pct > 100) return show("Le pourcentage doit être compris entre 0 et 100.", "error");
  if (full <= cut) return show("Le délai de remboursement total doit être supérieur au délai limite.", "error");

  saveRefund.disabled = true;
  show("Enregistrement…", "");
  const { error } = await supabase.rpc("update_refund_settings", {
    p_full_hours: full, p_cutoff_hours: cut, p_late_percent: pct
  });
  saveRefund.disabled = false;
  if (error) {
    console.error(error.code || error.message);
    show(dbMessage(error, { "23514": "Valeurs invalides pour ces règles." }), "error");
    return;
  }
  await loadSettings("Règles de remboursement enregistrées. Elles s'appliquent aux prochaines annulations.");
});

async function init() {
  const ctx = await requireRole(["SUPER_ADMIN"], "admin_settings.html");
  if (ctx.redirected) return;
  if (ctx.error) {
    show(ctx.error, "error");
    formEl.hidden = true;
    rform.hidden = true;
    return;
  }
  show("Chargement…", "");
  await loadSettings();
}

init();
