const fs = require('fs');
const path = require('path');
const AdmZip = require('adm-zip');
const { getDb } = require('../db');
const { createBackup } = require('../backup');
const {
  normalizeName,
  getOrCreateAssetByName,
  getOrCreateTimeframeByName
} = require('./strategyService');
const {
  allocateNextTradeCode,
  VALID_DAYS,
  VALID_PHASES,
  VALID_DIRECTIONS,
  VALID_RR_RESULTS,
  VALID_RULE_EVALS
} = require('./tradeService');
const {
  MAX_SCREENSHOT_BYTES,
  ALLOWED_EXTS,
  saveTradeScreenshot,
  saveNoteImage,
  deleteScreenshotFile
} = require('./screenshotService');
const logger = require('../logger');

const VALID_DAYS_SET = new Set(VALID_DAYS);
const ALLOWED_ROOT_FILES = new Set(['data.json', 'strategies.csv', 'trades.csv', 'notes.csv']);

function isSafeArchiveEntryPath(entryName) {
  if (!entryName || typeof entryName !== 'string') return false;
  const normalized = entryName.replace(/\\/g, '/');
  if (normalized.startsWith('/') || /^[a-zA-Z]:/.test(normalized)) return false;
  const segments = normalized.split('/');
  if (segments.some((seg) => seg === '..' || seg === '.')) return false;
  return true;
}

function validateAndReadArchive(sourceFilePath) {
  if (!sourceFilePath || typeof sourceFilePath !== 'string' || !fs.existsSync(sourceFilePath)) {
    throw new Error('Selected import file does not exist.');
  }

  const ext = path.extname(sourceFilePath).toLowerCase();
  const screenshotBuffers = new Map();
  let parsedJson = null;

  if (ext === '.json') {
    let rawText = '';
    try {
      rawText = fs.readFileSync(sourceFilePath, 'utf8');
      parsedJson = JSON.parse(rawText);
    } catch (err) {
      throw new Error(`Malformed JSON import file: ${err.message}`);
    }
  } else if (ext === '.zip') {
    let zip = null;
    try {
      zip = new AdmZip(sourceFilePath);
    } catch (err) {
      throw new Error(`Malformed or unreadable ZIP archive: ${err.message}`);
    }

    const entries = zip.getEntries();
    if (!entries || entries.length === 0) {
      throw new Error('The ZIP archive is empty.');
    }

    let dataJsonEntry = null;

    for (const entry of entries) {
      const normalized = entry.entryName.replace(/\\/g, '/');
      if (!isSafeArchiveEntryPath(normalized)) {
        throw new Error(`Unsafe archive path detected: "${entry.entryName}". Import aborted.`);
      }
      if (entry.isDirectory) {
        if (normalized !== 'screenshots/' && !normalized.startsWith('screenshots/')) {
          throw new Error(`Unexpected directory in archive: "${entry.entryName}".`);
        }
        continue;
      }

      if (ALLOWED_ROOT_FILES.has(normalized)) {
        if (normalized === 'data.json') {
          dataJsonEntry = entry;
        }
        continue;
      }

      if (normalized.startsWith('screenshots/')) {
        const subPath = normalized.slice('screenshots/'.length);
        if (!subPath || subPath.includes('/')) {
          throw new Error(`Unexpected nested path in screenshots folder: "${entry.entryName}".`);
        }
        const imgExt = path.extname(subPath).toLowerCase();
        if (!ALLOWED_EXTS.has(imgExt)) {
          throw new Error(`Unsupported file type in screenshots folder: "${entry.entryName}".`);
        }
        const buf = entry.getData();
        if (buf.length > MAX_SCREENSHOT_BYTES) {
          throw new Error(`Screenshot "${subPath}" exceeds maximum size of 15 MB.`);
        }
        screenshotBuffers.set(normalized, { buffer: buf, ext: imgExt, originalName: subPath });
        continue;
      }

      throw new Error(`Unexpected file in archive: "${entry.entryName}". Import rejected.`);
    }

    if (!dataJsonEntry) {
      throw new Error('Archive is missing required data.json file.');
    }

    try {
      parsedJson = JSON.parse(dataJsonEntry.getData().toString('utf8'));
    } catch (err) {
      throw new Error(`Invalid data.json inside archive: ${err.message}`);
    }
  } else {
    throw new Error('Unsupported import file format. Select a .zip export archive or .json file.');
  }

  validateImportPayloadStructure(parsedJson, screenshotBuffers);
  return { payload: parsedJson, screenshotBuffers };
}

