# CueForge local analysis server

Optional. When it runs, CueForge takes song sections (intro, verse, chorus, bridge, break, outro…)
from [All-In-One](https://github.com/mir-aidj/all-in-one) (Kim & Nam, MIT, trained on the
Harmonix Set) instead of the in-browser LinkSeg model. It separates the song into stems with
htdemucs and runs on your NVIDIA GPU when PyTorch sees one. Beats still come from Beat This! in
the browser. When the server is not running, CueForge works as before.

## Windows (NVIDIA GPU)

The easiest way is `CueForge.bat` in the repository root: it runs the setup below once, builds the
app and opens CueForge served by this server. The manual steps:

1. Install Python 3.12 from python.org (tick "Add python.exe to PATH") and update the NVIDIA driver.
2. In this folder, in PowerShell:

   ```powershell
   powershell -ExecutionPolicy Bypass -File .\setup.ps1   # once, downloads ~3 GB
   powershell -ExecutionPolicy Bypass -File .\start.ps1   # each time you use CueForge
   ```

   Setup prints `CUDA: True | NVIDIA T500` (or similar) when the GPU is usable. The first start
   downloads the models (about 300 MB) from Hugging Face.
3. Open CueForge (`npm run dev`) and analyse a song. The browser console shows
   `local analysis server found (cuda, …)` and the result says `+ All-In-One (cuda)`.

Linux/macOS: `./setup.sh`, then `.venv/bin/python server.py`.

## Drum hits (ADTOF)

Setup also installs [ADTOF](https://github.com/MZehren/ADTOF) (Zehren, Alunno, Bientinesi) through its
PyTorch port [ADTOF-pytorch](https://github.com/xavriley/ADTOF-pytorch), pinned to one commit. It
transcribes the separated drums into kick, snare, toms, hi-hat and cymbals, so CueForge can name
the hits and find crashes and rolls. **Its weights are CC BY-NC-SA 4.0 (non-commercial)**: they are
not part of CueForge and are installed separately. Without ADTOF the server works as before and the
app falls back to its own, rougher band analysis. `/health` reports `"drums": true` when it is in.

## Timecode out to grandMA3 (Art-Net)

While the song plays, this server sends Art-Net timecode (ArtTimeCode, UDP 6454, stream ID 0)
so a grandMA3 timecode show follows CueForge. Turn it on with **TC out** in the timeline toolbar
and type the destination IP: the console, or the interface MA3 onPC uses for Art-Net on this PC.
It uses the project's frame rate and start offset, the same as the exported timecode show.

In grandMA3: Menu > DMX Protocols > Art-Net > Timecode, turn on Enable Input, add a row in Mode
Input with Stream ID 0 and a Timecode Slot, then set that slot as the TC Slot of the timecode show.
The app reports the transport to `POST /timecode` about four times a second; the server stops
sending when playback stops or the app goes quiet for 3 seconds.

## Notes

- Also serves the built app from `../../dist` (`CUEFORGE_APP_DIR` changes it) with the
  cross-origin isolation headers, so `http://127.0.0.1:8765/` is all of CueForge.
- Listens on `127.0.0.1:8765` only, and answers only pages served from `localhost`/`127.0.0.1`.
  For CueForge hosted elsewhere set `CUEFORGE_ALLOWED_ORIGINS=https://your.host`.
- `CUEFORGE_PORT` changes the port (the app looks at 8765).
- 4 GB GPUs are enough: separation runs in overlapping chunks.
- API: `GET /health`; `POST /analyze` with `[u32 header length][JSON {sampleRate, sources:[{name,length}]}][float32 samples]`.
  Send one `mix` source, or the four stems `bass`, `drums`, `other`, `vocals` to skip separation.
- `cueforge_analysis/allin1/` is vendored from allin1 1.1.0 (MIT, see its LICENSE) with NATTEN
  replaced by a pure-PyTorch version (`natten_shim.py`) and madmom by `spectrogram.py`, so it
  installs on current Python and PyTorch without a compiler.
- Tests: `pip install pytest madmom` then `python -m pytest tests` (madmom only for the spectrogram check).
