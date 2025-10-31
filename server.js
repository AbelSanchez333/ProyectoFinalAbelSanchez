require('dotenv').config();
const express = require('express');
const path = require('path');
const cors = require('cors');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');
const { body, validationResult } = require('express-validator');
const cookieParser = require('cookie-parser');
const nodemailer = require('nodemailer');
const sql = require('mssql');

const app = express();
app.use(cors());
app.use(express.json());
app.use(cookieParser());
app.use(express.urlencoded({ extended: true }));
app.use(express.static(path.join(__dirname, 'public')));

const PORT = process.env.PORT || 3000;
const JWT_SECRET = process.env.JWT_SECRET || 'dev_secret_change_me';

// SQL Server connection pool
const pool = new sql.ConnectionPool({
  server: process.env.SQL_SERVER || 'localhost',
  database: process.env.SQL_DATABASE || 'EventApp',
  user: process.env.SQL_USER || 'sa',
  password: process.env.SQL_PASSWORD || 'your_password',
  options: {
    encrypt: (process.env.SQL_ENCRYPT || 'false') === 'true',
    trustServerCertificate: (process.env.SQL_TRUST_SERVER_CERTIFICATE || 'true') === 'true'
  }
});

const poolConnect = pool.connect()
  .then(() => console.log('Connected to SQL Server'))
  .catch(err => {
    console.error('SQL Server connection failed:', err);
    process.exit(1);
  });

// Nodemailer transporter
const transporter = nodemailer.createTransport({
  host: process.env.SMTP_HOST,
  port: parseInt(process.env.SMTP_PORT || '587', 10),
  secure: (process.env.SMTP_SECURE || 'false') === 'true',
  auth: {
    user: process.env.SMTP_USER,
    pass: process.env.SMTP_PASS
  }
});

// Auth helpers
function signToken(user) {
  return jwt.sign(
    { userId: user.UserId, role: user.Role, name: user.Name, email: user.Email },
    JWT_SECRET,
    { expiresIn: '8h' }
  );
}

function fmtDate(d){
  try { return new Date(d).toISOString().slice(0,10); } catch { return String(d); }
}

function fmtTime(t){
  if (!t) return 'N/D';
  // si viene como "HH:MM:SS" o "HH:MM" (string)
  if (typeof t === 'string'){
    const m = t.match(/^(\d{1,2}):(\d{2})/);
    if (m) return m[1].padStart(2,'0') + ':' + m[2];
  }
  // si viene como Date u objeto similar
  try {
    const dt = new Date(t);
    if (!isNaN(dt)) return dt.toTimeString().slice(0,5);
  } catch {}
  return String(t);
}

function normalizeTime(t) {
  if (!t) return null;
  const s = String(t).replace(/\s/g, '');      // quita espacios
  if (/^\d{1,2}:\d{2}$/.test(s)) return s + ':00';   // HH:MM -> HH:MM:00
  if (/^\d{1,2}:\d{2}:\d{2}$/.test(s)) return s;     // ya viene con segundos
  return null; // cualquier otra cosa la tratamos como null
}

function auth(req, res, next) {
  const header = req.headers.authorization;
  const token = header && header.startsWith('Bearer ') ? header.slice(7) : null;
  if (!token) return res.status(401).json({ error: 'No token' });
  try {
    const decoded = jwt.verify(token, JWT_SECRET);
    req.user = decoded;
    next();
  } catch (e) {
    return res.status(401).json({ error: 'Invalid token' });
  }
}

function isAdmin(req, res, next) {
  if (req.user?.role !== 'admin') {
    return res.status(403).json({ error: 'Admins only' });
  }
  next();
}

