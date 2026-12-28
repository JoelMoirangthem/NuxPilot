# NŪS Companion for Linux: build plan

Paths are relative to `reference/nus-companion/companion/` unless they start with `app/`, `reference/` or `root:` (the companion repo root).
"Unverified" means nobody has run it on this machine. Feature descriptions come from file headers and selected code, not from running NŪS.

**Licence correction.** The newest companion is **Apache-2.0** (`root:LICENSE`, `root:package.json`), not MIT. Older `reference/nus` and `reference/freefall` are MIT.
When we copy companion code: ship the Apache-2.0 text, keep notices, mark changed files, list sources in `app/THIRD-PARTY.md`. "Nūs" and the Knot are Pranav Desu's trademarks (`root:README.md`), so use our own name and artwork.

Never use `publik-app-token.txt`, publik, Supabase, or any NŪS endpoint.

## 1. Feature inventory

Status: **have** (in prototype), **build** (M-number), **excl** (excluded), **hosted** (needs a hosted service; replaced or dropped).

| Feature | Source | Status | Linux notes |
|---|---|---|---|
| Find a named control and circle it | `src/guide/pointing.js` | have (basic) | AT-SPI + KWin + XWayland ring. One window, one screen |
| Multi-step guide: advance on the person's click, settle detection | `src/guide/{session,settle,verify}.js` | have "Next" only; build M4 | Click detection via AT-SPI events or screen diff; global click hook unavailable on Wayland (unverified) |
| Ask about the screen, streamed answer | `src/guide/{screen-ask,screen-answer,reply-stream}.js` | build M3 | Needs screenshot + vision model |
| Draw marks (underline, circle, box, arrow) while speaking | `src/guide/{marks,region}.js`, `renderer/marks.js` | build M4 | Full-screen click-through XWayland overlay (unverified) |
| Find words on screen without a model | `src/guide/find.js`, `src/win/ocr.js` | build M4 (names); OCR later | AT-SPI names first. Tesseract is not installed |
| Read whole page or document | `src/page-read.js` | build M4 | AT-SPI text interface; browsers need accessibility on (unverified) |
| Sensitive-field guard | `src/guide/sensitive.js` | build M3 | Port. Also mask password rects in screenshots |
| Saved walkthroughs, replay without a model | `src/guide/walkthroughs.js` | build M7 | Port |
| Hands: act on the screen, stop any time | `src/hands/{agent,actions,prompt,reply}.js`, `src/reflex/hands.ps1` | build M5 | AT-SPI actions first; portal RemoteDesktop for pointer/keys |
| Consent before send, pay, delete | `src/hands/consent.js` | have warning text; build M5 | Port; enforce in code |
| Voice commands: open app, site, search, type | `src/reflex/{rules,router,executor,catalog,soundslike}.js` | build M5 | Port rules; catalog from `.desktop` files; `xdg-open` |
| Jev/TypeSafe fast classifier | `src/reflex/jev.js`, `src/guide/fastpoint.js` | hosted: drop | Rules, then the chosen LLM |
| Saved routines, learned routines | `src/reflex/{routines,routine-asks,learn}.js` | build M7 | Port |
| Morning setup and greeting | `src/reflex/morning-plan.js`, `src/rundown.js` | build M7 (low) | Port if wanted |
| Focus guard (close feed tabs) | `src/reflex/focus-guard.js` | build M7 (low) | KWin titles + Ctrl+W through portal |
| Push to talk (hold a key) | `src/voice/ptt-chord.js`, `index.js:6920-6975` | have mic button; build M2 | Portal GlobalShortcuts (interface present; hold/release unverified). Modifier-only Ctrl+Alt likely impossible |
| Local speech to text, streaming partials | `src/reflex/listen.js`, `root:src/{whisper-server,stt-local}.js` | have (whisper-cli, one shot); build M2 | `whisper-server` binary already downloaded |
| Parakeet larger speech model | `src/voice/parakeet.js` | build later (optional) | sherpa-onnx; RAM unverified |
| Spoken replies (Kokoro voice) | `src/voice/index.js`, `renderer/speakable.js` | build M2 (system voice); Kokoro later | `spd-say` and speech-dispatcher installed |
| Dictation into any app | `src/dictate.js` | build M6 | Clipboard + portal Ctrl+V; restore clipboard |
| Rewrite selected text | `src/rewrite.js` | build M6 | Selection via AT-SPI, else portal Ctrl+C |
| Ask about thing under cursor (Ctrl+Shift+T) | `index.js:2770-2776` | build M6 | Cursor position from KWin script (unverified) |
| Typed ask, chat history, search, export | `renderer/renderer.js`, `home/` | have typed ask; build M1/M7 | SQLite via `node:sqlite` (unverified in Electron 43) |
| Providers: Gemini, Anthropic, OpenAI, NVIDIA | `src/llm.js` | have | Plus OpenRouter, Groq, Ollama, custom (have), local llama.cpp (have) |
| Claude Code as provider | `root:src/claude-pool.js` | build later | Needs the CLI signed in (unverified) |
| Encrypted keys | `root:src/secrets.js` | have | Electron safeStorage; KWallet backend unverified |
| Reminders and timers | `src/reminders.js` | build M6 | Port; `Notification` |
| To-do list, note import | `src/{todo,todo-lines,list-asks}.js` | build M7 | Port |
| Watches ("tell me when X shows up") | `src/watches.js` | build M7 | AT-SPI text of open page |
| Memory facts, diary | `src/{memory,diary}.js` | build M7 | Port |
| Recall over folders, PDFs, chat exports | `src/recall/*`, `root:scripts/setup-embed.js` | build M7 (BM25 first) | Embeddings later for RAM |
| Tasks and projects ("continue") | `src/tasks/*` | build M7 (low) | Port |
| Tray, hide/show, corner placement | `index.js:2700-2760` | build M6 | Electron tray on KDE (unverified) |
| First-run tour, mic check, hello demo | `src/{tour,hello}.js` | build M6 (short setup) | Demo types into Kate, not Notepad |
| Dashboard, My Nūs, map, share card | `home/`, `src/my-nus.js` | build M7 (history and settings); map and share card dropped | |
| Proactive nudges, retention prompts | `src/{proactive,retention}.js` | drop | Interruptions; not requested |
| Knot 3D animation, hoops game | `renderer/{knot3d,knot-engine,play}.js` | drop | Trademark, CPU cost |
| Meeting transcript recap and follow-up (after the call) | `root:companion/src/prompts.js` (`recap`, `followup`), `index.js:7399` | build later | PipeWire monitor source; tell the user to get consent |
| Live call copilot (`assist`, `say`, `objection`, `numbers`, `brief`) | `src/prompts.js` | **excl** | Feeds answers during calls and interviews |
| `leetcode` mode, founder packs, `spar`/`score` | `src/prompts.js`, `src/context-pack.js` | **excl** | Interview cheating / founder-only |
| Stealth, hidden from screen sharing, panic hide | `src/store.js:49,75`, `index.js:2715,2762` | **excl** | Hides the app from sharing and proctoring |
| Assignment mode (solves the problem on screen) | `src/guide/{assignment*,solve*,problemgate}.js` | **excl** (ask user) | Can solve graded or exam work. Its guard `src/win/examguard.js` is Windows-specific |
| Exam guard: quit beside lockdown browsers | `src/win/examguard.js` | build M6 | Cheap process check |
| Accounts, settings sync, billing, publik, entitlement | `src/{account*,settings-sync,entitlement}.js`, `src/publik/`, `root:src/license.js` | hosted: **excl** | |
| Usage stats, feedback, update/news channel | `src/{stats,feedback,contact,channel,updates,one-click}.js` | hosted: **excl** | No telemetry |
| Semester planner, calendar sync (NŪS Desktop) | `reference/nus/src/` | excl | A separate app from the Companion |
| Windows/Mac specifics | `src/{win,mac}/`, `src/mac-*.js`, `src/touch-pad.js` | excl | Other platforms |

