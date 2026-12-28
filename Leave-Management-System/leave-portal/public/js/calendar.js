const monthSelect = document.getElementById('monthSelect');
const yearSelect = document.getElementById('yearSelect');
const prevMonthBtn = document.getElementById('prevMonthBtn');
const nextMonthBtn = document.getElementById('nextMonthBtn');
const calendarTitle = document.getElementById('calendarTitle');
const calendarSummary = document.getElementById('calendarSummary');
const calendarGrid = document.getElementById('calendarGrid');
const alertBox = document.getElementById('alertBox');

const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December'
];

const today = new Date();
let selectedYear = today.getFullYear();
let selectedMonth = today.getMonth() + 1; // 1 - 12

function initSelectors() {
  monthSelect.innerHTML = MONTH_NAMES.map(
    (name, idx) => `<option value="${idx + 1}">${name}</option>`
  ).join('');

  const startYear = today.getFullYear() - 3;
  const endYear = today.getFullYear() + 3;
  let yearOptions = '';
  for (let y = startYear; y <= endYear; y++) {
    yearOptions += `<option value="${y}">${y}</option>`;
  }
  yearSelect.innerHTML = yearOptions;

  monthSelect.value = String(selectedMonth);
  yearSelect.value = String(selectedYear);
}

function pad2(num) {
  return String(num).padStart(2, '0');
}

async function loadCalendar() {
  hideAlert(alertBox);
  calendarTitle.textContent = `${MONTH_NAMES[selectedMonth - 1]} ${selectedYear} — Approved Leaves`;
  calendarSummary.textContent = 'Loading...';
  calendarGrid.innerHTML = `<div class="calendar-loading">Loading calendar...</div>`;

  try {
    const params = new URLSearchParams({
      year: String(selectedYear),
      month: String(selectedMonth)
    });
    const res = await fetch(`${API_BASE}/api/leaves/calendar?${params}`);
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Could not load approved leaves.');

    renderCalendarGrid(selectedYear, selectedMonth, data.items);
    calendarSummary.textContent = `${data.items.length} approved leave record(s) this month`;
  } catch (err) {
    showAlert(alertBox, err.message);
    calendarGrid.innerHTML = '';
    calendarSummary.textContent = '';
  }
}

function renderCalendarGrid(year, month, leaves) {
  const firstDayOfWeek = new Date(year, month - 1, 1).getDay(); // 0 (Sun) - 6 (Sat)
  const daysInMonth = new Date(year, month, 0).getDate();
  const totalCells = Math.ceil((firstDayOfWeek + daysInMonth) / 7) * 7;

  const todayIso = `${today.getFullYear()}-${pad2(today.getMonth() + 1)}-${pad2(today.getDate())}`;

  const cellsHtml = [];

  for (let cellIndex = 0; cellIndex < totalCells; cellIndex++) {
    const dayNumber = cellIndex - firstDayOfWeek + 1;

    if (dayNumber < 1 || dayNumber > daysInMonth) {
      cellsHtml.push(`<div class="calendar-cell empty-cell"></div>`);
      continue;
    }

    const cellIso = `${year}-${pad2(month)}-${pad2(dayNumber)}`;
    const isToday = cellIso === todayIso;

    // Match every approved leave whose [start_date, end_date] covers this day
    const dayLeaves = leaves.filter(
      (lv) => lv.start_date <= cellIso && lv.end_date >= cellIso
    );

    const pillsHtml = dayLeaves.map((lv) => {
      const label = `${lv.employee_name} - ${lv.emp_id}`;
      const tooltip = `${label} | ${lv.department} | ${lv.leave_type} (${formatDate(lv.start_date)} to ${formatDate(lv.end_date)})`;
      return `<div class="leave-pill" title="${escapeHtml(tooltip)}">${escapeHtml(label)}</div>`;
    }).join('');

    cellsHtml.push(`
      <div class="calendar-cell ${isToday ? 'today-cell' : ''}">
        <div class="cell-date">
          <span>${dayNumber}</span>
          ${dayLeaves.length ? `<span class="day-count">${dayLeaves.length}</span>` : ''}
        </div>
        <div class="cell-leaves">${pillsHtml}</div>
      </div>
    `);
  }

  calendarGrid.innerHTML = cellsHtml.join('');
}

monthSelect.addEventListener('change', () => {
  selectedMonth = Number(monthSelect.value);
  loadCalendar();
});

yearSelect.addEventListener('change', () => {
  selectedYear = Number(yearSelect.value);
  loadCalendar();
});

prevMonthBtn.addEventListener('click', () => {
  selectedMonth -= 1;
  if (selectedMonth < 1) {
    selectedMonth = 12;
    selectedYear -= 1;
  }
  ensureYearInDropdown(selectedYear);
  monthSelect.value = String(selectedMonth);
  yearSelect.value = String(selectedYear);
  loadCalendar();
});

nextMonthBtn.addEventListener('click', () => {
  selectedMonth += 1;
  if (selectedMonth > 12) {
    selectedMonth = 1;
    selectedYear += 1;
  }
  ensureYearInDropdown(selectedYear);
  monthSelect.value = String(selectedMonth);
  yearSelect.value = String(selectedYear);
  loadCalendar();
});

function ensureYearInDropdown(year) {
  if (![...yearSelect.options].some((opt) => Number(opt.value) === year)) {
    const opt = document.createElement('option');
    opt.value = String(year);
    opt.textContent = String(year);
    yearSelect.appendChild(opt);
  }
}

initSelectors();
loadCalendar();