// Bootstrap admin user on startup if not exists
async function ensureAdmin() {
  await poolConnect;
  const adminEmail = process.env.ADMIN_EMAIL;
  const adminPassword = process.env.ADMIN_PASSWORD;
  const adminName = process.env.ADMIN_NAME || 'Super Admin';
  if (!adminEmail || !adminPassword) {
    console.log('ADMIN_EMAIL/ADMIN_PASSWORD not set, skipping admin bootstrap.');
    return;
  }
  const request = pool.request();
  request.input('email', sql.NVarChar(256), adminEmail);
  const existing = await request.query('SELECT TOP 1 * FROM dbo.Users WHERE Email = @email');
  if (existing.recordset.length > 0) {
    console.log('Admin already exists.');
    return;
  }
  const hash = await bcrypt.hash(adminPassword, 10);
  const createReq = pool.request();
  createReq.input('name', sql.NVarChar(100), adminName);
  createReq.input('email', sql.NVarChar(256), adminEmail);
  createReq.input('hash', sql.NVarChar(200), hash);
  createReq.input('role', sql.VarChar(20), 'admin');
  await createReq.query(`
    INSERT INTO dbo.Users (Name, Email, PasswordHash, Role)
    VALUES (@name, @email, @hash, @role);
  `);
  console.log('Admin user created:', adminEmail);
}

ensureAdmin().catch(console.error);

// ===== Auth routes =====

// Public registration (client role only)
app.post('/api/auth/register',
  body('name').isLength({ min: 2 }).trim(),
  body('email').isEmail().normalizeEmail(),
  body('password').isLength({ min: 6 }),
  async (req, res) => {
    await poolConnect;
    const errors = validationResult(req);
    if (!errors.isEmpty()) return res.status(400).json({ errors: errors.array() });

    const { name, email, password } = req.body;
    try {
      const check = await pool.request()
        .input('email', sql.NVarChar(256), email)
        .query('SELECT 1 FROM dbo.Users WHERE Email=@email');
      if (check.recordset.length) return res.status(409).json({ error: 'Email already registered' });

      const hash = await bcrypt.hash(password, 10);
      await pool.request()
        .input('name', sql.NVarChar(100), name)
        .input('email', sql.NVarChar(256), email)
        .input('hash', sql.NVarChar(200), hash)
        .input('role', sql.VarChar(20), 'client')
        .query('INSERT INTO dbo.Users (Name, Email, PasswordHash, Role) VALUES (@name, @email, @hash, @role)');

      res.json({ message: 'Registered. Please log in.' });
    } catch (err) {
      console.error(err);
      res.status(500).json({ error: 'Server error' });
    }
  }
);

// Login
app.post('/api/auth/login',
  body('email').isEmail().normalizeEmail(),
  body('password').isLength({ min: 6 }),
  async (req, res) => {
    await poolConnect;
    const errors = validationResult(req);
    if (!errors.isEmpty()) return res.status(400).json({ errors: errors.array() });

    const { email, password } = req.body;
    try {
      const result = await pool.request()
        .input('email', sql.NVarChar(256), email)
        .query('SELECT TOP 1 * FROM dbo.Users WHERE Email=@email');

      if (!result.recordset.length) return res.status(401).json({ error: 'Invalid credentials' });
      const user = result.recordset[0];
      const ok = await bcrypt.compare(password, user.PasswordHash);
      if (!ok) return res.status(401).json({ error: 'Invalid credentials' });

      const token = signToken(user);
      res.json({ token, role: user.Role, name: user.Name });
    } catch (err) {
      console.error(err);
      res.status(500).json({ error: 'Server error' });
    }
  }
);

// Get current user
app.get('/api/me', auth, async (req, res) => {
  res.json({ userId: req.user.userId, role: req.user.role, name: req.user.name, email: req.user.email });
});

// ===== Events (public + admin) =====

// Public: list events (published only)
app.get('/api/events', async (req, res) => {
  await poolConnect;
  try {
    const result = await pool.request().query(`
      SELECT
        e.EventId,
        e.Title,
        e.Description,
        CONVERT(varchar(10), e.EventDate, 23)      AS EventDate,  -- YYYY-MM-DD
        CONVERT(varchar(5),  e.StartTime, 108)     AS StartTime,  -- HH:MM
        CONVERT(varchar(5),  e.EndTime,   108)     AS EndTime,    -- HH:MM
        e.Location,
        e.IsPublished
      FROM dbo.Events e
      WHERE e.IsPublished = 1
      ORDER BY e.EventDate ASC, e.StartTime ASC;
    `);
    res.json(result.recordset);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Server error' });
  }
});

