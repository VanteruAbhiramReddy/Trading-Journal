const { getDb } = require('../db');

function normalizeStr(val) {
  return typeof val === 'string' ? val.trim() : '';
}

function listSessions(marketId = null) {
  const db = getDb();
  if (marketId !== null && marketId !== undefined && marketId !== '') {
    return db
      .prepare(
        `SELECT s.id, s.market_id AS marketId, m.name AS marketName,
                s.name, s.start_time AS startTime, s.end_time AS endTime,
                s.timezone_ref AS timezoneRef, s.notes
         FROM sessions s
         JOIN markets m ON m.id = s.market_id
         WHERE s.market_id = ?
         ORDER BY LOWER(s.name) ASC`
      )
      .all(Number(marketId));
  }

  return db
    .prepare(
      `SELECT s.id, s.market_id AS marketId, m.name AS marketName,
              s.name, s.start_time AS startTime, s.end_time AS endTime,
              s.timezone_ref AS timezoneRef, s.notes
       FROM sessions s
       JOIN markets m ON m.id = s.market_id
       ORDER BY m.display_order ASC, LOWER(s.name) ASC`
    )
    .all();
}

function getSession(sessionId) {
  const db = getDb();
  const row = db
    .prepare(
      `SELECT s.id, s.market_id AS marketId, m.name AS marketName,
              s.name, s.start_time AS startTime, s.end_time AS endTime,
              s.timezone_ref AS timezoneRef, s.notes
       FROM sessions s
       JOIN markets m ON m.id = s.market_id
       WHERE s.id = ?`
    )
    .get(Number(sessionId));
  if (!row) {
    throw new Error('Session not found.');
  }
  return row;
}

function createSession({ marketId, name, startTime = '', endTime = '', timezoneRef = '', notes = '' }) {
  const mid = Number(marketId);
  const db = getDb();
  const market = db.prepare('SELECT id FROM markets WHERE id = ?').get(mid);
  if (!market) {
    throw new Error('A valid market must be selected for the session.');
  }

  const cleanName = normalizeStr(name);
  if (!cleanName) {
    throw new Error('Session name cannot be empty.');
  }
  if (cleanName.length > 80) {
    throw new Error('Session name must be 80 characters or fewer.');
  }

  const existing = db
    .prepare('SELECT id FROM sessions WHERE market_id = ? AND LOWER(name) = LOWER(?)')
    .get(mid, cleanName);
  if (existing) {
    throw new Error(`Session "${cleanName}" already exists for this market.`);
  }

  const info = db
    .prepare(
      `INSERT INTO sessions (market_id, name, start_time, end_time, timezone_ref, notes)
       VALUES (?, ?, ?, ?, ?, ?)`
    )
    .run(
      mid,
      cleanName,
      normalizeStr(startTime),
      normalizeStr(endTime),
      normalizeStr(timezoneRef),
      normalizeStr(notes)
    );

  return getSession(Number(info.lastInsertRowid));
}

function updateSession(sessionId, { marketId, name, startTime = '', endTime = '', timezoneRef = '', notes = '' }) {
  const sid = Number(sessionId);
  const existing = getSession(sid);
  const mid = marketId ? Number(marketId) : existing.marketId;

  const db = getDb();
  const market = db.prepare('SELECT id FROM markets WHERE id = ?').get(mid);
  if (!market) {
    throw new Error('A valid market must be selected for the session.');
  }

  const cleanName = normalizeStr(name);
  if (!cleanName) {
    throw new Error('Session name cannot be empty.');
  }
  if (cleanName.length > 80) {
    throw new Error('Session name must be 80 characters or fewer.');
  }

  const dup = db
    .prepare('SELECT id FROM sessions WHERE market_id = ? AND LOWER(name) = LOWER(?) AND id != ?')
    .get(mid, cleanName, sid);
  if (dup) {
    throw new Error(`Session "${cleanName}" already exists for this market.`);
  }

  db.prepare(
    `UPDATE sessions
     SET market_id = ?, name = ?, start_time = ?, end_time = ?, timezone_ref = ?, notes = ?
     WHERE id = ?`
  ).run(
    mid,
    cleanName,
    normalizeStr(startTime),
    normalizeStr(endTime),
    normalizeStr(timezoneRef),
    normalizeStr(notes),
    sid
  );

  return getSession(sid);
}

function deleteSession(sessionId) {
  const sid = Number(sessionId);
  const db = getDb();
  // trades.session_id has ON DELETE SET NULL; legacy trades remain intact
  const info = db.prepare('DELETE FROM sessions WHERE id = ?').run(sid);
  if (info.changes === 0) {
    throw new Error('Session not found.');
  }
  return { deletedId: sid };
}

module.exports = {
  listSessions,
  getSession,
  createSession,
  updateSession,
  deleteSession
};
