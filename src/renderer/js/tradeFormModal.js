window.TraderZ = window.TraderZ || {};

(function () {
  async function openTradeFormModal({
    strategies,
    defaultStrategyId,
    phase = 'backtest',
    existingTrade = null,
    onSaved
  }) {
    const { modal, toast, utils, calendar } = window.TraderZ;
    const {
      DAYS_OF_WEEK,
      escapeHtml,
      getTodayIso,
      getWeekdayFromIso,
      parse24hTime,
      formatPhaseLabel,
      getMediaUrl
    } = utils;

    const isEdit = Boolean(existingTrade);
    const activeStrategies = strategies && strategies.length ? strategies : await window.api.strategies.list();
    if (!activeStrategies || activeStrategies.length === 0) {
      toast.show('Create a strategy first before logging a trade.', 'warning');
      return;
    }

    const initialStrategyId = existingTrade
      ? existingTrade.strategyId
      : defaultStrategyId || activeStrategies[0].id;

    // Fetch full detail for selected strategy to get active R:R, rules, and linked markets
    let [selectedStrategy, allMarkets] = await Promise.all([
      window.api.strategies.get(initialStrategyId),
      window.api.markets.list()
    ]);

    const initialMarketId = existingTrade
      ? existingTrade.marketId || ''
      : selectedStrategy.markets?.[0]?.id || selectedStrategy.marketId || '';

    let sessionsForMarket = initialMarketId
      ? await window.api.sessions.list(initialMarketId)
      : [];

    const initialDate = existingTrade ? existingTrade.tradeDate : getTodayIso();
    const initialTimeParts = existingTrade
      ? parse24hTime(existingTrade.tradeTime)
      : (() => {
          const now = new Date();
          const h24 = now.getHours();
          const period = h24 >= 12 ? 'PM' : 'AM';
          let hour12 = h24 % 12;
          if (hour12 === 0) hour12 = 12;
          return { hour12, minute: now.getMinutes(), period };
        })();

    const state = {
      strategyId: selectedStrategy.id,
      phase: existingTrade ? existingTrade.phase : phase === 'all' ? 'backtest' : phase,
      tradeDate: initialDate,
      timeHour: initialTimeParts.hour12,
      timeMinute: initialTimeParts.minute,
      timePeriod: initialTimeParts.period,
      tradeDay: existingTrade ? existingTrade.tradeDay : getWeekdayFromIso(initialDate),
      assetId: existingTrade
        ? existingTrade.assetId
        : selectedStrategy.assets[0]?.id || '',
      timeframeId: existingTrade
        ? existingTrade.timeframeId
        : selectedStrategy.timeframes[0]?.id || '',
      direction: existingTrade ? existingTrade.direction : 'Long',
      marketId: initialMarketId,
      sessionId: existingTrade ? existingTrade.sessionId || '' : '',
      riskAmount: existingTrade && existingTrade.riskAmount !== null ? String(existingTrade.riskAmount) : '',
      rrRatio: existingTrade && existingTrade.rrRatio !== null ? String(existingTrade.rrRatio) : '',
      pnlAmount: existingTrade && existingTrade.pnlAmount !== null ? String(existingTrade.pnlAmount) : '',
      manualPnlOverride: Boolean(
        existingTrade &&
          existingTrade.pnlAmount !== null &&
          existingTrade.riskAmount !== null &&
          existingTrade.rrRatio !== null &&
          Math.abs(existingTrade.pnlAmount - existingTrade.riskAmount * existingTrade.rrRatio) > 0.01
      ),
      chartVisibility: existingTrade
        ? existingTrade.chartVisibility || 'unseen'
        : 'unseen',
      rrMap: new Map(),
      rrRiskMap: new Map(),
      rrPnlMap: new Map(),
      ruleMap: new Map(),
      personalNotes: existingTrade ? existingTrade.personalNotes || '' : '',
      existingImages: existingTrade
        ? Array.isArray(existingTrade.images) && existingTrade.images.length > 0
          ? [...existingTrade.images]
          : existingTrade.screenshotPath
            ? [{ id: null, imagePath: existingTrade.screenshotPath }]
            : []
        : [],
      newScreenshots: []
    };

    function seedDynamicMaps() {
      const prevRr = new Map(state.rrMap);
      const prevRisk = new Map(state.rrRiskMap);
      const prevPnl = new Map(state.rrPnlMap);
      state.rrMap.clear();
      state.rrRiskMap.clear();
      state.rrPnlMap.clear();
      if (isEdit && existingTrade && existingTrade.strategyId === state.strategyId && prevRr.size === 0) {
        for (const r of existingTrade.rrResults) {
          state.rrMap.set(r.strategyRrId, r.result);
          if (r.riskAmount !== null && r.riskAmount !== undefined) {
            state.rrRiskMap.set(r.strategyRrId, String(r.riskAmount));
          }
          if (r.pnlAmount !== null && r.pnlAmount !== undefined) {
            state.rrPnlMap.set(r.strategyRrId, String(r.pnlAmount));
          }
        }
      }
      for (const rr of selectedStrategy.rrTargets) {
        if (!state.rrMap.has(rr.id)) {
          state.rrMap.set(rr.id, prevRr.get(rr.id) || 'Pending');
        }
        if (!state.rrRiskMap.has(rr.id)) {
          state.rrRiskMap.set(rr.id, prevRisk.get(rr.id) || '');
        }
        if (!state.rrPnlMap.has(rr.id)) {
          state.rrPnlMap.set(rr.id, prevPnl.get(rr.id) || '');
        }
      }

      const prevRules = new Map(state.ruleMap);
      state.ruleMap.clear();
      if (isEdit && existingTrade && existingTrade.strategyId === state.strategyId && prevRules.size === 0) {
        for (const ru of existingTrade.ruleResults) {
          state.ruleMap.set(ru.strategyRuleId, ru.evaluation);
        }
      }
      for (const rule of selectedStrategy.rules) {
        if (!state.ruleMap.has(rule.id)) {
          state.ruleMap.set(rule.id, prevRules.get(rule.id) || 'Yes');
        }
      }
    }

    seedDynamicMaps();

    const body = document.createElement('div');
    const footer = document.createElement('div');
    footer.style.display = 'flex';
    footer.style.gap = '10px';

    const cancelBtn = document.createElement('button');
    cancelBtn.type = 'button';
    cancelBtn.className = 'btn btn-secondary';
    cancelBtn.textContent = 'Cancel';

    const saveBtn = document.createElement('button');
    saveBtn.type = 'button';
    saveBtn.className = 'btn btn-primary';
    saveBtn.textContent = isEdit ? 'Save Trade Changes' : 'Save Trade';

    footer.appendChild(cancelBtn);
    footer.appendChild(saveBtn);

    let calendarControl = null;
    let errorText = '';
    let modalRef = null;

    function handlePasteEvent(e) {
      const items = e.clipboardData && e.clipboardData.items ? Array.from(e.clipboardData.items) : [];
      const imageItem = items.find((it) => it.type && it.type.startsWith('image/'));
      if (!imageItem) return;

      const file = imageItem.getAsFile();
      if (!file) return;
      e.preventDefault();

      if (file.size > 15 * 1024 * 1024) {
        toast.show('Pasted screenshot exceeds the 15 MB size limit.', 'error');
        return;
      }

      const reader = new FileReader();
      reader.onload = () => {
        const dataUrl = reader.result;
        const mimeType = file.type || 'image/png';
        const ext =
          mimeType === 'image/jpeg' ? '.jpg' : mimeType === 'image/webp' ? '.webp' : '.png';
        state.newScreenshots.push({
          dataUrl,
          mimeType,
          originalName: `clipboard${ext}`
        });
        toast.show('Screenshot pasted from clipboard.', 'success');
        renderForm();
      };
      reader.readAsDataURL(file);
    }

    document.addEventListener('paste', handlePasteEvent);

    function renderForm() {
      if (calendarControl) {
        calendarControl.destroy();
        calendarControl = null;
      }

      // Build asset & timeframe options restricted to selected strategy
      // If editing a trade whose asset/tf was later removed from strategy, keep it selectable for that trade
      const assetOptions = [...selectedStrategy.assets];
      if (
        isEdit &&
        existingTrade.strategyId === state.strategyId &&
        !assetOptions.some((a) => a.id === existingTrade.assetId)
      ) {
        assetOptions.push({ id: existingTrade.assetId, name: `${existingTrade.assetName} (Legacy)` });
      }

      const tfOptions = [...selectedStrategy.timeframes];
      if (
        isEdit &&
        existingTrade.strategyId === state.strategyId &&
        !tfOptions.some((t) => t.id === existingTrade.timeframeId)
      ) {
        tfOptions.push({
          id: existingTrade.timeframeId,
          name: `${existingTrade.timeframeName} (Legacy)`
        });
      }

      const hourOptions = Array.from({ length: 12 }, (_, i) => i + 1);
      const minuteOptions = Array.from({ length: 60 }, (_, i) => i);

      const totalImages = state.existingImages.length + state.newScreenshots.length;
      const galleryItems = [
        ...state.existingImages.map((img, idx) => ({
          kind: 'existing',
          idx,
          src: getMediaUrl(img.imagePath, Date.now())
        })),
        ...state.newScreenshots.map((img, idx) => ({
          kind: 'new',
          idx,
          src: img.dataUrl
        }))
      ];

      const previewHtml =
        totalImages === 0
          ? '<span class="text-muted" style="font-size:12px;">No screenshots attached. Upload one or more files, or press Ctrl+V anywhere in this form to paste images from your clipboard.</span>'
          : `<div style="display:grid; grid-template-columns:repeat(auto-fill, minmax(150px, 1fr)); gap:10px;">
              ${galleryItems
                .map(
                  (item) => `
                <div style="position:relative; border:1px solid var(--border-color); border-radius:6px; overflow:hidden; background:var(--bg-surface);">
                  <img src="${item.src}" alt="Screenshot" style="width:100%; height:110px; object-fit:cover; display:block;" />
                  <button type="button" class="btn btn-danger btn-xs remove-trade-img-btn" data-kind="${item.kind}" data-idx="${item.idx}" style="position:absolute; top:4px; right:4px; padding:2px 6px;" title="Remove">✕</button>
                </div>`
                )
                .join('')}
            </div>`;

      body.innerHTML = `
        ${errorText ? `<div class="form-error-inline">${escapeHtml(errorText)}</div>` : ''}

        <div class="form-row-3">
          <div class="form-group">
            <label class="form-label" for="tradeStrategySelect">Strategy *</label>
            <select id="tradeStrategySelect" class="form-select">
              ${activeStrategies
                .map(
                  (s) =>
                    `<option value="${s.id}" ${s.id === state.strategyId ? 'selected' : ''}>${escapeHtml(
                      s.name
                    )}</option>`
                )
                .join('')}
            </select>
          </div>

          <div class="form-group">
            <label class="form-label">Trade ID</label>
            <input type="text" class="form-input" value="${
              isEdit ? escapeHtml(existingTrade.tradeCode) : 'Auto-generated (T-XXXX)'
            }" readonly />
          </div>

          <div class="form-group">
            <label class="form-label">Phase</label>
            <input type="text" class="form-input" value="${escapeHtml(formatPhaseLabel(state.phase))}" readonly />
          </div>
        </div>

        <div class="form-row-3">
          <div class="form-group">
            <label class="form-label">Date *</label>
            <div id="tradeCalendarMount"></div>
          </div>

          <div class="form-group">
            <label class="form-label">Time *</label>
            <div style="display:grid; grid-template-columns:1fr 1fr 1fr; gap:6px;">
              <select id="tradeHourSelect" class="form-select" aria-label="Hour">
                ${hourOptions
                  .map(
                    (h) =>
                      `<option value="${h}" ${state.timeHour === h ? 'selected' : ''}>${String(
                        h
                      ).padStart(2, '0')}</option>`
                  )
                  .join('')}
              </select>
              <select id="tradeMinuteSelect" class="form-select" aria-label="Minute">
                ${minuteOptions
                  .map(
                    (m) =>
                      `<option value="${m}" ${state.timeMinute === m ? 'selected' : ''}>${String(
                        m
                      ).padStart(2, '0')}</option>`
                  )
                  .join('')}
              </select>
              <select id="tradePeriodSelect" class="form-select" aria-label="AM or PM">
                <option value="AM" ${state.timePeriod === 'AM' ? 'selected' : ''}>AM</option>
                <option value="PM" ${state.timePeriod === 'PM' ? 'selected' : ''}>PM</option>
              </select>
            </div>
          </div>

          <div class="form-group">
            <label class="form-label" for="tradeDayInput">Day <span class="form-label-muted">(auto from date)</span></label>
            <input id="tradeDayInput" type="text" class="form-input" value="${escapeHtml(state.tradeDay)}" readonly />
          </div>
        </div>

        <div class="form-row-3">
          <div class="form-group">
            <label class="form-label" for="tradeAssetSelect">Asset *</label>
            <select id="tradeAssetSelect" class="form-select">
              ${assetOptions
                .map(
                  (a) =>
                    `<option value="${a.id}" ${Number(state.assetId) === a.id ? 'selected' : ''}>${escapeHtml(
                      a.name
                    )}</option>`
                )
                .join('')}
            </select>
          </div>

          <div class="form-group">
            <label class="form-label" for="tradeTfSelect">Timeframe *</label>
            <select id="tradeTfSelect" class="form-select">
              ${tfOptions
                .map(
                  (t) =>
                    `<option value="${t.id}" ${
                      Number(state.timeframeId) === t.id ? 'selected' : ''
                    }>${escapeHtml(t.name)}</option>`
                )
                .join('')}
            </select>
          </div>

          <div class="form-group">
            <label class="form-label" for="tradeDirSelect">Direction *</label>
            <select id="tradeDirSelect" class="form-select">
              <option value="Long" ${state.direction === 'Long' ? 'selected' : ''}>Long</option>
              <option value="Short" ${state.direction === 'Short' ? 'selected' : ''}>Short</option>
            </select>
          </div>
        </div>

        <div class="form-row-2">
          <div class="form-group">
            <label class="form-label" for="tradeMarketSelect">Market</label>
            <select id="tradeMarketSelect" class="form-select">
              <option value="">Unassigned</option>
              ${(() => {
                const linkedIds = new Set(
                  (selectedStrategy.markets || []).map((m) => m.id)
                );
                const linked = allMarkets.filter((m) => linkedIds.has(m.id));
                const others = allMarkets.filter((m) => !linkedIds.has(m.id));
                let html = '';
                if (linked.length > 0) {
                  html += `<optgroup label="Strategy Markets">${linked
                    .map(
                      (m) =>
                        `<option value="${m.id}" ${
                          Number(state.marketId) === m.id ? 'selected' : ''
                        }>${escapeHtml(m.name)}</option>`
                    )
                    .join('')}</optgroup>`;
                }
                if (others.length > 0) {
                  html += `<optgroup label="Other Markets (Unlinked)">${others
                    .map(
                      (m) =>
                        `<option value="${m.id}" ${
                          Number(state.marketId) === m.id ? 'selected' : ''
                        }>${escapeHtml(m.name)} (Unlinked)</option>`
                    )
                    .join('')}</optgroup>`;
                }
                return html;
              })()}
            </select>
          </div>

          <div class="form-group">
            <div style="display:flex; align-items:center; justify-content:space-between; gap:8px;">
              <label class="form-label" for="tradeSessionSelect" style="margin:0;">Session</label>
              <button type="button" id="addTradeSessionBtn" class="btn btn-ghost btn-xs" ${!state.marketId ? 'disabled' : ''}>+ Add Session</button>
            </div>
            <select id="tradeSessionSelect" class="form-select" ${!state.marketId ? 'disabled' : ''}>
              <option value="">${state.marketId ? 'Unassigned' : 'Select Market first'}</option>
              ${sessionsForMarket
                .map(
                  (s) =>
                    `<option value="${s.id}" ${
                      Number(state.sessionId) === s.id ? 'selected' : ''
                    }>${escapeHtml(s.name)}</option>`
                )
                .join('')}
            </select>
          </div>
        </div>

        <div class="form-row-3">
          <div class="form-group">
            <label class="form-label" for="tradeRiskInput">Risk Amount (1R)</label>
            <input id="tradeRiskInput" type="number" step="any" min="0" class="form-input" value="${escapeHtml(
              state.riskAmount
            )}" placeholder="e.g. 100" />
          </div>
          <div class="form-group">
            <label class="form-label" for="tradeRrRatioInput">Realized R:R Multiple</label>
            <input id="tradeRrRatioInput" type="number" step="any" class="form-input" value="${escapeHtml(
              state.rrRatio
            )}" placeholder="e.g. 3.0, -1.0, 0" />
          </div>
          <div class="form-group">
            <div style="display:flex; justify-content:space-between; align-items:center;">
              <label class="form-label" for="tradePnlInput" style="margin:0;">P/L Amount</label>
              <label style="font-size:11px; display:flex; align-items:center; gap:4px; cursor:pointer;">
                <input type="checkbox" id="tradeManualPnlCb" ${state.manualPnlOverride ? 'checked' : ''} />
                Manual
              </label>
            </div>
            <input id="tradePnlInput" type="number" step="any" class="form-input" value="${escapeHtml(
              state.pnlAmount
            )}" placeholder="Auto: Risk × R" ${state.manualPnlOverride ? '' : 'readonly'} />
          </div>
        </div>

        ${
          state.phase === 'backtest'
            ? `
        <div class="form-group">
          <label class="form-label" for="tradeChartVisSelect">Backtest Chart Visibility *</label>
          <select id="tradeChartVisSelect" class="form-select">
            <option value="unseen" ${state.chartVisibility === 'unseen' ? 'selected' : ''}>Unseen Historical Chart</option>
            <option value="seen" ${state.chartVisibility === 'seen' ? 'selected' : ''}>Seen Historical Chart</option>
          </select>
        </div>`
            : ''
        }

        <div class="form-group">
          <label class="form-label">R:R Target Results, Risk &amp; Net P/L *</label>
          <div style="display:flex; flex-direction:column; gap:10px;">
            ${selectedStrategy.rrTargets
              .map(
                (rr) => `
              <div class="form-row-3" style="align-items:end; padding:10px; border:1px solid var(--border-color); border-radius:8px; background:var(--bg-subtle);">
                <div class="form-group" style="margin-bottom:0;">
                  <label class="form-label-muted" for="rrSelect_${rr.id}">${escapeHtml(rr.label)} Result</label>
                  <select id="rrSelect_${rr.id}" class="form-select rr-result-select" data-rr-id="${rr.id}">
                    <option value="Win" ${state.rrMap.get(rr.id) === 'Win' ? 'selected' : ''}>Win (+${rr.rewardMultiplier}R)</option>
                    <option value="Loss" ${state.rrMap.get(rr.id) === 'Loss' ? 'selected' : ''}>Loss (-1R)</option>
                    <option value="Pending" ${state.rrMap.get(rr.id) === 'Pending' ? 'selected' : ''}>Pending</option>
                  </select>
                </div>
                <div class="form-group" style="margin-bottom:0;">
                  <label class="form-label-muted" for="rrRisk_${rr.id}">${escapeHtml(rr.label)} Risk Amount</label>
                  <input id="rrRisk_${rr.id}" type="number" step="any" min="0" class="form-input rr-risk-input" data-rr-id="${rr.id}" value="${escapeHtml(
                    state.rrRiskMap.get(rr.id) || ''
                  )}" placeholder="e.g. 100" />
                </div>
                <div class="form-group" style="margin-bottom:0;">
                  <label class="form-label-muted" for="rrPnl_${rr.id}">${escapeHtml(rr.label)} Net P/L</label>
                  <input id="rrPnl_${rr.id}" type="number" step="any" class="form-input rr-pnl-input" data-rr-id="${rr.id}" value="${escapeHtml(
                    state.rrPnlMap.get(rr.id) || ''
                  )}" placeholder="Auto from Risk" />
                </div>
              </div>`
              )
              .join('')}
          </div>
        </div>

        ${
          selectedStrategy.rules.length > 0
            ? `
        <div class="form-group">
          <label class="form-label">Boolean Rule Evaluations *</label>
          <div class="form-row-2">
            ${selectedStrategy.rules
              .map(
                (rule) => `
              <div class="form-group" style="margin-bottom:0;">
                <label class="form-label-muted" for="ruleSelect_${rule.id}">${escapeHtml(rule.ruleName)}</label>
                <select id="ruleSelect_${rule.id}" class="form-select rule-eval-select" data-rule-id="${rule.id}">
                  <option value="Yes" ${state.ruleMap.get(rule.id) === 'Yes' ? 'selected' : ''}>Yes</option>
                  <option value="No" ${state.ruleMap.get(rule.id) === 'No' ? 'selected' : ''}>No</option>
                </select>
              </div>`
              )
              .join('')}
          </div>
        </div>`
            : ''
        }

        <div class="form-group">
          <label class="form-label">Chart Screenshots <span class="form-label-muted">(PNG, JPG, JPEG, WebP · Upload multiple or Ctrl+V paste)</span></label>
          <div class="screenshot-box">
            <div style="display:flex; gap:8px; flex-wrap:wrap;">
              <button type="button" id="uploadScreenshotBtn" class="btn btn-secondary btn-sm">
                + Add Screenshot(s)
              </button>
              ${
                totalImages > 0
                  ? '<button type="button" id="removeScreenshotBtn" class="btn btn-ghost btn-sm text-danger">Clear All</button>'
                  : ''
              }
            </div>
            <div>${previewHtml}</div>
          </div>
        </div>

        <div class="form-group" style="margin-bottom:0;">
          <label class="form-label" for="tradeNotesInput">Personal Notes</label>
          <textarea id="tradeNotesInput" class="form-textarea" placeholder="Observations, execution notes, emotions, and reflections...">${escapeHtml(
            state.personalNotes
          )}</textarea>
        </div>
      `;

      // Mount calendar picker
      const calMount = body.querySelector('#tradeCalendarMount');
      calendarControl = calendar.createCalendarInput({
        initialDate: state.tradeDate,
        onChange: (newIso) => {
          state.tradeDate = newIso;
          state.tradeDay = getWeekdayFromIso(newIso);
          const dayInput = body.querySelector('#tradeDayInput');
          if (dayInput) dayInput.value = state.tradeDay;
        }
      });
      calMount.appendChild(calendarControl.element);

      body.querySelector('#tradeStrategySelect').addEventListener('change', async (e) => {
        const nextId = Number(e.target.value);
        selectedStrategy = await window.api.strategies.get(nextId);
        state.strategyId = nextId;
        state.assetId = selectedStrategy.assets[0]?.id || '';
        state.timeframeId = selectedStrategy.timeframes[0]?.id || '';
        state.marketId = selectedStrategy.markets?.[0]?.id || selectedStrategy.marketId || '';
        sessionsForMarket = state.marketId
          ? await window.api.sessions.list(state.marketId)
          : [];
        if (!sessionsForMarket.some((s) => s.id === Number(state.sessionId))) {
          state.sessionId = '';
        }
        seedDynamicMaps();
        renderForm();
      });

      body.querySelector('#tradeMarketSelect').addEventListener('change', async (e) => {
        state.marketId = e.target.value ? Number(e.target.value) : '';
        sessionsForMarket = state.marketId
          ? await window.api.sessions.list(state.marketId)
          : [];
        if (!sessionsForMarket.some((s) => s.id === Number(state.sessionId))) {
          state.sessionId = '';
        }
        renderForm();
      });

      body.querySelector('#tradeSessionSelect').addEventListener('change', (e) => {
        state.sessionId = e.target.value ? Number(e.target.value) : '';
      });

      const addSessBtn = body.querySelector('#addTradeSessionBtn');
      if (addSessBtn) {
        addSessBtn.addEventListener('click', () => {
          if (!state.marketId) return;
          const subBody = document.createElement('div');
          subBody.innerHTML = `
            <div id="subSessErrBox" class="form-error-inline" style="display:none;"></div>
            <div class="form-group" style="margin-bottom:0;">
              <label class="form-label" for="subSessNameInput">Session Name *</label>
              <input id="subSessNameInput" type="text" class="form-input" placeholder="e.g. London, New York, Asia" />
            </div>
          `;
          const subFooter = document.createElement('div');
          subFooter.style.display = 'flex';
          subFooter.style.gap = '8px';
          const subCancel = document.createElement('button');
          subCancel.type = 'button';
          subCancel.className = 'btn btn-secondary';
          subCancel.textContent = 'Cancel';
          const subSave = document.createElement('button');
          subSave.type = 'button';
          subSave.className = 'btn btn-primary';
          subSave.textContent = 'Save Session';
          subFooter.appendChild(subCancel);
          subFooter.appendChild(subSave);

          const subModal = modal.open({
            title: 'Add Session',
            bodyEl: subBody,
            footerEl: subFooter,
            size: 'sm'
          });

          const nameInp = subBody.querySelector('#subSessNameInput');
          const errBox = subBody.querySelector('#subSessErrBox');
          setTimeout(() => nameInp.focus(), 20);

          const submit = async () => {
            const name = nameInp.value.trim();
            if (!name) {
              errBox.textContent = 'Session name cannot be empty.';
              errBox.style.display = 'block';
              return;
            }
            subSave.disabled = true;
            try {
              const created = await window.api.sessions.create({
                marketId: Number(state.marketId),
                name
              });
              sessionsForMarket = await window.api.sessions.list(state.marketId);
              state.sessionId = created.id;
              toast.show(`Session "${created.name}" added and selected.`, 'success');
              subModal.close();
              renderForm();
            } catch (err) {
              errBox.textContent = err.message || 'Failed to create session.';
              errBox.style.display = 'block';
              subSave.disabled = false;
            }
          };

          subCancel.addEventListener('click', () => subModal.close());
          subSave.addEventListener('click', submit);
          nameInp.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              submit();
            }
          });
        });
      }

      const recalcPnl = () => {
        if (state.manualPnlOverride) return;
        const r = parseFloat(state.riskAmount);
        const rr = parseFloat(state.rrRatio);
        const pnlInp = body.querySelector('#tradePnlInput');
        if (Number.isFinite(r) && Number.isFinite(rr)) {
          const calcVal = Math.round((r * rr + Number.EPSILON) * 100) / 100;
          state.pnlAmount = String(calcVal);
          if (pnlInp) pnlInp.value = state.pnlAmount;
        } else {
          state.pnlAmount = '';
          if (pnlInp) pnlInp.value = '';
        }
      };

      body.querySelector('#tradeRiskInput').addEventListener('input', (e) => {
        state.riskAmount = e.target.value;
        recalcPnl();
      });
      body.querySelector('#tradeRrRatioInput').addEventListener('input', (e) => {
        state.rrRatio = e.target.value;
        recalcPnl();
      });
      body.querySelector('#tradeManualPnlCb').addEventListener('change', (e) => {
        state.manualPnlOverride = e.target.checked;
        const pnlInp = body.querySelector('#tradePnlInput');
        if (pnlInp) pnlInp.readOnly = !state.manualPnlOverride;
        if (!state.manualPnlOverride) recalcPnl();
      });
      body.querySelector('#tradePnlInput').addEventListener('input', (e) => {
        state.pnlAmount = e.target.value;
      });

      body.querySelector('#tradeHourSelect').addEventListener('change', (e) => {
        state.timeHour = Number(e.target.value);
      });
      body.querySelector('#tradeMinuteSelect').addEventListener('change', (e) => {
        state.timeMinute = Number(e.target.value);
      });
      body.querySelector('#tradePeriodSelect').addEventListener('change', (e) => {
        state.timePeriod = e.target.value;
      });
      body.querySelector('#tradeAssetSelect').addEventListener('change', (e) => {
        state.assetId = Number(e.target.value);
      });
      body.querySelector('#tradeTfSelect').addEventListener('change', (e) => {
        state.timeframeId = Number(e.target.value);
      });
      body.querySelector('#tradeDirSelect').addEventListener('change', (e) => {
        state.direction = e.target.value;
      });

      const visSelect = body.querySelector('#tradeChartVisSelect');
      if (visSelect) {
        visSelect.addEventListener('change', (e) => {
          state.chartVisibility = e.target.value;
        });
      }

      function autoCalcRrPnl(rrId) {
        const rr = selectedStrategy.rrTargets.find((r) => r.id === rrId);
        if (!rr) return;
        const risk = parseFloat(state.rrRiskMap.get(rrId));
        const res = state.rrMap.get(rrId);
        const pnlInp = body.querySelector(`#rrPnl_${rrId}`);
        if (!Number.isFinite(risk)) return;
        let calc = null;
        if (res === 'Win') calc = Math.round((risk * rr.rewardMultiplier + Number.EPSILON) * 100) / 100;
        else if (res === 'Loss') calc = Math.round((-risk + Number.EPSILON) * 100) / 100;
        else if (res === 'Pending') calc = 0;
        if (calc !== null) {
          state.rrPnlMap.set(rrId, String(calc));
          if (pnlInp) pnlInp.value = String(calc);
        }
      }

      function syncRrLockStates() {
        let maxWinMult = 0;
        for (const rr of selectedStrategy.rrTargets) {
          if (state.rrMap.get(rr.id) === 'Win' && rr.rewardMultiplier > maxWinMult) {
            maxWinMult = rr.rewardMultiplier;
          }
        }
        for (const rr of selectedStrategy.rrTargets) {
          const sel = body.querySelector(`#rrSelect_${rr.id}`);
          const locked = maxWinMult > 0 && rr.rewardMultiplier < maxWinMult;
          if (locked) {
            state.rrMap.set(rr.id, 'Win');
            if (sel) {
              sel.value = 'Win';
              sel.disabled = true;
              sel.title = `Locked to Win because 1:${maxWinMult} is Win`;
            }
            autoCalcRrPnl(rr.id);
          } else if (sel) {
            sel.disabled = false;
            sel.title = '';
          }
        }
      }

      syncRrLockStates();

      body.querySelectorAll('.rr-result-select').forEach((sel) => {
        sel.addEventListener('change', () => {
          const changedId = Number(sel.dataset.rrId);
          state.rrMap.set(changedId, sel.value);
          autoCalcRrPnl(changedId);
          syncRrLockStates();
        });
      });

      body.querySelectorAll('.rr-risk-input').forEach((inp) => {
        inp.addEventListener('input', () => {
          const rrId = Number(inp.dataset.rrId);
          state.rrRiskMap.set(rrId, inp.value);
          autoCalcRrPnl(rrId);
        });
      });

      body.querySelectorAll('.rr-pnl-input').forEach((inp) => {
        inp.addEventListener('input', () => {
          const rrId = Number(inp.dataset.rrId);
          state.rrPnlMap.set(rrId, inp.value);
        });
      });

      body.querySelectorAll('.rule-eval-select').forEach((sel) => {
        sel.addEventListener('change', () => {
          state.ruleMap.set(Number(sel.dataset.ruleId), sel.value);
        });
      });

      body.querySelector('#uploadScreenshotBtn').addEventListener('click', async () => {
        try {
          const picked = await window.api.trades.pickScreenshotFiles();
          if (!picked || picked.length === 0) return;
          state.newScreenshots.push(...picked);
          renderForm();
        } catch (err) {
          toast.show(err.message || 'Failed to load screenshot(s).', 'error');
        }
      });

      const removeBtn = body.querySelector('#removeScreenshotBtn');
      if (removeBtn) {
        removeBtn.addEventListener('click', () => {
          state.existingImages = [];
          state.newScreenshots = [];
          renderForm();
        });
      }

      body.querySelectorAll('.remove-trade-img-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
          const kind = btn.dataset.kind;
          const idx = Number(btn.dataset.idx);
          if (kind === 'existing') state.existingImages.splice(idx, 1);
          else state.newScreenshots.splice(idx, 1);
          renderForm();
        });
      });

      body.querySelector('#tradeNotesInput').addEventListener('input', (e) => {
        state.personalNotes = e.target.value;
      });
    }

    renderForm();

    modalRef = modal.open({
      title: isEdit ? `Edit Trade — ${existingTrade.tradeCode}` : 'Log New Trade',
      bodyEl: body,
      footerEl: footer,
      size: 'lg',
      onClose: () => {
        document.removeEventListener('paste', handlePasteEvent);
        if (calendarControl) {
          calendarControl.destroy();
          calendarControl = null;
        }
      }
    });

    cancelBtn.addEventListener('click', () => modalRef.close());

    saveBtn.addEventListener('click', async () => {
      errorText = '';
      if (!state.assetId || !state.timeframeId) {
        errorText = 'Please configure at least one asset and timeframe on this strategy.';
        renderForm();
        return;
      }

      const payload = {
        strategyId: state.strategyId,
        phase: state.phase,
        chartVisibility: state.phase === 'backtest' ? state.chartVisibility : null,
        tradeDate: state.tradeDate,
        timeHour: state.timeHour,
        timeMinute: state.timeMinute,
        timePeriod: state.timePeriod,
        tradeDay: state.tradeDay,
        assetId: Number(state.assetId),
        timeframeId: Number(state.timeframeId),
        direction: state.direction,
        marketId: state.marketId ? Number(state.marketId) : null,
        sessionId: state.sessionId ? Number(state.sessionId) : null,
        riskAmount: state.riskAmount !== '' ? Number(state.riskAmount) : null,
        rrRatio: state.rrRatio !== '' ? Number(state.rrRatio) : null,
        pnlAmount: state.pnlAmount !== '' ? Number(state.pnlAmount) : null,
        rrResults: Array.from(state.rrMap.entries()).map(([strategyRrId, result]) => {
          const rStr = state.rrRiskMap.get(strategyRrId);
          const pStr = state.rrPnlMap.get(strategyRrId);
          return {
            strategyRrId,
            result,
            riskAmount: rStr !== undefined && rStr !== '' ? Number(rStr) : null,
            pnlAmount: pStr !== undefined && pStr !== '' ? Number(pStr) : null
          };
        }),
        ruleResults: Array.from(state.ruleMap.entries()).map(([strategyRuleId, evaluation]) => ({
          strategyRuleId,
          evaluation
        })),
        personalNotes: state.personalNotes,
        ...(isEdit
          ? {
              keptImageIds: state.existingImages.filter((i) => i.id !== null).map((i) => i.id),
              newScreenshots: state.newScreenshots
            }
          : {
              screenshots: state.newScreenshots
            })
      };

      saveBtn.disabled = true;
      try {
        const saved = isEdit
          ? await window.api.trades.update(existingTrade.id, payload)
          : await window.api.trades.create(payload);
        toast.show(
          isEdit ? `Trade ${saved.tradeCode} updated.` : `Trade ${saved.tradeCode} logged.`,
          'success'
        );
        modalRef.close();
        if (typeof onSaved === 'function') onSaved(saved);
      } catch (err) {
        errorText = err && err.message ? err.message : 'Failed to save trade.';
        saveBtn.disabled = false;
        renderForm();
      }
    });
  }

  window.TraderZ.tradeFormModal = { open: openTradeFormModal };
})();
