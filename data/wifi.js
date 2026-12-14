/** WiFi page: networks, scan, connection status. Requires scripts.js. */
/**
 * @brief Initialize the WiFi configuration page
 * @description Loads existing WiFi configuration when the WiFi page loads
 */
function initWiFiPage() {
  // Load existing WiFi configuration when page loads
  loadConnectionStatus();
  loadConfiguredNetworks();
}

// WiFi functions
let networkCount = 1;
let configuredNetworks = [];
let wifiNetworks = []; // Store WiFi networks with full data

async function loadWiFiConfiguration() {
  try {
    const response = await fetch("/api/wifi/config");
    const data = await response.json();

    // Handle consistent data structure for configured networks
    let configNetworks = [];

    if (Array.isArray(data)) {
      // If array of objects with ssid property (new format)
      if (
        data.length > 0 &&
        typeof data[0] === "object" &&
        data[0].hasOwnProperty("ssid")
      ) {
        configuredNetworks = data.map((network) => network.ssid);
        configNetworks = data.map((network) => ({
          ssid: network.ssid || "",
          password: network.password || "",
        }));
      }
      // If array of strings (SSIDs only - old format)
      else {
        configuredNetworks = data;
        configNetworks = data.map((ssid, index) => ({ ssid, password: "" }));
      }
    } else if (data.configured && Array.isArray(data.configured)) {
      // If object with configured array
      configuredNetworks = data.configured;
      configNetworks = data.configured.map((ssid, index) => ({
        ssid,
        password: "",
      }));
    } else if (data.networks && Array.isArray(data.networks)) {
      // If object with networks array containing objects with ssid property
      configuredNetworks = data.networks
        .map((network) =>
          typeof network === "string" ? network : network.ssid,
        )
        .filter((ssid) => ssid);
      configNetworks = data.networks.map((network) => ({
        ssid: typeof network === "string" ? network : network.ssid || "",
        password: network.password || "",
      }));
    } else {
      configuredNetworks = [];
      configNetworks = [];
    }

    // Store the full network data for drag and drop reordering
    wifiNetworks = [...configNetworks];

    // Also populate the form with configured networks
    // Clear existing fields except the first one
    const networkFields = $("wifi-form");
    if (networkFields) {
      while (networkFields.children.length > 1) {
        networkFields.removeChild(networkFields.lastChild);
      }

      // Reset network count
      networkCount = 1;

      // Populate with configured networks
      if (configNetworks.length > 0) {
        // Fill the first entry
        const firstSSID = $("ssid0");
        const firstPassword = $("password0");
        if (firstSSID) {
          firstSSID.value = configNetworks[0].ssid || "";
          firstSSID.setAttribute("aria-invalid", "false");
        }
        if (firstPassword) {
          // Since we don't receive passwords from the server, leave password field empty
          // but mark it as having a saved password
          if (configNetworks[0].password) {
            firstPassword.placeholder =
              "Password saved (leave blank to keep)";
            firstPassword.dataset.hasPassword = "true";
          } else {
            firstPassword.placeholder = "Enter password";
          }
          firstPassword.value = "";
          firstPassword.setAttribute("aria-invalid", "false");
        }

        // Add additional entries for each configured network
        for (let i = 1; i < configNetworks.length && i < 5; i++) {
          addNetworkField();
          const ssidElement = $(`ssid${i}`);
          const passwordElement = $(`password${i}`);
          if (ssidElement) {
            ssidElement.value = configNetworks[i].ssid || "";
            ssidElement.setAttribute("aria-invalid", "false");
          }
          if (passwordElement) {
            // Since we don't receive passwords from the server, leave password field empty
            // but mark it as having a saved password
            if (configNetworks[i].password) {
              passwordElement.placeholder =
                "Password saved (leave blank to keep)";
              passwordElement.dataset.hasPassword = "true";
            } else {
              passwordElement.placeholder = "Enter password";
            }
            passwordElement.value = "";
            passwordElement.setAttribute("aria-invalid", "false");
          }
        }
        networkCount = configNetworks.length;
      }
    }

    // Add drag and drop event listeners to existing network entries
    addDragAndDropToWiFiNetworks();

    return data;
  } catch (error) {
    console.error("Error loading WiFi configuration:", error);
    configuredNetworks = [];
    wifiNetworks = [];
    return [];
  }
}

