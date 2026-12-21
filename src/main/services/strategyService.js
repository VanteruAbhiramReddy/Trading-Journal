const { getDb } = require('../db');

function normalizeName(name) {
  return typeof name === 'string' ? name.trim().replace(/\s+/g, ' ') : '';
}

function getMarkets() {
  const db = getDb();
  return db
    .prepare('SELECT id, code, name, display_order AS displayOrder FROM markets ORDER BY display_order ASC')
    .all();
}

function listAssets() {
  const db = getDb();
  return db
    .prepare('SELECT id, name FROM assets ORDER BY LOWER(name) ASC')
    .all();
}

function createAsset(rawName) {
  const name = normalizeName(rawName);
  if (!name) {
    throw new Error('Asset name cannot be empty.');
  }
  if (name.length > 64) {
    throw new Error('Asset name must be 64 characters or fewer.');
  }
  const norm = name.toLowerCase();
  const db = getDb();
  const existing = db.prepare('SELECT id, name FROM assets WHERE name_norm = ?').get(norm);
  if (existing) {
    throw new Error(`Asset "${existing.name}" already exists.`);
  }
  const info = db
    .prepare('INSERT INTO assets (name, name_norm, created_at) VALUES (?, ?, ?)')
    .run(name, norm, new Date().toISOString());
  return { id: Number(info.lastInsertRowid), name };
}

function getOrCreateAssetByName(db, rawName) {
  const name = normalizeName(rawName);
  if (!name) {
    throw new Error('Asset name cannot be empty.');
  }
  const norm = name.toLowerCase();
  const existing = db.prepare('SELECT id, name FROM assets WHERE name_norm = ?').get(norm);
  if (existing) return existing;
  const info = db
    .prepare('INSERT INTO assets (name, name_norm, created_at) VALUES (?, ?, ?)')
    .run(name, norm, new Date().toISOString());
  return { id: Number(info.lastInsertRowid), name };
}

function listTimeframes() {
  const db = getDb();
  return db
    .prepare('SELECT id, name FROM timeframes ORDER BY id ASC')
    .all();
}

function createTimeframe(rawName) {
  const name = normalizeName(rawName);
  if (!name) {
    throw new Error('Timeframe name cannot be empty.');
  }
  if (name.length > 32) {
    throw new Error('Timeframe name must be 32 characters or fewer.');
  }
  const norm = name.toLowerCase();
  const db = getDb();
  const existing = db.prepare('SELECT id, name FROM timeframes WHERE name_norm = ?').get(norm);
  if (existing) {
    throw new Error(`Timeframe "${existing.name}" already exists.`);
  }
  const info = db
    .prepare('INSERT INTO timeframes (name, name_norm, created_at) VALUES (?, ?, ?)')
    .run(name, norm, new Date().toISOString());
  return { id: Number(info.lastInsertRowid), name };
}

function getOrCreateTimeframeByName(db, rawName) {
  const name = normalizeName(rawName);
  if (!name) {
    throw new Error('Timeframe name cannot be empty.');
  }
  const norm = name.toLowerCase();
  const existing = db.prepare('SELECT id, name FROM timeframes WHERE name_norm = ?').get(norm);
  if (existing) return existing;
  const info = db
    .prepare('INSERT INTO timeframes (name, name_norm, created_at) VALUES (?, ?, ?)')
    .run(name, norm, new Date().toISOString());
  return { id: Number(info.lastInsertRowid), name };
}

