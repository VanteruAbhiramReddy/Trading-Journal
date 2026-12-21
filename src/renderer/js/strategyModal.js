window.TraderZ = window.TraderZ || {};

(function () {
  async function openStrategyModal({ existingStrategy = null, onSaved }) {
    const { modal, toast, utils } = window.TraderZ;
    const { escapeHtml } = utils;

    const isEdit = Boolean(existingStrategy);
    const [markets, initialAssets, initialTimeframes] = await Promise.all([
      window.api.strategies.getMarkets(),
      window.api.strategies.listAssets(),
      window.api.strategies.listTimeframes()
    ]);

    let assets = initialAssets;
    let timeframes = initialTimeframes;

    const state = {
      name: existingStrategy ? existingStrategy.name : '',
      description: existingStrategy ? existingStrategy.description : '',
      selectedMarketIds: new Set(
        existingStrategy
          ? Array.isArray(existingStrategy.markets) && existingStrategy.markets.length > 0
            ? existingStrategy.markets.map((m) => m.id)
            : existingStrategy.marketId
              ? [existingStrategy.marketId]
              : []
          : []
      ),
      selectedAssetIds: new Set(
        existingStrategy ? existingStrategy.assets.map((a) => a.id) : []
      ),
      selectedTimeframeIds: new Set(
        existingStrategy ? existingStrategy.timeframes.map((t) => t.id) : []
      ),
      rrTargets: existingStrategy
        ? existingStrategy.rrTargets.map((r) => ({
            id: r.id,
            rewardMultiplier: r.rewardMultiplier
          }))
        : [],
      rules: existingStrategy
        ? existingStrategy.rules.map((ru) => ({
            id: ru.id,
            ruleName: ru.ruleName
          }))
        : []
    };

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
    saveBtn.textContent = isEdit ? 'Save Changes' : 'Create Strategy';

    footer.appendChild(cancelBtn);
    footer.appendChild(saveBtn);

    let assetDropdownOpen = false;
    let tfDropdownOpen = false;
    let errorText = '';

    let modalRef = null;

    function openAddSimpleModal({ title, label, placeholder, onCreate }) {
      const subBody = document.createElement('div');
      subBody.innerHTML = `
        <div id="subErrBox" class="form-error-inline" style="display:none;"></div>
        <div class="form-group" style="margin-bottom:0;">
          <label class="form-label" for="subSimpleInput">${escapeHtml(label)}</label>
          <input id="subSimpleInput" type="text" class="form-input" placeholder="${escapeHtml(placeholder)}" />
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
      subSave.textContent = 'Save';

      subFooter.appendChild(subCancel);
      subFooter.appendChild(subSave);

      const subModal = modal.open({
        title,
        bodyEl: subBody,
        footerEl: subFooter,
        size: 'sm'
      });

      const input = subBody.querySelector('#subSimpleInput');
      const errBox = subBody.querySelector('#subErrBox');
      setTimeout(() => input.focus(), 20);

      const submit = async () => {
        const val = input.value.trim();
        if (!val) {
          errBox.textContent = `${label} cannot be empty.`;
          errBox.style.display = 'block';
          return;
        }
        subSave.disabled = true;
        try {
          await onCreate(val);
          subModal.close();
        } catch (err) {
          errBox.textContent = err && err.message ? err.message : 'Failed to save.';
          errBox.style.display = 'block';
          subSave.disabled = false;
        }
      };

      subCancel.addEventListener('click', () => subModal.close());
      subSave.addEventListener('click', submit);
      input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          submit();
        }
      });
    }

    function openAddRrModal() {
      const subBody = document.createElement('div');
      subBody.innerHTML = `
        <div id="rrErrBox" class="form-error-inline" style="display:none;"></div>
        <div class="form-group" style="margin-bottom:0;">
          <label class="form-label">Risk-to-Reward Target</label>
          <div style="display:flex; align-items:center; gap:10px;">
            <input type="text" class="form-input" value="1" readonly style="width:72px; text-align:center; font-weight:700;" aria-label="Fixed Risk Value 1" />
            <span style="font-weight:700; font-size:18px;">:</span>
            <input id="rrRightInput" type="number" min="1" step="1" class="form-input" placeholder="e.g. 3" style="flex:1;" aria-label="Reward Multiplier" />
          </div>
          <div class="form-label-muted" style="margin-top:6px;">
            Enter a positive whole number for the reward multiplier (e.g. 1 : 3).
          </div>
        </div>
      `;

      const subFooter = document.createElement('div');
      subFooter.style.display = 'flex';
      subFooter.style.gap = '8px';

      const subCancel = document.createElement('button');
      subCancel.type = 'button';
      subCancel.className = 'btn btn-secondary';
      subCancel.textContent = 'Cancel';

      const subAdd = document.createElement('button');
      subAdd.type = 'button';
      subAdd.className = 'btn btn-primary';
      subAdd.textContent = 'Add Ratio';

      subFooter.appendChild(subCancel);
      subFooter.appendChild(subAdd);

      const subModal = modal.open({
        title: 'Add R:R Ratio',
        bodyEl: subBody,
        footerEl: subFooter,
        size: 'sm'
      });

      const input = subBody.querySelector('#rrRightInput');
      const errBox = subBody.querySelector('#rrErrBox');
      setTimeout(() => input.focus(), 20);

      const submit = () => {
        const raw = input.value.trim();
        const num = Number(raw);
        if (!raw || !Number.isInteger(num) || num <= 0 || num > 1000) {
          errBox.textContent = 'Please enter a positive whole number (1 to 1000).';
          errBox.style.display = 'block';
          return;
        }
        if (state.rrTargets.some((r) => r.rewardMultiplier === num)) {
          errBox.textContent = `Ratio 1:${num} is already added to this strategy.`;
          errBox.style.display = 'block';
          return;
        }
        state.rrTargets.push({ id: null, rewardMultiplier: num });
        subModal.close();
        renderForm();
      };

      subCancel.addEventListener('click', () => subModal.close());
      subAdd.addEventListener('click', submit);
      input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          submit();
        }
      });
    }

    function renderForm() {
      const selectedAssetNames = assets
        .filter((a) => state.selectedAssetIds.has(a.id))
        .map((a) => a.name);
      const selectedTfNames = timeframes
        .filter((t) => state.selectedTimeframeIds.has(t.id))
        .map((t) => t.name);

      body.innerHTML = `
        ${errorText ? `<div class="form-error-inline">${escapeHtml(errorText)}</div>` : ''}

        <div class="form-row-2">
          <div class="form-group">
            <label class="form-label" for="stratNameInput">Strategy Name *</label>
            <input id="stratNameInput" type="text" class="form-input" value="${escapeHtml(state.name)}" placeholder="e.g. London Breakout" />
          </div>

          <div class="form-group">
            <label class="form-label">Markets * <span class="form-label-muted">(multi-select)</span></label>
            <div class="chip-list" id="stratMarketsGroup" style="padding:8px; border:1px solid var(--border-color); border-radius:7px; background:var(--bg-input);">
              ${markets
                .map(
                  (m) => `
                <label style="display:inline-flex; align-items:center; gap:5px; cursor:pointer; font-size:13px; padding:2px 6px;">
                  <input type="checkbox" class="strat-market-cb" value="${m.id}" ${
                    state.selectedMarketIds.has(m.id) ? 'checked' : ''
                  } />
                  <span>${escapeHtml(m.name)}</span>
                </label>`
                )
                .join('')}
            </div>
          </div>
        </div>

        <div class="form-group">
          <label class="form-label" for="stratDescInput">Description <span class="form-label-muted">(optional)</span></label>
          <textarea id="stratDescInput" class="form-textarea" style="min-height:68px;" placeholder="Describe the strategy setup, session, or thesis">${escapeHtml(
            state.description
          )}</textarea>
        </div>

        <div class="form-row-2">
          <div class="form-group">
            <div class="multiselect-header">
              <label class="form-label">Assets *</label>
              <button type="button" id="addAssetBtn" class="btn btn-ghost btn-xs">+ Add Asset</button>
            </div>
            <div class="multiselect-wrapper" id="assetMultiWrapper">
              <button type="button" id="assetTriggerBtn" class="multiselect-trigger">
                <span class="${selectedAssetNames.length ? '' : 'text-muted'}">
                  ${
                    selectedAssetNames.length
                      ? escapeHtml(selectedAssetNames.join(', '))
                      : 'Select assets...'
                  }
                </span>
                <span>▾</span>
              </button>
              <div id="assetPanel" class="multiselect-panel" style="display:${
                assetDropdownOpen ? 'block' : 'none'
              };">
                ${
                  assets.length === 0
                    ? '<div class="text-muted" style="padding:8px; font-size:12px;">No assets yet. Click + Add Asset.</div>'
                    : assets
                        .map(
                          (a) => `
                  <label class="multiselect-option">
                    <input type="checkbox" class="asset-checkbox" value="${a.id}" ${
                            state.selectedAssetIds.has(a.id) ? 'checked' : ''
                          } />
                    <span>${escapeHtml(a.name)}</span>
                  </label>`
                        )
                        .join('')
                }
              </div>
            </div>
          </div>

          <div class="form-group">
            <div class="multiselect-header">
              <label class="form-label">Timeframes *</label>
              <button type="button" id="addTimeframeBtn" class="btn btn-ghost btn-xs">+ Add Timeframe</button>
            </div>
            <div class="multiselect-wrapper" id="tfMultiWrapper">
              <button type="button" id="tfTriggerBtn" class="multiselect-trigger">
                <span class="${selectedTfNames.length ? '' : 'text-muted'}">
                  ${
                    selectedTfNames.length
                      ? escapeHtml(selectedTfNames.join(', '))
                      : 'Select timeframes...'
                  }
                </span>
                <span>▾</span>
              </button>
              <div id="tfPanel" class="multiselect-panel" style="display:${
                tfDropdownOpen ? 'block' : 'none'
              };">
                ${
                  timeframes.length === 0
                    ? '<div class="text-muted" style="padding:8px; font-size:12px;">No timeframes yet. Click + Add Timeframe.</div>'
                    : timeframes
                        .map(
                          (t) => `
                  <label class="multiselect-option">
                    <input type="checkbox" class="tf-checkbox" value="${t.id}" ${
                            state.selectedTimeframeIds.has(t.id) ? 'checked' : ''
                          } />
                    <span>${escapeHtml(t.name)}</span>
                  </label>`
                        )
                        .join('')
                }
              </div>
            </div>
          </div>
        </div>

        <div class="form-group">
          <label class="form-label">Risk-to-Reward Targets *</label>
          <div class="chip-list" id="rrChipsContainer">
            ${state.rrTargets
              .map(
                (rr, idx) => `
              <span class="chip">
                <span>1:${rr.rewardMultiplier}</span>
                <button type="button" class="chip-remove rr-remove-btn" data-idx="${idx}" title="Remove 1:${rr.rewardMultiplier}">×</button>
              </span>`
              )
              .join('')}
            <button type="button" id="openAddRrBtn" class="btn btn-secondary btn-xs">+ Add R:R</button>
          </div>
        </div>

        <div class="form-group" style="margin-bottom:0;">
          <div style="display:flex; align-items:center; justify-content:space-between; margin-bottom:6px;">
            <label class="form-label" style="margin:0;">Custom Boolean Rules <span class="form-label-muted">(evaluated Yes/No on every trade)</span></label>
            <button type="button" id="addRuleRowBtn" class="btn btn-secondary btn-xs">+ Add Rule</button>
          </div>
          <div class="rules-list" id="rulesListContainer">
            ${
              state.rules.length === 0
                ? '<div class="text-muted" style="font-size:12px; padding:8px 0;">No Boolean rules configured yet. Click + Add Rule to define entry or confluence rules.</div>'
                : state.rules
                    .map(
                      (rule, idx) => `
                <div class="rule-row">
                  <span class="text-muted" style="font-size:12px; width:22px;">#${idx + 1}</span>
                  <input type="text" class="form-input rule-name-input" data-idx="${idx}" value="${escapeHtml(
                        rule.ruleName
                      )}" placeholder="e.g. Liquidity Sweep" />
                  <button type="button" class="btn btn-ghost btn-xs rule-up-btn" data-idx="${idx}" ${
                        idx === 0 ? 'disabled' : ''
                      } title="Move Up">↑</button>
                  <button type="button" class="btn btn-ghost btn-xs rule-down-btn" data-idx="${idx}" ${
                        idx === state.rules.length - 1 ? 'disabled' : ''
                      } title="Move Down">↓</button>
                  <button type="button" class="btn btn-ghost btn-xs text-danger rule-del-btn" data-idx="${idx}" title="Remove Rule">✕</button>
                </div>`
                    )
                    .join('')
            }
          </div>
        </div>
      `;

      body.querySelector('#stratNameInput').addEventListener('input', (e) => {
        state.name = e.target.value;
      });
      body.querySelectorAll('.strat-market-cb').forEach((cb) => {
        cb.addEventListener('change', () => {
          const id = Number(cb.value);
          if (cb.checked) state.selectedMarketIds.add(id);
          else state.selectedMarketIds.delete(id);
        });
      });
      body.querySelector('#stratDescInput').addEventListener('input', (e) => {
        state.description = e.target.value;
      });

      body.querySelector('#assetTriggerBtn').addEventListener('click', () => {
        assetDropdownOpen = !assetDropdownOpen;
        tfDropdownOpen = false;
        renderForm();
      });

      body.querySelector('#tfTriggerBtn').addEventListener('click', () => {
        tfDropdownOpen = !tfDropdownOpen;
        assetDropdownOpen = false;
        renderForm();
      });

      body.querySelectorAll('.asset-checkbox').forEach((cb) => {
        cb.addEventListener('change', () => {
          const id = Number(cb.value);
          if (cb.checked) state.selectedAssetIds.add(id);
          else state.selectedAssetIds.delete(id);
          const triggerText = body.querySelector('#assetTriggerBtn span');
          const names = assets.filter((a) => state.selectedAssetIds.has(a.id)).map((a) => a.name);
          triggerText.textContent = names.length ? names.join(', ') : 'Select assets...';
          triggerText.className = names.length ? '' : 'text-muted';
        });
      });

      body.querySelectorAll('.tf-checkbox').forEach((cb) => {
        cb.addEventListener('change', () => {
          const id = Number(cb.value);
          if (cb.checked) state.selectedTimeframeIds.add(id);
          else state.selectedTimeframeIds.delete(id);
          const triggerText = body.querySelector('#tfTriggerBtn span');
          const names = timeframes
            .filter((t) => state.selectedTimeframeIds.has(t.id))
            .map((t) => t.name);
          triggerText.textContent = names.length ? names.join(', ') : 'Select timeframes...';
          triggerText.className = names.length ? '' : 'text-muted';
        });
      });

      body.querySelector('#addAssetBtn').addEventListener('click', () => {
        openAddSimpleModal({
          title: 'Add Asset',
          label: 'Asset Name',
          placeholder: 'e.g. EURUSD, AAPL, BTCUSDT',
          onCreate: async (name) => {
            const created = await window.api.strategies.createAsset(name);
            assets = await window.api.strategies.listAssets();
            state.selectedAssetIds.add(created.id);
            assetDropdownOpen = true;
            toast.show(`Asset "${created.name}" added and selected.`, 'success');
            renderForm();
          }
        });
      });

      body.querySelector('#addTimeframeBtn').addEventListener('click', () => {
        openAddSimpleModal({
          title: 'Add Timeframe',
          label: 'Timeframe Name',
          placeholder: 'e.g. M5, M15, H1, D1',
          onCreate: async (name) => {
            const created = await window.api.strategies.createTimeframe(name);
            timeframes = await window.api.strategies.listTimeframes();
            state.selectedTimeframeIds.add(created.id);
            tfDropdownOpen = true;
            toast.show(`Timeframe "${created.name}" added and selected.`, 'success');
            renderForm();
          }
        });
      });

      body.querySelector('#openAddRrBtn').addEventListener('click', openAddRrModal);

      body.querySelectorAll('.rr-remove-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
          const idx = Number(btn.dataset.idx);
          state.rrTargets.splice(idx, 1);
          renderForm();
        });
      });

      body.querySelector('#addRuleRowBtn').addEventListener('click', () => {
        state.rules.push({ id: null, ruleName: '' });
        renderForm();
        const inputs = body.querySelectorAll('.rule-name-input');
        if (inputs.length > 0) inputs[inputs.length - 1].focus();
      });

      body.querySelectorAll('.rule-name-input').forEach((inp) => {
        inp.addEventListener('input', () => {
          const idx = Number(inp.dataset.idx);
          state.rules[idx].ruleName = inp.value;
        });
      });

      body.querySelectorAll('.rule-up-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
          const idx = Number(btn.dataset.idx);
          if (idx > 0) {
            const tmp = state.rules[idx - 1];
            state.rules[idx - 1] = state.rules[idx];
            state.rules[idx] = tmp;
            renderForm();
          }
        });
      });

      body.querySelectorAll('.rule-down-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
          const idx = Number(btn.dataset.idx);
          if (idx < state.rules.length - 1) {
            const tmp = state.rules[idx + 1];
            state.rules[idx + 1] = state.rules[idx];
            state.rules[idx] = tmp;
            renderForm();
          }
        });
      });

      body.querySelectorAll('.rule-del-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
          const idx = Number(btn.dataset.idx);
          state.rules.splice(idx, 1);
          renderForm();
        });
      });
    }

    const onOutsideDropdownClick = (e) => {
      if (!assetDropdownOpen && !tfDropdownOpen) return;
      const assetWrap = body.querySelector('#assetMultiWrapper');
      const tfWrap = body.querySelector('#tfMultiWrapper');
      let changed = false;
      if (assetDropdownOpen && assetWrap && !assetWrap.contains(e.target)) {
        assetDropdownOpen = false;
        changed = true;
      }
      if (tfDropdownOpen && tfWrap && !tfWrap.contains(e.target)) {
        tfDropdownOpen = false;
        changed = true;
      }
      if (changed) renderForm();
    };
    document.addEventListener('mousedown', onOutsideDropdownClick);

    renderForm();

    modalRef = modal.open({
      title: isEdit ? `Edit Strategy — ${existingStrategy.name}` : 'Create Strategy',
      bodyEl: body,
      footerEl: footer,
      size: 'lg',
      onClose: () => {
        document.removeEventListener('mousedown', onOutsideDropdownClick);
      }
    });

    cancelBtn.addEventListener('click', () => modalRef.close());

    saveBtn.addEventListener('click', async () => {
      errorText = '';
      if (!state.name.trim()) {
        errorText = 'Strategy name is required.';
        renderForm();
        return;
      }
      if (state.selectedMarketIds.size === 0) {
        errorText = 'Please select at least one Market category.';
        renderForm();
        return;
      }
      if (state.selectedAssetIds.size === 0) {
        errorText = 'Select at least one Asset.';
        renderForm();
        return;
      }
      if (state.selectedTimeframeIds.size === 0) {
        errorText = 'Select at least one Timeframe.';
        renderForm();
        return;
      }
      if (state.rrTargets.length === 0) {
        errorText = 'Configure at least one Risk-to-Reward target.';
        renderForm();
        return;
      }
      for (const r of state.rules) {
        if (!r.ruleName.trim()) {
          errorText = 'All Boolean rule rows must have a non-empty rule name (or remove empty rows).';
          renderForm();
          return;
        }
      }

      const marketIds = Array.from(state.selectedMarketIds);
      const payload = {
        name: state.name.trim(),
        description: state.description.trim(),
        marketId: marketIds[0],
        marketIds,
        assetIds: Array.from(state.selectedAssetIds),
        timeframeIds: Array.from(state.selectedTimeframeIds),
        rrTargets: state.rrTargets,
        rules: state.rules.map((r) => ({ id: r.id, ruleName: r.ruleName.trim() }))
      };

      saveBtn.disabled = true;
      try {
        const saved = isEdit
          ? await window.api.strategies.update(existingStrategy.id, payload)
          : await window.api.strategies.create(payload);
        toast.show(
          isEdit ? 'Strategy updated successfully.' : 'Strategy created successfully.',
          'success'
        );
        modalRef.close();
        if (typeof onSaved === 'function') onSaved(saved);
      } catch (err) {
        errorText = err && err.message ? err.message : 'Failed to save strategy.';
        saveBtn.disabled = false;
        renderForm();
      }
    });
  }

  window.TraderZ.strategyModal = { open: openStrategyModal };
})();
