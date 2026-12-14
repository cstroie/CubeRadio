/**
 * @fileoverview Main JavaScript functions for the CubeRadio web interface
 * @author Costin Stroie <costinstroie@eridu.eu.org>
 * @version 1.0
 */

/**
 * Global variables to store application state
 * @type {Array<Object>} streams - Array of stream objects containing name and URL
 * @type {number} bass - Current bass level (-6 to 6 dB)
 * @type {number} mid - Current mid level (-6 to 6 dB)
 * @type {number} treble - Current treble level (-6 to 6 dB)
 */
let streams = [];
// Limits mirrored from the firmware (MAX_PLAYLIST_SIZE, StreamInfo::url[256])
const MAX_PLAYLIST_SIZE = 100;
const MAX_URL_LENGTH = 255;
let bass = 0;
let mid = 0;
let treble = 0;

// Helper function to replace document.getElementById
const $ = (id) => document.getElementById(id);



/**
 * @brief Initialize theme based on saved preference or default
 * @description Sets the theme based on localStorage value or defaults to light theme
 */
function initTheme() {
  renderNav();
  const savedTheme = localStorage.getItem("theme") || "dark";
  document.documentElement.setAttribute("data-theme", savedTheme);
  updateThemeToggle();
}

/**
 * @brief Toggle between light and dark themes
 * @description Switches the current theme and saves the preference to localStorage
 */
function toggleTheme() {
  const currentTheme = document.documentElement.getAttribute("data-theme");
  const newTheme = currentTheme === "dark" ? "light" : "dark";
  document.documentElement.setAttribute("data-theme", newTheme);
  localStorage.setItem("theme", newTheme);
  updateThemeToggle();
}

/**
 * @brief Update theme toggle button appearance
 * @description Updates the theme toggle button text and title based on current theme
 */
function updateThemeToggle() {
  const themeToggle = $("theme-toggle");
  const currentTheme = document.documentElement.getAttribute("data-theme");
  if (themeToggle) {
    themeToggle.textContent = currentTheme === "dark" ? "◑" : "◐";
    themeToggle.title = currentTheme === "dark" ? "Light theme" : "Dark theme";
  }
}



/**
 * @brief Parse a JSON Lines playlist into an array of streams
 * @param {string} text - One {"name","url"} object per line
 * @returns {Array<Object>} Parsed stream objects (invalid lines are skipped)
 */
function parseJSONL(text) {
  const items = [];
  text.split("\n").forEach((line, i) => {
    line = line.trim();
    if (!line) {
      return;
    }
    try {
      const item = JSON.parse(line);
      if (item && typeof item === "object" && !Array.isArray(item)) {
        items.push(item);
      } else {
        console.warn(`Skipping playlist line ${i + 1}: not an object`);
      }
    } catch (e) {
      console.warn(`Skipping invalid playlist line ${i + 1}`);
    }
  });
  return items;
}

/**
 * @brief Serialize streams as a JSON Lines playlist
 * @param {Array<Object>} items - Stream objects with name and url
 * @returns {string} JSONL text; an empty playlist is a single blank line,
 * because the device rejects an empty request body
 */
function toJSONL(items) {
  if (!items.length) {
    return "\n";
  }
  return items.map((s) => JSON.stringify({ name: s.name, url: s.url })).join("\n") + "\n";
}

/**
 * @brief Fetch the playlist from the device
 * @returns {Promise<Array<Object>>} Stream objects; line N is playlist index N
 */
async function fetchStreams() {
  const response = await fetch("/api/streams");
  console.log("Loading streams from /api/streams ...", response.status);
  if (!response.ok) {
    throw new Error(`${response.status} ${response.statusText}`);
  }
  return parseJSONL(await response.text());
}

/**
 * @brief Load streams from the server
 * @description Fetches the playlist from the server and updates the UI
 * Shows loading states and handles errors appropriately
 *
 * This function retrieves the current playlist from the server via the /api/streams endpoint.
 * It updates both the main page stream selector and the playlist management page.
 * The function handles loading states, error conditions, and data validation.
 *
 * Implementation details:
 * - Shows loading indicators during fetch
 * - Validates response format (must be array)
 * - Validates each stream object (must have name and URL)
 * - Handles network errors gracefully
 * - Updates both main page and playlist page UI
 *
 * @returns {Promise<void>}
 */
