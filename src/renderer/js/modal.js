window.TraderZ = window.TraderZ || {};

(function () {
  const modalStack = [];

  function openModal({ title, bodyEl, footerEl = null, size = 'md', onClose = null }) {
    const root = document.getElementById('modalRoot');
    const backdrop = document.createElement('div');
    backdrop.className = 'modal-backdrop';
    backdrop.style.zIndex = String(200 + modalStack.length * 10);

    const dialog = document.createElement('div');
    dialog.className = `modal-dialog modal-${size}`;
    dialog.setAttribute('role', 'dialog');
    dialog.setAttribute('aria-modal', 'true');

    const header = document.createElement('div');
    header.className = 'modal-header';

    const titleEl = document.createElement('h2');
    titleEl.className = 'modal-title';
    titleEl.textContent = title;

    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'btn btn-ghost btn-sm';
    closeBtn.textContent = '✕';
    closeBtn.setAttribute('aria-label', 'Close');

    header.appendChild(titleEl);
    header.appendChild(closeBtn);

    const body = document.createElement('div');
    body.className = 'modal-body';
    if (typeof bodyEl === 'string') {
      body.innerHTML = bodyEl;
    } else if (bodyEl) {
      body.appendChild(bodyEl);
    }

    dialog.appendChild(header);
    dialog.appendChild(body);

    if (footerEl) {
      const footer = document.createElement('div');
      footer.className = 'modal-footer';
      footer.appendChild(footerEl);
      dialog.appendChild(footer);
    }

    backdrop.appendChild(dialog);
    root.appendChild(backdrop);

    const entry = { backdrop, onClose };
    modalStack.push(entry);

    const closeThis = () => {
      const idx = modalStack.indexOf(entry);
      if (idx === -1) return;
      modalStack.splice(idx, 1);
      if (backdrop.parentNode) {
        backdrop.parentNode.removeChild(backdrop);
      }
      if (typeof onClose === 'function') {
        onClose();
      }
    };

    closeBtn.addEventListener('click', closeThis);
    backdrop.addEventListener('mousedown', (e) => {
      if (e.target === backdrop) {
        closeThis();
      }
    });

    return {
      close: closeThis,
      body,
      dialog
    };
  }

  function closeTopModal() {
    if (modalStack.length === 0) return;
    const top = modalStack.pop();
    if (top.backdrop.parentNode) {
      top.backdrop.parentNode.removeChild(top.backdrop);
    }
    if (typeof top.onClose === 'function') {
      top.onClose();
    }
  }

  function closeAllModals() {
    while (modalStack.length > 0) {
      closeTopModal();
    }
  }

  function confirmDialog({ title, message, confirmText = 'Confirm', danger = false }) {
    return new Promise((resolve) => {
      let resolved = false;
      const body = document.createElement('div');
      const p = document.createElement('p');
      p.style.margin = '0';
      p.textContent = message;
      body.appendChild(p);

      const footer = document.createElement('div');
      footer.style.display = 'flex';
      footer.style.gap = '10px';

      const cancelBtn = document.createElement('button');
      cancelBtn.type = 'button';
      cancelBtn.className = 'btn btn-secondary';
      cancelBtn.textContent = 'Cancel';

      const confirmBtn = document.createElement('button');
      confirmBtn.type = 'button';
      confirmBtn.className = danger ? 'btn btn-danger' : 'btn btn-primary';
      confirmBtn.textContent = confirmText;

      footer.appendChild(cancelBtn);
      footer.appendChild(confirmBtn);

      const modal = openModal({
        title,
        bodyEl: body,
        footerEl: footer,
        size: 'sm',
        onClose: () => {
          if (!resolved) {
            resolved = true;
            resolve(false);
          }
        }
      });

      cancelBtn.addEventListener('click', () => {
        if (!resolved) {
          resolved = true;
          modal.close();
          resolve(false);
        }
      });

      confirmBtn.addEventListener('click', () => {
        if (!resolved) {
          resolved = true;
          modal.close();
          resolve(true);
        }
      });
    });
  }

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && modalStack.length > 0) {
      e.preventDefault();
      closeTopModal();
    }
  });

  window.TraderZ.modal = {
    open: openModal,
    closeTop: closeTopModal,
    closeAll: closeAllModals,
    confirm: confirmDialog
  };
})();
