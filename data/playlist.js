/** Playlist page: editing, import/export, drag and drop. Requires scripts.js. */
/**
 * @brief Initialize the playlist page
 * @description Loads the existing playlist when the playlist page loads
 */
function initPlaylistPage() {
  // Load existing playlist when page loads
  loadStreams();
}

/**
 * @brief Render the playlist in the UI
 * Updates the playlist display with current streams and provides editing controls
 *
 * This function populates the playlist management interface with the current streams.
 * For each stream, it creates editable input fields for name and URL, along with
 * a delete button. It also handles the empty playlist case with a helpful message.
 * The playlist items are draggable for reordering.
 */
function renderPlaylist() {
  const playlistBody = $("playlist-body");
  if (!playlistBody) {
    console.warn("Playlist element not found");
    return;
  }
  // Reset the content
  playlistBody.innerHTML = "";
  // No streams in playlist
  if (streams.length === 0) {
    const item = document.createElement("div");
    item.innerHTML = '<em class="empty-playlist">No streams in playlist.</em>';
    playlistBody.appendChild(item);
    return;
  }
  // Make the playlist container a drop zone
  playlistBody.setAttribute("data-dropzone", "true");
  // Append the playlist items
  streams.forEach((stream, index) => {
    const item = document.createElement("div");
    item.role = "group";
    item.className = "playlist-item";
    item.draggable = true;
    item.dataset.index = index;
    // Create favicon preview if available
    let faviconHtml = "";
    if (stream.favicon) {
      faviconHtml = `<img class="favicon" src="${escapeHtml(stream.favicon)}" alt="Favicon">`;
    }
    item.innerHTML = `
      <div class="drag-handle">⋮⋮</div>
      <input type="text" value="${escapeHtml(stream.name)}" onchange="updateStream(${index}, 'name', this.value)">
      <input type="text" value="${escapeHtml(stream.url)}" onchange="updateStream(${index}, 'url', this.value)">
      <button onclick="playStreamFromPlaylist(${index})">Play</button>
      <button class="secondary" onclick="deleteStream(${index})">Delete</button>
    `;
    // Add drag and drop event listeners
    item.addEventListener("dragstart", handleDragStart);
    item.addEventListener("dragover", handleDragOver);
    item.addEventListener("dragleave", handleDragLeave);
    item.addEventListener("drop", handleDrop);
    item.addEventListener("dragend", handleDragEnd);
    // Append the item to the playlist
    playlistBody.appendChild(item);
  });
  // Add drop event listener to the playlist container
  playlistBody.addEventListener("dragover", handleDragOver);
  playlistBody.addEventListener("dragleave", handleDragLeave);
  playlistBody.addEventListener("drop", handleDropContainer);
}

/**
 * @brief Update a stream field in the playlist
 * Validates and updates a specific field (name or URL) of a stream
 *
 * This function updates either the name or URL field of a stream at the specified index.
 * It performs appropriate validation based on the field being updated:
 * - For URLs: Validates format, structure, and length (max 128 chars)
 * - For names: Validates non-empty and length (max 96 chars)
 *
 * @param {number} index - The index of the stream to update
 * @param {string} field - The field to update ('name' or 'url')
 * @param {string} value - The new value for the field
 */
function updateStream(index, field, value) {
  // Check the index
  if (index < 0 || index >= streams.length) {
    return;
  }
  if (!streams[index]) {
    return;
  }
  // Trim the sent value
  const trimmedValue = value.trim();
  // Validate URL format if updating URL field
  if (field === "url") {
    if (!validateStreamURL(trimmedValue)) {
      return;
    }
  }
  // Validate name field
  else if (field === "name") {
    // Empty
    if (!trimmedValue) {
      return;
    }
    // Validate name length
    if (trimmedValue.length > 96) {
      return;
    }
  }
  // Store the new value
  streams[index][field] = trimmedValue;
}

function deleteStream(index) {
  // Check the index
  if (index < 0 || index >= streams.length) {
    return;
  }
  // Create modal for confirmation
  const modal = document.createElement("dialog");
  modal.id = "deleteModal";
  modal.innerHTML = `
    <article>
      <header>
        <h2>Confirm deletion</h2>
      </header>
      <p>Are you sure you want to delete this stream?</p>
      <footer>
        <div role="group">
          <button onclick="confirmDeleteStream(${index})">Delete</button>
          <button class="secondary" onclick="$('deleteModal').remove()">Cancel</button>
        </div>
      </footer>
    </article>
  `;
  document.body.appendChild(modal);
  modal.showModal();
}

