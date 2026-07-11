// 存储键名
const STORAGE_KEY = 'todoTasks';
const TODO_WINDOW_URL = chrome.runtime.getURL('popup.html');
const TODO_WINDOW_SIZE = {
  width: 1020,
  height: 500
};

async function openTodoWindow() {
  const existingWindows = await chrome.windows.getAll({ populate: true });
  const todoWindow = existingWindows.find((win) =>
    win.type === 'popup' &&
    win.tabs?.some((tab) => tab.url === TODO_WINDOW_URL)
  );

  if (todoWindow?.id) {
    await chrome.windows.update(todoWindow.id, { focused: true });
    return;
  }

  await chrome.windows.create({
    url: 'popup.html',
    type: 'popup',
    width: TODO_WINDOW_SIZE.width,
    height: TODO_WINDOW_SIZE.height,
    focused: true
  });
}

// 获取今天日期
function getTodayDate() {
  return new Date().toISOString().split('T')[0];
}

// 检查并显示今日任务
async function checkTodayTasks() {
  const result = await chrome.storage.local.get(STORAGE_KEY);
  const tasks = result[STORAGE_KEY] || [];
  const today = getTodayDate();
  
  const todayTasks = tasks.filter(t => t.date === today && !t.completed);
  
  if (todayTasks.length > 0) {
    // 创建通知
    const taskList = todayTasks.map(t => `• ${t.text}`).join('\n');
    chrome.notifications.create({
      type: 'basic',
      iconUrl: 'icons/icon16.ico',
      title: '📋 今日待办提醒',
      message: `你有 ${todayTasks.length} 个任务需要完成：\n${taskList}`,
      priority: 2,
      buttons: [{ title: '查看详情' }]
    });
  }
}

// 浏览器启动时检查
chrome.runtime.onStartup.addListener(() => {
  checkTodayTasks();
});

// 插件安装时检查
chrome.runtime.onInstalled.addListener(() => {
  checkTodayTasks();
});

chrome.action.onClicked.addListener(() => {
  openTodoWindow();
});

// 监听通知点击
chrome.notifications.onButtonClicked.addListener((notificationId, buttonIndex) => {
  if (buttonIndex === 0) {
    openTodoWindow();
  }
});

// 每天定时检查（可选）
chrome.alarms.create('dailyCheck', {
  periodInMinutes: 60 * 24 // 每天一次
});

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === 'dailyCheck') {
    checkTodayTasks();
  }
});