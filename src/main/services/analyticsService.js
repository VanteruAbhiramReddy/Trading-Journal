const { getStrategyDetail } = require('./strategyService');
const { listTrades } = require('./tradeService');
const calc = require('../../shared/analyticsCalc');

function getStrategyAnalytics(userId, payload = {}) {
  const strategyId = Number(payload.strategyId);
  const strategy = getStrategyDetail(userId, strategyId);

  const phase = payload.phase || 'backtest';
  const chartVisibility =
    phase === 'backtest' || phase === 'all' ? payload.chartVisibility || 'all' : 'all';
  const assetId = payload.assetId ? Number(payload.assetId) : null;
  const timeframeId = payload.timeframeId ? Number(payload.timeframeId) : null;

  // Fetch all trades for the strategy once, then apply consistent filtering in analyticsCalc
  const allStrategyTrades = listTrades(userId, { strategyId, sortOrder: 'asc' });
  const filteredTrades = calc.filterTradesForAnalytics(allStrategyTrades, {
    phase,
    chartVisibility,
    assetId,
    timeframeId
  });

  // Available targets: active targets + any archived targets referenced in filtered trades
  const usedRrIds = new Set();
  const usedRuleIds = new Set();
  for (const t of allStrategyTrades) {
    for (const r of t.rrResults) usedRrIds.add(r.strategyRrId);
    for (const ru of t.ruleResults) usedRuleIds.add(ru.strategyRuleId);
  }

  const availableTargets = strategy.allRrTargets.filter(
    (r) => r.isActive || usedRrIds.has(r.id)
  );
  const availableRules = strategy.allRules.filter(
    (r) => r.isActive || usedRuleIds.has(r.id)
  );

  let selectedTarget =
    availableTargets.find((t) => Number(t.id) === Number(payload.selectedRrId)) ||
    availableTargets.find((t) => t.isActive) ||
    availableTargets[0] ||
    null;

  // For instrument/timeframe dedicated sections, use strategy's configured items
  // plus any historical items appearing on trades
  const assetMap = new Map(strategy.assets.map((a) => [a.id, a]));
  for (const t of allStrategyTrades) {
    if (!assetMap.has(t.assetId)) {
      assetMap.set(t.assetId, { id: t.assetId, name: t.assetName });
    }
  }
  const availableAssets = Array.from(assetMap.values());

  const tfMap = new Map(strategy.timeframes.map((tf) => [tf.id, tf]));
  for (const t of allStrategyTrades) {
    if (!tfMap.has(t.timeframeId)) {
      tfMap.set(t.timeframeId, { id: t.timeframeId, name: t.timeframeName });
    }
  }
  const availableTimeframes = Array.from(tfMap.values());

  const selectedInstrumentId =
    payload.instrumentSectionAssetId &&
    availableAssets.some((a) => a.id === Number(payload.instrumentSectionAssetId))
      ? Number(payload.instrumentSectionAssetId)
      : availableAssets[0]?.id || null;

  const selectedTimeframeId =
    payload.timeframeSectionId &&
    availableTimeframes.some((tf) => tf.id === Number(payload.timeframeSectionId))
      ? Number(payload.timeframeSectionId)
      : availableTimeframes[0]?.id || null;

  // For Instrument/Timeframe dedicated sections, respect phase & visibility filters,
  // and optionally show breakdown across all assets/timeframes in that phase
  const phaseTrades = calc.filterTradesForAnalytics(allStrategyTrades, {
    phase,
    chartVisibility
  });

  const kpis = calc.computeKpisForTarget(filteredTrades, selectedTarget);
  const allEquityCurves = calc.computeAllEquityCurves(filteredTrades, availableTargets);
  const rrComparison = calc.computeRrComparison(filteredTrades, availableTargets);
  const rulePerformance = calc.computeRulePerformance(filteredTrades, availableRules, selectedTarget);
  const directionBreakdown = calc.computeDirectionBreakdown(filteredTrades, selectedTarget);
  const weekdayBreakdown = calc.computeWeekdayBreakdown(filteredTrades, selectedTarget);
  const instrumentPerformance = calc.computeDimensionPerformance(
    phaseTrades,
    availableAssets,
    'assetId',
    selectedTarget,
    selectedInstrumentId
  );
  const timeframePerformance = calc.computeDimensionPerformance(
    phaseTrades,
    availableTimeframes,
    'timeframeId',
    selectedTarget,
    selectedTimeframeId
  );
  const phaseBreakdown =
    phase === 'all' ? calc.computePhaseBreakdown(filteredTrades, selectedTarget) : null;

  const currencyAndSession = calc.computeCurrencyAndSessionStats(filteredTrades, selectedTarget);

  const perTargetBreakdowns = availableTargets.map((target) => ({
    strategyRrId: target.id,
    label: target.label || `1:${target.rewardMultiplier}`,
    rewardMultiplier: target.rewardMultiplier,
    isActive: target.isActive,
    kpis: calc.computeKpisForTarget(filteredTrades, target),
    rulePerformance: calc.computeRulePerformance(filteredTrades, availableRules, target),
    directionBreakdown: calc.computeDirectionBreakdown(filteredTrades, target),
    weekdayBreakdown: calc.computeWeekdayBreakdown(filteredTrades, target)
  }));

  return {
    strategy,
    filters: {
      phase,
      chartVisibility,
      assetId,
      timeframeId,
      selectedRrId: selectedTarget ? selectedTarget.id : null,
      instrumentSectionAssetId: selectedInstrumentId,
      timeframeSectionId: selectedTimeframeId
    },
    availableTargets,
    availableRules,
    availableAssets,
    availableTimeframes,
    selectedTarget,
    kpis,
    allEquityCurves,
    rrComparison,
    rulePerformance,
    directionBreakdown,
    weekdayBreakdown,
    perTargetBreakdowns,
    instrumentPerformance,
    timeframePerformance,
    phaseBreakdown,
    currencyAndSession
  };
}

module.exports = {
  getStrategyAnalytics
};
