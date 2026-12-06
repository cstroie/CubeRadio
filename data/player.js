/** Player page: playback, instant play, mixer, cover art, WebSocket status. Requires scripts.js. */
/**
 * @brief Initialize the main page
 * @description Sets up the main page by loading streams and connecting WebSocket
 */
function initMainPage() {
  // Load existing playlist when page loads
  loadStreams();
  // Connect to WebSocket
  connectWebSocket();
}

/**
 * @brief Play selected stream
 * @description Plays the stream selected in the main dropdown
 *
 * Implementation details:
 * - Shows loading state during play request
 * - Validates stream selection before playing
 * - Handles network errors gracefully
 * - Restores UI state after completion
 * - Provides user feedback on success/failure
 *
 * @returns {Promise<void>}
 */
async function playStream() {
  const { select, url, name } = getSelectedStream();
  if (!select) {
    return;
  }
  if (!validateStreamURL(url)) {
    return;
  }
  // Show loading state
  const playButton = $("play-stream-btn");
  const originalText = playButton ? playButton.textContent : "▶&nbsp;Play";
  if (playButton) {
    playButton.textContent = "Playing...";
    playButton.disabled = true;
  }
  try {
    await sendPlayRequest(url, name, select.selectedIndex - 1);
  } catch (error) {
    handlePlayError(error);
  } finally {
    // Restore button state
    if (playButton) {
      playButton.textContent = originalText;
      playButton.disabled = false;
    }
  }
}

function playSelectedStream() {
  const { select, url, name } = getSelectedStream();
  if (!select || select.selectedIndex === 0) {
    return; // No stream selected or it's the placeholder option
  }
  // Validate stream selection
  if (!validateStreamURL(url)) {
    return;
  }
  console.log("Playing selected stream:", { url, name });
  // Play the selected stream without showing toast
  sendPlayRequest(url, name, select.selectedIndex - 1).catch((error) => {
    showModal("Error playing stream", error.message);
    console.error("Error playing stream:", error);
  });
}

// Get selected stream from dropdown
function getSelectedStream() {
  const select = $("stream-select");
  if (!select) {
    return { select: null, url: null, name: null };
  }
  const option = select.options[select.selectedIndex];
  const url = select.value;
  const name = option ? option.dataset.name : "";
  console.log("Playing stream:", { url, name });
  return { select, url, name };
}

// Send play request to server
async function sendPlayRequest(url, name, index) {
  const response = await fetch("/api/player", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Requested-With": "XMLHttpRequest",
    },
    body: JSON.stringify({
      action: "play",
      url: url,
      name: name,
      index: index,
    }),
  });
  console.log(`Playing ${url}:`, response.status);
  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(
      `Failed to play stream: ${response.status} ${response.statusText} - ${errorText}`,
    );
  }
  const result = await response.json();
  if (result.status !== "success") {
    throw new Error(result.message || "Failed to play stream");
  }
}

// Handle play errors
function handlePlayError(error) {
  console.error("Error playing stream:", error);
  const errorMessage = error.message || "Unknown error occurred";
  showModal("Error playing stream", errorMessage + " Please check the stream URL and try again.");
}

// Stop current stream
async function stopStream() {
  // Show loading state
  const stopButton = $("stop-stream-btn");
  const originalText = stopButton ? stopButton.textContent : "⏹&nbsp;Stop";
  if (stopButton) {
    stopButton.textContent = "Stopping...";
    stopButton.disabled = true;
  }
  try {
    await sendStopRequest();
  } catch (error) {
    handleStopError(error);
  } finally {
    // Restore button state
    if (stopButton) {
      stopButton.textContent = originalText;
      stopButton.disabled = false;
    }
  }
}

// Send stop request to server
async function sendStopRequest() {
  const response = await fetch("/api/player", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Requested-With": "XMLHttpRequest",
    },
    body: JSON.stringify({ action: "stop" }),
  });
  console.log("Stopping current stream:", response.status);
  if (response.ok) {
    const result = await response.json();
    if (result.status !== "success") {
      throw new Error(result.message || "Failed to stop stream");
    }
  } else {
    throw new Error(
      `Failed to stop stream: ${response.status} ${response.statusText}`,
    );
  }
}

