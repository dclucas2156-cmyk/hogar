require('dotenv').config();

const path = require('path');
const express = require('express');
const helmet = require('helmet');
const cookieParser = require('cookie-parser');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { rateLimit } = require('express-rate-limit');
const { Pool } = require('pg');

const app = express();
const PORT = Number(process.env.PORT) || 3000;
const isProduction = process.env.NODE_ENV === 'production';
const COOKIE_NAME = 'hogar_plus_session';
const SESSION_HOURS = 8;
const ADMIN_USERNAME = (process.env.ADMIN_USERNAME || 'caleb17').trim();
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD;
const JWT_SECRET = process.env.JWT_SECRET;
const DEMO_MODE = process.env.DEMO_MODE === 'true';

if (!DEMO_MODE && !process.env.DATABASE_URL) {
  console.error('Falta DATABASE_URL. Configura PostgreSQL o activa DEMO_MODE=true para probar sin base de datos.');
  process.exit(1);
}
if (!ADMIN_PASSWORD) {
  console.error('Falta ADMIN_PASSWORD. Configura la contraseña inicial del administrador en las variables de entorno.');
  process.exit(1);
}
if (!JWT_SECRET || JWT_SECRET.length < 32) {
  console.error('JWT_SECRET debe existir y tener al menos 32 caracteres.');
  process.exit(1);
}

const eventClients = new Set();

// En modo demo la API funciona en memoria y no requiere MySQL ni PostgreSQL.
// Los datos de demostración se reinician al reiniciar el servidor.
const pool = DEMO_MODE ? null : new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.PGSSL === 'true' ? { rejectUnauthorized: false } : undefined,
  max: 10,
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 10000
});
const demoTasks = [];
let nextDemoTaskId = 1;
let demoAdminPasswordHash = null;

app.disable('x-powered-by');
app.set('trust proxy', 1);
app.use(helmet({
  crossOriginEmbedderPolicy: false,
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      styleSrc: ["'self'"],
      scriptSrc: ["'self'"],
      imgSrc: ["'self'", 'data:'],
      connectSrc: ["'self'"],
      fontSrc: ["'self'", 'data:'],
      objectSrc: ["'none'"],
      frameAncestors: ["'none'"],
      baseUri: ["'self'"],
      formAction: ["'self'"]
    }
  }
}));
app.use(express.json({ limit: '200kb' }));
app.use(cookieParser());

const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'Demasiados intentos. Espera unos minutos e inténtalo nuevamente.' }
});

function notifyMonth(month) {
  const message = `event: schedule-updated\ndata: ${JSON.stringify({ month })}\n\n`;
  for (const client of eventClients) {
    try { client.write(message); } catch (_error) { eventClients.delete(client); }
  }
}

function setSessionCookie(res, token) {
  res.cookie(COOKIE_NAME, token, {
    httpOnly: true,
    secure: isProduction,
    sameSite: 'strict',
    path: '/',
    maxAge: SESSION_HOURS * 60 * 60 * 1000
  });
}

function getSessionUser(req) {
  const token = req.cookies[COOKIE_NAME];
  if (!token) return null;
  try {
    const payload = jwt.verify(token, JWT_SECRET);
    if (payload.role !== 'admin' || !payload.sub) return null;
    return { username: payload.sub, role: 'admin' };
  } catch (_error) {
    return null;
  }
}

function requireAdmin(req, res, next) {
  const user = getSessionUser(req);
  if (!user) return res.status(401).json({ error: 'Necesitas iniciar sesión como administrador.' });
  req.user = user;
  next();
}

function sameOriginForWrites(req, res, next) {
  if (!['POST', 'PATCH', 'PUT', 'DELETE'].includes(req.method)) return next();
  const origin = req.get('origin');
  if (origin) {
    try {
      const originHost = new URL(origin).host;
      if (originHost !== req.get('host')) {
        return res.status(403).json({ error: 'Solicitud de origen no permitido.' });
      }
    } catch (_error) {
      return res.status(403).json({ error: 'Origen de solicitud no válido.' });
    }
  }
  next();
}
app.use('/api', sameOriginForWrites);

const MEMBERS = [
  { id: 'caleb', name: 'Caleb' },
  { id: 'pierre', name: 'Pierre' },
  { id: 'diego', name: 'Diego' }
];