async function loadStreams() {
  // Show loading state
  const select = $("stream-select");
  if (select) {
    select.innerHTML = '<option value="">Loading streams...</option>';
    select.disabled = true;
  }
  const playlistBody = $("playlist-body");
  if (playlistBody) {
    playlistBody.innerHTML =
      '<span aria-busy="true">Loading streams...</span>';
  }
  // Try to get the streams from API
  try {
    streams = await fetchStreams();
    console.log("Loaded streams:", streams);
    // In homepage, populate the select element
    if (select) {
      select.innerHTML = '<option value="">Select a stream...</option>';
      streams.forEach((stream) => {
        // Validate stream object
        if (!stream || typeof stream !== "object" || !stream.url || !stream.name) {
          console.warn("Skipping invalid stream object:", stream);
        } else {
          const option = document.createElement("option");
          option.value = stream.url;
          option.textContent = stream.name;
          option.dataset.name = stream.name;
          select.appendChild(option);
        }
      });
      select.disabled = false;
    }
    // Also update playlist if on playlist page
    if (playlistBody) {
      renderPlaylist();
    }
  } catch (error) {
    const errorMessage = error.message || "Unknown error occurred";
    if (select) {
      select.innerHTML = '<option value="">⚠ Error loading streams from device</option>';
      select.setAttribute("aria-invalid", "true");
      select.disabled = true;
    }
    if (playlistBody) {
      playlistBody.innerHTML = '<em>⚠ Error loading streams from device</em>';
    }
    console.error("Error loading streams:", error);
    showModal("Error loading streams", errorMessage);
  }
}

// Convert M3U content to JSON
/**
 * @brief Convert M3U playlist content to JSON format
 * Parses M3U format and converts it to the application's JSON stream format
 *
 * This function parses M3U playlist content and converts it to the JSON format
 * used by the application. It handles the #EXTM3U header, #EXTINF metadata lines,
 * and URL lines. For each valid stream entry, it creates a JSON object with
 * name and URL properties.
 *
 * The function performs validation on both names (max 96 chars) and URLs
 * (must be valid HTTP/HTTPS URLs, max 255 chars).
 *
 * @param {string} m3uContent - The raw M3U file content as a string
 * @returns {string} - JSON string representation of the playlist
 * @throws {Error} - If conversion fails due to parsing errors
 */
function convertM3UToJSON(m3uContent) {
  try {
    const lines = m3uContent.split("\n");
    const streams = [];
    let currentName = "";

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i].trim();

      if (line.length === 0) continue;

      if (line.startsWith("#EXTINF:")) {
        // Extract name from EXTINF line
        const commaPos = line.indexOf(",");
        if (commaPos !== -1) {
          currentName = line.substring(commaPos + 1).trim();
        }
      } else if (
        !line.startsWith("#") &&
        (line.startsWith("http://") || line.startsWith("https://"))
      ) {
        // This is a URL line
        // Validate URL
        try {
          new URL(line);
        } catch (e) {
          console.warn("Skipping invalid URL in M3U file:", line);
          currentName = ""; // Reset for next entry
          continue;
        }

        // Validate name
        if (!currentName) {
          currentName = "Stream " + (streams.length + 1);
        }

        // Validate lengths
        if (currentName.length > 96) {
          currentName = currentName.substring(0, 93) + "...";
        }

        if (line.length <= MAX_URL_LENGTH) {
          streams.push({
            name: currentName,
            url: line,
          });
        } else {
          console.warn("Skipping URL that exceeds maximum length:", line);
        }
        currentName = ""; // Reset for next entry
      }
    }

    return JSON.stringify(streams);
  } catch (error) {
    console.error("Error converting M3U to JSON:", error);
    throw new Error("Failed to convert M3U file: " + error.message);
  }
}