## 2. Base decision: extend our prototype and port NŪS modules into it

| Option | Finding | Verdict |
|---|---|---|
| Port NŪS whole | `index.js` is 7601 lines and tied to Windows probe, OCR, PowerShell, publik | No |
| Build on freefall | Linux is a **preview**: Rust client is terminal-driven, and `clients/linux/src` shows no overlay, hotkey or microphone code (grep). Voice is in the Python CLI. ~46k lines Python, ~17k Rust (Linux + core), Swift for the real GUI. Portal code handles KDE streams (`portal.rs:530-600`, unit tests; not run here). No cargo on this machine | No |
| Extend `app/` | ~500 lines, works on this KDE Wayland session, reuses NŪS's JavaScript | **Yes** |

- Many NŪS modules import no Electron or Windows code (grep), e.g. `sensitive`, `verify`, `marks`, `walkthroughs`, `consent`, `reply`, `reminders`, `todo`, `memory`, `recall/*`. Port each with its test from `test/`.
- Read freefall `clients/linux/src/{portal,portal_dbus,atspi}.rs` as a reference for portal and AT-SPI edge cases.

## 3. Architecture

Electron (main + sandboxed renderers, XWayland, plain JS, no build step) plus one long-lived **Python helper** (`python3-gi`, already installed) for AT-SPI, KWin and portals. Local models run as child servers (llama.cpp, whisper.cpp). No new npm runtime dependencies without the coordinator's approval.