// Admin: list all events
app.get('/api/admin/events', auth, isAdmin, async (req, res) => {
  await poolConnect;
  try {
    const result = await pool.request().query(`
      SELECT
        e.EventId,
        e.Title,
        e.Description,
        CONVERT(varchar(10), e.EventDate, 23)  AS EventDate,
        CONVERT(varchar(5),  e.StartTime, 108) AS StartTime,
        CONVERT(varchar(5),  e.EndTime,   108) AS EndTime,
        e.Location,
        e.IsPublished,
        e.CreatedAt
      FROM dbo.Events e
      ORDER BY e.EventDate DESC, e.CreatedAt DESC;
    `);
    res.json(result.recordset);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Server error' });
  }
});

// Admin: create event
app.post('/api/admin/events', auth, isAdmin,
  body('title').isLength({ min: 3 }),
  body('eventDate').isISO8601().toDate(),
  body('location').isLength({ min: 2 }),
  async (req, res) => {
    await poolConnect;
    const errors = validationResult(req);
    if (!errors.isEmpty()) return res.status(400).json({ errors: errors.array() });

    const { title, description, eventDate, startTime, endTime, location, isPublished = true } = req.body;
    try {
      await pool.request()
        .input('title', sql.NVarChar(200), title)
        .input('description', sql.NVarChar(sql.MAX), description || null)
        .input('eventDate', sql.Date, new Date(eventDate))
        .input('startTime', sql.VarChar(8), normalizeTime(startTime)) // 'HH:MM:SS' o null
	.input('endTime',   sql.VarChar(8), normalizeTime(endTime))
        .input('location', sql.NVarChar(200), location)
        .input('isPublished', sql.Bit, isPublished ? 1 : 0)
        .input('createdBy', sql.Int, req.user.userId)
        .query(`INSERT INTO dbo.Events
    	(Title, Description, EventDate, StartTime, EndTime, Location, IsPublished, CreatedByUserId)
  	VALUES
    	(@title, @description, @eventDate,
     	CAST(@startTime AS time), CAST(@endTime AS time),
     	@location, @isPublished, @createdBy);`);
      res.json({ message: 'Event created' });
    } catch (err) {
      console.error(err);
      res.status(500).json({ error: 'Server error' });
    }
  }
);