// Convert JSON content to M3U
/**
 * @brief Convert JSON playlist to M3U format
 * Converts the application's JSON stream format to M3U playlist format
 *
 * This function converts the application's JSON playlist format to M3U format
 * for export. It generates a proper M3U header (#EXTM3U) and creates
 * #EXTINF metadata lines for each stream followed by the URL.
 *
 * The function performs validation on both names (max 96 chars) and URLs
 * (must be valid HTTP/HTTPS URLs, max 255 chars) and skips invalid entries.
 *
 * @param {Array} jsonData - Array of stream objects with name and url properties
 * @returns {string} - M3U formatted playlist as a string
 * @throws {Error} - If conversion fails due to invalid data format
 */
function convertJSONToM3U(jsonData) {
  try {
    let m3uContent = "#EXTM3U\n";

    if (!Array.isArray(jsonData)) {
      throw new Error("Invalid JSON format: expected array of streams");
    }

    jsonData.forEach((item) => {
      if (item.name && item.url) {
        // Validate and sanitize name
        let sanitizedName = item.name.trim();
        if (sanitizedName.length > 96) {
          sanitizedName = sanitizedName.substring(0, 93) + "...";
        }

        // Validate URL
        try {
          new URL(item.url);
        } catch (e) {
          console.warn("Skipping invalid URL in JSON:", item.url);
          return;
        }

        // Validate URL length
        if (item.url.length > MAX_URL_LENGTH) {
          console.warn("Skipping URL that exceeds maximum length:", item.url);
          return;
        }

        m3uContent += "#EXTINF:-1," + sanitizedName + "\n";
        m3uContent += item.url + "\n";
      }
    });

    return m3uContent;
  } catch (error) {
    console.error("Error converting JSON to M3U:", error);
    throw new Error("Failed to convert playlist to M3U: " + error.message);
  }
}

// Convert PLS content to JSON
/**
 * @brief Convert PLS playlist content to JSON format
 * Parses PLS format and converts it to the application's JSON stream format
 *
 * This function parses PLS playlist content and converts it to the JSON format
 * used by the application. It handles the [playlist] header, File/Title entries,
 * and URL lines. For each valid stream entry, it creates a JSON object with
 * name and URL properties.
 *
 * The function performs validation on both names (max 96 chars) and URLs
 * (must be valid HTTP/HTTPS URLs, max 255 chars).
 *
 * @param {string} plsContent - The raw PLS file content as a string
 * @returns {string} - JSON string representation of the playlist
 * @throws {Error} - If conversion fails due to parsing errors
 */
function convertPLSToJSON(plsContent) {
  try {
    const lines = plsContent.split("\n");
    const streams = [];
    const entries = {};
    let entryCount = 0;

    // First pass: parse all entries
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i].trim();

      if (line.length === 0) continue;

      if (line.startsWith("NumberOfEntries=")) {
        entryCount = parseInt(line.split("=")[1]) || 0;
      } else if (line.startsWith("File")) {
        const match = line.match(/File(\d+)=(.+)/);
        if (match) {
          const index = match[1];
          const url = match[2];
          if (!entries[index]) entries[index] = {};
          entries[index].url = url;
        }
      } else if (line.startsWith("Title")) {
        const match = line.match(/Title(\d+)=(.+)/);
        if (match) {
          const index = match[1];
          const title = match[2];
          if (!entries[index]) entries[index] = {};
          entries[index].title = title;
        }
      }
    }

    // Second pass: convert to streams array
    for (const index in entries) {
      const entry = entries[index];
      if (
        entry.url &&
        (entry.url.startsWith("http://") || entry.url.startsWith("https://"))
      ) {
        // Validate URL
        try {
          new URL(entry.url);
        } catch (e) {
          console.warn("Skipping invalid URL in PLS file:", entry.url);
          continue;
        }

        // Use title if available, otherwise generate a name
        let name = entry.title || "Stream " + (streams.length + 1);

        // Validate name
        if (name.length > 96) {
          name = name.substring(0, 93) + "...";
        }

        if (entry.url.length <= MAX_URL_LENGTH) {
          streams.push({
            name: name,
            url: entry.url,
          });
        } else {
          console.warn(
            "Skipping URL that exceeds maximum length:",
            entry.url,
          );
        }
      }
    }

    return JSON.stringify(streams);
  } catch (error) {
    console.error("Error converting PLS to JSON:", error);
    throw new Error("Failed to convert PLS file: " + error.message);
  }
}