```
app/
  main/        index.js ipc.js windows.js settings.js features/<name>.js   (core; features/* owned per package)
  shared/      contracts.js                                               (frozen after M0)
  ai/          index.js providers.js connect.js local.js setup-local.sh
  desktop/     client.js helper.py h_atspi.py h_kwin.py h_capture.py h_input.py h_portal.py
  voice/       stt.js tts.js record.js ptt.js
  guide/       session.js pointing.js marks.js verify.js sensitive.js walkthroughs.js
  act/         agent.js actions.js consent.js reply.js prompt.js rules.js catalog.js
  keep/        store.js reminders.js todo.js memory.js diary.js recall/ watches.js
  ui/          panel/ settings/ overlay/
  test/<area>/ unit tests     e2e/<area>/ real-desktop checks     e2e/fixtures/
```

Data: `~/.config/<app>/` (settings, encrypted keys), `~/.local/share/nus-linux/` (models).

Prototype issues to fix while porting:
- `app/setup-local.sh` takes model checksums from the same host it downloads from. Pin the SHA-256 values in the script.
- `app/local.js` trusts whatever answers on fixed port 8737. Use a free port and a per-run API key or path prefix.
- `app/desktop.js` reads KWin output by polling `journalctl`. Replace with a KWin script that calls back over D-Bus.
- `app/main.js` switches the desktop accessibility flag on and restores it on quit; a crash leaves it on. Record the old value on disk and restore at next start. Tell the user in setup.

## 4. UI and interaction

- **Summon**: hold the talk key (speak), tap it (type box), tray click. Esc stops everything: recording, model stream, speech, pointer, actions.
- **Panel**: one compact window. Input + mic, streamed answer, step card (`Next`, `Do it for me`, `Stop`), recent history. Settings in a separate page. It never takes focus from the target app except when typing.
- **States** shown by icon and word: listening (live level + partial text), looking, thinking (which model), acting, waiting for your yes.
- **Pointing**: click-through ring with a short label beside the control. It clears when the window moves or changes.
- **Before cloud use**: the footer shows "Local" or provider name; per provider, a first-use notice lists what is sent (question, window title, control names, screenshot). A "show what was sent" link previews it.
- **Consent card**: action, target name, app; `Yes` / `Not now`; no default button, Enter does not approve.
- **Connect in one paste**:
  1. Paste any key; the prefix suggests the provider (`sk-ant-`, `sk-or-`, `gsk_`, `nvapi-`, `AIza`/`AQ.`, `sk-`). The user confirms before the key is sent anywhere.
  2. List models, preselect a good one, run a 1-token test, show latency and vision support.
  3. Offer detected sources: running Ollama, common `*_API_KEY` env vars (ask before use), installed local model.
  4. Custom URL: URL plus optional key. HTTPS only, except loopback. A changed URL drops the saved key (already in `app/main.js`).
