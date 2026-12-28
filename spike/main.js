// Click-through circle at the screen rect given as: x y width height
const { app, BrowserWindow } = require('electron');
const [x, y, w, h] = process.argv.slice(-4).map(Number);
app.whenReady().then(() => {
  const size = Math.max(w, h) + 30;
  const win = new BrowserWindow({
    x: Math.round(x + w / 2 - size / 2), y: Math.round(y + h / 2 - size / 2),
    width: size, height: size, frame: false, transparent: true, hasShadow: false,
    focusable: false, resizable: false, skipTaskbar: true, show: false,
  });
  win.setAlwaysOnTop(true, 'screen-saver');
  win.setIgnoreMouseEvents(true);
  win.loadURL('data:text/html,<body style="margin:0;background:transparent"><div style="box-sizing:border-box;width:100vw;height:100vh;border:5px solid red;border-radius:50%"></div></body>');
  win.once('ready-to-show', () => { win.showInactive(); console.log('shown', JSON.stringify(win.getBounds())); });
  setTimeout(() => app.quit(), 8000);
});
