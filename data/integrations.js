/**
 * CubeRadio integrations: AudioAddict network (RadioTunes, JazzRadio, ZenRadio,
 * RockRadio, DI.FM) and Radio Browser (radio-browser.info).
 * Depends on scripts.js ($, sendPlayRequest, showModal, escapeHtml, validateStreamURL).
 * Everything runs in the browser; the ESP32 only receives the final stream URL.
 */

const AA_KEY_STORE = "aa_listen_key";
const LAST_STORE = "last_station";
const MAX_PLAYLIST = MAX_PLAYLIST_SIZE; // MAX_PLAYLIST_SIZE in firmware (scripts.js)
const MAX_URL = MAX_URL_LENGTH;         // StreamInfo.url size (scripts.js)
const MAX_NAME = 95;     // StreamInfo.name size - 1

// ---- AudioAddict ---------------------------------------------------------
const AA_NETWORKS = {
  radiotunes: { label: "RadioTunes", host: "radiotunes.com" },
  jazzradio: { label: "JazzRadio", host: "jazzradio.com" },
  zenradio: { label: "ZenRadio", host: "zenradio.com" },
  rockradio: { label: "RockRadio", host: "rockradio.com" },
  di: { label: "DI.FM", host: "di.fm" },
};

// Bitrate table: suffix appended to the channel key. Adjust here if needed.
const AA_BITRATES = {
  aac64: { label: "64 kbps AAC", suffix: "_aac" },
  aac128: { label: "128 kbps AAC", suffix: "_hi" },
};

const AA_API = "https://api.audioaddict.com/v1/";
const AA_PREM_SERVER = "prem2";

const getAAKey = () => (localStorage.getItem(AA_KEY_STORE) || "").trim();

function buildAAUrl(network, channelKey, bitrate, listenKey) {
  const n = AA_NETWORKS[network];
  const b = AA_BITRATES[bitrate];
  if (!n || !b || !channelKey || !listenKey) return "";
  return `http://${AA_PREM_SERVER}.${n.host}:80/${channelKey}${b.suffix}?${listenKey}`;
}

