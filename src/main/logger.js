const fs = require('fs');
const path = require('path');

let logFilePath = null;
const MAX_LOG_SIZE_BYTES = 5 * 1024 * 1024; // 5 MB

function initLogger(logsDir) {
  fs.mkdirSync(logsDir, { recursive: true });
  logFilePath = path.join(logsDir, 'app.log');
  rotateIfNeeded();
}

function rotateIfNeeded() {
  if (!logFilePath) return;
  try {
    if (fs.existsSync(logFilePath)) {
      const stats = fs.statSync(logFilePath);
      if (stats.size > MAX_LOG_SIZE_BYTES) {
        const archivePath = path.join(path.dirname(logFilePath), 'app.prev.log');
        if (fs.existsSync(archivePath)) {
          fs.unlinkSync(archivePath);
        }
        fs.renameSync(logFilePath, archivePath);
      }
    }
  } catch {
    // Avoid throwing from logger rotation
  }
}

function sanitizeMeta(meta) {
  if (!meta) return '';
  try {
    const clone = JSON.parse(JSON.stringify(meta, (key, val) => {
      const lower = String(key).toLowerCase();
      if (
        lower.includes('password') ||
        lower.includes('salt') ||
        lower.includes('hash') ||
        lower.includes('secret')
      ) {
        return '[REDACTED]';
      }
      return val;
    }));
    return ' ' + JSON.stringify(clone);
  } catch {
    return '';
  }
}

function writeLog(level, message, meta) {
  const timestamp = new Date().toISOString();
  const metaText = sanitizeMeta(meta);
  const line = `[${timestamp}] [${level}] ${message}${metaText}\n`;

  if (level === 'ERROR') {
    console.error(line.trimEnd());
  } else {
    console.log(line.trimEnd());
  }

  if (logFilePath) {
    try {
      rotateIfNeeded();
      fs.appendFileSync(logFilePath, line, 'utf8');
    } catch {
      // Do not crash app on log write failure
    }
  }
}

module.exports = {
  initLogger,
  info: (msg, meta) => writeLog('INFO', msg, meta),
  warn: (msg, meta) => writeLog('WARN', msg, meta),
  error: (msg, meta) => writeLog('ERROR', msg, meta)
};
