import { supabase } from "./supabase.js";
import { el, showStatus, fmtMoney } from "./ui.js";
import { requireRole } from "./pro.js";

const statusEl = document.getElementById("status");
const statsEl = document.getElementById("stats");
const linksEl = document.getElementById("admin-links");
const show = (m, k) => showStatus(statusEl, m, k);

function tile(label, value) {
  const d = el("div", "stat");
  d.append(el("div", "stat-value", value), el("div", "stat-label", label));
  return d;
}

async function init() {
  const ctx = await requireRole(["SUPER_ADMIN"], "admin.html");
  if (ctx.redirected) return;
  if (ctx.error) {
    show(ctx.error, "error");
    return;
  }
  linksEl.hidden = false;
  show("Chargement…", "");
  const { data, error } = await supabase.rpc("get_stats");
  if (error || !data) {
    if (error) console.error(error.code || error.message);
    show("Impossible de charger les statistiques. Réessayez dans un instant.", "error");
    return;
  }
  const n = (k) => Number(data[k]) || 0;
  statsEl.replaceChildren(
    tile("Agences actives", String(n("agencies_active"))),
    tile("Demandes d'agence en attente", String(n("agencies_pending"))),
    tile("Reversements ouverts", n("payouts_open_count") + " (" + fmtMoney(n("payouts_open_net")) + ")"),
    tile("Utilisateurs", String(n("users_total"))),
    tile("Chiffre d'affaires net", fmtMoney(n("revenue_gross"))),
    tile("Commission de la plateforme", fmtMoney(n("commission_total"))),
    tile("Remboursé", fmtMoney(n("refunded_total"))),
    tile("Réservations confirmées", String(n("bookings_confirmed"))));
  statsEl.hidden = false;
  show("", "");
}

init();