function hydrateStrategy(db, row) {
  if (!row) return null;

  const assets = db
    .prepare(
      `SELECT a.id, a.name
       FROM strategy_assets sa
       JOIN assets a ON a.id = sa.asset_id
       WHERE sa.strategy_id = ?
       ORDER BY LOWER(a.name) ASC`
    )
    .all(row.id);

  const timeframes = db
    .prepare(
      `SELECT t.id, t.name
       FROM strategy_timeframes st
       JOIN timeframes t ON t.id = st.timeframe_id
       WHERE st.strategy_id = ?
       ORDER BY t.id ASC`
    )
    .all(row.id);

  const allRr = db
    .prepare(
      `SELECT id, reward_multiplier AS rewardMultiplier, is_active AS isActive, display_order AS displayOrder
       FROM strategy_rr
       WHERE strategy_id = ?
       ORDER BY is_active DESC, display_order ASC, reward_multiplier ASC`
    )
    .all(row.id)
    .map((r) => ({
      ...r,
      isActive: Boolean(r.isActive),
      label: `1:${r.rewardMultiplier}`
    }));

  const allRules = db
    .prepare(
      `SELECT id, rule_name AS ruleName, display_order AS displayOrder, is_active AS isActive
       FROM strategy_rules
       WHERE strategy_id = ?
       ORDER BY is_active DESC, display_order ASC, id ASC`
    )
    .all(row.id)
    .map((r) => ({
      ...r,
      isActive: Boolean(r.isActive)
    }));

  const counts = db
    .prepare(
      `SELECT
         COUNT(*) AS total,
         SUM(CASE WHEN phase = 'backtest' THEN 1 ELSE 0 END) AS backtest,
         SUM(CASE WHEN phase = 'forward_test' THEN 1 ELSE 0 END) AS forwardTest,
         SUM(CASE WHEN phase = 'live' THEN 1 ELSE 0 END) AS live
       FROM trades
       WHERE strategy_id = ?`
    )
    .get(row.id);

  const markets = db
    .prepare(
      `SELECT m.id, m.code, m.name
       FROM strategy_markets sm
       JOIN markets m ON m.id = sm.market_id
       WHERE sm.strategy_id = ?
       ORDER BY m.display_order ASC`
    )
    .all(row.id);

  if (markets.length === 0 && row.market_id) {
    markets.push({ id: row.market_id, code: row.market_code, name: row.market_name });
  }

  return {
    id: row.id,
    userId: row.user_id,
    name: row.name,
    description: row.description || '',
    marketId: markets[0]?.id || row.market_id,
    marketCode: markets[0]?.code || row.market_code,
    marketName: markets.map((m) => m.name).join(', ') || row.market_name,
    markets,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    assets,
    timeframes,
    rrTargets: allRr.filter((r) => r.isActive),
    allRrTargets: allRr,
    rules: allRules.filter((r) => r.isActive),
    allRules,
    tradeCounts: {
      total: counts.total || 0,
      backtest: counts.backtest || 0,
      forwardTest: counts.forwardTest || 0,
      live: counts.live || 0
    }
  };
}