function confirmDeleteStream(index) {
  // Close and remove modal
  const modal = $("deleteModal");
  if (modal) {
    modal.remove();
  }
  // Perform deletion
  streams.splice(index, 1);
  renderPlaylist();
}

async function savePlaylist() {
  if (streams.length === 0) {
    // Create modal for confirmation
    const modal = document.createElement("dialog");
    modal.id = "emptyPlaylistModal";
    modal.innerHTML = `
      <article>
        <header>
          <h2>Empty Playlist</h2>
        </header>
        <p>Playlist is empty. Do you want to save an empty playlist?</p>
        <footer>
          <div role="group">
            <button onclick="confirmSaveEmptyPlaylist()">Save empty playlist</button>
            <button class="secondary" onclick="$('emptyPlaylistModal').remove()">Cancel</button>
          </div>
        </footer>
      </article>
    `;
    document.body.appendChild(modal);
    modal.showModal();
    return;
  }
  // If playlist is not empty, proceed with saving
  savePlaylistInternal();
}

function confirmSaveEmptyPlaylist() {
  // Close and remove modal
  const modal = $("emptyPlaylistModal");
  if (modal) {
    modal.remove();
  }
  // Proceed with saving
  savePlaylistInternal();
}

async function savePlaylistInternal() {
  // Validate each stream in the playlist
  for (let i = 0; i < streams.length; i++) {
    const stream = streams[i];
    if (!stream || typeof stream !== "object") {
      return;
    }
    if (!stream.name || !stream.name.trim()) {
      return;
    }
    if (!validateStreamURL(stream.url)) {
      return;
    }
  }
  // Show loading state
  const saveButton = $("save-playlist-btn");
  const originalText = saveButton ? saveButton.textContent : null;
  if (saveButton) {
    saveButton.textContent = "Saving playlist...";
    saveButton.disabled = true;
  }
  // Convert streams to JSON
  let jsonData;
  try {
    jsonData = JSON.stringify(streams);
  } catch (error) {
    console.error("Error serializing playlist:", error);
    showModal("Error serializing playlist", error);
    if (saveButton) {
      saveButton.textContent = originalText;
      saveButton.disabled = false;
    }
    return;
  }
  // Debug
  console.log("Saving playlist:", jsonData);
  // Try to send to server
  try {
    const response = await fetch("/api/streams", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Requested-With": "XMLHttpRequest",
      },
      body: jsonData,
    });
    if (response.ok) {
      // Handle JSON response
      const result = await response.json();
      if (result.status === "success") {
        // Success - no toast needed
      } else {
        throw new Error(result.message || "Unknown error");
      }
    } else {
      const error = await response.text();
      throw new Error(`${response.status} ${response.statusText} - ${error}`);
    }
  } catch (error) {
    console.error("Error saving playlist:", error);
    showModal("Error saving playlist", error);
  } finally {
    // Restore button state
    if (saveButton) {
      saveButton.textContent = originalText;
      saveButton.disabled = false;
    }
  }
}




// Drag and drop functions for playlist reordering
let dragSrcElement = null;

function handleDragStart(e) {
  dragSrcElement = this;
  e.dataTransfer.effectAllowed = "move";
  e.dataTransfer.setData("text/html", this.innerHTML);
  this.classList.add("dragging");
}

function handleDragOver(e) {
  if (e.preventDefault) {
    e.preventDefault();
  }
  e.dataTransfer.dropEffect = "move";

  // Add visual indicator for drop target
  if (this !== dragSrcElement) {
    this.classList.add("drag-over");
  }

  return false;
}

function handleDragLeave(e) {
  this.classList.remove("drag-over");
}

function handleDrop(e) {
  if (e.stopPropagation) {
    e.stopPropagation();
  }

  if (dragSrcElement !== this) {
    const srcIndex = parseInt(dragSrcElement.dataset.index);
    const targetIndex = parseInt(this.dataset.index);

    // Reorder the streams array
    const movedItem = streams[srcIndex];
    streams.splice(srcIndex, 1);
    streams.splice(targetIndex, 0, movedItem);

    // Re-render the playlist to update indices
    renderPlaylist();
  }

  this.classList.remove("drag-over");
  return false;
}

