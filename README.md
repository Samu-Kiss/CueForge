# CueForge ⚡

> **High-precision music marker to grandMA3 2.5.x Sequence & Timecode Show compiler.**

[![License: Unlicense](https://img.shields.io/badge/license-Unlicense-blue.svg)](LICENSE)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.6-blue?logo=typescript)](https://www.typescriptlang.org/)
[![React](https://img.shields.io/badge/React-18-61DAFB?logo=react)](https://react.dev/)
[![Vite](https://img.shields.io/badge/Vite-6.0-646CFF?logo=vite)](https://vitejs.dev/)
[![CI](https://github.com/Samu-Kiss/CueForge/actions/workflows/ci.yml/badge.svg)](https://github.com/Samu-Kiss/CueForge/actions/workflows/ci.yml)

**Core Invariant:**  
$$\text{1 Confirmed Marker} \equiv \text{1 grandMA3 Cue} \equiv \text{1 Timecode Event}$$

CueForge bridges music production, audio analysis, and lighting design. It transforms manual transients, DAW markers, and stem-derived musical analysis directly into clean, production-ready **grandMA3 2.5.x** Sequences and synchronized Timecode Shows—without manual timecode event recording or positioning.

---

## ✨ Features

### 🎧 Audio & Stem Analysis
- **Multi-Stem Playback & Mixing:** Load master tracks or isolated stems (Drums, Bass, Vocals, Instruments) with independent gain, mute, and solo controls.
- **Beat Grid & Song Structure (ML, in the browser):** [Beat This!](https://github.com/CPJKU/beat_this) tracks beats and downbeats and [LinkSeg](https://github.com/morgan76/LinkSeg) finds labelled sections (Intro, Verse, Chorus, Bridge, Instrumental, Outro), both through onnxruntime-web (WebGPU, WASM fallback) in a Web Worker. Bar-level rules on top suggest drops, builds, breakdowns and whether each section is rhythmic or melodic. The models (~190 MB) download from Hugging Face on first use and are cached by the browser.
- **Better sections on your GPU (optional):** a local [All-In-One](https://github.com/mir-aidj/all-in-one) server (`tools/analysis-server`) separates the song with htdemucs and labels its sections. Without it, LinkSeg runs in the browser.
- **Chord charts:** add a Planning Center PDF chart in the Analyze step and CueForge names the sections from it (repeats and bar counts included).
- **Musical moments:** entries after silence, band stops, double time, fills, half time and key changes become cue names or suggestions.
- **Stem-based Structure Detection:** With stems loaded, compares multi-bar energy and rhythmic density across stems to suggest builds, drops and instrumental sections.
- **Transient & Accent Detection:** Per-stem audio attack detection with configurable thresholding and spectral peak targeting.
- **Multi-Band Frequency Splitting:** Filter and inspect Sub-bass, Mid, and High-frequency bands in real-time.
- **Metronome, Count-In & Tap Tempo:** Synchronized audio metronome with audible count-in leads and precision tap-tempo calculation.
- **LTC (SMPTE) Timecode Audio Generator:** Synthesizes broadcast-standard Linear Timecode WAV streams matched to your sequence for feeding physical grandMA3 consoles or LTC interfaces.

### ⏱️ Timeline & DAW Interoperability
- **DAW Marker Importers:** Import marker and cue cuepoint files from major DAWs:
  - **REAPER** (CSV / TXT marker exports)
  - **Ableton Live** (Locator cue exports)
  - **Pro Tools** (Session text exports)
  - **Logic Pro** (Marker list exports)
- **High-Precision Waveform Navigation:** Zoomable interactive waveform scrubber with frame-accurate cursor positioning and snap-to-grid capabilities.
- **Bulk Operations:** Batch shift, quantize, re-time, re-label, and toggle export status across entire marker selections.

### 💡 grandMA3 2.5.x Native Compiler
- **Clean Show Generation:** Clears the programmer (`ClearAll`) before cue storage to ensure cue placeholders contain zero residual attribute values, leaving programmer space clean for look development.
- **Exact Tick Calculation:** Converts SMPTE timecodes to grandMA3 2.5.x native internal tick resolution ($$1\text{ second} = 16,777,216\text{ ticks}$$) avoiding floating-point rounding drift.
- **Frame Rate Support:** Native frame-accurate timecode generation for **24 fps**, **25 fps**, **29.97 fps (Drop-Frame)**, and **30 fps**.
- **Deterministic Event Destination:** Employs target-specific `Go+` commands linked explicitly with `CueDestination`, ensuring scrubbing or jumping anywhere on the timeline reliably triggers the correct cue state. Optional `Goto(Status)` mode supported.
- **Appearance & Color Tagging:** Automatically exports MA3 Appearance XML definitions with visual color coding matching cue categories (Structure, Hit, FX, Notes).
- **All-in-one ZIP Export:** Bundles MA3 XML show files, the grandMA3 build plugin, appearance assets, and README deployment instructions into a single download.

### 💾 Projects & Persistence
- **Project library:** a start screen lists every saved show; create, open, rename, duplicate, back up and delete projects. The demo opens as its own copy.
- **Local Browser Storage:** Auto-saves every project, with its audio and stems, in IndexedDB without server dependence.
- **Self-Contained Archives (`.cueforge`):** Export and share complete portable project archives containing all markers, audio stems, mixer states, and export configurations.

---

## 🏗️ Architecture & Export Pipeline

```mermaid
flowchart LR
    A[Audio Stems / Mix] --> B[Analysis & Transients]
    D[DAW Markers] --> B
    B --> C[Confirmed Markers]
    C --> E[Pre-Export Validator]
    E --> F[grandMA3 Compiler]
    F --> G[MA3 Sequence XML]
    F --> H[MA3 Timecode Show XML]
    F --> I[Appearance XML & Plugin]
    F --> J[LTC Audio Output]
```

### Export Rules & Validation
1. **Single Source of Truth (`src/core/compiler.ts`)**:
   - Every confirmed marker generates exactly 1 sequentially numbered Cue (`Cue 1`, `Cue 2`, ...) and 1 Timecode Event targeting that exact cue.
   - Beat grids are strictly isolated from markers and never exported as cues unless explicitly promoted.
2. **Cue Parameters**:
   - Trigger type defaults strictly to `Go` (`Set Sequence X Cue Y Property "TrigType" "Go"`).
   - Preserves custom split `CueFade` and `CueDelay` timings.
3. **Pre-Export Validation (`src/core/validator.ts`)**:
   - Asserts $\text{Cue Count} == \text{Exportable Marker Count} == \text{Timecode Event Count}$.
   - Verifies explicit sequence/cue ID integrity, frame alignment, and overwrite protection.

---

## 🚀 Getting Started

### Windows: one double-click

1. Install [Python 3.12](https://www.python.org/downloads/) (tick "Add python.exe to PATH") and [Node.js](https://nodejs.org/) 20+, and keep the NVIDIA driver up to date.
2. Double-click **`CueForge.bat`** in the repository folder.
   - The first run installs the analysis server (about 3 GB, once) and builds the app.
   - CueForge then opens in its own window at `http://127.0.0.1:8765`, with All-In-One on your GPU.
   - The black window is the server: leave it open while you work, close it to stop CueForge.
3. Optional: `CueForge.bat -Shortcut` puts a CueForge shortcut on the desktop.

The launcher uses Vite for live frontend updates on http://127.0.0.1:8765/ and forwards analysis requests to Python on loopback port 8766. Restart for Python changes. Use `CueForge.bat -Rebuild` to also generate a production build.

> Projects live in the browser per address. Projects you made in `npm run dev` (`localhost:5173`) do not show up at `127.0.0.1:8765`: download them as backups there (project menu → Download backup) and open them with **Open file**.

### Agents (MCP)

CueForge has an MCP server, so an agent (Claude Code, Claude Desktop, any MCP client) can review and refine the cues of the project you have open: list cues, sections and analysis suggestions; add, edit, move, snap or delete cues; accept or dismiss suggestions; set tempo and export settings; play, seek and validate the export.

It also sees the tracks: the mix and each stem, how loud each one is per bar, beat or second (with low/mid/high bands), the musical moments and drum hits the analysis found, and mute/solo to listen. `export_track_audio` saves a track (or a stretch of it) as a WAV in `tools/analysis-server/agent-files/`, so the agent can analyze the audio itself with its own tools.

- It runs inside the launcher's server at **`http://127.0.0.1:8765/mcp`** (Streamable HTTP). Nothing else to install.
- Projects live in the browser, so **keep CueForge open** with the project: the agent asks the open tab to make each change, the change shows on the timeline at once, and **Ctrl+Z** takes it back. The header shows *Agent ready* while an agent can reach the tab, then its last action. With several tabs open, the agent works on the one you used last.
- **Claude Code**: the repository's `.mcp.json` adds it when you work in this folder, or anywhere with `claude mcp add --transport http cueforge http://127.0.0.1:8765/mcp`.
- **Claude Desktop** (local commands only): Settings → Developer → Edit Config, and add

  ```json
  { "mcpServers": { "cueforge": { "command": "python", "args": ["C:\\path\\to\\CueForge\\tools\\analysis-server\\mcp_stdio.py"] } } }
  ```

  `mcp_stdio.py` needs only Python's standard library; it forwards to `http://127.0.0.1:8765/mcp` (change it with `CUEFORGE_MCP_URL`).
- Only this computer can reach it, and browsers can call it only from CueForge's own pages. The tool list is `src/core/agent/agentTools.json`; the tools run in `src/core/agent/agentTools.ts`.

### Development

**Prerequisites**
- [Node.js](https://nodejs.org/) (version 18 or higher recommended; v20+ preferred)
- [npm](https://www.npmjs.com/)

### Installation

```bash
# Clone the repository
git clone https://github.com/Samu-Kiss/CueForge.git
cd CueForge

# Install dependencies
npm install
```

### Running the Development Server

```bash
npm run dev
```

Open [http://localhost:5173](http://localhost:5173) in your browser.

### Running Tests

CueForge includes a test suite (200+ unit and UI tests) powered by [Vitest](https://vitest.dev/):

```bash
# Run tests once
npm test

# Run tests in watch mode
npm run test:watch
```

### Building for Production

```bash
npm run build
```

The compiled static assets will be output to the `dist/` directory.

---

## ⌨️ Keyboard Shortcuts

Press `?` in the app for the full list.

| Shortcut | Action |
| :--- | :--- |
| `Space` | Play / pause |
| `← / →` | Previous / next beat (`Shift`: bar) |
| `Home / End` | Start / end of the song |
| `M` | Add a cue at the playhead |
| `S` / `G` / `C` | Snap, grid, metronome on / off |
| `+ / − / 0` | Zoom in, zoom out, fit |
| `Delete` / `Ctrl + Z` | Delete the selected cues / undo |
| `1 – 4` | Import, Analyze, Review, Export |
| `Ctrl + S` | Save now |
| `Ctrl + Shift + S` | Download a backup |

---

## 📦 Tech Stack

- **Framework:** React 18
- **Language:** TypeScript 5.6
- **Build Tool:** Vite 6
- **Icons:** Lucide React
- **Archive Generation:** JSZip
- **Test Runner:** Vitest + Fake-IndexedDB
- **Styling:** Custom CSS with CSS variables and responsive audio controls

---

## 📄 License

This is free and unencumbered software released into the public domain under **[The Unlicense](LICENSE)**. Anyone is free to copy, modify, publish, use, compile, sell, or distribute this software, in source code or compiled binary form, for any commercial or non-commercial purpose.


### Better song sections (optional)

Run the local analysis server in `tools/analysis-server` (see its README; Windows setup script included). While it runs, CueForge takes song sections from All-In-One on your GPU instead of the in-browser model.

## Hosting (optional, not used yet)

CueForge is a static site: `npm run build` writes everything to `dist/`, and projects stay in each user's browser.

- **Vercel:** `vercel.json` builds the Vite app and sends the headers below. Import the repository in Vercel and every push to `main` deploys. The Python analysis server needs a GPU and several GB of RAM, so it cannot run on Vercel; a hosted copy uses the in-browser models.
- **Other hosts** must send the two headers below and serve files of about 30 MB (the ONNX Runtime `.wasm`). GitHub Pages cannot send custom headers.
- The models (about 190 MB) download from Hugging Face on first use, so users need internet access the first time.
- **Local analysis server on a hosted CueForge:** the app only looks for it on `localhost`. To use it from a hosted copy, run `localStorage.setItem('cueforge.localAnalysisServer', 'on')` in the browser console, and start the server with `CUEFORGE_ALLOWED_ORIGINS=https://your.host`. Chrome then asks once for local network access.

### Headers

The song analysis runs WebAssembly on several CPU threads only when the page is cross-origin isolated. `npm run dev` and `npm run preview` send the two headers; any other host must send them too:

```
Cross-Origin-Opener-Policy: same-origin
Cross-Origin-Embedder-Policy: credentialless
```

Without them the analysis still works, on one thread (several times slower).

## Model credits

- **Beat This!** — F. Foscarin, J. Schlüter, G. Widmer, *Beat this! Accurate beat tracking without DBN postprocessing*, ISMIR 2024. MIT. ONNX export by musetric.
- **LinkSeg** — M. Buisson, B. McFee, S. Essid, *Using Pairwise Link Prediction and Graph Attention Networks for Music Structure Analysis*, ISMIR 2024. Weights CC-BY 4.0. Browser port code vendored from [LinkSeg-web](https://github.com/elicwhite/LinkSeg-web) (MIT) in `src/vendor/linkseg-web`.