// Handle stop errors
function handleStopError(error) {
  console.error("Error stopping stream:", error);
  const errorMessage = error.message || "Unknown error occurred";
  showModal("Error stopping stream", errorMessage + ". Please try again.");
}

// Play instant stream from URL input
async function playInstantStream() {
  const urlInput = $("instant-url");
  const url = urlInput.value.trim();
  // Reset aria-invalid attribute
  urlInput.removeAttribute("aria-invalid");
  // Validate URL format
  if (!validateStreamURL(url)) {
    urlInput.setAttribute("aria-invalid", "true");
    showModal(
      "Play error",
      "Please enter a valid stream URL. Must start with http:// or https://",
    );
    return;
  }
  // Show loading state
  const playButton = $("play-instant-btn");
  const originalText = playButton ? playButton.textContent : "▶ Instant play";
  if (playButton) {
    playButton.textContent = "Processing...";
    playButton.disabled = true;
  }
  try {
    // Check if URL is a playlist by extension
    const lowerUrl = url.toLowerCase();
    if (
      lowerUrl.endsWith(".m3u") ||
      lowerUrl.endsWith(".m3u8") ||
      lowerUrl.endsWith(".pls") ||
      lowerUrl.endsWith(".json")
    ) {
      // It's a playlist, fetch and parse it
      const playlistData = await getPlaylistData(url);
      if (playlistData && playlistData.length > 0) {
        if (playlistData.length === 1) {
          // Only one stream, play it directly
          await sendPlayRequest(playlistData[0].url, playlistData[0].name, 0);
        } else {
          // Multiple streams, show selection modal
          showInstantPlaySelectionModal(playlistData, url);
          // Don't clear input yet, user needs to select
          if (playButton) {
            playButton.textContent = originalText;
            playButton.disabled = false;
          }
          return;
        }
      } else {
        throw new Error("No valid streams found in playlist");
      }
    } else {
      // Not a playlist, play directly
      await sendPlayRequest(url, "Instant stream", 0);
    }
    // Clear the input field after successful play
    urlInput.value = "";
  } catch (error) {
    console.error("Error playing instant stream:", error);
    showModal("Play error", "Error playing stream: " + error.message);
  } finally {
    // Restore button state
    if (playButton) {
      playButton.textContent = originalText;
      playButton.disabled = false;
    }
  }
}

// Fetch and parse playlist data from URL
async function getPlaylistData(url) {
  try {
    // Direct fetch first, public CORS proxy on network/CORS error or HTTP error
    const response = await fetchWithCors(url);
    if (!response.ok) {
      throw new Error(
        `Failed to fetch playlist: ${response.status} ${response.statusText}`,
      );
    }
    // Determine content type and parse accordingly
    const contentType = response.headers.get("content-type") || "";
    const textContent = await response.text();
    let playlistData;
    // Detect format based on content type or content
    const lowerUrl = url.toLowerCase();
    if (
      lowerUrl.endsWith(".m3u") ||
      lowerUrl.endsWith(".m3u8") ||
      contentType.includes("audio/x-mpegurl") ||
      contentType.includes("application/x-mpegurl") ||
      textContent.includes("#EXTM3U")
    ) {
      // M3U format
      playlistData = JSON.parse(convertM3UToJSON(textContent));
    } else if (
      lowerUrl.endsWith(".pls") ||
      contentType.includes("audio/x-scpls") ||
      textContent.includes("[playlist]")
    ) {
      // PLS format
      playlistData = JSON.parse(convertPLSToJSON(textContent));
    } else if (
      lowerUrl.endsWith(".json") ||
      contentType.includes("application/json") ||
      textContent.trim().startsWith("{") ||
      textContent.trim().startsWith("[")
    ) {
      // JSON format
      const jsonData = JSON.parse(textContent);
      // Validate the JSON structure
      if (!Array.isArray(jsonData)) {
        showModal("Play error", "Invalid playlist format: expected array of streams");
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
        if (!validateStreamURL(stream.url)) {
        console.warn(
            `Skipping stream at position ${i + 1}: invalid URL format`,
          );
          continue;
        }
        // If we get here, the stream is valid
        validStreams.push(stream);
      }
      // Keep only valid streams
      playlistData = validStreams;
    } else {
      showModal("Play error", "Unsupported playlist format");
      throw new Error("Unsupported playlist format");
    }
    return playlistData;
  } catch (error) {
    showModal("Play error", "Error processing playlist: " + error.message);
    console.error("Error processing playlist:", error);
    throw error;
  }
}


