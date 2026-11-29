import { supabase } from "./supabase.js";
import { el, showStatus, fmtDate } from "./ui.js";
import { requireRole, field, input, select, btn, dbMessage } from "./pro.js";
import { parseNumber } from "./labels.js";

const STATUS = { PENDING: "En attente", ACTIVE: "Active", SUSPENDED: "Suspendue", REJECTED: "Refusée" };
const BADGE = { PENDING: "low", ACTIVE: "ok", SUSPENDED: "full", REJECTED: "full" };

const statusEl = document.getElementById("status");
const formEl = document.getElementById("form");
const listEl = document.getElementById("list");
const show = (m, k) => showStatus(statusEl, m, k);

let cityName = new Map();
let defaultRate = 10;

const filterSel = select([["PENDING", "En attente"], ["ACTIVE", "Actives"], ["SUSPENDED", "Suspendues"],
  ["REJECTED", "Refusées"], ["ALL", "Toutes"]], "PENDING");
formEl.append(field("Afficher", filterSel));
formEl.addEventListener("submit", (e) => e.preventDefault());
filterSel.addEventListener("change", () => load());

const pct = (n) => String(Number(n)).replace(".", ",") + " %";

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

function parseRate(raw) {
  const v = raw.trim();
  if (v === "") return { ok: true, value: null };
  const n = parseNumber(v);
  return n === null || n < 0 || n > 100 ? { ok: false } : { ok: true, value: n };
}

async function act(b, request, okMessage) {
  b.disabled = true;
  const { error } = await request;
  if (error) {
    console.error(error.code || error.message);
    show(dbMessage(error), "error");
    b.disabled = false;
    return;
  }
  await load(okMessage);
}

function card(a, owner) {
  const li = el("li", "trip");
  const top = el("div", "trip-top");
  top.append(el("span", "agency", a.name),
    el("span", "badge " + (BADGE[a.status] || "neutral"), STATUS[a.status] || a.status));
  li.append(top);
  if (a.legal_name) li.append(el("div", "meta", a.legal_name));
  li.append(
    el("div", "meta", (cityName.get(a.city_id) || "?") + (a.address ? " · " + a.address : "")),
    el("div", "meta", (a.phone || "") + " · " + (a.email || "")),
    el("div", "meta", "RCCM / NINEA : " + (a.registration_number || "non renseigné")),
    el("div", "meta", "Demande du " + fmtDate.format(new Date(a.created_at))));
  if (owner) {
    li.append(el("div", "meta", "Propriétaire : " + (owner.full_name || "?") + " · " + (owner.email || "") + " · " + (owner.phone || "")));
  }
  if (a.status === "ACTIVE" || a.status === "SUSPENDED") {
    li.append(el("div", "meta", a.commission_rate === null
      ? "Commission : taux par défaut (" + pct(defaultRate) + ")"
      : "Commission : " + pct(a.commission_rate)));
  }

  if (a.status === "PENDING") {
    li.append(
      btn("Approuver", "", () => openPanel(li, (box) => {
        const rate = input("text", { mode: "decimal", max: 5, placeholder: "Vide = taux par défaut (" + pct(defaultRate) + ")" });
        const note = input("text", { max: 200 });
        box.append(field("Commission de la plateforme en % (facultatif)", rate), field("Note (facultatif)", note),
          btn("Confirmer l'approbation", "", async (b) => {
            const r = parseRate(rate.value);
            if (!r.ok) return show("La commission doit être comprise entre 0 et 100.", "error");
            await act(b, supabase.rpc("review_agency", {
              p_agency_id: a.id, p_approve: true, p_commission_rate: r.value, p_note: note.value.trim() || null
            }), "Agence approuvée. Son propriétaire est prévenu.");
          }));
      })),
      btn("Refuser", "btn-danger", () => openPanel(li, (box) => {
        const note = input("text", { max: 200, placeholder: "Ex. Dossier incomplet" });
        box.append(field("Motif (facultatif)", note),
          btn("Confirmer le refus", "btn-danger", async (b) => {
            await act(b, supabase.rpc("review_agency", {
              p_agency_id: a.id, p_approve: false, p_commission_rate: null, p_note: note.value.trim() || null
            }), "Demande refusée. Le demandeur est prévenu.");
          }));
      })));
  }

  if (a.status === "ACTIVE" || a.status === "SUSPENDED") {
    li.append(btn("Modifier la commission", "btn-secondary", () => openPanel(li, (box) => {
      const rate = input("text", { mode: "decimal", max: 5,
        value: a.commission_rate === null ? "" : String(Number(a.commission_rate)).replace(".", ","),
        placeholder: "Vide = taux par défaut (" + pct(defaultRate) + ")" });
      box.append(field("Commission en %", rate),
        btn("Enregistrer", "", async (b) => {
          const r = parseRate(rate.value);
          if (!r.ok) return show("La commission doit être comprise entre 0 et 100.", "error");
          await act(b, supabase.rpc("set_agency_commission", { p_agency_id: a.id, p_rate: r.value }),
            "Commission enregistrée.");
        }));
    })));
  }
  if (a.status === "ACTIVE") {
    li.append(btn("Suspendre l'agence", "btn-danger", async (b) => {
      if (!confirm("Suspendre cette agence ? Ses départs disparaissent de la recherche et elle ne reçoit plus de réservations ni de colis.")) return;
      await act(b, supabase.rpc("set_agency_status", { p_agency_id: a.id, p_status: "SUSPENDED" }), "Agence suspendue.");
    }));
  }
  if (a.status === "SUSPENDED") {
    li.append(btn("Réactiver l'agence", "btn-secondary", (b) =>
      act(b, supabase.rpc("set_agency_status", { p_agency_id: a.id, p_status: "ACTIVE" }), "Agence réactivée.")));
  }
  return li;
}

async function load(message) {
  let q = supabase.from("agencies")
    .select("id, name, legal_name, status, phone, email, registration_number, address, city_id, owner_id, commission_rate, created_at")
    .order("created_at", { ascending: false }).limit(100);
  if (filterSel.value !== "ALL") q = q.eq("status", filterSel.value);
  const { data, error } = await q;
  if (error) {
    console.error(error.code || error.message);
    show("Impossible de charger les agences. Réessayez dans un instant.", "error");
    return;
  }
  const ids = [...new Set((data || []).map((a) => a.owner_id).filter(Boolean))];
  let owners = new Map();
  if (ids.length) {
    const o = await supabase.from("profiles").select("id, full_name, email, phone").in("id", ids);
    if (!o.error) owners = new Map(o.data.map((p) => [p.id, p]));
  }
  listEl.replaceChildren(...(data || []).map((a) => card(a, owners.get(a.owner_id))));
  if (!data || !data.length) listEl.replaceChildren(el("li", "note", "Aucune agence dans cette liste."));
  show(message || "", "");
}

async function init() {
  const ctx = await requireRole(["SUPER_ADMIN"], "admin_agencies.html");
  if (ctx.redirected) return;
  if (ctx.error) {
    show(ctx.error, "error");
    formEl.hidden = true;
    return;
  }
  const [c, s] = await Promise.all([
    supabase.from("cities").select("id, name"),
    supabase.from("platform_settings").select("default_commission_rate").maybeSingle()
  ]);
  if (!c.error) cityName = new Map(c.data.map((x) => [x.id, x.name]));
  if (!s.error && s.data) defaultRate = Number(s.data.default_commission_rate);
  show("Chargement…", "");
  await load();
}

init();