function handleDropContainer(e) {
  if (e.stopPropagation) {
    e.stopPropagation();
  }

  // If dropping on the container (not on an item), move to the end
  if (dragSrcElement) {
    const srcIndex = parseInt(dragSrcElement.dataset.index);

    if (srcIndex !== streams.length - 1) {
      const movedItem = streams[srcIndex];
      streams.splice(srcIndex, 1);
      streams.push(movedItem);

      // Re-render the playlist to update indices
      renderPlaylist();
    }
  }

  return false;
}

function handleDragEnd(e) {
  const items = document.querySelectorAll(".playlist-item");
  items.forEach((item) => {
    item.classList.remove("dragging");
    item.classList.remove("drag-over");
  });
}





/**
 * @brief Add a new station to the playlist
 * Validates user input and adds a new stream to the playlist
 *
 * This function handles the addition of a new stream to the playlist. It performs
 * comprehensive validation on both the stream name and URL including:
 * - Non-empty validation
 * - Length limits (96 chars for name, 128 chars for URL)
 * - URL format validation (must start with http:// or https://)
 * - Proper URL structure validation
 *
 * After successful validation, the stream is added to the playlist and the UI is updated.
 */
function addStation() {
  const name = $("name");
  const url = $("url");
  // Checks needed, should never be null
  if (!name || !url) {
    return;
  }
  // Reset aria-invalid attributes
  name.removeAttribute("aria-invalid");
  url.removeAttribute("aria-invalid");
  // Check if playlist is already at maximum capacity
  if (streams.length >= 20) {
    showModal("Error", "Playlist is full. Maximum 20 streams allowed.");
    return;
  }
  // Debug log
  console.log("Adding stream:", { name: name.value, url: url.value });
  // Trim and validate name
  const trimmedName = name.value.trim();
  if (!trimmedName) {
    name.setAttribute("aria-invalid", "true");
    name.focus();
    return;
  }
  // Validate name length
  if (trimmedName.length > 96) {
    name.setAttribute("aria-invalid", "true");
    name.focus();
    return;
  }
  // Trim and validate URL
  const trimmedUrl = url.value.trim();
  if (!trimmedUrl) {
    url.setAttribute("aria-invalid", "true");
    url.focus();
    return;
  }
  // Validate URL format
  if (!validateStreamURL(trimmedUrl)) {
    url.setAttribute("aria-invalid", "true");
    url.focus();
    return;
  }

  streams.push({ name: trimmedName, url: trimmedUrl });
  renderPlaylist();
  // Clear form
  name.value = "";
  url.value = "";
  name.focus(); // Focus back to name field for next entry
}

function playStreamFromPlaylist(index) {
  if (index < 0 || index >= streams.length) {
    return;
  }
  const stream = streams[index];
  if (!stream || !stream.url) {
    return;
  }
  // Play the stream directly
  sendPlayRequest(stream.url, stream.name, index).catch((error) => {
    console.error("Error playing stream from playlist:", error);
    handlePlayError(error);
  });
}