function showInstantPlaySelectionModal(playlistData, originalUrl) {
  // Remove any existing modal
  const existingModal = $("instant-play-selection-modal");
  if (existingModal) {
    existingModal.remove();
  }
  // Store playlist data in a global variable for access by modal functions
  window.currentInstantPlayPlaylistData = playlistData;
  // Create modal element
  const modal = document.createElement("dialog");
  modal.id = "instant-play-selection-modal";
  modal.className = "playlist-selection-modal";
  // Create modal content
  let modalContent = `
    <article>
      <header>
        <h2>Select Stream to Play</h2>
        <p>${playlistData.length} stream(s) found in the playlist</p>
      </header>
      <div class="playlist-items-container">
        <label for="instant-stream-select">Choose a stream:</label>
        <select id="instant-stream-select" style="width: 100%; margin-bottom: 1rem;">
  `;
  // Add option for each stream
  playlistData.forEach((stream, index) => {
    // Validate stream object
    if (!stream || typeof stream !== "object") {
      console.warn("Skipping invalid stream object in playlist:", stream);
    }
    const streamName = stream.name || `Stream ${index + 1}`;
    modalContent += `
          <option value="${index}">${escapeHtml(streamName)}</option>
    `;
  });
  modalContent += `
        </select>
      </div>
      <footer>
        <div role="group">
          <button id="play-instant-selected-btn">Play</button>
          <button class="secondary" onclick="$('instant-play-selection-modal').remove()">Cancel</button>
        </div>
      </footer>
    </article>
  `;
  modal.innerHTML = modalContent;
  document.body.appendChild(modal);
  modal.showModal();
  // Add event listener for play button
  document
    .getElementById("play-instant-selected-btn")
    .addEventListener("click", function () {
      const selectElement = $("instant-stream-select");
      const selectedIndex = parseInt(selectElement.value);
      playInstantSelectedStreamFromPlaylist(selectedIndex);
    });
  // Also allow playing with Enter key
  document
    .getElementById("instant-stream-select")
    .addEventListener("keydown", function (e) {
      if (e.key === "Enter") {
        const selectedIndex = parseInt(this.value);
        playInstantSelectedStreamFromPlaylist(selectedIndex);
      }
    });
}

async function playInstantSelectedStreamFromPlaylist(index) {
  const playlistData = window.currentInstantPlayPlaylistData;
  // Validate playlist data
  if (!playlistData || !Array.isArray(playlistData)) {
    console.error("Invalid playlist data:", playlistData);
    showModal("Play error", "Invalid playlist data");
    return;
  }
  // Validate index
  if (index < 0 || index >= playlistData.length) {
    console.error("Invalid stream index:", {
      index,
      playlistLength: playlistData.length,
    });
    showModal("Play error", "Invalid stream selection");
    return;
  }
  const selectedStream = playlistData[index];
  console.log("Selected stream to play:", index, selectedStream);
  // Validate the selected stream
  if (!selectedStream || typeof selectedStream !== "object") {
    console.error("Invalid stream object at index:", {
      index,
      stream: selectedStream,
    });
    showModal("Play error", "Invalid stream data");
    return;
  }
  // Check if stream has required properties
  if (!validateStreamURL(selectedStream.url)) {
    showModal("Play Error", "Selected stream has invalid URL");
    return;
  }
  // Use stream name if available, otherwise generate one
  const streamName =
    (selectedStream.name && selectedStream.name.trim()) ||
    `Stream ${index + 1}`;
  // Show loading state
  const playButton = $("play-instant-selected-btn");
  const originalText = playButton ? playButton.textContent : "▶&nbsp;Instant▶&nbsp;play";
  if (playButton) {
    playButton.textContent = "Playing...";
    playButton.disabled = true;
  }
  //
  try {
    await sendPlayRequest(selectedStream.url, streamName, index);
    // Close modal
    const modal = $("instant-play-selection-modal");
    if (modal) {
      modal.remove();
    }
    // Clear the input field
    const urlInput = $("instant-url");
    if (urlInput) {
      urlInput.value = "";
    }
  } catch (error) {
    console.error("Error playing stream:", error);
    showModal("Play error", "Error playing stream: " + error.message);
  } finally {
    // Restore button state
    if (playButton) {
      playButton.textContent = originalText;
      playButton.disabled = false;
    }
  }
}



