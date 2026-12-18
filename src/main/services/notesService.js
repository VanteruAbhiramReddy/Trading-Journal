const { getDb } = require('../db');
const {
  saveNoteImage,
  deleteScreenshotFile,
  screenshotExists
} = require('./screenshotService');

function hydrateNote(row) {
  if (!row) return null;
  return {
    id: row.id,
    userId: row.userId,
    title: row.title,
    description: row.description,
    imagePath: row.imagePath || null,
    imageExists: row.imagePath ? screenshotExists(row.imagePath) : false,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt
  };
}

function listNotes(userId, search = '') {
  const db = getDb();
  const q = typeof search === 'string' ? search.trim().toLowerCase() : '';
  if (q) {
    const pattern = `%${q}%`;
    return db
      .prepare(
        `SELECT id, user_id AS userId, title, description, image_path AS imagePath,
                created_at AS createdAt, updated_at AS updatedAt
         FROM notes
         WHERE user_id = ? AND (LOWER(title) LIKE ? OR LOWER(description) LIKE ?)
         ORDER BY updated_at DESC, id DESC`
      )
      .all(userId, pattern, pattern)
      .map(hydrateNote);
  }

  return db
    .prepare(
      `SELECT id, user_id AS userId, title, description, image_path AS imagePath,
              created_at AS createdAt, updated_at AS updatedAt
       FROM notes
       WHERE user_id = ?
       ORDER BY updated_at DESC, id DESC`
    )
    .all(userId)
    .map(hydrateNote);
}

function getNote(userId, noteId) {
  const db = getDb();
  const row = db
    .prepare(
      `SELECT id, user_id AS userId, title, description, image_path AS imagePath,
              created_at AS createdAt, updated_at AS updatedAt
       FROM notes
       WHERE id = ? AND user_id = ?`
    )
    .get(Number(noteId), userId);
  if (!row) {
    throw new Error('Note not found or access denied.');
  }
  return hydrateNote(row);
}

function createNote(userId, { title, description, image = null }) {
  const cleanTitle = typeof title === 'string' ? title.trim() : '';
  if (!cleanTitle) {
    throw new Error('Note title cannot be empty.');
  }
  if (cleanTitle.length > 200) {
    throw new Error('Note title must be 200 characters or fewer.');
  }
  const cleanDesc = typeof description === 'string' ? description : '';
  const now = new Date().toISOString();

  const db = getDb();
  let newImagePath = null;
  let noteId = null;

  const txn = db.transaction(() => {
    const info = db
      .prepare(
        `INSERT INTO notes (user_id, title, description, image_path, created_at, updated_at)
         VALUES (?, ?, ?, NULL, ?, ?)`
      )
      .run(userId, cleanTitle, cleanDesc, now, now);
    noteId = Number(info.lastInsertRowid);

    if (image) {
      newImagePath = saveNoteImage(userId, noteId, image);
      db.prepare('UPDATE notes SET image_path = ? WHERE id = ?').run(newImagePath, noteId);
    }
  });

  try {
    txn();
  } catch (err) {
    if (newImagePath) {
      deleteScreenshotFile(newImagePath);
    }
    throw err;
  }

  return getNote(userId, noteId);
}

function updateNote(userId, noteId, { title, description, imageAction = 'keep', image = null }) {
  const nid = Number(noteId);
  const existing = getNote(userId, nid);
  if (!existing) {
    throw new Error('Note not found or access denied.');
  }

  const cleanTitle = typeof title === 'string' ? title.trim() : '';
  if (!cleanTitle) {
    throw new Error('Note title cannot be empty.');
  }
  if (cleanTitle.length > 200) {
    throw new Error('Note title must be 200 characters or fewer.');
  }
  const cleanDesc = typeof description === 'string' ? description : '';
  const now = new Date().toISOString();

  const action = image ? 'replace' : imageAction || 'keep';
  let nextImagePath = existing.imagePath;
  let wroteNewFile = false;
  let fileToDeleteAfterCommit = null;

  if (action === 'remove') {
    nextImagePath = null;
    if (existing.imagePath) {
      fileToDeleteAfterCommit = existing.imagePath;
    }
  } else if (action === 'replace') {
    if (!image) {
      throw new Error('Replacement note image data is missing.');
    }
    nextImagePath = saveNoteImage(userId, nid, image);
    wroteNewFile = true;
    if (existing.imagePath && existing.imagePath !== nextImagePath) {
      fileToDeleteAfterCommit = existing.imagePath;
    }
  }

  const db = getDb();
  try {
    db.prepare(
      'UPDATE notes SET title = ?, description = ?, image_path = ?, updated_at = ? WHERE id = ? AND user_id = ?'
    ).run(cleanTitle, cleanDesc, nextImagePath, now, nid, userId);

    if (fileToDeleteAfterCommit) {
      deleteScreenshotFile(fileToDeleteAfterCommit);
    }
  } catch (err) {
    if (wroteNewFile && nextImagePath !== existing.imagePath) {
      deleteScreenshotFile(nextImagePath);
    }
    throw err;
  }

  return getNote(userId, nid);
}

function deleteNote(userId, noteId) {
  const nid = Number(noteId);
  const db = getDb();
  const existing = db
    .prepare('SELECT id, image_path FROM notes WHERE id = ? AND user_id = ?')
    .get(nid, userId);
  if (!existing) {
    throw new Error('Note not found or access denied.');
  }

  const info = db
    .prepare('DELETE FROM notes WHERE id = ? AND user_id = ?')
    .run(nid, userId);
  if (info.changes === 0) {
    throw new Error('Note not found or access denied.');
  }

  if (existing.image_path) {
    deleteScreenshotFile(existing.image_path);
  }
  return { deletedId: nid };
}

module.exports = {
  listNotes,
  getNote,
  createNote,
  updateNote,
  deleteNote
};
