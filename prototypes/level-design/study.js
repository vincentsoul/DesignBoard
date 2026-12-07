const endpoint = '/api/level-study';
const tasks = [...document.querySelectorAll('[data-task]')];
const progress = document.querySelector('progress');
const count = document.querySelector('#count');
const status = document.querySelector('#status');
const retry = document.querySelector('#retry');
const dateFormat = new Intl.DateTimeFormat('zh-CN', {
  dateStyle: 'medium',
  timeStyle: 'short',
  timeZone: 'Asia/Shanghai',
});
let records = new Map();

async function request(url, options) {
  const response = await fetch(url, options);
  if (!response.ok) throw Object.assign(new Error('进度请求失败'), { status: response.status });
  return response.json();
}

function render() {
  let completed = 0;
  for (const task of tasks) {
    const checkedAt = records.get(task.dataset.task)?.doc.checkedAt;
    task.checked = checkedAt != null;
    const time = task.parentElement.querySelector('time');
    time.textContent = task.checked ? dateFormat.format(checkedAt) : '';
    time.dateTime = task.checked ? new Date(checkedAt).toISOString() : '';
    completed += Number(task.checked);
  }
  progress.value = completed;
  count.textContent = `已完成 ${completed} / ${tasks.length} 项`;
}

function setEnabled(enabled) {
  for (const task of tasks) task.disabled = !enabled;
}

async function load(message = '进度已从 NAS 加载') {
  setEnabled(false);
  retry.hidden = true;
  status.textContent = '正在加载打卡进度…';
  try {
    const result = await request(endpoint);
    records = new Map(result.tasks.map(record => [record.doc.id, record]));
    render();
    setEnabled(true);
    status.textContent = message;
  } catch (error) {
    status.textContent = error.status === 401 ? '登录已失效，请返回首页重新登录。' : '无法加载打卡，请检查连接后重试。';
    retry.hidden = false;
  }
}

for (const task of tasks) {
  task.addEventListener('change', async () => {
    const id = task.dataset.task;
    const completed = task.checked;
    setEnabled(false);
    status.textContent = '正在保存到 NAS…';
    try {
      const result = await request(`${endpoint}/${id}`, {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ completed, baseRevision: records.get(id)?.revision ?? null }),
      });
      records.set(id, result);
      render();
      setEnabled(true);
      status.textContent = completed ? '打卡已保存到 NAS' : '已取消打卡，进度已保存到 NAS';
    } catch (error) {
      render();
      await load(error.status === 409
        ? '这项任务已在其他设备更新。已载入最新进度，可重新勾选。'
        : '已重新读取 NAS 进度，请确认任务状态。');
    }
  });
}
retry.addEventListener('click', () => load());
if (location.protocol !== 'file:') load();