function validateImportPayloadStructure(data, screenshotBuffers) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    throw new Error('Invalid import payload: root must be a JSON object.');
  }
  if (!Array.isArray(data.strategies)) {
    throw new Error('Invalid import payload: "strategies" array is required.');
  }

  const strategyKeys = new Set();

  for (let i = 0; i < data.strategies.length; i += 1) {
    const s = data.strategies[i];
    if (!s || typeof s !== 'object') {
      throw new Error(`Invalid strategy entry at index ${i}.`);
    }
    const name = normalizeName(s.name);
    if (!name) {
      throw new Error(`Strategy at index ${i} is missing a valid name.`);
    }
    if (!s.marketCode && !s.marketName) {
      throw new Error(`Strategy "${name}" is missing a market category.`);
    }
    if (!Array.isArray(s.assets) || s.assets.length === 0) {
      throw new Error(`Strategy "${name}" must include at least one asset.`);
    }
    if (!Array.isArray(s.timeframes) || s.timeframes.length === 0) {
      throw new Error(`Strategy "${name}" must include at least one timeframe.`);
    }
    if (!Array.isArray(s.rrTargets) || s.rrTargets.length === 0) {
      throw new Error(`Strategy "${name}" must include at least one R:R target.`);
    }
    for (const rr of s.rrTargets) {
      const mult = Number(typeof rr === 'object' ? rr.rewardMultiplier : rr);
      if (!Number.isInteger(mult) || mult <= 0 || mult > 1000) {
        throw new Error(`Strategy "${name}" has an invalid R:R multiplier.`);
      }
    }
    if (s.rules !== undefined && !Array.isArray(s.rules)) {
      throw new Error(`Strategy "${name}" has invalid rules format.`);
    }
    if (s.exportKey) {
      strategyKeys.add(s.exportKey);
    }
  }

  if (data.trades !== undefined) {
    if (!Array.isArray(data.trades)) {
      throw new Error('Invalid import payload: "trades" must be an array.');
    }
    for (let i = 0; i < data.trades.length; i += 1) {
      const t = data.trades[i];
      if (!t || typeof t !== 'object') {
        throw new Error(`Invalid trade entry at index ${i}.`);
      }
      if (!VALID_PHASES.has(String(t.phase))) {
        throw new Error(`Trade at index ${i} has an invalid phase.`);
      }
      if (!VALID_DIRECTIONS.has(String(t.direction))) {
        throw new Error(`Trade at index ${i} has an invalid direction.`);
      }
      if (!VALID_DAYS_SET.has(String(t.tradeDay))) {
        throw new Error(`Trade at index ${i} has an invalid tradeDay.`);
      }
      if (typeof t.tradeDate !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(t.tradeDate)) {
        throw new Error(`Trade at index ${i} has an invalid tradeDate.`);
      }
      if (typeof t.tradeTime !== 'string' || !/^\d{2}:\d{2}$/.test(t.tradeTime)) {
        throw new Error(`Trade at index ${i} has an invalid tradeTime.`);
      }
      if (t.screenshotArchivePath) {
        const normPath = String(t.screenshotArchivePath).replace(/\\/g, '/');
        if (!isSafeArchiveEntryPath(normPath) || !normPath.startsWith('screenshots/')) {
          throw new Error(`Trade at index ${i} references an unsafe screenshot path.`);
        }
        if (screenshotBuffers.size > 0 && !screenshotBuffers.has(normPath)) {
          // If ZIP has screenshots folder, reject broken reference if missing; wait - allow graceful skip or validate?
          // Spec 17: "Validate screenshot references."
          throw new Error(`Referenced screenshot "${normPath}" was not found in the archive.`);
        }
      }
    }
  }

  if (data.notes !== undefined && !Array.isArray(data.notes)) {
    throw new Error('Invalid import payload: "notes" must be an array.');
  }
}

function resolveUniqueStrategyName(db, userId, baseName) {
  const existingRows = db
    .prepare('SELECT name FROM strategies WHERE user_id = ?')
    .all(userId);
  const existingLower = new Set(existingRows.map((r) => r.name.trim().toLowerCase()));

  if (!existingLower.has(baseName.toLowerCase())) {
    return baseName;
  }

  const candidate1 = `${baseName} (Imported)`;
  if (!existingLower.has(candidate1.toLowerCase())) {
    return candidate1;
  }

  let counter = 2;
  while (existingLower.has(`${baseName} (Imported ${counter})`.toLowerCase())) {
    counter += 1;
  }
  return `${baseName} (Imported ${counter})`;
}

