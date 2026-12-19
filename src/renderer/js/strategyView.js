window.TraderZ = window.TraderZ || {};

(function () {
  async function renderStrategyView(container, { strategyId, onBackToDashboard }) {
    const { utils, toast, modal } = window.TraderZ;
    const { escapeHtml } = utils;

    let workspace = 'trades'; // 'trades' | 'charts'
    let strategy = null;
    let analyticsCleanup = null;

    async function loadStrategyAndRender() {
      try {
        strategy = await window.api.strategies.get(strategyId);
        render();
      } catch (err) {
        toast.show(err.message || 'Failed to load strategy.', 'error');
        onBackToDashboard();
      }
    }

    function destroyActiveAnalytics() {
      if (typeof analyticsCleanup === 'function') {
        analyticsCleanup();
        analyticsCleanup = null;
      }
    }

    function renderWorkspaceContent() {
      destroyActiveAnalytics();
      const wsMount = container.querySelector('#strategyWorkspaceMount');
      if (!wsMount) return;
      wsMount.innerHTML = '';

      if (workspace === 'trades') {
        window.TraderZ.tradesWorkspace.render(wsMount, {
          strategy,
          onTradesUpdated: async () => {
            strategy = await window.api.strategies.get(strategy.id);
            renderOverviewBadgesOnly();
          }
        });
      } else {
        analyticsCleanup = window.TraderZ.analyticsView.render(wsMount, {
          strategy
        });
      }
    }

    function renderOverviewBadgesOnly() {
      const countsEl = container.querySelector('#strategyHeaderCounts');
      if (!countsEl || !strategy) return;
      countsEl.innerHTML = `
        <span class="badge badge-backtest">Backtest: ${strategy.tradeCounts.backtest}</span>
        <span class="badge badge-forward_test">Forward Test: ${strategy.tradeCounts.forwardTest}</span>
        <span class="badge badge-live">Live: ${strategy.tradeCounts.live}</span>
      `;
    }

    function render() {
      destroyActiveAnalytics();
      container.innerHTML = `
        <div class="page-header" style="margin-bottom:14px;">
          <div style="display:flex; align-items:center; gap:12px;">
            <button type="button" id="backToDashboardBtn" class="btn btn-secondary btn-sm">← Dashboard</button>
            <div>
              <h1 class="page-title">${escapeHtml(strategy.name)}</h1>
              <div class="chip-list" id="strategyHeaderCounts" style="margin-top:4px;"></div>
            </div>
          </div>
          <div style="display:flex; gap:8px;">
            <button type="button" id="editStrategyBtn" class="btn btn-secondary">Edit Strategy</button>
            <button type="button" id="deleteStrategyBtn" class="btn btn-ghost text-danger">Delete Strategy</button>
          </div>
        </div>

        <div class="strategy-overview-bar">
          <div class="overview-header">
            <div style="flex:1;">
              <span class="badge badge-market">${escapeHtml(strategy.marketName)}</span>
              ${
                strategy.description
                  ? `<p class="page-subtitle" style="margin-top:8px; white-space:pre-wrap;">${escapeHtml(strategy.description)}</p>`
                  : ''
              }
            </div>
          </div>

          <div class="overview-meta-grid">
            <div class="overview-meta-item">
              <span class="overview-meta-label">Assets</span>
              <div class="chip-list">
                ${strategy.assets.map((a) => `<span class="chip">${escapeHtml(a.name)}</span>`).join('')}
              </div>
            </div>
            <div class="overview-meta-item">
              <span class="overview-meta-label">Timeframes</span>
              <div class="chip-list">
                ${strategy.timeframes.map((t) => `<span class="chip">${escapeHtml(t.name)}</span>`).join('')}
              </div>
            </div>
            <div class="overview-meta-item">
              <span class="overview-meta-label">R:R Targets</span>
              <div class="chip-list">
                ${strategy.rrTargets.map((r) => `<span class="chip">${escapeHtml(r.label)}</span>`).join('')}
              </div>
            </div>
            <div class="overview-meta-item">
              <span class="overview-meta-label">Custom Boolean Rules</span>
              <div class="chip-list">
                ${
                  strategy.rules.length === 0
                    ? '<span class="text-muted" style="font-size:12px;">None configured</span>'
                    : strategy.rules
                        .map((ru) => `<span class="chip">${escapeHtml(ru.ruleName)}</span>`)
                        .join('')
                }
              </div>
            </div>
          </div>
        </div>

        <div class="workspace-switcher">
          <div class="segmented-control" role="tablist" aria-label="Primary Strategy Workspace">
            <button type="button" id="wsTradesBtn" class="segmented-btn ${
              workspace === 'trades' ? 'active' : ''
            }">Trades</button>
            <button type="button" id="wsChartsBtn" class="segmented-btn ${
              workspace === 'charts' ? 'active' : ''
            }">Charts</button>
          </div>
        </div>

        <div id="strategyWorkspaceMount"></div>
      `;

      renderOverviewBadgesOnly();

      container.querySelector('#backToDashboardBtn').addEventListener('click', () => {
        destroyActiveAnalytics();
        onBackToDashboard();
      });

      container.querySelector('#editStrategyBtn').addEventListener('click', () => {
        window.TraderZ.strategyModal.open({
          existingStrategy: strategy,
          onSaved: (updated) => {
            strategy = updated;
            render();
          }
        });
      });

      container.querySelector('#deleteStrategyBtn').addEventListener('click', async () => {
        const ok = await modal.confirm({
          title: `Delete "${strategy.name}"`,
          message:
            'Deleting this strategy will permanently delete all of its trades and screenshots. This action cannot be undone.',
          confirmText: 'Delete Strategy',
          danger: true
        });
        if (!ok) return;

        try {
          await window.api.strategies.delete(strategy.id);
          toast.show(`Strategy "${strategy.name}" deleted.`, 'success');
          destroyActiveAnalytics();
          onBackToDashboard();
        } catch (err) {
          toast.show(err.message || 'Failed to delete strategy.', 'error');
        }
      });

      container.querySelector('#wsTradesBtn').addEventListener('click', () => {
        if (workspace === 'trades') return;
        workspace = 'trades';
        container.querySelector('#wsTradesBtn').classList.add('active');
        container.querySelector('#wsChartsBtn').classList.remove('active');
        renderWorkspaceContent();
      });

      container.querySelector('#wsChartsBtn').addEventListener('click', () => {
        if (workspace === 'charts') return;
        workspace = 'charts';
        container.querySelector('#wsChartsBtn').classList.add('active');
        container.querySelector('#wsTradesBtn').classList.remove('active');
        renderWorkspaceContent();
      });

      renderWorkspaceContent();
    }

    await loadStrategyAndRender();

    return () => {
      destroyActiveAnalytics();
    };
  }

  window.TraderZ.strategyView = { render: renderStrategyView };
})();
