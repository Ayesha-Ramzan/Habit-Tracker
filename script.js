/* ==========================================================================
   Habit Tracker - Logic

   1. Constants
   2. State
   3. Helpers
   4. Storage
   5. Calculations
   6. Actions
   7. Rendering: stats, tracker, charts, summary
   8. Events & startup
   ========================================================================== */


/* 1. Constants ============================================================= */

const CATEGORIES = {
  health:   { label: 'Health',   color: '#10B981', bg: '#D1FAE5', text: '#065F46' },
  study:    { label: 'Study',    color: '#3B82F6', bg: '#DBEAFE', text: '#1E3A8A' },
  mindset:  { label: 'Mindset',  color: '#8B5CF6', bg: '#EDE9FE', text: '#4C1D95' },
  finance:  { label: 'Finance',  color: '#F59E0B', bg: '#FEF3C7', text: '#78350F' },
  social:   { label: 'Social',   color: '#EC4899', bg: '#FCE7F3', text: '#831843' },
  creative: { label: 'Creative', color: '#F97316', bg: '#FFEDD5', text: '#7C2D12' },
  other:    { label: 'Other',    color: '#6B7280', bg: '#F3F4F6', text: '#1F2937' }
};

const COLORS = {
  purple: '#7C3AED',
  green:  '#10B981',
  blue:   '#3B82F6',
  orange: '#F59E0B',
  red:    '#EF4444'
};

const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December'
];

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

const STORAGE_HABITS = 'ht2-habits';
const STORAGE_CHECKS = 'ht2-checks';

const ONE_DAY_MS = 24 * 60 * 60 * 1000;


/* 2. State ================================================================= */

let habits = [];              // [{ id, name, cat, start, end, created }]
let checks = {};              // { "habitId-year-month-day": true }
let viewDate = new Date();    // month currently on screen
let scrollToToday = true;     // scroll the table to today on next render

const charts = {};            // active Chart.js instances


/* 3. Helpers =============================================================== */

const $ = id => document.getElementById(id);

function checkKey(habitId, date) {
  return `${habitId}-${date.getFullYear()}-${date.getMonth() + 1}-${date.getDate()}`;
}

function isChecked(habitId, date) {
  return Boolean(checks[checkKey(habitId, date)]);
}

function isToday(date) {
  return date.toDateString() === new Date().toDateString();
}

// All dates of the month currently on screen
function getMonthDays() {
  const year = viewDate.getFullYear();
  const month = viewDate.getMonth();
  const total = new Date(year, month + 1, 0).getDate();

  return Array.from({ length: total }, (_, i) => new Date(year, month, i + 1));
}

function getCategory(key) {
  return CATEGORIES[key] || CATEGORIES.other;
}

function percent(part, whole) {
  return whole ? Math.round((part / whole) * 100) : 0;
}

// "14:30" -> "2:30 PM"
function formatTime(time) {
  if (!time) return '';

  const [hours, minutes] = time.split(':').map(Number);
  const suffix = hours >= 12 ? 'PM' : 'AM';

  return `${hours % 12 || 12}:${String(minutes).padStart(2, '0')} ${suffix}`;
}