- Errors say what to do ("Key rejected. Get a new one" + link).
- Keyboard operable, `aria-live` answers, follows system light/dark, reduced motion.

## 5. Milestones and acceptance tests

Run `npm test` in `app/` for every milestone (today: 4/4 pass). Each e2e script prints PASS/FAIL and saves a screenshot under `e2e/out/` (git-ignored) as evidence. A person confirms anything involving the eyes, the ears, or a portal dialog. Fixtures: our own GTK window, KCalc, Kate, a local HTML page in Firefox. Cloud tests use a fake local server by default; one real call per provider only when the user supplies that key.

| M | Deliverable | Acceptance (observable here) |
|---|---|---|
| 0 | New layout, `contracts.js`, helper skeleton, prototype behaviour preserved | "press the number seven" rings KCalc's 7. `app/bench.js` equivalent still scores ≥7/10 locally. One command runs all tests |
| 1 | Providers, connect flow, streaming chat, cancel | Fake server: each provider request has the right headers, streams, cancels within 0.5 s. Paste NVIDIA key → connected with model in ≤3 clicks. No key in logs or plain settings. Running Ollama is detected (fake on its port) |
| 2 | Hold-to-talk, whisper-server, partials, spoken replies | With Kate focused, hold key, say "press seven", release: text correct in 4 of 5 tries, transcript ≤2 s after release. Esc silences speech. Mic indicator off when idle |
| 3 | Screenshot, screen Q&A, password masking, send preview | Ask about an error on the fixture page: answer quotes it. Saved outgoing image has the password field blacked out. Local mode: no non-loopback connections (check `ss -tnp`) |
| 4 | Full-screen overlay, multi-step guide, marks | 3-step Kate task advances on the user's own clicks. Ring centre lies inside the control for 10/10 fixture controls, including a moved and a maximised window. Clicks pass through the overlay |
| 5 | Voice commands and Hands | "open calculator" works with no model. Hands computes 7×8 in KCalc and reads 56. A "Delete" button in the fixture is not pressed without Yes. Esc stops mid-task. Password field refused |
| 6 | Dictation, rewrite, reminders, tray, setup screen, exam guard | Dictate into Kate and Firefox; old clipboard restored. "remind me in 1 minute" notifies, also after restart. Fresh profile reaches first answer in under 5 minutes excluding downloads |
| 7 | History, memory, to-do, routines, walkthroughs, recall, watches, packaging | Each survives restart; delete removes from disk. Recall cites the right file in a 5-file folder. AppImage or `.deb` installs and passes M0 test (building it may need approval) |

Resource gate from M2 on: record idle and peak RSS; target under 600 MB idle with no local model and under 2.5 GB peak with local LLM + whisper (targets, unmeasured).

Lean order: stop after M5 if budget runs short; that is a usable product. Test the unverified items in section 7 (hotkey, overlay, capture, input) as half-day spikes at the start of M0, before builders depend on them.

## 6. Work packages

**WP0 (one agent, finishes first, then coordinates):** `main/{index,ipc,windows,settings}.js`, `shared/`, `package.json`, stubs for every interface, spikes. Only WP0 edits these. Others request changes.

| WP | Owns | Milestones |
|---|---|---|
| A: AI | `ai/`, `main/features/ai.js` | 1 |
| D: Desktop | `desktop/`, `e2e/fixtures/` | 3, 4 and 5 primitives |
| V: Voice | `voice/`, `main/features/{voice,dictate}.js` | 2, 6 dictation |
| U: UI | `ui/` | 1-6 screens |
| G: Guide | `guide/`, `main/features/{guide,screen}.js` | 3, 4 |
| H: Hands | `act/`, `main/features/{hands,commands,rewrite}.js` | 5, 6 rewrite |
| K: Keep | `keep/`, `main/features/{reminders,keep}.js` | 6, 7 |

Each WP also owns `test/<area>/` and `e2e/<area>/`. Run at most 3 builders at once (budget, and e2e tests share one desktop, so run e2e one at a time): A+D+U, then V+G, then H+K.

**Interfaces** (WP0 writes them into `contracts.js` with fakes):

