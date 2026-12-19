const path = require('path');
const fs = require('fs');
const { pathToFileURL } = require('url');
const { app, BrowserWindow, protocol, net, dialog } = require('electron');
const logger = require('./logger');
const { initDatabase, closeDatabase } = require('./db');
const backup = require('./backup');
const auth = require('./auth');
const {
  initScreenshotStorage,
  resolveUserScreenshotPath
} = require('./services/screenshotService');
const { registerIpcHandlers } = require('./ipcHandlers');

let mainWindow = null;
let backupTimer = null;
let isQuitting = false;

protocol.registerSchemesAsPrivileged([
  {
    scheme: 'traderz-media',
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      corsEnabled: false
    }
  }
]);

function getStoragePaths() {
  const userDataDir = app.getPath('userData');
  return {
    userDataDir,
    dbPath: path.join(userDataDir, 'journal.db'),
    screenshotsDir: path.join(userDataDir, 'screenshots'),
    backupsDir: path.join(userDataDir, 'backups'),
    logsDir: path.join(userDataDir, 'logs')
  };
}

function registerMediaProtocol() {
  protocol.handle('traderz-media', async (request) => {
    try {
      const userId = auth.getCurrentUserId();
      if (!userId) {
        return new Response('Unauthorized', { status: 401 });
      }
      const parsed = new URL(request.url);
      if (parsed.hostname !== 'screenshots') {
        return new Response('Not found', { status: 404 });
      }
      const relPath = decodeURIComponent(parsed.pathname).replace(/^\/+/, '');
      const expectedPrefix = `u${userId}/`;
      if (!relPath.startsWith(expectedPrefix)) {
        return new Response('Forbidden', { status: 403 });
      }

      const resolved = resolveUserScreenshotPath(relPath);
      if (!resolved || !fs.existsSync(resolved)) {
        return new Response('Screenshot not found', { status: 404 });
      }

      return net.fetch(pathToFileURL(resolved).toString());
    } catch (err) {
      logger.warn('Media protocol error', { url: request.url, error: err.message });
      return new Response('Error loading media', { status: 500 });
    }
  });
}

function createMainWindow() {
  mainWindow = new BrowserWindow({
    width: 1380,
    height: 880,
    minWidth: 1024,
    minHeight: 700,
    title: 'TraderZ — Trading Journal & Backtesting',
    icon: path.join(__dirname, '..', 'assets', 'icon.png'),
    backgroundColor: '#f8fafc',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true
    }
  });

  mainWindow.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'));

  mainWindow.webContents.on('render-process-gone', (_event, details) => {
    logger.error('Renderer process crashed or exited unexpectedly', details);
    if (mainWindow && !mainWindow.isDestroyed() && details.reason !== 'clean-exit') {
      dialog
        .showMessageBox(mainWindow, {
          type: 'error',
          title: 'Interface Recovery',
          message: 'The application interface encountered an unexpected error and will reload.',
          detail: `Reason: ${details.reason}`,
          buttons: ['Reload Window']
        })
        .then(() => {
          if (mainWindow && !mainWindow.isDestroyed()) {
            mainWindow.reload();
          }
        })
        .catch(() => {});
    }
  });

  mainWindow.webContents.setWindowOpenHandler(() => {
    return { action: 'deny' };
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

async function runPeriodicBackupIfNeeded() {
  try {
    const existing = backup.listBackups();
    if (existing.length === 0) {
      await backup.createBackup('auto');
      return;
    }
    const latest = existing[0];
    const ageMs = Date.now() - latest.mtimeMs;
    if (ageMs >= 6 * 60 * 60 * 1000) {
      await backup.createBackup('auto');
    }
  } catch (err) {
    logger.warn('Periodic auto-backup skipped or failed', { error: err.message });
  }
}

process.on('uncaughtException', (err) => {
  logger.error('Uncaught exception in main process', {
    message: err ? err.message : String(err),
    stack: err ? err.stack : undefined
  });
});

process.on('unhandledRejection', (reason) => {
  logger.error('Unhandled promise rejection in main process', {
    reason: reason instanceof Error ? reason.message : String(reason),
    stack: reason instanceof Error ? reason.stack : undefined
  });
});

app.setAppUserModelId('com.traderz.journal');

app.whenReady().then(async () => {
  const paths = getStoragePaths();
  fs.mkdirSync(paths.userDataDir, { recursive: true });
  fs.mkdirSync(paths.screenshotsDir, { recursive: true });
  fs.mkdirSync(paths.backupsDir, { recursive: true });
  fs.mkdirSync(paths.logsDir, { recursive: true });

  logger.initLogger(paths.logsDir);
  initScreenshotStorage(paths.screenshotsDir);
  backup.initBackupSystem(paths.backupsDir);

  try {
    initDatabase(paths.dbPath);
  } catch (err) {
    logger.error('Startup database initialization failed', { error: err.message });
    const latestValid = backup.findLatestValidBackup();
    if (latestValid) {
      const choice = dialog.showMessageBoxSync({
        type: 'error',
        title: 'Database Recovery',
        message: 'The local database could not pass integrity verification.',
        detail: `A valid backup (${latestValid.filename}) was found. Restore from this backup now?`,
        buttons: ['Restore Backup', 'Exit'],
        defaultId: 0
      });
      if (choice === 0) {
        backup.restoreFromBackup(latestValid.filename);
      } else {
        app.quit();
        return;
      }
    } else {
      dialog.showErrorBox(
        'Database Error',
        `Failed to initialize database: ${err.message}`
      );
      app.quit();
      return;
    }
  }

  registerMediaProtocol();
  registerIpcHandlers(() => mainWindow, paths);
  createMainWindow();

  await runPeriodicBackupIfNeeded();
  backupTimer = setInterval(() => {
    runPeriodicBackupIfNeeded();
  }, 30 * 60 * 1000);

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createMainWindow();
    }
  });
});

app.on('before-quit', async (event) => {
  if (isQuitting) return;
  isQuitting = true;
  event.preventDefault();

  if (backupTimer) {
    clearInterval(backupTimer);
    backupTimer = null;
  }

  try {
    const existing = backup.listBackups();
    const shouldBackup =
      existing.length === 0 || Date.now() - existing[0].mtimeMs > 15 * 60 * 1000;
    if (shouldBackup) {
      await backup.createBackup('exit');
    }
  } catch (err) {
    logger.warn('Exit backup failed', { error: err.message });
  } finally {
    closeDatabase();
    app.quit();
  }
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