// Makes user text safe to insert into HTML
function escapeHtml(text) {
  const entities = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  return String(text).replace(/[&<>"']/g, char => entities[char]);
}


/* 4. Storage =============================================================== */

function loadData() {
  try {
    habits = JSON.parse(localStorage.getItem(STORAGE_HABITS) || '[]');
    checks = JSON.parse(localStorage.getItem(STORAGE_CHECKS) || '{}');
  } catch (error) {
    habits = [];
    checks = {};
  }
}

function saveData() {
  try {
    localStorage.setItem(STORAGE_HABITS, JSON.stringify(habits));
    localStorage.setItem(STORAGE_CHECKS, JSON.stringify(checks));
  } catch (error) {
    // Storage can be full or blocked; the app keeps working without saving
  }
}


/* 5. Calculations ========================================================== */

// Consecutive checked days ending today (or yesterday)
function getCurrentStreak(habitId) {
  const date = new Date();
  let streak = 0;

  // Today not being checked yet shouldn't break a streak that is still alive
  if (!isChecked(habitId, date)) date.setDate(date.getDate() - 1);

  while (isChecked(habitId, date)) {
    streak++;
    date.setDate(date.getDate() - 1);
  }

  return streak;
}

// Longest run of consecutive checked days across all time
function getBestStreak(habitId) {
  const prefix = `${habitId}-`;

  const dates = Object.keys(checks)
    .filter(key => checks[key] && key.startsWith(prefix))
    .map(key => {
      const [year, month, day] = key.slice(prefix.length).split('-').map(Number);
      return new Date(year, month - 1, day);
    })
    .sort((a, b) => a - b);

  let best = 0;
  let current = 0;
  let previous = null;

  dates.forEach(date => {
    const isNextDay = previous && Math.round((date - previous) / ONE_DAY_MS) === 1;
    current = isNextDay ? current + 1 : 1;
    best = Math.max(best, current);
    previous = date;
  });

  return best;
}

// Checked days of a habit in the month on screen
function getDoneCount(habitId) {
  return getMonthDays().filter(date => isChecked(habitId, date)).length;
}

// Days of the month that count for a habit: from the day it was created
// onwards, plus any earlier day the user checked anyway
function getActiveDayCount(habit) {
  const created = new Date(habit.created || habit.id);
  const startDay = new Date(created.getFullYear(), created.getMonth(), created.getDate());

  return getMonthDays()
    .filter(date => date >= startDay || isChecked(habit.id, date))
    .length;
}

function getHabitPercent(habit) {
  return percent(getDoneCount(habit.id), getActiveDayCount(habit));
}

// How many habits were completed on a given date
function countHabitsDoneOn(date) {
  return habits.filter(habit => isChecked(habit.id, date)).length;
}


/* 6. Actions =============================================================== */

function addHabit() {
  const nameInput = $('habit-name');
  const startInput = $('habit-start');
  const endInput = $('habit-end');
  const name = nameInput.value.trim();

  if (!name) return;

  habits.push({
    id: Date.now(),
    name,
    cat: $('habit-category').value,
    start: startInput.value,
    end: endInput.value,
    created: Date.now()
  });

  nameInput.value = '';
  startInput.value = '';
  endInput.value = '';

  saveData();
  renderAll();
}

function toggleDay(habitId, day) {
  const date = new Date(viewDate.getFullYear(), viewDate.getMonth(), day);
  const key = checkKey(habitId, date);
  checks[key] = !checks[key];

  saveData();
  renderAll();
}

function deleteHabit(habitId) {
  if (!confirm('Delete this habit?')) return;

  habits = habits.filter(habit => habit.id !== habitId);

  Object.keys(checks)
    .filter(key => key.startsWith(`${habitId}-`))
    .forEach(key => delete checks[key]);

  saveData();
  renderAll();
}

function changeMonth(step) {
  viewDate = new Date(viewDate.getFullYear(), viewDate.getMonth() + step, 1);
  scrollToToday = true;
  renderAll();
}

function showPage(name) {
  document.querySelectorAll('.page').forEach(page => {
    page.classList.toggle('active', page.id === `page-${name}`);
  });

  document.querySelectorAll('.nav button').forEach(button => {
    button.classList.toggle('active', button.dataset.page === name);
  });

  // Re-render once the page is visible so charts get the correct size
  if (name === 'charts') renderCharts();
  if (name === 'summary') renderSummary();
}


/* 7. Rendering ============================================================= */

function renderAll() {
  $('month-label').textContent = `${MONTHS[viewDate.getMonth()]} ${viewDate.getFullYear()}`;
  renderTracker();
  renderCharts();
  renderSummary();
}

/* --- Stat cards (shown on all three pages) -------------------------------- */

function statCard({ color, value, label, extra = '' }) {
  return `
    <div class="stat-card fade-in">
      <div class="stat-accent" style="background:${color}"></div>
      <div class="stat-value">${value}</div>
      <div class="stat-label">${label}</div>
      ${extra}
    </div>`;
}

function renderStats(containerId) {
  const doneToday = countHabitsDoneOn(new Date());
  const monthDone = habits.reduce((sum, habit) => sum + getDoneCount(habit.id), 0);
  const monthTotal = habits.reduce((sum, habit) => sum + getActiveDayCount(habit), 0);
  const monthPercent = percent(monthDone, monthTotal);
  const bestStreak = Math.max(0, ...habits.map(habit => getBestStreak(habit.id)));

  $(containerId).innerHTML = [
    statCard({
      color: COLORS.purple,
      value: habits.length,
      label: 'Total Habits'
    }),
    statCard({
      color: COLORS.green,
      value: `${doneToday}/${habits.length}`,
      label: 'Done Today',
      extra: `<div class="stat-sub" style="color:${COLORS.green}">${percent(doneToday, habits.length)}% completed</div>`
    }),
    statCard({
      color: COLORS.blue,
      value: `${monthPercent}%`,
      label: 'Month Progress',
      extra: progressBar(monthPercent, COLORS.blue)
    }),
    statCard({
      color: COLORS.orange,
      value: `🔥 ${bestStreak}`,
      label: 'Best Streak',
      extra: `<div class="stat-sub" style="color:${COLORS.orange}">consecutive days</div>`
    })
  ].join('');
}

function progressBar(value, color) {
  return `
    <div class="progress">
      <div class="progress-fill" style="width:${value}%;background:${color}"></div>
    </div>`;
}

/* --- Tracker page --------------------------------------------------------- */

function renderTracker() {
  renderStats('tracker-stats');

  const table = $('habit-table');

  if (!habits.length) {
    table.innerHTML = `
      <div class="empty-state">
        <div class="empty-icon">✨</div>
        <p>No habits yet. Add your first habit above!</p>
      </div>`;
    return;
  }

  const days = getMonthDays();

  table.innerHTML = `
    <div class="table-inner" style="--days:${days.length}">
      ${tableHeader(days)}
      ${habits.map(habit => habitRow(habit, days)).join('')}
    </div>`;

  if (scrollToToday) {
    scrollToToday = false;
    const todayCell = table.querySelector('.day-number.today');
    table.scrollLeft = todayCell
      ? Math.max(0, todayCell.offsetLeft - table.clientWidth / 2)
      : 0;
  }
}

function tableHeader(days) {
  const letters = days
    .map(date => `<div class="day-letter">${WEEKDAYS[date.getDay()][0]}</div>`)
    .join('');

  const numbers = days
    .map(date => `<div class="day-number ${isToday(date) ? 'today' : ''}">${date.getDate()}</div>`)
    .join('');

  return `
    <div class="table-head grid-row">
      <div>Habit</div>
      ${letters}
      <div class="center">Streak</div>
      <div></div>
    </div>
    <div class="number-row grid-row">
      <div></div>
      ${numbers}
      <div></div>
      <div></div>
    </div>`;
}

function habitRow(habit, days) {
  const category = getCategory(habit.cat);
  const streak = getCurrentStreak(habit.id);

  const timeBadge = habit.start
    ? `<div class="time-badge">⏰ ${formatTime(habit.start)}${habit.end ? ` → ${formatTime(habit.end)}` : ''}</div>`
    : '';

  return `
    <div class="table-row grid-row fade-in" data-id="${habit.id}">
      <div>
        <div class="habit-name">${escapeHtml(habit.name)}</div>
        <span class="habit-category" style="background:${category.bg};color:${category.text}">${category.label}</span>
        ${timeBadge}
        ${progressBar(getHabitPercent(habit), category.color)}
      </div>
      ${days.map(date => dayCell(habit, date, category.color)).join('')}
      <div class="streak-badge ${streak > 0 ? 'alive' : ''}">
        ${streak > 0 ? '🔥' : '—'} ${streak}
      </div>
      <div class="center">
        <button class="delete-btn">✕ Del</button>
      </div>
    </div>`;
}

function dayCell(habit, date, color) {
  const done = isChecked(habit.id, date);
  const classes = ['day-cell'];

  if (done) classes.push('done');
  else if (isToday(date)) classes.push('today');

  return `
    <div class="${classes.join(' ')}" data-day="${date.getDate()}" ${done ? `style="background:${color}"` : ''}>
      ${done ? '✓' : ''}
    </div>`;
}

/* --- Charts page ---------------------------------------------------------- */

// Replaces any previous chart on the same canvas
function drawChart(canvasId, config) {
  if (charts[canvasId]) charts[canvasId].destroy();
  charts[canvasId] = new Chart($(canvasId), config);
}

function clearCharts() {
  Object.keys(charts).forEach(id => {
    charts[id].destroy();
    delete charts[id];
  });
}

function renderCharts() {
  renderStats('chart-stats');

  if (!habits.length) {
    clearCharts();
    return;
  }

  const days = getMonthDays();
  drawDailyChart(days);
  drawCategoryChart();
  drawWeeklyChart(days);
}

// Bar chart: habits completed on each day
function drawDailyChart(days) {
  drawChart('bar-chart', {
    type: 'bar',
    data: {
      labels: days.map(date => date.getDate()),
      datasets: [{
        label: 'Habits Done',
        data: days.map(countHabitsDoneOn),
        backgroundColor: 'rgba(124, 58, 237, 0.7)',
        borderRadius: 4,
        borderSkipped: false
      }]
    },
    options: {
      responsive: true,
      maintainAspectRatio: true,
      plugins: { legend: { display: false } },
      scales: {
        y: { beginAtZero: true, max: habits.length, ticks: { stepSize: 1 } },
        x: { ticks: { font: { size: 10 } } }
      }
    }
  });
}

// Doughnut chart: completed days per category
function drawCategoryChart() {
  const totals = {};

  habits.forEach(habit => {
    totals[habit.cat] = (totals[habit.cat] || 0) + getDoneCount(habit.id);
  });

  const keys = Object.keys(totals);

  drawChart('donut-chart', {
    type: 'doughnut',
    data: {
      labels: keys.map(key => getCategory(key).label),
      datasets: [{
        data: Object.values(totals),
        backgroundColor: keys.map(key => getCategory(key).color),
        borderWidth: 2,
        borderColor: '#fff'
      }]
    },
    options: {
      responsive: true,
      maintainAspectRatio: true,
      plugins: {
        legend: { position: 'bottom', labels: { font: { size: 11 }, padding: 10 } }
      }
    }
  });
}

// Average completion % for each 7-day block of the month
function getWeeklyAverages(days) {
  const daily = days.map(date => percent(countHabitsDoneOn(date), habits.length));
  const weeks = [];

  for (let i = 0; i < daily.length; i += 7) {
    const week = daily.slice(i, i + 7);
    const total = week.reduce((sum, value) => sum + value, 0);
    weeks.push(Math.round(total / week.length));
  }

  return weeks;
}

// Line chart: weekly trend
function drawWeeklyChart(days) {
  const weeks = getWeeklyAverages(days);

  drawChart('line-chart', {
    type: 'line',
    data: {
      labels: weeks.map((_, i) => `Week ${i + 1}`),
      datasets: [{
        label: 'Avg Completion %',
        data: weeks,
        borderColor: COLORS.purple,
        backgroundColor: 'rgba(124, 58, 237, 0.08)',
        tension: 0.4,
        fill: true,
        pointBackgroundColor: COLORS.purple,
        pointRadius: 5
      }]
    },
    options: {
      responsive: true,
      maintainAspectRatio: true,
      plugins: { legend: { display: false } },
      scales: {
        y: { beginAtZero: true, max: 100, ticks: { callback: value => `${value}%` } }
      }
    }
  });
}

/* --- Summary page --------------------------------------------------------- */

function renderSummary() {
  renderStats('summary-stats');

  const body = $('summary-body');

  if (!habits.length) {
    body.innerHTML = '<tr><td colspan="7" class="summary-empty">No habits to show yet.</td></tr>';
    return;
  }

  // Best completion percentage first
  const ranked = [...habits].sort((a, b) => getHabitPercent(b) - getHabitPercent(a));

  body.innerHTML = ranked.map(summaryRow).join('');
}

function summaryRow(habit, index) {
  const category = getCategory(habit.cat);
  const value = getHabitPercent(habit);
  const best = getBestStreak(habit.id);
  const valueColor = value >= 70 ? COLORS.green : value >= 40 ? COLORS.orange : COLORS.red;

  return `
    <tr class="fade-in">
      <td><span class="rank-badge">${index + 1}</span></td>
      <td><strong>${escapeHtml(habit.name)}</strong></td>
      <td><span class="category-tag" style="background:${category.bg};color:${category.text}">${category.label}</span></td>
      <td>${getDoneCount(habit.id)} / ${getActiveDayCount(habit)} days</td>
      <td><strong style="color:${valueColor}">${value}%</strong></td>
      <td>${best > 0 ? `🔥 ${best} days` : '—'}</td>
      <td>
        <div class="mini-progress">
          <div class="mini-progress-fill" style="width:${value}%;background:${category.color}"></div>
        </div>
      </td>
    </tr>`;
}


/* 8. Events & startup ====================================================== */

function bindEvents() {
  document.querySelectorAll('.nav button').forEach(button => {
    button.addEventListener('click', () => showPage(button.dataset.page));
  });

  $('prev-month').addEventListener('click', () => changeMonth(-1));
  $('next-month').addEventListener('click', () => changeMonth(1));
  $('add-habit').addEventListener('click', addHabit);

  $('habit-name').addEventListener('keydown', event => {
    if (event.key === 'Enter') addHabit();
  });

  // One listener handles every day cell and delete button in the table
  $('habit-table').addEventListener('click', event => {
    const row = event.target.closest('[data-id]');
    if (!row) return;

    const habitId = Number(row.dataset.id);
    const cell = event.target.closest('.day-cell');

    if (cell) toggleDay(habitId, Number(cell.dataset.day));
    else if (event.target.closest('.delete-btn')) deleteHabit(habitId);
  });
}

loadData();
bindEvents();
renderAll();
