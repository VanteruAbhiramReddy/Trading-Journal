const { getDb } = require('../db');
const {
  saveNoteImage,
  deleteScreenshotFile,
  screenshotExists
} = require('./screenshotService');

function listCollections(userId) {
  const db = getDb();
  return db
    .prepare(
      `SELECT id, user_id AS userId, name, created_at AS createdAt
       FROM collections
       WHERE user_id = ?
       ORDER BY LOWER(name) ASC`
    )
    .all(userId);
}

function createCollection(userId, rawName) {
  const name = typeof rawName === 'string' ? rawName.trim() : '';
  if (!name) {
    throw new Error('Collection name cannot be empty.');
  }
  if (name.length > 100) {
    throw new Error('Collection name must be 100 characters or fewer.');
  }
  const db = getDb();
  const existing = db
    .prepare('SELECT id, name FROM collections WHERE user_id = ? AND LOWER(name) = LOWER(?)')
    .get(userId, name);
  if (existing) {
    throw new Error(`Collection "${existing.name}" already exists.`);
  }
  const now = new Date().toISOString();
  const info = db
    .prepare('INSERT INTO collections (user_id, name, created_at) VALUES (?, ?, ?)')
    .run(userId, name, now);
  return { id: Number(info.lastInsertRowid), userId, name, createdAt: now };
}

function deleteCollection(userId, collectionId) {
  const cid = Number(collectionId);
  const db = getDb();
  const info = db
    .prepare('DELETE FROM collections WHERE id = ? AND user_id = ?')
    .run(cid, userId);
  if (info.changes === 0) {
    throw new Error('Collection not found or access denied.');
  }
  return { deletedId: cid };
}

function hydrateNotes(db, rows) {
  if (!rows || rows.length === 0) return [];
  const noteIds = rows.map((r) => r.id);
  const placeholders = noteIds.map(() => '?').join(',');
  const imgRows = db
    .prepare(
      `SELECT id, note_id AS noteId, image_path AS imagePath, display_order AS displayOrder
       FROM note_images
       WHERE note_id IN (${placeholders})
       ORDER BY display_order ASC, id ASC`
    )
    .all(...noteIds);

  const imagesByNote = new Map();
  for (const img of imgRows) {
    if (!imagesByNote.has(img.noteId)) imagesByNote.set(img.noteId, []);
    imagesByNote.get(img.noteId).push({
      id: img.id,
      imagePath: img.imagePath,
      imageExists: screenshotExists(img.imagePath),
      displayOrder: img.displayOrder
    });
  }

  return rows.map((row) => {
    const imgs = imagesByNote.get(row.id) || [];
    const primaryPath = imgs.length > 0 ? imgs[0].imagePath : row.imagePath || null;
    return {
      id: row.id,
      userId: row.userId,
      title: row.title,
      description: row.description,
      collectionId: row.collectionId !== undefined && row.collectionId !== null ? row.collectionId : null,
      collectionName: row.collectionName || null,
      imagePath: primaryPath,
      imageExists: primaryPath ? screenshotExists(primaryPath) : false,
      images: imgs,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt
    };
  });
}

function listNotes(userId, searchOrOpts = '') {
  const db = getDb();
  const opts =
    typeof searchOrOpts === 'object' && searchOrOpts !== null
      ? searchOrOpts
      : { search: searchOrOpts, collectionId: 'all' };

  const q = typeof opts.search === 'string' ? opts.search.trim().toLowerCase() : '';
  const conditions = ['n.user_id = ?'];
  const params = [userId];

  if (q) {
    conditions.push('(LOWER(n.title) LIKE ? OR LOWER(n.description) LIKE ?)');
    params.push(`%${q}%`, `%${q}%`);
  }

  const colFilter = opts.collectionId;
  if (colFilter === 'standalone' || colFilter === null) {
    conditions.push('n.collection_id IS NULL');
  } else if (colFilter === 'collections') {
    conditions.push('n.collection_id IS NOT NULL');
  } else if (colFilter !== undefined && colFilter !== 'all' && colFilter !== '') {
    conditions.push('n.collection_id = ?');
    params.push(Number(colFilter));
  }

  const rows = db
    .prepare(
      `SELECT n.id, n.user_id AS userId, n.title, n.description,
              n.collection_id AS collectionId, c.name AS collectionName,
              n.image_path AS imagePath, n.created_at AS createdAt, n.updated_at AS updatedAt
       FROM notes n
       LEFT JOIN collections c ON c.id = n.collection_id
       WHERE ${conditions.join(' AND ')}
       ORDER BY n.updated_at DESC, n.id DESC`
    )
    .all(...params);
  return hydrateNotes(db, rows);
}

