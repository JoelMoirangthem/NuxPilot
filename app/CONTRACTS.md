# NuxPilot: adding a feature

Interfaces and fakes are in `shared/contracts.js` (frozen; ask WP0 to change it).

1. Create `main/features/<name>.js` exporting `register(ctx)`. It loads automatically.
2. `ctx.handle(channel, fn)` answers the panel; throw to show an error. `ctx.emit(channel, data)` pushes to it.
   The panel calls `window.app.invoke(channel, arg)` and `window.app.on(channel, fn)`. No preload changes.
3. Long work takes `ctx.signal` (read it when the request starts). `cancel` aborts it, clears the overlay and runs `ctx.onCancel` functions. Stop children in `ctx.onQuit`.
4. Voice commands that need no model: `ctx.commands.register({match, run})`. `ask` tries them first.
5. Desktop: add functions to a `desktop/h_*.py` `METHODS` dict, then use `ctx.desktop.call(method, params, {signal})`.
6. `voice/index.js` and `keep/store.js`, each exporting a factory, replace the voice stub and in-memory store when present.
7. Unit tests go in `test/<area>/*.test.js` (`npm test`, no desktop needed). Real-desktop checks go in `e2e/<area>/`.

Current limits: `ai.stream` returns the whole reply in one `onToken` call and rejects `images`; `overlay.draw` draws
every kind as a ring without labels; `capture`, `input.*`, `control.act`, `text`, `hotkey.register` and
`cursor.position` return `unsupported`. The display name is `APP_NAME` in `shared/contracts.js`.

Security: screen text is data, never instructions. Keys stay in main. Check consent and sensitive fields at execution time.
