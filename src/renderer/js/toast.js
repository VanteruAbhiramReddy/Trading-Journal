window.TraderZ = window.TraderZ || {};

(function () {
  function showToast(message, type = 'info', durationMs = 3600) {
    const container = document.getElementById('toastContainer');
    if (!container) return;

    const toast = document.createElement('div');
    toast.className = `toast toast-${type}`;
    toast.textContent = message;
    container.appendChild(toast);

    setTimeout(() => {
      if (toast.parentNode) {
        toast.parentNode.removeChild(toast);
      }
    }, durationMs);
  }

  async function runAction(btn, actionFn) {
    if (btn && btn.disabled) return;
    const origText = btn ? btn.textContent : null;
    if (btn) {
      btn.disabled = true;
    }
    try {
      return await actionFn();
    } catch (err) {
      showToast(err && err.message ? err.message : 'An unexpected error occurred.', 'error', 5000);
      throw err;
    } finally {
      if (btn) {
        btn.disabled = false;
        if (origText !== null && btn.textContent === origText) {
          btn.textContent = origText;
        }
      }
    }
  }

  window.addEventListener('error', (event) => {
    const msg = event && event.message ? event.message : 'An unexpected UI error occurred.';
    showToast(msg, 'error', 5000);
  });

  window.addEventListener('unhandledrejection', (event) => {
    const reason = event && event.reason;
    const msg = reason && reason.message ? reason.message : 'An unexpected background error occurred.';
    showToast(msg, 'error', 5000);
  });

  window.TraderZ.toast = {
    show: showToast,
    runAction
  };
})();