function getNote(userId, noteId) {
  const db = getDb();
  const row = db
    .prepare(
      `SELECT n.id, n.user_id AS userId, n.title, n.description,
              n.collection_id AS collectionId, c.name AS collectionName,
              n.image_path AS imagePath, n.created_at AS createdAt, n.updated_at AS updatedAt
       FROM notes n
       LEFT JOIN collections c ON c.id = n.collection_id
       WHERE n.id = ? AND n.user_id = ?`
    )
    .get(Number(noteId), userId);
  if (!row) {
    throw new Error('Note not found or access denied.');
  }
  return hydrateNotes(db, [row])[0];
}

function createNote(userId, { title, description, collectionId = null, image = null, images = null }) {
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
  let resolvedCollectionId = null;
  if (collectionId !== null && collectionId !== undefined && collectionId !== '') {
    const cid = Number(collectionId);
    const col = db.prepare('SELECT id FROM collections WHERE id = ? AND user_id = ?').get(cid, userId);
    if (!col) {
      throw new Error('Selected collection not found or access denied.');
    }
    resolvedCollectionId = cid;
  }

  const incomingImages = Array.isArray(images)
    ? images
    : image
      ? [image]
      : [];

  const savedPaths = [];
  let noteId = null;

  const txn = db.transaction(() => {
    const info = db
      .prepare(
        `INSERT INTO notes (user_id, title, description, collection_id, image_path, created_at, updated_at)
         VALUES (?, ?, ?, ?, NULL, ?, ?)`
      )
      .run(userId, cleanTitle, cleanDesc, resolvedCollectionId, now, now);
    noteId = Number(info.lastInsertRowid);

    const insImg = db.prepare(
      'INSERT INTO note_images (note_id, image_path, display_order, created_at) VALUES (?, ?, ?, ?)'
    );
    for (let i = 0; i < incomingImages.length; i += 1) {
      const suffix = incomingImages.length === 1 && i === 0 ? '' : `${i + 1}_${Date.now()}`;
      const rel = saveNoteImage(userId, noteId, incomingImages[i], suffix);
      savedPaths.push(rel);
      insImg.run(noteId, rel, i, now);
    }

    if (savedPaths.length > 0) {
      db.prepare('UPDATE notes SET image_path = ? WHERE id = ?').run(savedPaths[0], noteId);
    }
  });

  try {
    txn();
  } catch (err) {
    for (const p of savedPaths) {
      deleteScreenshotFile(p);
    }
    throw err;
  }

  return getNote(userId, noteId);
}

