# CubeRadio — CLAUDE.md

## Project Overview

CubeRadio is an ESP32 internet radio player firmware. It streams internet radio via HTTP/HTTPS, decodes audio through I2S to a DAC/amplifier, and exposes three control interfaces: a browser web UI, a WebSocket feed, and a full MPD (Music Player Daemon) server. Physical controls are a rotary encoder and optional capacitive touch buttons; feedback is shown on an OLED display.

---

## Bug-Fixing Routine

When fixing a list of reviewed issues, work **one issue at a time**:

1. Take the next issue from the list (highest severity first).
2. Fix it as a minimal, focused change.
3. Build it (`pio run`) to verify it compiles.
4. Commit just that fix with a `fix:` message describing the issue.
5. Move on to the next issue.

Never batch multiple unrelated fixes into one commit.

---

## Build System

**PlatformIO** (`platformio.ini`) — three environments:

| Environment | Board | Notes |
|-------------|-------|-------|
| `esp32wroom` (default) | ESP32 WROOM | No PSRAM, 8KB audio buffer |
| `esp32wrover` | ESP32 WROVER | PSRAM enabled, 1MB audio buffer |
| `esp32cam` | ESP32-CAM | Alternate pin mapping |

Partition table: `huge_app.csv` (large app partition to fit all libraries).

```bash
pio run -t upload       # Flash firmware
pio run -t uploadfs     # Upload data/ to SPIFFS
```

`uploadfs` builds the image from a staged copy of `data/` (`tools/gzip_data.py`,
a `pre:` extra script): `.html`, `.css`, `.js` and `.svg` are stored gzipped only
and served with `Content-Encoding: gzip`; JSON data files are copied unchanged.
Edit the uncompressed files in `data/`. Browsers cache the scripts and
`styles.css` for an hour, so reload hard after an `uploadfs`.

`uploadfs` replaces the whole partition, including `config.json`, `wifi.json`,
`player.json` and the playlist stored on the device. To keep them, dump the
partition first (`esptool.py read_flash 0x310000 0xE0000 spiffs.bin`, then
unpack with `mkspiffs -u`) and put the files back into `data/` for the upload.

Toolchain notes:
- `platformio.ini` pins `platform = espressif32@6.12.0` (Arduino core 2.0.17).
  The unpinned platform resolves to core 3.x, where the firmware panics on the
  first stream redirect (double exception on core 0).
- `board_build.filesystem = spiffs` is required: PlatformIO defaults to
  LittleFS, and the firmware would format away a LittleFS image on boot.

### Touch buttons (DISABLE_TOUCH)

The capacitive touch interface is **compiled out by default** via the
`-DDISABLE_TOUCH` build flag in `platformio.ini`: the touch interrupt was
found to cause severe audio stutter (the ESP32 touch FSM re-fires the ISR
every measurement cycle while the reading is below threshold, starving the
audio pipeline).

To enable touch buttons:
1. Remove `-DDISABLE_TOUCH` from the environment's `build_flags`.
2. Flash and check the serial log at boot — each configured pin prints its
   untouched baseline and the active threshold (auto-calibrated to 80% of
   the baseline when the configured `touch_threshold` is clearly off-scale).
3. On a classic ESP32 a touch LOWERS the reading; the threshold must sit
   below the idle baseline but above a touched reading. Tune
   `touch_threshold` in the web config if the auto-calibration margin
   (20% below idle) misfires or feels insensitive — and verify audio
   playback stays clean afterwards.

---

## Source File Map

```
src/
  main.cpp        Setup, HTTP/WebSocket handlers, main loop, audio callbacks (~2500 lines)
  main.h          Config struct, global forward declarations
  mpd.cpp/h       Full MPD 0.23.0 protocol server (~2300 lines)
  player.cpp/h    Audio playback abstraction over ESP32-audioI2S
  playlist.cpp/h  Playlist kept in SPIFFS as JSON Lines, read on demand (max 100 entries)
  display.cpp/h   OLED driver: font selection, scrolling, timeout
  rotary.cpp/h    ISR-based quadrature rotary encoder + button
  touch.cpp/h     Capacitive touch button handler (up to 3 buttons; compiled out by default, see DISABLE_TOUCH)
  pins.h          Pin macro dispatcher → pins_wroom/wrover/cam.h
  Spleen*.h       Embedded bitmap fonts (6×12, 8×16, 16×32)

data/             SPIFFS filesystem (upload with `pio run -t uploadfs`)
  player.html     Main player UI
  playlist.html   Playlist manager
  settings.html   WiFi and hardware configuration (/wifi and /config redirect here)
  integrations.html  AudioAddict and Radio Browser station search
  about.html      About / help page
  scripts.js      Shared client-side logic (nav, JSON Lines helpers, M3U/PLS conversion)
  player.js, playlist.js, wifi.js, config.js, integrations.js   Per-page logic
  oxanium.woff2   Self-hosted font
  styles.css      Custom styles extending PicoCSS
  pico.min.css    PicoCSS v2 framework
  playlist.jsonl  Default radio stations (JSON Lines, one station per line)
  wifi.json       Stored WiFi credentials (up to 5 networks; git-ignored, see wifi.json.example)
  cd.svg          Logo and favicon (favicon.ico and logo.png are also served)
```

