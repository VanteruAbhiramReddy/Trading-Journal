window.TraderZ = window.TraderZ || {};

(function () {
  async function renderDashboardView(container, { onOpenStrategy }) {
    const { utils, toast } = window.TraderZ;
    const { escapeHtml } = utils;

    async function loadAndRender() {
      let summary = null;
      let strategies = [];
      try {
        [summary, strategies] = await Promise.all([
          window.api.dashboard.getSummary(),
          window.api.strategies.list()
        ]);
      } catch (err) {
        toast.show(err.message || 'Failed to load dashboard.', 'error');
        return;
      }

      container.innerHTML = `
        <div class="page-header">
          <div>
            <h1 class="page-title">Trading Dashboard</h1>
            <p class="page-subtitle">Manage your trading strategies, backtests, forward tests, and live execution</p>
          </div>
          <button type="button" id="createStrategyBtn" class="btn btn-primary">+ Create Strategy</button>
        </div>

        <div class="stats-grid-5">
          <div class="stat-card">
            <div class="stat-label">Total Strategies</div>
            <div class="stat-value">${summary.totalStrategies}</div>
          </div>
          <div class="stat-card">
            <div class="stat-label">Total Notes</div>
            <div class="stat-value">${summary.totalNotes}</div>
          </div>
          <div class="stat-card">
            <div class="stat-label">Backtest Trades</div>
            <div class="stat-value">${summary.backtestCount}</div>
          </div>
          <div class="stat-card">
            <div class="stat-label">Forward-Test Trades</div>
            <div class="stat-value">${summary.forwardTestCount}</div>
          </div>
          <div class="stat-card">
            <div class="stat-label">Live Trades</div>
            <div class="stat-value">${summary.liveCount}</div>
          </div>
        </div>

        ${
          strategies.length === 0
            ? `
          <div class="empty-state">
            <h3>No strategies created yet</h3>
            <p>Create your first strategy to configure markets, assets, timeframes, R:R targets, and Boolean rules.</p>
            <button type="button" id="emptyCreateStrategyBtn" class="btn btn-primary">+ Create Strategy</button>
          </div>`
            : `
          <div class="strategies-grid">
            ${strategies
              .map(
                (s) => `
              <div class="strategy-card" data-strategy-id="${s.id}" role="button" tabindex="0">
                <div class="strategy-card-top">
                  <h3 class="strategy-card-title">${escapeHtml(s.name)}</h3>
                  <span class="badge badge-market">${escapeHtml(s.marketName)}</span>
                </div>
                ${
                  s.description
                    ? `<p class="strategy-card-desc">${escapeHtml(s.description)}</p>`
                    : ''
                }
                <div class="strategy-meta-row">
                  <div><strong>Assets:</strong> ${escapeHtml(s.assets.map((a) => a.name).join(', '))}</div>
                  <div><strong>Timeframes:</strong> ${escapeHtml(
                    s.timeframes.map((t) => t.name).join(', ')
                  )}</div>
                </div>
                <div class="strategy-card-footer">
                  <span><strong>${s.tradeCounts.total}</strong> total trades</span>
                  <div class="chip-list">
                    <span class="badge badge-backtest">BT: ${s.tradeCounts.backtest}</span>
                    <span class="badge badge-forward_test">FT: ${s.tradeCounts.forwardTest}</span>
                    <span class="badge badge-live">Live: ${s.tradeCounts.live}</span>
                  </div>
                </div>
              </div>`
              )
              .join('')}
          </div>`
        }
      `;

      const openCreate = () => {
        window.TraderZ.strategyModal.open({
          existingStrategy: null,
          onSaved: () => loadAndRender()
        });
      };

      container.querySelector('#createStrategyBtn').addEventListener('click', openCreate);
      const emptyBtn = container.querySelector('#emptyCreateStrategyBtn');
      if (emptyBtn) emptyBtn.addEventListener('click', openCreate);

      container.querySelectorAll('.strategy-card').forEach((card) => {
        const openIt = () => onOpenStrategy(Number(card.dataset.strategyId));
        card.addEventListener('click', openIt);
        card.addEventListener('keydown', (e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            openIt();
          }
        });
      });
    }

    await loadAndRender();
  }

  window.TraderZ.dashboardView = { render: renderDashboardView };
})();