// Wrapper function for mixer changes to handle errors in inline event handlers
let mixerPending = {};
let mixerTimer = null;
function handleMixerChange(type, value) {
  // Coalesce rapid slider events into one request (the web server is single-threaded)
  mixerPending[type] = value;
  clearTimeout(mixerTimer);
  mixerTimer = setTimeout(() => {
    const settings = mixerPending;
    mixerPending = {};
    setMixer(settings).catch((error) => {
      console.error("Error in mixer change:", error);
    });
  }, 150);
}

async function setMixer(settings) {
  // Validate settings
  if (settings.volume !== undefined) {
    const volumeNum = parseInt(settings.volume, 10);
    if (isNaN(volumeNum) || volumeNum < 0 || volumeNum > 22) {
      console.error("Invalid volume value:", settings.volume);
      return;
    }
  }
  if (settings.bass !== undefined) {
    const bassValue = parseInt(settings.bass, 10);
    if (isNaN(bassValue) || bassValue < -6 || bassValue > 6) {
      console.error("Invalid bass value:", settings.bass);
      return;
    }
  }
  if (settings.mid !== undefined) {
    const midValue = parseInt(settings.mid, 10);
    if (isNaN(midValue) || midValue < -6 || midValue > 6) {
      console.error("Invalid mid value:", settings.mid);
      return;
    }
  }
  if (settings.treble !== undefined) {
    const trebleValue = parseInt(settings.treble, 10);
    if (isNaN(trebleValue) || trebleValue < -6 || trebleValue > 6) {
      console.error("Invalid treble value:", settings.treble);
      return;
    }
  }
  // Show loading state for volume if being changed
  let volumeControl, volumeValue, originalVolume;
  if (settings.volume !== undefined) {
    volumeControl = $("volume");
    volumeValue = $("volume-value");
    originalVolume = volumeControl ? volumeControl.value : "11";
  }
  // Show loading state for tone controls if being changed
  let toneControls = {};
  let toneValueElements = {};
  let originalValues = {};
  ["bass", "mid", "treble"].forEach((type) => {
    if (settings[type] !== undefined) {
      toneControls[type] = $(type);
      toneValueElements[type] = $(type + "-value");
      originalValues[type] = toneControls[type]
        ? toneControls[type].value
        : "0";
    }
  });
  // Send settings to server
  try {
    console.log("Setting mixer to:", settings);
    const response = await fetch("/api/mixer", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Requested-With": "XMLHttpRequest",
      },
      body: JSON.stringify(settings),
    });
    console.log("Mixer response status:", response.status);
    if (response.ok) {
      const result = await response.json();
      if (result.status === "success") {
        // Update UI elements
        if (settings.volume !== undefined && volumeValue) {
          volumeValue.textContent = settings.volume;
        }
        ["bass", "mid", "treble"].forEach((type) => {
          if (settings[type] !== undefined && toneValueElements[type]) {
            toneValueElements[type].textContent = settings[type] + "dB";
            // Update global variable
            window[type] = settings[type];
          }
        });
      } else {
        throw new Error(result.message || "Failed to set mixer");
      }
    } else {
      throw new Error(
        `Failed to set mixer: ${response.status} ${response.statusText}`,
      );
    }
  } catch (error) {
    console.error("Error setting mixer:", error);
    // Restore original values on error
    if (settings.volume !== undefined && volumeControl) {
      volumeControl.value = originalVolume;
    }
    if (volumeValue && settings.volume !== undefined) {
      volumeValue.textContent = originalVolume;
    }
    ["bass", "mid", "treble"].forEach((type) => {
      if (settings[type] !== undefined && toneControls[type]) {
        toneControls[type].value = originalValues[type];
      }
      if (toneValueElements[type] && settings[type] !== undefined) {
        toneValueElements[type].textContent = originalValues[type] + "dB";
      }
    });
    throw error; // Re-throw to allow caller to handle
  }
}



