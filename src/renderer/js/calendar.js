window.TraderZ = window.TraderZ || {};

(function () {
  const MONTHS = [
    'January',
    'February',
    'March',
    'April',
    'May',
    'June',
    'July',
    'August',
    'September',
    'October',
    'November',
    'December'
  ];

  function createCalendarInput({ initialDate, onChange }) {
    const { getTodayIso, getMinDateIso } = window.TraderZ.utils;
    const todayIso = getTodayIso();
    const minIso = getMinDateIso();

    let selectedIso = initialDate && /^\d{4}-\d{2}-\d{2}$/.test(initialDate)
      ? initialDate
      : todayIso;

    if (selectedIso > todayIso) selectedIso = todayIso;
    if (selectedIso < minIso) selectedIso = minIso;

    const [initY, initM] = selectedIso.split('-').map(Number);
    let viewYear = initY;
    let viewMonth = initM - 1; // 0-indexed
    let isOpen = false;

    const wrapper = document.createElement('div');
    wrapper.className = 'calendar-anchor';

    const trigger = document.createElement('button');
    trigger.type = 'button';
    trigger.className = 'form-input';
    trigger.style.textAlign = 'left';
    trigger.style.display = 'flex';
    trigger.style.justifyContent = 'space-between';
    trigger.style.alignItems = 'center';
    trigger.style.cursor = 'pointer';

    const labelSpan = document.createElement('span');
    labelSpan.textContent = selectedIso;
    const iconSpan = document.createElement('span');
    iconSpan.className = 'text-muted';
    iconSpan.textContent = '📅';
    trigger.appendChild(labelSpan);
    trigger.appendChild(iconSpan);

    const popover = document.createElement('div');
    popover.className = 'calendar-popover';
    popover.style.display = 'none';

    wrapper.appendChild(trigger);
    wrapper.appendChild(popover);

    const todayDate = new Date();
    const maxYear = todayDate.getFullYear();
    const minYear = maxYear - 50;

    function formatIso(y, mZero, d) {
      return `${y}-${String(mZero + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    }

    function selectDate(iso) {
      const currentToday = getTodayIso();
      const currentMin = getMinDateIso();
      if (iso > currentToday || iso < currentMin) return;
      selectedIso = iso;
      labelSpan.textContent = iso;
      const [y, m] = iso.split('-').map(Number);
      viewYear = y;
      viewMonth = m - 1;
      close();
      if (typeof onChange === 'function') {
        onChange(selectedIso);
      }
    }

    function renderPopover() {
      const currentToday = getTodayIso();
      const currentMin = getMinDateIso();

      popover.innerHTML = '';

      const header = document.createElement('div');
      header.className = 'calendar-header';

      const prevBtn = document.createElement('button');
      prevBtn.type = 'button';
      prevBtn.className = 'btn btn-secondary btn-xs';
      prevBtn.textContent = '‹';
      prevBtn.title = 'Previous Month';
      prevBtn.addEventListener('click', () => {
        if (viewMonth === 0) {
          if (viewYear > minYear) {
            viewYear -= 1;
            viewMonth = 11;
          }
        } else {
          viewMonth -= 1;
        }
        renderPopover();
      });

      const nextBtn = document.createElement('button');
      nextBtn.type = 'button';
      nextBtn.className = 'btn btn-secondary btn-xs';
      nextBtn.textContent = '›';
      nextBtn.title = 'Next Month';
      nextBtn.addEventListener('click', () => {
        if (viewMonth === 11) {
          if (viewYear < maxYear) {
            viewYear += 1;
            viewMonth = 0;
          }
        } else {
          viewMonth += 1;
        }
        renderPopover();
      });

      const selects = document.createElement('div');
      selects.className = 'calendar-selects';

      const monthSelect = document.createElement('select');
      MONTHS.forEach((name, idx) => {
        const opt = document.createElement('option');
        opt.value = String(idx);
        opt.textContent = name.slice(0, 3);
        if (idx === viewMonth) opt.selected = true;
        monthSelect.appendChild(opt);
      });
      monthSelect.addEventListener('change', () => {
        viewMonth = Number(monthSelect.value);
        renderPopover();
      });

      const yearSelect = document.createElement('select');
      for (let y = maxYear; y >= minYear; y -= 1) {
        const opt = document.createElement('option');
        opt.value = String(y);
        opt.textContent = String(y);
        if (y === viewYear) opt.selected = true;
        yearSelect.appendChild(opt);
      }
      yearSelect.addEventListener('change', () => {
        viewYear = Number(yearSelect.value);
        renderPopover();
      });

      selects.appendChild(monthSelect);
      selects.appendChild(yearSelect);

      header.appendChild(prevBtn);
      header.appendChild(selects);
      header.appendChild(nextBtn);
      popover.appendChild(header);

      const weekdays = document.createElement('div');
      weekdays.className = 'calendar-weekdays';
      ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'].forEach((d) => {
        const span = document.createElement('span');
        span.textContent = d;
        weekdays.appendChild(span);
      });
      popover.appendChild(weekdays);

      const daysGrid = document.createElement('div');
      daysGrid.className = 'calendar-days';

      const firstDayOfWeek = new Date(viewYear, viewMonth, 1).getDay();
      const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();

      for (let blank = 0; blank < firstDayOfWeek; blank += 1) {
        const spacer = document.createElement('span');
        daysGrid.appendChild(spacer);
      }

      for (let day = 1; day <= daysInMonth; day += 1) {
        const iso = formatIso(viewYear, viewMonth, day);
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'calendar-day-btn';
        btn.textContent = String(day);
        btn.dataset.iso = iso;

        if (iso === selectedIso) btn.classList.add('selected');
        if (iso === currentToday) btn.classList.add('today');

        if (iso > currentToday || iso < currentMin) {
          btn.disabled = true;
        } else {
          btn.addEventListener('click', () => selectDate(iso));
        }
        daysGrid.appendChild(btn);
      }

      popover.appendChild(daysGrid);

      const footer = document.createElement('div');
      footer.className = 'calendar-footer';

      const todayBtn = document.createElement('button');
      todayBtn.type = 'button';
      todayBtn.className = 'btn btn-ghost btn-xs';
      todayBtn.textContent = 'Today';
      todayBtn.addEventListener('click', () => selectDate(getTodayIso()));

      const closeBtn = document.createElement('button');
      closeBtn.type = 'button';
      closeBtn.className = 'btn btn-ghost btn-xs';
      closeBtn.textContent = 'Close';
      closeBtn.addEventListener('click', close);

      footer.appendChild(todayBtn);
      footer.appendChild(closeBtn);
      popover.appendChild(footer);
    }

    function open() {
      isOpen = true;
      renderPopover();
      popover.style.display = 'block';
    }

    function close() {
      isOpen = false;
      popover.style.display = 'none';
    }

    trigger.addEventListener('click', () => {
      if (isOpen) close();
      else open();
    });

    trigger.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowDown' || e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        open();
      }
    });

    popover.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        close();
        trigger.focus();
      }
    });

    const onOutsideClick = (e) => {
      if (isOpen && !wrapper.contains(e.target)) {
        close();
      }
    };
    document.addEventListener('mousedown', onOutsideClick);

    return {
      element: wrapper,
      getValue: () => selectedIso,
      setValue: (iso) => {
        selectedIso = iso;
        labelSpan.textContent = iso;
        const [y, m] = iso.split('-').map(Number);
        viewYear = y;
        viewMonth = m - 1;
      },
      destroy: () => {
        document.removeEventListener('mousedown', onOutsideClick);
      }
    };
  }

  window.TraderZ.calendar = {
    createCalendarInput
  };
})();
