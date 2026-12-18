window.TraderZ = window.TraderZ || {};

(function () {
  function renderExportView(container) {
    const { toast, utils } = window.TraderZ;
    const { escapeHtml } = utils;

    container.innerHTML = `
      <div class="page-header">
        <div>
          <h1 class="page-title">Export Journal Data</h1>
          <p class="page-subtitle">Create a standard unencrypted ZIP archive of your strategies, trades, notes, and screenshots</p>
        </div>
      </div>

      <div class="section-card" style="max-width:720px;">
        <h2 class="section-title">Complete Account Export (ZIP)</h2>
        <p class="text-muted" style="margin-top:0;">
          Your export includes <code>data.json</code>, readable CSV summaries (<code>strategies.csv</code>,
          <code>trades.csv</code>, <code>notes.csv</code>), and your trade screenshots inside <code>screenshots/</code>.
          Account credentials, password hashes, and other users' data are strictly excluded.
        </p>

        <div style="display:flex; gap:12px; align-items:center; margin-top:16px;">
          <button type="button" id="runExportZipBtn" class="btn btn-primary">Export to ZIP Archive</button>
        </div>

        <div id="exportResultBox" style="margin-top:16px;"></div>
      </div>
    `;

    const btn = container.querySelector('#runExportZipBtn');
    const resultBox = container.querySelector('#exportResultBox');

    btn.addEventListener('click', async () => {
      btn.disabled = true;
      btn.textContent = 'Exporting...';
      try {
        const res = await window.api.data.exportZip();
        if (res.canceled) {
          toast.show('Export canceled.', 'info');
        } else {
          toast.show('Export archive created successfully.', 'success');
          resultBox.innerHTML = `
            <div class="section-card" style="background:var(--bg-subtle); padding:14px;">
              <strong>Export Completed</strong>
              <div style="font-size:13px; margin-top:6px;">
                <div><strong>File:</strong> ${escapeHtml(res.filePath)}</div>
                <div><strong>Strategies:</strong> ${res.strategyCount} · <strong>Trades:</strong> ${res.tradeCount} · <strong>Notes:</strong> ${res.noteCount} · <strong>Screenshots:</strong> ${res.screenshotCount}</div>
              </div>
            </div>
          `;
        }
      } catch (err) {
        toast.show(err.message || 'Export failed.', 'error');
      } finally {
        btn.disabled = false;
        btn.textContent = 'Export to ZIP Archive';
      }
    });
  }

  function renderImportView(container) {
    const { toast, utils } = window.TraderZ;
    const { escapeHtml } = utils;

    let selectedFile = null; // { filePath, fileName, preview }

    function render() {
      container.innerHTML = `
        <div class="page-header">
          <div>
            <h1 class="page-title">Import Strategies &amp; Data</h1>
            <p class="page-subtitle">Safely import strategies, trades, notes, and screenshots from a TraderZ ZIP export or JSON file</p>
          </div>
        </div>

        <div class="section-card" style="max-width:740px;">
          <h2 class="section-title">Select Archive or JSON File</h2>
          <p class="text-muted" style="margin-top:0;">
            Imports generate fresh database IDs, preserve existing strategies (renaming duplicates as
            <code>(Imported)</code>), match assets and timeframes case-insensitively, create a backup first,
            and execute inside an atomic SQLite transaction.
          </p>

          <div style="display:flex; gap:10px; align-items:center; flex-wrap:wrap; margin-top:12px;">
            <button type="button" id="pickImportFileBtn" class="btn btn-secondary">Choose Export File (.zip / .json)</button>
            ${
              selectedFile
                ? `<span class="chip">${escapeHtml(selectedFile.fileName)}</span>`
                : '<span class="text-muted">No file selected</span>'
            }
          </div>

          ${
            selectedFile
              ? `
          <div class="section-card" style="background:var(--bg-subtle); margin-top:16px; padding:16px;">
            <h3 style="margin:0 0 8px; font-size:15px;">Archive Preview</h3>
            <div style="font-size:13px; margin-bottom:12px;">
              <div><strong>Strategies:</strong> ${selectedFile.preview.strategyCount} (${escapeHtml(
                  selectedFile.preview.strategyNames.join(', ')
                )})</div>
              <div><strong>Trades:</strong> ${selectedFile.preview.tradeCount} · <strong>Screenshots:</strong> ${
                  selectedFile.preview.screenshotCount
                } · <strong>Notes:</strong> ${selectedFile.preview.noteCount}</div>
            </div>

            <div style="display:flex; flex-direction:column; gap:8px; margin-bottom:14px;">
              <label style="display:flex; align-items:center; gap:8px; cursor:pointer;">
                <input type="checkbox" id="impIncludeTrades" checked />
                <span>Import trades and screenshots (${selectedFile.preview.tradeCount} trades)</span>
              </label>
              <label style="display:flex; align-items:center; gap:8px; cursor:pointer;">
                <input type="checkbox" id="impIncludeNotes" checked />
                <span>Import personal notes (${selectedFile.preview.noteCount} notes)</span>
              </label>
            </div>

            <button type="button" id="runImportBtn" class="btn btn-primary">Run Safe Import</button>
          </div>`
              : ''
          }

          <div id="importResultBox" style="margin-top:16px;"></div>
        </div>
      `;

      container.querySelector('#pickImportFileBtn').addEventListener('click', async () => {
        try {
          const res = await window.api.data.pickImportFile();
          if (!res) return;
          selectedFile = res;
          render();
        } catch (err) {
          toast.show(err.message || 'Invalid or unsafe import file.', 'error');
        }
      });

      const runBtn = container.querySelector('#runImportBtn');
      if (runBtn) {
        runBtn.addEventListener('click', async () => {
          const includeTrades = container.querySelector('#impIncludeTrades').checked;
          const includeNotes = container.querySelector('#impIncludeNotes').checked;
          runBtn.disabled = true;
          runBtn.textContent = 'Importing...';
          try {
            const summary = await window.api.data.importFile({
              filePath: selectedFile.filePath,
              includeTrades,
              includeNotes
            });
            toast.show('Import completed successfully.', 'success');
            const resultBox = container.querySelector('#importResultBox');
            resultBox.innerHTML = `
              <div class="section-card" style="background:var(--success-soft); padding:14px;">
                <strong>Import Successful</strong>
                <div style="font-size:13px; margin-top:6px;">
                  Imported ${summary.importedStrategies} strategies, ${summary.importedTrades} trades, and ${
                    summary.importedNotes
                  } notes.
                  ${
                    summary.renamedStrategies.length > 0
                      ? `<div style="margin-top:4px;">Renamed collisions: ${summary.renamedStrategies
                          .map((r) => `${escapeHtml(r.original)} → ${escapeHtml(r.importedAs)}`)
                          .join(', ')}</div>`
                      : ''
                  }
                </div>
              </div>
            `;
          } catch (err) {
            toast.show(err.message || 'Import failed and was rolled back.', 'error', 5000);
          } finally {
            runBtn.disabled = false;
            runBtn.textContent = 'Run Safe Import';
          }
        });
      }
    }

    render();
  }

  window.TraderZ.dataTransferView = {
    renderExport: renderExportView,
    renderImport: renderImportView
  };
})();
