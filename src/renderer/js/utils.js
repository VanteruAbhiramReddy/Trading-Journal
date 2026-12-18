window.TraderZ = window.TraderZ || {};

(function () {
  const DAYS_OF_WEEK = [
    'Sunday',
    'Monday',
    'Tuesday',
    'Wednesday',
    'Thursday',
    'Friday',
    'Saturday'
  ];

  function escapeHtml(str) {
    if (str === null || str === undefined) return '';
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function getTodayIso() {
    const now = new Date();
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, '0');
    const d = String(now.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }

  function getMinDateIso() {
    const now = new Date();
    const y = now.getFullYear() - 50;
    const m = String(now.getMonth() + 1).padStart(2, '0');
    const d = String(now.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }

  function getWeekdayFromIso(isoDate) {
    if (!isoDate || !/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return 'Monday';
    const [y, m, d] = isoDate.split('-').map(Number);
    const dt = new Date(y, m - 1, d);
    return DAYS_OF_WEEK[dt.getDay()];
  }

  function parse24hTime(time24) {
    if (!time24 || !/^\d{2}:\d{2}$/.test(time24)) {
      return { hour12: 9, minute: 30, period: 'AM' };
    }
    const [hStr, mStr] = time24.split(':');
    const h24 = parseInt(hStr, 10);
    const minute = parseInt(mStr, 10);
    const period = h24 >= 12 ? 'PM' : 'AM';
    let hour12 = h24 % 12;
    if (hour12 === 0) hour12 = 12;
    return { hour12, minute, period };
  }

  function formatPhaseLabel(phase) {
    if (phase === 'backtest') return 'Backtest';
    if (phase === 'forward_test') return 'Forward Test';
    if (phase === 'live') return 'Live';
    return phase || '';
  }

  function getMediaUrl(relPath, cacheBust = '') {
    if (!relPath) return '';
    const encoded = relPath
      .split('/')
      .map((seg) => encodeURIComponent(seg))
      .join('/');
    return `traderz-media://screenshots/${encoded}${cacheBust ? `?v=${encodeURIComponent(cacheBust)}` : ''}`;
  }

  function debounce(fn, delayMs = 220) {
    let timer = null;
    return (...args) => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => fn(...args), delayMs);
    };
  }

  function formatDateTime(isoStr) {
    if (!isoStr) return '';
    const dt = new Date(isoStr);
    if (Number.isNaN(dt.getTime())) return isoStr;
    return dt.toLocaleString();
  }

  function formatBytes(bytes) {
    if (!bytes && bytes !== 0) return '';
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  }

  function buildEl(tag, attrs = {}, children = []) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (k === 'className') el.className = v;
      else if (k === 'textContent') el.textContent = v;
      else if (k === 'innerHTML') el.innerHTML = v;
      else if (k.startsWith('on') && typeof v === 'function') {
        el.addEventListener(k.slice(2).toLowerCase(), v);
      } else if (v !== null && v !== undefined) {
        el.setAttribute(k, v);
      }
    }
    for (const child of Array.isArray(children) ? children : [children]) {
      if (child === null || child === undefined) continue;
      el.appendChild(typeof child === 'string' ? document.createTextNode(child) : child);
    }
    return el;
  }

  window.TraderZ.utils = {
    DAYS_OF_WEEK,
    escapeHtml,
    getTodayIso,
    getMinDateIso,
    getWeekdayFromIso,
    parse24hTime,
    formatPhaseLabel,
    getMediaUrl,
    debounce,
    formatDateTime,
    formatBytes,
    buildEl
  };
})();
