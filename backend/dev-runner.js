const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

const SERVER_PATH = path.join(__dirname, 'server.js');
let serverProcess = null;
let restartTimer = null;
let watcher = null;

function log(msg) {
  console.log(`[dev] ${msg}`);
}

function startServer() {
  if (serverProcess) {
    return;
  }
  log('avvio server...');
  serverProcess = spawn(process.execPath, [SERVER_PATH], {
    stdio: 'inherit',
  });

  serverProcess.on('exit', (code, signal) => {
    log(`processo terminato (code=${code} signal=${signal || 'none'})`);
    serverProcess = null;
  });
}

function stopServer(next) {
  if (!serverProcess) {
    if (next) next();
    return;
  }

  const proc = serverProcess;
  serverProcess = null;

  const done = () => {
    proc.removeAllListeners();
    if (next) next();
  };

  proc.once('exit', done);
  proc.kill();

  // Forza kill se non termina entro 3s
  setTimeout(() => {
    if (!proc.killed) {
      proc.kill('SIGKILL');
    }
  }, 3000).unref();
}

function restart(reason) {
  log(`riavvio richiesto (${reason})...`);
  stopServer(startServer);
}

function scheduleRestart(reason) {
  if (restartTimer) return;
  restartTimer = setTimeout(() => {
    restartTimer = null;
    restart(reason);
  }, 150);
}

function setupWatcher() {
  const watchTarget = __dirname;
  try {
    watcher = fs.watch(watchTarget, { recursive: true }, (event, filename) => {
      if (filename && filename.endsWith('.js')) {
        scheduleRestart(`file modificato: ${filename}`);
      }
    });
    log('file watcher attivo (recursive)');
  } catch (err) {
    // Fallback senza recursive (per ambienti che non lo supportano)
    watcher = fs.watch(SERVER_PATH, () => scheduleRestart('server.js aggiornato'));
    log('file watcher attivo (non-recursive)');
  }
}

function setupStdinHotkey() {
  if (!process.stdin.isTTY) {
    log('stdin non TTY: hotkey R disabilitato');
    return;
  }

  process.stdin.setRawMode(true);
  process.stdin.setEncoding('utf8');
  process.stdin.on('data', (data) => {
    const key = data.trim().toLowerCase();

    if (key === 'r') {
      scheduleRestart('hotkey R');
      return;
    }

    if (data === '\u0003') { // Ctrl+C
      log('chiusura...');
      cleanupAndExit();
    }
  });

  log("premi 'R' o 'r' per riavviare manualmente");
}

function cleanupAndExit() {
  if (watcher) watcher.close();
  stopServer(() => process.exit(0));
}

process.on('SIGINT', cleanupAndExit);
process.on('SIGTERM', cleanupAndExit);

setupWatcher();
setupStdinHotkey();
startServer();