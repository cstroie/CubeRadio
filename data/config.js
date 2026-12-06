/** Configuration page: hardware config, backup/restore. Requires scripts.js. */
/**
 * @brief Initialize the configuration page
 * @description Loads existing configuration and sets up form submit handler
 */
function initConfigPage() {
  // Load existing configuration when page loads
  loadConfig();
  // Set up form submit handler
  const configForm = $("config-form");
  if (configForm) {
    configForm.addEventListener("submit", function (e) {
      e.preventDefault();
      saveConfig();
    });
  }
}



/**
 * @brief Load configuration from server
 * @description Fetches the current device configuration and populates the form fields
 * @returns {Promise<void>}
 */
async function loadConfig() {
  // Reset aria-invalid attributes
  const configInputs = document.querySelectorAll("#config-form input, #config-form select");
  configInputs.forEach((input) => {
    input.removeAttribute("aria-invalid");
  });
  // Try to get the data from API
  try {
    const response = await fetch("/api/config");
    if (response.ok) {
      const config = await response.json();
      $("i2s-bclk").value = config.i2s_bclk;
      $("i2s-lrc").value = config.i2s_lrc;
      $("i2s-dout").value = config.i2s_dout;
      $("led-pin").value = config.led_pin;
      $("rotary-clk").value = config.rotary_clk;
      $("rotary-dt").value = config.rotary_dt;
      $("rotary-sw").value = config.rotary_sw;
      $("board-button").value = config.board_button;
      $("display-sda").value = config.display_sda;
      $("display-scl").value = config.display_scl;
      $("display-type").value = config.display_type;
      $("display-address").value = config.display_address;
      $("display-timeout").value = config.display_timeout;
      // Touch configuration
      if ($("touch-play")) $("touch-play").value = config.touch_play !== undefined ? config.touch_play : -1;
      if ($("touch-next")) $("touch-next").value = config.touch_next !== undefined ? config.touch_next : -1;
      if ($("touch-prev")) $("touch-prev").value = config.touch_prev !== undefined ? config.touch_prev : -1;
      if ($("touch-threshold")) $("touch-threshold").value = config.touch_threshold !== undefined ? config.touch_threshold : 40;
      if ($("touch-debounce")) $("touch-debounce").value = config.touch_debounce !== undefined ? config.touch_debounce : 50;
      
      // Populate display types dropdown with data from server
      if (config.displays && Array.isArray(config.displays)) {
        window.displayTypes = config.displays;
        const displayTypeSelect = $("display-type");
        if (displayTypeSelect) {
          displayTypeSelect.innerHTML = "";
          config.displays.forEach((displayName, index) => {
            const option = document.createElement("option");
            option.value = index;
            option.textContent = displayName;
            displayTypeSelect.appendChild(option);
          });
        }
      }
    }
  } catch (error) {
    console.error("Error loading hardware configuration:", error);
    showModal("Error loading configuration", error.message);
  }
}

/**
 * @brief Save configuration to server
 * @description Collects form data and sends it to the server to save device configuration
 * @returns {Promise<void>}
 */
