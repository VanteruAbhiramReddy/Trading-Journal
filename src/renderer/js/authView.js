window.TraderZ = window.TraderZ || {};

(function () {
  async function renderAuthView(container, onAuthenticated) {
    // Enforce clean Light Mode on Login & Registration screens
    document.documentElement.setAttribute('data-theme', 'light');

    let mode = 'login'; // 'login' | 'register'
    let errorMessage = '';
    let isSubmitting = false;
    let localUsers = [];

    try {
      localUsers = await window.api.auth.listLocalUsers();
    } catch {
      localUsers = [];
    }

    function render() {
      const { escapeHtml } = window.TraderZ.utils;
      const isRegister = mode === 'register';
      const hasUsers = localUsers.length > 0;

      container.innerHTML = `
        <div class="auth-shell">
          <div class="auth-card">
            <div class="auth-brand">
              <img
                src="../assets/icon.png"
                alt="TraderZ Logo"
                style="width:56px; height:56px; border-radius:12px; object-fit:cover; margin-bottom:10px; box-shadow:0 2px 8px rgba(15,23,42,0.12);"
              />
              <h1>TraderZ</h1>
              <p>Offline-First Trading Journal &amp; Strategy Backtester</p>
            </div>

            <div class="auth-tabs" role="tablist">
              <button
                type="button"
                id="tabSignIn"
                class="auth-tab-btn ${!isRegister ? 'active' : ''}"
                role="tab"
                aria-selected="${!isRegister}"
              >Sign In</button>
              <button
                type="button"
                id="tabCreateAccount"
                class="auth-tab-btn ${isRegister ? 'active' : ''}"
                role="tab"
                aria-selected="${isRegister}"
              >Create Account</button>
            </div>

            ${errorMessage ? `<div class="auth-error" role="alert">${escapeHtml(errorMessage)}</div>` : ''}

            <form id="authForm" novalidate>
              ${
                !isRegister
                  ? `
                <div class="form-group">
                  <label class="form-label" for="authUsername">Select Local Account</label>
                  ${
                    hasUsers
                      ? `<select id="authUsername" name="username" class="form-select" required>
                          ${localUsers
                            .map(
                              (u) =>
                                `<option value="${escapeHtml(u.username)}">${escapeHtml(
                                  u.username
                                )}</option>`
                            )
                            .join('')}
                        </select>`
                      : `<div class="auth-error" style="background:#f1f5f9; border-color:#cbd5e1; color:#475569; margin-bottom:0;">
                          No local accounts found on this device. Switch to <strong>Create Account</strong> to get started.
                        </div>`
                  }
                </div>`
                  : `
                <div class="form-group">
                  <label class="form-label" for="authUsername">Username</label>
                  <input
                    id="authUsername"
                    name="username"
                    type="text"
                    class="form-input"
                    autocomplete="username"
                    placeholder="Choose a username"
                    required
                  />
                </div>`
              }

              <div class="form-group">
                <label class="form-label" for="authPassword">Password</label>
                <input
                  id="authPassword"
                  name="password"
                  type="password"
                  class="form-input"
                  autocomplete="${isRegister ? 'new-password' : 'current-password'}"
                  placeholder="Enter your password"
                  ${!isRegister && !hasUsers ? 'disabled' : ''}
                  required
                />
              </div>

              ${
                isRegister
                  ? `
              <div class="form-group">
                <label class="form-label" for="authConfirmPassword">Confirm Password</label>
                <input
                  id="authConfirmPassword"
                  name="confirmPassword"
                  type="password"
                  class="form-input"
                  autocomplete="new-password"
                  placeholder="Re-enter your password"
                  required
                />
              </div>`
                  : ''
              }

              <button
                type="submit"
                id="authSubmitBtn"
                class="btn btn-primary"
                style="width: 100%; margin-top: 6px; padding: 10px 14px;"
                ${isSubmitting || (!isRegister && !hasUsers) ? 'disabled' : ''}
              >
                ${isRegister ? 'Create Account' : 'Sign In'}
              </button>
            </form>
          </div>
        </div>
      `;

      document.getElementById('tabSignIn').addEventListener('click', () => {
        if (mode !== 'login') {
          mode = 'login';
          errorMessage = '';
          render();
        }
      });

      document.getElementById('tabCreateAccount').addEventListener('click', () => {
        if (mode !== 'register') {
          mode = 'register';
          errorMessage = '';
          render();
        }
      });

      const form = document.getElementById('authForm');
      const usernameInput = document.getElementById('authUsername');
      const passwordInput = document.getElementById('authPassword');
      const confirmInput = document.getElementById('authConfirmPassword');

      if (isRegister && usernameInput) {
        usernameInput.focus();
      } else if (!isRegister && hasUsers && passwordInput) {
        passwordInput.focus();
      }

      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        if (isSubmitting) return;
        if (!isRegister && !hasUsers) return;

        const username = usernameInput ? usernameInput.value.trim() : '';
        const password = passwordInput ? passwordInput.value : '';
        const confirmPassword = confirmInput ? confirmInput.value : '';

        if (!username) {
          errorMessage = isRegister ? 'Username cannot be empty.' : 'Please select an account.';
          render();
          return;
        }
        if (!password) {
          errorMessage = 'Password cannot be empty.';
          render();
          return;
        }
        if (isRegister && password !== confirmPassword) {
          errorMessage = 'Password confirmation does not match.';
          render();
          return;
        }

        isSubmitting = true;
        errorMessage = '';
        const submitBtn = document.getElementById('authSubmitBtn');
        if (submitBtn) submitBtn.disabled = true;

        try {
          const user = isRegister
            ? await window.api.auth.register({ username, password, confirmPassword })
            : await window.api.auth.login({ username, password });
          onAuthenticated(user);
        } catch (err) {
          isSubmitting = false;
          errorMessage = err && err.message ? err.message : 'Authentication failed.';
          render();
        }
      });
    }

    render();
  }

  window.TraderZ.authView = { render: renderAuthView };
})();