// Keep the individual functions for backward compatibility but make them use the unified function
async function loadConfiguredNetworks() {
  try {
    await loadWiFiConfiguration();
  } catch (error) {
    console.error("Error loading configured networks:", error);
    configuredNetworks = [];
  }
}

function addNetworkField() {
  if (networkCount >= 5) {
    return;
  }

  const networkFields = $("wifi-form");
  const newEntry = document.createElement("div");
  newEntry.className = "network-entry";
  newEntry.role = "group";
  newEntry.draggable = true;
  newEntry.innerHTML = `
        <div class="drag-handle">⋮⋮</div>
        <input type="text" id="ssid${networkCount}" name="ssid${networkCount}" placeholder="Enter SSID">
        <input type="password" id="password${networkCount}" name="password${networkCount}" placeholder="Enter Password">
        <button type="button" class="remove-btn secondary" onclick="removeNetworkField(this)">Remove</button>
    `;
  networkFields.appendChild(newEntry);
  networkCount++;

  // Add drag and drop event listeners to the new entry
  addDragAndDropToWiFiNetworks();
}

function removeNetworkField(button) {
  if (document.querySelectorAll(".network-entry").length <= 1) {
    return;
  }

  button.parentElement.remove();
  networkCount = document.querySelectorAll(".network-entry").length;

  // Re-index the network fields after removal
  reindexNetworkFields();

  // Update drag and drop event listeners
  addDragAndDropToWiFiNetworks();
}

function reindexNetworkFields() {
  const networkEntries = document.querySelectorAll(".network-entry");
  networkEntries.forEach((entry, index) => {
    const ssidInput = entry.querySelector('input[type="text"]');
    const passwordInput = entry.querySelector('input[type="password"]');

    if (ssidInput) {
      ssidInput.id = `ssid${index}`;
      ssidInput.name = `ssid${index}`;
    }

    if (passwordInput) {
      passwordInput.id = `password${index}`;
      passwordInput.name = `password${index}`;
    }
  });
}

function handleWiFiFormSubmit(event) {
  // Prevent default form submission
  event.preventDefault();

  const networks = [];

  // Collect all network entries
  const networkEntries = document.querySelectorAll(".network-entry");
  networkEntries.forEach((entry, index) => {
    const ssidInput = entry.querySelector(`#ssid${index}`);
    const passwordInput = entry.querySelector(`#password${index}`);

    if (ssidInput && ssidInput.value.trim()) {
      const network = {
        ssid: ssidInput.value.trim(),
      };

      // Use actual password if available (for existing networks with dummy display)
      if (passwordInput) {
        if (passwordInput.dataset.hasPassword && !passwordInput.value) {
          // This is an existing network with a saved password that wasn't changed
          // Don't send the password field to keep the existing one
        } else if (passwordInput.value) {
          // This is a new network or an existing one with a changed password
          network.password = passwordInput.value;
        }
      }

      networks.push(network);
    }
  });

  if (networks.length === 0) {
    return;
  }

  // Show saving state
  const saveButton = document.querySelector('button[type="submit"]');
  const originalText = saveButton
    ? saveButton.textContent
    : "Save Configuration";
  if (saveButton) {
    saveButton.textContent = "Saving...";
    saveButton.disabled = true;
  }

  fetch("/api/wifi/save", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify(networks),
  })
    .then((response) => {
      if (response.ok) {
        // Success - no toast needed
      }
    })
    .catch((error) => {
      console.error("Error:", error);
    })
    .finally(() => {
      // Restore button state
      if (saveButton) {
        saveButton.textContent = originalText;
        saveButton.disabled = false;
      }
    });
}

// Drag and drop functions for WiFi networks
let dragSrcWiFiElement = null;

