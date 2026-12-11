import { supabase } from "./supabase.js";
import { el, showStatus, userMessage, fmtTime } from "./ui.js";
import { requireRole } from "./pro.js";

const $ = (id) => document.getElementById(id);
const form = $("scan-form"), input = $("code"), btn = $("submit-btn");
const statusEl = $("status"), resultEl = $("result"), historyEl = $("history");
const cameraCard = $("camera-card"), cameraBox = $("camera-box"), cameraBtn = $("camera-btn");
const cameraHint = $("camera-hint"), video = $("video"), frame = $("frame");
const show = (m, k) => showStatus(statusEl, m, k);

const TOKEN_RE = /^[0-9a-f]{64}$/;
const CODE_RE = /^TK-[0-9A-Z]{10}$/;
const history = [];

let stream = null;
let scanning = false;
let busy = false;
let lastValue = "";
let lastAt = 0;
let detector = null;
let jsQR = null;
let audioCtx = null;

function beep(ok) {
  try {
    audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.frequency.value = ok ? 880 : 220;
    gain.gain.value = 0.08;
    osc.connect(gain);
    gain.connect(audioCtx.destination);
    osc.start();
    osc.stop(audioCtx.currentTime + (ok ? 0.12 : 0.35));
  } catch (e) { /* le son est facultatif */ }
  if (navigator.vibrate) navigator.vibrate(ok ? 60 : [120, 60, 120]);
}

function renderResult(r) {
  const ok = r.ok === true;
  const box = el("div", "scan-result " + (ok ? "ok" : "ko"));
  box.append(
    el("div", "scan-icon", ok ? "✅" : "❌"),
    el("div", "scan-msg", r.message || (ok ? "Billet validé" : "Billet refusé")));
  if (r.passenger_name) box.append(el("div", "ticket-name", r.passenger_name));
  if (r.seat_number) box.append(el("div", "meta", "Siège " + r.seat_number));
  if (r.ticket_code) box.append(el("div", "ticket-code", r.ticket_code));
  resultEl.replaceChildren(box);
  resultEl.hidden = false;
}

function pushHistory(r, source) {
  const ok = r.ok === true;
  const text = fmtTime.format(new Date()) + " · " + (ok ? "✅ " : "❌ ")
    + (r.passenger_name ? r.passenger_name + (r.seat_number ? " (siège " + r.seat_number + ")" : "") : (r.message || ""))
    + " · " + source;
  history.unshift(text);
  if (history.length > 8) history.pop();
  historyEl.replaceChildren(...history.map((t) => el("li", "meta", t)));
}

async function validate(value, source) {
  if (busy) return;
  busy = true;
  show("Vérification…", "");
  const { data, error } = await supabase.rpc("validate_ticket", { p_input: value });
  busy = false;
  if (error) {
    console.error(error.code || error.message);
    beep(false);
    show(userMessage(error), "error");
    return;
  }
  show("", "");
  const r = data || {};
  renderResult(r);
  pushHistory(r, source);
  beep(r.ok === true);
}

function normalize(raw) {
  const v = String(raw || "").trim();
  if (TOKEN_RE.test(v.toLowerCase())) return v.toLowerCase();
  if (CODE_RE.test(v.toUpperCase())) return v.toUpperCase();
  return null;
}

/* ---------- Caméra ---------- */

async function loadDecoder() {
  if ("BarcodeDetector" in window) {
    try {
      const formats = await window.BarcodeDetector.getSupportedFormats();
      if (formats.includes("qr_code")) {
        detector = new window.BarcodeDetector({ formats: ["qr_code"] });
        return true;
      }
    } catch (e) { /* on se rabat sur jsQR */ }
  }
  try {
    const m = await import("https://cdn.jsdelivr.net/npm/jsqr@1.4.0/+esm");
    jsQR = m.default || m;
    return true;
  } catch (e) {
    console.error("Lecteur QR indisponible", e);
    return false;
  }
}

