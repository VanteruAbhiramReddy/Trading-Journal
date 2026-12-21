const fs = require('fs');
const path = require('path');
const { ipcMain, dialog } = require('electron');
const logger = require('./logger');
const auth = require('./auth');
const { getDb, checkIntegrity } = require('./db');
const backup = require('./backup');
const strategyService = require('./services/strategyService');
const tradeService = require('./services/tradeService');
const analyticsService = require('./services/analyticsService');
const notesService = require('./services/notesService');
const sessionService = require('./services/sessionService');
const calc = require('../shared/analyticsCalc');
const exportService = require('./services/exportService');
const importService = require('./services/importService');
const {
  MAX_SCREENSHOT_BYTES,
  ALLOWED_EXTS,
  deleteScreenshotFile,
  parseScreenshotInput
} = require('./services/screenshotService');

const approvedImportPaths = new Set();

function wrapHandler(channel, handler) {
  ipcMain.handle(channel, async (event, ...args) => {
    try {
      const data = await handler(event, ...args);
      return { ok: true, data };
    } catch (err) {
      const message = err && err.message ? err.message : 'An unexpected error occurred.';
      logger.error(`IPC handler error on "${channel}"`, { error: message });
      return { ok: false, error: message };
    }
  });
}

function assertObject(val, label = 'Request payload') {
  if (!val || typeof val !== 'object' || Array.isArray(val)) {
    throw new Error(`${label} must be an object.`);
  }
  return val;
}

