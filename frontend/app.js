(() => {
  'use strict';

  // Vista previa local: abre index.html?preview=1 para revisar la interfaz
  // sin configurar PostgreSQL. Este modo solo guarda datos en este navegador.
  const PREVIEW_MODE = new URLSearchParams(window.location.search).get('preview') === '1';
  const PREVIEW_STORAGE_KEY = 'hogar_plus_preview_tasks_v1';
  const PREVIEW_SESSION_KEY = 'hogar_plus_preview_admin_v1';

  const state = {
    currentMonth: monthKey(new Date()),
    selectedDate: dateKey(new Date()),
    tasks: [],
    members: [
      { id: 'caleb', name: 'Caleb' },
      { id: 'pierre', name: 'Pierre' },
      { id: 'diego', name: 'Diego' }
    ],
    isAdmin: false,
    username: null,
    toastTimer: null
  };

  const $ = (selector) => document.querySelector(selector);
  const $$ = (selector) => [...document.querySelectorAll(selector)];
  const monthNames = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
  const shortWeekdays = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];

  function dateKey(date) {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  }

  function monthKey(date) {
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
  }

  function dateFromKey(key) {
    const [year, month, day] = key.split('-').map(Number);
    return new Date(year, month - 1, day);
  }

  function formatMonth(key) {
    const [year, month] = key.split('-').map(Number);
    return `${monthNames[month - 1][0].toUpperCase()}${monthNames[month - 1].slice(1)} ${year}`;
  }

  function formatLongDate(key) {
    return new Intl.DateTimeFormat('es-PE', {
      weekday: 'long', day: 'numeric', month: 'long', year: 'numeric'
    }).format(dateFromKey(key));
  }

  function formatShortDate(key) {
    return new Intl.DateTimeFormat('es-PE', { day: 'numeric', month: 'short' }).format(dateFromKey(key));
  }

  function previewSeedTasks() {
    const today = new Date();
    const year = today.getFullYear();
    const month = today.getMonth();
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const members = [
      { id: 'caleb', name: 'Caleb' },
      { id: 'pierre', name: 'Pierre' },
      { id: 'diego', name: 'Diego' }
    ];
    const activities = [
      ['Limpieza de la casa', 'Ordenar los ambientes y dejar la casa limpia.'],
      ['Lavar los platos', 'Lavar y ordenar los platos y utensilios de cocina.'],
      ['Lavar la ropa y tender', 'Lavar la ropa del día y dejarla tendida.'],
      ['Bajar la ropa', 'Recoger la ropa que quedó tendida el día anterior.']
    ];
    const tasks = [];
    let id = 1;
    for (let day = 1; day <= daysInMonth; day += 1) {
      const date = `${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
      activities.forEach(([title, description], index) => {
        const member = members[(day + index - 1) % members.length];
        tasks.push({
          id: id++, date, title, description,
          assigneeId: member.id, assigneeName: member.name,
          completed: false, sortOrder: (index + 1) * 10
        });
      });
    }
    return tasks;
  }

  function readPreviewTasks() {
    try {
      const saved = localStorage.getItem(PREVIEW_STORAGE_KEY);
      if (saved) return JSON.parse(saved);
    } catch (_error) {
      // Si el almacenamiento del navegador está bloqueado, se usa la muestra temporal.
    }
    const seeded = previewSeedTasks();
    try { localStorage.setItem(PREVIEW_STORAGE_KEY, JSON.stringify(seeded)); } catch (_error) {}
    return seeded;
  }

  function writePreviewTasks(tasks) {
    try { localStorage.setItem(PREVIEW_STORAGE_KEY, JSON.stringify(tasks)); } catch (_error) {}
  }

  async function previewApi(url, options = {}) {
    const method = (options.method || 'GET').toUpperCase();
    const body = options.body ? JSON.parse(options.body) : {};
    const tasks = readPreviewTasks();

    if (url === '/api/auth/me') {
      const authenticated = localStorage.getItem(PREVIEW_SESSION_KEY) === 'true';
      return { authenticated, user: authenticated ? { username: 'caleb17', role: 'admin' } : null };
    }
    if (url === '/api/auth/login' && method === 'POST') {
      if (body.username === 'caleb17' && body.password === 'CALEB2003') {
        localStorage.setItem(PREVIEW_SESSION_KEY, 'true');
        return { authenticated: true, user: { username: 'caleb17', role: 'admin' } };
      }
      throw new Error('Usuario o contraseña incorrectos.');
    }
    if (url === '/api/auth/logout' && method === 'POST') {
      localStorage.removeItem(PREVIEW_SESSION_KEY);
      return { ok: true };
    }
    if (url.startsWith('/api/schedule?')) {
      const month = new URLSearchParams(url.split('?')[1]).get('month');
      return {
        month,
        members: [
          { id: 'caleb', name: 'Caleb' },
          { id: 'pierre', name: 'Pierre' },
          { id: 'diego', name: 'Diego' }
        ],
        tasks: tasks.filter((task) => task.date.startsWith(`${month}-`))
      };
    }
    if (url === '/api/tasks' && method === 'POST') {
      if (localStorage.getItem(PREVIEW_SESSION_KEY) !== 'true') throw new Error('Inicia sesión como administrador.');
      const memberNames = { caleb: 'Caleb', pierre: 'Pierre', diego: 'Diego' };
      const created = {
        id: Math.max(0, ...tasks.map((task) => Number(task.id) || 0)) + 1,
        date: body.date, title: body.title, description: body.description || '',
        assigneeId: body.assigneeId, assigneeName: memberNames[body.assigneeId],
        completed: false, sortOrder: 100
      };
      writePreviewTasks([...tasks, created]);
      return created;
    }
    const match = url.match(/^\/api\/tasks\/(\d+)$/);
    if (match && method === 'PATCH') {
      if (localStorage.getItem(PREVIEW_SESSION_KEY) !== 'true') throw new Error('Inicia sesión como administrador.');
      const id = Number(match[1]);
      const memberNames = { caleb: 'Caleb', pierre: 'Pierre', diego: 'Diego' };
      let updated = null;
      const next = tasks.map((task) => {
        if (task.id !== id) return task;
        updated = { ...task, ...body };
        if (body.assigneeId) updated.assigneeName = memberNames[body.assigneeId];
        return updated;
      });
      if (!updated) throw new Error('No se encontró esa tarea.');
      writePreviewTasks(next);
      return updated;
    }
    if (match && method === 'DELETE') {
      if (localStorage.getItem(PREVIEW_SESSION_KEY) !== 'true') throw new Error('Inicia sesión como administrador.');
      const id = Number(match[1]);
      writePreviewTasks(tasks.filter((task) => task.id !== id));
      return { ok: true };
    }
    throw new Error('Acción no disponible en la vista previa.');
  }

  async function api(url, options = {}) {
    if (PREVIEW_MODE) return previewApi(url, options);
    const response = await fetch(url, {
      credentials: 'same-origin',
      ...options,
      headers: {
        ...(options.body ? { 'Content-Type': 'application/json' } : {}),
        ...(options.headers || {})
      }
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      const error = new Error(data.error || `Error ${response.status}`);
      error.status = response.status;
      throw error;
    }
    return data;
  }

  function showToast(message, isError = false) {
    const toast = $('#toast');
    toast.textContent = message;
    toast.classList.toggle('error', isError);
    toast.classList.add('show');
    window.clearTimeout(state.toastTimer);
    state.toastTimer = window.setTimeout(() => toast.classList.remove('show'), 3000);
  }

  function setModal(id, open) {
    const modal = document.getElementById(id);
    if (!modal) return;
    modal.classList.toggle('open', open);
    modal.setAttribute('aria-hidden', String(!open));
    document.body.style.overflow = open ? 'hidden' : '';
    if (open) {
      const focusable = modal.querySelector('input, button, textarea, select');
      if (focusable) window.setTimeout(() => focusable.focus(), 50);
    }
  }

  function avatarClass(assigneeId) {
    return `avatar-${assigneeId || 'caleb'}`;
  }

  function getDayTasks(key) {
    return state.tasks.filter((task) => task.date === key);
  }

  function updateRoleUI() {
    const status = $('#viewStatus');
    const loginButton = $('#loginOpen');
    const logoutButton = $('#logoutButton');
    const notice = $('#visitorNotice');
    const addButton = $('#addTaskButton');
    const monthRoleText = status.querySelector('span:last-child');

    if (state.isAdmin) {
      status.classList.add('admin-status');
      monthRoleText.textContent = `Administrador: ${state.username || 'Caleb'}`;
      loginButton.classList.add('hidden');
      logoutButton.classList.remove('hidden');
      notice.classList.add('hidden');
      addButton.classList.remove('hidden');
    } else {
      status.classList.remove('admin-status');
      monthRoleText.textContent = 'Vista de visitante';
      loginButton.classList.remove('hidden');
      logoutButton.classList.add('hidden');
      notice.classList.remove('hidden');
      addButton.classList.add('hidden');
    }
  }

  function renderStats() {
    const total = state.tasks.length;
    const done = state.tasks.filter((task) => task.completed).length;
    const pending = total - done;
    const percent = total ? Math.round((done / total) * 100) : 0;
    $('#statTotal').textContent = String(total).padStart(2, '0');
    $('#statDone').textContent = String(done).padStart(2, '0');
    $('#statPending').textContent = String(pending).padStart(2, '0');
    $('#miniProgress').style.width = `${percent}%`;
    $('#progressLabel').textContent = `${percent}% de avance`;
  }

  function createCalendarCell(key, dayNumber, isToday) {
    const dayTasks = getDayTasks(key);
    const doneCount = dayTasks.filter((task) => task.completed).length;
    const cell = document.createElement('button');
    cell.type = 'button';
    cell.className = 'day-cell';
    if (key === state.selectedDate) cell.classList.add('selected');
    if (isToday) cell.classList.add('today');
    cell.setAttribute('aria-label', `${formatLongDate(key)}, ${doneCount} de ${dayTasks.length} tareas completadas`);
    cell.setAttribute('aria-pressed', String(key === state.selectedDate));

    const number = document.createElement('span');
    number.className = 'day-number';
    const numberText = document.createElement('span');
    numberText.textContent = String(dayNumber);
    number.append(numberText);
    if (isToday) {
      const dot = document.createElement('i');
      dot.className = 'today-mark';
      number.append(dot);
    }
    cell.append(number);

    dayTasks.slice(0, 3).forEach((task) => {
      const mini = document.createElement('span');
      mini.className = `day-mini-task${task.completed ? ' is-done' : ''}`;
      const dot = document.createElement('i');
      const label = document.createElement('span');
      label.textContent = task.title;
      mini.append(dot, label);
      cell.append(mini);
    });
    if (dayTasks.length > 0) {
      const count = document.createElement('span');
      count.className = 'day-cell-count';
      count.textContent = `${doneCount}/${dayTasks.length}`;
      cell.append(count);
    }
    cell.addEventListener('click', () => {
      state.selectedDate = key;
      renderCalendar();
      renderDayPanel();
    });
    return cell;
  }

  function renderCalendar() {
    $('#monthLabel').textContent = formatMonth(state.currentMonth);
    const grid = $('#calendarGrid');
    grid.replaceChildren();

    shortWeekdays.forEach((day) => {
      const weekday = document.createElement('div');
      weekday.className = 'calendar-weekday';
      weekday.textContent = day;
      grid.append(weekday);
    });

    const [year, month] = state.currentMonth.split('-').map(Number);
    const firstDay = new Date(year, month - 1, 1);
    const daysInMonth = new Date(year, month, 0).getDate();
    const mondayOffset = (firstDay.getDay() + 6) % 7;
    for (let blank = 0; blank < mondayOffset; blank += 1) {
      const empty = document.createElement('div');
      empty.className = 'day-cell empty';
      empty.setAttribute('aria-hidden', 'true');
      grid.append(empty);
    }
    const today = dateKey(new Date());
    for (let day = 1; day <= daysInMonth; day += 1) {
      const key = `${state.currentMonth}-${String(day).padStart(2, '0')}`;
      grid.append(createCalendarCell(key, day, key === today));
    }
  }

  function makeTaskItem(task) {
    const item = document.createElement('article');
    item.className = `task-item${task.completed ? ' completed' : ''}`;

    const check = document.createElement('button');
    check.type = 'button';
    check.className = `task-check${task.completed ? ' done' : ''}`;
    check.textContent = '✓';
    check.disabled = !state.isAdmin;
    check.setAttribute('aria-label', task.completed ? 'Marcar como pendiente' : 'Marcar como completada');
    if (state.isAdmin) {
      check.addEventListener('click', () => toggleTask(task));
    }

    const copy = document.createElement('div');
    copy.className = 'task-copy';
    const title = document.createElement('strong');
    title.className = 'task-title';
    title.textContent = task.title;
    copy.append(title);
    if (task.description) {
      const description = document.createElement('p');
      description.className = 'task-description';
      description.textContent = task.description;
      copy.append(description);
    }
    const assignee = document.createElement('div');
    assignee.className = 'task-assignee';
    const avatar = document.createElement('span');
    avatar.className = `avatar ${avatarClass(task.assigneeId)}`;
    avatar.textContent = (task.assigneeName || 'C').slice(0, 1).toUpperCase();
    const assigneeName = document.createElement('span');
    assigneeName.textContent = task.assigneeName || 'Sin asignar';
    assignee.append(avatar, assigneeName);
    copy.append(assignee);

    const actions = document.createElement('div');
    actions.className = 'task-actions';
    if (state.isAdmin) {
      const edit = document.createElement('button');
      edit.type = 'button';
      edit.className = 'task-action';
      edit.title = 'Editar tarea';
      edit.setAttribute('aria-label', `Editar ${task.title}`);
      edit.textContent = '✎';
      edit.addEventListener('click', () => openTaskModal(task));

      const remove = document.createElement('button');
      remove.type = 'button';
      remove.className = 'task-action delete';
      remove.title = 'Eliminar tarea';
      remove.setAttribute('aria-label', `Eliminar ${task.title}`);
      remove.textContent = '×';
      remove.addEventListener('click', () => deleteTask(task));
      actions.append(edit, remove);
    } else {
      const status = document.createElement('span');
      status.className = 'task-status-dot';
      status.textContent = task.completed ? '✓' : '•';
      status.style.color = task.completed ? '#4a9c70' : '#d3a35f';
      status.style.fontWeight = '800';
      status.style.padding = '4px';
      actions.append(status);
    }

    item.append(check, copy, actions);
    return item;
  }

  function renderDayPanel() {
    const tasks = getDayTasks(state.selectedDate).sort((a, b) => a.sortOrder - b.sortOrder || a.id - b.id);
    $('#selectedDateTitle').textContent = formatLongDate(state.selectedDate);
    $('#selectedDateSub').textContent = tasks.length ? `${tasks.length} responsabilidades programadas` : 'No hay tareas para este día.';
    const done = tasks.filter((task) => task.completed).length;
    const percent = tasks.length ? Math.round((done / tasks.length) * 100) : 0;
    $('#dayProgressText').textContent = `${percent}%`;
    $('#dayProgressBar').style.width = `${percent}%`;

    const list = $('#taskList');
    list.replaceChildren();
    if (!tasks.length) {
      const empty = document.createElement('div');
      empty.className = 'empty-day';
      empty.textContent = state.isAdmin
        ? 'No hay tareas para este día. Puedes agregar una nueva responsabilidad.'
        : 'No hay tareas programadas para esta fecha.';
      list.append(empty);
    } else {
      tasks.forEach((task) => list.append(makeTaskItem(task)));
    }
    $('#addTaskButton').classList.toggle('hidden', !state.isAdmin);
  }

  function renderAll() {
    updateRoleUI();
    renderStats();
    renderCalendar();
    renderDayPanel();
  }

  async function loadSchedule() {
    try {
      $('#calendarGrid').innerHTML = '<div class="calendar-loading">Actualizando calendario…</div>';
      const data = await api(`/api/schedule?month=${encodeURIComponent(state.currentMonth)}`);
      state.tasks = data.tasks || [];
      state.members = data.members || state.members;
      renderAll();
    } catch (error) {
      $('#calendarGrid').replaceChildren();
      const errorBox = document.createElement('div');
      errorBox.className = 'calendar-loading';
      errorBox.textContent = error.message || 'No se pudo cargar el calendario.';
      $('#calendarGrid').append(errorBox);
      showToast(error.message || 'No se pudo cargar el calendario.', true);
    }
  }

  async function toggleTask(task) {
    try {
      await api(`/api/tasks/${task.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ completed: !task.completed })
      });
      await loadSchedule();
      showToast(task.completed ? 'La tarea volvió a quedar pendiente.' : '¡Tarea marcada como completada!');
    } catch (error) {
      showToast(error.message, true);
      if (error.status === 401) await checkSession();
    }
  }

  async function deleteTask(task) {
    const confirmed = window.confirm(`¿Eliminar la tarea “${task.title}” del cronograma?`);
    if (!confirmed) return;
    try {
      await api(`/api/tasks/${task.id}`, { method: 'DELETE' });
      await loadSchedule();
      showToast('Tarea eliminada del cronograma.');
    } catch (error) {
      showToast(error.message, true);
      if (error.status === 401) await checkSession();
    }
  }

  function openTaskModal(task = null) {
    $('#taskForm').reset();
    $('#taskError').textContent = '';
    $('#taskId').value = task ? String(task.id) : '';
    $('#taskModalTitle').textContent = task ? 'Editar tarea' : 'Agregar tarea';
    $('#taskSubmit').innerHTML = task ? 'Guardar cambios <span>→</span>' : 'Guardar tarea <span>→</span>';
    $('#taskTitle').value = task ? task.title : '';
    $('#taskDescription').value = task ? task.description || '' : '';
    $('#taskDate').value = task ? task.date : state.selectedDate;
    $('#taskAssignee').value = task ? task.assigneeId : 'caleb';
    setModal('taskModal', true);
  }

  async function submitTask(event) {
    event.preventDefault();
    const id = $('#taskId').value;
    const body = {
      title: $('#taskTitle').value.trim(),
      description: $('#taskDescription').value.trim(),
      date: $('#taskDate').value,
      assigneeId: $('#taskAssignee').value
    };
    const submit = $('#taskSubmit');
    const errorLabel = $('#taskError');
    errorLabel.textContent = '';
    submit.disabled = true;
    submit.textContent = 'Guardando…';
    try {
      await api(id ? `/api/tasks/${id}` : '/api/tasks', {
        method: id ? 'PATCH' : 'POST',
        body: JSON.stringify(body)
      });
      setModal('taskModal', false);
      const targetMonth = body.date.slice(0, 7);
      state.selectedDate = body.date;
      if (state.currentMonth !== targetMonth) state.currentMonth = targetMonth;
      await loadSchedule();
      showToast(id ? 'Cambios guardados correctamente.' : 'Nueva tarea agregada al calendario.');
    } catch (error) {
      errorLabel.textContent = error.message;
      if (error.status === 401) await checkSession();
    } finally {
      submit.disabled = false;
      submit.innerHTML = id ? 'Guardar cambios <span>→</span>' : 'Guardar tarea <span>→</span>';
    }
  }

  async function submitLogin(event) {
    event.preventDefault();
    const submit = $('#loginSubmit');
    $('#loginError').textContent = '';
    submit.disabled = true;
    submit.textContent = 'Verificando…';
    try {
      const data = await api('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({
          username: $('#loginUsername').value.trim(),
          password: $('#loginPassword').value
        })
      });
      state.isAdmin = Boolean(data.authenticated);
      state.username = data.user?.username || 'caleb17';
      $('#loginPassword').value = '';
      setModal('loginModal', false);
      renderAll();
      showToast('Sesión de administrador iniciada.');
    } catch (error) {
      $('#loginError').textContent = error.message;
    } finally {
      submit.disabled = false;
      submit.innerHTML = 'Ingresar al panel <span>→</span>';
    }
  }

  async function logout() {
    try {
      await api('/api/auth/logout', { method: 'POST' });
    } catch (_error) {
      // La interfaz vuelve al modo visitante aunque la sesión ya haya expirado.
    }
    state.isAdmin = false;
    state.username = null;
    renderAll();
    showToast('Has cerrado la sesión de administrador.');
  }

  async function checkSession() {
    try {
      const data = await api('/api/auth/me');
      state.isAdmin = Boolean(data.authenticated);
      state.username = data.user?.username || null;
    } catch (_error) {
      state.isAdmin = false;
      state.username = null;
    }
    updateRoleUI();
  }

  function changeMonth(offset) {
    const [year, month] = state.currentMonth.split('-').map(Number);
    const next = new Date(year, month - 1 + offset, 1);
    state.currentMonth = monthKey(next);
    const day = Math.min(dateFromKey(state.selectedDate).getDate(), new Date(next.getFullYear(), next.getMonth() + 1, 0).getDate());
    state.selectedDate = dateKey(new Date(next.getFullYear(), next.getMonth(), day));
    loadSchedule();
  }

  function bindEvents() {
    $('#prevMonth').addEventListener('click', () => changeMonth(-1));
    $('#nextMonth').addEventListener('click', () => changeMonth(1));
    $('#todayButton').addEventListener('click', () => {
      const today = new Date();
      state.currentMonth = monthKey(today);
      state.selectedDate = dateKey(today);
      loadSchedule();
    });
    $('#loginOpen').addEventListener('click', () => {
      $('#loginError').textContent = '';
      setModal('loginModal', true);
    });
    $('#logoutButton').addEventListener('click', logout);
    $('#loginForm').addEventListener('submit', submitLogin);
    $('#taskForm').addEventListener('submit', submitTask);
    $('#addTaskButton').addEventListener('click', () => openTaskModal());

    $$('[data-close]').forEach((button) => {
      button.addEventListener('click', () => setModal(button.dataset.close, false));
    });
    $$('.modal-backdrop').forEach((backdrop) => {
      backdrop.addEventListener('click', (event) => {
        if (event.target === backdrop) setModal(backdrop.id, false);
      });
    });
    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') {
        $$('.modal-backdrop.open').forEach((modal) => setModal(modal.id, false));
      }
    });
    $('#yearNow').textContent = String(new Date().getFullYear());
  }

  function connectLiveUpdates() {
    if (PREVIEW_MODE || !('EventSource' in window)) return;
    const events = new EventSource('/api/events');
    let refreshTimer = null;
    events.addEventListener('schedule-updated', (event) => {
      try {
        const update = JSON.parse(event.data);
        if (update.month !== state.currentMonth || document.visibilityState !== 'visible') return;
        window.clearTimeout(refreshTimer);
        refreshTimer = window.setTimeout(() => loadSchedule(), 180);
      } catch (_error) {
        // Se ignoran mensajes incompletos y se mantiene la conexión activa.
      }
    });
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') loadSchedule();
    });
  }

  async function init() {
    bindEvents();
    await checkSession();
    await loadSchedule();
    if (PREVIEW_MODE) showToast('Vista previa local: los cambios solo se guardan en este navegador.');
    connectLiveUpdates();
  }

  init();
})();
