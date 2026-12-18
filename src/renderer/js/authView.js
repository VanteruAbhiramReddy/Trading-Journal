window.TraderZ = window.TraderZ || {};

(function () {
  function renderAuthView(container, onAuthenticated) {
    // Enforce clean Light Mode on Login & Registration screens
    document.documentElement.setAttribute('data-theme', 'light');

    let mode = 'login'; // 'login' | 'register'
    let errorMessage = '';
    let isSubmitting = false;

    function render() {
      const { escapeHtml } = window.TraderZ.utils;
      const isRegister = mode === 'register';

      container.innerHTML = `
        <div class="auth-shell">
          <div class="auth-card">
            <div class="auth-brand">
              <div class="auth-brand-badge">TZ</div>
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
              <div class="form-group">
                <label class="form-label" for="authUsername">Username</label>
                <input
                  id="authUsername"
                  name="username"
                  type="text"
                  class="form-input"
                  autocomplete="username"
                  placeholder="Enter your username"
                  required
                />
              </div>

              <div class="form-group">
                <label class="form-label" for="authPassword">Password</label>
                <input
                  id="authPassword"
                  name="password"
                  type="password"
                  class="form-input"
                  autocomplete="${isRegister ? 'new-password' : 'current-password'}"
                  placeholder="Enter your password"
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
                ${isSubmitting ? 'disabled' : ''}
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

      usernameInput.focus();

      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        if (isSubmitting) return;

        const username = usernameInput.value.trim();
        const password = passwordInput.value;
        const confirmPassword = confirmInput ? confirmInput.value : '';

        if (!username) {
          errorMessage = 'Username cannot be empty.';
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
