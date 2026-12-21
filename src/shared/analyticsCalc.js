const DAYS_OF_WEEK = [
  'Sunday',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday'
];

function round2(val) {
  return Math.round((val + Number.EPSILON) * 100) / 100;
}

function sortTradesChronologically(trades) {
  return [...trades].sort((a, b) => {
    if (a.tradeDate !== b.tradeDate) return a.tradeDate < b.tradeDate ? -1 : 1;
    if (a.tradeTime !== b.tradeTime) return a.tradeTime < b.tradeTime ? -1 : 1;
    return (a.id || 0) - (b.id || 0);
  });
}

function filterTradesForAnalytics(trades, filters = {}) {
  const phase = filters.phase || 'backtest';
  const chartVisibility = filters.chartVisibility || 'all';
  const assetId = filters.assetId ? Number(filters.assetId) : null;
  const timeframeId = filters.timeframeId ? Number(filters.timeframeId) : null;

  return trades.filter((trade) => {
    if (phase !== 'all' && trade.phase !== phase) {
      return false;
    }
    if (chartVisibility !== 'all') {
      if (phase === 'backtest') {
        if (trade.chartVisibility !== chartVisibility) return false;
      } else if (phase === 'all') {
        // Apply visibility filter strictly to the backtest subset only
        if (trade.phase === 'backtest' && trade.chartVisibility !== chartVisibility) {
          return false;
        }
      }
    }
    if (assetId && Number(trade.assetId) !== assetId) {
      return false;
    }
    if (timeframeId && Number(trade.timeframeId) !== timeframeId) {
      return false;
    }
    return true;
  });
}

function getTradeTargetResult(trade, targetId) {
  if (!Array.isArray(trade.rrResults)) return null;
  return trade.rrResults.find((r) => Number(r.strategyRrId) === Number(targetId)) || null;
}

function computeKpisForTarget(trades, target) {
  if (!target) {
    return {
      totalTrades: trades.length,
      completedTrades: 0,
      wins: 0,
      losses: 0,
      pending: 0,
      winRate: 0,
      netR: 0,
      expectancy: 0,
      maxDrawdown: 0,
      maxLosingStreak: 0,
      equityPoints: [],
      drawdownPoints: []
    };
  }

  const ordered = sortTradesChronologically(trades);
  const reward = Number(target.rewardMultiplier);

  let wins = 0;
  let losses = 0;
  let pending = 0;
  let netR = 0;
  let equity = 0;
  let peak = 0;
  let maxDrawdown = 0;
  let currentLosingStreak = 0;
  let maxLosingStreak = 0;

  const equityPoints = [];
  const drawdownPoints = [];

  for (const trade of ordered) {
    const rrEntry = getTradeTargetResult(trade, target.id);
    if (!rrEntry) continue;

    if (rrEntry.result === 'Pending') {
      pending += 1;
      continue;
    }

    let rMultiple = 0;
    if (rrEntry.result === 'Win') {
      wins += 1;
      rMultiple = reward;
      currentLosingStreak = 0;
    } else if (rrEntry.result === 'Loss') {
      losses += 1;
      rMultiple = -1;
      currentLosingStreak += 1;
      if (currentLosingStreak > maxLosingStreak) {
        maxLosingStreak = currentLosingStreak;
      }
    } else {
      continue;
    }

    netR = round2(netR + rMultiple);
    equity = round2(equity + rMultiple);
    if (equity > peak) {
      peak = equity;
    }
    const drawdown = round2(peak - equity);
    if (drawdown > maxDrawdown) {
      maxDrawdown = drawdown;
    }

    const pointBase = {
      tradeId: trade.id,
      tradeCode: trade.tradeCode,
      tradeDate: trade.tradeDate,
      tradeTimeDisplay: trade.tradeTimeDisplay || trade.tradeTime,
      phase: trade.phase,
      assetName: trade.assetName,
      timeframeName: trade.timeframeName,
      direction: trade.direction,
      result: rrEntry.result,
      rMultiple
    };

    equityPoints.push({
      ...pointBase,
      cumulativeR: equity
    });

    drawdownPoints.push({
      ...pointBase,
      drawdownR: drawdown === 0 ? 0 : round2(-drawdown),
      drawdownMagnitude: drawdown
    });
  }

  const completedTrades = wins + losses;
  const winRate = completedTrades > 0 ? round2((wins / completedTrades) * 100) : 0;
  const expectancy = completedTrades > 0 ? round2(netR / completedTrades) : 0;

  return {
    totalTrades: trades.length,
    completedTrades,
    wins,
    losses,
    pending,
    winRate,
    netR: round2(netR),
    expectancy,
    maxDrawdown: round2(maxDrawdown),
    maxLosingStreak,
    equityPoints,
    drawdownPoints
  };
}