const DEFAULT_TASKS = [
  { title: 'Limpieza de la casa', description: 'Ordenar los ambientes y dejar la casa limpia.', sortOrder: 10 },
  { title: 'Lavar los platos', description: 'Lavar y ordenar los platos y utensilios de cocina.', sortOrder: 20 },
  { title: 'Lavar la ropa y tender', description: 'Lavar la ropa del día y dejarla tendida.', sortOrder: 30 },
  { title: 'Bajar la ropa', description: 'Recoger la ropa que quedó tendida el día anterior.', sortOrder: 40 }
];

function initializeDemoDay(dateString) {
  if (demoTasks.some((task) => task.date === dateString)) return;
  const firstAssignee = startAssignmentIndex(dateString);
  for (let i = 0; i < DEFAULT_TASKS.length; i += 1) {
    const chore = DEFAULT_TASKS[i];
    const assignee = MEMBERS[(firstAssignee + i) % MEMBERS.length];
    demoTasks.push({
      id: nextDemoTaskId++,
      date: dateString,
      title: chore.title,
      description: chore.description,
      assigneeId: assignee.id,
      assigneeName: assignee.name,
      completed: false,
      sortOrder: chore.sortOrder
    });
  }
}

function ensureDemoMonth(month) {
  const [year, monthNumber] = month.split('-').map(Number);
  const daysInMonth = new Date(Date.UTC(year, monthNumber, 0)).getUTCDate();
  for (let day = 1; day <= daysInMonth; day += 1) {
    initializeDemoDay(`${month}-${String(day).padStart(2, '0')}`);
  }
}

function ensureDemoDay(dateString) {
  initializeDemoDay(dateString);
}

function demoTasksForMonth(month) {
  return demoTasks
    .filter((task) => task.date.startsWith(`${month}-`))
    .sort((a, b) => a.date.localeCompare(b.date) || a.sortOrder - b.sortOrder || a.id - b.id)
    .map((task) => ({ ...task }));
}

function isValidDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function isValidMonth(value) {
  return typeof value === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(value);
}

function startAssignmentIndex(dateString) {
  const [year, month, day] = dateString.split('-').map(Number);
  const ordinal = Math.floor(Date.UTC(year, month - 1, day) / 86400000);
  return ((ordinal % MEMBERS.length) + MEMBERS.length) % MEMBERS.length;
}

