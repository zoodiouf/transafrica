import { supabase } from "./supabase.js";
import { el, showStatus } from "./ui.js";
import { requireRole, field, select, btn } from "./pro.js";

const ACTIONS = {
  LOGIN: "Connexion", ROLE_CHANGED: "Rôle modifié", BOOKING_CREATED: "Réservation créée",
  BOOKING_CANCELLED: "Réservation annulée", PAYMENT_CONFIRMED: "Paiement confirmé",
  TICKET_VALIDATED: "Billet validé", TICKET_REJECTED: "Billet refusé",
  AGENCY_REGISTERED: "Demande d'agence", AGENCY_APPROVED: "Agence approuvée",
  AGENCY_REJECTED: "Agence refusée", AGENCY_SUSPENDED: "Agence suspendue",
  AGENCY_REACTIVATED: "Agence réactivée", MEMBER_INVITED: "Membre invité",
  MEMBER_JOINED: "Membre arrivé", MEMBER_REMOVED: "Membre retiré",
  USER_SUSPENDED: "Compte suspendu", USER_REACTIVATED: "Compte réactivé",
  PICKUP_CODE_RESET: "Code de retrait régénéré", PAYOUT_REQUESTED: "Reversement demandé",
  PAYOUT_PROCESSED: "Reversement traité", SETTING_CHANGED: "Réglage modifié",
  TRIP_CANCELLED: "Départ annulé", REFUND_ISSUED: "Remboursement",
  COUNTER_SALE: "Vente au guichet", CASH_RECORDED: "Espèces encaissées"
};
const PAGE = 30;
const fmt = new Intl.DateTimeFormat("fr-FR", {
  timeZone: "Africa/Dakar", day: "2-digit", month: "2-digit", year: "numeric",
  hour: "2-digit", minute: "2-digit"
});

const statusEl = document.getElementById("status");
const formEl = document.getElementById("form");
const listEl = document.getElementById("list");
const show = (m, k) => showStatus(statusEl, m, k);

let agencyName = new Map();
let actorName = new Map();
let cursor = null;

const actionSel = select([["", "Toutes les actions"],
  ...Object.entries(ACTIONS).sort((a, b) => a[1].localeCompare(b[1], "fr"))]);
const agencySel = select([["", "Toutes les agences"]]);
formEl.append(field("Action", actionSel), field("Agence", agencySel));
formEl.addEventListener("submit", (e) => e.preventDefault());

const moreBtn = btn("Charger plus", "btn-secondary", () => fetchPage(false));
moreBtn.hidden = true;
listEl.after(moreBtn);

function item(a) {
  const li = el("li", "trip");
  const top = el("div", "trip-top");
  top.append(el("span", "agency", ACTIONS[a.action] || a.action), el("span", "meta", fmt.format(new Date(a.created_at))));
  li.append(top,
    el("div", "meta", "Par " + (a.actor_id ? (actorName.get(a.actor_id) || "?") : "le système")
      + (a.agency_id ? " · " + (agencyName.get(a.agency_id) || "") : "")),
    el("div", "meta", a.entity_type + " " + String(a.entity_id).slice(0, 8)));
  if (a.details) li.append(el("div", "meta", a.details));
  return li;
}

async function fetchPage(reset) {
  if (reset) {
    cursor = null;
    listEl.replaceChildren();
  }
  let q = supabase.from("audit_logs")
    .select("id, actor_id, action, agency_id, entity_type, entity_id, details, created_at")
    .order("created_at", { ascending: false }).order("id", { ascending: false }).limit(PAGE);
  if (actionSel.value) q = q.eq("action", actionSel.value);
  if (agencySel.value) q = q.eq("agency_id", agencySel.value);
  if (cursor) {
    q = q.or("created_at.lt." + cursor.created_at + ",and(created_at.eq." + cursor.created_at + ",id.lt." + cursor.id + ")");
  }
  moreBtn.disabled = true;
  const { data, error } = await q;
  moreBtn.disabled = false;
  if (error) {
    console.error(error.code || error.message);
    show("Impossible de charger le journal. Réessayez dans un instant.", "error");
    return;
  }
  const rows = data || [];
  const missing = [...new Set(rows.map((r) => r.actor_id).filter((id) => id && !actorName.has(id)))];
  if (missing.length) {
    const p = await supabase.from("profiles").select("id, full_name").in("id", missing);
    if (!p.error) for (const x of p.data) actorName.set(x.id, x.full_name || "(sans nom)");
  }
  listEl.append(...rows.map(item));
  if (rows.length) cursor = { created_at: rows[rows.length - 1].created_at, id: rows[rows.length - 1].id };
  moreBtn.hidden = rows.length < PAGE;
  if (!listEl.children.length) listEl.replaceChildren(el("li", "note", "Aucun événement dans cette liste."));
  show("", "");
}

actionSel.addEventListener("change", () => fetchPage(true));
agencySel.addEventListener("change", () => fetchPage(true));

async function init() {
  const ctx = await requireRole(["SUPER_ADMIN"], "admin_audit.html");
  if (ctx.redirected) return;
  if (ctx.error) {
    show(ctx.error, "error");
    formEl.hidden = true;
    return;
  }
  const a = await supabase.from("agencies").select("id, name").order("name");
  if (!a.error) {
    agencyName = new Map(a.data.map((x) => [x.id, x.name]));
    for (const x of a.data) agencySel.append(new Option(x.name, x.id));
  }
  show("Chargement…", "");
  await fetchPage(true);
}

init();
