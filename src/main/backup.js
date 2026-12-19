const fs = require('fs');
const path = require('path');
const Database = require('better-sqlite3');
const { getDb, getDbPath, closeDatabase, reopenDatabase, checkIntegrity } = require('./db');
const logger = require('./logger');

let backupsDir = null;

function initBackupSystem(dir) {
  backupsDir = dir;
  fs.mkdirSync(backupsDir, { recursive: true });
}

function getBackupsDir() {
  if (!backupsDir) {
    throw new Error('Backup directory has not been initialized');
  }
  return backupsDir;
}

function getRetentionCount() {
  try {
    const db = getDb();
    const row = db.prepare('SELECT value FROM app_settings WHERE key = ?').get('backup_retention_count');
    const parsed = row ? parseInt(row.value, 10) : 10;
    return Number.isInteger(parsed) && parsed >= 1 ? parsed : 10;
  } catch {
    return 10;
  }
}

function setRetentionCount(count) {
  const n = Number(count);
  if (!Number.isInteger(n) || n < 1 || n > 100) {
    throw new Error('Retention count must be an integer between 1 and 100');
  }
  const db = getDb();
  db.prepare(
    'INSERT INTO app_settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value'
  ).run('backup_retention_count', String(n));
  pruneBackups(n);
  return n;
}

function verifyBackupFile(filePath) {
  let tempDb = null;
  try {
    if (!fs.existsSync(filePath)) {
      return { ok: false, error: 'Backup file does not exist' };
    }
    const stat = fs.statSync(filePath);
    if (stat.size === 0) {
      return { ok: false, error: 'Backup file is empty' };
    }
    tempDb = new Database(filePath, { readonly: true, fileMustExist: true });
    const rows = tempDb.pragma('integrity_check');
    const ok = rows && rows[0] && rows[0].integrity_check === 'ok';
    return { ok, result: rows && rows[0] ? rows[0].integrity_check : 'unknown' };
  } catch (err) {
    return { ok: false, error: err.message };
  } finally {
    if (tempDb) {
      try {
        tempDb.close();
      } catch {
        // ignore close error
      }
    }
  }
}

function listBackups() {
  const dir = getBackupsDir();
  if (!fs.existsSync(dir)) return [];

  const files = fs
    .readdirSync(dir)
    .filter((name) => name.endsWith('.db') && !name.endsWith('.tmp'))
    .map((name) => {
      const fullPath = path.join(dir, name);
      const stat = fs.statSync(fullPath);
      return {
        filename: name,
        path: fullPath,
        sizeBytes: stat.size,
        createdAt: stat.mtime.toISOString(),
        mtimeMs: stat.mtimeMs
      };
    })
    .sort((a, b) => b.mtimeMs - a.mtimeMs);

  return files;
}

function pruneBackups(retentionCount) {
  const limit = retentionCount || getRetentionCount();
  const backups = listBackups();
  if (backups.length <= limit) return;

  // Keep at least `limit` valid backups; never delete the last valid backup
  let validKept = 0;
  for (const b of backups) {
    if (validKept < limit) {
      const check = verifyBackupFile(b.path);
      if (check.ok) {
        validKept += 1;
        continue;
      }
    }
    try {
      fs.unlinkSync(b.path);
    } catch (err) {
      logger.warn('Failed to prune old backup', { filename: b.filename, error: err.message });
    }
  }
}

async function createBackup(reason = 'manual') {
  const dir = getBackupsDir();
  fs.mkdirSync(dir, { recursive: true });

  const db = getDb();
  const liveCheck = checkIntegrity(db);
  if (!liveCheck.ok) {
    logger.error('Refusing to create backup from corrupted live database', liveCheck);
    throw new Error('Live database failed integrity check; backup aborted to protect existing valid backups.');
  }

  const now = new Date();
  const stamp = [
    now.getFullYear(),
    String(now.getMonth() + 1).padStart(2, '0'),
    String(now.getDate()).padStart(2, '0'),
    '_',
    String(now.getHours()).padStart(2, '0'),
    String(now.getMinutes()).padStart(2, '0'),
    String(now.getSeconds()).padStart(2, '0'),
    '_',
    String(now.getMilliseconds()).padStart(3, '0')
  ].join('');

  const safeReason = String(reason).replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 20) || 'auto';
  const finalName = `journal_backup_${stamp}_${safeReason}.db`;
  const tempPath = path.join(dir, `${finalName}.tmp`);
  const finalPath = path.join(dir, finalName);

  try {
    await db.backup(tempPath);
    const verification = verifyBackupFile(tempPath);
    if (!verification.ok) {
      throw new Error(`Backup verification failed: ${verification.result || verification.error}`);
    }
    fs.renameSync(tempPath, finalPath);

    db.prepare(
      'INSERT INTO app_settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value'
    ).run('last_backup_at', now.toISOString());

    pruneBackups();
    logger.info('Created verified SQLite backup', { finalName, reason });
    const stat = fs.statSync(finalPath);
    return {
      filename: finalName,
      path: finalPath,
      sizeBytes: stat.size,
      createdAt: now.toISOString()
    };
  } catch (err) {
    if (fs.existsSync(tempPath)) {
      try {
        fs.unlinkSync(tempPath);
      } catch {
        // ignore cleanup error
      }
    }
    logger.error('Backup creation failed', { error: err.message });
    throw err;
  }
}