/**
 * @brief Check if an image exists at a given URL
 * @description Creates an image element and attempts to load the image to verify existence
 * @param {string} url - The URL of the image to check
 * @returns {Promise<boolean>} True if image exists, false otherwise
 */
async function checkImageExists(url) {
  console.log("Checking image existence:", url);
  
  // Replace HTTPS with HTTP since the proxy crashes on SSL
  let proxyUrl = url;
  if (url.startsWith('https://')) {
    proxyUrl = 'http://' + url.substring(8);
  }
  
  try {
    // Use proxy to check if image exists
    const proxyRequestUrl = `/api/proxy?url=${encodeURIComponent(proxyUrl)}`;
    const response = await fetch(proxyRequestUrl, { method: 'HEAD' });
    const contentType = response.headers.get('Content-Type');
    
    // Check if response is successful and content type is an image
    return response.ok && contentType && contentType.startsWith('image/');
  } catch (error) {
    console.log("Image check failed:", error);
    return false;
  }
}

/**
 * Fetch artist image from TheAudioDB
 * @param {string} artistName - The name of the artist to search for
 * @param {string} iconUrl - The stream icon URL (fallback)
 * @param {string} icyUrl - The ICY URL (fallback for favicon)
 */
function fetchArtistImageFromTheAudioDB(artistName, iconUrl) {
  // Clean up the artist name for better search results
  const cleanArtistName = artistName
    .replace(/\(.*?\)/g, "") // Remove text in parentheses
    .replace(/\[.*?\]/g, "") // Remove text in brackets
    .replace(/ +- +.*$/g, "") // Remove " - " patterns and following text
    .trim();
  if (!cleanArtistName) {
    // Try icon URL first, then favicon
    handleImageFallback(iconUrl);
    return;
  }
  console.log("Searching TheAudioDB for artist:", cleanArtistName);

  // Use TheAudioDB API to search for artist through a CORS proxy
  const apiKey = "123"; // TheAudioDB free API key
  const searchUrl = `https://api.allorigins.win/raw?url=${encodeURIComponent(`https://theaudiodb.com/api/v1/json/${apiKey}/search.php?s=${encodeURIComponent(cleanArtistName)}`)}`;

  fetch(searchUrl)
    .then((response) => {
      if (!response.ok) {
        throw new Error(`HTTP error! status: ${response.status}`);
      }
      return response.json();
    })
    .then((data) => {
      if (
        data.artists &&
        data.artists.length > 0 &&
        data.artists[0].strArtistThumb
      ) {
        // Use the thumbnail image URL
        const imageUrl = data.artists[0].strArtistThumb;
        const coverArtElement = $("cover-art");
        if (coverArtElement) {
          coverArtElement.src = imageUrl;
          coverArtElement.style.display = "block";
        }
        // Mark that we have an artist image for this stream
        window.hasArtistImage = true;
      } else {
        // If no artist found or no image available, try fallbacks
        handleImageFallback(iconUrl);
        // Mark that we don't have an artist image for this stream
        window.hasArtistImage = false;
      }
    })
    .catch((error) => {
      console.error("Error fetching artist from TheAudioDB:", error);
      // Try fallbacks on error
      handleImageFallback(iconUrl);
      // Mark that we don't have an artist image for this stream
      window.hasArtistImage = false;
    });
}

/**
 * Handle fallback images when TheAudioDB fails
 * @param {string} iconUrl - The stream icon URL
 */
function handleImageFallback(iconUrl) {
  // First try the stream icon URL through proxy
  if (iconUrl) {
    console.log("Trying stream icon URL:", iconUrl);
    // Replace HTTPS with HTTP since the proxy crashes on SSL
    let httpUrl = iconUrl;
    if (iconUrl.startsWith('https://')) {
      httpUrl = 'http://' + iconUrl.substring(8);
    }
    iconUrl = httpUrl;
    // Check if icon URL is a valid image through proxy  
    checkImageExists(iconUrl).then((exists) => {
      if (exists) {
        const coverArtElement = $("cover-art");
        if (coverArtElement) {
          // Use proxy URL for the image
          const proxyImageUrl = `/api/proxy?url=${encodeURIComponent(iconUrl)}`;
          coverArtElement.src = proxyImageUrl;
          coverArtElement.style.display = "block";
        }
      } else {
        resetToDefaultCoverArt();
      }
    });
  } else {
    resetToDefaultCoverArt();
  }
}

