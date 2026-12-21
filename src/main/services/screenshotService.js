const fs = require('fs');
const path = require('path');
const logger = require('../logger');

const MAX_SCREENSHOT_BYTES = 15 * 1024 * 1024; // 15 MB

const ALLOWED_MIME_TO_EXT = {
  'image/png': '.png',
  'image/jpeg': '.jpg',
  'image/jpg': '.jpg',
  'image/webp': '.webp'
};

const ALLOWED_EXTS = new Set(['.png', '.jpg', '.jpeg', '.webp']);

let screenshotsRootDir = null;

function initScreenshotStorage(dir) {
  screenshotsRootDir = dir;
  fs.mkdirSync(screenshotsRootDir, { recursive: true });
}

function getScreenshotsRoot() {
  if (!screenshotsRootDir) {
    throw new Error('Screenshot storage has not been initialized.');
  }
  return screenshotsRootDir;
}

function validateImageSignature(buffer, ext) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 12) {
    return false;
  }
  if (ext === '.png') {
    return (
      buffer[0] === 0x89 &&
      buffer[1] === 0x50 &&
      buffer[2] === 0x4e &&
      buffer[3] === 0x47 &&
      buffer[4] === 0x0d &&
      buffer[5] === 0x0a &&
      buffer[6] === 0x1a &&
      buffer[7] === 0x0a
    );
  }
  if (ext === '.jpg' || ext === '.jpeg') {
    return buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  }
  if (ext === '.webp') {
    return (
      buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
      buffer.subarray(8, 12).toString('ascii') === 'WEBP'
    );
  }
  return false;
}

function parseScreenshotInput(input) {
  if (!input || typeof input !== 'object') {
    throw new Error('Invalid screenshot payload.');
  }

  let buffer = null;
  let ext = '';

  if (typeof input.dataUrl === 'string' && input.dataUrl.startsWith('data:')) {
    const match = input.dataUrl.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,([A-Za-z0-9+/=\s]+)$/);
    if (!match) {
      throw new Error('Unsupported or malformed image data URL.');
    }
    const mime = match[1].toLowerCase();
    ext = ALLOWED_MIME_TO_EXT[mime] || '';
    if (input.originalName) {
      const origExt = path.extname(String(input.originalName)).toLowerCase();
      if (ALLOWED_EXTS.has(origExt)) {
        ext = origExt;
      }
    }
    buffer = Buffer.from(match[2].replace(/\s+/g, ''), 'base64');
  } else if (typeof input.base64 === 'string') {
    const mime = typeof input.mimeType === 'string' ? input.mimeType.toLowerCase() : '';
    const origExt = input.originalName ? path.extname(String(input.originalName)).toLowerCase() : '';
    if (ALLOWED_EXTS.has(origExt)) {
      ext = origExt;
    } else if (ALLOWED_MIME_TO_EXT[mime]) {
      ext = ALLOWED_MIME_TO_EXT[mime];
    }
    buffer = Buffer.from(input.base64, 'base64');
  } else if (typeof input.sourceFilePath === 'string' && input.sourceFilePath) {
    const origExt = path.extname(input.sourceFilePath).toLowerCase();
    if (!ALLOWED_EXTS.has(origExt)) {
      throw new Error('Unsupported screenshot file type. Allowed: PNG, JPG, JPEG, WebP.');
    }
    const stat = fs.statSync(input.sourceFilePath);
    if (stat.size > MAX_SCREENSHOT_BYTES) {
      throw new Error('Screenshot file exceeds the 15 MB size limit.');
    }
    ext = origExt;
    buffer = fs.readFileSync(input.sourceFilePath);
  } else {
    throw new Error('Screenshot data is missing.');
  }

  if (!ALLOWED_EXTS.has(ext)) {
    throw new Error('Unsupported screenshot format. Allowed: PNG, JPG, JPEG, WebP.');
  }
  if (!buffer || buffer.length === 0) {
    throw new Error('Screenshot file is empty.');
  }
  if (buffer.length > MAX_SCREENSHOT_BYTES) {
    throw new Error('Screenshot exceeds the 15 MB maximum file size.');
  }
  if (!validateImageSignature(buffer, ext)) {
    throw new Error('Screenshot file contents do not match a valid PNG, JPEG, or WebP image.');
  }

  return { buffer, ext };
}

function resolveUserScreenshotPath(relativePath) {
  if (!relativePath || typeof relativePath !== 'string') return null;
  const root = path.resolve(getScreenshotsRoot());
  const normalized = relativePath.replace(/\\/g, '/').replace(/^\/+/, '');
  if (normalized.includes('..')) {
    throw new Error('Invalid screenshot path.');
  }
  const resolved = path.resolve(root, normalized);
  if (!resolved.startsWith(root + path.sep)) {
    throw new Error('Screenshot path escapes storage directory.');
  }
  return resolved;
}

function saveUserImage(userId, baseFileName, imageInput) {
  const { buffer, ext } = parseScreenshotInput(imageInput);
  const safeName = String(baseFileName).replace(/[^a-zA-Z0-9_-]/g, '');
  if (!safeName) {
    throw new Error('Invalid image file identifier.');
  }

  const relativePath = `u${Number(userId)}/${safeName}${ext}`;
  const fullPath = resolveUserScreenshotPath(relativePath);
  fs.mkdirSync(path.dirname(fullPath), { recursive: true });

  const tempPath = `${fullPath}.tmp_${Date.now()}`;
  try {
    fs.writeFileSync(tempPath, buffer);
    fs.renameSync(tempPath, fullPath);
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

  return relativePath;
}

function saveTradeScreenshot(userId, tradeCode, screenshotInput, suffix = '') {
  const name = suffix ? `${tradeCode}_${suffix}` : tradeCode;
  return saveUserImage(userId, name, screenshotInput);
}

function saveNoteImage(userId, noteId, imageInput, suffix = '') {
  const name = suffix ? `note_${Number(noteId)}_${suffix}` : `note_${Number(noteId)}`;
  return saveUserImage(userId, name, imageInput);
}

function deleteScreenshotFile(relativePath) {
  if (!relativePath) return;
  try {
    const fullPath = resolveUserScreenshotPath(relativePath);
    if (fullPath && fs.existsSync(fullPath)) {
      fs.unlinkSync(fullPath);
    }
  } catch (err) {
    logger.warn('Failed to delete screenshot file', { relativePath, error: err.message });
  }
}

function screenshotExists(relativePath) {
  if (!relativePath) return false;
  try {
    const fullPath = resolveUserScreenshotPath(relativePath);
    return Boolean(fullPath && fs.existsSync(fullPath));
  } catch {
    return false;
  }
}

module.exports = {
  MAX_SCREENSHOT_BYTES,
  ALLOWED_EXTS,
  initScreenshotStorage,
  getScreenshotsRoot,
  parseScreenshotInput,
  resolveUserScreenshotPath,
  saveUserImage,
  saveTradeScreenshot,
  saveNoteImage,
  deleteScreenshotFile,
  screenshotExists
};
