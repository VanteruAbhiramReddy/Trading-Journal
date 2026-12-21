const fs = require('fs');
const path = require('path');
const AdmZip = require('adm-zip');
const { getDb } = require('../db');
const { listStrategiesForUser } = require('./strategyService');
const { listTrades } = require('./tradeService');
const { listNotes } = require('./notesService');
const { resolveUserScreenshotPath } = require('./screenshotService');
const logger = require('../logger');

function csvEscape(val) {
  const str = val === null || val === undefined ? '' : String(val);
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function toCsv(headers, rows) {
  const lines = [headers.map(csvEscape).join(',')];
  for (const row of rows) {
    lines.push(row.map(csvEscape).join(','));
  }
  return lines.join('\r\n');
}

function buildUserExportPayload(userId) {
  const db = getDb();
  // Verify user exists without ever reading or exposing password_hash/password_salt
  const userRow = db.prepare('SELECT id, username FROM users WHERE id = ?').get(userId);
  if (!userRow) {
    throw new Error('Authenticated user not found.');
  }

  const strategies = listStrategiesForUser(userId);
  const trades = listTrades(userId, { sortOrder: 'asc' });
  const notes = listNotes(userId);

  const strategyExportKeyMap = new Map();
  const rrExportKeyMap = new Map();
  const ruleExportKeyMap = new Map();

  const exportedStrategies = strategies.map((s) => {
    const strategyExportKey = `strategy_${s.id}`;
    strategyExportKeyMap.set(s.id, strategyExportKey);

    const rrTargets = s.allRrTargets.map((rr) => {
      const exportKey = `rr_${rr.id}`;
      rrExportKeyMap.set(rr.id, exportKey);
      return {
        exportKey,
        rewardMultiplier: rr.rewardMultiplier,
        isActive: rr.isActive,
        displayOrder: rr.displayOrder
      };
    });

    const rules = s.allRules.map((rule) => {
      const exportKey = `rule_${rule.id}`;
      ruleExportKeyMap.set(rule.id, exportKey);
      return {
        exportKey,
        ruleName: rule.ruleName,
        isActive: rule.isActive,
        displayOrder: rule.displayOrder
      };
    });

    return {
      exportKey: strategyExportKey,
      name: s.name,
      description: s.description,
      marketCode: s.marketCode,
      marketName: s.marketName,
      assets: s.assets.map((a) => a.name),
      timeframes: s.timeframes.map((tf) => tf.name),
      rrTargets,
      rules,
      createdAt: s.createdAt,
      updatedAt: s.updatedAt
    };
  });

  const screenshotFiles = [];
  const exportedTrades = trades.map((t) => {
    const tradeImgList =
      Array.isArray(t.images) && t.images.length > 0
        ? t.images.map((i) => i.imagePath)
        : t.screenshotPath
          ? [t.screenshotPath]
          : [];

    const screenshotArchivePaths = [];
    for (let idx = 0; idx < tradeImgList.length; idx += 1) {
      try {
        const diskPath = resolveUserScreenshotPath(tradeImgList[idx]);
        if (diskPath && fs.existsSync(diskPath)) {
          const ext = path.extname(diskPath).toLowerCase();
          const archPath =
            idx === 0 && tradeImgList.length === 1
              ? `screenshots/${t.tradeCode}${ext}`
              : `screenshots/${t.tradeCode}_${idx + 1}${ext}`;
          screenshotArchivePaths.push(archPath);
          screenshotFiles.push({ archivePath: archPath, diskPath });
        }
      } catch {
        // skip unreadable file
      }
    }
    const screenshotArchivePath = screenshotArchivePaths[0] || null;

    return {
      strategyExportKey: strategyExportKeyMap.get(t.strategyId) || null,
      strategyName: t.strategyName,
      tradeCode: t.tradeCode,
      tradeDate: t.tradeDate,
      tradeTime: t.tradeTime,
      tradeTimeDisplay: t.tradeTimeDisplay,
      tradeDay: t.tradeDay,
      assetName: t.assetName,
      timeframeName: t.timeframeName,
      direction: t.direction,
      phase: t.phase,
      chartVisibility: t.chartVisibility,
      screenshotArchivePath,
      screenshotArchivePaths,
      personalNotes: t.personalNotes,
      rrResults: t.rrResults.map((r) => ({
        rrExportKey: rrExportKeyMap.get(r.strategyRrId) || null,
        rewardMultiplier: r.rewardMultiplier,
        result: r.result
      })),
      ruleResults: t.ruleResults.map((ru) => ({
        ruleExportKey: ruleExportKeyMap.get(ru.strategyRuleId) || null,
        ruleName: ru.ruleName,
        evaluation: ru.evaluation
      })),
      createdAt: t.createdAt,
      updatedAt: t.updatedAt
    };
  });

  const exportedNotes = notes.map((n) => {
    const noteImgList =
      Array.isArray(n.images) && n.images.length > 0
        ? n.images.map((i) => i.imagePath)
        : n.imagePath
          ? [n.imagePath]
          : [];

    const imageArchivePaths = [];
    for (let idx = 0; idx < noteImgList.length; idx += 1) {
      try {
        const diskPath = resolveUserScreenshotPath(noteImgList[idx]);
        if (diskPath && fs.existsSync(diskPath)) {
          const ext = path.extname(diskPath).toLowerCase();
          const archPath =
            idx === 0 && noteImgList.length === 1
              ? `screenshots/note_${n.id}${ext}`
              : `screenshots/note_${n.id}_${idx + 1}${ext}`;
          imageArchivePaths.push(archPath);
          screenshotFiles.push({ archivePath: archPath, diskPath });
        }
      } catch {
        // skip unreadable file
      }
    }
    const imageArchivePath = imageArchivePaths[0] || null;
    return {
      title: n.title,
      description: n.description,
      imageArchivePath,
      imageArchivePaths,
      createdAt: n.createdAt,
      updatedAt: n.updatedAt
    };
  });

  const dataJson = {
    schemaVersion: 1,
    appName: 'TraderZ',
    exportedAt: new Date().toISOString(),
    exportedByUsername: userRow.username,
    strategies: exportedStrategies,
    trades: exportedTrades,
    notes: exportedNotes
  };

  return { dataJson, screenshotFiles };
}

function exportUserDataToZip(userId, destinationZipPath) {
  if (!destinationZipPath || typeof destinationZipPath !== 'string') {
    throw new Error('Destination ZIP file path is required.');
  }

  const { dataJson, screenshotFiles } = buildUserExportPayload(userId);
  const zip = new AdmZip();

  zip.addFile('data.json', Buffer.from(JSON.stringify(dataJson, null, 2), 'utf8'));

  const strategiesCsv = toCsv(
    ['Name', 'Market', 'Description', 'Assets', 'Timeframes', 'R:R Targets', 'Rules', 'Created At'],
    dataJson.strategies.map((s) => [
      s.name,
      s.marketName,
      s.description,
      s.assets.join(' | '),
      s.timeframes.join(' | '),
      s.rrTargets.filter((r) => r.isActive).map((r) => `1:${r.rewardMultiplier}`).join(' | '),
      s.rules.filter((r) => r.isActive).map((r) => r.ruleName).join(' | '),
      s.createdAt
    ])
  );
  zip.addFile('strategies.csv', Buffer.from(strategiesCsv, 'utf8'));

  const tradesCsv = toCsv(
    [
      'Trade ID',
      'Strategy',
      'Phase',
      'Date',
      'Time',
      'Day',
      'Asset',
      'Timeframe',
      'Direction',
      'Chart Visibility',
      'R:R Results',
      'Rule Evaluations',
      'Screenshot',
      'Personal Notes'
    ],
    dataJson.trades.map((t) => [
      t.tradeCode,
      t.strategyName,
      t.phase,
      t.tradeDate,
      t.tradeTimeDisplay,
      t.tradeDay,
      t.assetName,
      t.timeframeName,
      t.direction,
      t.chartVisibility || '',
      t.rrResults.map((r) => `1:${r.rewardMultiplier}=${r.result}`).join(' | '),
      t.ruleResults.map((ru) => `${ru.ruleName}=${ru.evaluation}`).join(' | '),
      t.screenshotArchivePath || '',
      t.personalNotes
    ])
  );
  zip.addFile('trades.csv', Buffer.from(tradesCsv, 'utf8'));

  const notesCsv = toCsv(
    ['Title', 'Description', 'Image', 'Created At', 'Updated At'],
    dataJson.notes.map((n) => [
      n.title,
      n.description,
      n.imageArchivePath || '',
      n.createdAt,
      n.updatedAt
    ])
  );
  zip.addFile('notes.csv', Buffer.from(notesCsv, 'utf8'));

  for (const file of screenshotFiles) {
    const buf = fs.readFileSync(file.diskPath);
    zip.addFile(file.archivePath, buf);
  }

  fs.mkdirSync(path.dirname(destinationZipPath), { recursive: true });
  const tempPath = `${destinationZipPath}.tmp_${Date.now()}`;
  try {
    zip.writeZip(tempPath);
    if (fs.existsSync(destinationZipPath)) {
      fs.unlinkSync(destinationZipPath);
    }
    fs.renameSync(tempPath, destinationZipPath);
  } catch (err) {
    if (fs.existsSync(tempPath)) {
      try {
        fs.unlinkSync(tempPath);
      } catch {
        // ignore
      }
    }
    throw err;
  }

  logger.info('Exported user data to ZIP', {
    userId,
    strategyCount: dataJson.strategies.length,
    tradeCount: dataJson.trades.length,
    noteCount: dataJson.notes.length,
    screenshotCount: screenshotFiles.length
  });

  return {
    filePath: destinationZipPath,
    strategyCount: dataJson.strategies.length,
    tradeCount: dataJson.trades.length,
    noteCount: dataJson.notes.length,
    screenshotCount: screenshotFiles.length
  };
}

module.exports = {
  buildUserExportPayload,
  exportUserDataToZip
};