// Convert JSON content to PLS
/**
 * @brief Convert JSON playlist to PLS format
 * Converts the application's JSON stream format to PLS playlist format
 *
 * This function converts the application's JSON playlist format to PLS format
 * for export. It generates a proper PLS header ([playlist]), NumberOfEntries,
 * and File/Title entries for each stream.
 *
 * The function performs validation on both names (max 96 chars) and URLs
 * (must be valid HTTP/HTTPS URLs, max 255 chars) and skips invalid entries.
 *
 * @param {Array} jsonData - Array of stream objects with name and url properties
 * @returns {string} - PLS formatted playlist as a string
 * @throws {Error} - If conversion fails due to invalid data format
 */
function convertJSONToPLS(jsonData) {
  try {
    let plsContent = "[playlist]\n";
    let entryCount = 0;

    if (!Array.isArray(jsonData)) {
      throw new Error("Invalid JSON format: expected array of streams");
    }

    jsonData.forEach((item, index) => {
      if (item.name && item.url) {
        // Validate URL
        try {
          new URL(item.url);
        } catch (e) {
          console.warn("Skipping invalid URL in JSON:", item.url);
          return;
        }

        // Validate URL length
        if (item.url.length > MAX_URL_LENGTH) {
          console.warn("Skipping URL that exceeds maximum length:", item.url);
          return;
        }

        // Validate and sanitize name
        let sanitizedName = item.name.trim();
        if (sanitizedName.length > 96) {
          sanitizedName = sanitizedName.substring(0, 93) + "...";
        }

        entryCount++;
        plsContent += `File${entryCount}=${item.url}\n`;
        plsContent += `Title${entryCount}=${sanitizedName}\n`;
      }
    });

    plsContent += `NumberOfEntries=${entryCount}\n`;
    plsContent += "Version=2\n";

    return plsContent;
  } catch (error) {
    console.error("Error converting JSON to PLS:", error);
    throw new Error("Failed to convert playlist to PLS: " + error.message);
  }
}

// Simple modal dialog function
function showModal(title, message) {
  // Remove any existing modal
  const existingModal = $("configModal");
  if (existingModal) {
    existingModal.remove();
  }

  // Create modal element
  const modal = document.createElement("dialog");
  modal.id = "configModal";
  modal.innerHTML = `
        <article>
            <header>
                <h2>${escapeHtml(String(title))}</h2>
            </header>
            <p>${escapeHtml(String(message))}</p>
            <footer>
                <div role="group">
                    <button onclick="$('configModal').remove()">OK</button>
                </div>
            </footer>
        </article>
    `;

  document.body.appendChild(modal);
  modal.showModal();
}


function validateStreamURL(url) {
  // Empty
  if (!url) {
    return false;
  }
  // Ensure url is a string
  if (typeof url !== 'string') {
    return false;
  }
  if (
    !url.startsWith("http://") &&
    !url.startsWith("https://")
  ) {
    return false;
  }
  // Additional URL validation
  try {
    new URL(url);
  } catch (e) {
    return false;
  }
  // Validate URL length
  if (url.length > MAX_URL_LENGTH) {
    return false;
  }
  return true;
}