function registerIpcHandlers(getMainWindow, pathsConfig) {
  // Authentication
  wrapHandler('auth:listLocalUsers', () => auth.listLocalUsers());

  wrapHandler('auth:getCurrentUser', () => auth.getCurrentUser());

  wrapHandler('auth:register', (_event, payload) => {
    const body = assertObject(payload, 'Registration payload');
    return auth.registerUser(body);
  });

  wrapHandler('auth:login', (_event, payload) => {
    const body = assertObject(payload, 'Login payload');
    return auth.loginUser(body);
  });

  wrapHandler('auth:logout', () => {
    auth.logoutUser();
    return { loggedOut: true };
  });

  wrapHandler('auth:updateTheme', (_event, theme) => {
    return auth.updateUserTheme(theme);
  });

  // Dashboard
  wrapHandler('dashboard:getSummary', () => {
    const userId = auth.requireAuthUserId();
    return tradeService.getDashboardSummary(userId);
  });

  // Markets, Assets, Timeframes, Strategies
  wrapHandler('markets:list', () => {
    auth.requireAuthUserId();
    return strategyService.getMarkets();
  });

  wrapHandler('strategy:getMarkets', () => {
    auth.requireAuthUserId();
    return strategyService.getMarkets();
  });

  wrapHandler('strategy:listAssets', () => {
    auth.requireAuthUserId();
    return strategyService.listAssets();
  });

  wrapHandler('strategy:createAsset', (_event, payload) => {
    auth.requireAuthUserId();
    const body = assertObject(payload, 'Asset payload');
    return strategyService.createAsset(body.name);
  });

  wrapHandler('strategy:listTimeframes', () => {
    auth.requireAuthUserId();
    return strategyService.listTimeframes();
  });

  wrapHandler('strategy:createTimeframe', (_event, payload) => {
    auth.requireAuthUserId();
    const body = assertObject(payload, 'Timeframe payload');
    return strategyService.createTimeframe(body.name);
  });

  wrapHandler('strategy:list', () => {
    const userId = auth.requireAuthUserId();
    return strategyService.listStrategiesForUser(userId);
  });

  wrapHandler('strategy:get', (_event, strategyId) => {
    const userId = auth.requireAuthUserId();
    return strategyService.getStrategyDetail(userId, strategyId);
  });

  wrapHandler('strategy:create', (_event, payload) => {
    const userId = auth.requireAuthUserId();
    const body = assertObject(payload, 'Strategy payload');
    return strategyService.createStrategy(userId, body);
  });

  wrapHandler('strategy:update', (_event, payload) => {
    const userId = auth.requireAuthUserId();
    const body = assertObject(payload, 'Strategy update payload');
    return strategyService.updateStrategy(userId, body.strategyId, body.data);
  });

  wrapHandler('strategy:delete', (_event, strategyId) => {
    const userId = auth.requireAuthUserId();
    const res = strategyService.deleteStrategy(userId, strategyId);
    for (const relPath of res.screenshotPaths) {
      deleteScreenshotFile(relPath);
    }
    return { deletedId: res.deletedId };
  });

  // Trades
  wrapHandler('trade:list', (_event, filters) => {
    const userId = auth.requireAuthUserId();
    return tradeService.listTrades(userId, filters || {});
  });

  wrapHandler('trade:stats', (_event, filters) => {
    const userId = auth.requireAuthUserId();
    const trades = tradeService.listTrades(userId, filters || {});
    return calc.computeCurrencyAndSessionStats(trades, null);
  });

  wrapHandler('trade:get', (_event, tradeId) => {
    const userId = auth.requireAuthUserId();
    return tradeService.getTradeById(userId, tradeId);
  });

  wrapHandler('trade:create', (_event, payload) => {
    const userId = auth.requireAuthUserId();
    const body = assertObject(payload, 'Trade payload');
    return tradeService.createTrade(userId, body);
  });

  wrapHandler('trade:update', (_event, payload) => {
    const userId = auth.requireAuthUserId();
    const body = assertObject(payload, 'Trade update payload');
    return tradeService.updateTrade(userId, body.tradeId, body.data);
  });

  wrapHandler('trade:delete', (_event, tradeId) => {
    const userId = auth.requireAuthUserId();
    return tradeService.deleteTrade(userId, tradeId);
  });

  async function pickValidatedImages(title) {
    auth.requireAuthUserId();
    const win = getMainWindow();
    const result = await dialog.showOpenDialog(win, {
      title,
      properties: ['openFile', 'multiSelections'],
      filters: [{ name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'webp'] }]
    });
    if (result.canceled || !result.filePaths || result.filePaths.length === 0) {
      return [];
    }

    const items = [];
    for (const filePath of result.filePaths) {
      const ext = path.extname(filePath).toLowerCase();
      if (!ALLOWED_EXTS.has(ext)) {
        throw new Error(`Unsupported image format on "${path.basename(filePath)}". Allowed: PNG, JPG, JPEG, WebP.`);
      }
      const stat = fs.statSync(filePath);
      if (stat.size > MAX_SCREENSHOT_BYTES) {
        throw new Error(`"${path.basename(filePath)}" exceeds the 15 MB size limit.`);
      }

      const { buffer } = parseScreenshotInput({ sourceFilePath: filePath });
      const mime =
        ext === '.png' ? 'image/png' : ext === '.webp' ? 'image/webp' : 'image/jpeg';
      const base64 = buffer.toString('base64');

      items.push({
        originalName: path.basename(filePath),
        mimeType: mime,
        base64,
        dataUrl: `data:${mime};base64,${base64}`
      });
    }
    return items;
  }

  wrapHandler('trade:pickScreenshotFile', async () => {
    const list = await pickValidatedImages('Select Trade Screenshot(s)');
    return list[0] || null;
  });

  wrapHandler('trade:pickScreenshotFiles', () => pickValidatedImages('Select Trade Screenshot(s)'));

  // Analytics
  wrapHandler('analytics:getStrategyAnalytics', (_event, payload) => {
    const userId = auth.requireAuthUserId();
    const body = assertObject(payload, 'Analytics query');
    return analyticsService.getStrategyAnalytics(userId, body);
  });

  // Global Market-Linked Sessions
  wrapHandler('sessions:list', (_event, marketId) => {
    auth.requireAuthUserId();
    return sessionService.listSessions(marketId);
  });

  wrapHandler('sessions:create', (_event, payload) => {
    auth.requireAuthUserId();
    const body = assertObject(payload, 'Session payload');
    return sessionService.createSession(body);
  });

  wrapHandler('sessions:update', (_event, payload) => {
    auth.requireAuthUserId();
    const body = assertObject(payload, 'Session update payload');
    return sessionService.updateSession(body.sessionId, body.data);
  });

  wrapHandler('sessions:delete', (_event, sessionId) => {
    auth.requireAuthUserId();
    return sessionService.deleteSession(sessionId);
  });

  // Notes & Collections
  wrapHandler('notes:listCollections', () => {
    const userId = auth.requireAuthUserId();
    return notesService.listCollections(userId);
  });

  wrapHandler('notes:createCollection', (_event, payload) => {
    const userId = auth.requireAuthUserId();
    const body = assertObject(payload, 'Collection payload');
    return notesService.createCollection(userId, body.name);
  });

  wrapHandler('notes:deleteCollection', (_event, collectionId) => {
    const userId = auth.requireAuthUserId();
    return notesService.deleteCollection(userId, collectionId);
  });

  wrapHandler('notes:list', (_event, searchOrOpts) => {
    const userId = auth.requireAuthUserId();
    return notesService.listNotes(userId, searchOrOpts || '');
  });

  wrapHandler('notes:get', (_event, noteId) => {
    const userId = auth.requireAuthUserId();
    return notesService.getNote(userId, noteId);
  });

  wrapHandler('notes:create', (_event, payload) => {
    const userId = auth.requireAuthUserId();
    const body = assertObject(payload, 'Note payload');
    return notesService.createNote(userId, body);
  });

  wrapHandler('notes:update', (_event, payload) => {
    const userId = auth.requireAuthUserId();
    const body = assertObject(payload, 'Note update payload');
    return notesService.updateNote(userId, body.noteId, body.data);
  });

  wrapHandler('notes:delete', (_event, noteId) => {
    const userId = auth.requireAuthUserId();
    return notesService.deleteNote(userId, noteId);
  });

  wrapHandler('notes:pickImageFile', async () => {
    const list = await pickValidatedImages('Select Note Image(s)');
    return list[0] || null;
  });

  wrapHandler('notes:pickImageFiles', () => pickValidatedImages('Select Note Image(s)'));

  // Export & Import
  wrapHandler('data:exportZip', async () => {
    const userId = auth.requireAuthUserId();
    const win = getMainWindow();
    const result = await dialog.showSaveDialog(win, {
      title: 'Export Trading Journal Data',
      defaultPath: 'TradingJournal_Export.zip',
      filters: [{ name: 'ZIP Archive', extensions: ['zip'] }]
    });
    if (result.canceled || !result.filePath) {
      return { canceled: true };
    }
    const summary = exportService.exportUserDataToZip(userId, result.filePath);
    return { canceled: false, ...summary };
  });

  wrapHandler('data:pickImportFile', async () => {
    auth.requireAuthUserId();
    const win = getMainWindow();
    const result = await dialog.showOpenDialog(win, {
      title: 'Select Export Archive or JSON File',
      properties: ['openFile'],
      filters: [{ name: 'TraderZ Export (*.zip, *.json)', extensions: ['zip', 'json'] }]
    });
    if (result.canceled || !result.filePaths || result.filePaths.length === 0) {
      return null;
    }
    const filePath = result.filePaths[0];
    const preview = importService.previewImportFile(filePath);
    approvedImportPaths.add(filePath);
    return {
      filePath,
      fileName: path.basename(filePath),
      preview
    };
  });

  wrapHandler('data:importFile', async (_event, payload) => {
    const userId = auth.requireAuthUserId();
    const body = assertObject(payload, 'Import payload');
    const filePath = String(body.filePath || '');
    if (!approvedImportPaths.has(filePath)) {
      throw new Error('Selected import file must be chosen via the file picker.');
    }
    return importService.importFromFile(userId, filePath, {
      includeTrades: body.includeTrades !== false,
      includeNotes: body.includeNotes !== false
    });
  });

  // System / Backup / Integrity
  wrapHandler('system:getInfo', () => {
    auth.requireAuthUserId();
    const db = getDb();
    const integrity = checkIntegrity(db);
    const lastBackupRow = db
      .prepare('SELECT value FROM app_settings WHERE key = ?')
      .get('last_backup_at');

    return {
      paths: pathsConfig,
      integrity,
      retentionCount: backup.getRetentionCount(),
      lastBackupAt: lastBackupRow ? lastBackupRow.value : null,
      backups: backup.listBackups().map((b) => ({
        filename: b.filename,
        sizeBytes: b.sizeBytes,
        createdAt: b.createdAt
      }))
    };
  });

  wrapHandler('system:createBackup', async () => {
    auth.requireAuthUserId();
    return backup.createBackup('manual');
  });

  wrapHandler('system:restoreBackup', (_event, filename) => {
    auth.requireAuthUserId();
    return backup.restoreFromBackup(filename || null);
  });

  wrapHandler('system:renameBackup', (_event, payload) => {
    auth.requireAuthUserId();
    const body = assertObject(payload, 'Rename backup payload');
    return backup.renameBackup(body.filename, body.newName);
  });

  wrapHandler('system:deleteBackup', (_event, filename) => {
    auth.requireAuthUserId();
    return backup.deleteBackup(filename);
  });

  wrapHandler('system:setBackupRetention', (_event, count) => {
    auth.requireAuthUserId();
    return backup.setRetentionCount(count);
  });

  wrapHandler('system:checkIntegrity', () => {
    auth.requireAuthUserId();
    return checkIntegrity(getDb());
  });
}

module.exports = { registerIpcHandlers };