function computeAllEquityCurves(trades, targets) {
  return targets.map((target) => {
    const kpis = computeKpisForTarget(trades, target);
    return {
      strategyRrId: target.id,
      label: target.label || `1:${target.rewardMultiplier}`,
      rewardMultiplier: target.rewardMultiplier,
      isActive: target.isActive,
      equityPoints: kpis.equityPoints
    };
  });
}

function computeRrComparison(trades, targets) {
  return targets.map((target) => {
    const kpis = computeKpisForTarget(trades, target);
    const lossPct = kpis.completedTrades > 0 ? round2((kpis.losses / kpis.completedTrades) * 100) : 0;
    return {
      strategyRrId: target.id,
      label: target.label || `1:${target.rewardMultiplier}`,
      rewardMultiplier: target.rewardMultiplier,
      isActive: target.isActive,
      totalTrades: kpis.totalTrades,
      completedTrades: kpis.completedTrades,
      wins: kpis.wins,
      losses: kpis.losses,
      pending: kpis.pending,
      winPct: kpis.winRate,
      lossPct,
      netR: kpis.netR,
      expectancy: kpis.expectancy
    };
  });
}

function computeRulePerformance(trades, rules, target) {
  if (!target) return [];
  const reward = Number(target.rewardMultiplier);

  return rules.map((rule) => {
    let yesWins = 0;
    let yesLosses = 0;
    let yesPending = 0;
    let yesNetR = 0;

    let noWins = 0;
    let noLosses = 0;
    let noPending = 0;
    let noNetR = 0;

    for (const trade of trades) {
      const rrEntry = getTradeTargetResult(trade, target.id);
      if (!rrEntry) continue;

      const ruleEntry = Array.isArray(trade.ruleResults)
        ? trade.ruleResults.find((r) => Number(r.strategyRuleId) === Number(rule.id))
        : null;
      if (!ruleEntry) continue;

      if (ruleEntry.evaluation === 'Yes') {
        if (rrEntry.result === 'Pending') {
          yesPending += 1;
        } else if (rrEntry.result === 'Win') {
          yesWins += 1;
          yesNetR = round2(yesNetR + reward);
        } else if (rrEntry.result === 'Loss') {
          yesLosses += 1;
          yesNetR = round2(yesNetR - 1);
        }
      } else if (ruleEntry.evaluation === 'No') {
        if (rrEntry.result === 'Pending') {
          noPending += 1;
        } else if (rrEntry.result === 'Win') {
          noWins += 1;
          noNetR = round2(noNetR + reward);
        } else if (rrEntry.result === 'Loss') {
          noLosses += 1;
          noNetR = round2(noNetR - 1);
        }
      }
    }

    const yesCompleted = yesWins + yesLosses;
    const noCompleted = noWins + noLosses;

    return {
      ruleId: rule.id,
      ruleName: rule.ruleName,
      isActive: rule.isActive,
      yesWins,
      yesLosses,
      yesPending,
      yesCompleted,
      yesSuccessPct: yesCompleted > 0 ? round2((yesWins / yesCompleted) * 100) : 0,
      yesHasData: yesCompleted > 0,
      yesNetR,
      noWins,
      noLosses,
      noPending,
      noCompleted,
      noSuccessPct: noCompleted > 0 ? round2((noWins / noCompleted) * 100) : 0,
      noHasData: noCompleted > 0,
      noNetR
    };
  });
}