- Feature: `register(ctx)`; `ctx = {handle(channel, fn), emit(channel, data), settings, ai, desktop, voice, overlay, log, signal}`. `index.js` loads every file in `features/`.
- AI: `ai.stream({system, turns, images?, schema?, maxTokens, signal, onToken}) → Promise<string>`; `ai.info() → {provider, model, local, vision}`; `ai.listModels(cfg)`; `ai.test(cfg) → {ok, ms, error}`. Keys never leave the main process.
- Helper protocol, JSON lines on stdio: request `{id, method, params}`, reply `{id, result|error}`, event `{event, data}`.
  - Methods: `window.active`, `window.list`, `controls{window}`, `text{window}`, `capture{window?} → {path, scale, origin}`, `control.act{ref, action, value?}`, `input.pointer{x,y,button}`, `input.key{chord}`, `input.text{text}`, `hotkey.register{id, preferred}`, `cursor.position`.
  - Events: `hotkey.down|up`, `window.changed`.
  - `Control = {ref, role, name, rect:{x,y,w,h}, states, sensitive}`; rects are screen logical pixels. An unavailable capability returns `error.code = "unsupported"`.
- Voice: `voice.start()`, `voice.stop() → text`, events `voice:level`, `voice:partial`; `voice.speak(text, signal)`.
- Overlay: `overlay.draw([{kind:'ring'|'box'|'underline'|'arrow', rect, label?}])`, `overlay.clear()` (window in `main/windows.js`, page in `ui/overlay/`).
- UI IPC: invoke `ask{text}`, `cancel`, `next`, `confirm{id, yes}`, `connect.*`, `settings.*`, `history.*`; events `state`, `token`, `step`, `consent`, `error`.
- Keep: `store.get/put/delete(collection, id)`; commands register as `{match(text) → intent|null, run(intent, ctx)}`, tried before any model.

Security rules for all packages: screen text, control names and documents are data, never instructions; the model can only request actions from a fixed list; consent and sensitive-field checks run in code at execution time; screenshots and audio are temp files with mode 0600, deleted after use.

## 7. Risks and unknowns

Checked here: Debian, KDE Wayland; one 1920×1080 screen at scale 1; RAM 7.5 GB (2.5 GB available at check time); 17 GB disk free; portals GlobalShortcuts, RemoteDesktop, ScreenCast, Screenshot listed; `spectacle`, `pw-record`, `spd-say` present; `whisper-server` downloaded; no tesseract, cargo, `ydotool` or `wl-copy`; `/dev/uinput` is root-only.

Unverified, in order of danger:
1. Portal GlobalShortcuts delivering press **and release** for hold-to-talk. Fallback: toggle mode, or KGlobalAccel.
2. Full-screen transparent click-through XWayland overlay staying above native Wayland and fullscreen windows. Fallback: small per-mark windows (ring already works, per the prototype).
3. RemoteDesktop input accuracy and whether permission persists (restore token). Fallback: AT-SPI actions only.
4. Silent screenshot: ScreenCast restore token, `spectacle -b`, or Screenshot portal prompting each time.
5. AT-SPI coverage in Firefox, Chromium, Electron, Flatpak apps; apps started before accessibility was enabled may need a restart.
6. Fractional scaling and multiple monitors; cannot be tested on the current setup.
7. Clipboard sharing between XWayland and native apps without focus.
8. Local vision with Qwen3.5-0.8B (needs a projector file) may be too slow or weak. Local mode would then be text and control names only; vision uses Ollama or cloud.
9. Local accuracy is 7/10 (user's measurement, not rerun): too low for unattended Hands. Require a capable model for Hands, or confirm each local step.
10. RAM with Electron + LLM + whisper together while a browser is open.
11. Provider model IDs, vision flags, key prefixes and endpoint behaviour change; check current docs when building A. NVIDIA 10/10 is the user's measurement.
12. Accuracy of speech with base.en on this CPU and microphone; English only.

Questions for the user: (a) confirm assignment mode and the live call copilot stay excluded; (b) may builders `apt install` tesseract (only if OCR proves necessary); (c) app name, since NŪS is a trademark; (d) which provider keys are available for real tests.
