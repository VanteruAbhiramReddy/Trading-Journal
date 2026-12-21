const { getDb } = require('../db');
const {
  saveTradeScreenshot,
  deleteScreenshotFile,
  screenshotExists
} = require('./screenshotService');

const VALID_PHASES = new Set(['backtest', 'forward_test', 'live']);
const VALID_DIRECTIONS = new Set(['Long', 'Short']);
const VALID_DAYS = [
  'Sunday',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday'
];
const VALID_DAYS_SET = new Set(VALID_DAYS);
const VALID_RR_RESULTS = new Set(['Win', 'Loss', 'Pending']);
const VALID_RULE_EVALS = new Set(['Yes', 'No']);
const VALID_CHART_VISIBILITY = new Set(['unseen', 'seen']);

function getLocalTodayIso() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function getMinAllowedDateIso() {
  const now = new Date();
  const y = now.getFullYear() - 50;
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function validateDateString(dateStr) {
  if (typeof dateStr !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
    throw new Error('Trade date must be in YYYY-MM-DD format.');
  }
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  if (dt.getFullYear() !== y || dt.getMonth() !== m - 1 || dt.getDate() !== d) {
    throw new Error('Selected trade date is not a valid calendar date.');
  }
  const today = getLocalTodayIso();
  const minDate = getMinAllowedDateIso();
  if (dateStr > today) {
    throw new Error('Trade date cannot be in the future.');
  }
  if (dateStr < minDate) {
    throw new Error('Trade date cannot be older than 50 years.');
  }
  return dateStr;
}

function normalizeControlledTime(payload) {
  // Accepts either { hour12, minute, period } or { tradeTime: 'HH:MM' }
  if (
    payload.timeHour !== undefined &&
    payload.timeMinute !== undefined &&
    payload.timePeriod !== undefined
  ) {
    const h12 = Number(payload.timeHour);
    const min = Number(payload.timeMinute);
    const period = String(payload.timePeriod).toUpperCase();
    if (!Number.isInteger(h12) || h12 < 1 || h12 > 12) {
      throw new Error('Hour must be between 1 and 12.');
    }
    if (!Number.isInteger(min) || min < 0 || min > 59) {
      throw new Error('Minute must be between 00 and 59.');
    }
    if (period !== 'AM' && period !== 'PM') {
      throw new Error('Time period must be AM or PM.');
    }
    let h24 = h12 % 12;
    if (period === 'PM') h24 += 12;
    return `${String(h24).padStart(2, '0')}:${String(min).padStart(2, '0')}`;
  }

  if (typeof payload.tradeTime === 'string' && /^\d{2}:\d{2}$/.test(payload.tradeTime)) {
    const [h, m] = payload.tradeTime.split(':').map(Number);
    if (h >= 0 && h <= 23 && m >= 0 && m <= 59) {
      return payload.tradeTime;
    }
  }
  throw new Error('A valid controlled trade time (Hours, Minutes, AM/PM) is required.');
}

function formatTime12h(time24) {
  if (!time24 || !/^\d{2}:\d{2}$/.test(time24)) return time24 || '';
  const [hStr, mStr] = time24.split(':');
  let h = parseInt(hStr, 10);
  const period = h >= 12 ? 'PM' : 'AM';
  h = h % 12;
  if (h === 0) h = 12;
  return `${String(h).padStart(2, '0')}:${mStr} ${period}`;
}

function formatTradeCode(num) {
  const padded = String(num).padStart(4, '0');
  return `T-${padded}`;
}

function allocateNextTradeCode(db, userId) {
  db.prepare('INSERT OR IGNORE INTO user_trade_counters (user_id, last_number) VALUES (?, 0)').run(userId);
  const row = db.prepare('SELECT last_number FROM user_trade_counters WHERE user_id = ?').get(userId);
  let nextNum = (row ? row.last_number : 0) + 1;

  // Ensure uniqueness even if imports/restores bumped existing trade codes
  while (
    db
      .prepare('SELECT 1 FROM trades WHERE user_id = ? AND trade_code = ?')
      .get(userId, formatTradeCode(nextNum))
  ) {
    nextNum += 1;
  }

  db.prepare('UPDATE user_trade_counters SET last_number = ? WHERE user_id = ?').run(nextNum, userId);
  return formatTradeCode(nextNum);
}

function hydrateTrades(db, tradeRows) {
  if (!tradeRows || tradeRows.length === 0) return [];
  const tradeIds = tradeRows.map((t) => t.id);
  const placeholders = tradeIds.map(() => '?').join(',');

  const rrRows = db
    .prepare(
      `SELECT tr.trade_id AS tradeId, tr.strategy_rr_id AS strategyRrId, tr.result,
              tr.risk_amount AS riskAmount, tr.pnl_amount AS pnlAmount,
              sr.reward_multiplier AS rewardMultiplier, sr.is_active AS isActive
       FROM trade_rr_results tr
       JOIN strategy_rr sr ON sr.id = tr.strategy_rr_id
       WHERE tr.trade_id IN (${placeholders})
       ORDER BY sr.display_order ASC, sr.reward_multiplier ASC`
    )
    .all(...tradeIds);

  const ruleRows = db
    .prepare(
      `SELECT trr.trade_id AS tradeId, trr.strategy_rule_id AS strategyRuleId, trr.evaluation,
              sr.rule_name AS ruleName, sr.is_active AS isActive
       FROM trade_rule_results trr
       JOIN strategy_rules sr ON sr.id = trr.strategy_rule_id
       WHERE trr.trade_id IN (${placeholders})
       ORDER BY sr.display_order ASC, sr.id ASC`
    )
    .all(...tradeIds);

  const rrByTrade = new Map();
  for (const r of rrRows) {
    if (!rrByTrade.has(r.tradeId)) rrByTrade.set(r.tradeId, []);
    rrByTrade.get(r.tradeId).push({
      strategyRrId: r.strategyRrId,
      rewardMultiplier: r.rewardMultiplier,
      label: `1:${r.rewardMultiplier}`,
      result: r.result,
      riskAmount: r.riskAmount !== undefined && r.riskAmount !== null ? r.riskAmount : null,
      pnlAmount: r.pnlAmount !== undefined && r.pnlAmount !== null ? r.pnlAmount : null,
      isActive: Boolean(r.isActive)
    });
  }

  const rulesByTrade = new Map();
  for (const r of ruleRows) {
    if (!rulesByTrade.has(r.tradeId)) rulesByTrade.set(r.tradeId, []);
    rulesByTrade.get(r.tradeId).push({
      strategyRuleId: r.strategyRuleId,
      ruleName: r.ruleName,
      evaluation: r.evaluation,
      isActive: Boolean(r.isActive)
    });
  }

  const imgRows = db
    .prepare(
      `SELECT id, trade_id AS tradeId, image_path AS imagePath, display_order AS displayOrder
       FROM trade_images
       WHERE trade_id IN (${placeholders})
       ORDER BY display_order ASC, id ASC`
    )
    .all(...tradeIds);

  const imagesByTrade = new Map();
  for (const img of imgRows) {
    if (!imagesByTrade.has(img.tradeId)) imagesByTrade.set(img.tradeId, []);
    imagesByTrade.get(img.tradeId).push({
      id: img.id,
      imagePath: img.imagePath,
      imageExists: screenshotExists(img.imagePath),
      displayOrder: img.displayOrder
    });
  }

  return tradeRows.map((row) => {
    const imgs = imagesByTrade.get(row.id) || [];
    const primaryPath = imgs.length > 0 ? imgs[0].imagePath : row.screenshot_path;
    return {
      id: row.id,
      userId: row.user_id,
      strategyId: row.strategy_id,
      strategyName: row.strategy_name,
      tradeCode: row.trade_code,
      tradeDate: row.trade_date,
      tradeTime: row.trade_time,
      tradeTimeDisplay: formatTime12h(row.trade_time),
      tradeDay: row.trade_day,
      assetId: row.asset_id,
      assetName: row.asset_name,
      timeframeId: row.timeframe_id,
      timeframeName: row.timeframe_name,
      direction: row.direction,
      phase: row.phase,
      chartVisibility: row.chart_visibility,
      marketId: row.market_id !== undefined && row.market_id !== null ? row.market_id : null,
      marketName: row.market_name || null,
      sessionId: row.session_id !== undefined && row.session_id !== null ? row.session_id : null,
      sessionName: row.session_name || null,
      riskAmount: row.risk_amount !== undefined && row.risk_amount !== null ? row.risk_amount : null,
      rrRatio: row.rr_ratio !== undefined && row.rr_ratio !== null ? row.rr_ratio : null,
      pnlAmount: row.pnl_amount !== undefined && row.pnl_amount !== null ? row.pnl_amount : null,
      pnlPerR: row.pnl_per_r !== undefined && row.pnl_per_r !== null ? row.pnl_per_r : null,
      screenshotPath: primaryPath,
      screenshotExists: primaryPath ? screenshotExists(primaryPath) : false,
      images: imgs,
      personalNotes: row.personal_notes || '',
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      rrResults: rrByTrade.get(row.id) || [],
      ruleResults: rulesByTrade.get(row.id) || []
    };
  });
}

function getTradeById(userId, tradeId) {
  const db = getDb();
  const row = db
    .prepare(
      `SELECT t.*, s.name AS strategy_name, a.name AS asset_name, tf.name AS timeframe_name,
              m.name AS market_name, sess.name AS session_name
       FROM trades t
       JOIN strategies s ON s.id = t.strategy_id
       JOIN assets a ON a.id = t.asset_id
       JOIN timeframes tf ON tf.id = t.timeframe_id
       LEFT JOIN markets m ON m.id = t.market_id
       LEFT JOIN sessions sess ON sess.id = t.session_id
       WHERE t.id = ? AND t.user_id = ?`
    )
    .get(Number(tradeId), userId);

  if (!row) {
    throw new Error('Trade not found or access denied.');
  }
  return hydrateTrades(db, [row])[0];
}

function validateTradePayload(db, userId, payload, existingTrade = null) {
  const strategyId = Number(payload.strategyId);
  const strategy = db
    .prepare('SELECT id, user_id FROM strategies WHERE id = ? AND user_id = ?')
    .get(strategyId, userId);
  if (!strategy) {
    throw new Error('Selected strategy not found or access denied.');
  }

  const phase = String(payload.phase || '');
  if (!VALID_PHASES.has(phase)) {
    throw new Error('Invalid trade phase.');
  }

  let chartVisibility = null;
  if (phase === 'backtest') {
    const vis = String(payload.chartVisibility || '');
    if (!VALID_CHART_VISIBILITY.has(vis)) {
      throw new Error('Chart visibility (Unseen or Seen Historical Chart) is required for backtest trades.');
    }
    chartVisibility = vis;
  }

  const tradeDate = validateDateString(payload.tradeDate);
  const tradeTime = normalizeControlledTime(payload);

  const [ty, tm, td] = tradeDate.split('-').map(Number);
  const tradeDay = VALID_DAYS[new Date(ty, tm - 1, td).getDay()];

  const assetId = Number(payload.assetId);
  const allowedAsset = db
    .prepare('SELECT 1 FROM strategy_assets WHERE strategy_id = ? AND asset_id = ?')
    .get(strategyId, assetId);
  const keepingLegacyAsset =
    existingTrade && existingTrade.strategy_id === strategyId && existingTrade.asset_id === assetId;
  if (!allowedAsset && !keepingLegacyAsset) {
    throw new Error('Selected asset is not configured on this strategy.');
  }

  const timeframeId = Number(payload.timeframeId);
  const allowedTf = db
    .prepare('SELECT 1 FROM strategy_timeframes WHERE strategy_id = ? AND timeframe_id = ?')
    .get(strategyId, timeframeId);
  const keepingLegacyTf =
    existingTrade && existingTrade.strategy_id === strategyId && existingTrade.timeframe_id === timeframeId;
  if (!allowedTf && !keepingLegacyTf) {
    throw new Error('Selected timeframe is not configured on this strategy.');
  }

  const direction = String(payload.direction || '');
  if (!VALID_DIRECTIONS.has(direction)) {
    throw new Error('Direction must be Long or Short.');
  }

  // Validate R:R results against strategy's active R:R targets
  const activeRrRows = db
    .prepare('SELECT id, reward_multiplier FROM strategy_rr WHERE strategy_id = ? AND is_active = 1')
    .all(strategyId);
  const activeRrIds = new Set(activeRrRows.map((r) => r.id));

  const incomingRrMap = new Map();
  const incomingRrMetaMap = new Map();
  if (Array.isArray(payload.rrResults)) {
    for (const item of payload.rrResults) {
      const rrId = Number(item.strategyRrId);
      const res = String(item.result || '');
      if (!VALID_RR_RESULTS.has(res)) {
        throw new Error('Invalid R:R result value. Must be Win, Loss, or Pending.');
      }
      const riskVal =
        item.riskAmount !== undefined && item.riskAmount !== null && item.riskAmount !== ''
          ? Number(item.riskAmount)
          : null;
      const pnlVal =
        item.pnlAmount !== undefined && item.pnlAmount !== null && item.pnlAmount !== ''
          ? Number(item.pnlAmount)
          : null;
      incomingRrMap.set(rrId, res);
      incomingRrMetaMap.set(rrId, {
        riskAmount: Number.isFinite(riskVal) ? riskVal : null,
        pnlAmount: Number.isFinite(pnlVal) ? pnlVal : null
      });
    }
  }
  for (const activeId of activeRrIds) {
    if (!incomingRrMap.has(activeId)) {
      throw new Error('All configured R:R targets must have a selected result.');
    }
  }

  // If 1:n is a Win, all preceding targets (1:k where k < n) must also be Win
  let maxWinMultiplier = 0;
  for (const rr of activeRrRows) {
    if (incomingRrMap.get(rr.id) === 'Win' && rr.reward_multiplier > maxWinMultiplier) {
      maxWinMultiplier = rr.reward_multiplier;
    }
  }
  if (maxWinMultiplier > 0) {
    for (const rr of activeRrRows) {
      if (rr.reward_multiplier < maxWinMultiplier) {
        incomingRrMap.set(rr.id, 'Win');
      }
    }
  }

  // Validate Boolean rule evaluations against strategy's active rules
  const activeRules = db
    .prepare('SELECT id, rule_name FROM strategy_rules WHERE strategy_id = ? AND is_active = 1')
    .all(strategyId);
  const activeRuleIds = new Set(activeRules.map((r) => r.id));

  const incomingRuleMap = new Map();
  if (Array.isArray(payload.ruleResults)) {
    for (const item of payload.ruleResults) {
      const ruleId = Number(item.strategyRuleId);
      const evalVal = String(item.evaluation || '');
      if (!VALID_RULE_EVALS.has(evalVal)) {
        throw new Error('Boolean rule evaluation must be Yes or No.');
      }
      incomingRuleMap.set(ruleId, evalVal);
    }
  }
  for (const activeRuleId of activeRuleIds) {
    if (!incomingRuleMap.has(activeRuleId)) {
      throw new Error('All active strategy Boolean rules must be evaluated as Yes or No.');
    }
  }

  const personalNotes = typeof payload.personalNotes === 'string' ? payload.personalNotes : '';

  let marketId = null;
  if (payload.marketId !== undefined && payload.marketId !== null && payload.marketId !== '') {
    const mid = Number(payload.marketId);
    const mRow = db.prepare('SELECT id FROM markets WHERE id = ?').get(mid);
    if (!mRow) {
      throw new Error('Selected market does not exist.');
    }
    marketId = mid;
  }

  let sessionId = null;
  if (payload.sessionId !== undefined && payload.sessionId !== null && payload.sessionId !== '') {
    const sessId = Number(payload.sessionId);
    const sessRow = db.prepare('SELECT id, market_id FROM sessions WHERE id = ?').get(sessId);
    if (!sessRow) {
      throw new Error('Selected session does not exist.');
    }
    if (marketId !== null && sessRow.market_id !== marketId) {
      throw new Error('Selected session does not belong to the chosen market.');
    }
    sessionId = sessId;
    if (marketId === null) {
      marketId = sessRow.market_id;
    }
  }

  const parseOptNum = (val, label) => {
    if (val === undefined || val === null || val === '') return null;
    const n = Number(val);
    if (!Number.isFinite(n)) {
      throw new Error(`${label} must be a valid number.`);
    }
    return n;
  };

  const riskAmount = parseOptNum(payload.riskAmount, 'Risk amount');
  if (riskAmount !== null && riskAmount < 0) {
    throw new Error('Risk amount cannot be negative.');
  }
  const rrRatio = parseOptNum(payload.rrRatio, 'Realized R:R ratio');
  let pnlAmount = parseOptNum(payload.pnlAmount, 'P/L amount');
  if (pnlAmount === null && riskAmount !== null && rrRatio !== null) {
    pnlAmount = Math.round((riskAmount * rrRatio + Number.EPSILON) * 100) / 100;
  }

  let pnlPerR = parseOptNum(payload.pnlPerR, 'P/L per R');
  if (pnlPerR === null) {
    if (riskAmount !== null && riskAmount > 0 && pnlAmount !== null) {
      pnlPerR = Math.round((pnlAmount / riskAmount + Number.EPSILON) * 100) / 100;
    } else if (rrRatio !== null) {
      pnlPerR = rrRatio;
    }
  }

  return {
    strategyId,
    phase,
    chartVisibility,
    tradeDate,
    tradeTime,
    tradeDay,
    assetId,
    timeframeId,
    direction,
    marketId,
    sessionId,
    riskAmount,
    rrRatio,
    pnlAmount,
    pnlPerR,
    incomingRrMap,
    incomingRrMetaMap,
    activeRrIds,
    incomingRuleMap,
    activeRuleIds,
    personalNotes
  };
}

function createTrade(userId, payload) {
  const db = getDb();
  const valid = validateTradePayload(db, userId, payload, null);
  const now = new Date().toISOString();

  const incomingImages = Array.isArray(payload.screenshots)
    ? payload.screenshots
    : payload.screenshot
      ? [payload.screenshot]
      : [];

  const savedPaths = [];
  let tradeId = null;

  const txn = db.transaction(() => {
    const tradeCode = allocateNextTradeCode(db, userId);

    for (let i = 0; i < incomingImages.length; i += 1) {
      const suffix = incomingImages.length === 1 && i === 0 ? '' : `${i + 1}_${Date.now()}`;
      const rel = saveTradeScreenshot(userId, tradeCode, incomingImages[i], suffix);
      savedPaths.push(rel);
    }

    const primaryPath = savedPaths[0] || null;

    const info = db
      .prepare(
        `INSERT INTO trades (
           user_id, strategy_id, trade_code, trade_date, trade_time, trade_day,
           asset_id, timeframe_id, direction, phase, chart_visibility,
           market_id, session_id, risk_amount, rr_ratio, pnl_amount, pnl_per_r,
           screenshot_path, personal_notes, created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        userId,
        valid.strategyId,
        tradeCode,
        valid.tradeDate,
        valid.tradeTime,
        valid.tradeDay,
        valid.assetId,
        valid.timeframeId,
        valid.direction,
        valid.phase,
        valid.chartVisibility,
        valid.marketId,
        valid.sessionId,
        valid.riskAmount,
        valid.rrRatio,
        valid.pnlAmount,
        valid.pnlPerR,
        primaryPath,
        valid.personalNotes,
        now,
        now
      );

    tradeId = Number(info.lastInsertRowid);

    const insImg = db.prepare(
      'INSERT INTO trade_images (trade_id, image_path, display_order, created_at) VALUES (?, ?, ?, ?)'
    );
    for (let i = 0; i < savedPaths.length; i += 1) {
      insImg.run(tradeId, savedPaths[i], i, now);
    }

    const insRr = db.prepare(
      'INSERT INTO trade_rr_results (trade_id, strategy_rr_id, result, risk_amount, pnl_amount) VALUES (?, ?, ?, ?, ?)'
    );
    for (const rrId of valid.activeRrIds) {
      const meta = valid.incomingRrMetaMap.get(rrId) || { riskAmount: null, pnlAmount: null };
      insRr.run(tradeId, rrId, valid.incomingRrMap.get(rrId), meta.riskAmount, meta.pnlAmount);
    }

    const insRule = db.prepare(
      'INSERT INTO trade_rule_results (trade_id, strategy_rule_id, evaluation) VALUES (?, ?, ?)'
    );
    for (const ruleId of valid.activeRuleIds) {
      insRule.run(tradeId, ruleId, valid.incomingRuleMap.get(ruleId));
    }
  });

  try {
    txn.immediate();
  } catch (err) {
    for (const p of savedPaths) {
      deleteScreenshotFile(p);
    }
    throw err;
  }

  return getTradeById(userId, tradeId);
}

function updateTrade(userId, tradeId, payload) {
  const db = getDb();
  const tid = Number(tradeId);
  const existing = db.prepare('SELECT * FROM trades WHERE id = ? AND user_id = ?').get(tid, userId);
  if (!existing) {
    throw new Error('Trade not found or access denied.');
  }

  const valid = validateTradePayload(db, userId, payload, existing);
  const now = new Date().toISOString();

  const existingImages = db
    .prepare('SELECT id, image_path FROM trade_images WHERE trade_id = ? ORDER BY display_order ASC, id ASC')
    .all(tid);

  const useMultiApi = Array.isArray(payload.keptImageIds) || Array.isArray(payload.newScreenshots);
  const newlyWrittenFiles = [];
  const filesToDeleteAfterCommit = [];
  let finalPaths = [];

  if (useMultiApi) {
    const keptSet = new Set((payload.keptImageIds || []).map(Number));
    for (const img of existingImages) {
      if (keptSet.has(img.id)) {
        finalPaths.push(img.image_path);
      } else {
        filesToDeleteAfterCommit.push(img.image_path);
      }
    }
    const newList = Array.isArray(payload.newScreenshots) ? payload.newScreenshots : [];
    for (let i = 0; i < newList.length; i += 1) {
      const suffix = `${Date.now()}_${i + 1}`;
      const rel = saveTradeScreenshot(userId, existing.trade_code, newList[i], suffix);
      newlyWrittenFiles.push(rel);
      finalPaths.push(rel);
    }
  } else {
    const screenshotAction = payload.screenshotAction || (payload.screenshot ? 'replace' : 'keep');
    if (screenshotAction === 'remove') {
      for (const img of existingImages) {
        filesToDeleteAfterCommit.push(img.image_path);
      }
      if (existing.screenshot_path) filesToDeleteAfterCommit.push(existing.screenshot_path);
      finalPaths = [];
    } else if (screenshotAction === 'replace') {
      if (!payload.screenshot) {
        throw new Error('Replacement screenshot data is missing.');
      }
      const rel = saveTradeScreenshot(userId, existing.trade_code, payload.screenshot);
      newlyWrittenFiles.push(rel);
      for (const img of existingImages) {
        if (img.image_path !== rel) filesToDeleteAfterCommit.push(img.image_path);
      }
      if (existing.screenshot_path && existing.screenshot_path !== rel) {
        filesToDeleteAfterCommit.push(existing.screenshot_path);
      }
      finalPaths = [rel];
    } else {
      finalPaths = existingImages.map((img) => img.image_path);
      if (finalPaths.length === 0 && existing.screenshot_path) {
        finalPaths = [existing.screenshot_path];
      }
    }
  }

  const nextScreenshotPath = finalPaths[0] || null;

  const txn = db.transaction(() => {
    db.prepare(
      `UPDATE trades SET
         strategy_id = ?, trade_date = ?, trade_time = ?, trade_day = ?,
         asset_id = ?, timeframe_id = ?, direction = ?, phase = ?,
         chart_visibility = ?, market_id = ?, session_id = ?,
         risk_amount = ?, rr_ratio = ?, pnl_amount = ?, pnl_per_r = ?,
         screenshot_path = ?, personal_notes = ?, updated_at = ?
       WHERE id = ? AND user_id = ?`
    ).run(
      valid.strategyId,
      valid.tradeDate,
      valid.tradeTime,
      valid.tradeDay,
      valid.assetId,
      valid.timeframeId,
      valid.direction,
      valid.phase,
      valid.chartVisibility,
      valid.marketId,
      valid.sessionId,
      valid.riskAmount,
      valid.rrRatio,
      valid.pnlAmount,
      valid.pnlPerR,
      nextScreenshotPath,
      valid.personalNotes,
      now,
      tid,
      userId
    );

    db.prepare('DELETE FROM trade_images WHERE trade_id = ?').run(tid);
    const insImg = db.prepare(
      'INSERT INTO trade_images (trade_id, image_path, display_order, created_at) VALUES (?, ?, ?, ?)'
    );
    for (let i = 0; i < finalPaths.length; i += 1) {
      insImg.run(tid, finalPaths[i], i, now);
    }

    if (existing.strategy_id !== valid.strategyId) {
      db.prepare('DELETE FROM trade_rr_results WHERE trade_id = ?').run(tid);
      db.prepare('DELETE FROM trade_rule_results WHERE trade_id = ?').run(tid);
    }

    const upsertRr = db.prepare(
      `INSERT INTO trade_rr_results (trade_id, strategy_rr_id, result, risk_amount, pnl_amount)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(trade_id, strategy_rr_id) DO UPDATE SET
         result = excluded.result,
         risk_amount = excluded.risk_amount,
         pnl_amount = excluded.pnl_amount`
    );
    for (const [rrId, res] of valid.incomingRrMap.entries()) {
      const belongsToStrategy = db
        .prepare('SELECT 1 FROM strategy_rr WHERE id = ? AND strategy_id = ?')
        .get(rrId, valid.strategyId);
      if (belongsToStrategy) {
        const meta = valid.incomingRrMetaMap.get(rrId) || { riskAmount: null, pnlAmount: null };
        upsertRr.run(tid, rrId, res, meta.riskAmount, meta.pnlAmount);
      }
    }

    const upsertRule = db.prepare(
      `INSERT INTO trade_rule_results (trade_id, strategy_rule_id, evaluation)
       VALUES (?, ?, ?)
       ON CONFLICT(trade_id, strategy_rule_id) DO UPDATE SET evaluation = excluded.evaluation`
    );
    for (const [ruleId, evalVal] of valid.incomingRuleMap.entries()) {
      const belongsToStrategy = db
        .prepare('SELECT 1 FROM strategy_rules WHERE id = ? AND strategy_id = ?')
        .get(ruleId, valid.strategyId);
      if (belongsToStrategy) {
        upsertRule.run(tid, ruleId, evalVal);
      }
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

  return getTradeById(userId, tid);
}

function deleteTrade(userId, tradeId) {
  const db = getDb();
  const tid = Number(tradeId);
  const existing = db
    .prepare('SELECT id, screenshot_path FROM trades WHERE id = ? AND user_id = ?')
    .get(tid, userId);
  if (!existing) {
    throw new Error('Trade not found or access denied.');
  }

  const imgRows = db.prepare('SELECT image_path FROM trade_images WHERE trade_id = ?').all(tid);

  const txn = db.transaction(() => {
    db.prepare('DELETE FROM trades WHERE id = ? AND user_id = ?').run(tid, userId);
  });
  txn();

  const toDelete = new Set(imgRows.map((r) => r.image_path));
  if (existing.screenshot_path) toDelete.add(existing.screenshot_path);
  for (const p of toDelete) {
    deleteScreenshotFile(p);
  }
  return { deletedId: tid };
}

function listTrades(userId, filters = {}) {
  const db = getDb();
  const conditions = ['t.user_id = ?'];
  const params = [userId];

  if (filters.strategyId) {
    conditions.push('t.strategy_id = ?');
    params.push(Number(filters.strategyId));
  }

  if (filters.phase && filters.phase !== 'all') {
    conditions.push('t.phase = ?');
    params.push(String(filters.phase));
  }

  if (filters.chartVisibility && filters.chartVisibility !== 'all') {
    const vis = String(filters.chartVisibility);
    if (VALID_CHART_VISIBILITY.has(vis)) {
      if (filters.phase === 'backtest') {
        conditions.push('t.chart_visibility = ?');
        params.push(vis);
      } else if (!filters.phase || filters.phase === 'all') {
        // When using All, apply visibility filter only to backtest trades
        conditions.push("(t.phase != 'backtest' OR t.chart_visibility = ?)");
        params.push(vis);
      }
    }
  }

  if (filters.assetId) {
    conditions.push('t.asset_id = ?');
    params.push(Number(filters.assetId));
  }

  if (filters.timeframeId) {
    conditions.push('t.timeframe_id = ?');
    params.push(Number(filters.timeframeId));
  }

  if (filters.direction && VALID_DIRECTIONS.has(filters.direction)) {
    conditions.push('t.direction = ?');
    params.push(filters.direction);
  }

  if (filters.marketId) {
    conditions.push('t.market_id = ?');
    params.push(Number(filters.marketId));
  }

  if (filters.sessionId) {
    conditions.push('t.session_id = ?');
    params.push(Number(filters.sessionId));
  }

  if (filters.tradeDate) {
    conditions.push('t.trade_date = ?');
    params.push(String(filters.tradeDate));
  }

  if (filters.searchCode && String(filters.searchCode).trim()) {
    conditions.push('LOWER(t.trade_code) LIKE ?');
    params.push(`%${String(filters.searchCode).trim().toLowerCase()}%`);
  }

  if (filters.rrResult && VALID_RR_RESULTS.has(filters.rrResult)) {
    if (filters.rrTargetId) {
      conditions.push(
        'EXISTS (SELECT 1 FROM trade_rr_results tr WHERE tr.trade_id = t.id AND tr.strategy_rr_id = ? AND tr.result = ?)'
      );
      params.push(Number(filters.rrTargetId), filters.rrResult);
    } else {
      conditions.push(
        'EXISTS (SELECT 1 FROM trade_rr_results tr WHERE tr.trade_id = t.id AND tr.result = ?)'
      );
      params.push(filters.rrResult);
    }
  }

  const sortOrder = filters.sortOrder === 'asc' ? 'ASC' : 'DESC';
  const sql = `
    SELECT t.*, s.name AS strategy_name, a.name AS asset_name, tf.name AS timeframe_name,
           m.name AS market_name, sess.name AS session_name
    FROM trades t
    JOIN strategies s ON s.id = t.strategy_id
    JOIN assets a ON a.id = t.asset_id
    JOIN timeframes tf ON tf.id = t.timeframe_id
    LEFT JOIN markets m ON m.id = t.market_id
    LEFT JOIN sessions sess ON sess.id = t.session_id
    WHERE ${conditions.join(' AND ')}
    ORDER BY t.trade_date ${sortOrder}, t.trade_time ${sortOrder}, t.id ${sortOrder}
  `;

  const rows = db.prepare(sql).all(...params);
  return hydrateTrades(db, rows);
}

function getDashboardSummary(userId) {
  const db = getDb();
  const totalStrategies = db
    .prepare('SELECT COUNT(*) AS cnt FROM strategies WHERE user_id = ?')
    .get(userId).cnt;
  const totalNotes = db
    .prepare('SELECT COUNT(*) AS cnt FROM notes WHERE user_id = ?')
    .get(userId).cnt;

  const tradeCounts = db
    .prepare(
      `SELECT
         SUM(CASE WHEN phase = 'backtest' THEN 1 ELSE 0 END) AS backtest,
         SUM(CASE WHEN phase = 'forward_test' THEN 1 ELSE 0 END) AS forwardTest,
         SUM(CASE WHEN phase = 'live' THEN 1 ELSE 0 END) AS live
       FROM trades
       WHERE user_id = ?`
    )
    .get(userId);

  return {
    totalStrategies: totalStrategies || 0,
    totalNotes: totalNotes || 0,
    backtestCount: tradeCounts.backtest || 0,
    forwardTestCount: tradeCounts.forwardTest || 0,
    liveCount: tradeCounts.live || 0
  };
}

module.exports = {
  VALID_DAYS,
  VALID_PHASES,
  VALID_DIRECTIONS,
  VALID_RR_RESULTS,
  VALID_RULE_EVALS,
  getLocalTodayIso,
  getMinAllowedDateIso,
  formatTime12h,
  formatTradeCode,
  allocateNextTradeCode,
  createTrade,
  updateTrade,
  deleteTrade,
  getTradeById,
  listTrades,
  getDashboardSummary
};
