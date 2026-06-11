# design-forge

Replicates **Claude Design** as an automatable local API: import exported HTML references, inspect their visual tokens/motion/theme, generate new animated visuals with Claude grounded in that look, and render them to MP4 — all callable from n8n or any HTTP workflow tool.

```
your HTML exports ──> /api/design-systems ──> tokens.json + libraries.json + motion.json + guidelines.md
                                                        │
                              prompt + duration ──> /api/pipeline (Claude generates HTML ──> headless Chrome renders ──> MP4)
```

## Setup

1. `npm install`
2. Configure Anthropic credentials — any ONE of the three options in [Authentication](#authentication) (generation needs credentials; inspection and rendering work without).
3. FFmpeg must be on PATH; Chrome is autodetected (override with `CHROME_PATH`).
4. `npm start` → **http://localhost:3100 — the web UI lives at the root**; the API under `/api`.

## Web UI

A no-build static app (in `web/`) served by the same server:

- **Dashboard** — server health, auth source, live credential test, library counts.
- **Design Systems** — upload exports or scan `inbox/`; inspect color swatches, CSS variables, fonts, `package@version` libraries, motion language; read (or trigger) Claude-written guidelines.
- **Generate** — brief + design system + canvas preset → live job progress → animated preview with token/cache usage. **Attach or paste reference files** (CSV/JSON data, PDFs, images) and Claude builds the visual from their content — e.g. paste a CSV and it charts the actual numbers.
- **Visuals** — preview (sandboxed iframe), read-only code view, **revise via chat** (feedback → new linked version; lineage strip tracks original → revisions), render to MP4, delete.
- **Jobs** — auto-refreshing list; completed renders play inline (seekable) with a download link.
- **Pipeline** — the one-shot brief → MP4 flow, same endpoint n8n calls.

Note: the iframe preview animates on the real clock; only the MP4 render is frame-exact.

## Authentication

Three ways to give the server Anthropic credentials (first match wins):

| Option | How | Notes |
|---|---|---|
| 1. API key | `ANTHROPIC_API_KEY=sk-ant-...` in `.env` | Simplest. |
| 2. Auth token | `ANTHROPIC_AUTH_TOKEN` env var | For tokens minted elsewhere (e.g. `ant auth print-credentials`). |
| 3. `ant` CLI profile | `ant auth login` (browser OAuth) | No static key to manage. The SDK picks the profile up automatically; the running server notices within seconds — no restart. |

**Trap:** even an *empty* `ANTHROPIC_API_KEY=` line overrides the profile. The server neutralizes blank values at boot, but never leave a stale real key in `.env` when you intend to use the profile. `GET /api/auth/test` (or the dashboard Test button) is the ground truth. Profile tokens eventually expire — re-run `ant auth login`.

### Installing `ant` on Windows

```powershell
$v = "1.12.1"   # check github.com/anthropics/anthropic-cli/releases for latest
$dest = "$env:LOCALAPPDATA\Programs\ant"
New-Item -ItemType Directory -Force $dest | Out-Null
Invoke-WebRequest "https://github.com/anthropics/anthropic-cli/releases/download/v$v/ant_${v}_windows_amd64.zip" -OutFile "$env:TEMP\ant.zip"
Expand-Archive "$env:TEMP\ant.zip" -DestinationPath $dest -Force
$p = [Environment]::GetEnvironmentVariable('Path','User')
if ($p -notlike "*$dest*") { [Environment]::SetEnvironmentVariable('Path', "$p;$dest", 'User') }
# open a NEW terminal, then:
ant auth login     # browser OAuth; profile stored under %APPDATA%\Anthropic
ant auth status    # shows which credential source wins
```

## Endpoints

| Method | Path | Body | Returns |
|---|---|---|---|
| GET | `/api/health` | — | `{status, ffmpeg, chrome, anthropicAuth, renderEngine}` |
| GET | `/api/auth/test` | — | live credential check: `{ok, source, error?}` (always 200) |
| POST | `/api/design-systems` | multipart `files[]` (1–10 .html) + `name` | 201 extracted profile + `guidelines_job_id` |
| POST | `/api/design-systems/scan` | `{folder?, name}` — defaults to `./inbox` | 201 profile (drop exports in `inbox/` first) |
| GET | `/api/design-systems` | — | list |
| GET | `/api/design-systems/:id` | — | full profile incl. guidelines markdown |
| POST | `/api/design-systems/:id/guidelines` | — | 202 `{job_id}` — (re)generate guidelines.md |
| DELETE | `/api/design-systems/:id` | — | `{deleted: true}` |
| GET | `/api/visuals` | — | all visual metadata, newest first |
| POST | `/api/visuals` | `{design_system_id, prompt, duration_seconds, width?, height?, fps?}` (JSON) **or** multipart with `attachments` files | 202 `{job_id}` → job carries `visual_id` |
| POST | `/api/visuals/:id/revise` | `{feedback}` | 202 `{job_id}` — chat-style revision; new visual linked via `parent_id`/`revision_of` |
| GET | `/api/visuals/:id` | — | metadata (validation report, token usage, lineage) |
| GET | `/api/visuals/:id/html` | — | the generated HTML (open it in a browser to preview) |
| DELETE | `/api/visuals/:id` | — | `{deleted: true}` |
| POST | `/api/renders` | `{visual_id}` or `{html}`, `duration_seconds?`, `fps?`, `width?`, `height?`, `audio_path?` | 202 `{job_id}` |
| GET | `/api/jobs/:id` | — | `{status, stage, progress, error, warnings, output_url}` |
| GET | `/api/jobs/:id/output` | — | MP4 download (`?inline=1` streams seekable video/mp4 instead; 409 until complete) |
| GET | `/api/jobs?status=&type=` | — | job list |
| POST | `/api/pipeline` | `{design_system_id, prompt, duration_seconds, width?, height?, fps?, audio_path?, callback_url?}` | 202 `{job_id}`; one-shot generate→render |

All long operations return **202 + job_id** immediately. Poll `GET /api/jobs/:id` or pass `callback_url`.

## n8n recipes

**A — Poll loop:**
1. *HTTP Request*: POST `http://localhost:3100/api/pipeline` with `{design_system_id, prompt, duration_seconds}` → capture `job_id`.
2. *Wait* 10s → *HTTP Request*: GET `/api/jobs/{{ $json.job_id }}` → *IF* `status != "complete"` loop back to Wait (error out if `status == "error"`).
3. *HTTP Request*: GET `/api/jobs/{{ $json.id }}/output` with **Response Format: File** → the MP4 binary flows into the next node.

**B — Webhook:**
1. Add a *Webhook* node, copy its URL.
2. POST `/api/pipeline` with `callback_url` set to that URL.
3. On completion the server POSTs `{job_id, status, visual_id, output_url, error}` — fetch `output_url` for the file.

## How rendering works (deterministic frame capture)

A virtual-clock shim is injected before any page script runs ([clockShim.js](src/render/clockShim.js)). It patches `performance.now`, `Date`, `requestAnimationFrame`, and timers, and seeks CSS/WAAPI animations via `document.getAnimations()`. The renderer steps time `1000/fps` ms per frame and screenshots each step, then FFmpeg encodes the PNG sequence (`-crf 14`, `-preset slow`, `-tune animation`, `yuv420p` by default; override with `VIDEO_CRF` / `VIDEO_PRESET`). Two runs of the same visual produce **bit-identical frames** (verified per-frame SHA-256). GSAP/anime.js over CDN are driven correctly because they capture the patched APIs at load.

Engines (`RENDER_ENGINE`): `shim` (default, primary) | `cdp-virtual-time` (experimental fallback). Generated visuals are saved as raw deterministic source (`*.source.html`) plus a Claude-style standalone gzip bundle (`*.html`) for preview/code inspection.

## Generation contract

Claude (`claude-opus-4-8`, adaptive thinking, streamed) writes a single HTML visual under a hard contract: exact duration then hold; pinned creative runtime libraries + Google Fonts only; no `Date.now()`/`Math.random()`/`<video>`; a `__VISUAL_READY__` readiness signal. The imported design system is theme/reference evidence, not the library allowlist; `libraries.json` records what appeared in references for analysis. Output is validated ([validate.js](src/generate/validate.js)) with one automatic repair round-trip. The design-system bundle sits in the system prompt under a `cache_control` breakpoint — byte-stable across requests, so repeat generations on the same system hit the prompt cache (watch `cache_read=` in the server log).

## Storage layout (`data/`, gitignored)

```
design-systems/<slug>/   meta.json tokens.json libraries.json motion.json guidelines.md examples/
visuals/<id>.html|.json  generated (or ad-hoc) visuals + metadata
jobs/<id>.json           persisted job records (poll-safe across restarts)
renders/<job>/           frames (deleted after encode unless KEEP_FRAMES=1) + <job>.mp4
```

## Smoke tests (no API key needed)

```
node test/smoke-render.js test/fixtures/css-animation.html 3 30   # 90 frames, ffprobe 3.000000
node test/smoke-render.js test/fixtures/gsap-animation.html 3 30  # CDN library gate
node test/smoke-units.js                                          # extract/validate/prompt-cache checks
```

## First run with your API key

```powershell
# 1. drop your exported Claude Design / claude.ai HTML files into inbox\, then:
Invoke-RestMethod -Method Post http://localhost:3100/api/design-systems/scan -ContentType 'application/json' -Body '{"name":"My System"}'
# guidelines.md appears in data\design-systems\<slug>\ within ~a minute

# 2. end-to-end:
Invoke-RestMethod -Method Post http://localhost:3100/api/pipeline -ContentType 'application/json' -Body '{"design_system_id":"my-system","prompt":"animated stat card: revenue counts up to $1.2M","duration_seconds":6}'
# poll /api/jobs/<id>, download /api/jobs/<id>/output
```