function findLatestValidBackup() {
  const backups = listBackups();
  for (const b of backups) {
    const check = verifyBackupFile(b.path);
    if (check.ok) {
      return b;
    }
  }
  return null;
}

function restoreFromBackup(targetFilename = null) {
  const dir = getBackupsDir();
  let chosen = null;

  if (targetFilename) {
    const safeName = path.basename(String(targetFilename));
    const full = path.join(dir, safeName);
    const check = verifyBackupFile(full);
    if (!check.ok) {
      throw new Error('Selected backup file failed integrity verification and cannot be restored.');
    }
    chosen = { filename: safeName, path: full };
  } else {
    chosen = findLatestValidBackup();
    if (!chosen) {
      throw new Error('No valid backup file was found to restore.');
    }
  }

  const dbPath = getDbPath();
  const tempRestorePath = `${dbPath}.restore_tmp`;

  try {
    fs.copyFileSync(chosen.path, tempRestorePath);
    const copiedCheck = verifyBackupFile(tempRestorePath);
    if (!copiedCheck.ok) {
      throw new Error('Copied backup file failed post-copy integrity check.');
    }

    closeDatabase();

    for (const suffix of ['', '-wal', '-shm']) {
      const target = `${dbPath}${suffix}`;
      if (fs.existsSync(target)) {
        fs.unlinkSync(target);
      }
    }

    fs.renameSync(tempRestorePath, dbPath);
    reopenDatabase();

    logger.info('Restored database from backup', { filename: chosen.filename });
    return { restoredFrom: chosen.filename };
  } catch (err) {
    if (fs.existsSync(tempRestorePath)) {
      try {
        fs.unlinkSync(tempRestorePath);
      } catch {
        // ignore cleanup error
      }
    }
    try {
      reopenDatabase();
    } catch {
      // already logged
    }
    logger.error('Failed to restore database from backup', { error: err.message });
    throw err;
  }
}

function resolveBackupPath(filename) {
  const dir = path.resolve(getBackupsDir());
  const safeName = path.basename(String(filename || ''));
  if (!safeName || !safeName.endsWith('.db') || safeName.includes('..')) {
    throw new Error('Invalid backup filename.');
  }
  const fullPath = path.resolve(dir, safeName);
  if (!fullPath.startsWith(dir + path.sep)) {
    throw new Error('Backup path escapes backup directory.');
  }
  return { safeName, fullPath, dir };
}

function renameBackup(oldFilename, rawNewName) {
  const { safeName: oldName, fullPath: oldPath, dir } = resolveBackupPath(oldFilename);
  if (!fs.existsSync(oldPath)) {
    throw new Error('Backup file not found.');
  }

  let cleaned = typeof rawNewName === 'string' ? rawNewName.trim() : '';
  cleaned = cleaned.replace(/\.db$/i, '').replace(/[^a-zA-Z0-9._ -]/g, '_').trim();
  if (!cleaned) {
    throw new Error('Backup name cannot be empty.');
  }
  if (cleaned.length > 80) {
    throw new Error('Backup name must be 80 characters or fewer.');
  }

  const newFilename = `${cleaned}.db`;
  if (newFilename === oldName) {
    return { filename: newFilename };
  }
  const newPath = path.resolve(dir, newFilename);
  if (!newPath.startsWith(dir + path.sep)) {
    throw new Error('Invalid target backup name.');
  }
  if (fs.existsSync(newPath)) {
    throw new Error(`A backup named "${newFilename}" already exists.`);
  }

  fs.renameSync(oldPath, newPath);
  logger.info('Renamed backup file', { from: oldName, to: newFilename });
  return { filename: newFilename };
}

function deleteBackup(filename) {
  const { safeName, fullPath } = resolveBackupPath(filename);
  if (!fs.existsSync(fullPath)) {
    throw new Error('Backup file not found.');
  }
  fs.unlinkSync(fullPath);
  logger.info('Deleted backup file', { filename: safeName });
  return { deletedFilename: safeName };
}

module.exports = {
  initBackupSystem,
  getBackupsDir,
  getRetentionCount,
  setRetentionCount,
  listBackups,
  verifyBackupFile,
  createBackup,
  findLatestValidBackup,
  restoreFromBackup,
  renameBackup,
  deleteBackup
};