// Helper function to escape HTML entities
function escapeHtml(unsafe) {
  if (typeof unsafe !== "string") return "";
  return unsafe
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

/**
 * @brief Make a proxy request through the ESP32
 * @param {string} url - Target URL to request
 * @param {Object} options - Fetch options (only headers are used; the proxy is GET only)
 * @returns {Promise<Response>} - Fetch response
 */
async function proxyFetch(url, options = {}) {
  // The device proxy only fetches plain HTTP (TLS needs more heap than the
  // radio can spare), so downgrade HTTPS URLs
  let httpUrl = url;
  if (url.startsWith("https://")) {
    httpUrl = "http://" + url.substring(8);
  }
  const proxyUrl = `/api/proxy?url=${encodeURIComponent(httpUrl)}`;
  return fetch(proxyUrl, {
    method: "GET",
    headers: {
      "X-Requested-With": "XMLHttpRequest",
      ...options.headers,
    },
  });
}



/**
 * @brief Fetch with fallback to a public CORS proxy
 * @description Tries a direct fetch; on a network/CORS error or non-OK status retries via allorigins.
 * @returns {Promise<Response>} an OK response
 */
async function fetchWithCors(url) {
  try {
    const r = await fetch(url);
    if (r.ok) return r;
  } catch (e) { /* CORS or network error: use proxy */ }
  const r = await fetch("https://api.allorigins.win/raw?url=" + encodeURIComponent(url));
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r;
}

/** Non-blocking notification that disappears after a short time. */
function showToast(message, ms = 3000) {
  let box = $("toast-box");
  if (!box) {
    box = document.createElement("div");
    box.id = "toast-box";
    box.setAttribute("role", "status");
    document.body.appendChild(box);
  }
  const t = document.createElement("div");
  t.className = "toast";
  t.textContent = message;
  box.appendChild(t);
  setTimeout(() => t.remove(), ms);
}

// ---- Shared navigation ----------------------------------------------------
const NAV_PAGES = [
  ["/", "Player", '<path d="M8 5v14l11-7z"/>'],
  ["/playlist", "Playlist", '<path d="M4 6h16v2H4zM4 11h16v2H4zM4 16h10v2H4z"/>'],
  ["/integrations", "Sources", '<path d="M12 3a9 9 0 100 18 9 9 0 000-18zm0 2c1.2 1.4 2 3.4 2.3 5.5H9.7C10 8.4 10.8 6.4 12 5zM5.3 11a7 7 0 013.4-5 12 12 0 00-1 5zm0 2h2.4a12 12 0 001 5 7 7 0 01-3.4-5zm4.4 0h4.6c-.3 2.1-1.1 4.1-2.3 5.5-1.2-1.4-2-3.4-2.3-5.5zm6.6 0h2.4a7 7 0 01-3.4 5 12 12 0 001-5zm2.4-2h-2.4a12 12 0 00-1-5 7 7 0 013.4 5z"/>'],
  ["/settings", "Settings", '<path d="M19.4 13a7.5 7.5 0 000-2l2-1.6-2-3.4-2.4 1a7.6 7.6 0 00-1.7-1L15 3.4h-4l-.4 2.6a7.6 7.6 0 00-1.7 1l-2.4-1-2 3.4 2 1.6a7.5 7.5 0 000 2l-2 1.6 2 3.4 2.4-1a7.600 7.600 0 001.700 1l.4 2.600h4l.4-2.600a7.600 7.600 0 001.700-1l2.400 1 2-3.400zM13 15.500a3.500 3.500 0 110-7 3.500 3.500 0 010 7z" />'],
  ["/about", "About", '<path d="M12 3a9 9 0 100 18 9 9 0 000-18zm1 14h-2v-6h2zm0-8h-2V7h2z"/>'],
];
// Old URLs that now point to the Settings page
const NAV_ALIASES = { "/wifi": "/settings", "/config": "/settings" };

/** Render the navigation bar into <nav id="site-nav">. */
function renderNav() {
  const nav = $("site-nav");
  if (!nav) return;
  let path = location.pathname.replace(/\/+$/, "").replace(/\.html$/, "") || "/";
  if (path === "/player") path = "/";
  path = NAV_ALIASES[path] || path;
  const links = NAV_PAGES.map(([p, label, icon]) =>
    `<li><a href="${p}"${p === path ? ' aria-current="page"' : ""}>` +
    `<svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor" aria-hidden="true">${icon}</svg>` +
    `<span>${label}</span></a></li>`).join("");
  nav.innerHTML = `
    <ul>
      <li>
        <img src="logo.png" alt="Logo" class="nav-logo" />
        <strong class="nav-text"><span class="cube">Cube</span><span class="radio">Radio</span></strong>
      </li>
    </ul>
    <ul class="nav-links" aria-label="Main">${links}</ul>
    <ul>
      <li>
        <button id="theme-toggle" class="outline" aria-label="Toggle theme" onclick="toggleTheme()">◐</button>
      </li>
    </ul>`;
}