async function importFromFile(userId, sourceFilePath, options = {}) {
  const includeTrades = options.includeTrades !== false;
  const includeNotes = options.includeNotes !== false;

  const { payload, screenshotBuffers } = validateAndReadArchive(sourceFilePath);

  // Create recoverable backup before mutating the database
  await createBackup('pre_import');

  const db = getDb();
  const markets = db.prepare('SELECT id, code, name FROM markets').all();
  const marketByCode = new Map(markets.map((m) => [m.code.toLowerCase(), m]));
  const marketByName = new Map(markets.map((m) => [m.name.toLowerCase(), m]));

  const createdScreenshots = [];
  const now = new Date().toISOString();

  const summary = {
    importedStrategies: 0,
    importedTrades: 0,
    importedNotes: 0,
    renamedStrategies: []
  };

  const txn = db.transaction(() => {
    const strategyIdByExportKey = new Map();
    const strategyIdByOrigName = new Map();
    const rrIdByExportKey = new Map();
    const rrIdByStrategyAndMult = new Map();
    const ruleIdByExportKey = new Map();
    const ruleIdByStrategyAndName = new Map();

    for (const s of payload.strategies) {
      const origName = normalizeName(s.name);
      const finalName = resolveUniqueStrategyName(db, userId, origName);
      if (finalName !== origName) {
        summary.renamedStrategies.push({ original: origName, importedAs: finalName });
      }

      const market =
        (s.marketCode && marketByCode.get(String(s.marketCode).toLowerCase())) ||
        (s.marketName && marketByName.get(String(s.marketName).toLowerCase()));
      if (!market) {
        throw new Error(`Unknown market category on strategy "${origName}".`);
      }

      const sInfo = db
        .prepare(
          `INSERT INTO strategies (user_id, name, description, market_id, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?)`
        )
        .run(
          userId,
          finalName,
          typeof s.description === 'string' ? s.description.trim() : '',
          market.id,
          now,
          now
        );
      const newStrategyId = Number(sInfo.lastInsertRowid);
      summary.importedStrategies += 1;

      if (s.exportKey) strategyIdByExportKey.set(s.exportKey, newStrategyId);
      strategyIdByOrigName.set(origName.toLowerCase(), newStrategyId);

      // Assets (match case-insensitively or create; never delete existing)
      const seenAssetIds = new Set();
      for (const rawAsset of s.assets) {
        const asset = getOrCreateAssetByName(db, rawAsset);
        if (!seenAssetIds.has(asset.id)) {
          seenAssetIds.add(asset.id);
          db.prepare('INSERT INTO strategy_assets (strategy_id, asset_id) VALUES (?, ?)').run(
            newStrategyId,
            asset.id
          );
        }
      }

      // Timeframes
      const seenTfIds = new Set();
      for (const rawTf of s.timeframes) {
        const tf = getOrCreateTimeframeByName(db, rawTf);
        if (!seenTfIds.has(tf.id)) {
          seenTfIds.add(tf.id);
          db.prepare('INSERT INTO strategy_timeframes (strategy_id, timeframe_id) VALUES (?, ?)').run(
            newStrategyId,
            tf.id
          );
        }
      }

      // R:R targets
      const seenActiveMults = new Set();
      for (let i = 0; i < s.rrTargets.length; i += 1) {
        const rr = s.rrTargets[i];
        const mult = Number(typeof rr === 'object' ? rr.rewardMultiplier : rr);
        const isActive = typeof rr === 'object' && rr.isActive === false ? 0 : 1;
        const order = typeof rr === 'object' && Number.isInteger(rr.displayOrder) ? rr.displayOrder : i;

        if (isActive === 1) {
          if (seenActiveMults.has(mult)) {
            throw new Error(`Duplicate active R:R 1:${mult} in imported strategy "${origName}".`);
          }
          seenActiveMults.add(mult);
        }

        const rrInfo = db
          .prepare(
            `INSERT INTO strategy_rr (strategy_id, reward_multiplier, is_active, display_order, created_at)
             VALUES (?, ?, ?, ?, ?)`
          )
          .run(newStrategyId, mult, isActive, order, now);
        const newRrId = Number(rrInfo.lastInsertRowid);

        if (typeof rr === 'object' && rr.exportKey) {
          rrIdByExportKey.set(rr.exportKey, newRrId);
        }
        rrIdByStrategyAndMult.set(`${newStrategyId}:${mult}`, newRrId);
      }

      // Boolean rules
      const rulesList = Array.isArray(s.rules) ? s.rules : [];
      for (let i = 0; i < rulesList.length; i += 1) {
        const rule = rulesList[i];
        const ruleName = normalizeName(typeof rule === 'object' ? rule.ruleName : rule);
        if (!ruleName) continue;
        const isActive = typeof rule === 'object' && rule.isActive === false ? 0 : 1;
        const order =
          typeof rule === 'object' && Number.isInteger(rule.displayOrder) ? rule.displayOrder : i;

        const ruleInfo = db
          .prepare(
            `INSERT INTO strategy_rules (strategy_id, rule_name, display_order, is_active, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?)`
          )
          .run(newStrategyId, ruleName, order, isActive, now, now);
        const newRuleId = Number(ruleInfo.lastInsertRowid);

        if (typeof rule === 'object' && rule.exportKey) {
          ruleIdByExportKey.set(rule.exportKey, newRuleId);
        }
        ruleIdByStrategyAndName.set(`${newStrategyId}:${ruleName.toLowerCase()}`, newRuleId);
      }
    }

    if (includeTrades && Array.isArray(payload.trades)) {
      for (const t of payload.trades) {
        const newStrategyId =
          (t.strategyExportKey && strategyIdByExportKey.get(t.strategyExportKey)) ||
          (t.strategyName && strategyIdByOrigName.get(normalizeName(t.strategyName).toLowerCase()));
        if (!newStrategyId) {
          throw new Error(`Imported trade "${t.tradeCode || ''}" references an unknown strategy.`);
        }

        const asset = getOrCreateAssetByName(db, t.assetName);
        const tf = getOrCreateTimeframeByName(db, t.timeframeName);
        const newTradeCode = allocateNextTradeCode(db, userId);

        let chartVis = null;
        if (t.phase === 'backtest') {
          chartVis = t.chartVisibility === 'seen' ? 'seen' : 'unseen';
        }

        const archTradeImgs = Array.isArray(t.screenshotArchivePaths) && t.screenshotArchivePaths.length > 0
          ? t.screenshotArchivePaths
          : t.screenshotArchivePath
            ? [t.screenshotArchivePath]
            : [];

        const savedTradeImgs = [];
        for (let idx = 0; idx < archTradeImgs.length; idx += 1) {
          const normPath = String(archTradeImgs[idx]).replace(/\\/g, '/');
          const entry = screenshotBuffers.get(normPath);
          if (entry) {
            const suffix = archTradeImgs.length === 1 && idx === 0 ? '' : `${idx + 1}_${Date.now()}`;
            const rel = saveTradeScreenshot(
              userId,
              newTradeCode,
              {
                base64: entry.buffer.toString('base64'),
                originalName: entry.originalName
              },
              suffix
            );
            createdScreenshots.push(rel);
            savedTradeImgs.push(rel);
          }
        }
        const newScreenshotPath = savedTradeImgs[0] || null;

        const tradeInfo = db
          .prepare(
            `INSERT INTO trades (
               user_id, strategy_id, trade_code, trade_date, trade_time, trade_day,
               asset_id, timeframe_id, direction, phase, chart_visibility,
               screenshot_path, personal_notes, created_at, updated_at
             ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
          )
          .run(
            userId,
            newStrategyId,
            newTradeCode,
            t.tradeDate,
            t.tradeTime,
            t.tradeDay,
            asset.id,
            tf.id,
            t.direction,
            t.phase,
            chartVis,
            newScreenshotPath,
            typeof t.personalNotes === 'string' ? t.personalNotes : '',
            t.createdAt || now,
            now
          );
        const newTradeId = Number(tradeInfo.lastInsertRowid);
        summary.importedTrades += 1;

        if (savedTradeImgs.length > 0) {
          const insTradeImg = db.prepare(
            'INSERT INTO trade_images (trade_id, image_path, display_order, created_at) VALUES (?, ?, ?, ?)'
          );
          for (let idx = 0; idx < savedTradeImgs.length; idx += 1) {
            insTradeImg.run(newTradeId, savedTradeImgs[idx], idx, now);
          }
        }

        if (Array.isArray(t.rrResults)) {
          const insRr = db.prepare(
            'INSERT INTO trade_rr_results (trade_id, strategy_rr_id, result) VALUES (?, ?, ?)'
          );
          for (const rr of t.rrResults) {
            if (!VALID_RR_RESULTS.has(rr.result)) {
              throw new Error(`Invalid R:R result "${rr.result}" in imported trade.`);
            }
            const newRrId =
              (rr.rrExportKey && rrIdByExportKey.get(rr.rrExportKey)) ||
              rrIdByStrategyAndMult.get(`${newStrategyId}:${Number(rr.rewardMultiplier)}`);
            if (!newRrId) {
              throw new Error(`Imported trade references missing R:R target 1:${rr.rewardMultiplier}.`);
            }
            insRr.run(newTradeId, newRrId, rr.result);
          }
        }

        if (Array.isArray(t.ruleResults)) {
          const insRule = db.prepare(
            'INSERT INTO trade_rule_results (trade_id, strategy_rule_id, evaluation) VALUES (?, ?, ?)'
          );
          for (const ru of t.ruleResults) {
            if (!VALID_RULE_EVALS.has(ru.evaluation)) {
              throw new Error(`Invalid rule evaluation "${ru.evaluation}" in imported trade.`);
            }
            const newRuleId =
              (ru.ruleExportKey && ruleIdByExportKey.get(ru.ruleExportKey)) ||
              (ru.ruleName &&
                ruleIdByStrategyAndName.get(`${newStrategyId}:${normalizeName(ru.ruleName).toLowerCase()}`));
            if (!newRuleId) {
              throw new Error(`Imported trade references missing rule "${ru.ruleName || ''}".`);
            }
            insRule.run(newTradeId, newRuleId, ru.evaluation);
          }
        }
      }
    }

    if (includeNotes && Array.isArray(payload.notes)) {
      const insNote = db.prepare(
        `INSERT INTO notes (user_id, title, description, image_path, created_at, updated_at)
         VALUES (?, ?, ?, NULL, ?, ?)`
      );
      const updNoteImg = db.prepare('UPDATE notes SET image_path = ? WHERE id = ?');
      for (const n of payload.notes) {
        const title = typeof n.title === 'string' && n.title.trim() ? n.title.trim() : 'Imported Note';
        const noteInfo = insNote.run(
          userId,
          title,
          typeof n.description === 'string' ? n.description : '',
          n.createdAt || now,
          n.updatedAt || now
        );
        const newNoteId = Number(noteInfo.lastInsertRowid);

        const archNoteImgs =
          Array.isArray(n.imageArchivePaths) && n.imageArchivePaths.length > 0
            ? n.imageArchivePaths
            : n.imageArchivePath
              ? [n.imageArchivePath]
              : [];

        const savedNoteImgs = [];
        for (let idx = 0; idx < archNoteImgs.length; idx += 1) {
          const normPath = String(archNoteImgs[idx]).replace(/\\/g, '/');
          if (!isSafeArchiveEntryPath(normPath) || !normPath.startsWith('screenshots/')) {
            throw new Error(`Note "${title}" references an unsafe image path.`);
          }
          const entry = screenshotBuffers.get(normPath);
          if (entry) {
            const suffix = archNoteImgs.length === 1 && idx === 0 ? '' : `${idx + 1}_${Date.now()}`;
            const rel = saveNoteImage(
              userId,
              newNoteId,
              {
                base64: entry.buffer.toString('base64'),
                originalName: entry.originalName
              },
              suffix
            );
            createdScreenshots.push(rel);
            savedNoteImgs.push(rel);
          }
        }

        if (savedNoteImgs.length > 0) {
          updNoteImg.run(savedNoteImgs[0], newNoteId);
          const insNoteImg = db.prepare(
            'INSERT INTO note_images (note_id, image_path, display_order, created_at) VALUES (?, ?, ?, ?)'
          );
          for (let idx = 0; idx < savedNoteImgs.length; idx += 1) {
            insNoteImg.run(newNoteId, savedNoteImgs[idx], idx, now);
          }
        }
        summary.importedNotes += 1;
      }
    }
  });

  try {
    txn.immediate();
  } catch (err) {
    // Roll back any screenshots written during failed transaction
    for (const relPath of createdScreenshots) {
      deleteScreenshotFile(relPath);
    }
    logger.error('Import failed and rolled back cleanly', { userId, error: err.message });
    throw err;
  }

  logger.info('Import completed successfully', { userId, ...summary });
  return summary;
}

function previewImportFile(sourceFilePath) {
  const { payload, screenshotBuffers } = validateAndReadArchive(sourceFilePath);
  return {
    exportedAt: payload.exportedAt || null,
    strategyCount: payload.strategies.length,
    tradeCount: Array.isArray(payload.trades) ? payload.trades.length : 0,
    noteCount: Array.isArray(payload.notes) ? payload.notes.length : 0,
    screenshotCount: screenshotBuffers.size,
    strategyNames: payload.strategies.map((s) => normalizeName(s.name))
  };
}

module.exports = {
  isSafeArchiveEntryPath,
  validateAndReadArchive,
  previewImportFile,
  importFromFile
};