---

## Architecture

```
┌─────────────────────────────────────────────────────────┐
│                  MAIN LOOP (core 1, 150ms tick)         │
│ HTTP server · WebSocket · MPD · controls · display      │
└───────────┬──────────────┬──────────────────────────────┘
            │              │
   ┌─────────────┐  ┌──────────────┐  ┌──────────────────┐
   │ WebServer   │  │ WebSocket    │  │ MPD Server       │
   │ port 80     │  │ port 81      │  │ port 6600        │
   │ REST API    │  │ status push  │  │ MPD 0.23.0 cmds  │
   └──────┬──────┘  └──────┬───────┘  └────────┬─────────┘
          │                │                   │
          └────────────────┴───────────────────┘
                           │
                  ┌────────────────┐
                  │  Player        │  player.cpp
                  │  startStream() │
                  │  setVolume()   │
                  │  PlayerState   │
                  └────────┬───────┘
                           │
                  ┌────────────────┐
                  │ ESP32-audioI2S │  FreeRTOS task, core 0
                  │ HTTP→decode    │  audio->loop() every 1ms
                  │ MP3/AAC/FLAC   │
                  └────────┬───────┘
                           │
                   I2S pins (BCLK, LRC, DOUT)
                           │
                      DAC / Amplifier → Speakers

Physical controls:
  Rotary encoder → volume (when playing) or stream select (stopped)
  Rotary button  → play / stop
  Touch buttons  → play / next / prev (optional)
  OLED display   → stream name, title, bitrate, scrolling text
```

---

## Data Flow

### Audio playback
1. User selects stream (web UI / MPD / rotary)
2. `Player::startStream(url, name)` validates URL (must be `http://` or `https://`)
3. `audio->connecttohost(url)` — ESP32-audioI2S opens TCP, issues HTTP GET
4. Audio task (core 0) calls `audio->loop()` every 1 ms: buffer → decode → I2S
5. Library fires callbacks on core 0 (inside `audio->loop()`); they only use
   spinlocked setters and set a flag the main loop drains:
   - `audio_showstreamtitle()` → `playerState.streamTitle`
   - `audio_showstation()` → `playerState.streamName`
   - `audio_bitrate()` → `playerState.bitrate` (bps → kbps)
   - `audio_info()` → cover art URL (`audio_icyurl()` only logs the station homepage)

### Status updates
- Every 3 s: main loop broadcasts JSON status to all WebSocket clients
- On any state change: `sendStatusToClients()` is called immediately
- The status is written into a stack buffer by `JsonObjectWriter` (no heap); a hash of the last message suppresses duplicates
- MPD idle mode: hash-based change detection (title hash, status hash) sends `changed: player/playlist/mixer`

---

## Key Data Structures

### `Config` (main.h)
Hardware pin mappings and display settings, loaded from `/config.json` at boot. Editable via web UI without recompile.

### `PlayerState` (player.h)
```
playing, volume (0–22), bass/mid/treble (-6..+6)
playlistIndex, playStartTime, totalPlayTime, dirty
```

### `StreamInfoData` (player.h)
```
url[256], name[128], title[128], iconUrl[256], bitrate
```

### `StreamInfo` / `Playlist` (playlist.h)
Up to 100 `{name[96], url[256]}` entries stored in `/playlist.jsonl`, one JSON
object per line. Only a 4-byte file offset per entry and one cached entry are
kept in RAM: `getItem(i)` reads an entry on demand (the returned reference is
overwritten by the next `getItem()` for another index) and `forEach()` walks
the file once. A legacy `/playlist.json` is migrated at boot.

**Keep data out of RAM.** Anything that grows with user data (playlist,
pages, request bodies) is streamed: read from SPIFFS on demand, sent with
chunked responses (`ChunkedResponse` in main.cpp), received with raw upload
handlers or spooled to SPIFFS (`spoolRequestBody()`). Editing and format
conversion (M3U, PLS, JSON) happen in the browser.

---

## SPIFFS Storage Layout

