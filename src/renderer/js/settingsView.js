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
                      <div style="display:flex; gap:6px; flex-wrap:wrap;">
                        <button type="button" class="btn btn-secondary btn-xs restore-one-btn" data-filename="${escapeHtml(
                          b.filename
                        )}">Restore</button>
                        <button type="button" class="btn btn-secondary btn-xs rename-one-btn" data-filename="${escapeHtml(
                          b.filename
                        )}">Rename</button>
                        <button type="button" class="btn btn-danger btn-xs delete-one-btn" data-filename="${escapeHtml(
                          b.filename
                        )}">Delete</button>
                      </div>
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

      container.querySelectorAll('.rename-one-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
          const oldFilename = btn.dataset.filename;
          const baseName = oldFilename.replace(/\.db$/i, '');

          const body = document.createElement('div');
          body.innerHTML = `
            <div id="renameErrBox" class="form-error-inline" style="display:none;"></div>
            <div class="form-group" style="margin-bottom:0;">
              <label class="form-label" for="renameBackupInput">New Backup Name</label>
              <input id="renameBackupInput" type="text" class="form-input" value="${escapeHtml(baseName)}" />
            </div>
          `;

          const footer = document.createElement('div');
          footer.style.display = 'flex';
          footer.style.gap = '8px';

          const cancelBtn = document.createElement('button');
          cancelBtn.type = 'button';
          cancelBtn.className = 'btn btn-secondary';
          cancelBtn.textContent = 'Cancel';

          const saveBtn = document.createElement('button');
          saveBtn.type = 'button';
          saveBtn.className = 'btn btn-primary';
          saveBtn.textContent = 'Rename';

          footer.appendChild(cancelBtn);
          footer.appendChild(saveBtn);

          const m = modal.open({
            title: 'Rename Backup',
            bodyEl: body,
            footerEl: footer,
            size: 'sm'
          });

          const inp = body.querySelector('#renameBackupInput');
          const errBox = body.querySelector('#renameErrBox');
          setTimeout(() => {
            inp.focus();
            inp.select();
          }, 20);

          const submit = async () => {
            const newName = inp.value.trim();
            if (!newName) {
              errBox.textContent = 'Backup name cannot be empty.';
              errBox.style.display = 'block';
              return;
            }
            saveBtn.disabled = true;
            try {
              const res = await window.api.system.renameBackup(oldFilename, newName);
              toast.show(`Backup renamed to ${res.filename}.`, 'success');
              m.close();
              loadAndRender();
            } catch (err) {
              errBox.textContent = err.message || 'Failed to rename backup.';
              errBox.style.display = 'block';
              saveBtn.disabled = false;
            }
          };

          cancelBtn.addEventListener('click', () => m.close());
          saveBtn.addEventListener('click', submit);
          inp.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              submit();
            }
          });
        });
      });

      container.querySelectorAll('.delete-one-btn').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const filename = btn.dataset.filename;
          const ok = await modal.confirm({
            title: 'Delete Backup',
            message: `Permanently delete backup "${filename}"?`,
            confirmText: 'Delete',
            danger: true
          });
          if (!ok) return;
          try {
            await window.api.system.deleteBackup(filename);
            toast.show(`Backup "${filename}" deleted.`, 'success');
            loadAndRender();
          } catch (err) {
            toast.show(err.message || 'Failed to delete backup.', 'error');
          }
        });
      });
    }

    await loadAndRender();
  }

  window.TraderZ.settingsView = { render: renderSettingsView };
})();
