// 存储键名
const STORAGE_KEY = 'todoTasks';
const DELETED_STORAGE_KEY = 'deletedTaskHistory';
let selectedDate = '';
let isDateAnimating = false;
let isBacklogView = false;
let activeView = 'todo';
const animatingTaskIds = new Set();
const POPUP_WINDOW_HEIGHT = {
  collapsed: 500,
  expanded: 620
};
let isCreateMenuExpanded = false;

// 获取当前日期
function getTodayDate() {
  return formatDateISO(new Date());
}

// 获取所有任务
async function getTasks() {
  const result = await chrome.storage.local.get(STORAGE_KEY);
  return result[STORAGE_KEY] || [];
}

async function getDeletedTaskHistory() {
  const result = await chrome.storage.local.get(DELETED_STORAGE_KEY);
  return result[DELETED_STORAGE_KEY] || [];
}

// 保存任务
async function saveTasks(tasks) {
  await chrome.storage.local.set({ [STORAGE_KEY]: tasks });
}

async function saveDeletedTaskHistory(records) {
  await chrome.storage.local.set({ [DELETED_STORAGE_KEY]: records });
}

async function appendDeletedTasks(tasksToDelete) {
  if (!tasksToDelete || tasksToDelete.length === 0) {
    return;
  }

  const history = await getDeletedTaskHistory();
  const deletedAt = new Date().toISOString();
  const records = tasksToDelete.map((task) => ({
    id: task.id,
    text: task.text,
    date: task.date,
    completed: task.completed,
    createdAt: task.createdAt,
    completedAt: task.completedAt || null,
    deletedAt
  }));

  history.push(...records);
  await saveDeletedTaskHistory(history);
}

async function refreshViews() {
  await renderTasks();
  await renderHistoryView();
}

// 添加任务
async function addTask(text, date) {
  const tasks = await getTasks();
  const newTask = {
    id: Date.now().toString(),
    text,
    date,
    completed: false,
    completedAt: null,
    createdAt: new Date().toISOString()
  };
  tasks.push(newTask);
  await saveTasks(tasks);
  await refreshViews();
}

// 批量添加任务
async function addTasksInRange(text, startDate, endDate) {
  const tasks = await getTasks();
  const rangeStart = parseDateString(startDate);
  const rangeEnd = parseDateString(endDate);

  if (rangeStart > rangeEnd) {
    throw new Error('start_after_end');
  }

  const currentDate = new Date(rangeStart);
  const createdAt = new Date().toISOString();

  while (currentDate <= rangeEnd) {
    tasks.push({
      id: `${Date.now()}-${currentDate.getTime()}-${Math.random().toString(36).slice(2, 8)}`,
      text,
      date: formatDateISO(currentDate),
      completed: false,
      completedAt: null,
      createdAt
    });
    currentDate.setDate(currentDate.getDate() + 1);
  }

  await saveTasks(tasks);
  await refreshViews();
}

// 切换任务状态
async function toggleTask(id) {
  const tasks = await getTasks();
  const task = tasks.find(t => t.id === id);
  if (task) {
    task.completed = !task.completed;
    task.completedAt = task.completed ? new Date().toISOString() : null;
    await saveTasks(tasks);
    await refreshViews();
  }
}

// 删除任务
async function deleteTask(id) {
  const tasks = await getTasks();
  const taskToDelete = tasks.find(t => t.id === id);
  const filteredTasks = tasks.filter(t => t.id !== id);

  if (taskToDelete) {
    await appendDeletedTasks([taskToDelete]);
  }

  await saveTasks(filteredTasks);
  await refreshViews();
}

async function toggleTasks(ids) {
  if (!ids || ids.length === 0) {
    return;
  }

  const idSet = new Set(ids);
  const tasks = await getTasks();
  let changed = false;

  for (const task of tasks) {
    if (idSet.has(task.id)) {
      task.completed = !task.completed;
      task.completedAt = task.completed ? new Date().toISOString() : null;
      changed = true;
    }
  }

  if (!changed) {
    return;
  }

  await saveTasks(tasks);
  await refreshViews();
}