async function saveConfig() {
  const configInputs = document.querySelectorAll("#config-form input, #config-form select");
  let hasErrors = false;
  // Reset all aria-invalid attributes
  configInputs.forEach((input) => {
    input.removeAttribute("aria-invalid");
  });
  // Validate all inputs
  configInputs.forEach((input) => {
    if (input.value && input.checkValidity()) {
      input.setAttribute("aria-invalid", "false");
    } else {
      input.setAttribute("aria-invalid", "true");
      hasErrors = true;
    }
  });
  if (hasErrors) {
    showModal("Validation Error", "Please correct the highlighted fields.");
    return;
  }
  // Collect form data
  const config = {
    i2s_bclk: parseInt($("i2s-bclk").value),
    i2s_lrc: parseInt($("i2s-lrc").value),
    i2s_dout: parseInt($("i2s-dout").value),
    led_pin: parseInt($("led-pin").value),
    rotary_clk: parseInt($("rotary-clk").value),
    rotary_dt: parseInt($("rotary-dt").value),
    rotary_sw: parseInt($("rotary-sw").value),
    board_button: parseInt($("board-button").value),
    display_sda: parseInt($("display-sda").value),
    display_scl: parseInt($("display-scl").value),
    display_type: parseInt($("display-type").value),
    display_address: parseInt($("display-address").value),
    display_timeout: parseInt($("display-timeout").value),
    // Touch configuration
    touch_play: parseInt($("touch-play").value),
    touch_next: parseInt($("touch-next").value),
    touch_prev: parseInt($("touch-prev").value),
    touch_threshold: parseInt($("touch-threshold").value),
    touch_debounce: parseInt($("touch-debounce").value),
  };
  // Try to send the data to API
  try {
    const response = await fetch("/api/config", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify(config),
    });
    if (response.ok) {
      showModal(
        "Configuration Saved",
        "Configuration saved successfully. Device restart required for changes to take effect.",
      );
    } else {
      showModal("Error", "Error saving configuration.");
    }
  } catch (error) {
    console.error("Error saving config:", error);
    showModal("Error saving configuration", error.message);
  }
}

// Configuration import/export functions
async function exportAllConfiguration() {
  try {
    const response = await fetch("/api/config/export");
    if (response.ok) {
      const blob = await response.blob();
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "cuberadio-config-export.json";
      document.body.appendChild(a);
      a.click();
      window.URL.revokeObjectURL(url);
      document.body.removeChild(a);
    } else {
      // Try to parse JSON error response
      let errorMessage = response.status;
      try {
        const errorData = await response.json();
        if (errorData.message) {
          errorMessage = errorData.message;
        }
      } catch (e) {
        // If JSON parsing fails, use the status text
        if (response.statusText) {
          errorMessage = response.statusText;
        }
      }
      showModal("Error exporting configurations", errorMessage);
    }
  } catch (error) {
    console.error("Error exporting configurations:", error);
    showModal("Error exporting configurations", error.message);
  }
}

// Handle import file selection
function handleImportFileSelect() {
  const fileInput = $("import-file");
  const importButton = $("import-button");
  importButton.disabled = !fileInput.files.length;
}

// Helper function to read file as text
function readFileAsText(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (e) => resolve(e.target.result);
    reader.onerror = (e) => reject(e);
    reader.readAsText(file);
  });
}

// Import all configuration
async function importAllConfiguration() {
  const fileInput = $("import-file");
  const importButton = $("import-button");
  const file = fileInput.files[0];
  if (!file) {
    showModal("Import Error", "Please select a JSON file to import");
    return;
  }
  // Show loading state
  const originalText = importButton.textContent;
  importButton.textContent = "Importing...";
  importButton.disabled = true;
  // Try to import
  try {
    // Read file content as text
    const fileContent = await readFileAsText(file);
    const response = await fetch("/api/config/import", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Requested-With": "XMLHttpRequest",
      },
      body: fileContent,
    });
    if (response.ok) {
      // Try to parse JSON success response
      try {
        const result = await response.json();
        if (result.status === "success") {
          showModal(
            "Import successful",
            result.message ||
              "Configuration imported successfully. Device restart required for changes to take effect.",
          );
        } else {
          showModal("Error importing configuration", result.message);
        }
      } catch (e) {
        // If JSON parsing fails, use the status text
        if (response.statusText) {
          showModal("Error importing configuration", response.statusText);
        }
      }
      // Clear the file input
      fileInput.value = "";
    } else {
      // Try to parse JSON error response
      let errorMessage = response.status;
      try {
        const errorData = await response.json();
        if (errorData.message) {
          errorMessage = errorData.message;
        }
      } catch (e) {
        // If JSON parsing fails, use the status text
        if (response.statusText) {
          errorMessage = response.statusText;
        }
      }
      showModal("Error importing configuration", errorMessage);
    }
  } catch (error) {
    console.error("Error importing configurations:", error);
    showModal("Error importing configurations", error.message);
  } finally {
    // Restore button state
    importButton.textContent = originalText;
    importButton.disabled = false;
  }
}