function listStrategiesForUser(userId) {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT s.*, m.code AS market_code, m.name AS market_name
       FROM strategies s
       JOIN markets m ON m.id = s.market_id
       WHERE s.user_id = ?
       ORDER BY s.updated_at DESC, s.id DESC`
    )
    .all(userId);
  return rows.map((row) => hydrateStrategy(db, row));
}

function getStrategyDetail(userId, strategyId) {
  const db = getDb();
  const row = db
    .prepare(
      `SELECT s.*, m.code AS market_code, m.name AS market_name
       FROM strategies s
       JOIN markets m ON m.id = s.market_id
       WHERE s.id = ? AND s.user_id = ?`
    )
    .get(Number(strategyId), userId);
  if (!row) {
    throw new Error('Strategy not found or access denied.');
  }
  return hydrateStrategy(db, row);
}

function validateStrategyPayload(db, payload) {
  const name = normalizeName(payload.name);
  if (!name) {
    throw new Error('Strategy name is required.');
  }
  if (name.length > 100) {
    throw new Error('Strategy name must be 100 characters or fewer.');
  }

  const description = typeof payload.description === 'string' ? payload.description.trim() : '';

  const rawMarketIds =
    Array.isArray(payload.marketIds) && payload.marketIds.length > 0
      ? payload.marketIds
      : payload.marketId
        ? [payload.marketId]
        : [];
  const marketIds = [
    ...new Set(rawMarketIds.map((id) => Number(id)).filter((id) => Number.isInteger(id) && id > 0))
  ];
  if (marketIds.length === 0) {
    throw new Error('Select at least one market category.');
  }
  const existingMarketCount = db
    .prepare(`SELECT COUNT(*) AS cnt FROM markets WHERE id IN (${marketIds.map(() => '?').join(',')})`)
    .get(...marketIds).cnt;
  if (existingMarketCount !== marketIds.length) {
    throw new Error('One or more selected markets do not exist.');
  }
  const marketId = marketIds[0];

  const assetIds = Array.isArray(payload.assetIds)
    ? [...new Set(payload.assetIds.map((id) => Number(id)).filter((id) => Number.isInteger(id) && id > 0))]
    : [];
  if (assetIds.length === 0) {
    throw new Error('Select at least one asset for this strategy.');
  }
  const existingAssetCount = db
    .prepare(`SELECT COUNT(*) AS cnt FROM assets WHERE id IN (${assetIds.map(() => '?').join(',')})`)
    .get(...assetIds).cnt;
  if (existingAssetCount !== assetIds.length) {
    throw new Error('One or more selected assets do not exist.');
  }

  const timeframeIds = Array.isArray(payload.timeframeIds)
    ? [...new Set(payload.timeframeIds.map((id) => Number(id)).filter((id) => Number.isInteger(id) && id > 0))]
    : [];
  if (timeframeIds.length === 0) {
    throw new Error('Select at least one timeframe for this strategy.');
  }
  const existingTfCount = db
    .prepare(`SELECT COUNT(*) AS cnt FROM timeframes WHERE id IN (${timeframeIds.map(() => '?').join(',')})`)
    .get(...timeframeIds).cnt;
  if (existingTfCount !== timeframeIds.length) {
    throw new Error('One or more selected timeframes do not exist.');
  }

  const rawRrList = Array.isArray(payload.rrTargets) ? payload.rrTargets : [];
  if (rawRrList.length === 0) {
    throw new Error('Configure at least one Risk-to-Reward target.');
  }
  const seenMultipliers = new Set();
  const rrTargets = [];
  for (let i = 0; i < rawRrList.length; i += 1) {
    const item = rawRrList[i];
    const mult = Number(typeof item === 'object' && item !== null ? item.rewardMultiplier : item);
    if (!Number.isInteger(mult) || mult <= 0 || mult > 1000) {
      throw new Error('Each R:R target reward multiplier must be a positive whole number.');
    }
    if (seenMultipliers.has(mult)) {
      throw new Error(`Duplicate R:R target 1:${mult} is not allowed in a strategy.`);
    }
    seenMultipliers.add(mult);
    rrTargets.push({
      id: typeof item === 'object' && item !== null && item.id ? Number(item.id) : null,
      rewardMultiplier: mult,
      displayOrder: i
    });
  }

  const rawRules = Array.isArray(payload.rules) ? payload.rules : [];
  const rules = [];
  for (let i = 0; i < rawRules.length; i += 1) {
    const item = rawRules[i];
    const ruleName = normalizeName(typeof item === 'object' && item !== null ? item.ruleName : item);
    if (!ruleName) {
      throw new Error('Boolean rule names cannot be empty.');
    }
    if (ruleName.length > 150) {
      throw new Error('Rule name must be 150 characters or fewer.');
    }
    rules.push({
      id: typeof item === 'object' && item !== null && item.id ? Number(item.id) : null,
      ruleName,
      displayOrder: i
    });
  }

  return {
    name,
    description,
    marketId,
    marketIds,
    assetIds,
    timeframeIds,
    rrTargets,
    rules
  };
}

function createStrategy(userId, payload) {
  const db = getDb();
  const valid = validateStrategyPayload(db, payload);
  const now = new Date().toISOString();

  const txn = db.transaction(() => {
    const info = db
      .prepare(
        `INSERT INTO strategies (user_id, name, description, market_id, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?)`
      )
      .run(userId, valid.name, valid.description, valid.marketId, now, now);
    const strategyId = Number(info.lastInsertRowid);

    const insMarket = db.prepare('INSERT INTO strategy_markets (strategy_id, market_id) VALUES (?, ?)');
    for (const mId of valid.marketIds) {
      insMarket.run(strategyId, mId);
    }

    const insAsset = db.prepare('INSERT INTO strategy_assets (strategy_id, asset_id) VALUES (?, ?)');
    for (const assetId of valid.assetIds) {
      insAsset.run(strategyId, assetId);
    }

    const insTf = db.prepare('INSERT INTO strategy_timeframes (strategy_id, timeframe_id) VALUES (?, ?)');
    for (const tfId of valid.timeframeIds) {
      insTf.run(strategyId, tfId);
    }

    const insRr = db.prepare(
      `INSERT INTO strategy_rr (strategy_id, reward_multiplier, is_active, display_order, created_at)
       VALUES (?, ?, 1, ?, ?)`
    );
    for (const rr of valid.rrTargets) {
      insRr.run(strategyId, rr.rewardMultiplier, rr.displayOrder, now);
    }

    const insRule = db.prepare(
      `INSERT INTO strategy_rules (strategy_id, rule_name, display_order, is_active, created_at, updated_at)
       VALUES (?, ?, ?, 1, ?, ?)`
    );
    for (const rule of valid.rules) {
      insRule.run(strategyId, rule.ruleName, rule.displayOrder, now, now);
    }

    return strategyId;
  });

  const strategyId = txn();
  return getStrategyDetail(userId, strategyId);
}

function updateStrategy(userId, strategyId, payload) {
  const db = getDb();
  const sid = Number(strategyId);
  const existing = db
    .prepare('SELECT id FROM strategies WHERE id = ? AND user_id = ?')
    .get(sid, userId);
  if (!existing) {
    throw new Error('Strategy not found or access denied.');
  }

  const valid = validateStrategyPayload(db, payload);
  const now = new Date().toISOString();

  const txn = db.transaction(() => {
    db.prepare(
      `UPDATE strategies
       SET name = ?, description = ?, market_id = ?, updated_at = ?
       WHERE id = ? AND user_id = ?`
    ).run(valid.name, valid.description, valid.marketId, now, sid, userId);

    // Bridge tables: markets, assets and timeframes
    db.prepare('DELETE FROM strategy_markets WHERE strategy_id = ?').run(sid);
    const insMarket = db.prepare('INSERT INTO strategy_markets (strategy_id, market_id) VALUES (?, ?)');
    for (const mId of valid.marketIds) {
      insMarket.run(sid, mId);
    }

    db.prepare('DELETE FROM strategy_assets WHERE strategy_id = ?').run(sid);
    const insAsset = db.prepare('INSERT INTO strategy_assets (strategy_id, asset_id) VALUES (?, ?)');
    for (const assetId of valid.assetIds) {
      insAsset.run(sid, assetId);
    }

    db.prepare('DELETE FROM strategy_timeframes WHERE strategy_id = ?').run(sid);
    const insTf = db.prepare('INSERT INTO strategy_timeframes (strategy_id, timeframe_id) VALUES (?, ?)');
    for (const tfId of valid.timeframeIds) {
      insTf.run(sid, tfId);
    }

    // R:R targets: preserve historical rows referenced by trades
    const currentRrRows = db
      .prepare('SELECT id, reward_multiplier, is_active FROM strategy_rr WHERE strategy_id = ?')
      .all(sid);
    const activeByMultiplier = new Map(
      currentRrRows.filter((r) => r.is_active === 1).map((r) => [r.reward_multiplier, r])
    );
    const archivedByMultiplier = new Map(
      currentRrRows.filter((r) => r.is_active === 0).map((r) => [r.reward_multiplier, r])
    );
    const keptMultipliers = new Set(valid.rrTargets.map((r) => r.rewardMultiplier));

    for (const row of currentRrRows) {
      if (row.is_active === 1 && !keptMultipliers.has(row.reward_multiplier)) {
        const hasRefs = db
          .prepare('SELECT 1 FROM trade_rr_results WHERE strategy_rr_id = ? LIMIT 1')
          .get(row.id);
        if (hasRefs) {
          db.prepare('UPDATE strategy_rr SET is_active = 0 WHERE id = ?').run(row.id);
        } else {
          db.prepare('DELETE FROM strategy_rr WHERE id = ?').run(row.id);
        }
      }
    }

    for (const rr of valid.rrTargets) {
      const activeMatch = activeByMultiplier.get(rr.rewardMultiplier);
      if (activeMatch) {
        db.prepare('UPDATE strategy_rr SET display_order = ? WHERE id = ?').run(
          rr.displayOrder,
          activeMatch.id
        );
      } else {
        const archivedMatch = archivedByMultiplier.get(rr.rewardMultiplier);
        if (archivedMatch) {
          db.prepare('UPDATE strategy_rr SET is_active = 1, display_order = ? WHERE id = ?').run(
            rr.displayOrder,
            archivedMatch.id
          );
        } else {
          db.prepare(
            `INSERT INTO strategy_rr (strategy_id, reward_multiplier, is_active, display_order, created_at)
             VALUES (?, ?, 1, ?, ?)`
          ).run(sid, rr.rewardMultiplier, rr.displayOrder, now);
        }
      }
    }

    // Boolean rules: preserve historical trade evaluations safely
    const currentRules = db
      .prepare('SELECT id, rule_name, is_active FROM strategy_rules WHERE strategy_id = ?')
      .all(sid);
    const activeRuleMap = new Map(currentRules.filter((r) => r.is_active === 1).map((r) => [r.id, r]));
    const keptRuleIds = new Set();

    for (const incoming of valid.rules) {
      if (incoming.id && activeRuleMap.has(incoming.id)) {
        const existingRule = activeRuleMap.get(incoming.id);
        if (existingRule.rule_name === incoming.ruleName) {
          keptRuleIds.add(existingRule.id);
          db.prepare('UPDATE strategy_rules SET display_order = ?, updated_at = ? WHERE id = ?').run(
            incoming.displayOrder,
            now,
            existingRule.id
          );
        } else {
          const hasRefs = db
            .prepare('SELECT 1 FROM trade_rule_results WHERE strategy_rule_id = ? LIMIT 1')
            .get(existingRule.id);
          if (!hasRefs) {
            keptRuleIds.add(existingRule.id);
            db.prepare(
              'UPDATE strategy_rules SET rule_name = ?, display_order = ?, updated_at = ? WHERE id = ?'
            ).run(incoming.ruleName, incoming.displayOrder, now, existingRule.id);
          } else {
            // Archive old rule to preserve historical trade evaluation meaning, create new active rule
            db.prepare('UPDATE strategy_rules SET is_active = 0, updated_at = ? WHERE id = ?').run(
              now,
              existingRule.id
            );
            db.prepare(
              `INSERT INTO strategy_rules (strategy_id, rule_name, display_order, is_active, created_at, updated_at)
               VALUES (?, ?, ?, 1, ?, ?)`
            ).run(sid, incoming.ruleName, incoming.displayOrder, now, now);
          }
        }
      } else {
        db.prepare(
          `INSERT INTO strategy_rules (strategy_id, rule_name, display_order, is_active, created_at, updated_at)
           VALUES (?, ?, ?, 1, ?, ?)`
        ).run(sid, incoming.ruleName, incoming.displayOrder, now, now);
      }
    }

    for (const existingRule of activeRuleMap.values()) {
      if (!keptRuleIds.has(existingRule.id)) {
        // Might already have been archived during rename above
        const currentState = db
          .prepare('SELECT is_active FROM strategy_rules WHERE id = ?')
          .get(existingRule.id);
        if (!currentState || currentState.is_active === 0) continue;

        const hasRefs = db
          .prepare('SELECT 1 FROM trade_rule_results WHERE strategy_rule_id = ? LIMIT 1')
          .get(existingRule.id);
        if (hasRefs) {
          db.prepare('UPDATE strategy_rules SET is_active = 0, updated_at = ? WHERE id = ?').run(
            now,
            existingRule.id
          );
        } else {
          db.prepare('DELETE FROM strategy_rules WHERE id = ?').run(existingRule.id);
        }
      }
    }
  });

  txn();
  return getStrategyDetail(userId, sid);
}

function deleteStrategy(userId, strategyId) {
  const db = getDb();
  const sid = Number(strategyId);
  const existing = db
    .prepare('SELECT id FROM strategies WHERE id = ? AND user_id = ?')
    .get(sid, userId);
  if (!existing) {
    throw new Error('Strategy not found or access denied.');
  }

  // Collect screenshot paths before deleting cascade records
  const screenshots = db
    .prepare('SELECT screenshot_path FROM trades WHERE strategy_id = ? AND user_id = ? AND screenshot_path IS NOT NULL')
    .all(sid, userId)
    .map((r) => r.screenshot_path);

  const txn = db.transaction(() => {
    // Delete trades first (trade_rr_results & trade_rule_results cascade from trades)
    db.prepare('DELETE FROM trades WHERE strategy_id = ? AND user_id = ?').run(sid, userId);
    db.prepare('DELETE FROM strategies WHERE id = ? AND user_id = ?').run(sid, userId);
  });

  txn();
  return { deletedId: sid, screenshotPaths: screenshots };
}

module.exports = {
  normalizeName,
  getMarkets,
  listAssets,
  createAsset,
  getOrCreateAssetByName,
  listTimeframes,
  createTimeframe,
  getOrCreateTimeframeByName,
  listStrategiesForUser,
  getStrategyDetail,
  createStrategy,
  updateStrategy,
  deleteStrategy
};