function handleWiFiDragStart(e) {
  dragSrcWiFiElement = this;
  e.dataTransfer.effectAllowed = "move";
  e.dataTransfer.setData("text/html", this.innerHTML);
  this.classList.add("dragging");
}

function handleWiFiDragOver(e) {
  if (e.preventDefault) {
    e.preventDefault();
  }
  e.dataTransfer.dropEffect = "move";

  // Add visual indicator for drop target
  if (this !== dragSrcWiFiElement) {
    this.classList.add("drag-over");
  }

  return false;
}

function handleWiFiDragLeave(e) {
  this.classList.remove("drag-over");
}

function handleWiFiDrop(e) {
  if (e.stopPropagation) {
    e.stopPropagation();
  }

  if (dragSrcWiFiElement !== this) {
    // Get the network entries container
    const networkFields = $("wifi-form");
    const entries = Array.from(
      networkFields.querySelectorAll(".network-entry"),
    );

    // Find source and target indices
    const srcIndex = entries.indexOf(dragSrcWiFiElement);
    const targetIndex = entries.indexOf(this);

    if (srcIndex !== -1 && targetIndex !== -1) {
      // Reorder the DOM elements
      if (srcIndex < targetIndex) {
        networkFields.insertBefore(dragSrcWiFiElement, this.nextSibling);
      } else {
        networkFields.insertBefore(dragSrcWiFiElement, this);
      }

      // Re-index the fields
      reindexNetworkFields();
    }
  }

  this.classList.remove("drag-over");
  return false;
}

function handleWiFiDragEnd(e) {
  const items = document.querySelectorAll(".network-entry");
  items.forEach((item) => {
    item.classList.remove("dragging");
    item.classList.remove("drag-over");
  });
}

function addDragAndDropToWiFiNetworks() {
  const networkEntries = document.querySelectorAll(".network-entry");
  networkEntries.forEach((entry) => {
    // Remove existing event listeners to prevent duplicates
    entry.removeEventListener("dragstart", handleWiFiDragStart);
    entry.removeEventListener("dragover", handleWiFiDragOver);
    entry.removeEventListener("dragleave", handleWiFiDragLeave);
    entry.removeEventListener("drop", handleWiFiDrop);
    entry.removeEventListener("dragend", handleWiFiDragEnd);

    // Add drag and drop event listeners
    entry.addEventListener("dragstart", handleWiFiDragStart);
    entry.addEventListener("dragover", handleWiFiDragOver);
    entry.addEventListener("dragleave", handleWiFiDragLeave);
    entry.addEventListener("drop", handleWiFiDrop);
    entry.addEventListener("dragend", handleWiFiDragEnd);
  });
}

// Attach event listener to WiFi form when page loads
window.addEventListener("load", function () {
  const wifiForm = $("wifi-form");
  if (wifiForm) {
    wifiForm.addEventListener("submit", handleWiFiFormSubmit);
  }
});

