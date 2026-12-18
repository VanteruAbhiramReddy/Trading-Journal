const path = require('path');
const fs = require('fs');
const Database = require('better-sqlite3');
const logger = require('./logger');

const CORE_MARKETS = [
  { id: 1, code: 'equities', name: 'Equities / Stock', display_order: 1 },
  { id: 2, code: 'forex', name: 'Forex', display_order: 2 },
  { id: 3, code: 'commodities', name: 'Commodities', display_order: 3 },
  { id: 4, code: 'derivatives', name: 'Derivatives', display_order: 4 },
  { id: 5, code: 'bond_debt', name: 'Bond / Debt', display_order: 5 },
  { id: 6, code: 'money_market', name: 'Money Market', display_order: 6 },
  { id: 7, code: 'cryptocurrency', name: 'Cryptocurrency', display_order: 7 }
];

let dbInstance = null;
let dbFilePath = null;

const MIGRATIONS = [
  {
    version: 1,
    name: 'initial_normalized_schema',
    up: (db) => {
      db.exec(`
        CREATE TABLE IF NOT EXISTS users (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          username TEXT NOT NULL,
          username_norm TEXT NOT NULL UNIQUE,
          password_hash TEXT NOT NULL,
          password_salt TEXT NOT NULL,
          theme TEXT NOT NULL DEFAULT 'light' CHECK (theme IN ('light', 'dark')),
          created_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS markets (
          id INTEGER PRIMARY KEY,
          code TEXT NOT NULL UNIQUE,
          name TEXT NOT NULL UNIQUE,
          display_order INTEGER NOT NULL
        );

        CREATE TABLE IF NOT EXISTS strategies (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          name TEXT NOT NULL,
          description TEXT NOT NULL DEFAULT '',
          market_id INTEGER NOT NULL REFERENCES markets(id),
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS assets (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          name TEXT NOT NULL,
          name_norm TEXT NOT NULL UNIQUE,
          created_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS timeframes (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          name TEXT NOT NULL,
          name_norm TEXT NOT NULL UNIQUE,
          created_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS strategy_assets (
          strategy_id INTEGER NOT NULL REFERENCES strategies(id) ON DELETE CASCADE,
          asset_id INTEGER NOT NULL REFERENCES assets(id) ON DELETE RESTRICT,
          PRIMARY KEY (strategy_id, asset_id)
        );

        CREATE TABLE IF NOT EXISTS strategy_timeframes (
          strategy_id INTEGER NOT NULL REFERENCES strategies(id) ON DELETE CASCADE,
          timeframe_id INTEGER NOT NULL REFERENCES timeframes(id) ON DELETE RESTRICT,
          PRIMARY KEY (strategy_id, timeframe_id)
        );

        CREATE TABLE IF NOT EXISTS strategy_rr (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          strategy_id INTEGER NOT NULL REFERENCES strategies(id) ON DELETE CASCADE,
          reward_multiplier INTEGER NOT NULL CHECK (reward_multiplier > 0),
          is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
          display_order INTEGER NOT NULL DEFAULT 0,
          created_at TEXT NOT NULL
        );

        CREATE UNIQUE INDEX IF NOT EXISTS idx_strategy_rr_active_unique
          ON strategy_rr(strategy_id, reward_multiplier)
          WHERE is_active = 1;

        CREATE TABLE IF NOT EXISTS strategy_rules (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          strategy_id INTEGER NOT NULL REFERENCES strategies(id) ON DELETE CASCADE,
          rule_name TEXT NOT NULL,
          display_order INTEGER NOT NULL DEFAULT 0,
          is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS user_trade_counters (
          user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
          last_number INTEGER NOT NULL DEFAULT 0
        );

        CREATE TABLE IF NOT EXISTS trades (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          strategy_id INTEGER NOT NULL REFERENCES strategies(id) ON DELETE CASCADE,
          trade_code TEXT NOT NULL,
          trade_date TEXT NOT NULL,
          trade_time TEXT NOT NULL,
          trade_day TEXT NOT NULL CHECK (trade_day IN ('Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday')),
          asset_id INTEGER NOT NULL REFERENCES assets(id) ON DELETE RESTRICT,
          timeframe_id INTEGER NOT NULL REFERENCES timeframes(id) ON DELETE RESTRICT,
          direction TEXT NOT NULL CHECK (direction IN ('Long', 'Short')),
          phase TEXT NOT NULL CHECK (phase IN ('backtest', 'forward_test', 'live')),
          chart_visibility TEXT CHECK (
            (phase = 'backtest' AND chart_visibility IN ('unseen', 'seen')) OR
            (phase != 'backtest' AND chart_visibility IS NULL)
          ),
          screenshot_path TEXT,
          personal_notes TEXT NOT NULL DEFAULT '',
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          UNIQUE(user_id, trade_code)
        );

        CREATE TABLE IF NOT EXISTS trade_rr_results (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          trade_id INTEGER NOT NULL REFERENCES trades(id) ON DELETE CASCADE,
          strategy_rr_id INTEGER NOT NULL REFERENCES strategy_rr(id) ON DELETE RESTRICT,
          result TEXT NOT NULL CHECK (result IN ('Win', 'Loss', 'Pending')),
          UNIQUE(trade_id, strategy_rr_id)
        );

        CREATE TABLE IF NOT EXISTS trade_rule_results (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          trade_id INTEGER NOT NULL REFERENCES trades(id) ON DELETE CASCADE,
          strategy_rule_id INTEGER NOT NULL REFERENCES strategy_rules(id) ON DELETE RESTRICT,
          evaluation TEXT NOT NULL CHECK (evaluation IN ('Yes', 'No')),
          UNIQUE(trade_id, strategy_rule_id)
        );

        CREATE TABLE IF NOT EXISTS notes (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          title TEXT NOT NULL,
          description TEXT NOT NULL DEFAULT '',
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS app_settings (
          key TEXT PRIMARY KEY,
          value TEXT NOT NULL
        );

        CREATE INDEX IF NOT EXISTS idx_strategies_user_id ON strategies(user_id);
        CREATE INDEX IF NOT EXISTS idx_strategy_rr_strategy ON strategy_rr(strategy_id, is_active);
        CREATE INDEX IF NOT EXISTS idx_strategy_rules_strategy ON strategy_rules(strategy_id, is_active, display_order);
        CREATE INDEX IF NOT EXISTS idx_trades_user_strategy_phase ON trades(user_id, strategy_id, phase);
        CREATE INDEX IF NOT EXISTS idx_trades_chrono ON trades(strategy_id, trade_date, trade_time, id);
        CREATE INDEX IF NOT EXISTS idx_trades_asset ON trades(asset_id);
        CREATE INDEX IF NOT EXISTS idx_trades_timeframe ON trades(timeframe_id);
        CREATE INDEX IF NOT EXISTS idx_trades_direction ON trades(direction);
        CREATE INDEX IF NOT EXISTS idx_trade_rr_results_trade ON trade_rr_results(trade_id);
        CREATE INDEX IF NOT EXISTS idx_trade_rule_results_trade ON trade_rule_results(trade_id);
        CREATE INDEX IF NOT EXISTS idx_notes_user_updated ON notes(user_id, updated_at DESC);
      `);

      const insertMarket = db.prepare(
        'INSERT OR IGNORE INTO markets (id, code, name, display_order) VALUES (?, ?, ?, ?)'
      );
      for (const m of CORE_MARKETS) {
        insertMarket.run(m.id, m.code, m.name, m.display_order);
      }

      db.prepare('INSERT OR IGNORE INTO app_settings (key, value) VALUES (?, ?)').run(
        'backup_retention_count',
        '10'
      );
      db.prepare('INSERT OR IGNORE INTO app_settings (key, value) VALUES (?, ?)').run(
        'last_theme',
        'light'
      );
    }
  },
  {
    version: 2,
    name: 'add_notes_image_path',
    up: (db) => {
      const cols = db.pragma('table_info(notes)');
      const hasImagePath = cols.some((c) => c.name === 'image_path');
      if (!hasImagePath) {
        db.exec('ALTER TABLE notes ADD COLUMN image_path TEXT;');
      }
    }
  }
];