async function importRemotePlaylist() {
  const urlInput = $("remote-playlist-url");
  const url = urlInput.value.trim();

  // Reset aria-invalid attribute
  urlInput.setAttribute("aria-invalid", "false");

  if (!url) {
    urlInput.setAttribute("aria-invalid", "true");
    showModal("Import Error", "Please enter a playlist URL");
    return;
  }

  // Validate URL format
  try {
    new URL(url);
  } catch (e) {
    urlInput.setAttribute("aria-invalid", "true");
    showModal("Import Error", "Invalid URL format");
    return;
  }

  // Show loading state
  const importButton = document.querySelector(
    'button[onclick="importRemotePlaylist()"]',
  );
  const originalText = importButton ? importButton.textContent : null;
  if (importButton) {
    importButton.textContent = "Importing...";
    importButton.disabled = true;
  }

  try {
    // Use proxyFetch instead of direct fetch
    let response = await proxyFetch(url);

    if (!response.ok) {
      throw new Error(
        `Failed to fetch playlist: ${response.status} ${response.statusText}`,
      );
    }

    const contentType = response.headers.get("content-type") || "";
    const textContent = await response.text();

    let playlistData;

    // Detect format based on content type or content
    if (
      url.toLowerCase().endsWith(".m3u") ||
      url.toLowerCase().endsWith(".m3u8") ||
      contentType.includes("audio/x-mpegurl") ||
      contentType.includes("application/x-mpegurl") ||
      textContent.includes("#EXTM3U")
    ) {
      // M3U format
      playlistData = JSON.parse(convertM3UToJSON(textContent));
    } else if (
      url.toLowerCase().endsWith(".pls") ||
      contentType.includes("audio/x-scpls") ||
      textContent.includes("[playlist]")
    ) {
      // PLS format
      playlistData = JSON.parse(convertPLSToJSON(textContent));
    } else if (
      contentType.includes("application/json") ||
      url.toLowerCase().endsWith(".json") ||
      textContent.trim().startsWith("{") ||
      textContent.trim().startsWith("[")
    ) {
      // JSON format
      const jsonData = JSON.parse(textContent);

      // Validate the JSON structure
      if (!Array.isArray(jsonData)) {
        throw new Error("Invalid playlist format: expected array of streams");
      }

      // Validate each stream in the playlist and skip invalid ones
      const validStreams = [];
      for (let i = 0; i < jsonData.length; i++) {
        const stream = jsonData[i];
        if (!stream || typeof stream !== "object") {
          console.warn(
            `Skipping invalid stream at position ${i + 1}: not an object`,
          );
          continue;
        }

        if (!stream.name || !stream.name.trim()) {
          console.warn(`Skipping stream at position ${i + 1}: empty name`);
          continue;
        }

        if (!stream.url) {
          console.warn(`Skipping stream at position ${i + 1}: no URL`);
          continue;
        }

        if (
          !stream.url.startsWith("http://") &&
          !stream.url.startsWith("https://")
        ) {
          console.warn(
            `Skipping stream at position ${i + 1}: invalid URL format`,
          );
          continue;
        }

        try {
          new URL(stream.url);
        } catch (e) {
          console.warn(`Skipping stream at position ${i + 1}: invalid URL`);
          continue;
        }

        // If we get here, the stream is valid
        validStreams.push(stream);
      }

      playlistData = validStreams;
    } else {
      throw new Error("Unsupported playlist format");
    }

    // Show selection modal
    showPlaylistSelectionModal(playlistData);

    // Clear the input field
    urlInput.value = "";
  } catch (error) {
    console.error("Error importing remote playlist:", error);
    showModal(
      "Import Error",
      "Error importing remote playlist: " + error.message,
    );
  } finally {
    // Restore button state
    if (importButton) {
      importButton.textContent = originalText || "Import";
      importButton.disabled = false;
    }
  }
}

function showPlaylistSelectionModal(playlistData) {
  // Remove any existing modal
  const existingModal = $("playlistSelectionModal");
  if (existingModal) {
    existingModal.remove();
  }

  // Store playlist data in a global variable for access by modal functions
  window.currentPlaylistData = playlistData;

  // Create modal element
  const modal = document.createElement("dialog");
  modal.id = "playlistSelectionModal";
  modal.className = "playlist-selection-modal";

  // Create modal content
  let modalContent = `
        <article>
            <header>
                <h2>Select Streams to Import</h2>
                <p>${playlistData.length} stream(s) found in the playlist</p>
            </header>
            <div class="playlist-items-container">
                <div class="select-all-container">
                    <label>
                        <input type="checkbox" id="selectAllCheckbox" checked>
                        <strong>Select / Deselect all</strong>
                    </label>
                </div>
    `;

  // Add checkbox for each stream
  playlistData.forEach((stream, index) => {
    modalContent += `
            <div class="playlist-item">
                <label>
                    <input type="checkbox" checked data-index="${index}" class="stream-checkbox">
                    <span class="stream-info">
                        <strong>${escapeHtml(stream.name)}</strong><br>
                        <small>${escapeHtml(stream.url)}</small>
                    </span>
                </label>
            </div>
        `;
  });

  modalContent += `
            </div>
            <footer class="grid">
                <div role="group">
                    <button id="appendSelectedBtn">Append Selected</button>
                    <button class="secondary" id="replaceAllBtn">Replace All</button>
                    <button class="secondary" onclick="$('playlistSelectionModal').remove()">Cancel</button>
                </div>
            </footer>
        </article>
    `;

  modal.innerHTML = modalContent;
  document.body.appendChild(modal);
  modal.showModal();

  // Add event listeners for buttons
  document
    .getElementById("appendSelectedBtn")
    .addEventListener("click", function () {
      appendSelectedStreams();
    });

  document
    .getElementById("replaceAllBtn")
    .addEventListener("click", function () {
      replaceWithSelectedStreams();
    });

  // Add event listener for select all checkbox
  const selectAllCheckbox = $("selectAllCheckbox");
  if (selectAllCheckbox) {
    selectAllCheckbox.addEventListener("change", function () {
      const checkboxes = document.querySelectorAll(
        "#playlistSelectionModal .stream-checkbox",
      );
      checkboxes.forEach((checkbox) => {
        checkbox.checked = this.checked;
      });
    });
  }
}

