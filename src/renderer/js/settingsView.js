window.TraderZ = window.TraderZ || {};

(function () {
  async function renderSettingsView(container, { currentTheme, onThemeChange }) {
    const { toast, modal, utils } = window.TraderZ;
    const { escapeHtml, formatDateTime, formatBytes } = utils;

    async function loadAndRender() {
      let info = null;
      try {
        info = await window.api.system.getInfo();
      } catch (err) {
        toast.show(err.message || 'Failed to load settings.', 'error');
        return;
      }

      container.innerHTML = `
        <div class="page-header">
          <div>
            <h1 class="page-title">Application Settings &amp; Backups</h1>
            <p class="page-subtitle">Manage appearance, local data paths, database integrity, and backup recovery</p>
          </div>
        </div>

        <div class="analytics-grid-2">
          <div class="section-card">
            <h2 class="section-title">Appearance</h2>
            <p class="text-muted" style="margin-top:0;">
              Choose your preferred theme when signed in. The login screen always uses high-contrast Light Mode.
            </p>
            <div class="segmented-control">
              <button type="button" id="setLightBtn" class="segmented-btn ${
                currentTheme === 'light' ? 'active' : ''
              }">Light Mode</button>
              <button type="button" id="setDarkBtn" class="segmented-btn ${
                currentTheme === 'dark' ? 'active' : ''
              }">Dark Mode</button>
            </div>
          </div>

          <div class="section-card">
            <h2 class="section-title">Database Integrity &amp; Storage</h2>
            <div style="font-size:13px; display:flex; flex-direction:column; gap:6px;">
              <div><strong>Integrity Status:</strong> <span class="badge ${
                info.integrity.ok ? 'badge-win' : 'badge-loss'
              }">${info.integrity.ok ? 'OK' : escapeHtml(info.integrity.result)}</span></div>
              <div><strong>User Data Directory:</strong> <code>${escapeHtml(info.paths.userDataDir)}</code></div>
              <div><strong>Screenshots Folder:</strong> <code>${escapeHtml(info.paths.screenshotsDir)}</code></div>
              <div><strong>Backups Folder:</strong> <code>${escapeHtml(info.paths.backupsDir)}</code></div>
            </div>
            <div style="margin-top:12px;">
              <button type="button" id="checkIntegrityBtn" class="btn btn-secondary btn-sm">Run Integrity Check</button>
            </div>
          </div>
        </div>

        <div class="section-card" style="margin-top:16px;">
          <div class="analytics-card-header">
            <div>
              <h2 class="section-title" style="margin-bottom:2px;">Local Backup &amp; Recovery</h2>
              <span class="text-muted" style="font-size:12px;">
                Last Backup: ${
                  info.lastBackupAt ? escapeHtml(formatDateTime(info.lastBackupAt)) : 'None recorded'
                }
              </span>
            </div>
            <div style="display:flex; gap:10px; align-items:center; flex-wrap:wrap;">
              <label style="font-size:12px; font-weight:600;">
                Keep last
                <input id="retentionInput" type="number" min="1" max="100" value="${
                  info.retentionCount
                }" class="form-input" style="width:70px; display:inline-block; padding:4px 8px; margin:0 4px;" />
                backups
              </label>
              <button type="button" id="saveRetentionBtn" class="btn btn-secondary btn-sm">Save Policy</button>
              <button type="button" id="createBackupBtn" class="btn btn-primary btn-sm">Create Backup Now</button>
              <button type="button" id="restoreLatestBtn" class="btn btn-danger btn-sm" ${
                info.backups.length === 0 ? 'disabled' : ''
              }>Restore Latest Valid Backup</button>
            </div>
          </div>

          ${
            info.backups.length === 0
              ? '<div class="text-muted" style="font-size:13px;">No backups found yet.</div>'
              : `
          <div style="overflow-x:auto;">
            <table class="data-table">
              <thead>
                <tr>
                  <th>Backup File</th>
                  <th>Created</th>
                  <th>Size</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                ${info.backups
                  .map(
                    (b) => `
                  <tr>
                    <td><code>${escapeHtml(b.filename)}</code></td>
                    <td>${escapeHtml(formatDateTime(b.createdAt))}</td>
                    <td>${escapeHtml(formatBytes(b.sizeBytes))}</td>
                    <td>
                      <button type="button" class="btn btn-secondary btn-xs restore-one-btn" data-filename="${escapeHtml(
                        b.filename
                      )}">Restore</button>
                    </td>
                  </tr>`
                  )
                  .join('')}
              </tbody>
            </table>
          </div>`
          }
        </div>
      `;

      container.querySelector('#setLightBtn').addEventListener('click', () => {
        currentTheme = 'light';
        onThemeChange('light');
        loadAndRender();
      });

      container.querySelector('#setDarkBtn').addEventListener('click', () => {
        currentTheme = 'dark';
        onThemeChange('dark');
        loadAndRender();
      });

      container.querySelector('#checkIntegrityBtn').addEventListener('click', async () => {
        try {
          const res = await window.api.system.checkIntegrity();
          toast.show(
            res.ok ? 'SQLite integrity check passed (ok).' : `Integrity issue: ${res.result}`,
            res.ok ? 'success' : 'error'
          );
          loadAndRender();
        } catch (err) {
          toast.show(err.message || 'Integrity check failed.', 'error');
        }
      });

      container.querySelector('#saveRetentionBtn').addEventListener('click', async () => {
        const val = Number(container.querySelector('#retentionInput').value);
        try {
          await window.api.system.setBackupRetention(val);
          toast.show(`Backup retention policy updated to keep ${val} backups.`, 'success');
          loadAndRender();
        } catch (err) {
          toast.show(err.message || 'Failed to update retention policy.', 'error');
        }
      });

      container.querySelector('#createBackupBtn').addEventListener('click', async () => {
        try {
          const created = await window.api.system.createBackup();
          toast.show(`Backup created: ${created.filename}`, 'success');
          loadAndRender();
        } catch (err) {
          toast.show(err.message || 'Backup failed.', 'error');
        }
      });

      const handleRestore = async (filename = null) => {
        const ok = await modal.confirm({
          title: 'Restore Database Backup',
          message: filename
            ? `Restore the database from "${filename}"? Any changes made after this backup was created will be replaced.`
            : 'Restore the database from the most recent valid backup? Any changes made after that backup will be replaced.',
          confirmText: 'Restore Backup',
          danger: true
        });
        if (!ok) return;

        try {
          const res = await window.api.system.restoreBackup(filename);
          toast.show(`Database restored from ${res.restoredFrom}.`, 'success');
          loadAndRender();
        } catch (err) {
          toast.show(err.message || 'Backup restore failed.', 'error');
        }
      };

      const latestBtn = container.querySelector('#restoreLatestBtn');
      if (latestBtn) latestBtn.addEventListener('click', () => handleRestore(null));

      container.querySelectorAll('.restore-one-btn').forEach((btn) => {
        btn.addEventListener('click', () => handleRestore(btn.dataset.filename));
      });
    }

    await loadAndRender();
  }

  window.TraderZ.settingsView = { render: renderSettingsView };
})();