async function readFrame() {
  if (detector) {
    const found = await detector.detect(video);
    return found && found[0] ? found[0].rawValue : null;
  }
  const w = video.videoWidth, h = video.videoHeight;
  if (!w || !h) return null;
  const scale = Math.min(1, 640 / w);
  frame.width = Math.round(w * scale);
  frame.height = Math.round(h * scale);
  const ctx = frame.getContext("2d", { willReadFrequently: true });
  ctx.drawImage(video, 0, 0, frame.width, frame.height);
  const img = ctx.getImageData(0, 0, frame.width, frame.height);
  const code = jsQR(img.data, img.width, img.height, { inversionAttempts: "dontInvert" });
  return code ? code.data : null;
}

async function loop() {
  if (!scanning) return;
  try {
    if (video.readyState >= 2 && !busy) {
      const raw = await readFrame();
      const value = raw ? normalize(raw) : null;
      const now = Date.now();
      if (value && (value !== lastValue || now - lastAt > 2500)) {
        lastValue = value;
        lastAt = now;
        await validate(value, "caméra");
      } else if (raw && !value && now - lastAt > 2500) {
        lastAt = now;
        show("Ce QR code n'est pas un billet TransAfrica.", "error");
      }
    }
  } catch (e) {
    console.error(e);
  }
  if (scanning) setTimeout(loop, 250);
}

function stopCamera() {
  scanning = false;
  if (stream) {
    for (const t of stream.getTracks()) t.stop();
    stream = null;
  }
  video.srcObject = null;
  cameraBox.hidden = true;
  cameraBtn.textContent = "📷 Scanner avec la caméra";
  cameraBtn.disabled = false;
}

async function startCamera() {
  cameraBtn.disabled = true;
  show("Ouverture de la caméra…", "");
  if (!(await loadDecoder())) {
    show("Le lecteur de QR code n'a pas pu être chargé. Utilisez la saisie du code.", "error");
    cameraBtn.disabled = false;
    return;
  }
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: { ideal: "environment" } }, audio: false
    });
  } catch (e) {
    console.error(e.name || e);
    const denied = e && (e.name === "NotAllowedError" || e.name === "SecurityError");
    show(denied
      ? "Accès à la caméra refusé. Autorisez-le dans les réglages du navigateur, ou saisissez le code."
      : "Caméra introuvable ou indisponible. Saisissez le code du billet.", "error");
    cameraBtn.disabled = false;
    return;
  }
  video.srcObject = stream;
  try { await video.play(); } catch (e) { /* lecture déjà en cours */ }
  cameraBox.hidden = false;
  show("", "");
  scanning = true;
  lastValue = "";
  lastAt = 0;
  cameraBtn.textContent = "⏹ Arrêter la caméra";
  cameraBtn.disabled = false;
  loop();
}

cameraBtn.addEventListener("click", () => {
  if (scanning) {
    stopCamera();
    show("", "");
  } else {
    startCamera();
  }
});

document.addEventListener("visibilitychange", () => {
  if (document.hidden && scanning) stopCamera();
});
window.addEventListener("pagehide", stopCamera);

/* ---------- Saisie manuelle ---------- */

form.addEventListener("submit", async (e) => {
  e.preventDefault();
  const value = normalize(input.value);
  if (!value) {
    show("Saisissez le code du billet, de la forme TK-XXXXXXXXXX.", "error");
    return;
  }
  btn.disabled = true;
  await validate(value, "saisie");
  btn.disabled = false;
  input.value = "";
  input.focus();
});

async function init() {
  const ctx = await requireRole(["AGENCY_ADMIN", "AGENCY_AGENT", "DRIVER"], "scan.html");
  if (ctx.redirected) return;
  if (ctx.error) {
    show(ctx.error, "error");
    form.hidden = true;
    return;
  }
  const canCamera = !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia) && window.isSecureContext;
  if (canCamera) {
    cameraCard.hidden = false;
  } else {
    show("La caméra n'est pas disponible sur cet appareil : utilisez la saisie du code.", "");
  }
}

init();