| File | Content | Max size |
|------|---------|----------|
| `/config.json` | Hardware pin config | 1 KB |
| `/wifi.json` | WiFi networks (array, max 5) | 2 KB |
| `/playlist.jsonl` | Radio stations (JSON Lines, max 100) | ~15 KB at 100 entries |
| `/player.json` | Playback state | 512 B |
| `/body.tmp` | Spooled request body (wifi save, config import) | 4 KB, deleted after parsing |
| `/*.html.gz` etc. | Gzipped web UI assets | ~47 KB total |

Writes use a backup/rollback pattern: existing file copied to `.bak`, new file written, `.bak` removed on success.
The playlist is written to `/playlist.tmp`, validated line by line, then swapped in (`/playlist.bak` is restored at boot after a power loss).

---

## HTTP API (port 80)

| Method | Endpoint | Purpose |
|--------|----------|---------|
| GET/POST | `/api/player` | Status / play·stop control |
| GET/POST | `/api/mixer` | Volume (0–22), bass/mid/treble |
| GET/POST | `/api/streams` | Read / replace playlist (JSON Lines, streamed both ways) |
| GET/POST | `/api/config` | Hardware config |
| POST | `/api/config/import` | Bulk import of config/wifi/player (the web UI sends the playlist to `/api/streams`) |
| GET | `/api/wifi/scan` | Scan WiFi networks |
| POST | `/api/wifi/save` | Save credentials |
| GET | `/api/wifi/config` | Configured SSIDs |
| GET | `/api/wifi/status` | Connection status |
| GET | `/api/proxy` | Proxy remote playlists / cover art (plain HTTP only; HTTPS is refused to save heap) |
| GET/POST | `/w` | Simple fallback HTML interface (sent in chunks) |

Static assets are served from SPIFFS by `serveAsset()` in main.cpp, which sends
`<file>.gz` when it exists (`serveStatic()` of core 2.x does not fall back to `.gz`).

---

## MPD Protocol (port 6600, MPD 0.23.0)

Custom implementation in `mpd.cpp`. Non-blocking: reads are async, no `delay()`.

**Supported command categories:**

| Category | Commands |
|----------|----------|
| Playback | `play`, `playid`, `stop`, `pause`, `next`, `previous` |
| Volume | `setvol` (0–100), `getvol`, `volume` |
| Status | `status`, `currentsong`, `stats` |
| Playlist | `playlistinfo`, `playlistid`, `lsinfo`, `listallinfo` |
| Search | `search`, `find` |
| System | `ping`, `commands`, `tagtypes`, `outputs` |
| Special | `idle`/`noidle`, `command_list_begin`/`end` |

Volume scale conversion: MPD 0–100 ↔ ESP32-audioI2S 0–22.

Command lists buffer up to 20 commands; safety cap at 50 to prevent memory exhaustion.

---

## Concurrency Model

| Task | Core | Priority | Period |
|------|------|----------|--------|
| Main loop | 1 | default | 150 ms |
| Audio task | 0 | 5 | 1 ms (`vTaskDelay`) |

Shared `PlayerState` protected by `portMUX_TYPE spinlock`. Audio callbacks run on core 0 inside `audio->loop()`; they must only use spinlocked setters and defer display/WebSocket work to the main loop via a flag. `yield()` calls prevent watchdog timeouts in long operations.

---

## Library Dependencies

| Library | Version | Purpose |
|---------|---------|---------|
| `esphome/ESP32-audioI2S` | ^2.3.0 | Audio decode + I2S streaming |
| `bblanchon/ArduinoJson` | ^7.4.2 | JSON config/API |
| `adafruit/Adafruit SSD1306` | ^2.5.15 | OLED display |
| `links2004/WebSockets` | ^2.3.6 | WebSocket server |
| `ESPmDNS` | built-in | mDNS (`CubeRadio.local`) |
| `WebServer` | built-in | HTTP server |
| `SPIFFS` | built-in | Flash filesystem |

---

## Default Pin Assignments (WROOM)

| Function | GPIO |
|----------|------|
| I2S DOUT | 26 |
| I2S BCLK | 27 |
| I2S LRC | 25 |
| OLED SDA | 21 |
| OLED SCL | 22 |
| Rotary CLK | 18 |
| Rotary DT | 19 |
| Rotary SW | 23 |
| Touch Play | 12 |
| Touch Next | 13 |
| Touch Prev | 14 |
| Board BTN | 0 |
| LED | 2 |

All pins are overridable through the web config UI and persisted to `/config.json`.

---

## Error Recovery

- **WiFi lost**: reconnect attempt every 60 s; the open `CubeRadio` soft-AP runs only while STA is disconnected
- **Stream stops unexpectedly**: main loop detects `isPlaying && !isRunning`, waits 1 s, calls `startStream()` again
- **SPIFFS mount fails**: `SPIFFS.format()` then retry; falls back to compiled-in defaults