// Override the scanNetworks function to highlight configured networks
function scanNetworks() {
  const networksDiv = $("networks");
  if (!networksDiv) return;

  networksDiv.innerHTML =
    '<p class="scanning" aria-busy="true">Scanning for networks...</p>';

  // Disable scan button during scan
  const scanButton = document.querySelector(
    'button[onclick="scanNetworks()"]',
  );
  const originalText = scanButton ? scanButton.textContent : null;
  if (scanButton) {
    scanButton.textContent = "Scanning...";
    scanButton.disabled = true;
  }

  fetch("/api/wifi/scan")
    .then((response) => response.json())
    .then((data) => {
      networksDiv.innerHTML = "";

      // Handle the actual data structure from the API
      // The API returns an object with "networks" array and "configured" array
      let scanNetworks = [];
      if (data.networks && Array.isArray(data.networks)) {
        scanNetworks = data.networks;
      } else {
        // Fallback for unexpected data structure
        scanNetworks = [];
      }

      if (scanNetworks.length === 0) {
        networksDiv.innerHTML =
          '<p class="no-networks">No networks found. Move closer to your router or check if WiFi is enabled.</p>';
        return;
      }

      const networksList = document.createElement("div");
      networksList.className = "networks-list";

      scanNetworks.forEach((network) => {
        // Skip invalid networks
        if (!network || !network.ssid) return;

        const networkDiv = document.createElement("div");
        networkDiv.className = "network-item grid";

        // Check if this network is already configured
        const isConfigured =
          data.configured &&
          Array.isArray(data.configured) &&
          data.configured.includes(network.ssid);

        // Signal strength indicator
        let signalClass = "signal-weak";
        if (network.rssi > -60) signalClass = "signal-strong";
        else if (network.rssi > -70) signalClass = "signal-medium";

        // SSID comes from a broadcast beacon and is fully attacker-controlled,
        // so escape it for display and bind the handler in JS rather than
        // interpolating it into an onclick string (XSS).
        const safeSsid = escapeHtml(network.ssid);
        const marker = isConfigured ? "★" : "";
        const btnClass = isConfigured ? "btn-small secondary" : "btn-small";
        const btnLabel = isConfigured ? "Reconfigure" : "Select";
        if (isConfigured) networkDiv.classList.add("configured-network");
        networkDiv.innerHTML = `
                        <div class="configured-marker">${marker}</div>
                        <div class="network-name">${safeSsid}</div>
                        <div class="network-rssi ${signalClass}">${network.rssi} dBm</div>
                        <button class="${btnClass}">${btnLabel}</button>
                    `;
        networkDiv.querySelector("button").addEventListener("click", () => selectNetwork(network.ssid));

        networksList.appendChild(networkDiv);
      });

      networksDiv.appendChild(networksList);
    })
    .catch((error) => {
      console.error("Error scanning networks:", error);
      networksDiv.innerHTML =
        '<p class="error">Error scanning networks. Please try again.</p>';
    })
    .finally(() => {
      // Restore scan button
      if (scanButton) {
        scanButton.textContent = originalText || "Refresh networks";
        scanButton.disabled = false;
      }
    });
}

// Load current connection status
function loadConnectionStatus() {
  const statusDiv = $("connection-status");
  if (!statusDiv) return;

  statusDiv.innerHTML =
    '<p aria-busy="true">Loading connection status...</p>';

  fetch("/api/wifi/status")
    .then((response) => response.json())
    .then((data) => {
      if (data.connected) {
        statusDiv.innerHTML = `
                    <p><strong>Connected</strong></p>
                    <p>SSID: ${data.ssid || "Unknown"}</p>
                    <p>IP Address: ${data.ip || "Unknown"}</p>
                    <p>Signal Strength: ${data.rssi || "Unknown"} dBm</p>
                `;
      } else {
        statusDiv.innerHTML = "<p><strong>Not connected</strong></p>";
      }
    })
    .catch((error) => {
      console.error("Error loading connection status:", error);
      statusDiv.innerHTML = "<p>Error loading connection status</p>";
    });
}

function selectNetwork(ssid) {
  // Check if this network is already in the configured networks
  const networkEntries = document.querySelectorAll(".network-entry");
  for (let i = 0; i < networkEntries.length; i++) {
    const ssidInput = networkEntries[i].querySelector('input[type="text"]');
    if (ssidInput && ssidInput.value === ssid) {
      // Network already exists, focus on it
      ssidInput.focus();
      return;
    }
  }

  // If we have less than 5 networks, add a new entry
  if (networkCount < 5) {
    addNetworkField();
    // Set the SSID in the new entry
    const newIndex = networkCount - 1;
    const ssidInput = $(`ssid${newIndex}`);
    if (ssidInput) {
      ssidInput.value = ssid;
      // Focus on the password field for the new entry
      const passwordInput = $(`password${newIndex}`);
      if (passwordInput) {
        passwordInput.focus();
      }
    }
  } else {
    // If we already have 5 networks, update the last one
    const lastIndex = 4;
    const ssidInput = $(`ssid${lastIndex}`);
    if (ssidInput) {
      ssidInput.value = ssid;
      // Focus on the password field
      const passwordInput = $(`password${lastIndex}`);
      if (passwordInput) {
        passwordInput.focus();
      }
    }
  }
}

