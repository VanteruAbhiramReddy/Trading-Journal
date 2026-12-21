window.TraderZ = window.TraderZ || {};

(function () {
  function getThemeColors() {
    const styles = getComputedStyle(document.documentElement);
    return {
      text: styles.getPropertyValue('--chart-text').trim() || '#475569',
      grid: styles.getPropertyValue('--chart-grid').trim() || 'rgba(15,23,42,0.08)',
      baseline: styles.getPropertyValue('--chart-baseline').trim() || 'rgba(15,23,42,0.35)',
      accent: styles.getPropertyValue('--accent').trim() || '#2563eb',
      success: styles.getPropertyValue('--success').trim() || '#15803d',
      danger: styles.getPropertyValue('--danger').trim() || '#dc2626',
      warning: styles.getPropertyValue('--warning').trim() || '#b45309',
      surface: styles.getPropertyValue('--bg-surface').trim() || '#ffffff'
    };
  }

  const CURVE_PALETTE = ['#2563eb', '#16a34a', '#d97706', '#9333ea', '#0891b2', '#e11d48'];

  function renderRatioToggleButtons(targets, activeMode, btnClass) {
    const esc = window.TraderZ.utils.escapeHtml;
    return `
      <div class="segmented-control" style="flex-wrap:wrap;">
        <button type="button" class="segmented-btn ${btnClass} ${
          activeMode === 'all' ? 'active' : ''
        }" data-rr-mode="all">All Ratios</button>
        ${targets
          .map(
            (t) =>
              `<button type="button" class="segmented-btn ${btnClass} ${
                String(activeMode) === String(t.strategyRrId) ? 'active' : ''
              }" data-rr-mode="${t.strategyRrId}">${esc(t.label)}${
                t.isActive ? '' : ' (Arch.)'
              }</button>`
          )
          .join('')}
      </div>
    `;
  }

  function renderAnalyticsView(container, { strategy }) {
    const { utils, toast } = window.TraderZ;
    const { escapeHtml } = utils;

    const filterState = {
      phase: 'backtest',
      chartVisibility: 'all',
      assetId: '',
      timeframeId: '',
      selectedRrId: strategy.rrTargets[0]?.id || '',
      comparisonRrId: strategy.rrTargets[0]?.id || '',
      equityMode: 'selected',
      drawdownRrMode: 'all',
      ruleRrMode: 'all',
      ruleFilterMode: 'all',
      directionRrMode: 'all',
      weekdayRrMode: 'all',
      instrumentSectionAssetId: strategy.assets[0]?.id || '',
      timeframeSectionId: strategy.timeframes[0]?.id || ''
    };

    const charts = new Map();
    let destroyed = false;
    let latestPayload = null;
    let fetchSeq = 0;

    function destroyAllCharts() {
      for (const chart of charts.values()) {
        try {
          chart.destroy();
        } catch {
          // ignore
        }
      }
      charts.clear();
    }

    function makeChart(canvasId, config) {
      const old = charts.get(canvasId);
      if (old) {
        try {
          old.destroy();
        } catch {
          // ignore
        }
        charts.delete(canvasId);
      }
      const canvas = container.querySelector(`#${canvasId}`);
      if (!canvas || typeof window.Chart !== 'function') return null;
      const chart = new window.Chart(canvas.getContext('2d'), config);
      charts.set(canvasId, chart);
      return chart;
    }

    function getTargetGroup(data, mode) {
      const list = data.perTargetBreakdowns || [];
      if (mode === 'all') return list;
      const found = list.find((t) => String(t.strategyRrId) === String(mode));
      return found ? [found] : list.slice(0, 1);
    }

    function renderAllCharts(data) {
      if (destroyed) return;
      destroyAllCharts();

      const colors = getThemeColors();
      const target = data.selectedTarget;
      const targetLabel = target ? target.label : '1:R';
      const allBreakdowns = data.perTargetBreakdowns || [];

      // 1. Cumulative Equity Curve
      if (filterState.equityMode === 'all' && data.allEquityCurves.length > 0) {
        const maxLen = Math.max(0, ...data.allEquityCurves.map((c) => c.equityPoints.length));
        if (maxLen > 0) {
          const labels = Array.from({ length: maxLen + 1 }, (_, i) => (i === 0 ? 'Start' : `#${i}`));
          const datasets = [
            {
              label: '0R Baseline',
              data: labels.map(() => 0),
              borderColor: colors.baseline,
              borderDash: [6, 4],
              borderWidth: 1.5,
              pointRadius: 0,
              fill: false,
              tension: 0
            },
            ...data.allEquityCurves.map((curve, idx) => ({
              label: `${curve.label}${curve.isActive ? '' : ' (Archived)'}`,
              data: [0, ...curve.equityPoints.map((p) => p.cumulativeR)],
              borderColor: CURVE_PALETTE[idx % CURVE_PALETTE.length],
              backgroundColor: 'transparent',
              borderWidth: 2,
              pointRadius: 3,
              tension: 0.15
            }))
          ];
          makeChart('equityCurveCanvas', {
            type: 'line',
            data: { labels, datasets },
            options: {
              responsive: true,
              maintainAspectRatio: false,
              plugins: { legend: { labels: { color: colors.text } } },
              scales: {
                x: { ticks: { color: colors.text }, grid: { color: colors.grid } },
                y: {
                  ticks: { color: colors.text, callback: (v) => `${v}R` },
                  grid: { color: colors.grid }
                }
              }
            }
          });
        }
      } else if (data.kpis.equityPoints.length > 0) {
        const pts = data.kpis.equityPoints;
        const labels = ['Start', ...pts.map((p) => `${p.tradeCode} (${p.tradeDate})`)];
        const values = [0, ...pts.map((p) => p.cumulativeR)];
        makeChart('equityCurveCanvas', {
          type: 'line',
          data: {
            labels,
            datasets: [
              {
                label: '0R Baseline',
                data: labels.map(() => 0),
                borderColor: colors.baseline,
                borderDash: [6, 4],
                borderWidth: 1.5,
                pointRadius: 0,
                fill: false
              },
              {
                label: `Cumulative Equity (${targetLabel})`,
                data: values,
                borderColor: colors.accent,
                backgroundColor: 'rgba(37, 99, 235, 0.12)',
                borderWidth: 2.5,
                pointRadius: 3.5,
                fill: false,
                tension: 0.15
              }
            ]
          },
          options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: {
              legend: { labels: { color: colors.text } },
              tooltip: { callbacks: { label: (ctx) => `${ctx.dataset.label}: ${ctx.parsed.y}R` } }
            },
            scales: {
              x: { ticks: { color: colors.text, maxRotation: 30 }, grid: { color: colors.grid } },
              y: {
                ticks: { color: colors.text, callback: (v) => `${v}R` },
                grid: { color: colors.grid }
              }
            }
          }
        });
      }

      // 2. R:R Comparison Pie Chart
      const cmpEntry =
        data.rrComparison.find((c) => c.strategyRrId === Number(filterState.comparisonRrId)) ||
        data.rrComparison[0];
      if (cmpEntry && cmpEntry.completedTrades > 0) {
        makeChart('rrComparisonCanvas', {
          type: 'pie',
          data: {
            labels: [`Win (${cmpEntry.winPct}%)`, `Loss (${cmpEntry.lossPct}%)`],
            datasets: [
              {
                data: [cmpEntry.winPct, cmpEntry.lossPct],
                backgroundColor: [colors.success, colors.danger],
                borderColor: colors.surface,
                borderWidth: 2
              }
            ]
          },
          options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: {
              legend: { position: 'bottom', labels: { color: colors.text } },
              tooltip: { callbacks: { label: (ctx) => `${ctx.label} — ${ctx.parsed}%` } }
            }
          }
        });
      }

      // 3. Drawdown Visualization
      const ddTargets = getTargetGroup(data, filterState.drawdownRrMode);
      const maxDdLen = Math.max(0, ...ddTargets.map((t) => t.kpis.drawdownPoints.length));
      if (maxDdLen > 0) {
        const labels =
          ddTargets.length === 1
            ? ['Start', ...ddTargets[0].kpis.drawdownPoints.map((p) => p.tradeCode)]
            : Array.from({ length: maxDdLen + 1 }, (_, i) => (i === 0 ? 'Start' : `#${i}`));

        const datasets = [
          {
            label: '0R Peak',
            data: labels.map(() => 0),
            borderColor: colors.baseline,
            borderDash: [5, 4],
            borderWidth: 1.2,
            pointRadius: 0,
            fill: false
          },
          ...ddTargets.map((t, idx) => {
            const color = ddTargets.length === 1 ? colors.danger : CURVE_PALETTE[idx % CURVE_PALETTE.length];
            return {
              label: `${t.label}${t.isActive ? '' : ' (Arch.)'} Drawdown`,
              data: [0, ...t.kpis.drawdownPoints.map((p) => p.drawdownR)],
              borderColor: color,
              backgroundColor: ddTargets.length === 1 ? 'rgba(220, 38, 38, 0.16)' : 'transparent',
              borderWidth: 2,
              pointRadius: 3,
              fill: ddTargets.length === 1,
              tension: 0.1
            };
          })
        ];

        makeChart('drawdownCanvas', {
          type: 'line',
          data: { labels, datasets },
          options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: {
              legend: { labels: { color: colors.text } },
              tooltip: { callbacks: { label: (ctx) => `${ctx.dataset.label}: ${ctx.parsed.y}R` } }
            },
            scales: {
              x: { ticks: { color: colors.text }, grid: { color: colors.grid } },
              y: {
                suggestedMax: 0,
                ticks: { color: colors.text, callback: (v) => `${v}R` },
                grid: { color: colors.grid }
              }
            }
          }
        });
      }

      // 4. Performance Per Rule Bar Chart
      if (data.availableRules.length > 0 && allBreakdowns.length > 0) {
        const ruleTargets = getTargetGroup(data, filterState.ruleRrMode);
        const isSingleRule = filterState.ruleFilterMode !== 'all';
        const selectedRuleIdx = isSingleRule
          ? data.availableRules.findIndex((r) => String(r.id) === String(filterState.ruleFilterMode))
          : -1;

        if (isSingleRule && selectedRuleIdx !== -1) {
          const labels = ['Rule = Yes (Win %)', 'Rule = No (Win %)'];
          const datasets = ruleTargets.map((t, idx) => {
            const row = t.rulePerformance[selectedRuleIdx];
            return {
              label: t.label,
              data: [
                row && row.yesHasData ? row.yesSuccessPct : 0,
                row && row.noHasData ? row.noSuccessPct : 0
              ],
              backgroundColor:
                ruleTargets.length === 1 ? [colors.success, colors.danger] : CURVE_PALETTE[idx % CURVE_PALETTE.length],
              borderRadius: 5
            };
          });

          makeChart('rulePerfCanvas', {
            type: 'bar',
            data: { labels, datasets },
            options: {
              responsive: true,
              maintainAspectRatio: false,
              plugins: {
                legend: { labels: { color: colors.text } },
                tooltip: {
                  callbacks: {
                    afterLabel: (ctx) => {
                      const targetObj = ruleTargets[ctx.datasetIndex];
                      const row = targetObj && targetObj.rulePerformance[selectedRuleIdx];
                      if (!row) return '';
                      if (ctx.dataIndex === 0) {
                        return row.yesHasData
                          ? `${row.yesWins}W / ${row.yesLosses}L (n=${row.yesCompleted}, Net ${row.yesNetR}R)`
                          : 'No completed trades (n=0)';
                      }
                      return row.noHasData
                        ? `${row.noWins}W / ${row.noLosses}L (n=${row.noCompleted}, Net ${row.noNetR}R)`
                        : 'No completed trades (n=0)';
                    }
                  }
                }
              },
              scales: {
                x: { ticks: { color: colors.text }, grid: { display: false } },
                y: {
                  min: 0,
                  max: 100,
                  ticks: { color: colors.text, callback: (v) => `${v}%` },
                  grid: { color: colors.grid }
                }
              }
            }
          });
        } else {
          const labels = data.availableRules.map(
            (r) => `${r.ruleName}${r.isActive ? '' : ' (Archived)'}`
          );
          const datasets = ruleTargets.map((t, idx) => ({
            label: `${t.label} (Rule=Yes Win %)`,
            data: t.rulePerformance.map((r) => (r.yesHasData ? r.yesSuccessPct : 0)),
            backgroundColor:
              ruleTargets.length === 1 ? colors.accent : CURVE_PALETTE[idx % CURVE_PALETTE.length],
            borderRadius: 4
          }));

          makeChart('rulePerfCanvas', {
            type: 'bar',
            data: { labels, datasets },
            options: {
              responsive: true,
              maintainAspectRatio: false,
              plugins: {
                legend: { labels: { color: colors.text } },
                tooltip: {
                  callbacks: {
                    afterLabel: (ctx) => {
                      const targetObj = ruleTargets[ctx.datasetIndex];
                      const row = targetObj && targetObj.rulePerformance[ctx.dataIndex];
                      if (!row) return '';
                      const yesStr = row.yesHasData
                        ? `Yes: ${row.yesSuccessPct}% (${row.yesWins}W/${row.yesLosses}L, n=${row.yesCompleted})`
                        : 'Yes: No completed trades (n=0)';
                      const noStr = row.noHasData
                        ? `No: ${row.noSuccessPct}% (${row.noWins}W/${row.noLosses}L, n=${row.noCompleted})`
                        : 'No: No completed trades (n=0)';
                      return [yesStr, noStr];
                    }
                  }
                }
              },
              scales: {
                x: { ticks: { color: colors.text }, grid: { display: false } },
                y: {
                  min: 0,
                  max: 100,
                  ticks: { color: colors.text, callback: (v) => `${v}%` },
                  grid: { color: colors.grid }
                }
              }
            }
          });
        }
      }

      // 5. Direction Breakdown
      const dirTargets = getTargetGroup(data, filterState.directionRrMode);
      for (const t of dirTargets) {
        for (const dir of ['Long', 'Short']) {
          const dStats = t.directionBreakdown[dir];
          if (dStats && dStats.completedTrades > 0) {
            makeChart(`dir_${t.strategyRrId}_${dir}_Canvas`, {
              type: 'pie',
              data: {
                labels: [`Win (${dStats.winPct}%)`, `Loss (${dStats.lossPct}%)`],
                datasets: [
                  {
                    data: [dStats.winPct, dStats.lossPct],
                    backgroundColor: [colors.success, colors.danger],
                    borderColor: colors.surface,
                    borderWidth: 2
                  }
                ]
              },
              options: {
                responsive: true,
                maintainAspectRatio: false,
                plugins: { legend: { position: 'bottom', labels: { color: colors.text } } }
              }
            });
          }
        }
      }

      // 6. Weekday Breakdown Bar Chart
      const weekdayTargets = getTargetGroup(data, filterState.weekdayRrMode);
      if (weekdayTargets.length > 0) {
        const dayLabels = weekdayTargets[0].weekdayBreakdown.map((d) => d.day);
        const datasets = weekdayTargets.map((t, idx) => ({
          label: `Net R (${t.label})`,
          data: t.weekdayBreakdown.map((d) => d.netR),
          backgroundColor:
            weekdayTargets.length === 1
              ? t.weekdayBreakdown.map((d) =>
                  !d.hasTrades ? '#94a3b8' : d.netR >= 0 ? colors.success : colors.danger
                )
              : CURVE_PALETTE[idx % CURVE_PALETTE.length],
          borderRadius: 4
        }));

        makeChart('weekdayCanvas', {
          type: 'bar',
          data: { labels: dayLabels, datasets },
          options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: {
              legend: { labels: { color: colors.text } },
              tooltip: {
                callbacks: {
                  label: (ctx) => {
                    const targetObj = weekdayTargets[ctx.datasetIndex];
                    const row = targetObj && targetObj.weekdayBreakdown[ctx.dataIndex];
                    if (!row || !row.hasTrades) return `${targetObj.label}: No trades placed on this day`;
                    return `${targetObj.label}: Net ${row.netR}R | Win Rate: ${row.winRate}% (${row.wins}W/${row.losses}L)`;
                  }
                }
              }
            },
            scales: {
              x: { ticks: { color: colors.text }, grid: { display: false } },
              y: {
                ticks: { color: colors.text, callback: (v) => `${v}R` },
                grid: { color: colors.grid }
              }
            }
          }
        });
      }

      // 7. Dedicated Instrument Performance Pie Chart (Win/Loss % only)
      const instDetail = data.instrumentPerformance.selectedDetail;
      if (instDetail && instDetail.kpis.completedTrades > 0) {
        const winPct = instDetail.kpis.winRate;
        const lossPct = Math.round((100 - winPct + Number.EPSILON) * 100) / 100;
        makeChart('instrumentPerfCanvas', {
          type: 'pie',
          data: {
            labels: [`Win (${winPct}%)`, `Loss (${lossPct}%)`],
            datasets: [
              {
                data: [winPct, lossPct],
                backgroundColor: [colors.success, colors.danger],
                borderColor: colors.surface,
                borderWidth: 2
              }
            ]
          },
          options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: {
              legend: { position: 'bottom', labels: { color: colors.text } },
              tooltip: { callbacks: { label: (ctx) => `${ctx.label} — ${ctx.parsed}%` } }
            }
          }
        });
      }

      // 8. Dedicated Timeframe Performance Pie Chart (Win/Loss % only)
      const tfDetail = data.timeframePerformance.selectedDetail;
      if (tfDetail && tfDetail.kpis.completedTrades > 0) {
        const winPct = tfDetail.kpis.winRate;
        const lossPct = Math.round((100 - winPct + Number.EPSILON) * 100) / 100;
        makeChart('timeframePerfCanvas', {
          type: 'pie',
          data: {
            labels: [`Win (${winPct}%)`, `Loss (${lossPct}%)`],
            datasets: [
              {
                data: [winPct, lossPct],
                backgroundColor: [colors.success, colors.danger],
                borderColor: colors.surface,
                borderWidth: 2
              }
            ]
          },
          options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: {
              legend: { position: 'bottom', labels: { color: colors.text } },
              tooltip: { callbacks: { label: (ctx) => `${ctx.label} — ${ctx.parsed}%` } }
            }
          }
        });
      }

      // 9. Win Rate (%) per Session Bar Graph
      const sessRows = (data.currencyAndSession && data.currencyAndSession.sessionBreakdown) || [];
      if (sessRows.length > 0) {
        makeChart('sessionPerfCanvas', {
          type: 'bar',
          data: {
            labels: sessRows.map((s) => `${s.sessionName} (n=${s.setupCount})`),
            datasets: [
              {
                label: 'Win Rate %',
                data: sessRows.map((s) => s.winRate),
                backgroundColor: colors.accent,
                borderRadius: 5
              }
            ]
          },
          options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: {
              legend: { labels: { color: colors.text } },
              tooltip: {
                callbacks: {
                  label: (ctx) => {
                    const row = sessRows[ctx.dataIndex];
                    if (!row) return '';
                    return [
                      `Setup Count: ${row.setupCount}`,
                      `Win Rate: ${row.winRate}% (${row.wins}W / ${row.losses}L)`,
                      `Net R: ${row.netR}R`,
                      `Net P/L: ${row.netPnl}`
                    ];
                  }
                }
              }
            },
            scales: {
              x: { ticks: { color: colors.text }, grid: { display: false } },
              y: {
                min: 0,
                max: 100,
                ticks: { color: colors.text, callback: (v) => `${v}%` },
                grid: { color: colors.grid }
              }
            }
          }
        });
      }
    }

    function renderRuleTableHtml(data) {
      const ruleTargets = getTargetGroup(data, filterState.ruleRrMode);
      if (ruleTargets.length === 0) return '';

      if (ruleTargets.length === 1) {
        const single = ruleTargets[0];
        return `
          <div style="overflow-x:auto; margin-top:14px;">
            <table class="data-table">
              <thead>
                <tr>
                  <th>Rule (${escapeHtml(single.label)})</th>
                  <th>Rule = Yes (Sample &amp; Win %)</th>
                  <th>Rule = No (Sample &amp; Win %)</th>
                </tr>
              </thead>
              <tbody>
                ${single.rulePerformance
                  .map(
                    (r) => `
                  <tr>
                    <td><strong>${escapeHtml(r.ruleName)}</strong>${
                      r.isActive ? '' : ' <span class="text-muted">(Archived)</span>'
                    }</td>
                    <td>${
                      r.yesHasData
                        ? `${r.yesSuccessPct}% (${r.yesWins}W / ${r.yesLosses}L, n=${r.yesCompleted}, Net ${r.yesNetR}R)`
                        : '<span class="text-muted">n=0 completed</span>'
                    }</td>
                    <td>${
                      r.noHasData
                        ? `${r.noSuccessPct}% (${r.noWins}W / ${r.noLosses}L, n=${r.noCompleted}, Net ${r.noNetR}R)`
                        : '<span class="text-muted">n=0 completed</span>'
                    }</td>
                  </tr>`
                  )
                  .join('')}
              </tbody>
            </table>
          </div>
        `;
      }

      return `
        <div style="overflow-x:auto; margin-top:14px;">
          <table class="data-table">
            <thead>
              <tr>
                <th>Rule</th>
                ${ruleTargets.map((t) => `<th>${escapeHtml(t.label)} Yes / No</th>`).join('')}
              </tr>
            </thead>
            <tbody>
              ${data.availableRules
                .map(
                  (rule, rIdx) => `
                <tr>
                  <td><strong>${escapeHtml(rule.ruleName)}</strong>${
                    rule.isActive ? '' : ' <span class="text-muted">(Archived)</span>'
                  }</td>
                  ${ruleTargets
                    .map((t) => {
                      const row = t.rulePerformance[rIdx];
                      if (!row) return '<td class="text-muted">-</td>';
                      const yesText = row.yesHasData
                        ? `Yes: ${row.yesSuccessPct}% (${row.yesWins}W/${row.yesLosses}L, n=${row.yesCompleted})`
                        : 'Yes: n=0';
                      const noText = row.noHasData
                        ? `No: ${row.noSuccessPct}% (${row.noWins}W/${row.noLosses}L, n=${row.noCompleted})`
                        : 'No: n=0';
                      return `<td style="font-size:12px;"><div>${yesText}</div><div class="text-muted">${noText}</div></td>`;
                    })
                    .join('')}
                </tr>`
                )
                .join('')}
            </tbody>
          </table>
        </div>
      `;
    }

    function renderDirectionSectionsHtml(data) {
      const dirTargets = getTargetGroup(data, filterState.directionRrMode);
      return dirTargets
        .map(
          (t) => `
        <div style="${dirTargets.length > 1 ? 'padding:12px; border:1px solid var(--border-color); border-radius:8px; margin-bottom:12px;' : ''}">
          ${
            dirTargets.length > 1
              ? `<div style="font-weight:700; margin-bottom:10px;">R:R Target ${escapeHtml(t.label)}${
                  t.isActive ? '' : ' (Archived)'
                }</div>`
              : ''
          }
          <div class="analytics-grid-2" style="margin-bottom:0;">
            <div>
              <h4 style="margin:0 0 8px; text-align:center;">Long (${escapeHtml(t.label)})</h4>
              ${
                t.directionBreakdown.Long.completedTrades === 0
                  ? '<div class="muted-empty-box">No trades</div>'
                  : `<div class="chart-box-sm"><canvas id="dir_${t.strategyRrId}_Long_Canvas"></canvas></div>
                     <div class="text-muted" style="font-size:12px; text-align:center; margin-top:8px;">
                       ${t.directionBreakdown.Long.wins}W / ${t.directionBreakdown.Long.losses}L · Net ${t.directionBreakdown.Long.netR}R
                     </div>`
              }
            </div>
            <div>
              <h4 style="margin:0 0 8px; text-align:center;">Short (${escapeHtml(t.label)})</h4>
              ${
                t.directionBreakdown.Short.completedTrades === 0
                  ? '<div class="muted-empty-box">No trades</div>'
                  : `<div class="chart-box-sm"><canvas id="dir_${t.strategyRrId}_Short_Canvas"></canvas></div>
                     <div class="text-muted" style="font-size:12px; text-align:center; margin-top:8px;">
                       ${t.directionBreakdown.Short.wins}W / ${t.directionBreakdown.Short.losses}L · Net ${t.directionBreakdown.Short.netR}R
                     </div>`
              }
            </div>
          </div>
        </div>`
        )
        .join('');
    }

    function renderWeekdayCardsHtml(data) {
      const weekdayTargets = getTargetGroup(data, filterState.weekdayRrMode);
      if (weekdayTargets.length === 0) return '';

      if (weekdayTargets.length === 1) {
        const single = weekdayTargets[0];
        return single.weekdayBreakdown
          .map((d) =>
            d.hasTrades
              ? `
          <div class="weekday-cell">
            <strong>${d.day}</strong>
            <span style="font-size:12px;">Trades: ${d.totalTrades} (${d.wins}W/${d.losses}L)</span>
            <span style="font-size:12px;">Win Rate: ${d.winRate}%</span>
            <span class="${d.netR >= 0 ? 'text-success' : 'text-danger'}" style="font-size:12px; font-weight:700;">Net: ${d.netR}R</span>
          </div>`
              : `
          <div class="weekday-cell empty">
            <strong>${d.day}</strong>
            <span style="font-size:12px; margin-top:6px;">No trades placed on this day</span>
          </div>`
          )
          .join('');
      }

      return weekdayTargets[0].weekdayBreakdown
        .map((baseDay, dIdx) => {
          if (!baseDay.hasTrades) {
            return `
              <div class="weekday-cell empty">
                <strong>${baseDay.day}</strong>
                <span style="font-size:12px; margin-top:6px;">No trades placed on this day</span>
              </div>
            `;
          }
          return `
            <div class="weekday-cell">
              <strong>${baseDay.day}</strong>
              <span class="text-muted" style="font-size:11px;">Trades: ${baseDay.totalTrades}</span>
              ${weekdayTargets
                .map((t) => {
                  const row = t.weekdayBreakdown[dIdx];
                  return `<div style="font-size:11px; display:flex; justify-content:space-between; gap:4px;">
                    <span>${escapeHtml(t.label)}:</span>
                    <span class="${row.netR >= 0 ? 'text-success' : 'text-danger'}" style="font-weight:700;">${row.netR}R (${row.winRate}%)</span>
                  </div>`;
                })
                .join('')}
            </div>
          `;
        })
        .join('');
    }

    function renderHtml(data) {
      if (destroyed) return;
      latestPayload = data;

      const allBreakdowns = data.perTargetBreakdowns || [];
      const validIds = new Set(allBreakdowns.map((t) => String(t.strategyRrId)));

      if (data.selectedTarget) {
        filterState.selectedRrId = data.selectedTarget.id;
      }
      if (
        !data.rrComparison.some((c) => c.strategyRrId === Number(filterState.comparisonRrId)) &&
        data.rrComparison.length > 0
      ) {
        filterState.comparisonRrId = data.rrComparison[0].strategyRrId;
      }
      for (const modeKey of ['drawdownRrMode', 'ruleRrMode', 'directionRrMode', 'weekdayRrMode']) {
        if (filterState[modeKey] !== 'all' && !validIds.has(String(filterState[modeKey]))) {
          filterState[modeKey] = 'all';
        }
      }

      const showChartVisibility =
        filterState.phase === 'backtest' || filterState.phase === 'all';
      const k = data.kpis;
      const cs = data.currencyAndSession || {
        netPnlCurrency: 0,
        netRRealized: 0,
        expectancyR: 0,
        expectancyCurrency: 0,
        sessionBreakdown: []
      };
      const cmpEntry =
        data.rrComparison.find((c) => c.strategyRrId === Number(filterState.comparisonRrId)) ||
        data.rrComparison[0];
      const instDetail = data.instrumentPerformance.selectedDetail;
      const tfDetail = data.timeframePerformance.selectedDetail;
      const ddTargets = getTargetGroup(data, filterState.drawdownRrMode);
      const hasAnyDrawdownPoints = ddTargets.some((t) => t.kpis.completedTrades > 0);

      container.innerHTML = `
        <div class="filters-bar">
          <div class="filter-field">
            <label for="anPhase">Phase</label>
            <select id="anPhase" class="form-select">
              <option value="backtest" ${filterState.phase === 'backtest' ? 'selected' : ''}>Backtest</option>
              <option value="forward_test" ${filterState.phase === 'forward_test' ? 'selected' : ''}>Forward Test</option>
              <option value="live" ${filterState.phase === 'live' ? 'selected' : ''}>Live</option>
              <option value="all" ${filterState.phase === 'all' ? 'selected' : ''}>All (With Breakdown)</option>
            </select>
          </div>

          ${
            showChartVisibility
              ? `
          <div class="filter-field">
            <label for="anVisibility">Backtest Chart Visibility</label>
            <select id="anVisibility" class="form-select">
              <option value="all" ${filterState.chartVisibility === 'all' ? 'selected' : ''}>All</option>
              <option value="seen" ${filterState.chartVisibility === 'seen' ? 'selected' : ''}>Seen Only</option>
              <option value="unseen" ${filterState.chartVisibility === 'unseen' ? 'selected' : ''}>Unseen Only</option>
            </select>
          </div>`
              : ''
          }

          <div class="filter-field">
            <label for="anAsset">Instrument / Asset</label>
            <select id="anAsset" class="form-select">
              <option value="">All Assets</option>
              ${data.availableAssets
                .map(
                  (a) =>
                    `<option value="${a.id}" ${Number(filterState.assetId) === a.id ? 'selected' : ''}>${escapeHtml(
                      a.name
                    )}</option>`
                )
                .join('')}
            </select>
          </div>

          <div class="filter-field">
            <label for="anTf">Timeframe</label>
            <select id="anTf" class="form-select">
              <option value="">All Timeframes</option>
              ${data.availableTimeframes
                .map(
                  (t) =>
                    `<option value="${t.id}" ${
                      Number(filterState.timeframeId) === t.id ? 'selected' : ''
                    }>${escapeHtml(t.name)}</option>`
                )
                .join('')}
            </select>
          </div>

          <div class="filter-field">
            <label for="anRrTarget">KPIs &amp; Detail R:R Target</label>
            <select id="anRrTarget" class="form-select">
              ${data.availableTargets
                .map(
                  (r) =>
                    `<option value="${r.id}" ${
                      Number(filterState.selectedRrId) === r.id ? 'selected' : ''
                    }>${escapeHtml(r.label)}${r.isActive ? '' : ' (Archived)'}</option>`
                )
                .join('')}
            </select>
          </div>
        </div>

        ${
          data.phaseBreakdown
            ? `
        <div class="analytics-card">
          <div class="analytics-card-header">
            <h3 class="analytics-card-title">Phase Breakdown (${escapeHtml(
              data.selectedTarget ? data.selectedTarget.label : ''
            )})</h3>
            <span class="text-muted" style="font-size:12px;">Backtest, Forward Test, and Live metrics shown separately</span>
          </div>
          <div style="overflow-x:auto;">
            <table class="data-table">
              <thead>
                <tr>
                  <th>Phase</th>
                  <th>Total Trades</th>
                  <th>Completed</th>
                  <th>Pending</th>
                  <th>Win Rate</th>
                  <th>Net R</th>
                  <th>Expectancy</th>
                  <th>Max DD (R)</th>
                  <th>Max Loss Streak</th>
                </tr>
              </thead>
              <tbody>
                ${data.phaseBreakdown
                  .map(
                    (p) => `
                  <tr>
                    <td><span class="badge badge-${p.phase}">${escapeHtml(p.label)}</span></td>
                    <td>${p.totalTrades}</td>
                    <td>${p.completedTrades} (${p.wins}W / ${p.losses}L)</td>
                    <td>${p.pending}</td>
                    <td>${p.winRate}%</td>
                    <td class="${p.netR >= 0 ? 'text-success' : 'text-danger'}"><strong>${p.netR}R</strong></td>
                    <td>${p.expectancy}R</td>
                    <td>${p.maxDrawdown}R</td>
                    <td>${p.maxLosingStreak}</td>
                  </tr>`
                  )
                  .join('')}
              </tbody>
            </table>
          </div>
        </div>`
            : ''
        }

        <div class="kpi-grid-6">
          <div class="stat-card">
            <div class="stat-label">Total Trades</div>
            <div class="stat-value">${k.totalTrades}</div>
            <div class="stat-sub">${k.completedTrades} completed · ${k.pending} pending</div>
          </div>
          <div class="stat-card">
            <div class="stat-label">Win Rate %</div>
            <div class="stat-value">${k.winRate}%</div>
            <div class="stat-sub">${k.wins}W / ${k.losses}L</div>
          </div>
          <div class="stat-card">
            <div class="stat-label">Net R</div>
            <div class="stat-value ${k.netR >= 0 ? 'text-success' : 'text-danger'}">${k.netR}R</div>
            <div class="stat-sub">Target ${escapeHtml(data.selectedTarget ? data.selectedTarget.label : '-')}</div>
          </div>
          <div class="stat-card">
            <div class="stat-label">Expectancy (R)</div>
            <div class="stat-value">${cs.expectancyR}R</div>
            <div class="stat-sub">Target Exp: ${k.expectancy}R</div>
          </div>
          <div class="stat-card">
            <div class="stat-label">Net P/L (Currency)</div>
            <div class="stat-value ${cs.netPnlCurrency >= 0 ? 'text-success' : 'text-danger'}">${cs.netPnlCurrency}</div>
            <div class="stat-sub">Exp: ${cs.expectancyCurrency} / trade</div>
          </div>
          <div class="stat-card">
            <div class="stat-label">Max DD / Streak</div>
            <div class="stat-value text-danger">${k.maxDrawdown}R</div>
            <div class="stat-sub">Max losing streak: ${k.maxLosingStreak}</div>
          </div>
        </div>

        <div class="analytics-card">
          <div class="analytics-card-header">
            <h3 class="analytics-card-title">Win Rate (%) per Session</h3>
            <span class="text-muted" style="font-size:12px;">Hover bars for Setup Count, Win Rate %, Net R, and Net P/L</span>
          </div>
          ${
            cs.sessionBreakdown.length === 0
              ? '<div class="muted-empty-box">No trades available for session breakdown</div>'
              : '<div class="chart-box-sm"><canvas id="sessionPerfCanvas"></canvas></div>'
          }
        </div>

        <div class="analytics-card">
          <div class="analytics-card-header">
            <h3 class="analytics-card-title">Cumulative Equity Curve</h3>
            <div class="segmented-control">
              <button type="button" class="segmented-btn eq-mode-btn ${
                filterState.equityMode === 'selected' ? 'active' : ''
              }" data-mode="selected">Selected Target (${escapeHtml(
        data.selectedTarget ? data.selectedTarget.label : ''
      )})</button>
              <button type="button" class="segmented-btn eq-mode-btn ${
                filterState.equityMode === 'all' ? 'active' : ''
              }" data-mode="all">Compare All Targets</button>
            </div>
          </div>
          ${
            k.completedTrades === 0
              ? '<div class="muted-empty-box">No completed trades available for equity curve</div>'
              : '<div class="chart-box"><canvas id="equityCurveCanvas"></canvas></div>'
          }
        </div>

        <div class="analytics-grid-2">
          <div class="analytics-card" style="margin-bottom:0;">
            <div class="analytics-card-header">
              <h3 class="analytics-card-title">R:R Comparison</h3>
              <div class="segmented-control" style="flex-wrap:wrap;">
                ${data.rrComparison
                  .map(
                    (c) =>
                      `<button type="button" class="segmented-btn rr-cmp-btn ${
                        c.strategyRrId === Number(filterState.comparisonRrId) ? 'active' : ''
                      }" data-rr-id="${c.strategyRrId}">${escapeHtml(c.label)}</button>`
                  )
                  .join('')}
              </div>
            </div>
            ${
              !cmpEntry || cmpEntry.completedTrades === 0
                ? '<div class="muted-empty-box">No completed trades for this R:R target</div>'
                : `<div class="chart-box-sm"><canvas id="rrComparisonCanvas"></canvas></div>
                   <div class="text-muted" style="font-size:12px; margin-top:10px; text-align:center;">
                     ${cmpEntry.wins} Wins (${cmpEntry.winPct}%) · ${cmpEntry.losses} Losses (${cmpEntry.lossPct}%) · ${cmpEntry.pending} Pending excluded · Net: ${cmpEntry.netR}R
                   </div>`
            }
          </div>

          <div class="analytics-card" style="margin-bottom:0;">
            <div class="analytics-card-header">
              <h3 class="analytics-card-title">Drawdown Visualization</h3>
              ${renderRatioToggleButtons(allBreakdowns, filterState.drawdownRrMode, 'dd-rr-btn')}
            </div>
            ${
              !hasAnyDrawdownPoints
                ? '<div class="muted-empty-box">No completed trades available for drawdown</div>'
                : '<div class="chart-box-sm"><canvas id="drawdownCanvas"></canvas></div>'
            }
          </div>
        </div>

        <div class="analytics-card" style="margin-top:16px;">
          <div class="analytics-card-header">
            <div>
              <h3 class="analytics-card-title">Performance Per Rule</h3>
              <span class="text-muted" style="font-size:12px;">Rule Success % = Winning trades with Yes / Completed trades with Yes × 100 (Pending excluded)</span>
            </div>
            <div style="display:flex; gap:8px; flex-wrap:wrap; align-items:center;">
              ${
                data.availableRules.length > 0
                  ? `<div class="segmented-control" style="flex-wrap:wrap;">
                      <button type="button" class="segmented-btn rule-filter-btn ${
                        filterState.ruleFilterMode === 'all' ? 'active' : ''
                      }" data-rule-id="all">All Rules</button>
                      ${data.availableRules
                        .map(
                          (r) =>
                            `<button type="button" class="segmented-btn rule-filter-btn ${
                              String(filterState.ruleFilterMode) === String(r.id) ? 'active' : ''
                            }" data-rule-id="${r.id}">${escapeHtml(r.ruleName)}</button>`
                        )
                        .join('')}
                    </div>`
                  : ''
              }
              ${renderRatioToggleButtons(allBreakdowns, filterState.ruleRrMode, 'rule-rr-btn')}
            </div>
          </div>
          ${
            data.availableRules.length === 0
              ? '<div class="muted-empty-box">No Boolean rules configured for this strategy</div>'
              : `
            <div class="chart-box"><canvas id="rulePerfCanvas"></canvas></div>
            ${renderRuleTableHtml(data)}`
          }
        </div>

        <div class="analytics-card">
          <div class="analytics-card-header">
            <h3 class="analytics-card-title">Direction Breakdown</h3>
            ${renderRatioToggleButtons(allBreakdowns, filterState.directionRrMode, 'dir-rr-btn')}
          </div>
          ${renderDirectionSectionsHtml(data)}
        </div>

        <div class="analytics-card">
          <div class="analytics-card-header">
            <h3 class="analytics-card-title">Day of the Week Breakdown</h3>
            ${renderRatioToggleButtons(allBreakdowns, filterState.weekdayRrMode, 'weekday-rr-btn')}
          </div>
          <div class="chart-box-sm"><canvas id="weekdayCanvas"></canvas></div>
          <div class="weekday-grid">${renderWeekdayCardsHtml(data)}</div>
        </div>

        <div class="analytics-grid-2">
          <div class="analytics-card" style="margin-bottom:0;">
            <div class="analytics-card-header">
              <h3 class="analytics-card-title">Performance Per Instrument</h3>
              <select id="instSectionSelect" class="form-select" style="width:auto; min-width:140px;">
                ${data.availableAssets
                  .map(
                    (a) =>
                      `<option value="${a.id}" ${
                        Number(filterState.instrumentSectionAssetId) === a.id ? 'selected' : ''
                      }>${escapeHtml(a.name)}</option>`
                  )
                  .join('')}
              </select>
            </div>
            ${
              !instDetail || instDetail.kpis.completedTrades === 0
                ? '<div class="muted-empty-box">No completed trades for selected instrument</div>'
                : `
              <div class="chip-list" style="margin-bottom:10px;">
                <span class="chip">Trades: ${instDetail.kpis.totalTrades}</span>
                <span class="chip">Win Rate: ${instDetail.kpis.winRate}%</span>
                <span class="chip">Net R: ${instDetail.kpis.netR}R</span>
                <span class="chip">Expectancy: ${instDetail.kpis.expectancy}R</span>
                <span class="chip">Max DD: ${instDetail.kpis.maxDrawdown}R</span>
              </div>
              <div class="chart-box-sm"><canvas id="instrumentPerfCanvas"></canvas></div>`
            }
          </div>

          <div class="analytics-card" style="margin-bottom:0;">
            <div class="analytics-card-header">
              <h3 class="analytics-card-title">Performance Per Timeframe</h3>
              <select id="tfSectionSelect" class="form-select" style="width:auto; min-width:140px;">
                ${data.availableTimeframes
                  .map(
                    (t) =>
                      `<option value="${t.id}" ${
                        Number(filterState.timeframeSectionId) === t.id ? 'selected' : ''
                      }>${escapeHtml(t.name)}</option>`
                  )
                  .join('')}
              </select>
            </div>
            ${
              !tfDetail || tfDetail.kpis.completedTrades === 0
                ? '<div class="muted-empty-box">No completed trades for selected timeframe</div>'
                : `
              <div class="chip-list" style="margin-bottom:10px;">
                <span class="chip">Trades: ${tfDetail.kpis.totalTrades}</span>
                <span class="chip">Win Rate: ${tfDetail.kpis.winRate}%</span>
                <span class="chip">Net R: ${tfDetail.kpis.netR}R</span>
                <span class="chip">Expectancy: ${tfDetail.kpis.expectancy}R</span>
                <span class="chip">Max DD: ${tfDetail.kpis.maxDrawdown}R</span>
              </div>
              <div class="chart-box-sm"><canvas id="timeframePerfCanvas"></canvas></div>`
            }
          </div>
        </div>
      `;

      // Bind filter listeners
      container.querySelector('#anPhase').addEventListener('change', (e) => {
        filterState.phase = e.target.value;
        if (filterState.phase !== 'backtest' && filterState.phase !== 'all') {
          filterState.chartVisibility = 'all';
        }
        loadAnalytics();
      });

      const visSelect = container.querySelector('#anVisibility');
      if (visSelect) {
        visSelect.addEventListener('change', (e) => {
          filterState.chartVisibility = e.target.value;
          loadAnalytics();
        });
      }

      container.querySelector('#anAsset').addEventListener('change', (e) => {
        filterState.assetId = e.target.value;
        loadAnalytics();
      });

      container.querySelector('#anTf').addEventListener('change', (e) => {
        filterState.timeframeId = e.target.value;
        loadAnalytics();
      });

      container.querySelector('#anRrTarget').addEventListener('change', (e) => {
        filterState.selectedRrId = Number(e.target.value);
        filterState.comparisonRrId = Number(e.target.value);
        loadAnalytics();
      });

      container.querySelectorAll('.eq-mode-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
          filterState.equityMode = btn.dataset.mode;
          renderHtml(latestPayload);
        });
      });

      container.querySelectorAll('.rr-cmp-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
          filterState.comparisonRrId = Number(btn.dataset.rrId);
          renderHtml(latestPayload);
        });
      });

      const bindSectionRatioToggle = (selector, stateKey) => {
        container.querySelectorAll(selector).forEach((btn) => {
          btn.addEventListener('click', () => {
            filterState[stateKey] = btn.dataset.rrMode;
            renderHtml(latestPayload);
          });
        });
      };

      bindSectionRatioToggle('.dd-rr-btn', 'drawdownRrMode');
      bindSectionRatioToggle('.rule-rr-btn', 'ruleRrMode');
      bindSectionRatioToggle('.dir-rr-btn', 'directionRrMode');
      bindSectionRatioToggle('.weekday-rr-btn', 'weekdayRrMode');

      container.querySelectorAll('.rule-filter-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
          filterState.ruleFilterMode = btn.dataset.ruleId;
          renderHtml(latestPayload);
        });
      });

      container.querySelector('#instSectionSelect').addEventListener('change', (e) => {
        filterState.instrumentSectionAssetId = Number(e.target.value);
        loadAnalytics();
      });

      container.querySelector('#tfSectionSelect').addEventListener('change', (e) => {
        filterState.timeframeSectionId = Number(e.target.value);
        loadAnalytics();
      });

      renderAllCharts(data);
    }

    async function loadAnalytics() {
      const seq = ++fetchSeq;
      try {
        const data = await window.api.analytics.getStrategyAnalytics({
          strategyId: strategy.id,
          phase: filterState.phase,
          chartVisibility: filterState.chartVisibility,
          assetId: filterState.assetId || null,
          timeframeId: filterState.timeframeId || null,
          selectedRrId: filterState.selectedRrId || null,
          instrumentSectionAssetId: filterState.instrumentSectionAssetId || null,
          timeframeSectionId: filterState.timeframeSectionId || null
        });
        if (seq !== fetchSeq || destroyed) return;
        renderHtml(data);
      } catch (err) {
        if (seq !== fetchSeq || destroyed) return;
        toast.show(err.message || 'Failed to compute analytics.', 'error');
      }
    }

    const onThemeChange = () => {
      if (!destroyed && latestPayload) {
        renderAllCharts(latestPayload);
      }
    };
    window.addEventListener('traderz:themechange', onThemeChange);

    loadAnalytics();

    return () => {
      destroyed = true;
      window.removeEventListener('traderz:themechange', onThemeChange);
      destroyAllCharts();
    };
  }

  window.TraderZ.analyticsView = { render: renderAnalyticsView };
})();