async function loadAAChannels(network) {
  const cacheKey = "aa_channels_" + network;
  const cached = sessionStorage.getItem(cacheKey);
  if (cached) return JSON.parse(cached);
  const data = await (await fetchWithCors(`${AA_API}${network}/channels`)).json();
  const list = data
    .map((c) => ({
      key: c.key,
      name: c.name,
      art: (c.images && (c.images.default || c.images.square)) || c.asset_url || "",
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
  sessionStorage.setItem(cacheKey, JSON.stringify(list));
  return list;
}

function aaArtUrl(art) {
  if (!art) return "";
  let u = art.split("{")[0].replace(/\?$/, ""); // strip "{?size,height,width,quality,pad}"
  if (u.startsWith("//")) u = "https:" + u;
  return u + "?size=120x120";
}

// ---- Radio Browser -------------------------------------------------------
const RB_FALLBACK = ["https://de1.api.radio-browser.info", "https://at1.api.radio-browser.info", "https://nl1.api.radio-browser.info"];
let rbServer = null;

async function rbBase() {
  if (rbServer) return rbServer;
  try {
    const r = await fetch("https://all.api.radio-browser.info/json/servers");
    const list = await r.json();
    if (list.length) {
      rbServer = "https://" + list[Math.floor(Math.random() * list.length)].name;
      return rbServer;
    }
  } catch (e) { /* use fallback */ }
  rbServer = RB_FALLBACK[Math.floor(Math.random() * RB_FALLBACK.length)];
  return rbServer;
}

async function rbSearch({ name, country, tag, httpOnly }) {
  const p = new URLSearchParams({ limit: "100", hidebroken: "true", order: "votes", reverse: "true" });
  if (name) p.set("name", name);
  if (country) p.set("countrycode", country.toUpperCase());
  if (tag) p.set("tag", tag);
  const r = await fetch(`${await rbBase()}/json/stations/search?${p}`);
  if (!r.ok) throw new Error(`Radio Browser HTTP ${r.status}`);
  const list = await r.json();
  return list
    .filter((s) => s.url_resolved && /^(MP3|AAC|AAC\+)$/i.test(s.codec))
    .filter((s) => !httpOnly || s.url_resolved.startsWith("http://"))
    .filter((s) => s.url_resolved.length <= MAX_URL);
}

function rbRegisterClick(uuid) {
  // Counts a "click" so popularity stays accurate; failures are irrelevant.
  rbBase().then((b) => fetch(`${b}/json/url/${encodeURIComponent(uuid)}`)).catch(() => {});
}

// ---- Shared: last station + playlist bookmark ----------------------------
function saveLastStation(s) {
  localStorage.setItem(LAST_STORE, JSON.stringify(s));
}
function getLastStation() {
  try { return JSON.parse(localStorage.getItem(LAST_STORE)); } catch (e) { return null; }
}

async function playIntegrationStation(s) {
  try {
    await sendPlayRequest(s.url, s.name, -1);
    saveLastStation(s);
    if (s.art && $("cover-art")) $("cover-art").src = s.art;
    renderLastStation();
  } catch (e) {
    handlePlayError(e);
  }
}

async function bookmarkStation(s) {
  if (!s || !s.url) return showModal("Bookmark", "No station selected.");
  if (s.url.length > MAX_URL) return showModal("Bookmark", `URL longer than ${MAX_URL} characters.`);
  try {
    const list = await fetchStreams();
    if (list.some((x) => x.url === s.url)) return showModal("Bookmark", "Already in the playlist.");
    if (list.length >= MAX_PLAYLIST) return showModal("Bookmark", `Playlist is full (${MAX_PLAYLIST}).`);
    list.push({ name: s.name.slice(0, MAX_NAME), url: s.url });
    const w = await fetch("/api/streams", {
      method: "POST",
      headers: { "Content-Type": "application/x-ndjson", "X-Requested-With": "XMLHttpRequest" },
      body: toJSONL(list),
    });
    const res = await w.json();
    if (res.status !== "success") throw new Error(res.message || "Save failed");
    if (typeof loadStreams === "function") loadStreams();
    showToast(`Added "${s.name}" to the playlist`);
  } catch (e) {
    showModal("Bookmark error", e.message);
  }
}

// ---- Player page UI ------------------------------------------------------
let aaChannels = [];
let rbResults = [];

function currentAAStation() {
  const network = $("aa-network").value;
  const ch = aaChannels.find((c) => c.key === $("aa-channel").value);
  const bitrate = $("aa-bitrate").value;
  if (!ch) return null;
  return {
    source: "aa", network, channel: ch.key, bitrate,
    name: `${AA_NETWORKS[network].label}: ${ch.name} (${AA_BITRATES[bitrate].label.replace(" kbps", "k")})`,
    url: buildAAUrl(network, ch.key, bitrate, getAAKey()),
    art: aaArtUrl(ch.art),
  };
}

async function onAANetworkChange(selectChannel) {
  const sel = $("aa-channel");
  sel.innerHTML = "<option>Loading...</option>";
  try {
    aaChannels = await loadAAChannels($("aa-network").value);
    sel.innerHTML = aaChannels.map((c) => `<option value="${escapeHtml(c.key)}">${escapeHtml(c.name)}</option>`).join("");
    if (selectChannel) sel.value = selectChannel;
  } catch (e) {
    sel.innerHTML = "<option value=''>Channel list unavailable</option>";
    console.error(e);
  }
}

function renderRBList() {
  const q = $("rb-filter").value.trim().toLowerCase();
  const items = rbResults
    .map((s, i) => ({ s, i }))
    .filter(({ s }) => !q || (s.name + " " + (s.tags || "")).toLowerCase().includes(q));
  $("rb-result").innerHTML = items.length
    ? items.map(({ s, i }) =>
        `<option value="${i}">${escapeHtml(s.name.trim())} [${escapeHtml(s.codec)} ${s.bitrate || "?"}k ${escapeHtml(s.countrycode || "")}]</option>`).join("")
    : "<option value=''>No results</option>";
  if (items.length) $("rb-result").selectedIndex = 0;
}

async function runRBSearch() {
  const btn = $("rb-search-btn");
  btn.setAttribute("aria-busy", "true");
  try {
    rbResults = await rbSearch({
      name: $("rb-name").value.trim(),
      country: $("rb-country").value.trim(),
      tag: $("rb-tag").value.trim(),
      httpOnly: $("rb-http-only").checked,
    });
    $("rb-filter").value = "";
    renderRBList();
  } catch (e) {
    showModal("Radio Browser error", e.message);
  } finally {
    btn.removeAttribute("aria-busy");
  }
}

function currentRBStation() {
  const s = rbResults[$("rb-result").value];
  if (!s) return null;
  return { source: "rb", uuid: s.stationuuid, name: "RB: " + s.name.trim(), url: s.url_resolved, art: s.favicon || "" };
}

function renderLastStation() {
  const el = $("last-station");
  const s = getLastStation();
  if (!el) return;
  el.innerHTML = s ? `Last: <a href="#" id="last-play">${escapeHtml(s.name)}</a>` : "";
  const a = $("last-play");
  if (a) a.onclick = (ev) => { ev.preventDefault(); playIntegrationStation(s); };
}

async function initIntegrationsPlayer() {
  renderLastStation();
  const aaBox = $("aa-box");
  if (!aaBox) return;
  const last = getLastStation();
  const hasKey = !!getAAKey();
  $("aa-nokey").hidden = hasKey;
  $("aa-controls").hidden = !hasKey;
  $("aa-network").innerHTML = Object.entries(AA_NETWORKS).map(([k, n]) => `<option value="${k}">${n.label}</option>`).join("");
  $("aa-bitrate").innerHTML = Object.entries(AA_BITRATES).map(([k, b]) => `<option value="${k}">${b.label}</option>`).join("");
  if (last && last.source === "aa") {
    $("aa-network").value = last.network;
    $("aa-bitrate").value = last.bitrate;
  }
  if (hasKey) await onAANetworkChange(last && last.source === "aa" ? last.channel : null);
  $("aa-network").onchange = () => onAANetworkChange();
  $("aa-play").onclick = () => { const s = currentAAStation(); if (s) playIntegrationStation(s); };
  $("aa-bookmark").onclick = () => bookmarkStation(currentAAStation());

  $("rb-search-btn").onclick = runRBSearch;
  ["rb-name", "rb-tag", "rb-country"].forEach((id) =>
    $(id).addEventListener("keydown", (e) => { if (e.key === "Enter") runRBSearch(); }));
  $("rb-filter").addEventListener("input", renderRBList);
  $("rb-play").onclick = () => {
    const s = currentRBStation();
    if (!s) return;
    rbRegisterClick(s.uuid);
    playIntegrationStation(s);
  };
  $("rb-bookmark").onclick = () => bookmarkStation(currentRBStation());
}

// ---- Integrations page ---------------------------------------------------
function initIntegrationsPage() {
  const input = $("aa-key");
  input.value = getAAKey();
  $("aa-key-save").onclick = () => {
    const v = input.value.trim();
    if (!/^[A-Za-z0-9]{8,64}$/.test(v)) return showModal("Listen key", "Key must be 8-64 alphanumeric characters.");
    localStorage.setItem(AA_KEY_STORE, v);
    showModal("Listen key", "Saved in this browser.");
  };
  $("aa-key-clear").onclick = () => { localStorage.removeItem(AA_KEY_STORE); input.value = ""; };
  $("aa-key-show").onchange = (e) => { input.type = e.target.checked ? "text" : "password"; };
  $("aa-key-test").onclick = async () => {
    const btn = $("aa-key-test");
    btn.setAttribute("aria-busy", "true");
    try {
      const list = await loadAAChannels("radiotunes");
      showModal("API check", `Channel list reachable (${list.length} channels). The key itself is only validated when a stream plays.`);
    } catch (e) {
      showModal("API check failed", e.message);
    } finally {
      btn.removeAttribute("aria-busy");
    }
  };
}

/** Called from the WebSocket status handler: highlight the active card and show bitrate/title. */
function onIntegrationStatus(status) {
  const last = getLastStation();
  const active = !!(last && status.playing && status.streamURL === last.url);
  [["aa", "aa-box"], ["rb", "rb-box"]].forEach(([src, box]) => {
    const isActive = active && last.source === src;
    const b = $(box), n = $(src + "-now");
    if (!b || !n) return;
    b.classList.toggle("station-active", isActive);
    n.textContent = isActive
      ? [status.streamTitle, status.bitrate ? status.bitrate + " kbps" : ""].filter(Boolean).join(" · ")
      : "";
  });
}