async function deleteTasks(ids) {
  if (!ids || ids.length === 0) {
    return;
  }

  const idSet = new Set(ids);
  const tasks = await getTasks();
  const tasksToDelete = tasks.filter(t => idSet.has(t.id));
  const filteredTasks = tasks.filter(t => !idSet.has(t.id));

  if (filteredTasks.length === tasks.length) {
    return;
  }

  await appendDeletedTasks(tasksToDelete);

  await saveTasks(filteredTasks);
  await refreshViews();
}

function wait(ms) {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

async function playTaskActionEffect(taskId, effectType) {
  if (!taskId || animatingTaskIds.has(taskId)) {
    return false;
  }

  const taskElement = document.querySelector(`.task-item[data-task-id="${taskId}"]`);
  if (!taskElement) {
    return true;
  }

  animatingTaskIds.add(taskId);

  const isCompleteEffect = effectType === 'complete';
  const effectClass = isCompleteEffect ? 'is-completing' : 'is-deleting';
  const effectDuration = isCompleteEffect ? 280 : 240;

  taskElement.classList.add(effectClass);
  await wait(effectDuration);

  animatingTaskIds.delete(taskId);
  return true;
}

async function syncPopupWindowHeight(expanded) {
  if (isCreateMenuExpanded === expanded) {
    return;
  }

  isCreateMenuExpanded = expanded;
  document.body.classList.toggle('create-menu-expanded', expanded);

  const targetHeight = expanded ? POPUP_WINDOW_HEIGHT.expanded : POPUP_WINDOW_HEIGHT.collapsed;

  try {
    const currentWindow = await chrome.windows.getCurrent();
    if (!currentWindow?.id) {
      return;
    }

    await chrome.windows.update(currentWindow.id, { height: targetHeight });
  } catch (error) {
    // Fall back to CSS-only height change when window API update is unavailable.
  }
}

// 渲染任务列表
async function renderTasks() {
  const tasks = await getTasks();
  const today = getTodayDate();
  const activeDate = selectedDate || today;
  const pendingTasks = tasks.filter(t => t.date < today && !t.completed);
  const selectedTasks = isBacklogView
    ? pendingTasks
    : tasks.filter(t => t.date === activeDate && !t.completed);

  renderSelectedDate(activeDate, pendingTasks, today, tasks);
  renderTaskList('selectedTasks', selectedTasks, isBacklogView);
}

async function renderHistoryView() {
  const tasks = await getTasks();
  const deletedHistory = await getDeletedTaskHistory();
  const completedTasks = tasks
    .filter(task => task.completed)
    .sort((a, b) => (b.completedAt || '').localeCompare(a.completedAt || ''));

  renderHistoryList('completedTaskList', completedTasks, 'completed');
  renderHistoryList('deletedTaskList', deletedHistory.slice().reverse(), 'deleted');
}

function renderHistoryList(containerId, items, mode) {
  const container = document.getElementById(containerId);
  if (!container) {
    return;
  }

  if (!items || items.length === 0) {
    container.innerHTML = '<div class="empty-message">✨ 暂无记录</div>';
    return;
  }

  const groupedItems = groupHistoryItemsByText(items, mode);

  container.innerHTML = groupedItems.map((group) => {
    const taskLabel = group.count > 1
      ? `${escapeHtml(group.text)}*${group.count}`
      : escapeHtml(group.text);
    const details = group.items.map((item) => {
      const actionTime = mode === 'completed' ? item.completedAt : item.deletedAt;
      const actionLabel = mode === 'completed' ? '完成于' : '删除于';
      const timeText = actionTime ? formatDateTime(actionTime) : '未知时间';
      return `
        <div class="history-detail-item">
          <span class="history-meta">📅 ${item.date} · ${actionLabel} ${timeText}</span>
        </div>
      `;
    }).join('');

    return `
      <details class="history-group">
        <summary class="history-group-summary">${taskLabel}</summary>
        <div class="history-group-details">${details}</div>
      </details>
    `;
  }).join('');
}

function groupHistoryItemsByText(items, mode) {
  const grouped = new Map();

  for (const item of items) {
    const key = item.text;
    const actionTime = mode === 'completed' ? item.completedAt : item.deletedAt;
    const existing = grouped.get(key);

    if (existing) {
      existing.count += 1;
      existing.items.push(item);
      if (actionTime && (!existing.latestActionTime || actionTime > existing.latestActionTime)) {
        existing.latestActionTime = actionTime;
      }
      continue;
    }

    grouped.set(key, {
      text: item.text,
      count: 1,
      latestActionTime: actionTime || '',
      items: [item]
    });
  }

  return Array.from(grouped.values())
    .map((group) => ({
      ...group,
      items: group.items.slice().sort((a, b) => {
        const timeA = mode === 'completed' ? (a.completedAt || '') : (a.deletedAt || '');
        const timeB = mode === 'completed' ? (b.completedAt || '') : (b.deletedAt || '');
        return timeB.localeCompare(timeA);
      })
    }))
    .sort((a, b) => (b.latestActionTime || '').localeCompare(a.latestActionTime || ''));
}

function setActiveView(view) {
  activeView = view;
  const todoView = document.getElementById('todoView');
  const historyView = document.getElementById('historyView');
  const todoBtn = document.getElementById('showTodoViewBtn');
  const historyBtn = document.getElementById('showHistoryViewBtn');
  const container = document.querySelector('.container');
  const createMenu = document.getElementById('createMenu');
  const toggleCreateBtn = document.getElementById('toggleCreateBtn');

  if (!todoView || !historyView || !todoBtn || !historyBtn || !container) {
    return;
  }

  const isHistory = view === 'history';

  todoView.classList.toggle('active', !isHistory);
  historyView.classList.toggle('active', isHistory);
  historyView.setAttribute('aria-hidden', isHistory ? 'false' : 'true');
  todoBtn.classList.toggle('active', !isHistory);
  historyBtn.classList.toggle('active', isHistory);
  container.classList.toggle('show-history', isHistory);

  if (isHistory && createMenu && toggleCreateBtn) {
    createMenu.classList.remove('open');
    createMenu.setAttribute('aria-hidden', 'true');
    toggleCreateBtn.textContent = '➕ 添加任务';
    syncPopupWindowHeight(false);
  }
}

function renderSelectedDate(dateStr, pendingTasks, today, tasks) {
  const leftContainer = document.getElementById('leftDisplay');
  const selectedContainer = document.getElementById('selectedDateDisplay');
  const nextContainer = document.getElementById('nextDateDisplay');
  const leftActionArea = document.getElementById('leftActionArea');
  const rightActionArea = document.getElementById('rightActionArea');
  if (!leftContainer || !selectedContainer || !nextContainer || !leftActionArea || !rightActionArea) return;

  leftContainer.classList.remove('backlog-preview', 'left-locked');
  leftActionArea.innerHTML = '';
  rightActionArea.innerHTML = '';

  if (isBacklogView) {
    leftContainer.classList.add('left-locked');
    leftContainer.innerHTML = renderBacklogLockedCard();
    selectedContainer.innerHTML = renderInfoCard('BACKLOG', 'ALL', '堆积待办');
    nextContainer.innerHTML = renderDateCard(today, '今日任务');
    rightActionArea.innerHTML = renderNextTaskButton(null);
    return;
  }

  if (dateStr === today) {
    leftContainer.classList.add('backlog-preview');
    leftContainer.innerHTML = renderBacklogCard(pendingTasks);
  } else {
    leftContainer.innerHTML = renderDateCard(addDays(dateStr, -1), '前一天');
    if (dateStr > today) {
      leftActionArea.innerHTML = '<button class="go-today-btn" type="button">回到今日</button>';
    }
  }

  selectedContainer.innerHTML = renderDateCard(dateStr, dateStr === today ? '今日任务' : '当日任务');
  nextContainer.innerHTML = renderDateCard(addDays(dateStr, 1), '后一天');
  rightActionArea.innerHTML = renderNextTaskButton(findNextTaskDate(tasks, dateStr));
}

function renderInfoCard(top, middle, label) {
  return `
    <span class="month-line">${top}</span>
    <span class="day-line">${middle}</span>
    <span class="label-line">${label}</span>
  `;
}

function renderBacklogLockedCard() {
  return `
    <div class="backlog-title">⛔ 已到最左</div>
    <div class="backlog-count">堆积详情页</div>
  `;
}

function renderNextTaskButton(nextDate) {
  if (!nextDate) {
    return '<button class="next-task-btn" type="button" disabled>下一个有任务日期</button>';
  }

  const label = formatDateShort(nextDate);
  return `<button class="next-task-btn" type="button" data-target-date="${nextDate}">下一个有任务日期 · ${label}</button>`;
}

function renderBacklogCard(tasks) {
  if (!tasks || tasks.length === 0) {
    return `
      <div class="backlog-title">⏰ 堆积待办</div>
      <div class="backlog-count">0 条未完成</div>
      <div class="empty-message">✨ 无堆积</div>
    `;
  }

  const groupedTasks = groupTasksByName(tasks, false);
  const items = groupedTasks
    .sort((a, b) => a.firstDate.localeCompare(b.firstDate))
    .map((task) => {
      const taskLabel = task.count > 1
        ? `${escapeHtml(task.text)}*${task.count}`
        : escapeHtml(task.text);
      return `<div class="backlog-item">• ${taskLabel}</div>`;
    })
    .join('');

  return `
    <div class="backlog-title">⏰ 堆积待办</div>
    <div class="backlog-count">${tasks.length} 条未完成</div>
    <div class="backlog-list">${items}</div>
  `;
}

function groupTasksByName(tasks, includeDate) {
  const grouped = new Map();

  for (const task of tasks) {
    const key = includeDate ? `${task.date}@@${task.text}` : task.text;
    const existing = grouped.get(key);

    if (existing) {
      existing.count += 1;
      existing.ids.push(task.id);
      if (task.date < existing.firstDate) {
        existing.firstDate = task.date;
      }
      continue;
    }

    grouped.set(key, {
      text: task.text,
      date: task.date,
      firstDate: task.date,
      count: 1,
      ids: [task.id],
      completed: task.completed
    });
  }

  return Array.from(grouped.values());
}

function parseTaskIds(rawIds) {
  if (!rawIds) {
    return [];
  }

  return rawIds
    .split(',')
    .map(id => id.trim())
    .filter(Boolean);
}

function renderDateCard(dateStr, label) {
  const date = parseDateString(dateStr);
  const month = date.toLocaleDateString('en-US', { month: 'long' }).toUpperCase();
  const day = String(date.getDate());
  return `
    <span class="month-line">${month}</span>
    <span class="day-line">${day}</span>
    <span class="label-line">${label}</span>
  `;
}

async function shiftSelectedDate(dayOffset) {
  if (isDateAnimating || dayOffset === 0) {
    return;
  }

  const today = getTodayDate();
  if (!selectedDate) {
    selectedDate = today;
  }

  if (isBacklogView && dayOffset < 0) {
    return;
  }

  const carousel = document.getElementById('dateCarousel');
  isDateAnimating = true;

  if (carousel) {
    carousel.classList.add(dayOffset > 0 ? 'slide-next' : 'slide-prev');
  }

  window.setTimeout(async () => {
    if (isBacklogView) {
      isBacklogView = false;
      selectedDate = today;
    } else if (dayOffset < 0 && selectedDate === today) {
      isBacklogView = true;
    } else {
      selectedDate = addDays(selectedDate, dayOffset);
    }

    await renderTasks();

    if (carousel) {
      carousel.classList.remove('slide-next', 'slide-prev');
    }

    isDateAnimating = false;
  }, 180);
}

// 渲染单个任务列表（使用 data 属性替代 onclick）
function renderTaskList(containerId, tasks, showDate) {
  const container = document.getElementById(containerId);
  if (!container) return;

  if (tasks.length === 0) {
    container.innerHTML = '<div class="empty-message">✨ 暂无任务</div>';
    return;
  }

  const groupedTasks = groupTasksByName(tasks, showDate && !isBacklogView);

  container.innerHTML = groupedTasks.map(task => {
    const taskLabel = task.count > 1
      ? `${escapeHtml(task.text)}*${task.count}`
      : escapeHtml(task.text);
    const firstId = task.ids[0] || '';
    const allIds = task.ids.join(',');

    return `
    <div class="task-item ${task.completed ? 'completed' : ''}" data-task-id="${firstId}">
      <span class="task-text">${taskLabel}</span>
      ${showDate && !isBacklogView ? `<span class="task-date">📅 ${task.date}</span>` : ''}
      <div class="task-actions">
        <button class="toggle-btn" data-id="${firstId}" data-ids="${allIds}" title="完成/撤销">
          ${task.completed ? '↩️' : '✅'}
        </button>
        <button class="delete-btn" data-id="${firstId}" data-ids="${allIds}" title="删除">🗑️</button>
      </div>
    </div>
  `;
  }).join('');
}

function parseDateString(dateStr) {
  return new Date(`${dateStr}T00:00:00`);
}

function formatDateISO(date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function addDays(dateStr, days) {
  const date = parseDateString(dateStr);
  date.setDate(date.getDate() + days);
  return formatDateISO(date);
}

function findNextTaskDate(tasks, fromDate) {
  const nextDates = tasks
    .filter(task => !task.completed && task.date > fromDate)
    .map(task => task.date)
    .filter((date, index, array) => array.indexOf(date) === index)
    .sort();

  return nextDates[0] || null;
}

function formatDateShort(dateStr) {
  const date = parseDateString(dateStr);
  return `${date.getMonth() + 1}/${date.getDate()}`;
}

function formatDateTime(dateTimeStr) {
  const date = new Date(dateTimeStr);
  if (Number.isNaN(date.getTime())) {
    return '';
  }

  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  const hour = String(date.getHours()).padStart(2, '0');
  const minute = String(date.getMinutes()).padStart(2, '0');
  return `${year}-${month}-${day} ${hour}:${minute}`;
}

// HTML转义
function escapeHtml(text) {
  const div = document.createElement('div');
  div.textContent = text;
  return div.innerHTML;
}

// 事件委托：监听所有按钮点击
function setupEventListeners() {
  document.addEventListener('click', async (e) => {
    const nextTaskBtn = e.target.closest('.next-task-btn');
    if (nextTaskBtn) {
      const targetDate = nextTaskBtn.dataset.targetDate;
      if (targetDate) {
        isBacklogView = false;
        selectedDate = targetDate;
        await renderTasks();
      }
      return;
    }

    const goTodayBtn = e.target.closest('.go-today-btn');
    if (goTodayBtn) {
      isBacklogView = false;
      selectedDate = getTodayDate();
      await renderTasks();
      return;
    }

    const toggleBtn = e.target.closest('.toggle-btn');
    if (toggleBtn) {
      const ids = parseTaskIds(toggleBtn.dataset.ids || toggleBtn.dataset.id);
      const canRun = await playTaskActionEffect(ids[0], 'complete');
      if (!canRun) {
        return;
      }
      await toggleTasks(ids);
      return;
    }

    const deleteBtn = e.target.closest('.delete-btn');
    if (deleteBtn) {
      const ids = parseTaskIds(deleteBtn.dataset.ids || deleteBtn.dataset.id);
      const canRun = await playTaskActionEffect(ids[0], 'delete');
      if (!canRun) {
        return;
      }
      await deleteTasks(ids);
      return;
    }
  });
}

// DOM加载完成
document.addEventListener('DOMContentLoaded', () => {
  selectedDate = getTodayDate();
  isBacklogView = false;
  setupEventListeners();
  refreshViews();
  setActiveView('todo');

  const input = document.getElementById('taskInput');
  const dateInput = document.getElementById('taskDate');
  const addTaskBtn = document.getElementById('addTaskBtn');
  const batchInput = document.getElementById('batchTaskInput');
  const batchStartDateInput = document.getElementById('batchStartDate');
  const batchEndDateInput = document.getElementById('batchEndDate');
  const addBatchTaskBtn = document.getElementById('addBatchTaskBtn');
  const toggleCreateBtn = document.getElementById('toggleCreateBtn');
  const createMenu = document.getElementById('createMenu');
  const showTodoViewBtn = document.getElementById('showTodoViewBtn');
  const showHistoryViewBtn = document.getElementById('showHistoryViewBtn');

  if (!input || !dateInput || !addTaskBtn || !batchInput || !batchStartDateInput || !batchEndDateInput || !addBatchTaskBtn || !toggleCreateBtn || !createMenu || !showTodoViewBtn || !showHistoryViewBtn) {
    return;
  }

  showTodoViewBtn.addEventListener('click', () => {
    setActiveView('todo');
  });

  showHistoryViewBtn.addEventListener('click', async () => {
    await renderHistoryView();
    setActiveView('history');
  });

  const dateTaskView = document.getElementById('dateTaskView');
  if (dateTaskView) {
    dateTaskView.addEventListener('wheel', async (event) => {
      event.preventDefault();
      const delta = event.deltaY > 0 ? 1 : -1;
      await shiftSelectedDate(delta);
    }, { passive: false });
  }

  createMenu.classList.remove('open');
  createMenu.setAttribute('aria-hidden', 'true');
  syncPopupWindowHeight(false);

  const setCreateMenuExpanded = async (expanded) => {
    createMenu.classList.toggle('open', expanded);
    createMenu.setAttribute('aria-hidden', expanded ? 'false' : 'true');
    toggleCreateBtn.textContent = expanded ? '➖ 收起创建菜单' : '➕ 添加任务';
    await syncPopupWindowHeight(expanded);
  };

  toggleCreateBtn.addEventListener('click', async () => {
    const expanded = !createMenu.classList.contains('open');
    await setCreateMenuExpanded(expanded);
    if (expanded) {
      input.focus();
    }
  });

  dateInput.value = getTodayDate();

  const submitTask = async (showAlert) => {
    const text = input.value.trim();
    const date = dateInput.value;

    if (!text) {
      if (showAlert) {
        alert('请输入任务内容');
      }
      return;
    }

    if (!date) {
      if (showAlert) {
        alert('请选择日期');
      }
      return;
    }

    await addTask(text, date);
    input.value = '';
  };

  const submitBatchTask = async (showAlert) => {
    const text = batchInput.value.trim();
    const startDate = batchStartDateInput.value;
    const endDate = batchEndDateInput.value;

    if (!text) {
      if (showAlert) {
        alert('请输入任务内容');
      }
      return;
    }

    if (!startDate || !endDate) {
      if (showAlert) {
        alert('请选择开始和结束日期');
      }
      return;
    }

    try {
      await addTasksInRange(text, startDate, endDate);
      batchInput.value = '';
    } catch (error) {
      if (showAlert) {
        alert('开始日期不能晚于结束日期');
      }
    }
  };

  addTaskBtn.addEventListener('click', async () => {
    await submitTask(true);
  });

  addBatchTaskBtn.addEventListener('click', async () => {
    await submitBatchTask(true);
  });

  input.addEventListener('keydown', async (event) => {
    if (event.key !== 'Enter') {
      return;
    }
    await submitTask(false);
  });

  batchInput.addEventListener('keydown', async (event) => {
    if (event.key !== 'Enter') {
      return;
    }
    await submitBatchTask(false);
  });
});