/**
 * Reset cover art to default CD image
 */
function resetToDefaultCoverArt() {
  const coverArtElement = $("cover-art");
  if (coverArtElement) {
    coverArtElement.src =
      "data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHdpZHRoPSIxMjAiIGhlaWdodD0iMTIwIiB2aWV3Qm94PSIwIDAgMTIwIDEyMCI+PGNpcmNsZSBjeD0iNjAiIGN5PSI2MCIgcj0iNTAiIGZpbGw9IiMzMzMiLz48Y2lyY2xlIGN4PSI2MCIgY3k9IjYwIiByPSIyMCIgZmlsbD0iI2ZmZiIvPjxjaXJjbGUgY3g9IjYwIiBjeT0iNjAiIHI9IjUiIGZpbGw9IiMzMzMiLz48Y2lyY2xlIGN4PSI2MCIgY3k9IjYwIiByPSIyIiBmaWxsPSIjZmZmIi8+PC9zdmc+";
    coverArtElement.style.display = "block";
  }
}




/**
 * @file WebSocket connection management
 * @description Manages WebSocket connection lifecycle with automatic reconnection and error handling
 *
 * This section handles the WebSocket connection to the server for real-time status updates.
 * It implements robust connection management including:
 * - Automatic reconnection with exponential backoff
 * - Connection timeout handling
 * - Proper cleanup of previous connections
 * - State synchronization with UI elements
 *
 * The WebSocket connects to port 81 (different from HTTP server port) and handles
 * various events including open, message, close, and error conditions.
 *
 * Connection management features:
 * - Exponential backoff reconnection (max 30 seconds between attempts)
 * - Connection timeout (10 seconds) to prevent hanging connections
 * - Proper cleanup of previous connections to prevent memory leaks
 * - State tracking to prevent multiple simultaneous connections
 * - Maximum reconnection attempt limit (10 attempts)
 */

/**
 * WebSocket connection instance
 * @type {WebSocket|null}
 */
let ws = null;

/**
 * Reconnection timeout ID for cleanup
 * @type {number|null}
 */
let reconnectTimeout = null;

/**
 * Connection state flag to prevent multiple connections
 * @type {boolean}
 */
let isConnecting = false;

/**
 * Reconnection attempt counter for exponential backoff
 * @type {number}
 */
let reconnectAttempts = 0;

/**
 * Maximum number of reconnection attempts before giving up
 * @type {number}
 */
const maxReconnectAttempts = 10;

/**
 * Connection timeout duration (ms) to prevent hanging connections
 * @type {number}
 */
const connectionTimeout = 10000;

/**
 * @brief Establish WebSocket connection to server
 * @description Creates a WebSocket connection to the server for real-time status updates
 *
 * Implementation details:
 * - Prevents multiple simultaneous connection attempts
 * - Implements connection timeout for robustness
 * - Handles reconnection with exponential backoff
 * - Properly cleans up previous connections
 * - Sends initial status request on connection
 *
 * @returns {void}
 */