async function initializeDatabase() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS members (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL UNIQUE
    );

    CREATE TABLE IF NOT EXISTS admins (
      username TEXT PRIMARY KEY,
      password_hash TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS calendar_days (
      task_date DATE PRIMARY KEY,
      initialized_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS daily_tasks (
      id BIGSERIAL PRIMARY KEY,
      task_date DATE NOT NULL REFERENCES calendar_days(task_date) ON DELETE CASCADE,
      title VARCHAR(120) NOT NULL,
      description VARCHAR(500) NOT NULL DEFAULT '',
      assignee_id TEXT NOT NULL REFERENCES members(id),
      completed BOOLEAN NOT NULL DEFAULT FALSE,
      sort_order INTEGER NOT NULL DEFAULT 100,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE INDEX IF NOT EXISTS idx_daily_tasks_date ON daily_tasks(task_date);
    CREATE INDEX IF NOT EXISTS idx_daily_tasks_assignee ON daily_tasks(assignee_id);
  `);

  for (const member of MEMBERS) {
    await pool.query(
      'INSERT INTO members (id, name) VALUES ($1, $2) ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name',
      [member.id, member.name]
    );
  }

  const passwordHash = await bcrypt.hash(ADMIN_PASSWORD, 12);
  await pool.query(
    `INSERT INTO admins (username, password_hash)
     VALUES ($1, $2)
     ON CONFLICT (username) DO UPDATE SET password_hash = EXCLUDED.password_hash`,
    [ADMIN_USERNAME, passwordHash]
  );
}

async function initializeDay(client, dateString) {
  const inserted = await client.query(
    'INSERT INTO calendar_days (task_date) VALUES ($1) ON CONFLICT (task_date) DO NOTHING RETURNING task_date',
    [dateString]
  );
  if (inserted.rowCount === 0) return;

  const firstAssignee = startAssignmentIndex(dateString);
  for (let i = 0; i < DEFAULT_TASKS.length; i += 1) {
    const chore = DEFAULT_TASKS[i];
    const assignee = MEMBERS[(firstAssignee + i) % MEMBERS.length];
    await client.query(
      `INSERT INTO daily_tasks (task_date, title, description, assignee_id, sort_order)
       VALUES ($1, $2, $3, $4, $5)`,
      [dateString, chore.title, chore.description, assignee.id, chore.sortOrder]
    );
  }
}

async function ensureMonth(month) {
  const [year, monthNumber] = month.split('-').map(Number);
  const daysInMonth = new Date(Date.UTC(year, monthNumber, 0)).getUTCDate();
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    for (let day = 1; day <= daysInMonth; day += 1) {
      const dateString = `${month}-${String(day).padStart(2, '0')}`;
      await initializeDay(client, dateString);
    }
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

async function ensureSingleDay(dateString) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await initializeDay(client, dateString);
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

function cleanTaskInput(body, partial = false) {
  const result = {};
  if (!partial || Object.hasOwn(body, 'title')) {
    if (typeof body.title !== 'string' || !body.title.trim() || body.title.trim().length > 120) {
      throw new Error('El nombre de la tarea es obligatorio y debe tener hasta 120 caracteres.');
    }
    result.title = body.title.trim();
  }
  if (!partial || Object.hasOwn(body, 'description')) {
    if (body.description !== undefined && (typeof body.description !== 'string' || body.description.length > 500)) {
      throw new Error('La descripción debe tener hasta 500 caracteres.');
    }
    result.description = (body.description || '').trim();
  }
  if (!partial || Object.hasOwn(body, 'assigneeId')) {
    if (typeof body.assigneeId !== 'string' || !MEMBERS.some((member) => member.id === body.assigneeId)) {
      throw new Error('Selecciona una persona válida.');
    }
    result.assigneeId = body.assigneeId;
  }
  if (!partial || Object.hasOwn(body, 'date')) {
    if (!isValidDate(body.date)) throw new Error('Selecciona una fecha válida.');
    result.date = body.date;
  }
  if (Object.hasOwn(body, 'completed')) {
    if (typeof body.completed !== 'boolean') throw new Error('El estado de la tarea no es válido.');
    result.completed = body.completed;
  }
  return result;
}

app.get('/api/events', (req, res) => {
  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  if (typeof res.flushHeaders === 'function') res.flushHeaders();
  res.write('retry: 4000\n: conectado\n\n');
  eventClients.add(res);
  const heartbeat = setInterval(() => {
    try { res.write(': keep-alive\n\n'); } catch (_error) { clearInterval(heartbeat); eventClients.delete(res); }
  }, 25000);
  req.on('close', () => { clearInterval(heartbeat); eventClients.delete(res); });
});

app.get('/api/health', async (_req, res) => {
  if (DEMO_MODE) return res.json({ status: 'ok', database: 'demo-memory', demoMode: true });
  try {
    await pool.query('SELECT 1');
    res.json({ status: 'ok', database: 'connected', demoMode: false });
  } catch (_error) {
    res.status(503).json({ status: 'error', database: 'disconnected' });
  }
});

app.get('/api/auth/me', (req, res) => {
  const user = getSessionUser(req);
  if (!user) return res.json({ authenticated: false, user: null });
  return res.json({ authenticated: true, user });
});

app.post('/api/auth/login', loginLimiter, async (req, res, next) => {
  try {
    const username = typeof req.body.username === 'string' ? req.body.username.trim() : '';
    const password = typeof req.body.password === 'string' ? req.body.password : '';
    if (!username || !password || username.length > 80 || password.length > 200) {
      return res.status(400).json({ error: 'Escribe tu usuario y contraseña.' });
    }

    let adminUsername = ADMIN_USERNAME;
    let valid = false;
    if (DEMO_MODE) {
      valid = username.toLowerCase() === ADMIN_USERNAME.toLowerCase()
        && await bcrypt.compare(password, demoAdminPasswordHash);
    } else {
      const result = await pool.query('SELECT username, password_hash FROM admins WHERE LOWER(username) = LOWER($1)', [username]);
      const admin = result.rows[0];
      valid = admin ? await bcrypt.compare(password, admin.password_hash) : false;
      if (admin) adminUsername = admin.username;
    }
    if (!valid) return res.status(401).json({ error: 'Usuario o contraseña incorrectos.' });

    const token = jwt.sign({ sub: adminUsername, role: 'admin' }, JWT_SECRET, { expiresIn: `${SESSION_HOURS}h` });
    setSessionCookie(res, token);
    return res.json({ authenticated: true, user: { username: adminUsername, role: 'admin' } });
  } catch (error) {
    next(error);
  }
});

app.post('/api/auth/logout', (_req, res) => {
  res.clearCookie(COOKIE_NAME, {
    httpOnly: true,
    secure: isProduction,
    sameSite: 'strict',
    path: '/'
  });
  res.json({ ok: true });
});

app.get('/api/members', (_req, res) => {
  res.json(MEMBERS);
});

app.get('/api/schedule', async (req, res, next) => {
  try {
    const month = req.query.month;
    if (!isValidMonth(month)) return res.status(400).json({ error: 'El mes debe tener el formato AAAA-MM.' });
    if (DEMO_MODE) {
      ensureDemoMonth(month);
      return res.json({ month, members: MEMBERS, tasks: demoTasksForMonth(month) });
    }
    await ensureMonth(month);
    const [year, monthNumber] = month.split('-').map(Number);
    const nextMonth = monthNumber === 12
      ? `${year + 1}-01-01`
      : `${year}-${String(monthNumber + 1).padStart(2, '0')}-01`;
    const result = await pool.query(
      `SELECT t.id, TO_CHAR(t.task_date, 'YYYY-MM-DD') AS date, t.title, t.description,
              t.assignee_id AS "assigneeId", m.name AS "assigneeName",
              t.completed, t.sort_order AS "sortOrder"
       FROM daily_tasks t
       JOIN members m ON m.id = t.assignee_id
       WHERE t.task_date >= $1::date AND t.task_date < $2::date
       ORDER BY t.task_date, t.sort_order, t.id`,
      [`${month}-01`, nextMonth]
    );
    res.json({ month, members: MEMBERS, tasks: result.rows });
  } catch (error) {
    next(error);
  }
});

app.post('/api/tasks', requireAdmin, async (req, res, next) => {
  try {
    const task = cleanTaskInput(req.body);
    if (DEMO_MODE) {
      ensureDemoDay(task.date);
      const created = {
        id: nextDemoTaskId++, date: task.date, title: task.title,
        description: task.description, assigneeId: task.assigneeId,
        assigneeName: MEMBERS.find((member) => member.id === task.assigneeId).name,
        completed: false, sortOrder: 100
      };
      demoTasks.push(created);
      notifyMonth(task.date.slice(0, 7));
      return res.status(201).json({ ...created });
    }
    await ensureSingleDay(task.date);
    const result = await pool.query(
      `INSERT INTO daily_tasks (task_date, title, description, assignee_id, sort_order)
       VALUES ($1, $2, $3, $4, 100)
       RETURNING id, TO_CHAR(task_date, 'YYYY-MM-DD') AS date, title, description,
                 assignee_id AS "assigneeId", completed`,
      [task.date, task.title, task.description, task.assigneeId]
    );
    const created = result.rows[0];
    created.assigneeName = MEMBERS.find((member) => member.id === created.assigneeId).name;
    notifyMonth(task.date.slice(0, 7));
    res.status(201).json(created);
  } catch (error) {
    if (error.message && !error.code) return res.status(400).json({ error: error.message });
    next(error);
  }
});

app.patch('/api/tasks/:id', requireAdmin, async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isSafeInteger(id) || id <= 0) return res.status(400).json({ error: 'Identificador de tarea no válido.' });
    const task = cleanTaskInput(req.body, true);
    if (Object.keys(task).length === 0) return res.status(400).json({ error: 'No hay cambios para guardar.' });
    if (DEMO_MODE) {
      const existing = demoTasks.find((item) => item.id === id);
      if (!existing) return res.status(404).json({ error: 'No se encontró esa tarea.' });
      const previousMonth = existing.date.slice(0, 7);
      if (task.date) ensureDemoDay(task.date);
      Object.assign(existing, task);
      if (task.assigneeId) existing.assigneeName = MEMBERS.find((member) => member.id === task.assigneeId).name;
      const changedMonths = new Set([previousMonth, existing.date.slice(0, 7)]);
      changedMonths.forEach(notifyMonth);
      return res.json({ ...existing });
    }
    if (task.date) await ensureSingleDay(task.date);
    const previousResult = await pool.query("SELECT TO_CHAR(task_date, 'YYYY-MM-DD') AS date FROM daily_tasks WHERE id = $1", [id]);
    if (!previousResult.rowCount) return res.status(404).json({ error: 'No se encontró esa tarea.' });
    const previousMonth = previousResult.rows[0].date.slice(0, 7);

    const fields = [];
    const values = [];
    const addField = (column, value) => {
      values.push(value);
      fields.push(`${column} = $${values.length}`);
    };
    if (task.title !== undefined) addField('title', task.title);
    if (task.description !== undefined) addField('description', task.description);
    if (task.assigneeId !== undefined) addField('assignee_id', task.assigneeId);
    if (task.date !== undefined) addField('task_date', task.date);
    if (task.completed !== undefined) addField('completed', task.completed);
    fields.push('updated_at = NOW()');
    values.push(id);

    const result = await pool.query(
      `UPDATE daily_tasks SET ${fields.join(', ')} WHERE id = $${values.length}
       RETURNING id, TO_CHAR(task_date, 'YYYY-MM-DD') AS date, title, description,
                 assignee_id AS "assigneeId", completed`,
      values
    );
    if (!result.rowCount) return res.status(404).json({ error: 'No se encontró esa tarea.' });
    const updated = result.rows[0];
    updated.assigneeName = MEMBERS.find((member) => member.id === updated.assigneeId).name;
    const changedMonths = new Set([previousMonth, updated.date.slice(0, 7)]);
    changedMonths.forEach(notifyMonth);
    res.json(updated);
  } catch (error) {
    if (error.message && !error.code) return res.status(400).json({ error: error.message });
    next(error);
  }
});

app.delete('/api/tasks/:id', requireAdmin, async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isSafeInteger(id) || id <= 0) return res.status(400).json({ error: 'Identificador de tarea no válido.' });
    if (DEMO_MODE) {
      const index = demoTasks.findIndex((item) => item.id === id);
      if (index < 0) return res.status(404).json({ error: 'No se encontró esa tarea.' });
      const [removed] = demoTasks.splice(index, 1);
      notifyMonth(removed.date.slice(0, 7));
      return res.json({ ok: true });
    }
    const result = await pool.query("DELETE FROM daily_tasks WHERE id = $1 RETURNING TO_CHAR(task_date, 'YYYY-MM-DD') AS date", [id]);
    if (!result.rowCount) return res.status(404).json({ error: 'No se encontró esa tarea.' });
    notifyMonth(result.rows[0].date.slice(0, 7));
    res.json({ ok: true });
  } catch (error) {
    next(error);
  }
});

app.use('/api', (_req, res) => res.status(404).json({ error: 'Ruta de API no encontrada.' }));

const frontendPath = path.join(__dirname, '..', 'frontend');
app.use(express.static(frontendPath, { extensions: ['html'], maxAge: isProduction ? '1h' : 0 }));
app.get('*', (_req, res) => res.sendFile(path.join(frontendPath, 'index.html')));

app.use((error, _req, res, _next) => {
  console.error(error);
  if (res.headersSent) return;
  res.status(500).json({ error: 'Ocurrió un error interno. Inténtalo nuevamente.' });
});

async function start() {
  try {
    if (DEMO_MODE) {
      demoAdminPasswordHash = await bcrypt.hash(ADMIN_PASSWORD, 12);
      console.log('Modo de demostración activo: no se utiliza ninguna base de datos.');
    } else {
      await initializeDatabase();
    }
    const server = app.listen(PORT, '0.0.0.0', () => {
      console.log(`HOGAR+ EN ORDEN disponible en http://localhost:${PORT}`);
    });
    const shutdown = () => {
      server.close(async () => {
        if (pool) await pool.end();
        process.exit(0);
      });
    };
    process.on('SIGTERM', shutdown);
    process.on('SIGINT', shutdown);
  } catch (error) {
    console.error('No se pudo iniciar la aplicación:', error);
    process.exit(1);
  }
}

start();
