const $ = (id) => document.getElementById(id);
const PRAYERS = ["Fajr", "Sunrise", "Dhuhr", "Asr", "Maghrib", "Isha"];

// Saving can fail in some browsers, so never let it crash the app
const store = {
  get(k, d) { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} },
};

async function getJSON(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error("request failed");
  return res.json();
}

/* ---------- window buttons + tabs ---------- */
$("min").onclick = () => window.win?.minimize();
$("close").onclick = () => window.win?.close();

function showTab(name) {
  document.querySelectorAll("nav button").forEach((b) => b.classList.toggle("on", b.dataset.tab === name));
  document.querySelectorAll("section").forEach((s) => s.classList.toggle("on", s.id === name));
}
document.querySelectorAll("nav button").forEach((b) => (b.onclick = () => showTab(b.dataset.tab)));

/* ---------- prayer times ---------- */
let config = store.get("config", null);
let timings = null;
let loadedDay = "";
let lastRung = "";
let loading = false;

// Current date and time in the chosen city (not your computer's)
function cityNow() {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-GB", {
      timeZone: config.timezone, hourCycle: "h23",
      day: "2-digit", month: "2-digit", year: "numeric",
      hour: "2-digit", minute: "2-digit", second: "2-digit",
    }).formatToParts(new Date()).map((x) => [x.type, x.value])
  );
  return { day: `${p.day}-${p.month}-${p.year}`, secs: p.hour * 3600 + p.minute * 60 + +p.second };
}

const toSecs = (t) => { const [h, m] = t.split(":").map(Number); return h * 3600 + m * 60; };
const pretty = (t) => { const [h, m] = t.split(":").map(Number); return `${h % 12 || 12}:${String(m).padStart(2, "0")} ${h < 12 ? "am" : "pm"}`; };

function qibla(lat, lon) {
  const rad = Math.PI / 180;
  const kLat = 21.4225 * rad, dLon = (39.8262 - lon) * rad;
  const y = Math.sin(dLon);
  const x = Math.cos(lat * rad) * Math.tan(kLat) - Math.sin(lat * rad) * Math.cos(dLon);
  return Math.round((Math.atan2(y, x) / rad + 360) % 360);
}

async function loadTimes() {
  if (!config || loading) return;
  loading = true;
  try {
    const { day } = cityNow();
    const { data } = await getJSON(
      `https://api.aladhan.com/v1/timings/${day}?latitude=${config.lat}&longitude=${config.lon}&method=${config.method}&school=${config.school}`
    );
    timings = data.timings;
    loadedDay = day;
    const h = data.date.hijri;
    $("date").textContent = `${config.name} · ${h.day} ${h.month.en} ${h.year} AH`;
    $("qibla").textContent = `🕋 Qibla: ${qibla(config.lat, config.lon)}° from true north`;
  } catch {
    $("next").textContent = "offline, retrying…";
    await new Promise((r) => setTimeout(r, 10000));
  } finally {
    loading = false;
  }
}

function chime() {
  const ctx = new AudioContext();
  [523, 659, 784].forEach((freq, i) => {
    const osc = ctx.createOscillator(), gain = ctx.createGain();
    const t = ctx.currentTime + i * 0.35;
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(0.2, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 1.2);
    osc.connect(gain).connect(ctx.destination);
    osc.start(t);
    osc.stop(t + 1.2);
  });
}

function tick() {
  if (!config) return;
  const { day, secs } = cityNow();
  if (day !== loadedDay) return loadTimes();

  // After Isha this uses today's Fajr as a close estimate for tomorrow's
  const next = PRAYERS.find((p) => p !== "Sunrise" && toSecs(timings[p]) > secs) || "Fajr";
  let left = toSecs(timings[next]) - secs;
  if (left < 0) left += 86400;

  $("next").textContent = `${next} in`;
  $("countdown").textContent = [left / 3600, (left % 3600) / 60, left % 60]
    .map((n) => String(Math.floor(n)).padStart(2, "0")).join(":");
  $("list").innerHTML = PRAYERS.map(
    (p) => `<li class="${p === next ? "next" : ""}"><span>${p}</span><span>${pretty(timings[p])}</span></li>`
  ).join("");

  // sky colour follows the time of day
  const sky = secs < toSecs(timings.Fajr) ? "#1d1b45" : secs < toSecs(timings.Sunrise) ? "#8a6fa8"
    : secs < toSecs(timings.Asr) ? "#8fc6e8" : secs < toSecs(timings.Maghrib) ? "#f2b880"
    : secs < toSecs(timings.Isha) ? "#b56b8f" : "#2b2a5e";
  $("sky").setAttribute("fill", sky);

  const now = PRAYERS.find((p) => p !== "Sunrise" && secs >= toSecs(timings[p]) && secs < toSecs(timings[p]) + 60);
  if (now && lastRung !== day + now) {
    lastRung = day + now;
    chime();
    if (window.Notification?.permission === "granted") new Notification(`It's time for ${now} 🕌`);
  }
}