function applyPragmas(db) {
  db.pragma('foreign_keys = ON');
  db.pragma('journal_mode = WAL');
  db.pragma('synchronous = NORMAL');
  db.pragma('busy_timeout = 5000');
}

function runMigrations(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      applied_at TEXT NOT NULL
    );
  `);

  const appliedRows = db.prepare('SELECT version FROM schema_migrations').all();
  const applied = new Set(appliedRows.map((r) => r.version));

  for (const migration of MIGRATIONS) {
    if (!applied.has(migration.version)) {
      const txn = db.transaction(() => {
        migration.up(db);
        db.prepare(
          'INSERT INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)'
        ).run(migration.version, migration.name, new Date().toISOString());
      });
      txn();
      logger.info(`Applied database migration v${migration.version}: ${migration.name}`);
    }
  }
}

function checkIntegrity(db) {
  const rows = db.pragma('integrity_check');
  const first = rows && rows[0] ? rows[0].integrity_check : 'unknown';
  return {
    ok: first === 'ok',
    result: first,
    details: rows
  };
}

function initDatabase(dbPath) {
  if (dbInstance) {
    return dbInstance;
  }

  fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  dbFilePath = dbPath;

  const db = new Database(dbPath);
  applyPragmas(db);
  runMigrations(db);

  const integrity = checkIntegrity(db);
  if (!integrity.ok) {
    logger.error('SQLite integrity check failed on startup', integrity);
    throw new Error(`Database integrity check failed: ${integrity.result}`);
  }

  dbInstance = db;
  logger.info('SQLite database initialized', { dbPath });
  return dbInstance;
}

function getDb() {
  if (!dbInstance) {
    throw new Error('Database has not been initialized');
  }
  return dbInstance;
}

function getDbPath() {
  return dbFilePath;
}

function closeDatabase() {
  if (dbInstance) {
    try {
      dbInstance.pragma('wal_checkpoint(TRUNCATE)');
      dbInstance.close();
      logger.info('SQLite database closed cleanly');
    } catch (err) {
      logger.error('Error closing SQLite database', { error: err.message });
    } finally {
      dbInstance = null;
    }
  }
}

function reopenDatabase() {
  if (!dbFilePath) {
    throw new Error('No database path configured');
  }
  closeDatabase();
  return initDatabase(dbFilePath);
}

module.exports = {
  CORE_MARKETS,
  initDatabase,
  getDb,
  getDbPath,
  closeDatabase,
  reopenDatabase,
  checkIntegrity
};
