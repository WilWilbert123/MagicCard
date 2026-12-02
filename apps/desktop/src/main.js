const { app, BrowserWindow, dialog, Menu } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const http = require('node:http');
const { spawn } = require('node:child_process');

const APP_PORT = Number(process.env.MAGICCARD_DESKTOP_PORT || 3456);
const AGENT_PORT = Number(process.env.KIOSK_AGENT_PORT || 7125);
const IS_DEV = !app.isPackaged;

let mainWindow = null;
let webServerProc = null;
let kioskAgentProc = null;

// Enforce single instance of MagicCard Desktop
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });
}

function getDataDir() {
  const base = process.platform === 'win32' && process.env.PROGRAMDATA
    ? path.join(process.env.PROGRAMDATA, 'MagicCard')
    : path.join(app.getPath('userData'), 'MagicCardData');
  if (!fs.existsSync(base)) {
    fs.mkdirSync(base, { recursive: true });
  }
  return base;
}

function loadOptionalEnvFile(envPath) {
  const vars = {};
  if (!fs.existsSync(envPath)) return vars;
  const lines = fs.readFileSync(envPath, 'utf8').split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eqIdx = trimmed.indexOf('=');
    if (eqIdx === -1) continue;
    const key = trimmed.slice(0, eqIdx).trim();
    const val = trimmed.slice(eqIdx + 1).trim().replace(/^["']|["']$/g, '');
    if (key) vars[key] = val;
  }
  return vars;
}

function checkHttpReady(url, timeoutMs = 1500) {
  return new Promise((resolve) => {
    const req = http.get(url, { timeout: timeoutMs }, (res) => {
      res.resume();
      resolve(res.statusCode >= 200 && res.statusCode < 500);
    });
    req.on('error', () => resolve(false));
    req.on('timeout', () => {
      req.destroy();
      resolve(false);
    });
  });
}

async function waitForServer(url, maxWaitMs = 30000) {
  const start = Date.now();
  while (Date.now() - start < maxWaitMs) {
    if (await checkHttpReady(url)) return true;
    await new Promise((r) => setTimeout(r, 350));
  }
  return false;
}

async function startKioskAgentIfNeeded() {
  const alreadyRunning = await checkHttpReady(`http://127.0.0.1:${AGENT_PORT}/health`);
  if (alreadyRunning) {
    console.log('[Desktop] KioskAgent already running on port', AGENT_PORT);
    return;
  }

  const agentExe = IS_DEV
    ? path.resolve(__dirname, '../../kiosk-agent/bin/Release/net9.0-windows/win-x64/KioskAgent.exe')
    : path.join(process.resourcesPath, 'kiosk-agent', 'KioskAgent.exe');

  if (!fs.existsSync(agentExe)) {
    console.warn('[Desktop] Bundled KioskAgent.exe not found at:', agentExe);
    return;
  }

  console.log('[Desktop] Starting KioskAgent:', agentExe);
  kioskAgentProc = spawn(agentExe, [], {
    cwd: path.dirname(agentExe),
    windowsHide: true,
    stdio: 'ignore',
  });

  kioskAgentProc.on('error', (err) => {
    console.warn('[Desktop] KioskAgent spawn error:', err.message);
  });
}

async function startBundledNextServer() {
  if (IS_DEV) {
    // In development, expect `npm run dev:offline` or `npm run dev:web` on port 3000
    const devUrl = process.env.MAGICCARD_DEV_URL || 'http://127.0.0.1:3000';
    return devUrl;
  }

  const dataDir = getDataDir();
  const webServerRoot = path.join(process.resourcesPath, 'web-server');
  const serverEntry = path.join(webServerRoot, 'apps', 'web', 'server.js');
  const fallbackEntry = path.join(webServerRoot, 'server.js');
  const entryScript = fs.existsSync(serverEntry) ? serverEntry : fallbackEntry;

  const bundledNode = path.join(process.resourcesPath, 'node', 'node.exe');
  const nodeExec = fs.existsSync(bundledNode) ? bundledNode : process.execPath;

  const userEnv = loadOptionalEnvFile(path.join(dataDir, 'cloud-sync.env'));
  const bundledEnv = loadOptionalEnvFile(path.join(webServerRoot, '.env.local'));

  const env = {
    ...process.env,
    ...bundledEnv,
    ...userEnv,
    NODE_ENV: 'production',
    PORT: String(APP_PORT),
    HOSTNAME: '127.0.0.1',
    MAGICCARD_OFFLINE_MODE: 'true',
    MAGICCARD_DATA_DIR: dataDir,
  };

  console.log('[Desktop] Launching local Next.js standalone server:', entryScript);
  webServerProc = spawn(nodeExec, [entryScript], {
    cwd: path.dirname(entryScript),
    env,
    windowsHide: true,
    stdio: 'pipe',
  });

  webServerProc.stdout?.on('data', (d) => console.log('[WebServer]', d.toString().trim()));
  webServerProc.stderr?.on('data', (d) => console.error('[WebServer:err]', d.toString().trim()));

  const baseUrl = `http://127.0.0.1:${APP_PORT}`;
  const ready = await waitForServer(`${baseUrl}/api/sync`, 30000);
  if (!ready) {
    throw new Error('Local MagicCard server failed to start within 30 seconds.');
  }
  return baseUrl;
}

function createSplashHtml() {
  return `data:text/html;charset=utf-8,${encodeURIComponent(`
    <!doctype html>
    <html>
      <head>
        <meta charset="utf-8" />
        <title>Starting MagicCard...</title>
        <style>
          body {
            margin: 0; height: 100vh; display: flex; flex-direction: column;
            align-items: center; justify-content: center;
            background: #0b1120; color: #f8fafc;
            font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
          }
          .spinner {
            width: 40px; height: 40px; border-radius: 50%;
            border: 3px solid rgba(239, 68, 68, 0.2);
            border-top-color: #ef4444;
            animation: spin 0.8s linear infinite;
            margin-bottom: 18px;
          }
          @keyframes spin { to { transform: rotate(360deg); } }
          h1 { font-size: 18px; margin: 0 0 6px; letter-spacing: 0.02em; }
          p { font-size: 12px; color: #94a3b8; margin: 0; }
        </style>
      </head>
      <body>
        <div class="spinner"></div>
        <h1>MagicCard ID System</h1>
        <p>Initializing offline SQLite database &amp; print engine...</p>
      </body>
    </html>
  `)}`;
}

async function createMainWindow() {
  Menu.setApplicationMenu(null);

  mainWindow = new BrowserWindow({
    width: 1360,
    height: 860,
    minWidth: 1024,
    minHeight: 700,
    title: 'MagicCard ID System',
    backgroundColor: '#0b1120',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      nodeIntegration: false,
      contextIsolation: true,
    },
  });

  await mainWindow.loadURL(createSplashHtml());

  try {
    await startKioskAgentIfNeeded();
    const baseUrl = await startBundledNextServer();
    await mainWindow.loadURL(`${baseUrl}/hr/login`);
  } catch (err) {
    dialog.showErrorBox(
      'MagicCard Startup Error',
      `Could not start the local MagicCard engine:\n\n${err.message}`
    );
    app.quit();
  }

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

function cleanupProcesses() {
  if (webServerProc && !webServerProc.killed) {
    try { webServerProc.kill(); } catch {}
    webServerProc = null;
  }
  if (kioskAgentProc && !kioskAgentProc.killed) {
    try { kioskAgentProc.kill(); } catch {}
    kioskAgentProc = null;
  }
}

app.whenReady().then(createMainWindow);

app.on('before-quit', cleanupProcesses);
app.on('window-all-closed', () => {
  cleanupProcesses();
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
