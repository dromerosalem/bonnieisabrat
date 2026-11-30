const { app, BrowserWindow, shell } = require('electron');
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

// Packaged: yt-dlp.exe, ffmpeg.exe and ffprobe.exe ship in resources/bin.
// In development (npm start) the ones on PATH are used.
if (app.isPackaged) {
  const bin = path.join(process.resourcesPath, 'bin');
  process.env.YT_DLP = path.join(bin, 'yt-dlp.exe');
  process.env.PATH = bin + path.delimiter + process.env.PATH;
}
// yt-dlp needs a JS runtime for YouTube; server.js runs Electron as Node for it.
process.env.YT_DLP_JS = `node:${process.execPath}`;

const { server } = require('./server.js');

if (!app.requestSingleInstanceLock()) app.quit();

function uniquePath(dir, name) {
  const { name: base, ext } = path.parse(name);
  let target = path.join(dir, name);
  for (let n = 1; fs.existsSync(target); n++) target = path.join(dir, `${base} (${n})${ext}`);
  return target;
}

let win;
app.on('second-instance', () => {
  if (win) { if (win.isMinimized()) win.restore(); win.focus(); }
});

app.whenReady().then(async () => {
  // shortcut: updates yt-dlp in the background on every start; a download started in
  // the first seconds may race the update. Fine for one user; queue jobs if it ever bites.
  if (app.isPackaged) spawn(process.env.YT_DLP, ['-U'], { windowsHide: true }).on('error', () => {});

  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();

  win = new BrowserWindow({
    width: 620,
    height: 760,
    minWidth: 380,
    minHeight: 560,
    title: 'Plushie Downloader',
    backgroundColor: '#fbe4ea',
    autoHideMenuBar: true,
    icon: path.join(__dirname, 'assets', 'icon.png')
  });
  win.removeMenu();

  // Finished files go straight to Downloads, then Explorer shows them.
  let lastShown = 0;
  win.webContents.session.on('will-download', (_event, item) => {
    const target = uniquePath(app.getPath('downloads'), item.getFilename());
    item.setSavePath(target);
    item.once('done', (_e, state) => {
      if (state !== 'completed' || Date.now() - lastShown < 5000) return;
      lastShown = Date.now();
      shell.showItemInFolder(target);
    });
  });

  win.loadURL(`http://127.0.0.1:${port}/`);
});

app.on('window-all-closed', () => app.quit());