// Admin: update event
app.put('/api/admin/events/:id', auth, isAdmin, async (req, res) => {
  await poolConnect;
  const id = parseInt(req.params.id, 10);
  const { title, description, eventDate, startTime, endTime, location, isPublished } = req.body;
  try {
    await pool.request()
      .input('id', sql.Int, id)
      .input('title', sql.NVarChar(200), title || null)
      .input('description', sql.NVarChar(sql.MAX), description || null)
      .input('eventDate', sql.Date, eventDate ? new Date(eventDate) : null)
      .input('startTime', sql.VarChar(8), normalizeTime(startTime)) // 'HH:MM:SS' o null
      .input('endTime',   sql.VarChar(8), normalizeTime(endTime))
      .input('location', sql.NVarChar(200), location || null)
      .input('isPublished', sql.Bit, typeof isPublished === 'boolean' ? (isPublished ? 1 : 0) : null)
      .query(`
  	UPDATE dbo.Events
  	SET
   	 Title       = COALESCE(@title, Title),
  	  Description = COALESCE(@description, Description),
 	   EventDate   = COALESCE(@eventDate, EventDate),
  	  StartTime   = COALESCE(CAST(@startTime AS time), StartTime),
  	  EndTime     = COALESCE(CAST(@endTime   AS time), EndTime),
  	  Location    = COALESCE(@location, Location),
  	  IsPublished = COALESCE(@isPublished, IsPublished)
 	 WHERE EventId = @id;
	`);
    res.json({ message: 'Event updated' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Server error' });
  }
});

// Admin: delete event
app.delete('/api/admin/events/:id', auth, isAdmin, async (req, res) => {
  await poolConnect;
  const id = parseInt(req.params.id, 10);
  try {
    await pool.request().input('id', sql.Int, id).query('DELETE FROM dbo.Subscriptions WHERE EventId=@id; DELETE FROM dbo.Events WHERE EventId=@id;');
    res.json({ message: 'Event deleted' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Server error' });
  }
});

// ===== Subscriptions =====
app.post('/api/events/:id/subscribe', auth, async (req, res) => {
  await poolConnect;
  const eventId = parseInt(req.params.id, 10);
  const userId  = req.user.userId;

  try {
    // Inserta la suscripción (única por (EventId, UserId))
    await pool.request()
      .input('eventId', sql.Int, eventId)
      .input('userId',  sql.Int, userId)
      .query(`
        INSERT INTO dbo.Subscriptions (EventId, UserId)
        VALUES (@eventId, @userId);
      `);

    // Cargar evento publicado
    const eventRes = await pool.request()
      .input('id', sql.Int, eventId)
      .query(`
        SELECT TOP 1
          EventId,
          Title,
          Description,
          CONVERT(varchar(10), EventDate, 23)  AS EventDate,
          CONVERT(varchar(5),  StartTime, 108) AS StartTime,
          CONVERT(varchar(5),  EndTime,   108) AS EndTime,
          Location
        FROM dbo.Events
        WHERE EventId = @id AND IsPublished = 1;
      `);

    if (!eventRes.recordset.length) {
      return res.status(404).json({ error: 'Event not found or not published' });
    }

    // Cargar usuario
    const userRes = await pool.request()
      .input('id', sql.Int, userId)
      .query('SELECT TOP 1 UserId, Name, Email FROM dbo.Users WHERE UserId=@id');

    const user = userRes.recordset[0];
    const evt  = eventRes.recordset[0];

    // Formateo fecha/hora
    const dStr     = evt.EventDate;      // 'YYYY-MM-DD'
    const startStr = evt.StartTime || 'N/D';
    const endStr   = evt.EndTime   || 'N/D';
    const hora     = startStr !== 'N/D'
      ? (endStr !== 'N/D' ? `${startStr} - ${endStr}` : startStr)
      : 'N/D';


    // Enviar correo
    await transporter.sendMail({
      from: process.env.FROM_EMAIL,
      to: user.Email,
      subject: `Confirmación de inscripción: ${evt.Title}`,
      html: `
        <h2>¡Inscripción confirmada!</h2>
        <p>Hola ${user.Name}, te has inscrito al evento <strong>${evt.Title}</strong>.</p>
        <ul>
          <li><strong>Fecha:</strong> ${dStr}</li>
          <li><strong>Hora:</strong> ${hora}</li>
          <li><strong>Ubicación:</strong> ${evt.Location}</li>
        </ul>
        <p>${evt.Description || ''}</p>
        <p>¡Gracias por participar!</p>
      `
    });

    return res.json({ message: 'Subscribed and email sent' });
  } catch (err) {
    // Manejar duplicado (ya suscrito)
    const n = err?.originalError?.info?.number;
    if (n === 2627 || n === 2601) {
      return res.status(409).json({ error: 'Already subscribed' });
    }
    console.error(err);
    return res.status(500).json({ error: 'Server error' });
  }
});

// Get my subscriptions (cliente autenticado)
app.get('/api/my/subscriptions', auth, async (req, res) => {
  await poolConnect;
  try {
    const result = await pool.request()
      .input('userId', sql.Int, req.user.userId)
      .query(`
        SELECT 
          s.SubscriptionId,
          e.EventId,
          e.Title,
          CONVERT(varchar(10), e.EventDate, 23)  AS EventDate,
          CONVERT(varchar(5),  e.StartTime, 108) AS StartTime,
          CONVERT(varchar(5),  e.EndTime,   108) AS EndTime,
          e.Location,
          s.SubscribedAt
        FROM dbo.Subscriptions s
        JOIN dbo.Events e ON e.EventId = s.EventId
        WHERE s.UserId = @userId
        ORDER BY s.SubscribedAt DESC;
      `);
    res.json(result.recordset);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Server error' });
  }
});
app.listen(PORT, () => console.log(`Server listening on http://localhost:${PORT}`));
