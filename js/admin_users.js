import { supabase } from "./supabase.js";
import { el, showStatus, fmtDate } from "./ui.js";
import { requireRole, field, input, select, btn, dbMessage } from "./pro.js";

const ROLE = {
  SUPER_ADMIN: "Super administrateur", AGENCY_ADMIN: "Administrateur d'agence",
  AGENCY_AGENT: "Agent", DRIVER: "Chauffeur", CUSTOMER: "Client"
};

const statusEl = document.getElementById("status");
const formEl = document.getElementById("form");
const listEl = document.getElementById("list");
const show = (m, k) => showStatus(statusEl, m, k);

let me = null;
let agencyName = new Map();

const fTerm = input("text", { max: 60, placeholder: "Nom ou e-mail" });
const fRole = select([["", "Tous les rôles"], ...Object.entries(ROLE)]);
const fState = select([["", "Tous les comptes"], ["SUSPENDED", "Suspendus seulement"]]);
const submit = el("button", "btn", "Rechercher");
submit.type = "submit";
formEl.append(field("Rechercher", fTerm), field("Rôle", fRole), field("État", fState), submit);
formEl.addEventListener("submit", (e) => {
  e.preventDefault();
  load();
});

function card(u) {
  const li = el("li", "trip");
  const top = el("div", "trip-top");
  top.append(el("span", "agency", u.full_name || "(sans nom)"),
    el("span", "badge " + (u.is_suspended ? "full" : "ok"), u.is_suspended ? "Suspendu" : "Actif"));
  li.append(top,
    el("div", "meta", (ROLE[u.role] || u.role) + (u.agency_id ? " · " + (agencyName.get(u.agency_id) || "") : "")),
    el("div", "meta", (u.email || "") + (u.phone ? " · " + u.phone : "")),
    el("div", "meta", "Inscrit le " + fmtDate.format(new Date(u.created_at))));

  if (u.role !== "SUPER_ADMIN" && u.id !== me) {
    li.append(btn(u.is_suspended ? "Réactiver le compte" : "Suspendre le compte",
      u.is_suspended ? "btn-secondary" : "btn-danger", async (b) => {
        if (!u.is_suspended && !confirm("Suspendre ce compte ? L'utilisateur ne pourra plus réserver, payer ni utiliser son espace.")) return;
        b.disabled = true;
        const { error } = await supabase.rpc("set_user_suspended", { p_user_id: u.id, p_suspended: !u.is_suspended });
        if (error) {
          console.error(error.code || error.message);
          show(dbMessage(error), "error");
          b.disabled = false;
          return;
        }
        await load(u.is_suspended ? "Compte réactivé." : "Compte suspendu.");
      }));
  }
  return li;
}

async function load(message) {
  const term = fTerm.value.replace(/[^\p{L}\p{N}@.+\-_ ]/gu, "").trim();
  let q = supabase.from("profiles")
    .select("id, full_name, email, phone, role, agency_id, is_suspended, created_at")
    .order("created_at", { ascending: false }).limit(50);
  if (term) q = q.or("email.ilike.%" + term + "%,full_name.ilike.%" + term + "%");
  if (fRole.value) q = q.eq("role", fRole.value);
  if (fState.value === "SUSPENDED") q = q.eq("is_suspended", true);
  const { data, error } = await q;
  if (error) {
    console.error(error.code || error.message);
    show("Impossible de charger les utilisateurs. Réessayez dans un instant.", "error");
    return;
  }
  listEl.replaceChildren(...(data || []).map(card));
  if (!data || !data.length) listEl.replaceChildren(el("li", "note", "Aucun utilisateur ne correspond."));
  show(message || (data || []).length + " compte(s) affiché(s) (50 maximum).", "");
}

async function init() {
  const ctx = await requireRole(["SUPER_ADMIN"], "admin_users.html");
  if (ctx.redirected) return;
  if (ctx.error) {
    show(ctx.error, "error");
    formEl.hidden = true;
    return;
  }
  me = ctx.profile.id;
  const a = await supabase.from("agencies").select("id, name");
  if (!a.error) agencyName = new Map(a.data.map((x) => [x.id, x.name]));
  show("Chargement…", "");
  await load();
}

init();
