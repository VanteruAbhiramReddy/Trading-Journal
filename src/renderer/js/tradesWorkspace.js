window.TraderZ = window.TraderZ || {};

(function () {
  function openTradeDetailModal({ trade, strategy, onChanged }) {
    const { modal, toast, utils } = window.TraderZ;
    const { escapeHtml, formatPhaseLabel, getMediaUrl } = utils;

    const body = document.createElement('div');
    const footer = document.createElement('div');
    footer.style.display = 'flex';
    footer.style.justifyContent = 'space-between';
    footer.style.width = '100%';

    const leftActions = document.createElement('div');
    leftActions.style.display = 'flex';
    leftActions.style.gap = '8px';

    const editBtn = document.createElement('button');
    editBtn.type = 'button';
    editBtn.className = 'btn btn-primary';
    editBtn.textContent = 'Edit Trade';

    const deleteBtn = document.createElement('button');
    deleteBtn.type = 'button';
    deleteBtn.className = 'btn btn-danger';
    deleteBtn.textContent = 'Delete Trade';

    leftActions.appendChild(editBtn);
    leftActions.appendChild(deleteBtn);

    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'btn btn-secondary';
    closeBtn.textContent = 'Close';

    footer.appendChild(leftActions);
    footer.appendChild(closeBtn);

    const visLabel =
      trade.phase === 'backtest'
        ? trade.chartVisibility === 'seen'
          ? 'Seen Historical Chart'
          : 'Unseen Historical Chart'
        : 'N/A';

    const tradeImages =
      Array.isArray(trade.images) && trade.images.length > 0
        ? trade.images.map((i) => i.imagePath)
        : trade.screenshotPath
          ? [trade.screenshotPath]
          : [];

    const screenshotHtml =
      tradeImages.length > 0
        ? `<div style="display:flex; flex-direction:column; gap:12px;">
            ${tradeImages
              .map(
                (imgPath, idx) =>
                  `<img
                     src="${getMediaUrl(imgPath, trade.updatedAt)}"
                     alt="Trade ${escapeHtml(trade.tradeCode)} Screenshot ${idx + 1}"
                     class="screenshot-detail-img"
                     onerror="this.outerHTML='<div class=\\'empty-state\\' style=\\'padding:24px;\\'>Screenshot file is missing or unreadable on disk.</div>'"
                   />`
              )
              .join('')}
           </div>`
        : `<div class="empty-state" style="padding:24px;">No screenshots attached to this trade.</div>`;

    body.innerHTML = `
      <div style="display:flex; align-items:center; justify-content:space-between; flex-wrap:wrap; gap:10px; margin-bottom:16px;">
        <div style="display:flex; align-items:center; gap:10px;">
          <span class="trade-code" style="font-size:18px;">${escapeHtml(trade.tradeCode)}</span>
          <span class="badge badge-${escapeHtml(trade.phase)}">${escapeHtml(formatPhaseLabel(trade.phase))}</span>
          <span class="badge badge-neutral">${escapeHtml(trade.direction)}</span>
        </div>
        <span class="text-muted">${escapeHtml(trade.strategyName)}</span>
      </div>

      <div class="overview-meta-grid" style="margin-top:0; padding-top:0; border-top:none; margin-bottom:16px;">
        <div class="overview-meta-item">
          <span class="overview-meta-label">Date &amp; Time</span>
          <span>${escapeHtml(trade.tradeDate)} · ${escapeHtml(trade.tradeTimeDisplay)}</span>
        </div>
        <div class="overview-meta-item">
          <span class="overview-meta-label">Day</span>
          <span>${escapeHtml(trade.tradeDay)}</span>
        </div>
        <div class="overview-meta-item">
          <span class="overview-meta-label">Asset &amp; Timeframe</span>
          <span>${escapeHtml(trade.assetName)} · ${escapeHtml(trade.timeframeName)}</span>
        </div>
        <div class="overview-meta-item">
          <span class="overview-meta-label">Market &amp; Session</span>
          <span>${escapeHtml(trade.marketName || 'Unassigned')} · ${escapeHtml(trade.sessionName || 'Unassigned')}</span>
        </div>
        <div class="overview-meta-item">
          <span class="overview-meta-label">Risk / Realized R / P&amp;L</span>
          <span>
            Risk: ${trade.riskAmount !== null && trade.riskAmount !== undefined ? trade.riskAmount : '-'} ·
            R: ${trade.rrRatio !== null && trade.rrRatio !== undefined ? `${trade.rrRatio}R` : '-'} ·
            P/L: ${trade.pnlAmount !== null && trade.pnlAmount !== undefined ? trade.pnlAmount : '-'}
            ${trade.pnlPerR !== null && trade.pnlPerR !== undefined ? ` (${trade.pnlPerR}/R)` : ''}
          </span>
        </div>
        ${
          trade.phase === 'backtest'
            ? `<div class="overview-meta-item">
                <span class="overview-meta-label">Chart Visibility</span>
                <span>${escapeHtml(visLabel)}</span>
               </div>`
            : ''
        }
      </div>

      <div class="form-row-2" style="margin-bottom:16px;">
        <div class="section-card" style="padding:14px;">
          <h4 class="section-title" style="font-size:14px;">R:R Results</h4>
          ${
            trade.rrResults.length === 0
              ? '<span class="text-muted">None</span>'
              : `<div class="chip-list">
                  ${trade.rrResults
                    .map(
                      (r) =>
                        `<span class="badge badge-${r.result.toLowerCase()}">${escapeHtml(
                          r.label
                        )}: ${escapeHtml(r.result)}${
                          r.riskAmount !== null && r.riskAmount !== undefined ? ` · Risk ${r.riskAmount}` : ''
                        }${
                          r.pnlAmount !== null && r.pnlAmount !== undefined ? ` · P/L ${r.pnlAmount}` : ''
                        }${r.isActive ? '' : ' (Archived)'}</span>`
                    )
                    .join('')}
                </div>`
          }
        </div>

        <div class="section-card" style="padding:14px;">
          <h4 class="section-title" style="font-size:14px;">Boolean Rule Evaluations</h4>
          ${
            trade.ruleResults.length === 0
              ? '<span class="text-muted">No rules evaluated</span>'
              : `<div style="display:flex; flex-direction:column; gap:6px;">
                  ${trade.ruleResults
                    .map(
                      (ru) =>
                        `<div style="display:flex; justify-content:space-between; font-size:13px;">
                          <span>${escapeHtml(ru.ruleName)}${ru.isActive ? '' : ' <span class="text-muted">(Archived)</span>'}</span>
                          <span class="badge ${ru.evaluation === 'Yes' ? 'badge-win' : 'badge-loss'}">${escapeHtml(
                            ru.evaluation
                          )}</span>
                        </div>`
                    )
                    .join('')}
                </div>`
          }
        </div>
      </div>

      <div style="margin-bottom:16px;">
        <div class="overview-meta-label" style="margin-bottom:8px;">Chart Screenshots (${tradeImages.length})</div>
        ${screenshotHtml}
      </div>

      <div>
        <div class="overview-meta-label" style="margin-bottom:6px;">Personal Notes</div>
        <div class="section-card" style="padding:12px; white-space:pre-wrap; min-height:54px;">${
          trade.personalNotes
            ? escapeHtml(trade.personalNotes)
            : '<span class="text-muted">No personal notes recorded.</span>'
        }</div>
      </div>
    `;

    const modalRef = modal.open({
      title: `Trade Detail — ${trade.tradeCode}`,
      bodyEl: body,
      footerEl: footer,
      size: 'lg'
    });

    closeBtn.addEventListener('click', () => modalRef.close());

    editBtn.addEventListener('click', () => {
      modalRef.close();
      window.TraderZ.tradeFormModal.open({
        strategies: null,
        defaultStrategyId: strategy.id,
        phase: trade.phase,
        existingTrade: trade,
        onSaved: () => {
          if (typeof onChanged === 'function') onChanged();
        }
      });
    });

    deleteBtn.addEventListener('click', async () => {
      const ok = await modal.confirm({
        title: `Delete ${trade.tradeCode}`,
        message: `Are you sure you want to permanently delete trade ${trade.tradeCode} and its screenshot?`,
        confirmText: 'Delete Trade',
        danger: true
      });
      if (!ok) return;

      try {
        await window.api.trades.delete(trade.id);
        toast.show(`Trade ${trade.tradeCode} deleted.`, 'success');
        modalRef.close();
        if (typeof onChanged === 'function') onChanged();
      } catch (err) {
        toast.show(err.message || 'Failed to delete trade.', 'error');
      }
    });
  }

  function renderTradesWorkspace(container, { strategy, onTradesUpdated }) {
    const { utils, toast } = window.TraderZ;
    const { escapeHtml, formatPhaseLabel, getMediaUrl, debounce } = utils;

    const filterState = {
      phase: 'backtest',
      viewMode: 'tile', // 'tile' | 'grid'
      marketId: '',
      sessionId: '',
      assetId: '',
      timeframeId: '',
      direction: '',
      rrTargetId: '',
      rrResult: '',
      searchCode: '',
      tradeDate: '',
      chartVisibility: 'all'
    };

    let trades = [];
    let allMarkets = [];
    let allSessions = [];
    let activeLoadSeq = 0;

    Promise.all([window.api.markets.list(), window.api.sessions.list()])
      .then(([m, s]) => {
        allMarkets = m || [];
        allSessions = s || [];
        renderFilters();
      })
      .catch(() => {});

    container.innerHTML = `
      <div class="workspace-switcher" style="margin-bottom:14px;">
        <div class="segmented-control" role="tablist" aria-label="Trade Phase Selector">
          <button type="button" class="segmented-btn phase-btn active" data-phase="backtest">Backtesting Data</button>
          <button type="button" class="segmented-btn phase-btn" data-phase="forward_test">Forward Testing Data</button>
          <button type="button" class="segmented-btn phase-btn" data-phase="live">Live Data</button>
          <button type="button" class="segmented-btn phase-btn" data-phase="all">All</button>
        </div>

        <div style="display:flex; align-items:center; gap:10px; flex-wrap:wrap;">
          <div class="segmented-control" aria-label="Layout Mode">
            <button type="button" class="segmented-btn layout-btn active" data-layout="tile">Tile View</button>
            <button type="button" class="segmented-btn layout-btn" data-layout="grid">Grid View</button>
          </div>
          <button type="button" id="logTradeBtn" class="btn btn-primary">+ Log Trade</button>
        </div>
      </div>

      <div id="tradesFiltersBar" class="filters-bar"></div>
      <div id="tradesListContainer"></div>
    `;

    const filtersBar = container.querySelector('#tradesFiltersBar');
    const listContainer = container.querySelector('#tradesListContainer');
    const logTradeBtn = container.querySelector('#logTradeBtn');

    function updateLogButtonVisibility() {
      if (filterState.phase === 'all') {
        logTradeBtn.textContent = '+ Log Backtest Trade';
      } else {
        logTradeBtn.textContent = `+ Log ${formatPhaseLabel(filterState.phase)} Trade`;
      }
    }

    function renderFilters() {
      const showVis = filterState.phase === 'backtest' || filterState.phase === 'all';
      filtersBar.innerHTML = `
        <div class="filter-field">
          <label for="fSearchCode">Trade ID</label>
          <input id="fSearchCode" type="text" class="form-input" placeholder="e.g. T-0001" value="${escapeHtml(
            filterState.searchCode
          )}" />
        </div>
        <div class="filter-field">
          <label for="fMarket">Market</label>
          <select id="fMarket" class="form-select">
            <option value="">All Markets</option>
            ${allMarkets
              .map(
                (m) =>
                  `<option value="${m.id}" ${Number(filterState.marketId) === m.id ? 'selected' : ''}>${escapeHtml(
                    m.name
                  )}</option>`
              )
              .join('')}
          </select>
        </div>
        <div class="filter-field">
          <label for="fSession">Session</label>
          <select id="fSession" class="form-select">
            <option value="">All Sessions</option>
            ${allSessions
              .filter((s) => !filterState.marketId || s.marketId === Number(filterState.marketId))
              .map(
                (s) =>
                  `<option value="${s.id}" ${Number(filterState.sessionId) === s.id ? 'selected' : ''}>${escapeHtml(
                    s.name
                  )} (${escapeHtml(s.marketName)})</option>`
              )
              .join('')}
          </select>
        </div>
        <div class="filter-field">
          <label for="fAsset">Asset</label>
          <select id="fAsset" class="form-select">
            <option value="">All Assets</option>
            ${strategy.assets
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
          <label for="fTimeframe">Timeframe</label>
          <select id="fTimeframe" class="form-select">
            <option value="">All Timeframes</option>
            ${strategy.timeframes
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
          <label for="fDirection">Direction</label>
          <select id="fDirection" class="form-select">
            <option value="">All</option>
            <option value="Long" ${filterState.direction === 'Long' ? 'selected' : ''}>Long</option>
            <option value="Short" ${filterState.direction === 'Short' ? 'selected' : ''}>Short</option>
          </select>
        </div>
        <div class="filter-field">
          <label for="fRrTarget">R:R Target</label>
          <select id="fRrTarget" class="form-select">
            <option value="">Any Target</option>
            ${strategy.allRrTargets
              .map(
                (r) =>
                  `<option value="${r.id}" ${
                    Number(filterState.rrTargetId) === r.id ? 'selected' : ''
                  }>${escapeHtml(r.label)}</option>`
              )
              .join('')}
          </select>
        </div>
        <div class="filter-field">
          <label for="fRrResult">R:R Result</label>
          <select id="fRrResult" class="form-select">
            <option value="">All Results</option>
            <option value="Win" ${filterState.rrResult === 'Win' ? 'selected' : ''}>Win</option>
            <option value="Loss" ${filterState.rrResult === 'Loss' ? 'selected' : ''}>Loss</option>
            <option value="Pending" ${filterState.rrResult === 'Pending' ? 'selected' : ''}>Pending</option>
          </select>
        </div>
        <div class="filter-field">
          <label for="fDate">Date</label>
          <input id="fDate" type="date" class="form-input" value="${escapeHtml(filterState.tradeDate)}" />
        </div>
        ${
          showVis
            ? `
        <div class="filter-field">
          <label for="fChartVis">Chart Visibility${filterState.phase === 'all' ? ' (Backtest)' : ''}</label>
          <select id="fChartVis" class="form-select">
            <option value="all" ${filterState.chartVisibility === 'all' ? 'selected' : ''}>All Charts</option>
            <option value="unseen" ${filterState.chartVisibility === 'unseen' ? 'selected' : ''}>Unseen Historical Chart</option>
            <option value="seen" ${filterState.chartVisibility === 'seen' ? 'selected' : ''}>Seen Historical Chart</option>
          </select>
        </div>`
            : ''
        }
        <div>
          <button type="button" id="resetFiltersBtn" class="btn btn-secondary" style="width:100%;">Reset</button>
        </div>
      `;

      const debouncedFetch = debounce(fetchAndRenderTrades, 200);

      filtersBar.querySelector('#fSearchCode').addEventListener('input', (e) => {
        filterState.searchCode = e.target.value;
        debouncedFetch();
      });
      filtersBar.querySelector('#fMarket').addEventListener('change', (e) => {
        filterState.marketId = e.target.value;
        if (
          filterState.marketId &&
          filterState.sessionId &&
          !allSessions.some(
            (s) => s.id === Number(filterState.sessionId) && s.marketId === Number(filterState.marketId)
          )
        ) {
          filterState.sessionId = '';
        }
        renderFilters();
        fetchAndRenderTrades();
      });
      filtersBar.querySelector('#fSession').addEventListener('change', (e) => {
        filterState.sessionId = e.target.value;
        fetchAndRenderTrades();
      });
      filtersBar.querySelector('#fAsset').addEventListener('change', (e) => {
        filterState.assetId = e.target.value;
        fetchAndRenderTrades();
      });
      filtersBar.querySelector('#fTimeframe').addEventListener('change', (e) => {
        filterState.timeframeId = e.target.value;
        fetchAndRenderTrades();
      });
      filtersBar.querySelector('#fDirection').addEventListener('change', (e) => {
        filterState.direction = e.target.value;
        fetchAndRenderTrades();
      });
      filtersBar.querySelector('#fRrTarget').addEventListener('change', (e) => {
        filterState.rrTargetId = e.target.value;
        fetchAndRenderTrades();
      });
      filtersBar.querySelector('#fRrResult').addEventListener('change', (e) => {
        filterState.rrResult = e.target.value;
        fetchAndRenderTrades();
      });
      filtersBar.querySelector('#fDate').addEventListener('change', (e) => {
        filterState.tradeDate = e.target.value;
        fetchAndRenderTrades();
      });

      const visEl = filtersBar.querySelector('#fChartVis');
      if (visEl) {
        visEl.addEventListener('change', (e) => {
          filterState.chartVisibility = e.target.value;
          fetchAndRenderTrades();
        });
      }

      filtersBar.querySelector('#resetFiltersBtn').addEventListener('click', () => {
        filterState.marketId = '';
        filterState.sessionId = '';
        filterState.assetId = '';
        filterState.timeframeId = '';
        filterState.direction = '';
        filterState.rrTargetId = '';
        filterState.rrResult = '';
        filterState.searchCode = '';
        filterState.tradeDate = '';
        filterState.chartVisibility = 'all';
        renderFilters();
        fetchAndRenderTrades();
      });
    }

    function renderCondensedRr(trade) {
      return trade.rrResults
        .map(
          (r) =>
            `<span class="badge badge-${r.result.toLowerCase()}">${escapeHtml(r.label)} ${escapeHtml(
              r.result
            )}</span>`
        )
        .join('');
    }

    function renderTradesList() {
      if (trades.length === 0) {
        listContainer.innerHTML = `
          <div class="empty-state">
            <h3>No trades found</h3>
            <p>No trades match the selected phase and filters for this strategy.</p>
          </div>
        `;
        return;
      }

      if (filterState.viewMode === 'tile') {
        listContainer.innerHTML = `
          <div class="trades-tile-list">
            ${trades
              .map((t) => {
                const thumbHtml = t.screenshotPath
                  ? `<img src="${getMediaUrl(t.screenshotPath, t.updatedAt)}" alt="${escapeHtml(
                      t.tradeCode
                    )}" class="trade-tile-thumb" loading="lazy" onerror="this.outerHTML='<div class=\\'trade-tile-thumb trade-thumb-placeholder\\'>Missing</div>'" />`
                  : `<div class="trade-tile-thumb trade-thumb-placeholder">No Img</div>`;

                return `
                  <div class="trade-tile" data-trade-id="${t.id}" role="button" tabindex="0">
                    ${thumbHtml}
                    <span class="trade-code">${escapeHtml(t.tradeCode)}</span>
                    <span>${escapeHtml(t.tradeDate)}</span>
                    <span><strong>${escapeHtml(t.assetName)}</strong></span>
                    <span>${escapeHtml(t.timeframeName)}</span>
                    <span class="badge badge-neutral">${escapeHtml(t.direction)}</span>
                    <span class="badge badge-${escapeHtml(t.phase)}">${escapeHtml(
                  formatPhaseLabel(t.phase)
                )}</span>
                    <div class="chip-list">${renderCondensedRr(t)}</div>
                  </div>
                `;
              })
              .join('')}
          </div>
        `;
      } else {
        listContainer.innerHTML = `
          <div class="trades-grid">
            ${trades
              .map((t) => {
                const previewHtml = t.screenshotPath
                  ? `<img src="${getMediaUrl(t.screenshotPath, t.updatedAt)}" alt="${escapeHtml(
                      t.tradeCode
                    )}" class="trade-grid-preview" loading="lazy" onerror="this.outerHTML='<div class=\\'trade-grid-preview-empty\\'>Screenshot missing or unreadable</div>'" />`
                  : `<div class="trade-grid-preview-empty">No Screenshot</div>`;

                return `
                  <div class="trade-grid-card" data-trade-id="${t.id}" role="button" tabindex="0">
                    ${previewHtml}
                    <div class="trade-grid-body">
                      <div class="trade-grid-top">
                        <span class="trade-code">${escapeHtml(t.tradeCode)}</span>
                        <span class="badge badge-${escapeHtml(t.phase)}">${escapeHtml(
                  formatPhaseLabel(t.phase)
                )}</span>
                      </div>
                      <div style="display:flex; justify-content:space-between; font-size:13px;">
                        <strong>${escapeHtml(t.assetName)} · ${escapeHtml(t.timeframeName)}</strong>
                        <span class="badge badge-neutral">${escapeHtml(t.direction)}</span>
                      </div>
                      <div class="text-muted" style="font-size:12px;">
                        ${escapeHtml(t.tradeDate)} · ${escapeHtml(t.tradeTimeDisplay)} (${escapeHtml(
                  t.tradeDay
                )})
                      </div>
                      <div class="chip-list">${renderCondensedRr(t)}</div>
                    </div>
                  </div>
                `;
              })
              .join('')}
          </div>
        `;
      }

      listContainer.querySelectorAll('[data-trade-id]').forEach((card) => {
        const openDetail = () => {
          const id = Number(card.dataset.tradeId);
          const trade = trades.find((t) => t.id === id);
          if (!trade) return;
          openTradeDetailModal({
            trade,
            strategy,
            onChanged: () => {
              fetchAndRenderTrades();
              if (typeof onTradesUpdated === 'function') onTradesUpdated();
            }
          });
        };
        card.addEventListener('click', openDetail);
        card.addEventListener('keydown', (e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            openDetail();
          }
        });
      });
    }

    async function fetchAndRenderTrades() {
      const seq = ++activeLoadSeq;
      try {
        const result = await window.api.trades.list({
          strategyId: strategy.id,
          phase: filterState.phase,
          marketId: filterState.marketId || null,
          sessionId: filterState.sessionId || null,
          assetId: filterState.assetId || null,
          timeframeId: filterState.timeframeId || null,
          direction: filterState.direction || null,
          rrTargetId: filterState.rrTargetId || null,
          rrResult: filterState.rrResult || null,
          searchCode: filterState.searchCode || null,
          tradeDate: filterState.tradeDate || null,
          chartVisibility: filterState.chartVisibility || 'all',
          sortOrder: 'desc'
        });
        if (seq !== activeLoadSeq) return;
        trades = result;
        renderTradesList();
      } catch (err) {
        if (seq !== activeLoadSeq) return;
        toast.show(err.message || 'Failed to load trades.', 'error');
      }
    }

    container.querySelectorAll('.phase-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        container.querySelectorAll('.phase-btn').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        filterState.phase = btn.dataset.phase;
        if (filterState.phase === 'forward_test' || filterState.phase === 'live') {
          filterState.chartVisibility = 'all';
        }
        updateLogButtonVisibility();
        renderFilters();
        fetchAndRenderTrades();
      });
    });

    container.querySelectorAll('.layout-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        container.querySelectorAll('.layout-btn').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        filterState.viewMode = btn.dataset.layout;
        renderTradesList();
      });
    });

    logTradeBtn.addEventListener('click', () => {
      const phaseForNewTrade = filterState.phase === 'all' ? 'backtest' : filterState.phase;
      window.TraderZ.tradeFormModal.open({
        strategies: null,
        defaultStrategyId: strategy.id,
        phase: phaseForNewTrade,
        onSaved: () => {
          fetchAndRenderTrades();
          if (typeof onTradesUpdated === 'function') onTradesUpdated();
        }
      });
    });

    updateLogButtonVisibility();
    renderFilters();
    fetchAndRenderTrades();
  }

  window.TraderZ.tradesWorkspace = {
    render: renderTradesWorkspace,
    openDetail: openTradeDetailModal
  };
})();