$("form").onsubmit = async (e) => {
  e.preventDefault();
  window.Notification?.requestPermission();
  $("status").textContent = "searching…";
  try {
    const { results } = await getJSON(
      `https://geocoding-api.open-meteo.com/v1/search?count=1&name=${encodeURIComponent($("city").value.trim())}`
    );
    if (!results) return ($("status").textContent = "city not found, try just the city name");
    const r = results[0];
    config = {
      city: $("city").value.trim(),
      name: [r.name, r.admin1, r.country_code].filter(Boolean).join(", "),
      lat: r.latitude, lon: r.longitude, timezone: r.timezone,
      method: $("method").value, school: $("school").value,
    };
    store.set("config", config);
    loadedDay = "";
    await loadTimes();
    $("status").textContent = "";
    showTab("times");
  } catch {
    $("status").textContent = "couldn't connect, check your internet";
  }
};

if (config) {
  $("city").value = config.city;
  $("method").value = config.method;
  $("school").value = config.school;
  loadTimes();
}
setInterval(tick, 1000);

/* ---------- Quran ---------- */
const audio = new Audio();
let ayahs = [];
let current = 0;
let request = 0;

async function loadSurahList() {
  try {
    const { data } = await getJSON("https://api.alquran.cloud/v1/surah");
    $("surah").innerHTML = data.map((s) => `<option value="${s.number}">${s.number}. ${s.englishName}</option>`).join("");
    $("surah").value = store.get("surah", 1);
    loadSurah($("surah").value);
  } catch {
    $("verses").textContent = "couldn't load, retrying…";
    setTimeout(loadSurahList, 10000);
  }
}

async function loadSurah(n) {
  const mine = ++request;
  audio.pause();
  audio.removeAttribute("src");
  ayahs = [];
  $("verses").textContent = "loading…";
  try {
    const { data } = await getJSON(`https://api.alquran.cloud/v1/surah/${n}/editions/quran-uthmani,en.pickthall,ar.alafasy`);
    if (mine !== request) return; // you already picked another surah
    const [arabic, english, sound] = data;
    ayahs = arabic.ayahs.map((a, i) => ({ ar: a.text, en: english.ayahs[i].text, audio: sound.ayahs[i].audio }));
    $("verses").innerHTML = ayahs.map(
      (a, i) => `<div class="ayah"><p class="arabic">${a.ar}</p><p class="small">${i + 1}. ${a.en}</p></div>`
    ).join("");
    $("verses").scrollTop = 0;
    [...$("verses").children].forEach((el, i) => (el.onclick = () => playAyah(i)));
    current = 0;
    store.set("surah", n);
  } catch {
    if (mine === request) $("verses").textContent = "couldn't load this surah, pick it again";
  }
}

function playAyah(i) {
  if (!ayahs[i]) return;
  current = i;
  audio.src = ayahs[i].audio;
  audio.play();
  [...$("verses").children].forEach((el, j) => el.classList.toggle("on", i === j));
  $("verses").children[i].scrollIntoView({ block: "nearest", behavior: "smooth" });
}

$("surah").onchange = (e) => loadSurah(e.target.value);
$("play").onclick = () => (!audio.src ? playAyah(current) : audio.paused ? audio.play() : audio.pause());
$("prev").onclick = () => playAyah(current - 1);
$("skip").onclick = () => playAyah(current + 1);
audio.onplay = () => ($("play").textContent = "⏸");
audio.onpause = () => ($("play").textContent = "▶");
audio.onended = () => playAyah(current + 1);
loadSurahList();

/* ---------- tasbih ---------- */
const DHIKR = ["سُبْحَانَ ٱللَّٰهِ", "ٱلْحَمْدُ لِلَّٰهِ", "ٱللَّٰهُ أَكْبَرُ"];
let count = store.get("count", 0);

function drawCount() {
  $("bead").textContent = count % 33;
  $("dhikr").textContent = DHIKR[Math.floor(count / 33) % 3];
  store.set("count", count);
}

$("bead").onclick = () => { count++; drawCount(); };

$("reset").onclick = () => { count = 0; drawCount(); };
document.addEventListener("keydown", (e) => {
  if (e.code === "Space" && $("tasbih").classList.contains("on")) { e.preventDefault(); $("bead").click(); }
});

drawCount();