function appendSelectedStreams() {
  const checkboxes = document.querySelectorAll(
    "#playlistSelectionModal .stream-checkbox",
  );
  const selectedStreams = [];
  const playlistData = window.currentPlaylistData;

  checkboxes.forEach((checkbox) => {
    if (checkbox.checked) {
      const index = parseInt(checkbox.dataset.index);
      selectedStreams.push(playlistData[index]);
    }
  });

  // Append selected streams to current playlist
  streams = streams.concat(selectedStreams);
  renderPlaylist();

  // Close modal
  $("playlistSelectionModal").remove();
}

function replaceWithSelectedStreams() {
  const checkboxes = document.querySelectorAll(
    "#playlistSelectionModal .stream-checkbox",
  );
  const selectedStreams = [];
  const playlistData = window.currentPlaylistData;

  checkboxes.forEach((checkbox) => {
    if (checkbox.checked) {
      const index = parseInt(checkbox.dataset.index);
      selectedStreams.push(playlistData[index]);
    }
  });

  // Replace current playlist with selected streams
  streams = selectedStreams;
  renderPlaylist();

  // Close modal
  $("playlistSelectionModal").remove();
}



// Handle import playlist selection
function handlePlaylistFileSelect() {
  const fileInput = $("playlist-file");
  const importButton = $("upload-playlist-btn");
  importButton.disabled = !fileInput.files.length;
}


async function uploadPlaylist() {
  const fileInput = $("playlist-file");
  const file = fileInput.files[0];

  if (!file) {
    return;
  }

  console.log("Uploading playlist file:", file);

  // Check file extension
  const fileName = file.name.toLowerCase();
  let fileType;
  if (fileName.endsWith(".json")) {
    fileType = "json";
  } else if (fileName.endsWith(".m3u") || fileName.endsWith(".m3u8")) {
    fileType = "m3u";
  } else if (fileName.endsWith(".pls")) {
    fileType = "pls";
  } else {
    // Clear file input on error
    fileInput.value = "";
    return;
  }

  // Show loading state
  const uploadButton = $("upload-playlist-btn");
  const originalText = uploadButton ? uploadButton.textContent : null;
  if (uploadButton) {
    uploadButton.textContent = "Uploading...";
    uploadButton.disabled = true;
  }

  // Read file content
  const reader = new FileReader();
  reader.onload = async function (e) {
    const fileContent = e.target.result;
    console.log("File content:", fileContent);

    try {
      let playlistData;

      // Process based on file type
      if (fileType === "json") {
        // Parse JSON content
        const jsonData = JSON.parse(fileContent);

        // Validate the JSON structure
        if (!Array.isArray(jsonData)) {
          throw new Error(
            "Invalid playlist format: expected array of streams",
          );
        }

        // Validate each stream in the playlist and skip invalid ones
        const validStreams = [];
        for (let i = 0; i < jsonData.length; i++) {
          const stream = jsonData[i];
          if (!stream || typeof stream !== "object") {
            console.warn(
              `Skipping invalid stream at position ${i + 1}: not an object`,
            );
            continue;
          }

          if (!stream.name || !stream.name.trim()) {
            console.warn(`Skipping stream at position ${i + 1}: empty name`);
            continue;
          }

          if (!stream.url) {
            console.warn(`Skipping stream at position ${i + 1}: no URL`);
            continue;
          }

          if (
            !stream.url.startsWith("http://") &&
            !stream.url.startsWith("https://")
          ) {
            console.warn(
              `Skipping stream at position ${i + 1}: invalid URL format`,
            );
            continue;
          }

          try {
            new URL(stream.url);
          } catch (e) {
            console.warn(`Skipping stream at position ${i + 1}: invalid URL`);
            continue;
          }

          // If we get here, the stream is valid
          validStreams.push(stream);
        }

        playlistData = validStreams;
      } else if (fileType === "m3u") {
        // Convert M3U to JSON
        const jsonData = convertM3UToJSON(fileContent);
        console.log("JSON content:", jsonData);

        // Parse JSON content
        playlistData = JSON.parse(jsonData);
      } else if (fileType === "pls") {
        // Convert PLS to JSON
        const jsonData = convertPLSToJSON(fileContent);
        console.log("JSON content:", jsonData);

        // Parse JSON content
        playlistData = JSON.parse(jsonData);
      }

      // Show selection modal
      showPlaylistSelectionModal(playlistData);
    } catch (error) {
      console.error("Error processing playlist:", error);
    } finally {
      // Clear file input in all cases
      fileInput.value = "";
      // Restore button state
      if (uploadButton) {
        uploadButton.textContent = originalText || "Upload Playlist";
        uploadButton.disabled = false;
      }
    }
  };
  reader.onerror = function () {
    fileInput.value = "";
    // Restore button state
    if (uploadButton) {
      uploadButton.textContent = originalText || "Upload Playlist";
      uploadButton.disabled = false;
    }
  };
  reader.readAsText(file);
}