function computeDirectionBreakdown(trades, target) {
  const directions = ['Long', 'Short'];
  const result = {};

  for (const dir of directions) {
    const subset = trades.filter((t) => t.direction === dir);
    const kpis = computeKpisForTarget(subset, target);
    const lossPct = kpis.completedTrades > 0 ? round2((kpis.losses / kpis.completedTrades) * 100) : 0;
    result[dir] = {
      direction: dir,
      totalTrades: subset.length,
      completedTrades: kpis.completedTrades,
      wins: kpis.wins,
      losses: kpis.losses,
      pending: kpis.pending,
      winPct: kpis.winRate,
      lossPct,
      netR: kpis.netR,
      expectancy: kpis.expectancy
    };
  }

  return result;
}

function computeWeekdayBreakdown(trades, target) {
  return DAYS_OF_WEEK.map((day) => {
    const subset = trades.filter((t) => t.tradeDay === day);
    const kpis = computeKpisForTarget(subset, target);
    return {
      day,
      totalTrades: subset.length,
      completedTrades: kpis.completedTrades,
      wins: kpis.wins,
      losses: kpis.losses,
      pending: kpis.pending,
      winRate: kpis.winRate,
      netR: kpis.netR,
      expectancy: kpis.expectancy,
      hasTrades: subset.length > 0
    };
  });
}

function computeDimensionPerformance(trades, items, keyField, target, selectedId = null) {
  const breakdown = items.map((item) => {
    const subset = trades.filter((t) => Number(t[keyField]) === Number(item.id));
    const kpis = computeKpisForTarget(subset, target);
    return {
      id: item.id,
      name: item.name,
      totalTrades: subset.length,
      completedTrades: kpis.completedTrades,
      wins: kpis.wins,
      losses: kpis.losses,
      pending: kpis.pending,
      winRate: kpis.winRate,
      netR: kpis.netR,
      expectancy: kpis.expectancy,
      maxDrawdown: kpis.maxDrawdown,
      maxLosingStreak: kpis.maxLosingStreak
    };
  });

  let selectedDetail = null;
  if (selectedId) {
    const subset = trades.filter((t) => Number(t[keyField]) === Number(selectedId));
    const item = items.find((x) => Number(x.id) === Number(selectedId));
    selectedDetail = {
      id: Number(selectedId),
      name: item ? item.name : '',
      kpis: computeKpisForTarget(subset, target)
    };
  }

  return { breakdown, selectedDetail };
}

function computePhaseBreakdown(trades, target) {
  const phases = [
    { key: 'backtest', label: 'Backtest' },
    { key: 'forward_test', label: 'Forward Test' },
    { key: 'live', label: 'Live' }
  ];

  return phases.map((p) => {
    const subset = trades.filter((t) => t.phase === p.key);
    const kpis = computeKpisForTarget(subset, target);
    return {
      phase: p.key,
      label: p.label,
      totalTrades: subset.length,
      completedTrades: kpis.completedTrades,
      wins: kpis.wins,
      losses: kpis.losses,
      pending: kpis.pending,
      winRate: kpis.winRate,
      netR: kpis.netR,
      expectancy: kpis.expectancy,
      maxDrawdown: kpis.maxDrawdown,
      maxLosingStreak: kpis.maxLosingStreak
    };
  });
}

