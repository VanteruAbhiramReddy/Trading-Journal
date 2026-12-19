(function () {
  const { authView, dashboardView, strategyView, notesView, dataTransferView, settingsView, toast, modal, utils } =
    window.TraderZ;
  const { escapeHtml } = utils;

  const appRoot = document.getElementById('appRoot');
  let currentUser = null;
  let currentRoute = 'dashboard'; // 'dashboard' | 'strategy' | 'notes' | 'export' | 'import' | 'settings'
  let activeStrategyId = null;
  let currentViewCleanup = null;

  function applyTheme(theme, persist = false) {
    const resolved = theme === 'dark' ? 'dark' : 'light';
    document.documentElement.setAttribute('data-theme', resolved);
    if (currentUser) {
      currentUser.theme = resolved;
      try {
        localStorage.setItem(`traderz_theme_${currentUser.id}`, resolved);
      } catch {
        // ignore storage restrictions
      }
      if (persist) {
        window.api.auth.updateTheme(resolved).catch((err) => {
          toast.show(err.message || 'Failed to persist theme preference.', 'error');
        });
      }
    }
    window.dispatchEvent(new CustomEvent('traderz:themechange', { detail: { theme: resolved } }));
  }

  function clearActiveViewCleanup() {
    if (typeof currentViewCleanup === 'function') {
      currentViewCleanup();
      currentViewCleanup = null;
    }
  }

  async function renderAuthenticatedShell() {
    clearActiveViewCleanup();
    const theme = currentUser.theme === 'dark' ? 'dark' : 'light';
    applyTheme(theme, false);

    appRoot.innerHTML = `
      <div class="app-layout">
        <header class="app-header">
          <div class="header-left">
            <button type="button" id="brandHomeBtn" class="brand-btn" title="Back to Dashboard">
              <img src="../assets/icon.png" alt="TraderZ" class="brand-icon" style="object-fit:cover; background:transparent;" />
              <span class="brand-title">TraderZ</span>
            </button>
            <nav class="main-nav" aria-label="Main Navigation">
              <button type="button" class="nav-btn ${currentRoute === 'dashboard' || currentRoute === 'strategy' ? 'active' : ''}" data-route="dashboard">Dashboard</button>
              <button type="button" class="nav-btn ${currentRoute === 'notes' ? 'active' : ''}" data-route="notes">Notes</button>
              <button type="button" class="nav-btn ${currentRoute === 'export' ? 'active' : ''}" data-route="export">Export</button>
              <button type="button" class="nav-btn ${currentRoute === 'import' ? 'active' : ''}" data-route="import">Import</button>
              <button type="button" class="nav-btn ${currentRoute === 'settings' ? 'active' : ''}" data-route="settings">Settings</button>
            </nav>
          </div>
          <div class="header-right">
            <button type="button" id="headerThemeBtn" class="btn btn-secondary btn-sm" title="Toggle Dark/Light Theme">
              ${theme === 'dark' ? '☀ Light Mode' : '🌙 Dark Mode'}
            </button>
            <span class="user-pill">${escapeHtml(currentUser.username)}</span>
            <button type="button" id="headerLogoutBtn" class="btn btn-ghost btn-sm">Sign Out</button>
          </div>
        </header>
        <main id="mainContentMount" class="app-main"></main>
      </div>
    `;

    appRoot.querySelector('#brandHomeBtn').addEventListener('click', () => navigate('dashboard'));

    appRoot.querySelectorAll('.nav-btn').forEach((btn) => {
      btn.addEventListener('click', () => navigate(btn.dataset.route));
    });

    appRoot.querySelector('#headerThemeBtn').addEventListener('click', () => {
      const next = currentUser.theme === 'dark' ? 'light' : 'dark';
      applyTheme(next, true);
      const btn = appRoot.querySelector('#headerThemeBtn');
      if (btn) {
        btn.textContent = next === 'dark' ? '☀ Light Mode' : '🌙 Dark Mode';
      }
    });

    appRoot.querySelector('#headerLogoutBtn').addEventListener('click', async () => {
      try {
        await window.api.auth.logout();
      } catch {
        // proceed to login view anyway
      }
      modal.closeAll();
      clearActiveViewCleanup();
      currentUser = null;
      currentRoute = 'dashboard';
      activeStrategyId = null;
      showLogin();
    });

    const mount = appRoot.querySelector('#mainContentMount');
    if (currentRoute === 'dashboard') {
      await dashboardView.render(mount, {
        onOpenStrategy: (strategyId) => {
          activeStrategyId = strategyId;
          navigate('strategy');
        }
      });
    } else if (currentRoute === 'strategy' && activeStrategyId) {
      currentViewCleanup = await strategyView.render(mount, {
        strategyId: activeStrategyId,
        onBackToDashboard: () => navigate('dashboard')
      });
    } else if (currentRoute === 'notes') {
      currentViewCleanup = await notesView.render(mount);
    } else if (currentRoute === 'export') {
      dataTransferView.renderExport(mount);
    } else if (currentRoute === 'import') {
      dataTransferView.renderImport(mount);
    } else if (currentRoute === 'settings') {
      await settingsView.render(mount, {
        currentTheme: currentUser.theme,
        onThemeChange: (nextTheme) => {
          applyTheme(nextTheme, true);
          const btn = appRoot.querySelector('#headerThemeBtn');
          if (btn) {
            btn.textContent = nextTheme === 'dark' ? '☀ Light Mode' : '🌙 Dark Mode';
          }
        }
      });
    }
  }

  function navigate(route) {
    currentRoute = route;
    renderAuthenticatedShell();
  }

  function showLogin() {
    clearActiveViewCleanup();
    document.documentElement.setAttribute('data-theme', 'light');
    authView.render(appRoot, (user) => {
      currentUser = user;
      currentRoute = 'dashboard';
      activeStrategyId = null;
      renderAuthenticatedShell();
    });
  }

  async function bootstrap() {
    try {
      const user = await window.api.auth.getCurrentUser();
      if (user) {
        currentUser = user;
        renderAuthenticatedShell();
      } else {
        showLogin();
      }
    } catch {
      showLogin();
    }
  }

  bootstrap();
})();