function connectWebSocket() {
  // Clear any existing reconnection timeout
  if (reconnectTimeout) {
    clearTimeout(reconnectTimeout);
    reconnectTimeout = null;
  }

  // Prevent multiple connection attempts
  if (isConnecting) {
    return;
  }

  // Check connection state
  if (
    ws &&
    (ws.readyState === WebSocket.OPEN ||
      ws.readyState === WebSocket.CONNECTING)
  ) {
    return;
  }

  // Check if we've exceeded max reconnect attempts
  if (reconnectAttempts >= maxReconnectAttempts) {
    console.log("Max reconnect attempts reached. Stopping reconnection.");
    return;
  }

  isConnecting = true;

  const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
  // WebSocket server runs on port 81, not the same port as HTTP server
  const host = window.location.hostname;
  const wsUrl = `${protocol}//${host}:81/`;

  // Ensure proper cleanup of previous connection
  if (ws) {
    ws.onopen = null;
    ws.onmessage = null;
    ws.onclose = null;
    ws.onerror = null;
    if (
      ws.readyState === WebSocket.OPEN ||
      ws.readyState === WebSocket.CONNECTING
    ) {
      ws.close();
    }
    ws = null;
  }

  try {
    ws = new WebSocket(wsUrl);

    // Set up connection timeout
    const connectionTimer = setTimeout(() => {
      if (ws && ws.readyState === WebSocket.CONNECTING) {
        console.log("WebSocket connection timeout");
        ws.close();
      }
    }, connectionTimeout);

    ws.onopen = function () {
      clearTimeout(connectionTimer);
      isConnecting = false;
      reconnectAttempts = 0; // Reset reconnect attempts on successful connection
      console.log("WebSocket connected");
    };

    ws.onmessage = function (event) {
      try {
        const data = JSON.parse(event.data);

        // Handle status updates
        // Merge with previous status to handle partial updates
        if (!window.previousStatus) {
          window.previousStatus = {};
        }
        
        // Merge incoming data with previous status
        const status = { ...window.previousStatus, ...data };
        window.previousStatus = status; // Update the cache
        
        console.log("Received status update:", status);
        if (typeof onIntegrationStatus === "function") onIntegrationStatus(status);

        // Keep track of previous status to avoid unnecessary updates
        if (!window.lastDisplayedStatus) {
          window.lastDisplayedStatus = {};
        }

        const prev = window.lastDisplayedStatus;

        // Update status element only if playing state changed
        if (status.playing !== prev.playing) {
          prev["playing"] = status.playing;
        }

        // Update stream name element only if it changed
        if (status.streamName !== prev.streamName) {
          const streamNameElement = $("stream-name");
          if (streamNameElement) {
            // Show stream name when playing
            let displayText = status.streamName || "No station selected";
            prev["streamName"] = status.streamName;
            // Update text content
            streamNameElement.textContent = displayText;
          }
        }

        // Update stream title element only if it changed
        if (
          status.streamTitle !== prev.streamTitle ||
          status.bitrate !== prev.bitrate ||
          status.playing !== prev.playing
        ) {
          const streamTitleElement = $("stream-title");
          if (streamTitleElement) {
            // Show stream title when playing
            let displayText = status.streamTitle || "No stream selected";
            if (status.playing) {
              if (status.bitrate) {
                displayText += " (" + status.bitrate + " kbps)";
              }
            }
            prev["bitrate"] = status.bitrate;
            streamTitleElement.textContent = displayText;
          }
        }

        // Handle ICY URL if available and changed
        if (status.streamIcyURL !== prev.streamIcyURL) {
          if (status.streamIcyURL) {
            console.log("Received ICY URL:", status.streamIcyURL);
            prev["streamIcyURL"] = status.streamIcyURL;
          }
        }

        // Handle cover image URL if available and changed
        if (status.streamIconURL !== prev.streamIconURL) {
          if (status.streamIconURL) {
            console.log("Received cover image URL:", status.streamIconURL);
            prev["streamIconURL"] = status.streamIconURL;
            
            // If we don't have an artist image, try again with the new icon URL
            if (!window.hasArtistImage) {
              fetchArtistImageFromTheAudioDB(
                status.streamTitle,
                status.streamIconURL,
              );
            }
          }
        }

        // Fetch and display artist image from TheAudioDB when stream title changes
        if (status.streamTitle !== prev.streamTitle) {
          if (
            status.streamTitle &&
            status.streamTitle !== "No stream selected"
          ) {
            // Only try to fetch artist image if we don't already have one
            if (!window.hasArtistImage) {
              fetchArtistImageFromTheAudioDB(
                status.streamTitle,
                status.streamIconURL,
              );
            }
          } else {
            // Reset to default CD image when no stream is playing
            const coverArtElement = $("cover-art");
            if (coverArtElement) {
              coverArtElement.src =
                "data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHdpZHRoPSIxMjAiIGhlaWdodD0iMTIwIiB2aWV3Qm94PSIwIDAgMTIwIDEyMCI+PGNpcmNsZSBjeD0iNjAiIGN5PSI2MCIgcj0iNTAiIGZpbGw9IiMzMzMiLz48Y2lyY2xlIGN4PSI2MCIgY3k9IjYwIiByPSIyMCIgZmlsbD0iI2ZmZiIvPjxjaXJjbGUgY3g9IjYwIiBjeT0iNjAiIHI9IjUiIGZpbGw9IiMzMzMiLz48Y2lyY2xlIGN4PSI2MCIgY3k9IjYwIiByPSIyIiBmaWxsPSIjZmZmIi8+PC9zdmc+";
            }
            // Reset artist image flag when stream stops
            window.hasArtistImage = false;
          }
          prev["streamTitle"] = status.streamTitle;
        }

        // Update volume controls only if volume changed
        if (status.volume !== prev.volume) {
          const volumeControl = $("volume");
          const volumeValue = $("volume-value");

          if (volumeControl) {
            volumeControl.value = status.volume;
            prev["volume"] = status.volume;
          }

          if (volumeValue) {
            volumeValue.textContent = status.volume;
          }
        }

        // Update tone controls only if values changed
        if (status.bass !== prev.bass) {
          const bassControl = $("bass");
          const bassValue = $("bass-value");

          if (bassControl && status.bass !== undefined) {
            bassControl.value = status.bass;
            bass = status.bass;
            prev["bass"] = status.bass;
          }

          if (bassValue && status.bass !== undefined) {
            bassValue.textContent = status.bass + "dB";
          }
        }

        if (status.mid !== prev.mid) {
          const midControl = $("mid");
          const midValue = $("mid-value");

          if (midControl && status.mid !== undefined) {
            midControl.value = status.mid;
            mid = status.mid;
            prev["mid"] = status.mid;
          }

          if (midValue && status.mid !== undefined) {
            midValue.textContent = status.mid + "dB";
          }
        }

        if (status.treble !== prev.treble) {
          const trebleControl = $("treble");
          const trebleValue = $("treble-value");

          if (trebleControl && status.treble !== undefined) {
            trebleControl.value = status.treble;
            treble = status.treble;
            prev["treble"] = status.treble;
          }

          if (trebleValue && status.treble !== undefined) {
            trebleValue.textContent = status.treble + "dB";
          }
        }
      } catch (error) {
        console.error("Error parsing WebSocket message:", error);
      }
    };

    ws.onclose = function (event) {
      clearTimeout(connectionTimer);

      // Check if this was a clean close or an error
      if (event.wasClean) {
        console.log(
          `WebSocket closed cleanly, code=${event.code}, reason=${event.reason}`,
        );
      } else {
        console.log("WebSocket connection died");
        reconnectAttempts++;
      }

      console.log(
        "WebSocket disconnected. Attempt " +
          reconnectAttempts +
          " of " +
          maxReconnectAttempts,
      );

      isConnecting = false;

      // Try to reconnect with exponential backoff, but reset counter on successful connection
      if (reconnectAttempts < maxReconnectAttempts) {
        const timeout = Math.min(
          1000 * Math.pow(2, reconnectAttempts),
          30000,
        );
        console.log(`Reconnecting in ${timeout}ms`);
        reconnectTimeout = setTimeout(connectWebSocket, timeout);
      } else {
        console.log("Max reconnect attempts reached. Stopping reconnection.");
      }
    };

    ws.onerror = function (error) {
      clearTimeout(connectionTimer);
      console.error("WebSocket error:", error);
    };
  } catch (error) {
    clearTimeout(connectionTimer);
    reconnectAttempts++;
    console.error("Error creating WebSocket:", error);

    isConnecting = false;

    // Try to reconnect with exponential backoff
    if (reconnectAttempts < maxReconnectAttempts) {
      const timeout = Math.min(1000 * Math.pow(2, reconnectAttempts), 30000);
      console.log(`Reconnecting in ${timeout}ms`);
      reconnectTimeout = setTimeout(connectWebSocket, timeout);
    } else {
      console.log("Max reconnect attempts reached. Stopping reconnection.");
    }
  }
}

/**
 * @brief Force WebSocket reconnection
 * @description Closes the current WebSocket connection and initiates a new connection
 *
 * This function is useful for:
 * - Recovering from connection issues
 * - Forcing a fresh connection after network changes
 * - Manual reconnection by user action
 *
 * @returns {void}
 */
function forceReconnect() {
  if (ws) {
    ws.close();
  }
  // Reset attempts for manual reconnection
  reconnectAttempts = 0;
  connectWebSocket();
}