function computeCurrencyAndSessionStats(trades, target) {
  let netPnlCurrency = 0;
  let netRRealized = 0;
  let wins = 0;
  let losses = 0;
  let sumWinR = 0;
  let sumLossR = 0;
  let sumWinPnl = 0;
  let sumLossPnl = 0;

  const sessionMap = new Map();

  for (const trade of trades) {
    const rrEntry = target ? getTradeTargetResult(trade, target.id) : null;
    const targetR =
      rrEntry && rrEntry.result === 'Win'
        ? Number(target.rewardMultiplier)
        : rrEntry && rrEntry.result === 'Loss'
          ? -1
          : null;

    const rVal =
      trade.rrRatio !== null && trade.rrRatio !== undefined
        ? Number(trade.rrRatio)
        : targetR;

    const pnlVal =
      rrEntry && rrEntry.pnlAmount !== null && rrEntry.pnlAmount !== undefined
        ? Number(rrEntry.pnlAmount)
        : rrEntry && rrEntry.riskAmount !== null && rrEntry.riskAmount !== undefined && targetR !== null
          ? round2(Number(rrEntry.riskAmount) * targetR)
          : trade.pnlAmount !== null && trade.pnlAmount !== undefined
            ? Number(trade.pnlAmount)
            : trade.riskAmount !== null && trade.riskAmount !== undefined && rVal !== null
              ? round2(Number(trade.riskAmount) * rVal)
              : null;

    if (pnlVal !== null) netPnlCurrency = round2(netPnlCurrency + pnlVal);
    if (rVal !== null) netRRealized = round2(netRRealized + rVal);

    const isWin = rVal !== null ? rVal > 0 : rrEntry && rrEntry.result === 'Win';
    const isLoss = rVal !== null ? rVal < 0 : rrEntry && rrEntry.result === 'Loss';

    if (isWin) {
      wins += 1;
      if (rVal !== null) sumWinR += rVal;
      if (pnlVal !== null) sumWinPnl += pnlVal;
    } else if (isLoss) {
      losses += 1;
      if (rVal !== null) sumLossR += rVal;
      if (pnlVal !== null) sumLossPnl += pnlVal;
    }

    const sessKey = trade.sessionId ? String(trade.sessionId) : 'unassigned';
    const sessName = trade.sessionName || 'Unassigned';
    if (!sessionMap.has(sessKey)) {
      sessionMap.set(sessKey, {
        sessionId: trade.sessionId || null,
        sessionName: sessName,
        setupCount: 0,
        wins: 0,
        losses: 0,
        netR: 0,
        netPnl: 0
      });
    }
    const sObj = sessionMap.get(sessKey);
    sObj.setupCount += 1;
    if (isWin) sObj.wins += 1;
    if (isLoss) sObj.losses += 1;
    if (rVal !== null) sObj.netR = round2(sObj.netR + rVal);
    if (pnlVal !== null) sObj.netPnl = round2(sObj.netPnl + pnlVal);
  }

  const completed = wins + losses;
  const winRateFrac = completed > 0 ? wins / completed : 0;
  const lossRateFrac = completed > 0 ? losses / completed : 0;
  const avgWinR = wins > 0 ? sumWinR / wins : 0;
  const avgLossR = losses > 0 ? sumLossR / losses : 0;
  const avgWinPnl = wins > 0 ? sumWinPnl / wins : 0;
  const avgLossPnl = losses > 0 ? sumLossPnl / losses : 0;

  const expectancyR =
    completed > 0 ? round2(winRateFrac * avgWinR - lossRateFrac * Math.abs(avgLossR)) : 0;
  const expectancyCurrency =
    completed > 0 ? round2(winRateFrac * avgWinPnl - lossRateFrac * Math.abs(avgLossPnl)) : 0;

  const sessionBreakdown = Array.from(sessionMap.values()).map((s) => {
    const sComp = s.wins + s.losses;
    return {
      ...s,
      completedCount: sComp,
      winRate: sComp > 0 ? round2((s.wins / sComp) * 100) : 0
    };
  });

  return {
    netPnlCurrency,
    netRRealized,
    expectancyR,
    expectancyCurrency,
    sessionBreakdown
  };
}

module.exports = {
  DAYS_OF_WEEK,
  round2,
  sortTradesChronologically,
  filterTradesForAnalytics,
  computeKpisForTarget,
  computeAllEquityCurves,
  computeRrComparison,
  computeRulePerformance,
  computeDirectionBreakdown,
  computeWeekdayBreakdown,
  computeDimensionPerformance,
  computePhaseBreakdown,
  computeCurrencyAndSessionStats
};
