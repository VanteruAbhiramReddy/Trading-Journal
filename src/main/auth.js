const crypto = require('crypto');
const { getDb } = require('./db');
const logger = require('./logger');

let currentUserId = null;

function hashPassword(password, saltHex = null) {
  const salt = saltHex || crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64);
  return {
    salt,
    hash: derived.toString('hex')
  };
}

function verifyPassword(password, saltHex, expectedHashHex) {
  const { hash } = hashPassword(password, saltHex);
  const a = Buffer.from(hash, 'hex');
  const b = Buffer.from(expectedHashHex, 'hex');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function sanitizeUser(row) {
  if (!row) return null;
  return {
    id: row.id,
    username: row.username,
    theme: row.theme === 'dark' ? 'dark' : 'light',
    createdAt: row.created_at
  };
}

function listLocalUsers() {
  const db = getDb();
  return db
    .prepare('SELECT id, username FROM users ORDER BY LOWER(username) ASC')
    .all()
    .map((r) => ({ id: r.id, username: r.username }));
}

function registerUser({ username, password, confirmPassword }) {
  const rawUsername = typeof username === 'string' ? username.trim() : '';
  const rawPassword = typeof password === 'string' ? password : '';
  const rawConfirm = typeof confirmPassword === 'string' ? confirmPassword : '';

  if (!rawUsername) {
    throw new Error('Username cannot be empty.');
  }
  if (rawUsername.length > 64) {
    throw new Error('Username must be 64 characters or fewer.');
  }
  if (!rawPassword) {
    throw new Error('Password cannot be empty.');
  }
  if (rawPassword.length < 4) {
    throw new Error('Password must be at least 4 characters long.');
  }
  if (rawPassword !== rawConfirm) {
    throw new Error('Password confirmation does not match.');
  }

  const db = getDb();
  const norm = rawUsername.toLowerCase();

  const existing = db
    .prepare('SELECT id FROM users WHERE username_norm = ?')
    .get(norm);
  if (existing) {
    throw new Error('An account with this username already exists.');
  }

  const { salt, hash } = hashPassword(rawPassword);
  const now = new Date().toISOString();

  const createTxn = db.transaction(() => {
    const info = db
      .prepare(
        `INSERT INTO users (username, username_norm, password_hash, password_salt, theme, created_at)
         VALUES (?, ?, ?, ?, 'light', ?)`
      )
      .run(rawUsername, norm, hash, salt, now);
    const userId = Number(info.lastInsertRowid);
    db.prepare('INSERT INTO user_trade_counters (user_id, last_number) VALUES (?, 0)').run(userId);
    return userId;
  });

  const userId = createTxn();
  currentUserId = userId;
  const user = db.prepare('SELECT id, username, theme, created_at FROM users WHERE id = ?').get(userId);
  logger.info('Registered new local account', { userId, username: rawUsername });
  return sanitizeUser(user);
}

function loginUser({ username, password }) {
  const rawUsername = typeof username === 'string' ? username.trim() : '';
  const rawPassword = typeof password === 'string' ? password : '';

  if (!rawUsername) {
    throw new Error('Username is required.');
  }
  if (!rawPassword) {
    throw new Error('Password is required.');
  }

  const db = getDb();
  const norm = rawUsername.toLowerCase();
  const row = db
    .prepare(
      'SELECT id, username, password_hash, password_salt, theme, created_at FROM users WHERE username_norm = ?'
    )
    .get(norm);

  if (!row || !verifyPassword(rawPassword, row.password_salt, row.password_hash)) {
    throw new Error('Invalid username or password.');
  }

  currentUserId = row.id;
  logger.info('User signed in', { userId: row.id });
  return sanitizeUser(row);
}

function logoutUser() {
  if (currentUserId !== null) {
    logger.info('User signed out', { userId: currentUserId });
  }
  currentUserId = null;
}

function getCurrentUserId() {
  return currentUserId;
}

function requireAuthUserId() {
  if (currentUserId === null) {
    throw new Error('Authentication required. Please sign in.');
  }
  return currentUserId;
}

function getCurrentUser() {
  if (currentUserId === null) return null;
  const db = getDb();
  const row = db
    .prepare('SELECT id, username, theme, created_at FROM users WHERE id = ?')
    .get(currentUserId);
  if (!row) {
    currentUserId = null;
    return null;
  }
  return sanitizeUser(row);
}

function updateUserTheme(theme) {
  const userId = requireAuthUserId();
  if (theme !== 'light' && theme !== 'dark') {
    throw new Error('Invalid theme value.');
  }
  const db = getDb();
  db.prepare('UPDATE users SET theme = ? WHERE id = ?').run(theme, userId);
  return theme;
}

module.exports = {
  hashPassword,
  verifyPassword,
  listLocalUsers,
  registerUser,
  loginUser,
  logoutUser,
  getCurrentUserId,
  requireAuthUserId,
  getCurrentUser,
  updateUserTheme
};