async function downloadJSON() {
  // Show loading state
  const downloadButton = $("download-json-btn");
  const originalText = downloadButton ? downloadButton.textContent : null;
  if (downloadButton) {
    downloadButton.textContent = "Downloading...";
    downloadButton.disabled = true;
  }

  try {
    const response = await fetch("/api/streams", {
      headers: {
        Accept: "application/json",
        "X-Requested-With": "XMLHttpRequest",
      },
    });
    console.log("Download JSON response status:", response.status);

    if (response.ok) {
      const jsonContent = await response.text();
      const blob = new Blob([jsonContent], { type: "application/json" });
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download =
        "CubeRadio-" + new Date().toISOString().split("T")[0] + ".json";
      document.body.appendChild(a);
      a.click();
      window.URL.revokeObjectURL(url);
      document.body.removeChild(a);
    } else {
      const error = await response.text();
      console.error("Error downloading JSON:", error);
    }
  } catch (error) {
    console.error("Error downloading JSON:", error);
  } finally {
    // Restore button state
    if (downloadButton) {
      downloadButton.textContent = originalText || "Download JSON";
      downloadButton.disabled = false;
    }
  }
}

async function downloadM3U() {
  // Show loading state
  const downloadButton = $("download-m3u-btn");
  const originalText = downloadButton ? downloadButton.textContent : null;
  if (downloadButton) {
    downloadButton.textContent = "Downloading...";
    downloadButton.disabled = true;
  }

  try {
    const response = await fetch("/api/streams", {
      headers: {
        Accept: "application/json",
        "X-Requested-With": "XMLHttpRequest",
      },
    });
    console.log("Download JSON response status:", response.status);

    if (response.ok) {
      const jsonData = await response.json();
      const m3uContent = convertJSONToM3U(jsonData);
      const blob = new Blob([m3uContent], { type: "audio/x-mpegurl" });
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download =
        "CubeRadio-" + new Date().toISOString().split("T")[0] + ".m3u";
      document.body.appendChild(a);
      a.click();
      window.URL.revokeObjectURL(url);
      document.body.removeChild(a);
    } else {
      const error = await response.text();
      console.error("Error downloading JSON:", error);
    }
  } catch (error) {
    console.error("Error downloading playlist:", error);
  } finally {
    // Restore button state
    if (downloadButton) {
      downloadButton.textContent = originalText || "Download M3U";
      downloadButton.disabled = false;
    }
  }
}

async function downloadPLS() {
  // Show loading state
  const downloadButton = $("download-pls-btn");
  const originalText = downloadButton ? downloadButton.textContent : null;
  if (downloadButton) {
    downloadButton.textContent = "Downloading...";
    downloadButton.disabled = true;
  }

  try {
    const response = await fetch("/api/streams", {
      headers: {
        Accept: "application/json",
        "X-Requested-With": "XMLHttpRequest",
      },
    });
    console.log("Download JSON response status:", response.status);

    if (response.ok) {
      const jsonData = await response.json();
      const plsContent = convertJSONToPLS(jsonData);
      const blob = new Blob([plsContent], { type: "audio/x-scpls" });
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download =
        "CubeRadio-" + new Date().toISOString().split("T")[0] + ".pls";
      document.body.appendChild(a);
      a.click();
      window.URL.revokeObjectURL(url);
      document.body.removeChild(a);
    } else {
      const error = await response.text();
      console.error("Error downloading JSON:", error);
    }
  } catch (error) {
    console.error("Error downloading playlist:", error);
  } finally {
    // Restore button state
    if (downloadButton) {
      downloadButton.textContent = originalText || "Download PLS";
      downloadButton.disabled = false;
    }
  }
}

