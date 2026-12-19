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

    // Fetch full detail for selected strategy to get active R:R and rules
    let selectedStrategy = await window.api.strategies.get(initialStrategyId);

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
      chartVisibility: existingTrade
        ? existingTrade.chartVisibility || 'unseen'
        : 'unseen',
      rrMap: new Map(),
      ruleMap: new Map(),
      personalNotes: existingTrade ? existingTrade.personalNotes || '' : '',
      screenshotAction: existingTrade && existingTrade.screenshotPath ? 'keep' : 'none',
      newScreenshot: null, // { dataUrl, base64, mimeType, originalName }
      existingScreenshotPath: existingTrade ? existingTrade.screenshotPath : null
    };

    function seedDynamicMaps() {
      const prevRr = new Map(state.rrMap);
      state.rrMap.clear();
      if (isEdit && existingTrade && existingTrade.strategyId === state.strategyId && prevRr.size === 0) {
        for (const r of existingTrade.rrResults) {
          state.rrMap.set(r.strategyRrId, r.result);
        }
      }
      for (const rr of selectedStrategy.rrTargets) {
        if (!state.rrMap.has(rr.id)) {
          state.rrMap.set(rr.id, prevRr.get(rr.id) || 'Pending');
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
        state.newScreenshot = {
          dataUrl,
          mimeType,
          originalName: `clipboard${ext}`
        };
        state.screenshotAction = 'replace';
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

      let previewHtml = '<span class="text-muted" style="font-size:12px;">No screenshot attached. Upload a file or press Ctrl+V anywhere in this form to paste an image from your clipboard.</span>';
      if (state.newScreenshot && state.newScreenshot.dataUrl) {
        previewHtml = `<img src="${state.newScreenshot.dataUrl}" alt="Screenshot Preview" class="screenshot-preview-img" />`;
      } else if (state.screenshotAction === 'keep' && state.existingScreenshotPath) {
        const src = getMediaUrl(state.existingScreenshotPath, Date.now());
        previewHtml = `<img src="${src}" alt="Existing Trade Screenshot" class="screenshot-preview-img" onerror="this.outerHTML='<div class=\\'text-muted\\' style=\\'font-size:12px;\\'>Existing screenshot file is missing or unreadable.</div>'" />`;
      }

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
          <label class="form-label">R:R Target Results *</label>
          <div class="form-row-3">
            ${selectedStrategy.rrTargets
              .map(
                (rr) => `
              <div class="form-group" style="margin-bottom:0;">
                <label class="form-label-muted" for="rrSelect_${rr.id}">${escapeHtml(rr.label)} Target</label>
                <select id="rrSelect_${rr.id}" class="form-select rr-result-select" data-rr-id="${rr.id}">
                  <option value="Win" ${state.rrMap.get(rr.id) === 'Win' ? 'selected' : ''}>Win (+${rr.rewardMultiplier}R)</option>
                  <option value="Loss" ${state.rrMap.get(rr.id) === 'Loss' ? 'selected' : ''}>Loss (-1R)</option>
                  <option value="Pending" ${state.rrMap.get(rr.id) === 'Pending' ? 'selected' : ''}>Pending</option>
                </select>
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
          <label class="form-label">Chart Screenshot <span class="form-label-muted">(PNG, JPG, JPEG, WebP · Upload or Ctrl+V paste)</span></label>
          <div class="screenshot-box">
            <div style="display:flex; gap:8px; flex-wrap:wrap;">
              <button type="button" id="uploadScreenshotBtn" class="btn btn-secondary btn-sm">
                ${
                  state.newScreenshot || (state.screenshotAction === 'keep' && state.existingScreenshotPath)
                    ? 'Replace Screenshot'
                    : 'Upload Screenshot'
                }
              </button>
              ${
                state.newScreenshot || (state.screenshotAction === 'keep' && state.existingScreenshotPath)
                  ? '<button type="button" id="removeScreenshotBtn" class="btn btn-ghost btn-sm text-danger">Remove Screenshot</button>'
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
        seedDynamicMaps();
        renderForm();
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
          syncRrLockStates();
        });
      });

      body.querySelectorAll('.rule-eval-select').forEach((sel) => {
        sel.addEventListener('change', () => {
          state.ruleMap.set(Number(sel.dataset.ruleId), sel.value);
        });
      });

      body.querySelector('#uploadScreenshotBtn').addEventListener('click', async () => {
        try {
          const picked = await window.api.trades.pickScreenshotFile();
          if (!picked) return;
          state.newScreenshot = picked;
          state.screenshotAction = 'replace';
          renderForm();
        } catch (err) {
          toast.show(err.message || 'Failed to load screenshot.', 'error');
        }
      });

      const removeBtn = body.querySelector('#removeScreenshotBtn');
      if (removeBtn) {
        removeBtn.addEventListener('click', () => {
          state.newScreenshot = null;
          state.screenshotAction = isEdit ? 'remove' : 'none';
          renderForm();
        });
      }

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
        rrResults: Array.from(state.rrMap.entries()).map(([strategyRrId, result]) => ({
          strategyRrId,
          result
        })),
        ruleResults: Array.from(state.ruleMap.entries()).map(([strategyRuleId, evaluation]) => ({
          strategyRuleId,
          evaluation
        })),
        personalNotes: state.personalNotes,
        screenshotAction: state.screenshotAction,
        screenshot: state.newScreenshot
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
