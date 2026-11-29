import { supabase } from "./supabase.js";
import { el, showStatus, fmtDate, fmtMoney } from "./ui.js";
import { requireRole, field, input, select, btn, dbMessage } from "./pro.js";

const STATUS = { REQUESTED: "Demandé", APPROVED: "Approuvé", PAID: "Payé", REJECTED: "Refusé" };
const BADGE = { REQUESTED: "low", APPROVED: "low", PAID: "ok", REJECTED: "full" };
const METHODS = [["Virement", "Virement bancaire"], ["Wave", "Wave"], ["Orange Money", "Orange Money"],
  ["Free Money", "Free Money"], ["Espèces", "Espèces"]];

const statusEl = document.getElementById("status");
const formEl = document.getElementById("form");
const listEl = document.getElementById("list");
const show = (m, k) => showStatus(statusEl, m, k);

let agencyName = new Map();

const filterSel = select([["OPEN", "Ouverts (à traiter)"], ["ALL", "Tous"], ["PAID", "Payés"], ["REJECTED", "Refusés"]], "OPEN");
formEl.append(field("Afficher", filterSel));
formEl.addEventListener("submit", (e) => e.preventDefault());
filterSel.addEventListener("change", () => load());

function openPanel(li, build) {
  const old = li.querySelector(".edit-panel");
  if (old) {
    old.remove();
    return;
  }
  const box = el("div", "edit-panel");
  build(box);
  box.append(btn("Fermer", "btn-secondary", () => box.remove()));
  li.append(box);
}

async function decide(b, args, okMessage) {
  b.disabled = true;
  const { error } = await supabase.rpc("review_payout", args);
  if (error) {
    console.error(error.code || error.message);
    show(dbMessage(error), "error");
    b.disabled = false;
    return;
  }
  await load(okMessage);
}

async function detail(p, holder, button) {
  if (!holder.hidden) {
    holder.hidden = true;
    button.textContent = "Voir le détail";
    return;
  }
  button.disabled = true;
  const c = await supabase.from("commissions")
    .select("payment_id, gross_amount, commission_amount, agency_net_amount").eq("payout_id", p.id);
  if (c.error) {
    console.error(c.error.code || c.error.message);
    show("Impossible de charger le détail. Réessayez dans un instant.", "error");
    button.disabled = false;
    return;
  }
  let refs = new Map();
  const pids = (c.data || []).map((x) => x.payment_id);
  if (pids.length) {
    const pay = await supabase.from("payments").select("id, booking_id").in("id", pids);
    if (!pay.error) {
      const bids = pay.data.map((x) => x.booking_id).filter(Boolean);
      const bk = bids.length ? await supabase.from("bookings").select("id, reference").in("id", bids) : { data: [] };
      const bmap = new Map((bk.data || []).map((x) => [x.id, x.reference]));
      refs = new Map(pay.data.map((x) => [x.id, bmap.get(x.booking_id) || "Paiement"]));
    }
  }
  holder.replaceChildren(...(c.data || []).map((x) => el("li", "meta",
    (refs.get(x.payment_id) || "Paiement") + " · ventes " + fmtMoney(x.gross_amount)
    + " · commission " + fmtMoney(x.commission_amount) + " · net " + fmtMoney(x.agency_net_amount))));
  if (!c.data || !c.data.length) holder.replaceChildren(el("li", "meta", "Aucune ligne rattachée."));
  holder.hidden = false;
  button.disabled = false;
  button.textContent = "Masquer le détail";
}

function card(p) {
  const li = el("li", "trip");
  const top = el("div", "trip-top");
  top.append(el("span", "agency", agencyName.get(p.agency_id) || "Agence"),
    el("span", "badge " + (BADGE[p.status] || "neutral"), STATUS[p.status] || p.status));
  li.append(top,
    el("div", "price-line", "À reverser : " + fmtMoney(p.net_amount)),
    el("div", "meta", "Ventes " + fmtMoney(p.total_gross) + " · commission " + fmtMoney(p.total_commission)),
    el("div", "meta", "Demandé le " + fmtDate.format(new Date(p.created_at))));
  if (p.status === "PAID") li.append(el("div", "meta", "Payé par " + (p.method || "") + " · référence " + (p.reference || "")));
  if (p.notes) li.append(el("div", "meta", "Note : " + p.notes));

  const holder = el("ul", "plain detail-list");
  holder.hidden = true;
  li.append(btn("Voir le détail", "btn-secondary", (b) => detail(p, holder, b)), holder);

  if (p.status === "REQUESTED") {
    li.append(btn("Approuver", "", async (b) => {
      if (!confirm("Approuver le reversement de " + fmtMoney(p.net_amount) + " à cette agence ?")) return;
      await decide(b, { p_payout_id: p.id, p_decision: "APPROVE", p_method: null, p_reference: null, p_notes: null },
        "Reversement approuvé. L'agence est prévenue.");
    }));
  }
  if (p.status === "APPROVED") {
    li.append(btn("Marquer comme payé", "", () => openPanel(li, (box) => {
      const method = select(METHODS);
      const ref = input("text", { max: 60, placeholder: "Numéro de virement ou de transaction" });
      const note = input("text", { max: 300 });
      box.append(field("Mode de paiement", method), field("Référence du paiement", ref), field("Note (facultatif)", note),
        btn("Confirmer le paiement", "", async (b) => {
          const r = ref.value.trim();
          if (r.length < 3) return show("Saisissez la référence du paiement.", "error");
          if (!confirm("Confirmer que " + fmtMoney(p.net_amount) + " ont bien été payés ?")) return;
          await decide(b, { p_payout_id: p.id, p_decision: "MARK_PAID", p_method: method.value, p_reference: r,
            p_notes: note.value.trim() || null }, "Reversement marqué comme payé. L'agence est prévenue.");
        }));
    })));
  }
  if (p.status === "REQUESTED" || p.status === "APPROVED") {
    li.append(btn("Refuser", "btn-danger", () => openPanel(li, (box) => {
      const note = input("text", { max: 300, placeholder: "Motif du refus" });
      box.append(field("Motif (facultatif)", note),
        btn("Confirmer le refus", "btn-danger", async (b) => {
          await decide(b, { p_payout_id: p.id, p_decision: "REJECT", p_method: null, p_reference: null,
            p_notes: note.value.trim() || null }, "Reversement refusé. Les commissions sont libérées.");
        }));
    })));
  }
  return li;
}

async function load(message) {
  let q = supabase.from("payouts")
    .select("id, agency_id, status, net_amount, total_gross, total_commission, method, reference, notes, created_at")
    .order("created_at", { ascending: false }).limit(50);
  if (filterSel.value === "OPEN") q = q.in("status", ["REQUESTED", "APPROVED"]);
  else if (filterSel.value !== "ALL") q = q.eq("status", filterSel.value);
  const { data, error } = await q;
  if (error) {
    console.error(error.code || error.message);
    show("Impossible de charger les reversements. Réessayez dans un instant.", "error");
    return;
  }
  listEl.replaceChildren(...(data || []).map(card));
  if (!data || !data.length) listEl.replaceChildren(el("li", "note", "Aucun reversement dans cette liste."));
  show(message || "", "");
}

async function init() {
  const ctx = await requireRole(["SUPER_ADMIN"], "admin_payouts.html");
  if (ctx.redirected) return;
  if (ctx.error) {
    show(ctx.error, "error");
    formEl.hidden = true;
    return;
  }
  const a = await supabase.from("agencies").select("id, name");
  if (!a.error) agencyName = new Map(a.data.map((x) => [x.id, x.name]));
  show("Chargement…", "");
  await load();
}

init();
