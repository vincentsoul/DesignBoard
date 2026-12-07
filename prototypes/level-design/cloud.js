(() => {
  const editor = window.SpatialEditor;
  const fileSave = document.querySelector('[data-action="project"]');
  if (!editor || !fileSave) return;

  const button = document.createElement('button');
  button.type = 'button';
  button.textContent = '云端工程';
  fileSave.after(button);

  const dialog = document.createElement('dialog');
  dialog.setAttribute('aria-labelledby', 'level-cloud-title');
  dialog.innerHTML = `
    <h2 id="level-cloud-title">云端工程</h2>
    <p><label>工程名称 <input maxlength="120"></label></p>
    <p><button type="button" data-save>保存到云端</button>
    <button type="button" data-copy>另存副本</button></p>
    <p><label>已保存工程 <select></select></label>
    <button type="button" data-open>打开</button></p>
    <p role="status"></p>
    <p><button type="button" data-close>关闭</button></p>`;
  document.body.append(dialog);

  const name = dialog.querySelector('input');
  const list = dialog.querySelector('select');
  const status = dialog.querySelector('[role="status"]');
  const save = dialog.querySelector('[data-save]');
  const copy = dialog.querySelector('[data-copy]');
  const open = dialog.querySelector('[data-open]');
  const close = dialog.querySelector('[data-close]');
  const fields = [name, list, save, copy, open, close];
  const endpoint = '/api/level-design-projects';
  let current = null;

  async function request(id = '', options) {
    const response = await fetch(endpoint + (id ? '/' + encodeURIComponent(id) : ''), options);
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || '云端操作失败');
    return data;
  }

  async function refresh() {
    const { projects } = await request();
    list.replaceChildren(new Option('选择工程', ''));
    for (const project of projects) {
      list.add(new Option(project.name, project.id));
    }
    if (current) list.value = current.id;
  }

  async function run(action) {
    if (save.disabled) return;
    fields.forEach(field => { field.disabled = true; });
    try {
      status.textContent = '处理中…';
      status.textContent = await action();
    } catch (error) {
      status.textContent = error.message;
    } finally {
      fields.forEach(field => { field.disabled = false; });
    }
  }

  function snapshot() {
    editor.finishEditing();
    return structuredClone(editor.project);
  }

  function saveProject(asCopy) {
    return run(async () => {
      const title = name.value.trim();
      if (!title) throw new Error('请输入工程名称。');
      const target = asCopy ? null : current;
      const id = target?.id ?? crypto.randomUUID();
      const project = snapshot();
      const { revision } = await request(id, {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          baseRevision: target?.revision ?? null,
          doc: { id, name: title, updated: Date.now(), project },
        }),
      });
      current = { id, revision, content: JSON.stringify(project) };
      try {
        await refresh();
      } catch {
        return '已保存到云端。重新打开面板可刷新工程列表。';
      }
      return '已保存到云端。';
    });
  }

  dialog.addEventListener('cancel', event => {
    if (save.disabled) event.preventDefault();
  });
  dialog.addEventListener('keydown', event => event.stopPropagation());
  button.addEventListener('click', () => {
    document.activeElement?.blur();
    dialog.showModal();
    run(async () => {
      await refresh();
      return current ? '' : '可保存当前草稿，或打开已有的云端工程。';
    });
  });
  close.addEventListener('click', () => dialog.close());
  save.addEventListener('click', () => saveProject(false));
  copy.addEventListener('click', () => saveProject(true));
  open.addEventListener('click', () => run(async () => {
    const id = list.value;
    if (!id) return '请选择要打开的工程。';
    const before = JSON.stringify(snapshot());
    const hasChanges = current ? current.content !== before : editor.project.documents.length > 0;
    if (hasChanges && !window.confirm('打开云端工程将替换当前草稿。继续打开？')) return '已取消打开。';
    const { doc, revision } = await request(id);
    editor.loadProject(doc.project);
    name.value = doc.name;
    current = { id, revision, content: JSON.stringify(editor.project) };
    return '已打开云端工程。';
  }));

  document.querySelector('[data-action="import"]')?.addEventListener('click', () => {
    const input = document.querySelector('#file-input');
    input?.addEventListener('change', () => {
      if (!input.files.length) return;
      current = null;
      name.value = '';
    }, { once: true });
  });
})();