function updateNote(
  userId,
  noteId,
  { title, description, collectionId, imageAction = 'keep', image = null, keptImageIds = null, newImages = null }
) {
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

  const db = getDb();
  const existingImages = db
    .prepare('SELECT id, image_path FROM note_images WHERE note_id = ? ORDER BY display_order ASC, id ASC')
    .all(nid);

  const useMultiApi = Array.isArray(keptImageIds) || Array.isArray(newImages);
  const newlyWrittenFiles = [];
  const filesToDeleteAfterCommit = [];
  let finalPaths = [];

  if (useMultiApi) {
    const keptSet = new Set((keptImageIds || []).map(Number));
    for (const img of existingImages) {
      if (keptSet.has(img.id)) {
        finalPaths.push(img.image_path);
      } else {
        filesToDeleteAfterCommit.push(img.image_path);
      }
    }
    const addList = Array.isArray(newImages) ? newImages : [];
    for (let i = 0; i < addList.length; i += 1) {
      const suffix = `${Date.now()}_${i + 1}`;
      const rel = saveNoteImage(userId, nid, addList[i], suffix);
      newlyWrittenFiles.push(rel);
      finalPaths.push(rel);
    }
  } else {
    const action = image ? 'replace' : imageAction || 'keep';
    if (action === 'remove') {
      for (const img of existingImages) filesToDeleteAfterCommit.push(img.image_path);
      if (existing.imagePath) filesToDeleteAfterCommit.push(existing.imagePath);
      finalPaths = [];
    } else if (action === 'replace') {
      if (!image) {
        throw new Error('Replacement note image data is missing.');
      }
      const rel = saveNoteImage(userId, nid, image);
      newlyWrittenFiles.push(rel);
      for (const img of existingImages) {
        if (img.image_path !== rel) filesToDeleteAfterCommit.push(img.image_path);
      }
      if (existing.imagePath && existing.imagePath !== rel) {
        filesToDeleteAfterCommit.push(existing.imagePath);
      }
      finalPaths = [rel];
    } else {
      finalPaths = existingImages.map((img) => img.image_path);
      if (finalPaths.length === 0 && existing.imagePath) {
        finalPaths = [existing.imagePath];
      }
    }
  }

  const nextImagePath = finalPaths[0] || null;

  let resolvedCollectionId = existing.collectionId;
  if (collectionId !== undefined) {
    if (collectionId === null || collectionId === '') {
      resolvedCollectionId = null;
    } else {
      const cid = Number(collectionId);
      const col = db.prepare('SELECT id FROM collections WHERE id = ? AND user_id = ?').get(cid, userId);
      if (!col) {
        throw new Error('Selected collection not found or access denied.');
      }
      resolvedCollectionId = cid;
    }
  }

  const txn = db.transaction(() => {
    db.prepare(
      'UPDATE notes SET title = ?, description = ?, collection_id = ?, image_path = ?, updated_at = ? WHERE id = ? AND user_id = ?'
    ).run(cleanTitle, cleanDesc, resolvedCollectionId, nextImagePath, now, nid, userId);

    db.prepare('DELETE FROM note_images WHERE note_id = ?').run(nid);
    const insImg = db.prepare(
      'INSERT INTO note_images (note_id, image_path, display_order, created_at) VALUES (?, ?, ?, ?)'
    );
    for (let i = 0; i < finalPaths.length; i += 1) {
      insImg.run(nid, finalPaths[i], i, now);
    }
  });

  try {
    txn();
    for (const f of new Set(filesToDeleteAfterCommit)) {
      if (!finalPaths.includes(f)) {
        deleteScreenshotFile(f);
      }
    }
  } catch (err) {
    for (const f of newlyWrittenFiles) {
      deleteScreenshotFile(f);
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

  const imgRows = db.prepare('SELECT image_path FROM note_images WHERE note_id = ?').all(nid);

  const info = db
    .prepare('DELETE FROM notes WHERE id = ? AND user_id = ?')
    .run(nid, userId);
  if (info.changes === 0) {
    throw new Error('Note not found or access denied.');
  }

  const toDelete = new Set(imgRows.map((r) => r.image_path));
  if (existing.image_path) toDelete.add(existing.image_path);
  for (const p of toDelete) {
    deleteScreenshotFile(p);
  }
  return { deletedId: nid };
}

module.exports = {
  listCollections,
  createCollection,
  deleteCollection,
  listNotes,
  getNote,
  createNote,
  updateNote,
  deleteNote
};
