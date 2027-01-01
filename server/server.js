
require('dotenv').config();
const express = require('express');
const helmet = require('helmet');
const cors = require('cors');
const rateLimit = require('express-rate-limit');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const multer = require('multer');
const { Pool } = require('pg');
const crypto = require('crypto');
const nodemailer = require('nodemailer');
const fs = require('fs');
const path = require('path');
const {
  S3Client,
  PutObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  DeleteObjectCommand
} = require('@aws-sdk/client-s3');

const required = ['DATABASE_URL', 'JWT_SECRET', 'ADMIN_BOOTSTRAP_KEY'];
for (const key of required) if (!process.env[key]) throw new Error(`Missing required environment variable: ${key}`);
if (process.env.JWT_SECRET.length < 32) throw new Error('JWT_SECRET must be at least 32 characters');

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.DATABASE_URL.includes('localhost')
    ? false
    : { rejectUnauthorized: false }
});

// Private Supabase Storage connection (S3-compatible).
const storageEnv = [
  'SUPABASE_S3_ACCESS_KEY_ID',
  'SUPABASE_S3_SECRET_ACCESS_KEY',
  'SUPABASE_S3_ENDPOINT',
  'SUPABASE_S3_REGION',
  'SUPABASE_S3_BUCKET'
];

const missingStorageEnv = storageEnv.filter(key => !process.env[key]);
if (missingStorageEnv.length) {
  throw new Error(
    `Missing Supabase Storage environment variables: ${missingStorageEnv.join(', ')}`
  );
}

const s3 = new S3Client({
  region: process.env.SUPABASE_S3_REGION,
  endpoint: process.env.SUPABASE_S3_ENDPOINT,
  forcePathStyle: true,
  credentials: {
    accessKeyId: process.env.SUPABASE_S3_ACCESS_KEY_ID,
    secretAccessKey: process.env.SUPABASE_S3_SECRET_ACCESS_KEY
  }
});

const storageBucket = process.env.SUPABASE_S3_BUCKET;

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);
app.use(helmet());

const origins = (process.env.CORS_ORIGINS || '').split(',').map(x => x.trim()).filter(Boolean);
app.use(cors({
  origin: origins.length ? origins : ['https://appassets.androidplatform.net'],
  methods: ['GET','POST','PUT','PATCH','DELETE'],
  allowedHeaders: ['Content-Type','Authorization'],
  exposedHeaders: ['X-Auth-Session-Token']
}));

app.use(express.json({ limit: '2mb' }));
app.use('/api/', rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 180,
  standardHeaders: 'draft-7',
  legacyHeaders: false
}));

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 12,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'تعداد تلاش‌ها زیاد است؛ کمی بعد دوباره تلاش کنید.' }
});

const aiLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 10,
  standardHeaders: 'draft-7',
  legacyHeaders: false
});

async function initDb() {
  await pool.query(`CREATE TABLE IF NOT EXISTS users (
    id BIGSERIAL PRIMARY KEY,
    email TEXT UNIQUE,
    password_hash TEXT,
    phone TEXT,
    email_verified BOOLEAN NOT NULL DEFAULT FALSE,
    phone_verified BOOLEAN NOT NULL DEFAULT FALSE,
    display_name TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'user' CHECK (role IN ('user','admin')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    disabled BOOLEAN NOT NULL DEFAULT FALSE
  )`);

  await pool.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS username TEXT`);
  await pool.query(`CREATE UNIQUE INDEX IF NOT EXISTS users_username_unique ON users(LOWER(username)) WHERE username IS NOT NULL`);
  await pool.query(`ALTER TABLE users ALTER COLUMN email DROP NOT NULL`);
  await pool.query(`ALTER TABLE users ALTER COLUMN password_hash DROP NOT NULL`);
  await pool.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS phone TEXT`);
  await pool.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS email_verified BOOLEAN NOT NULL DEFAULT FALSE`);
  await pool.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS phone_verified BOOLEAN NOT NULL DEFAULT FALSE`);
  await pool.query(`CREATE UNIQUE INDEX IF NOT EXISTS users_phone_unique ON users(phone) WHERE phone IS NOT NULL`);

  await pool.query(`CREATE TABLE IF NOT EXISTS auth_otps (
    id BIGSERIAL PRIMARY KEY,
    email TEXT,
    code_hash TEXT NOT NULL,
    expires_at TIMESTAMPTZ NOT NULL,
    attempts INTEGER NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`);

  await pool.query(`ALTER TABLE users
    ADD COLUMN IF NOT EXISTS legacy_sessions_migrated BOOLEAN NOT NULL DEFAULT FALSE`);

  await pool.query(`CREATE TABLE IF NOT EXISTS auth_sessions (
    id BIGSERIAL PRIMARY KEY,
    user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    token_hash TEXT NOT NULL UNIQUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    revoked_at TIMESTAMPTZ
  )`);
  await pool.query(`CREATE INDEX IF NOT EXISTS auth_sessions_user_active_idx
    ON auth_sessions(user_id) WHERE revoked_at IS NULL`);

  await pool.query(`CREATE TABLE IF NOT EXISTS auth_otp_sessions (
    id BIGSERIAL PRIMARY KEY,
    channel TEXT NOT NULL CHECK (channel IN ('email','sms')),
    identity TEXT NOT NULL,
    purpose TEXT NOT NULL CHECK (purpose IN ('register','login','reset')),
    code_hash TEXT,
    expires_at TIMESTAMPTZ NOT NULL,
    attempts INTEGER NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE(channel, identity, purpose)
  )`);

  await pool.query(`CREATE TABLE IF NOT EXISTS app_settings (
    key TEXT PRIMARY KEY,
    value JSONB NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_by BIGINT REFERENCES users(id)
  )`);

  await pool.query(`CREATE TABLE IF NOT EXISTS password_reset_tokens (
    token_id UUID PRIMARY KEY,
    user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    expires_at TIMESTAMPTZ NOT NULL,
    used_at TIMESTAMPTZ
  )`);

  await pool.query(`CREATE TABLE IF NOT EXISTS user_state (
    user_id BIGINT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    state JSONB NOT NULL DEFAULT '{}'::jsonb,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`);

  await pool.query(`CREATE TABLE IF NOT EXISTS content (
    id UUID PRIMARY KEY,
    original_name TEXT NOT NULL,
    stored_name TEXT NOT NULL,
    mime_type TEXT NOT NULL,
    size_bytes BIGINT NOT NULL,
    uploaded_by BIGINT REFERENCES users(id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`);
}


async function migrateContentSchema() {
  await pool.query('ALTER TABLE content ALTER COLUMN stored_name DROP NOT NULL');
  await pool.query('ALTER TABLE content ADD COLUMN IF NOT EXISTS title TEXT');
  await pool.query('ALTER TABLE content ADD COLUMN IF NOT EXISTS description TEXT');
  await pool.query("ALTER TABLE content ADD COLUMN IF NOT EXISTS category TEXT NOT NULL DEFAULT 'general'");
  await pool.query('ALTER TABLE content ADD COLUMN IF NOT EXISTS published BOOLEAN NOT NULL DEFAULT FALSE');
  await pool.query('ALTER TABLE content ADD COLUMN IF NOT EXISTS body_text TEXT');
  await pool.query('ALTER TABLE content ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()');
  await pool.query("UPDATE content SET title=COALESCE(title,original_name), category=COALESCE(category,'general')");
}


async function migrateBookLibrarySchema() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS book_chapters (
      id UUID PRIMARY KEY,
      book_id TEXT NOT NULL,
      chapter_number INTEGER NOT NULL CHECK (chapter_number BETWEEN 0 AND 1000),
      title TEXT NOT NULL,
      body_text TEXT NOT NULL DEFAULT '',
      published BOOLEAN NOT NULL DEFAULT FALSE,
      updated_by BIGINT REFERENCES users(id),
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE(book_id, chapter_number)
    )
  `);
  await pool.query('CREATE INDEX IF NOT EXISTS book_chapters_public_idx ON book_chapters(book_id, published, chapter_number)');
}

async function migrateSupportSchema() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS support_threads (
      id BIGSERIAL PRIMARY KEY,
      user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      subject TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'waiting_admin'
        CHECK (status IN ('waiting_admin','waiting_user','closed')),
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS support_messages (
      id BIGSERIAL PRIMARY KEY,
      thread_id BIGINT NOT NULL REFERENCES support_threads(id) ON DELETE CASCADE,
      sender_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      sender_role TEXT NOT NULL CHECK (sender_role IN ('user','admin')),
      message TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);

  await pool.query(`
    CREATE INDEX IF NOT EXISTS support_threads_user_updated_idx
    ON support_threads(user_id, updated_at DESC)
  `);

  await pool.query(`
    CREATE INDEX IF NOT EXISTS support_messages_thread_created_idx
    ON support_messages(thread_id, created_at)
  `);
}


async function migrateAbundanceGameSchema() {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    // Each attempt is retained as history; only one attempt may be active per user.
    await client.query(`
      CREATE TABLE IF NOT EXISTS abundance_game_sessions (
        id BIGSERIAL PRIMARY KEY,
        user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        status TEXT NOT NULL DEFAULT 'active'
          CHECK (status IN ('active','completed','failed')),
        duration_days INTEGER NOT NULL
          CHECK (duration_days IN (30,60,90,100)),
        base_amount NUMERIC(30,0) NOT NULL CHECK (base_amount > 0),
        currency TEXT NOT NULL DEFAULT 'IRT'
          CHECK (currency = 'IRT'),
        timezone TEXT NOT NULL DEFAULT 'Asia/Tehran'
          CHECK (timezone = 'Asia/Tehran'),
        current_day INTEGER NOT NULL DEFAULT 1
          CHECK (current_day BETWEEN 1 AND duration_days),
        started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        started_local_date DATE NOT NULL,
        last_settled_local_date DATE,
        failed_at TIMESTAMPTZ,
        completed_at TIMESTAMPTZ,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `);

    // Allow user-cancelled sessions and retain their history.
await client.query(`
  ALTER TABLE abundance_game_sessions
  DROP CONSTRAINT IF EXISTS abundance_game_sessions_status_check
`);
await client.query(`
  ALTER TABLE abundance_game_sessions
  ADD CONSTRAINT abundance_game_sessions_status_check
  CHECK (status IN ('active','completed','failed','cancelled'))
`);
await client.query(`
  ALTER TABLE abundance_game_sessions
  ADD COLUMN IF NOT EXISTS cancelled_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS cancelled_day INTEGER
`);
await client.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS abundance_one_active_session_per_user
      ON abundance_game_sessions(user_id)
      WHERE status = 'active'
    `);
    await client.query(`
      CREATE INDEX IF NOT EXISTS abundance_sessions_user_history_idx
      ON abundance_game_sessions(user_id, created_at DESC)
    `);

    // One immutable daily allocation per game day. Amounts are integer minor units
    // in the selected app currency (Toman for IRT), never carried to another day.
    await client.query(`
      CREATE TABLE IF NOT EXISTS abundance_game_days (
        id BIGSERIAL PRIMARY KEY,
        session_id BIGINT NOT NULL
          REFERENCES abundance_game_sessions(id) ON DELETE CASCADE,
        day_number INTEGER NOT NULL CHECK (day_number BETWEEN 1 AND 100),
        local_date DATE NOT NULL,
        allocated_amount NUMERIC(30,0) NOT NULL CHECK (allocated_amount > 0),
        spent_amount NUMERIC(30,0) NOT NULL DEFAULT 0
          CHECK (spent_amount >= 0 AND spent_amount <= allocated_amount),
        status TEXT NOT NULL DEFAULT 'open'
          CHECK (status IN ('open','completed','failed')),
        credited_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        settled_at TIMESTAMPTZ,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        UNIQUE(session_id, day_number),
        UNIQUE(session_id, local_date)
      )
    `);
    await client.query(`
      CREATE INDEX IF NOT EXISTS abundance_days_session_date_idx
      ON abundance_game_days(session_id, local_date)
    `);

    // Idempotent ledger entries make retries safe and preserve an audit trail.
    await client.query(`
      CREATE TABLE IF NOT EXISTS abundance_game_ledger (
        id BIGSERIAL PRIMARY KEY,
        user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        session_id BIGINT NOT NULL
          REFERENCES abundance_game_sessions(id) ON DELETE CASCADE,
        day_id BIGINT NOT NULL
          REFERENCES abundance_game_days(id) ON DELETE CASCADE,
        entry_type TEXT NOT NULL CHECK (entry_type IN ('daily_credit','spend')),
        amount NUMERIC(30,0) NOT NULL CHECK (amount > 0),
        idempotency_key TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        UNIQUE(session_id, idempotency_key)
      )
    `);
    await client.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS abundance_one_credit_per_day
      ON abundance_game_ledger(day_id)
      WHERE entry_type = 'daily_credit'
    `);
    await client.query(`
      CREATE INDEX IF NOT EXISTS abundance_ledger_user_history_idx
      ON abundance_game_ledger(user_id, created_at DESC)
    `);
    await client.query(`
      CREATE INDEX IF NOT EXISTS abundance_ledger_day_idx
      ON abundance_game_ledger(day_id, created_at)
    `);

    await client.query('CREATE TABLE IF NOT EXISTS abundance_wallet_credits (id BIGSERIAL PRIMARY KEY,user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,session_id BIGINT NOT NULL REFERENCES abundance_game_sessions(id) ON DELETE CASCADE,day_id BIGINT NOT NULL REFERENCES abundance_game_days(id) ON DELETE CASCADE,day_number INTEGER NOT NULL CHECK (day_number BETWEEN 1 AND 100),amount NUMERIC(30,0) NOT NULL CHECK (amount > 0),local_date DATE NOT NULL,created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),UNIQUE(session_id,day_number))');
    await client.query('CREATE INDEX IF NOT EXISTS abundance_wallet_credits_user_idx ON abundance_wallet_credits(user_id,created_at DESC)');
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

async function migrateAiSchema() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS ai_conversations (
      id BIGSERIAL PRIMARY KEY,
      user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      title TEXT NOT NULL DEFAULT 'گفت‌وگوی جدید',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS ai_messages (
      id BIGSERIAL PRIMARY KEY,
      conversation_id BIGINT NOT NULL
        REFERENCES ai_conversations(id) ON DELETE CASCADE,
      sender_role TEXT NOT NULL CHECK (sender_role IN ('user','assistant')),
      message TEXT NOT NULL,
      sources JSONB NOT NULL DEFAULT '[]'::jsonb,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);

  await pool.query(`
    CREATE INDEX IF NOT EXISTS ai_conversations_user_updated_idx
    ON ai_conversations(user_id, updated_at DESC)
  `);

  await pool.query(`
    CREATE INDEX IF NOT EXISTS ai_messages_conversation_created_idx
    ON ai_messages(conversation_id, created_at)
  `);
}

function hashSessionToken(token) {
  return crypto.createHash('sha256').update(String(token)).digest('hex');
}

async function createSession(user) {
  const token = crypto.randomBytes(32).toString('base64url');
  await pool.query(
    'UPDATE users SET legacy_sessions_migrated=TRUE WHERE id=$1',
    [user.id]
  );
  await pool.query(
    'INSERT INTO auth_sessions(user_id,token_hash) VALUES($1,$2)',
    [user.id, hashSessionToken(token)]
  );
  return token;
}

async function requireAuth(req, res, next) {
  try {
    const h = req.headers.authorization || '';
    if (!h.startsWith('Bearer ')) {
      return res.status(401).json({ error: 'ابتدا وارد حساب شوید.' });
    }

    const token = h.slice(7).trim();
    if (!token || token.length > 256) {
      return res.status(401).json({ error: 'نشست نامعتبر است.' });
    }

    let r = await pool.query(
      `SELECT u.id,u.email,u.username,u.display_name,u.role,u.disabled,
              s.id AS session_id
       FROM auth_sessions s
       JOIN users u ON u.id=s.user_id
       WHERE s.token_hash=$1 AND s.revoked_at IS NULL AND u.disabled=FALSE`,
      [hashSessionToken(token)]
    );

    // One-time seamless upgrade for still-valid 7-day JWTs from the previous app.
    if (!r.rowCount && token.split('.').length === 3) {
      let legacy;
      try {
        legacy = jwt.verify(token, process.env.JWT_SECRET, { issuer: 'donyae-faravani' });
      } catch (_) {
        return res.status(401).json({ error: 'نشست نامعتبر یا منقضی شده است.' });
      }
      const userResult = await pool.query(
        `UPDATE users
         SET legacy_sessions_migrated=TRUE
         WHERE id=$1 AND disabled=FALSE AND legacy_sessions_migrated=FALSE
         RETURNING id,email,username,display_name,role,disabled`,
        [legacy.sub]
      );
      if (!userResult.rowCount) {
        return res.status(401).json({ error: 'نشست قدیمی قبلاً جایگزین شده است؛ لطفاً دوباره وارد شوید.' });
      }
      const replacementToken = await createSession(userResult.rows[0]);
      const sessionResult = await pool.query(
        'SELECT id FROM auth_sessions WHERE token_hash=$1',
        [hashSessionToken(replacementToken)]
      );
      res.set('X-Auth-Session-Token', replacementToken);
      r = { rows: [{ ...userResult.rows[0], session_id: sessionResult.rows[0].id }], rowCount: 1 };
    }

    if (!r.rowCount) {
      return res.status(401).json({ error: 'نشست نامعتبر یا لغو شده است.' });
    }

    req.user = r.rows[0];
    req.authSessionId = r.rows[0].session_id;
    pool.query('UPDATE auth_sessions SET last_seen_at=NOW() WHERE id=$1', [req.authSessionId])
      .catch(() => {});
    return next();
  } catch (e) {
    console.error('Auth session validation:', e);
    return res.status(503).json({ error: 'فعلاً امکان بررسی نشست وجود ندارد؛ اتصال اینترنت را بررسی کنید.' });
  }
}

function requireAdmin(req, res, next) {
  if (!req.user || req.user.role !== 'admin') {
    return res.status(403).json({ error: 'دسترسی مدیر لازم است.' });
  }
  next();
}

function cleanEmail(v) {
  return String(v || '').trim().toLowerCase();
}

function validPassword(v) {
  return typeof v === 'string' && v.length >= 8 && v.length <= 128;
}

app.get('/api/auth/me', requireAuth, (req, res) => {
  res.json({
    data: {
      id: req.user.id,
      email: req.user.email,
      username: req.user.username,
      display_name: req.user.display_name,
      role: req.user.role
    }
  });
});

app.post('/api/auth/logout', requireAuth, async (req, res) => {
  try {
    await pool.query(
      'UPDATE auth_sessions SET revoked_at=NOW() WHERE id=$1 AND revoked_at IS NULL',
      [req.authSessionId]
    );
    return res.json({ ok: true });
  } catch (e) {
    console.error('Manual logout:', e);
    return res.status(500).json({ error: 'خروج از حساب انجام نشد.' });
  }
});

app.get('/health', (req, res) => {
  res.json({ status: 'ok', service: 'donyae-faravani-api' });
});

app.post('/api/auth/register', authLimiter, async (req, res) => {
  try {
    const email = cleanEmail(req.body.email);
    const password = req.body.password;

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !validPassword(password)) {
      return res.status(400).json({ error: 'ایمیل معتبر و رمز ۸ تا ۱۲۸ نویسه‌ای لازم است.' });
    }

    const name = String(req.body.name || email.split('@')[0]).trim().slice(0, 60) || 'کاربر';
    const hash = await bcrypt.hash(password, 12);

    const r = await pool.query(
      'INSERT INTO users(email,password_hash,display_name) VALUES($1,$2,$3) RETURNING id,email,display_name,role',
      [email, hash, name]
    );

    const u = r.rows[0];

    res.status(201).json({
      data: {
        token: await createSession(u),
        id: u.id,
        name: u.display_name,
        display_name: u.display_name,
        role: u.role,
        email: u.email || '',
        phone: u.phone || '',
        username: u.username || ''
      }
    });

  } catch (e) {
    if (e.code === '23505') {
      return res.status(409).json({ error: 'این ایمیل قبلاً ثبت شده است.' });
    }

    console.error(e);
    res.status(500).json({ error: 'ثبت‌نام انجام نشد.' });
  }
});

app.post('/api/auth/login', authLimiter, async (req, res) => {
  try {
    const identity = String(req.body.username || req.body.email || '').trim().toLowerCase();
    const r = await pool.query("SELECT * FROM users WHERE LOWER(COALESCE(username,''))=$1 OR LOWER(COALESCE(email,''))=$1 LIMIT 1", [identity]);

    const u = r.rows[0];

    if (!u || u.disabled || !u.password_hash || !(await bcrypt.compare(String(req.body.password || ''), u.password_hash))) {
      return res.status(401).json({ error: 'ایمیل یا رمز عبور اشتباه است.' });
    }

    res.json({
      data: {
        token: await createSession(u),
        id: u.id,
        name: u.display_name,
        display_name: u.display_name,
        role: u.role,
        email: u.email || '',
        phone: u.phone || '',
        username: u.username || ''
      }
    });

  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'ورود انجام نشد.' });
  }
});

// Complete first-time account setup after email OTP verification.
app.post('/api/auth/set-password', authLimiter, requireAuth, async (req, res) => {
  try {
    const username = String(req.body.username || '').trim().toLowerCase();
    const password = req.body.password;
    if (!/^[a-z0-9_\.]{3,32}$/.test(username) || !validPassword(password)) {
      return res.status(400).json({ error: 'نام کاربری باید ۳ تا ۳۲ نویسه انگلیسی و رمز حداقل ۸ نویسه باشد.' });
    }
    const current = await pool.query('SELECT password_hash FROM users WHERE id=$1', [req.user.id]);
    if (!current.rowCount) return res.status(404).json({ error: 'حساب پیدا نشد.' });
    if (current.rows[0].password_hash) {
      return res.status(409).json({ error: 'برای این حساب قبلاً رمز عبور تعیین شده است؛ از بخش ورود استفاده کنید.' });
    }
    const hash = await bcrypt.hash(password, 12);
    const updated = await pool.query(
      'UPDATE users SET username=$1,password_hash=$2 WHERE id=$3 RETURNING id,email,phone,username,display_name,role',
      [username, hash, req.user.id]
    );
    const u = updated.rows[0];
    return res.json({ data: {
      token: await createSession(u), id: u.id, role: u.role,
      name: u.display_name, display_name: u.display_name,
      username: u.username || '', email: u.email || '',
      phone: u.phone || ''
    } });
  } catch (e) {
    if (e.code === '23505') return res.status(409).json({ error: 'این نام کاربری قبلاً انتخاب شده است.' });
    console.error('Set password:', e);
    return res.status(500).json({ error: 'ذخیره نام کاربری و رمز عبور انجام نشد.' });
  }
});

// Passwordless OTP: email via SMTP; SMS via Twilio Verify.

function otpHash(code) {
  return crypto.createHmac('sha256', process.env.JWT_SECRET)
    .update(String(code))
    .digest('hex');
}

function mailer() {
  if (!process.env.SMTP_HOST || !process.env.SMTP_USER || !process.env.SMTP_PASS) {
    return null;
  }

  return nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port: Number(process.env.SMTP_PORT || 587),
    secure: String(process.env.SMTP_SECURE || 'false') === 'true',
    auth: {
      user: process.env.SMTP_USER,
      pass: process.env.SMTP_PASS
    }
  });
}


async function sendEmailOtp(email, code) {
  const url = process.env.MAIL_API_URL;
  const secret = process.env.MAIL_API_SECRET;

  if (url && secret) {
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ secret, email, code })
    });

    const raw = await response.text();
    let result;
    try {
      result = JSON.parse(raw);
    } catch {
      throw new Error('Invalid response from Gmail Apps Script');
    }

    if (!response.ok || !result.ok) {
      throw new Error(result.error || 'Gmail email sending failed');
    }
    return;
  }

  const transport = mailer();
  if (!transport) throw new Error('Email service is not configured');

  await transport.sendMail({
    from: process.env.SMTP_FROM || process.env.SMTP_USER,
    to: email,
    subject: 'کد تأیید دنیای فراوانی',
    text: `کد ورود شما: ${code}\nاین کد فقط تا ۳ دقیقه معتبر است.`
  });
}

async function sendSmsOtp(phone) {
  const {
    TWILIO_ACCOUNT_SID: sid,
    TWILIO_AUTH_TOKEN: token,
    TWILIO_VERIFY_SERVICE_SID: service
  } = process.env;

  if (!sid || !token || !service) {
    throw new Error('SMS_PROVIDER_ERROR: تنظیمات Twilio ناقص است؛ هر سه متغیر TWILIO_ACCOUNT_SID، TWILIO_AUTH_TOKEN و TWILIO_VERIFY_SERVICE_SID باید در Render ثبت شوند.');
  }

  const auth = Buffer.from(`${sid}:${token}`).toString('base64');
  const body = new URLSearchParams({ To: phone, Channel: 'sms' });

  const r = await fetch(
    `https://verify.twilio.com/v2/Services/${service}/Verifications`,
    {
      method: 'POST',
      headers: {
        Authorization: `Basic ${auth}`,
        'Content-Type': 'application/x-www-form-urlencoded'
      },
      body
    }
  );

  const raw = await r.text();
  let payload = {};
  try { payload = raw ? JSON.parse(raw) : {}; } catch { payload = {}; }
  if (!r.ok) {
    const code = payload.code ? ` (${payload.code})` : '';
    const detail = payload.message || payload.detail || `HTTP ${r.status}`;
    console.error('Twilio Verify request failed:', r.status, payload.code || '', detail);
    throw new Error(`SMS_PROVIDER_ERROR${code}: ${detail}`);
  }
  if (payload.status && !['pending', 'approved'].includes(payload.status)) {
    throw new Error(`SMS_PROVIDER_ERROR: unexpected verification status ${payload.status}`);
  }
}

async function checkSmsOtp(phone, code) {
  const {
    TWILIO_ACCOUNT_SID: sid,
    TWILIO_AUTH_TOKEN: token,
    TWILIO_VERIFY_SERVICE_SID: service
  } = process.env;

  const auth = Buffer.from(`${sid}:${token}`).toString('base64');
  const body = new URLSearchParams({ To: phone, Code: code });

  const r = await fetch(
    `https://verify.twilio.com/v2/Services/${service}/VerificationCheck`,
    {
      method: 'POST',
      headers: {
        Authorization: `Basic ${auth}`,
        'Content-Type': 'application/x-www-form-urlencoded'
      },
      body
    }
  );

  if (!r.ok) return false;

  const j = await r.json();
  return j.status === 'approved';
}

app.post('/api/auth/request-otp', authLimiter, async (req, res) => {
  try {
    const channel = String(req.body.channel || 'email');
    const mode = String(req.body.mode || 'register');
    const purpose = mode === 'login' ? 'login' : 'register';
    let identity;

    if (channel === 'email') {
      identity = cleanEmail(req.body.email);
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(identity)) {
        return res.status(400).json({ error: 'ایمیل معتبر وارد کنید.' });
      }
      if (purpose === 'login') {
        const account = await pool.query(
          'SELECT id,disabled FROM users WHERE email=$1 LIMIT 1', [identity]
        );
        if (!account.rowCount || account.rows[0].disabled) {
          return res.status(404).json({ error: 'حساب فعالی با این ایمیل پیدا نشد.' });
        }
      }
    } else if (channel === 'sms') {
      identity = String(req.body.phone || '').trim();
      if (!/^\+[1-9]\d{7,14}$/.test(identity)) {
        return res.status(400).json({ error: 'شماره را با پیش‌شماره کشور و قالب +98912... وارد کنید.' });
      }
      if (purpose === 'login') {
        const account = await pool.query(
          'SELECT id,disabled FROM users WHERE phone=$1 LIMIT 1', [identity]
        );
        if (!account.rowCount || account.rows[0].disabled) {
          return res.status(404).json({ error: 'حساب فعالی با این شماره پیدا نشد.' });
        }
      }
    } else {
      return res.status(400).json({ error: 'روش ارسال نامعتبر است.' });
    }

    const active = await pool.query(
      `SELECT GREATEST(1, CEIL(EXTRACT(EPOCH FROM (expires_at-NOW()))))::int AS remaining
       FROM auth_otp_sessions
       WHERE channel=$1 AND identity=$2 AND purpose=$3 AND expires_at>NOW()
       LIMIT 1`,
      [channel, identity, purpose]
    );

    if (active.rowCount) {
      return res.status(429).json({
        error: 'کد قبلی هنوز معتبر است؛ پس از پایان زمان می‌توانید دوباره درخواست دهید.',
        expiresIn: active.rows[0].remaining
      });
    }

    await pool.query(
      'DELETE FROM auth_otp_sessions WHERE channel=$1 AND identity=$2 AND purpose=$3',
      [channel, identity, purpose]
    );

    let codeHash = null;
    if (channel === 'email') {
      const code = String(crypto.randomInt(100000, 1000000));
      await sendEmailOtp(identity, code);
      codeHash = otpHash(code);
    } else {
      await sendSmsOtp(identity);
    }

    await pool.query(
      `INSERT INTO auth_otp_sessions(channel,identity,purpose,code_hash,expires_at)
       VALUES($1,$2,$3,$4,NOW()+INTERVAL '180 seconds')
       ON CONFLICT(channel,identity,purpose)
       DO UPDATE SET code_hash=EXCLUDED.code_hash,
                     expires_at=EXCLUDED.expires_at,
                     attempts=0,
                     created_at=NOW()`,
      [channel, identity, purpose, codeHash]
    );

    return res.json({
      message: channel === 'sms' ? 'کد پیامکی ارسال شد.' : 'کد تأیید به ایمیل شما ارسال شد.',
      expiresIn: 180
    });
  } catch (e) {
    console.error('OTP request:', e.message);
    return res.status(503).json({
      error: e.message && e.message.startsWith('SMS_PROVIDER_ERROR')
        ? e.message
        : 'ارسال کد ممکن نشد؛ تنظیمات سرویس ایمیل یا پیامک سرور را بررسی کنید.'
    });
  }
});

app.post('/api/auth/verify-otp', authLimiter, async (req, res) => {
  try {
    const channel = String(req.body.channel || 'email');
    const mode = String(req.body.mode || 'register');
    const purpose = mode === 'login' ? 'login' : 'register';
    const code = String(req.body.code || '').trim();

    if (!/^\d{6}$/.test(code)) {
      return res.status(400).json({ error: 'کد شش‌رقمی معتبر وارد کنید.' });
    }

    let identity;
    let field;

    if (channel === 'email') {
      identity = cleanEmail(req.body.email);
      field = 'email';
    } else if (channel === 'sms') {
      identity = String(req.body.phone || '').trim();
      field = 'phone';
      if (!/^\+[1-9]\d{7,14}$/.test(identity)) {
        return res.status(400).json({ error: 'شماره تلفن معتبر نیست.' });
      }
    } else {
      return res.status(400).json({ error: 'روش ورود نامعتبر است.' });
    }

    const session = await pool.query(
      `SELECT * FROM auth_otp_sessions
       WHERE channel=$1 AND identity=$2 AND purpose=$3 AND expires_at>NOW()
       ORDER BY created_at DESC LIMIT 1`,
      [channel, identity, purpose]
    );

    if (!session.rowCount || session.rows[0].attempts >= 5) {
      return res.status(401).json({ error: 'کد نادرست یا منقضی شده است؛ کد جدید درخواست کنید.' });
    }

    const otp = session.rows[0];
    let valid = false;

    if (channel === 'email') {
      const expected = Buffer.from(String(otp.code_hash || ''));
      const actual = Buffer.from(otpHash(code));
      valid = expected.length === actual.length &&
        crypto.timingSafeEqual(expected, actual);
    } else {
      valid = await checkSmsOtp(identity, code);
    }

    if (!valid) {
      await pool.query(
        'UPDATE auth_otp_sessions SET attempts=attempts+1 WHERE id=$1',
        [otp.id]
      );
      return res.status(401).json({ error: 'کد نادرست یا منقضی شده است.' });
    }

    await pool.query('DELETE FROM auth_otp_sessions WHERE id=$1', [otp.id]);

    let q = await pool.query(
      `SELECT id,email,phone,display_name,role,disabled,username
       FROM users WHERE ${field}=$1`,
      [identity]
    );
    let u = q.rows[0];

    if (!u && purpose === 'login') {
      return res.status(404).json({ error: 'حساب کاربری پیدا نشد؛ ابتدا ثبت‌نام کنید.' });
    }

    if (!u) {
      const email = field === 'email' ? identity : null;
      const phone = field === 'phone' ? identity : null;
      const name = String(
        req.body.name || (email ? email.split('@')[0] : 'کاربر')
      ).trim().slice(0, 60) || 'کاربر';

      q = await pool.query(
        `INSERT INTO users(email,phone,email_verified,phone_verified,display_name,role)
         VALUES($1,$2,$3,$4,$5,'user')
         RETURNING id,email,phone,display_name,role,disabled,username`,
        [email, phone, field === 'email', field === 'phone', name]
      );
      u = q.rows[0];
    } else {
      if (u.disabled) {
        return res.status(403).json({ error: 'این حساب غیرفعال شده است.' });
      }
      await pool.query(
        `UPDATE users SET ${field === 'email' ? 'email_verified' : 'phone_verified'}=TRUE WHERE id=$1`,
        [u.id]
      );
    }

    return res.json({
      data: {
        token: await createSession(u),
        id: u.id,
        name: u.display_name,
        role: u.role,
        email: u.email || '',
        phone: u.phone || '',
        username: u.username || '',
        display_name: u.display_name
      }
    });
  } catch (e) {
    console.error('OTP verify:', e);
    return res.status(500).json({ error: 'تأیید کد انجام نشد.' });
  }
});

// Password recovery: one-time email/SMS verification followed by a short-lived reset token.
app.post('/api/auth/request-password-reset', authLimiter, async (req, res) => {
  try {
    const channel = String(req.body.channel || 'email');
    let identity;
    let field;

    if (channel === 'email') {
      identity = cleanEmail(req.body.email);
      field = 'email';
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(identity)) {
        return res.status(400).json({ error: 'ایمیل معتبر وارد کنید.' });
      }
    } else if (channel === 'sms') {
      identity = String(req.body.phone || '').trim();
      field = 'phone';
      if (!/^\+[1-9]\d{7,14}$/.test(identity)) {
        return res.status(400).json({ error: 'شماره را با پیش‌شماره کشور وارد کنید؛ مانند +98912...' });
      }
    } else {
      return res.status(400).json({ error: 'روش بازیابی نامعتبر است.' });
    }

    const user = await pool.query(
      `SELECT id FROM users WHERE ${field}=$1 AND disabled=FALSE LIMIT 1`,
      [identity]
    );

    if (user.rowCount) {
      const active = await pool.query(
        `SELECT GREATEST(1, CEIL(EXTRACT(EPOCH FROM (expires_at-NOW()))))::int AS remaining
         FROM auth_otp_sessions
         WHERE channel=$1 AND identity=$2 AND purpose='reset' AND expires_at>NOW()
         LIMIT 1`,
        [channel, identity]
      );

      if (active.rowCount) {
        return res.status(429).json({
          error: 'کد قبلی هنوز معتبر است؛ پس از پایان زمان می‌توانید دوباره درخواست دهید.',
          expiresIn: active.rows[0].remaining
        });
      }

      await pool.query(
        `DELETE FROM auth_otp_sessions
         WHERE channel=$1 AND identity=$2 AND purpose='reset'`,
        [channel, identity]
      );

      let codeHash = null;
      if (channel === 'email') {
        const code = String(crypto.randomInt(100000, 1000000));
        await sendEmailOtp(identity, code);
        codeHash = otpHash(code);
      } else {
        await sendSmsOtp(identity);
      }

      await pool.query(
        `INSERT INTO auth_otp_sessions(channel,identity,purpose,code_hash,expires_at)
         VALUES($1,$2,'reset',$3,NOW()+INTERVAL '180 seconds')
         ON CONFLICT(channel,identity,purpose)
         DO UPDATE SET code_hash=EXCLUDED.code_hash,
                       expires_at=EXCLUDED.expires_at,
                       attempts=0,
                       created_at=NOW()`,
        [channel, identity, codeHash]
      );
    }

    return res.json({
      message: 'اگر حساب فعالی با این مشخصات وجود داشته باشد، کد بازیابی ارسال می‌شود.',
      expiresIn: 180
    });
  } catch (e) {
    console.error('Password reset request:', e.message);
    return res.status(503).json({
      error: e.message && e.message.startsWith('SMS_PROVIDER_ERROR')
        ? e.message
        : 'ارسال کد بازیابی ممکن نشد؛ تنظیمات سرویس ایمیل یا پیامک را بررسی کنید.'
    });
  }
});

app.post('/api/auth/verify-password-reset-otp', authLimiter, async (req, res) => {
  try {
    const channel = String(req.body.channel || 'email');
    const code = String(req.body.code || '').trim();

    if (!/^\d{6}$/.test(code)) {
      return res.status(400).json({ error: 'کد شش‌رقمی معتبر وارد کنید.' });
    }

    let identity;
    let field;

    if (channel === 'email') {
      identity = cleanEmail(req.body.email);
      field = 'email';
    } else if (channel === 'sms') {
      identity = String(req.body.phone || '').trim();
      field = 'phone';
      if (!/^\+[1-9]\d{7,14}$/.test(identity)) {
        return res.status(400).json({ error: 'شماره تلفن معتبر نیست.' });
      }
    } else {
      return res.status(400).json({ error: 'روش بازیابی نامعتبر است.' });
    }

    const session = await pool.query(
      `SELECT * FROM auth_otp_sessions
       WHERE channel=$1 AND identity=$2 AND purpose='reset' AND expires_at>NOW()
       ORDER BY created_at DESC LIMIT 1`,
      [channel, identity]
    );

    if (!session.rowCount || session.rows[0].attempts >= 5) {
      return res.status(401).json({ error: 'کد بازیابی نادرست یا منقضی شده است.' });
    }

    const otp = session.rows[0];
    let valid = false;

    if (channel === 'email') {
      const expected = Buffer.from(String(otp.code_hash || ''));
      const actual = Buffer.from(otpHash(code));
      valid = expected.length === actual.length &&
        crypto.timingSafeEqual(expected, actual);
    } else {
      valid = await checkSmsOtp(identity, code);
    }

    if (!valid) {
      await pool.query(
        'UPDATE auth_otp_sessions SET attempts=attempts+1 WHERE id=$1',
        [otp.id]
      );
      return res.status(401).json({ error: 'کد بازیابی نادرست یا منقضی شده است.' });
    }

    await pool.query('DELETE FROM auth_otp_sessions WHERE id=$1', [otp.id]);

    const found = await pool.query(
      `SELECT id,disabled FROM users WHERE ${field}=$1 LIMIT 1`,
      [identity]
    );
    const user = found.rows[0];

    if (!user || user.disabled) {
      return res.status(401).json({ error: 'حساب فعالی با این مشخصات پیدا نشد.' });
    }

    const tokenId = crypto.randomUUID();
    await pool.query(
      "INSERT INTO password_reset_tokens(token_id,user_id,expires_at) VALUES($1,$2,NOW()+INTERVAL '10 minutes')",
      [tokenId, user.id]
    );

    const resetToken = jwt.sign(
      { sub: String(user.id), purpose: 'password-reset', jti: tokenId },
      process.env.JWT_SECRET,
      { expiresIn: '10m', issuer: 'donyae-faravani' }
    );

    return res.json({ data: { resetToken } });
  } catch (e) {
    console.error('Password reset verification:', e);
    return res.status(500).json({ error: 'تأیید کد بازیابی انجام نشد.' });
  }
});

app.post('/api/auth/reset-password', authLimiter, async (req, res) => {
  try {
    const password = req.body.password;
    if (!validPassword(password)) return res.status(400).json({ error: 'رمز عبور باید حداقل ۸ نویسه باشد.' });
    const payload = jwt.verify(String(req.body.resetToken || ''), process.env.JWT_SECRET, {
      issuer: 'donyae-faravani'
    });
    if (payload.purpose !== 'password-reset' || !payload.sub || !payload.jti) {
      return res.status(401).json({ error: 'مجوز بازیابی معتبر نیست؛ دوباره کد دریافت کنید.' });
    }
    const hash = await bcrypt.hash(password, 12);
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const ticket = await client.query(
        'UPDATE password_reset_tokens SET used_at=NOW() WHERE token_id=$1 AND user_id=$2 AND used_at IS NULL AND expires_at>NOW() RETURNING user_id',
        [payload.jti, payload.sub]
      );
      if (!ticket.rowCount) {
        await client.query('ROLLBACK');
        return res.status(401).json({ error: 'این مجوز بازیابی قبلاً استفاده شده یا منقضی است.' });
      }
      const updated = await client.query(
        'UPDATE users SET password_hash=$1 WHERE id=$2 AND disabled=FALSE RETURNING id,email,phone,username,display_name,role',
        [hash, payload.sub]
      );
      if (!updated.rowCount) {
        await client.query('ROLLBACK');
        return res.status(404).json({ error: 'حساب پیدا نشد یا غیرفعال است.' });
      }
      await client.query(
        'UPDATE auth_sessions SET revoked_at=NOW() WHERE user_id=$1 AND revoked_at IS NULL',
        [payload.sub]
      );
      await client.query('COMMIT');
      const user = updated.rows[0];
      return res.json({ data: {
        token: await createSession(user), id: user.id, role: user.role,
        name: user.display_name, display_name: user.display_name,
        email: user.email || '', phone: user.phone || '',
        username: user.username || ''
      } });
    } catch (transactionError) {
      await client.query('ROLLBACK');
      throw transactionError;
    } finally {
      client.release();
    }
  } catch (e) {
    if (e.name === 'JsonWebTokenError' || e.name === 'TokenExpiredError') {
      return res.status(401).json({ error: 'مجوز بازیابی منقضی یا نامعتبر است؛ دوباره کد دریافت کنید.' });
    }
    console.error('Password reset:', e);
    return res.status(500).json({ error: 'تغییر رمز عبور انجام نشد.' });
  }
});

// Public remote configuration.
app.get('/api/config/public', async (req, res) => {
  const r = await pool.query(
    "SELECT key,value FROM app_settings WHERE key LIKE 'public.%' ORDER BY key"
  );

  const data = {};
  for (const row of r.rows) data[row.key.slice(7)] = row.value;

  res.json({ data });
});

app.get('/api/admin/settings', requireAuth, requireAdmin, async (req, res) => {
  const r = await pool.query(
    'SELECT key,value,updated_at FROM app_settings ORDER BY key'
  );
  res.json({ data: r.rows });
});

app.put('/api/admin/settings/:key', requireAuth, requireAdmin, async (req, res) => {
  const key = String(req.params.key || '').trim();

  if (!/^(public\.|feature\.|content\.)[a-zA-Z0-9_.-]{1,90}$/.test(key)) {
    return res.status(400).json({ error: 'کلید تنظیمات نامعتبر است.' });
  }

  const raw = JSON.stringify(req.body.value);

  if (raw.length > 20000) {
    return res.status(413).json({ error: 'حجم مقدار بیش از حد مجاز است.' });
  }

  const r = await pool.query(
    'INSERT INTO app_settings(key,value,updated_by) VALUES($1,$2::jsonb,$3) ON CONFLICT(key) DO UPDATE SET value=EXCLUDED.value,updated_at=NOW(),updated_by=EXCLUDED.updated_by RETURNING key,value,updated_at',
    [key, raw, req.user.id]
  );

  res.json({ data: r.rows[0] });
});

app.post('/api/admin/users', requireAuth, requireAdmin, async (req, res) => {
  try {
    const email = cleanEmail(req.body.email);
    const password = req.body.password;

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !validPassword(password)) {
      return res.status(400).json({ error: 'ایمیل معتبر و رمز حداقل ۸ نویسه‌ای لازم است.' });
    }

    const name = String(req.body.display_name || req.body.name || 'کاربر')
      .trim().slice(0, 60) || 'کاربر';

    const hash = await bcrypt.hash(password, 12);

    const r = await pool.query(
      "INSERT INTO users(email,password_hash,display_name,role) VALUES($1,$2,$3,'user') RETURNING id,email,display_name,role,disabled,created_at",
      [email, hash, name]
    );

    res.status(201).json({ data: r.rows[0] });

  } catch (e) {
    if (e.code === '23505') {
      return res.status(409).json({ error: 'این ایمیل قبلاً ثبت شده است.' });
    }

    console.error(e);
    res.status(500).json({ error: 'ساخت کاربر انجام نشد.' });
  }
});

app.patch('/api/admin/users/:id', requireAuth, requireAdmin, async (req, res) => {
  try {
    const id = Number(req.params.id);

    if (!Number.isSafeInteger(id) || id < 1) {
      return res.status(400).json({ error: 'شناسه نامعتبر است.' });
    }

    const current = await pool.query(
      'SELECT id,role FROM users WHERE id=$1',
      [id]
    );

    if (!current.rowCount) {
      return res.status(404).json({ error: 'کاربر پیدا نشد.' });
    }

    if (current.rows[0].role === 'admin') {
      return res.status(403).json({
        error: 'ویرایش یا غیرفعال‌کردن حساب مدیر از این بخش مجاز نیست.'
      });
    }

    const name = req.body.display_name === undefined
      ? null
      : String(req.body.display_name).trim().slice(0, 60);

    const disabled = req.body.disabled;

    if (name === null && typeof disabled !== 'boolean') {
      return res.status(400).json({ error: 'تغییری برای ذخیره ارسال نشده است.' });
    }

    const r = await pool.query(
      'UPDATE users SET display_name=COALESCE($2,display_name), disabled=COALESCE($3,disabled) WHERE id=$1 RETURNING id,email,display_name,role,disabled,created_at',
      [id, name, typeof disabled === 'boolean' ? disabled : null]
    );

    if (disabled === true) {
      await pool.query(
        'UPDATE auth_sessions SET revoked_at=NOW() WHERE user_id=$1 AND revoked_at IS NULL',
        [id]
      );
    }

    res.json({ data: r.rows[0] });

  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'ویرایش کاربر انجام نشد.' });
  }
});

app.post('/api/admin/users/:id/logout', requireAuth, requireAdmin, async (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isSafeInteger(id) || id < 1) {
      return res.status(400).json({ error: 'شناسه کاربر نامعتبر است.' });
    }
    const user = await pool.query('SELECT id,role FROM users WHERE id=$1', [id]);
    if (!user.rowCount || user.rows[0].role !== 'user') {
      return res.status(404).json({ error: 'کاربر عادی پیدا نشد.' });
    }
    const result = await pool.query(
      'UPDATE auth_sessions SET revoked_at=NOW() WHERE user_id=$1 AND revoked_at IS NULL',
      [id]
    );
    return res.json({ ok: true, revokedSessions: result.rowCount });
  } catch (e) {
    console.error('Admin forced logout:', e);
    return res.status(500).json({ error: 'لغو نشست‌های کاربر انجام نشد.' });
  }
});

app.delete('/api/admin/users/:id', requireAuth, requireAdmin, async (req, res) => {
  const id = Number(req.params.id);

  if (!Number.isSafeInteger(id) || id < 1) {
    return res.status(400).json({ error: 'شناسه نامعتبر است.' });
  }

  const r = await pool.query(
    "DELETE FROM users WHERE id=$1 AND role='user' RETURNING id",
    [id]
  );

  if (!r.rowCount) {
    return res.status(404).json({
      error: 'کاربر عادی پیدا نشد؛ حساب مدیر از این مسیر حذف نمی‌شود.'
    });
  }

  res.json({ ok: true });
});

// One-time admin creation.
app.post('/api/admin/bootstrap', authLimiter, async (req, res) => {
  try {
    const supplied = Buffer.from(String(req.body.setupKey || ''));
    const expected = Buffer.from(process.env.ADMIN_BOOTSTRAP_KEY);

    if (
      supplied.length !== expected.length ||
      !crypto.timingSafeEqual(supplied, expected)
    ) {
      return res.status(403).json({ error: 'کلید راه‌اندازی مدیر نادرست است.' });
    }

    const email = cleanEmail(req.body.email);
    const password = req.body.password;
    const name = String(req.body.name || 'مدیر').slice(0, 60);

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !validPassword(password)) {
      return res.status(400).json({ error: 'ایمیل و رمز معتبر وارد کنید.' });
    }

    const existing = await pool.query(
      "SELECT 1 FROM users WHERE role='admin' LIMIT 1"
    );

    if (existing.rowCount) {
      return res.status(409).json({
        error: 'حساب مدیر قبلاً راه‌اندازی شده است؛ از فرم ورود مدیر استفاده کنید.'
      });
    }

    const hash = await bcrypt.hash(password, 12);

    const r = await pool.query(
      "INSERT INTO users(email,password_hash,display_name,role) VALUES($1,$2,$3,'admin') RETURNING id,email,display_name,role",
      [email, hash, name]
    );

    res.status(201).json({
      data: {
        email: r.rows[0].email,
        role: r.rows[0].role
      }
    });

  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'ساخت مدیر انجام نشد.' });
  }
});

app.get('/api/admin/users', requireAuth, requireAdmin, async (req, res) => {
  const r = await pool.query(
    'SELECT id,email,phone,display_name,role,disabled,created_at FROM users ORDER BY created_at DESC LIMIT 500'
  );

  res.json({ data: r.rows });
});

// Per-account app data sync.
app.get('/api/user/state', requireAuth, async (req, res) => {
  const client = await pool.connect();
  try {
    await settleAbundanceSession(client, req.user.id, true, true);
    const snapshot = await client.query(
      `SELECT us.state,us.updated_at,
        COALESCE(
          json_agg(json_build_object(
            'id',c.id,'amount',c.amount::text,'day_number',c.day_number,
            'local_date',c.local_date,'created_at',c.created_at
          ) ORDER BY c.id) FILTER (WHERE c.id IS NOT NULL),
          '[]'::json
        ) AS credits
       FROM (SELECT $1::bigint AS user_id) u
       LEFT JOIN user_state us ON us.user_id=u.user_id
       LEFT JOIN abundance_wallet_credits c ON c.user_id=u.user_id
       GROUP BY us.state,us.updated_at`,
      [req.user.id]
    );
    const row = snapshot.rows[0] || {};
    const state = row.state || {};
    const transactions = Array.isArray(state.transactions) ? [...state.transactions] : [];
    const existing = new Set(transactions.map(x => String(x.id)));
    for (const credit of (row.credits || [])) {
      const id = 'abundance-' + credit.id;
      if (existing.has(id)) continue;
      transactions.push({id,type:'in',amount:Number(credit.amount),note:'شارژ خودکار بازی فراوانی · روز ' + credit.day_number,date:credit.created_at,source:'abundance_game',dayNumber:Number(credit.day_number),localDate:String(credit.local_date).slice(0,10)});
    }
    res.json({data:{state:{...state,transactions},updated_at:row.updated_at||null}});
  } catch (e) {
    console.error('User state and abundance wallet settlement:', e);
    res.status(500).json({error:'دریافت اطلاعات حساب انجام نشد.'});
  } finally { client.release(); }
});

app.put('/api/user/state', requireAuth, async (req, res) => {
  const client = await pool.connect();
  try {
    const raw = JSON.stringify(req.body.state || {});
    if (raw.length > 500000) {
      return res.status(413).json({ error: 'حجم اطلاعات بیش از حد مجاز است.' });
    }

    const expected = req.body.expectedUpdatedAt || null;
    await client.query('BEGIN');
    const current = await client.query(
      'SELECT updated_at FROM user_state WHERE user_id=$1 FOR UPDATE',
      [req.user.id]
    );
    const actual = current.rowCount ? new Date(current.rows[0].updated_at).getTime() : null;
    const wanted = expected ? new Date(expected).getTime() : null;
    if ((actual === null) !== (wanted === null) ||
        (actual !== null && (!Number.isFinite(wanted) || actual !== wanted))) {
      await client.query('ROLLBACK');
      return res.status(409).json({
        error: 'اطلاعات حساب در سرور از آخرین دریافت شما تغییر کرده است؛ داده محلی حفظ شد و برای جلوگیری از حذف اطلاعات، همگام‌سازی متوقف شد.',
        conflict: true,
        updated_at: current.rows[0].updated_at
      });
    }

    const r = await client.query(
      'INSERT INTO user_state(user_id,state) VALUES($1,$2::jsonb) ON CONFLICT(user_id) DO UPDATE SET state=EXCLUDED.state,updated_at=NOW() RETURNING updated_at',
      [req.user.id, raw]
    );
    await client.query('COMMIT');
    res.json({ ok: true, updated_at: r.rows[0].updated_at });
  } catch (e) {
    try { await client.query('ROLLBACK'); } catch (_) {}
    console.error('User state safe sync:', e);
    res.status(500).json({ error: 'ذخیره اطلاعات حساب انجام نشد.' });
  } finally {
    client.release();
  }
});


async function settleAbundanceSession(client, userId, creditWallet = false, deferIncomplete = false) {
  await client.query('BEGIN');
  try {
    const sr = await client.query(
      "SELECT * FROM abundance_game_sessions WHERE user_id=$1 AND status='active' FOR UPDATE",
      [userId]
    );
    if (!sr.rowCount) {
      await client.query('COMMIT');
      return null;
    }
    let session = sr.rows[0];
    const tr = await client.query("SELECT (NOW() AT TIME ZONE 'Asia/Tehran')::date::text AS today");
    const today = tr.rows[0].today;

    while (true) {
      const dr = await client.query(
        'SELECT * FROM abundance_game_days WHERE session_id=$1 AND day_number=$2 FOR UPDATE',
        [session.id, session.current_day]
      );
      if (!dr.rowCount) throw new Error('روز جاری بازی در پایگاه داده پیدا نشد.');
      const day = dr.rows[0];
      // Reconcile the cached counter from the authoritative ledger before deciding failure.
      // This prevents a stale spent_amount from incorrectly blocking next-day credit.
      const reconciledDay = await client.query(
        "UPDATE abundance_game_days d SET spent_amount=COALESCE((SELECT SUM(l.amount) FROM abundance_game_ledger l WHERE l.day_id=d.id AND l.entry_type='spend'),0) WHERE d.id=$1 RETURNING spent_amount::text",
        [day.id]
      );
      day.spent_amount = reconciledDay.rows[0].spent_amount;
      if (String(day.local_date).slice(0,10) >= today) break;

      if (BigInt(day.spent_amount) < BigInt(day.allocated_amount)) {
        // Background settlement must leave an incomplete day open so queued offline
        // purchases can sync before the next foreground status request decides failure.
        if (deferIncomplete) break;
        await client.query(
          "UPDATE abundance_game_days SET status='failed',settled_at=NOW() WHERE id=$1",
          [day.id]
        );
        await client.query(
          "UPDATE abundance_game_sessions SET status='failed',failed_at=NOW(),updated_at=NOW() WHERE id=$1",
          [session.id]
        );
        session.status = 'failed';
        break;
      }

      await client.query(
        "UPDATE abundance_game_days SET status='completed',settled_at=NOW() WHERE id=$1",
        [day.id]
      );

      if (session.current_day >= session.duration_days) {
        await client.query(
          "UPDATE abundance_game_sessions SET status='completed',completed_at=NOW(),last_settled_local_date=$2,updated_at=NOW() WHERE id=$1",
          [session.id, day.local_date]
        );
        session.status = 'completed';
        break;
      }

      const nextDay = Number(session.current_day) + 1;
      const nextDate = await client.query(
        "SELECT ($1::date + INTERVAL '1 day')::date::text AS d",
        [String(day.local_date).slice(0,10)]
      );
      const allocation = (BigInt(session.base_amount) * BigInt(nextDay)).toString();
      const nr = await client.query(
        "INSERT INTO abundance_game_days(session_id,day_number,local_date,allocated_amount) VALUES($1,$2,$3,$4) RETURNING id",
        [session.id, nextDay, nextDate.rows[0].d, allocation]
      );
      await client.query(
        "INSERT INTO abundance_game_ledger(user_id,session_id,day_id,entry_type,amount,idempotency_key,description) VALUES($1,$2,$3,'daily_credit',$4,$5,$6) ON CONFLICT DO NOTHING",
        [userId, session.id, nr.rows[0].id, allocation, 'credit:' + nextDay, 'شارژ بودجه روز ' + nextDay]
      );
      if (creditWallet) {
        await client.query(
          'INSERT INTO abundance_wallet_credits(user_id,session_id,day_id,day_number,amount,local_date) VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT(session_id,day_number) DO NOTHING',
          [userId, session.id, nr.rows[0].id, nextDay, allocation, nextDate.rows[0].d]
        );
      }
      await client.query(
        'UPDATE abundance_game_sessions SET current_day=$2,last_settled_local_date=$3,updated_at=NOW() WHERE id=$1',
        [session.id, nextDay, day.local_date]
      );
      session.current_day = nextDay;
    }

    if (creditWallet && session.status === 'active') {
      const current = await client.query('SELECT id,day_number,allocated_amount,local_date FROM abundance_game_days WHERE session_id=$1 AND day_number=$2', [session.id,session.current_day]);
      if (current.rowCount) {
        await client.query('INSERT INTO abundance_wallet_credits(user_id,session_id,day_id,day_number,amount,local_date) VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT(session_id,day_number) DO NOTHING', [userId,session.id,current.rows[0].id,current.rows[0].day_number,current.rows[0].allocated_amount,current.rows[0].local_date]);
      }
    }
    await client.query('COMMIT');
    return session;
  } catch (e) {
    await client.query('ROLLBACK');
    throw e;
  }
}

async function settleAllAbundanceGames() {
  const r = await pool.query("SELECT user_id FROM abundance_game_sessions WHERE status='active'");
  for (const row of r.rows) {
    const client = await pool.connect();
    try { await settleAbundanceSession(client, row.user_id, true, true); }
    catch (e) { console.error('Abundance settlement:', e.message); }
    finally { client.release(); }
  }
}

app.post('/api/abundance/start', requireAuth, async (req, res) => {
  const duration = Number(req.body.duration);
  const baseAmount = String(req.body.baseAmount || '').trim();
  if (![30,60,90,100].includes(duration))
    return res.status(400).json({error:'مدت بازی معتبر نیست.'});
  if (!/^[0-9]{1,30}$/.test(baseAmount) || BigInt(baseAmount) <= 0n)
    return res.status(400).json({error:'مبلغ پایه باید عدد صحیح مثبت به تومان باشد.'});

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const active = await client.query(
      "SELECT id FROM abundance_game_sessions WHERE user_id=$1 AND status='active' FOR UPDATE",
      [req.user.id]
    );
    if (active.rowCount) {
      await client.query('ROLLBACK');
      return res.status(409).json({error:'برای این حساب بازی فعالی وجود دارد.'});
    }
    const created = await client.query(
      "INSERT INTO abundance_game_sessions(user_id,duration_days,base_amount,started_local_date) VALUES($1,$2,$3,(NOW() AT TIME ZONE 'Asia/Tehran')::date) RETURNING *",
      [req.user.id,duration,baseAmount]
    );
    const game = created.rows[0];
    const day = await client.query(
      'INSERT INTO abundance_game_days(session_id,day_number,local_date,allocated_amount) VALUES($1,1,$2,$3) RETURNING id',
      [game.id,game.started_local_date,baseAmount]
    );
    await client.query(
      "INSERT INTO abundance_game_ledger(user_id,session_id,day_id,entry_type,amount,idempotency_key,description) VALUES($1,$2,$3,'daily_credit',$4,'credit:1','شارژ اولیه روز اول')",
      [req.user.id,game.id,day.rows[0].id,baseAmount]
    );
    await client.query(
      'INSERT INTO abundance_wallet_credits(user_id,session_id,day_id,day_number,amount,local_date) VALUES($1,$2,$3,1,$4,$5) ON CONFLICT(session_id,day_number) DO NOTHING',
      [req.user.id,game.id,day.rows[0].id,baseAmount,game.started_local_date]
    );
    await client.query('COMMIT');
    res.status(201).json({data:{id:game.id,status:'active',duration:duration,currentDay:1,baseAmount:baseAmount,dailyBudget:baseAmount,currency:'IRT',timezone:'Asia/Tehran'}});
  } catch (e) {
    await client.query('ROLLBACK');
    if(e.code==='23505') return res.status(409).json({error:'برای این حساب بازی فعالی وجود دارد.'});
    console.error('Abundance start:',e);
    res.status(500).json({error:'شروع بازی انجام نشد.'});
  } finally { client.release(); }
});

app.get('/api/abundance/status', requireAuth, async (req,res) => {
  const client = await pool.connect();
  try {
    await settleAbundanceSession(client,req.user.id,true);
    const sr = await pool.query(
      'SELECT * FROM abundance_game_sessions WHERE user_id=$1 ORDER BY created_at DESC LIMIT 1',
      [req.user.id]
    );
    if (!sr.rowCount) return res.json({data:null});
    const game = sr.rows[0];
    // Reconcile each day's displayed spend with the authoritative spend ledger.
    // This repairs older sessions where ledger entries existed but spent_amount was stale.
    await pool.query(
      `UPDATE abundance_game_days d
       SET spent_amount = COALESCE((
         SELECT SUM(l.amount)
         FROM abundance_game_ledger l
         WHERE l.day_id=d.id AND l.entry_type='spend'
       ),0)
       WHERE d.session_id=$1`,
      [game.id]
    );
    const dr = await pool.query(
      'SELECT *,allocated_amount::text,spent_amount::text FROM abundance_game_days WHERE session_id=$1 ORDER BY day_number',
      [game.id]
    );
    const current = dr.rows.find(x => Number(x.day_number)===Number(game.current_day)) || null;
    const lr = await pool.query(
      'SELECT l.id,l.entry_type,l.amount::text,l.description,l.created_at,d.day_number,d.local_date FROM abundance_game_ledger l JOIN abundance_game_days d ON d.id=l.day_id WHERE l.session_id=$1 ORDER BY l.created_at DESC LIMIT 200',
      [game.id]
    );
    const walletCredits = await pool.query(
      'SELECT id,amount::text,day_number,local_date,created_at FROM abundance_wallet_credits WHERE user_id=$1 AND session_id=$2 ORDER BY day_number',
      [req.user.id,game.id]
    );
    res.json({data:{
      id:game.id,status:game.status,duration:Number(game.duration_days),
      currentDay:Number(game.current_day),cancelledDay:Number(game.cancelled_day||0),baseAmount:String(game.base_amount),
      currency:game.currency,timezone:game.timezone,
      dailyBudget:current?String(current.allocated_amount):'0',
      spent:current?String(current.spent_amount):'0',
      remaining:current?(BigInt(current.allocated_amount)-BigInt(current.spent_amount)).toString():'0',
      days:dr.rows,ledger:lr.rows,walletCredits:walletCredits.rows
    }});
  } catch(e) {
    console.error('Abundance status:',e);
    res.status(500).json({error:'دریافت وضعیت بازی انجام نشد.'});
  } finally { client.release(); }
});


app.post('/api/abundance/cancel', requireAuth, async (req,res) => {
  const client = await pool.connect();
  let inTransaction = false;
  try {
    // ابتدا تسویه روزانه؛ لغو نباید مانع ثبت شکست قطعی شود.
    await settleAbundanceSession(client, req.user.id, true);
    await client.query('BEGIN');
    inTransaction = true;

    const sr = await client.query(
      "SELECT * FROM abundance_game_sessions WHERE user_id=$1 AND status='active' FOR UPDATE",
      [req.user.id]
    );

    if (!sr.rowCount) {
      await client.query('ROLLBACK');
      inTransaction = false;
      return res.status(409).json({error:'بازی فعالی برای لغو وجود ندارد.'});
    }

    const game = sr.rows[0];
    const updated = await client.query(
      `UPDATE abundance_game_sessions
       SET status='cancelled', cancelled_at=NOW(),
           cancelled_day=current_day, updated_at=NOW()
       WHERE id=$1
       RETURNING current_day,cancelled_day`,
      [game.id]
    );

    await client.query('COMMIT');
    inTransaction = false;
    return res.json({
      ok:true,
      status:'cancelled',
      cancelledDay:Number(updated.rows[0].cancelled_day),
      message:'بازی لغو شد و در تاریخچه باقی ماند.'
    });
  } catch(e) {
    if (inTransaction) {
      try { await client.query('ROLLBACK'); } catch (_) {}
    }
    console.error('Abundance cancel:',e);
    return res.status(500).json({error:'لغو بازی انجام نشد.'});
  } finally {
    client.release();
  }
});

app.get('/api/abundance/history', requireAuth, async (req,res) => {
  const client = await pool.connect();
  try {
    await settleAbundanceSession(client,req.user.id,true);
    const statsResult = await pool.query(
      `SELECT COUNT(*) AS total,
        COUNT(*) FILTER (WHERE status='completed') AS completed,
        COUNT(*) FILTER (WHERE status='cancelled') AS cancelled,
        COUNT(*) FILTER (WHERE status='failed') AS failed
       FROM abundance_game_sessions WHERE user_id=$1`,
      [req.user.id]
    );

    const sessionsResult = await pool.query(
      `SELECT id,status,duration_days,current_day,base_amount::text,
        started_at,completed_at,failed_at,cancelled_at,cancelled_day
       FROM abundance_game_sessions
       WHERE user_id=$1
       ORDER BY created_at DESC`,
      [req.user.id]
    );

    const row = statsResult.rows[0];
    return res.json({
      data:{
        stats:{
          total:Number(row.total),
          completed:Number(row.completed),
          cancelled:Number(row.cancelled),
          failed:Number(row.failed)
        },
        sessions:sessionsResult.rows
      }
    });
  } catch(e) {
    console.error('Abundance history:',e);
    return res.status(500).json({error:'دریافت تاریخچه بازی‌ها انجام نشد.'});
  } finally {
    client.release();
  }
});

app.post('/api/abundance/spend', requireAuth, async (req,res) => {
  const amount = String(req.body.amount || '').trim();
  const description = String(req.body.description || 'هزینه روزانه').trim().slice(0,200);
  const localDate = req.body.localDate ? String(req.body.localDate).slice(0,10) : null;
  const idempotencyKey = req.body.idempotencyKey ? String(req.body.idempotencyKey).slice(0,100) : null;
  const requestedSessionId = req.body.sessionId ? String(req.body.sessionId).slice(0,40) : null;
  if (localDate && !/^\d{4}-\d{2}-\d{2}$/.test(localDate))
    return res.status(400).json({error:'تاریخ هزینه آفلاین معتبر نیست.'});
  if (idempotencyKey && !/^[a-zA-Z0-9_-]{8,100}$/.test(idempotencyKey))
    return res.status(400).json({error:'شناسه هزینه آفلاین معتبر نیست.'});
  if (!/^[0-9]{1,30}$/.test(amount) || BigInt(amount)<=0n)
    return res.status(400).json({error:'مبلغ هزینه معتبر نیست.'});

  const client = await pool.connect();
  try {
    const offlinePending = Boolean(idempotencyKey && localDate);
    // Pending offline expenses must be written before settlement; otherwise a
    // sleeping/restarted server could mark yesterday failed before the queue syncs.
    if (!offlinePending) await settleAbundanceSession(client,req.user.id,true);
    await client.query('BEGIN');
    const sr = await client.query(
      "SELECT * FROM abundance_game_sessions WHERE user_id=$1 AND status='active' FOR UPDATE",
      [req.user.id]
    );
    if (!sr.rowCount) {
      await client.query('ROLLBACK');
      return res.status(409).json({error:'بازی فعالی وجود ندارد یا بازی پایان یافته است.'});
    }
    const game = sr.rows[0];
    if (requestedSessionId && String(game.id) !== requestedSessionId) {
      await client.query('ROLLBACK');
      return res.status(409).json({error:'هزینه آفلاین متعلق به بازی دیگری است و به بازی فعلی منتقل نشد.'});
    }
    if (idempotencyKey) {
      const prior = await client.query(
        "SELECT l.entry_type,l.amount::text,l.description,l.created_at,d.day_number,d.spent_amount::text,d.allocated_amount::text FROM abundance_game_ledger l JOIN abundance_game_days d ON d.id=l.day_id WHERE l.session_id=$1 AND l.idempotency_key=$2",
        [game.id,'offline:'+idempotencyKey]
      );
      if (prior.rowCount) {
        const p=prior.rows[0];
        await client.query('COMMIT');
        return res.json({ok:true,data:{currentDay:Number(p.day_number),spent:p.spent_amount,dailyBudget:p.allocated_amount,remaining:(BigInt(p.allocated_amount)-BigInt(p.spent_amount)).toString(),ledger:{entry_type:p.entry_type,amount:p.amount,description:p.description,created_at:p.created_at}},message:'هزینه قبلاً ثبت شده بود.'});
      }
    }
    const dr = offlinePending
      ? await client.query(
          "SELECT * FROM abundance_game_days WHERE session_id=$1 AND local_date=$2 AND status='open' FOR UPDATE",
          [game.id,localDate]
        )
      : await client.query(
          "SELECT * FROM abundance_game_days WHERE session_id=$1 AND day_number=$2 AND status='open' FOR UPDATE",
          [game.id,game.current_day]
        );
    if (!dr.rowCount) {
      await client.query('ROLLBACK');
      return res.status(409).json({error:'بودجه روز جاری در دسترس نیست.'});
    }
    const day = dr.rows[0];
    // Keep the balance calculation consistent with the saved spend entries.
    const reconciled = await client.query(
      "UPDATE abundance_game_days d SET spent_amount=COALESCE((SELECT SUM(l.amount) FROM abundance_game_ledger l WHERE l.day_id=d.id AND l.entry_type='spend'),0) WHERE d.id=$1 RETURNING spent_amount::text",
      [day.id]
    );
    day.spent_amount = reconciled.rows[0].spent_amount;
    if (localDate && String(day.local_date).slice(0,10) !== localDate) {
      await client.query('ROLLBACK');
      return res.status(409).json({error:'تاریخ هزینه آفلاین با روز باز بازی یکسان نیست؛ هزینه محلی حفظ شده و خودکار به روز دیگری منتقل نمی‌شود.'});
    }
    // A purchase description may be recorded only once per game day.
    // Normalize Persian/Arabic letter variants and repeated whitespace so
    // visually identical names cannot bypass the duplicate guard.
    const normalizedDescription = description
      .replace(/[\u064A]/g,'ی')
      .replace(/[\u0643]/g,'ک')
      .replace(/[\u200c\u200f\u202a-\u202e]/g,'')
      .replace(/\s+/g,' ')
      .trim()
      .toLocaleLowerCase('fa');
    const duplicate = await client.query(
      `SELECT id FROM abundance_game_ledger
       WHERE day_id=$1 AND entry_type='spend'
         AND regexp_replace(
           replace(replace(lower(btrim(description)),'ي','ی'),'ك','ک'),
           '\\s+',' ','g'
         )=$2
       LIMIT 1`,
      [day.id,normalizedDescription]
    );
    if (duplicate.rowCount) {
      await client.query('ROLLBACK');
      return res.status(409).json({error:'هزینه‌ای با این نام امروز قبلاً ثبت شده است؛ هر نام فقط یک بار در روز قابل ثبت است.'});
    }
    const remaining = BigInt(day.allocated_amount)-BigInt(day.spent_amount);
    if (BigInt(amount)>remaining) {
      await client.query('ROLLBACK');
      return res.status(400).json({error:'هزینه از موجودی باقی‌مانده بیشتر است.'});
    }
    const updatedDay = await client.query(
      'UPDATE abundance_game_days SET spent_amount=spent_amount+$2 WHERE id=$1 RETURNING spent_amount::text',
      [day.id,amount]
    );
    const ledgerEntry = await client.query(
      "INSERT INTO abundance_game_ledger(user_id,session_id,day_id,entry_type,amount,idempotency_key,description) VALUES($1,$2,$3,'spend',$4,$5,$6) RETURNING id,entry_type,amount::text,description,created_at",
      [req.user.id,game.id,day.id,amount,idempotencyKey?('offline:'+idempotencyKey):('spend:' + crypto.randomUUID()),description]
    );
    const spent = String(updatedDay.rows[0].spent_amount);
    const dailyBudget = String(day.allocated_amount);
    const remainingAfterSpend = (BigInt(dailyBudget)-BigInt(spent)).toString();
    await client.query('COMMIT');
    res.json({ok:true,data:{
      currentDay:Number(day.day_number),spent,dailyBudget,remaining:remainingAfterSpend,
      ledger:ledgerEntry.rows[0]
    },message:'هزینه ثبت شد.'});
  } catch(e) {
    await client.query('ROLLBACK');
    console.error('Abundance spend:',e);
    res.status(500).json({error:'ثبت هزینه انجام نشد.'});
  } finally { client.release(); }
});


// Edit a purchase in the currently open day of the active abundance game.
app.put('/api/abundance/expense/:id', requireAuth, async (req,res) => {
  const id=String(req.params.id||'');
  const amount=String(req.body.amount||'').trim();
  const description=String(req.body.description||'').trim().slice(0,200);
  if(!/^[0-9]{1,20}$/.test(id)) return res.status(400).json({error:'شناسه خرید معتبر نیست.'});
  if(!/^[0-9]{1,30}$/.test(amount)||BigInt(amount)<=0n) return res.status(400).json({error:'مبلغ خرید معتبر نیست.'});
  if(!description) return res.status(400).json({error:'شرح خرید را وارد کنید.'});
  const client=await pool.connect();
  try{
    await client.query('BEGIN');
    const sr=await client.query("SELECT * FROM abundance_game_sessions WHERE user_id=$1 AND status='active' FOR UPDATE",[req.user.id]);
    if(!sr.rowCount){await client.query('ROLLBACK');return res.status(409).json({error:'بازی فعالی وجود ندارد.'});}
    const game=sr.rows[0];
    const er=await client.query(
      "SELECT l.*,d.day_number,d.allocated_amount::text,d.spent_amount::text,d.status AS day_status FROM abundance_game_ledger l JOIN abundance_game_days d ON d.id=l.day_id WHERE l.id=$1 AND l.user_id=$2 AND l.session_id=$3 AND l.entry_type='spend' FOR UPDATE",
      [id,req.user.id,game.id]
    );
    if(!er.rowCount){await client.query('ROLLBACK');return res.status(404).json({error:'خرید پیدا نشد.'});}
    const entry=er.rows[0];
    if(entry.day_status!=='open'||Number(entry.day_number)!==Number(game.current_day)){await client.query('ROLLBACK');return res.status(409).json({error:'فقط خریدهای روز جاری قابل ویرایش هستند.'});}
    const normalized=description.replace(/[\u064A]/g,'ی').replace(/[\u0643]/g,'ک').replace(/[\u200c\u200f\u202a-\u202e]/g,'').replace(/\s+/g,' ').trim().toLocaleLowerCase('fa');
    const dup=await client.query(
      `SELECT id FROM abundance_game_ledger WHERE day_id=$1 AND entry_type='spend' AND id<>$2
       AND regexp_replace(replace(replace(lower(btrim(description)),'ي','ی'),'ك','ک'),'\\s+',' ','g')=$3 LIMIT 1`,
      [entry.day_id,id,normalized]
    );
    if(dup.rowCount){await client.query('ROLLBACK');return res.status(409).json({error:'خرید دیگری با این نام امروز ثبت شده است.'});}
    const spentWithoutThis=BigInt(entry.spent_amount)-BigInt(entry.amount);
    if(BigInt(amount)>BigInt(entry.allocated_amount)-spentWithoutThis){await client.query('ROLLBACK');return res.status(400).json({error:'مبلغ جدید از بودجه باقی‌مانده بیشتر است.'});}
    await client.query('UPDATE abundance_game_ledger SET amount=$2,description=$3 WHERE id=$1',[id,amount,description]);
    const day=await client.query("UPDATE abundance_game_days SET spent_amount=COALESCE((SELECT SUM(amount) FROM abundance_game_ledger WHERE day_id=$1 AND entry_type='spend'),0) WHERE id=$1 RETURNING spent_amount::text,allocated_amount::text",[entry.day_id]);
    await client.query('COMMIT');
    const spent=day.rows[0].spent_amount, dailyBudget=day.rows[0].allocated_amount;
    res.json({ok:true,data:{id,currentDay:Number(game.current_day),spent,dailyBudget,remaining:(BigInt(dailyBudget)-BigInt(spent)).toString(),ledger:{id,entry_type:'spend',amount,description,created_at:entry.created_at,day_number:Number(entry.day_number)}}});
  }catch(e){await client.query('ROLLBACK');console.error('Abundance expense edit:',e);res.status(500).json({error:'ویرایش خرید انجام نشد.'});}
  finally{client.release();}
});

// Delete a purchase in the currently open day of the active abundance game.
app.delete('/api/abundance/expense/:id', requireAuth, async (req,res) => {
  const id=String(req.params.id||'');
  if(!/^[0-9]{1,20}$/.test(id)) return res.status(400).json({error:'شناسه خرید معتبر نیست.'});
  const client=await pool.connect();
  try{
    await client.query('BEGIN');
    const sr=await client.query("SELECT * FROM abundance_game_sessions WHERE user_id=$1 AND status='active' FOR UPDATE",[req.user.id]);
    if(!sr.rowCount){await client.query('ROLLBACK');return res.status(409).json({error:'بازی فعالی وجود ندارد.'});}
    const game=sr.rows[0];
    const er=await client.query(
      "SELECT l.id,l.day_id,d.day_number,d.status AS day_status FROM abundance_game_ledger l JOIN abundance_game_days d ON d.id=l.day_id WHERE l.id=$1 AND l.user_id=$2 AND l.session_id=$3 AND l.entry_type='spend' FOR UPDATE",
      [id,req.user.id,game.id]
    );
    if(!er.rowCount){await client.query('ROLLBACK');return res.status(404).json({error:'خرید پیدا نشد.'});}
    const entry=er.rows[0];
    if(entry.day_status!=='open'||Number(entry.day_number)!==Number(game.current_day)){await client.query('ROLLBACK');return res.status(409).json({error:'فقط خریدهای روز جاری قابل حذف هستند.'});}
    await client.query('DELETE FROM abundance_game_ledger WHERE id=$1',[id]);
    const day=await client.query("UPDATE abundance_game_days SET spent_amount=COALESCE((SELECT SUM(amount) FROM abundance_game_ledger WHERE day_id=$1 AND entry_type='spend'),0) WHERE id=$1 RETURNING spent_amount::text,allocated_amount::text",[entry.day_id]);
    await client.query('COMMIT');
    const spent=day.rows[0].spent_amount,dailyBudget=day.rows[0].allocated_amount;
    res.json({ok:true,data:{currentDay:Number(game.current_day),spent,dailyBudget,remaining:(BigInt(dailyBudget)-BigInt(spent)).toString()}});
  }catch(e){await client.query('ROLLBACK');console.error('Abundance expense delete:',e);res.status(500).json({error:'حذف خرید انجام نشد.'});}
  finally{client.release();}
});


app.post('/api/ai/chat', requireAuth, aiLimiter, async (req, res) => {
  try {
    const message = String(req.body.message || '').trim();

    if (!message || message.length > 4000) {
      return res.status(400).json({
        error: 'پیام باید بین ۱ تا ۴۰۰۰ نویسه باشد.'
      });
    }

    if (!process.env.GROQ_API_KEY) {
      return res.status(503).json({
        error: 'کلید سرویس هوش مصنوعی در سرور تنظیم نشده است.'
      });
    }

    const upstream = await fetch(
      'https://api.groq.com/openai/v1/chat/completions',
      {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${process.env.GROQ_API_KEY}`,
          'Content-Type': 'application/json'
        },
        signal: AbortSignal.timeout(90000),
        body: JSON.stringify({
          model: process.env.GROQ_MODEL || 'openai/gpt-oss-20b',
          messages: [
            {
              role: 'system',
              content: 'تو دستیار فارسی‌زبان برنامه دنیای فراوانی هستی. پاسخ‌ها مفید، محترمانه و ایمن باشند. درباره امور مالی وعده قطعی نده.'
            },
            {
              role: 'user',
              content: message
            }
          ],
          temperature: 0.6,
          max_tokens: 700
        })
      }
    );

    const data = await upstream.json();

    if (!upstream.ok) {
      console.error('AI provider error', upstream.status);
      return res.status(502).json({
        error: 'سرویس هوش مصنوعی موقتاً پاسخ‌گو نیست.'
      });
    }

    res.json({
      data: {
        answer: data.choices?.[0]?.message?.content || 'پاسخی دریافت نشد.'
      }
    });

  } catch (e) {
    console.error(e);
    res.status(502).json({
      error: 'ارتباط با سرویس هوش مصنوعی برقرار نشد.'
    });
  }
});



// Web-search AI assistant with private per-user conversation history.
app.get('/api/ai/web/conversations', requireAuth, async (req, res) => {
  try {
    const r = await pool.query(`
      SELECT c.id, c.title, c.created_at, c.updated_at,
        (SELECT message FROM ai_messages m
         WHERE m.conversation_id=c.id
         ORDER BY m.created_at DESC LIMIT 1) AS last_message
      FROM ai_conversations c
      WHERE c.user_id=$1
      ORDER BY c.updated_at DESC
      LIMIT 100
    `, [req.user.id]);

    res.json({ data: r.rows });
  } catch (e) {
    console.error('AI conversation list failed:', e);
    res.status(500).json({ error: 'دریافت تاریخچه گفت‌وگوها انجام نشد.' });
  }
});

app.get('/api/ai/web/conversations/:id', requireAuth, async (req, res) => {
  try {
    const r = await pool.query(`
      SELECT m.id, m.sender_role, m.message, m.sources, m.created_at
      FROM ai_messages m
      JOIN ai_conversations c ON c.id=m.conversation_id
      WHERE c.id=$1 AND c.user_id=$2
      ORDER BY m.created_at ASC
      LIMIT 300
    `, [req.params.id, req.user.id]);

    const owner = await pool.query(
      'SELECT id FROM ai_conversations WHERE id=$1 AND user_id=$2',
      [req.params.id, req.user.id]
    );

    if (!owner.rowCount) {
      return res.status(404).json({ error: 'گفت‌وگو پیدا نشد.' });
    }

    res.json({ data: r.rows });
  } catch (e) {
    console.error('AI conversation read failed:', e);
    res.status(500).json({ error: 'دریافت گفت‌وگو انجام نشد.' });
  }
});

app.post('/api/ai/web/chat', requireAuth, aiLimiter, async (req, res) => {
  try {
    const message = String(req.body.message || '').trim();
    const conversationId = req.body.conversationId
      ? String(req.body.conversationId)
      : '';

    if (!message || message.length > 4000) {
      return res.status(400).json({
        error: 'پیام باید بین ۱ تا ۴۰۰۰ نویسه باشد.'
      });
    }

    if (conversationId && !/^\d+$/.test(conversationId)) {
      return res.status(400).json({ error: 'شناسه گفت‌وگو معتبر نیست.' });
    }

    if (!process.env.GROQ_API_KEY) {
      return res.status(503).json({
        error: 'کلید سرویس هوش مصنوعی در سرور تنظیم نشده است.'
      });
    }

    let conversation = null;
    let history = [];

    if (conversationId) {
      const owner = await pool.query(
        'SELECT id, title FROM ai_conversations WHERE id=$1 AND user_id=$2',
        [conversationId, req.user.id]
      );

      if (!owner.rowCount) {
        return res.status(404).json({ error: 'گفت‌وگو پیدا نشد.' });
      }

      conversation = owner.rows[0];

      const previous = await pool.query(`
        SELECT sender_role, message
        FROM ai_messages
        WHERE conversation_id=$1
        ORDER BY created_at DESC
        LIMIT 12
      `, [conversationId]);

      history = previous.rows.reverse().map(row => ({
        role: row.sender_role === 'assistant' ? 'assistant' : 'user',
        content: row.message
      }));
    }

    const input = [
      ...history,
      { role: 'user', content: message }
    ];

    const upstream = await fetch(
      'https://api.groq.com/openai/v1/chat/completions',
      {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${process.env.GROQ_API_KEY}`,
          'Content-Type': 'application/json'
        },
        signal: AbortSignal.timeout(90000),
        body: JSON.stringify({
          model: process.env.GROQ_MODEL || 'openai/gpt-oss-20b',
          messages: [
            {
              role: 'system',
              content: [
                'تو دستیار فارسی‌زبان برنامه دنیای فراوانی هستی.',
                'به فارسی روان، دقیق، محترمانه و کاربردی پاسخ بده.',
                'درباره بازی فراوانی، بازی مونوپولی، برنامه‌ریزی هدف‌ها و مسیرهای موفقیت راهنمایی کن.',
                'اطلاعات مستند را از باورها، تجربه‌های شخصی و ادعاهای اثبات‌نشده جدا کن.',
                'قانون جذب را یک باور یا روش انگیزشی معرفی کن، نه قانون علمی اثبات‌شده.',
                'موفقیت مالی یا جذب خواسته‌ها را تضمین نکن و ریسک تصمیم‌های مالی را توضیح بده.',
                'هرگز منبع، آمار یا لینک ساختگی ارائه نکن.',
                'اگر از اطلاعات روز مطمئن نیستی، محدودیت دانسته‌هایت را بیان کن.'
              ].join(' ')
            },
            ...input
          ],
          max_completion_tokens: 1800,
          stream: false
        })
      }
    );

    const result = await upstream.json();

    if (!upstream.ok) {
      console.error(
        'Groq Chat Completions API error:',
        upstream.status,
        JSON.stringify(result).slice(0, 1200)
      );
      return res.status(502).json({
        error: 'سرویس هوش مصنوعی موقتاً پاسخ‌گو نیست. تنظیم کلید، مدل و سهمیه Groq باید بررسی شود.'
      });
    }

    let answer = String(
      result.choices?.[0]?.message?.content || ''
    ).trim();

    // Groq chat endpoint در این نسخه جست‌وجوی وب OpenAI را اجرا نمی‌کند.
    const sources = [];

    if (!answer) {
      return res.status(502).json({
        error: 'پاسخ قابل‌نمایشی از هوش مصنوعی دریافت نشد.'
      });
    }

    const client = await pool.connect();
    let savedConversationId;

    try {
      await client.query('BEGIN');

      if (conversation) {
        savedConversationId = conversation.id;
      } else {
        const created = await client.query(`
          INSERT INTO ai_conversations(user_id, title)
          VALUES($1,$2)
          RETURNING id
        `, [req.user.id, message.slice(0, 100)]);

        savedConversationId = created.rows[0].id;
      }

      await client.query(`
        INSERT INTO ai_messages(conversation_id, sender_role, message)
        VALUES($1,'user',$2)
      `, [savedConversationId, message]);

      await client.query(`
        INSERT INTO ai_messages(conversation_id, sender_role, message, sources)
        VALUES($1,'assistant',$2,$3::jsonb)
      `, [savedConversationId, answer, JSON.stringify(sources)]);

      await client.query(
        'UPDATE ai_conversations SET updated_at=NOW() WHERE id=$1',
        [savedConversationId]
      );

      await client.query('COMMIT');
    } catch (dbError) {
      await client.query('ROLLBACK');
      throw dbError;
    } finally {
      client.release();
    }

    res.json({
      data: {
        conversationId: String(savedConversationId),
        answer,
        sources
      }
    });
  } catch (e) {
    console.error('Web AI request failed:', e);
    res.status(502).json({
      error: 'ارتباط با دستیار هوشمند برقرار نشد. کمی بعد دوباره تلاش کنید.'
    });
  }
});

// User and admin support conversations.
app.post('/api/support/threads', requireAuth, async (req, res) => {
  const subject = String(req.body.subject || '').trim().slice(0, 180);
  const message = String(req.body.message || '').trim();

  if (!message || message.length > 5000) {
    return res.status(400).json({ error: 'متن سؤال باید بین ۱ تا ۵۰۰۰ نویسه باشد.' });
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const thread = await client.query(
      `INSERT INTO support_threads(user_id, subject)
       VALUES($1,$2) RETURNING id, subject, status, created_at, updated_at`,
      [req.user.id, subject || message.slice(0, 80)]
    );

    const savedMessage = await client.query(
      `INSERT INTO support_messages(thread_id, sender_id, sender_role, message)
       VALUES($1,$2,'user',$3)
       RETURNING id, sender_role, message, created_at`,
      [thread.rows[0].id, req.user.id, message]
    );

    await client.query('COMMIT');
    res.status(201).json({
      data: { ...thread.rows[0], messages: savedMessage.rows }
    });
  } catch (e) {
    await client.query('ROLLBACK');
    console.error('Support thread creation failed:', e);
    res.status(500).json({ error: 'ثبت سؤال انجام نشد.' });
  } finally {
    client.release();
  }
});

app.get('/api/support/threads', requireAuth, async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT t.id, t.subject, t.status, t.created_at, t.updated_at,
        (SELECT message FROM support_messages m
         WHERE m.thread_id=t.id ORDER BY m.created_at DESC LIMIT 1) AS last_message
       FROM support_threads t
       WHERE t.user_id=$1
       ORDER BY t.updated_at DESC
       LIMIT 100`,
      [req.user.id]
    );
    res.json({ data: result.rows });
  } catch (e) {
    console.error('Support thread list failed:', e);
    res.status(500).json({ error: 'دریافت فهرست سؤال‌ها انجام نشد.' });
  }
});

app.get('/api/admin/support/threads', requireAuth, requireAdmin, async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT t.id, t.user_id, t.subject, t.status, t.created_at, t.updated_at,
        u.display_name, u.email, u.username,
        (SELECT message FROM support_messages m
         WHERE m.thread_id=t.id ORDER BY m.created_at DESC LIMIT 1) AS last_message
       FROM support_threads t
       JOIN users u ON u.id=t.user_id
       ORDER BY
         CASE WHEN t.status='waiting_admin' THEN 0 ELSE 1 END,
         t.updated_at DESC
       LIMIT 300`
    );
    res.json({ data: result.rows });
  } catch (e) {
    console.error('Admin support list failed:', e);
    res.status(500).json({ error: 'دریافت سؤال‌های کاربران انجام نشد.' });
  }
});

app.get('/api/support/threads/:id/messages', requireAuth, async (req, res) => {
  try {
    const id = String(req.params.id);
    if (!/^[0-9]+$/.test(id)) {
      return res.status(400).json({ error: 'شناسه گفت‌وگو معتبر نیست.' });
    }

    const thread = await pool.query(
      'SELECT id, user_id, subject, status FROM support_threads WHERE id=$1',
      [id]
    );

    if (!thread.rowCount) {
      return res.status(404).json({ error: 'گفت‌وگو پیدا نشد.' });
    }

    if (req.user.role !== 'admin' && String(thread.rows[0].user_id) !== String(req.user.id)) {
      return res.status(403).json({ error: 'اجازه مشاهده این گفت‌وگو را ندارید.' });
    }

    const messages = await pool.query(
      `SELECT id, sender_role, message, created_at
       FROM support_messages
       WHERE thread_id=$1
       ORDER BY created_at ASC
       LIMIT 500`,
      [id]
    );

    res.json({ data: { thread: thread.rows[0], messages: messages.rows } });
  } catch (e) {
    console.error('Support messages read failed:', e);
    res.status(500).json({ error: 'دریافت پیام‌ها انجام نشد.' });
  }
});

app.post('/api/support/threads/:id/messages', requireAuth, async (req, res) => {
  const id = String(req.params.id);
  const message = String(req.body.message || '').trim();

  if (!/^[0-9]+$/.test(id)) {
    return res.status(400).json({ error: 'شناسه گفت‌وگو معتبر نیست.' });
  }
  if (!message || message.length > 5000) {
    return res.status(400).json({ error: 'متن پیام باید بین ۱ تا ۵۰۰۰ نویسه باشد.' });
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const thread = await client.query(
      'SELECT id, user_id, status FROM support_threads WHERE id=$1 FOR UPDATE',
      [id]
    );

    if (!thread.rowCount) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'گفت‌وگو پیدا نشد.' });
    }

    const isAdmin = req.user.role === 'admin';
    if (!isAdmin && String(thread.rows[0].user_id) !== String(req.user.id)) {
      await client.query('ROLLBACK');
      return res.status(403).json({ error: 'اجازه ارسال پیام در این گفت‌وگو را ندارید.' });
    }

    const senderRole = isAdmin ? 'admin' : 'user';

    const saved = await client.query(
      `INSERT INTO support_messages(thread_id, sender_id, sender_role, message)
       VALUES($1,$2,$3,$4)
       RETURNING id, sender_role, message, created_at`,
      [id, req.user.id, senderRole, message]
    );

    const nextStatus = isAdmin ? 'waiting_user' : 'waiting_admin';
    await client.query(
      'UPDATE support_threads SET status=$2, updated_at=NOW() WHERE id=$1',
      [id, nextStatus]
    );

    await client.query('COMMIT');
    res.status(201).json({ data: { message: saved.rows[0], status: nextStatus } });
  } catch (e) {
    await client.query('ROLLBACK');
    console.error('Support message send failed:', e);
    res.status(500).json({ error: 'ارسال پیام انجام نشد.' });
  } finally {
    client.release();
  }
});

// File uploads: admin only.
const uploadDir = path.join(__dirname, 'uploads');
fs.mkdirSync(uploadDir, { recursive: true });

// New uploads are temporarily held in memory and then sent to private Supabase Storage.
// Existing local files remain available for backward compatibility.
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 50 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    const ext = path.extname(file.originalname || '').toLowerCase();
    const mediaTypes = {
      '.mp3':'audio/mpeg', '.m4a':'audio/mp4', '.aac':'audio/aac',
      '.wav':'audio/wav', '.ogg':'audio/ogg', '.oga':'audio/ogg',
      '.opus':'audio/opus', '.flac':'audio/flac',
      '.mp4':'video/mp4', '.m4v':'video/mp4', '.mov':'video/quicktime',
      '.webm':'video/webm', '.mkv':'video/x-matroska', '.3gp':'video/3gpp'
    };
    let mime = (file.mimetype || '').toLowerCase();
    if ((!mime || mime === 'application/octet-stream') && mediaTypes[ext]) {
      mime = mediaTypes[ext];
      file.mimetype = mime;
    }
    const allowed = /^(application\/(pdf|epub\+zip|msword|vnd\.openxmlformats-officedocument\.wordprocessingml\.document)|text\/plain|audio\/|video\/|image\/)/.test(mime);
    cb(allowed ? null : new Error('نوع فایل پشتیبانی نمی‌شود.'), allowed);
  }
});

function contentFields(row){return {id:row.id,title:row.title||row.original_name,original_name:row.original_name,description:row.description||'',category:row.category||'general',mime_type:row.mime_type,size_bytes:Number(row.size_bytes||0),published:!!row.published,body_text:row.body_text||null,created_at:row.created_at,updated_at:row.updated_at};}

app.post('/api/admin/content', requireAuth, requireAdmin, (req,res)=>upload.single('file')(req,res,async err=>{
  if(err)return res.status(400).json({error:err.message||'بارگذاری فایل ناموفق بود.'});
  if(!req.file)return res.status(400).json({error:'فایلی ارسال نشده است.'});

  const id = crypto.randomUUID();
  const storageKey = `supabase/${id}`;
  let objectUploaded = false;

  try {
    const original = path.basename(req.file.originalname).slice(0,180);
    const title = String(req.body.title||original).trim().slice(0,180)||original;
    const description = String(req.body.description||'').trim().slice(0,2000);
    const category = String(req.body.category||'general').trim().slice(0,40)||'general';
    const published = String(req.body.published||'false')==='true';

    await s3.send(new PutObjectCommand({
      Bucket: storageBucket,
      Key: storageKey,
      Body: req.file.buffer,
      ContentType: req.file.mimetype
    }));
    objectUploaded = true;

    const r = await pool.query(
      'INSERT INTO content(id,original_name,stored_name,mime_type,size_bytes,uploaded_by,title,description,category,published) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING *',
      [id,original,storageKey,req.file.mimetype,req.file.size,req.user.id,title,description,category,published]
    );

    res.status(201).json({data:contentFields(r.rows[0])});
  } catch(e) {
    if (objectUploaded) {
      try {
        await s3.send(new DeleteObjectCommand({Bucket:storageBucket,Key:storageKey}));
      } catch(cleanupError) {
        console.error('Supabase upload cleanup failed:',cleanupError);
      }
    }
    console.error('Supabase content upload failed:',e);
    res.status(500).json({error:'بارگذاری یا ثبت اطلاعات فایل ناموفق بود.'});
  }
}));
// Admin can also publish text-only lessons without uploading a file.
app.post('/api/admin/content/text', requireAuth, requireAdmin, async (req,res)=>{
  try{
    const title=String(req.body.title||'').trim().slice(0,180), body=String(req.body.body_text||'').trim();
    if(!title||!body||body.length>100000)return res.status(400).json({error:'عنوان و متن درس (حداکثر ۱۰۰ هزار نویسه) لازم است.'});
    const id=crypto.randomUUID(), description=String(req.body.description||'').trim().slice(0,2000), category=String(req.body.category||'course').slice(0,40);
    const published=req.body.published===true;
    const r=await pool.query("INSERT INTO content(id,original_name,stored_name,mime_type,size_bytes,uploaded_by,title,description,category,published,body_text) VALUES($1,$2,NULL,'text/plain',$3,$4,$5,$6,$7,$8,$9) RETURNING *",[id,title,Buffer.byteLength(body,'utf8'),req.user.id,title,description,category,published,body]);
    res.status(201).json({data:contentFields(r.rows[0])});
  }catch(e){console.error(e);res.status(500).json({error:'ثبت درس متنی انجام نشد.'});}
});
app.get('/api/admin/content', requireAuth, requireAdmin, async (req,res)=>{
  const r=await pool.query('SELECT * FROM content ORDER BY created_at DESC LIMIT 300');res.json({data:r.rows.map(contentFields)});
});
app.patch('/api/admin/content/:id', requireAuth, requireAdmin, async (req,res)=>{
  try{
    const published=typeof req.body.published==='boolean'?req.body.published:null;
    const title=req.body.title===undefined?null:String(req.body.title).trim().slice(0,180);
    const description=req.body.description===undefined?null:String(req.body.description).trim().slice(0,2000);
    const category=req.body.category===undefined?null:String(req.body.category).trim().slice(0,40);
    const bodyText=req.body.body_text===undefined?null:String(req.body.body_text);
    if(bodyText!==null&&bodyText.length>100000)return res.status(413).json({error:'متن درس بیش از حد مجاز است.'});
    if(published===null&&title===null&&description===null&&category===null&&bodyText===null)return res.status(400).json({error:'تغییری ارسال نشده است.'});
    const r=await pool.query('UPDATE content SET title=COALESCE($2,title),description=COALESCE($3,description),category=COALESCE($4,category),published=COALESCE($5,published),body_text=COALESCE($6,body_text),updated_at=NOW() WHERE id=$1 RETURNING *',[req.params.id,title,description,category,published,bodyText]);
    if(!r.rowCount)return res.status(404).json({error:'محتوا پیدا نشد.'});res.json({data:contentFields(r.rows[0])});
  }catch(e){console.error(e);res.status(500).json({error:'ویرایش محتوا انجام نشد.'});}
});
app.delete('/api/admin/content/:id', requireAuth, requireAdmin, async (req,res)=>{
  try {
    const found = await pool.query(
      'SELECT stored_name FROM content WHERE id=$1',
      [req.params.id]
    );
    if (!found.rowCount) return res.status(404).json({error:'محتوا پیدا نشد.'});

    const storedName = found.rows[0].stored_name;

    if (storedName && storedName.startsWith('supabase/')) {
      await s3.send(new DeleteObjectCommand({
        Bucket: storageBucket,
        Key: storedName
      }));
    } else if (storedName) {
      await fs.promises.unlink(path.join(uploadDir,storedName)).catch(err=>{
        if (err.code !== 'ENOENT') throw err;
      });
    }

    await pool.query('DELETE FROM content WHERE id=$1',[req.params.id]);
    res.json({ok:true});
  } catch(e) {
    console.error('Content deletion failed:',e);
    res.status(500).json({error:'حذف محتوا انجام نشد.'});
  }
});
// Regular users receive only published lessons. Drafts are invisible at the API layer.
app.get('/api/content', requireAuth, async (req,res)=>{
  const r=await pool.query('SELECT * FROM content WHERE published=TRUE ORDER BY created_at DESC LIMIT 300');res.json({data:r.rows.map(contentFields)});
});

// لینک کوتاه‌مدت مخصوص پخش صوت و ویدئو
// Online book library: chapter 0 is the introduction.
app.get('/api/books/:bookId/chapters', requireAuth, async (req, res) => {
  try {
    const bookId = String(req.params.bookId || '').trim();
    if (!/^[a-z0-9_-]{1,80}$/i.test(bookId)) return res.status(400).json({error:'شناسه کتاب نامعتبر است.'});
    const admin = req.user.role === 'admin';
    const r = await pool.query(
      'SELECT chapter_number,title,published,updated_at FROM book_chapters WHERE book_id=$1 AND ($2=TRUE OR published=TRUE) ORDER BY chapter_number',
      [bookId, admin]
    );
    res.json({data:r.rows});
  } catch(e) {
    console.error('Book chapter list failed:',e);
    res.status(500).json({error:'دریافت فهرست کتاب انجام نشد.'});
  }
});

app.get('/api/books/:bookId/chapters/:chapterNumber', requireAuth, async (req, res) => {
  try {
    const bookId = String(req.params.bookId || '').trim();
    const number = Number(req.params.chapterNumber);
    if (!/^[a-z0-9_-]{1,80}$/i.test(bookId) || !Number.isInteger(number) || number < 0 || number > 1000)
      return res.status(400).json({error:'مشخصات فصل نامعتبر است.'});
    const r = await pool.query(
      'SELECT chapter_number,title,body_text,published,updated_at FROM book_chapters WHERE book_id=$1 AND chapter_number=$2 AND (published=TRUE OR $3=TRUE)',
      [bookId, number, req.user.role === 'admin']
    );
    if (!r.rowCount) return res.status(404).json({error:'این بخش منتشر نشده یا وجود ندارد.'});
    res.json({data:r.rows[0]});
  } catch(e) {
    console.error('Book chapter read failed:',e);
    res.status(500).json({error:'دریافت متن فصل انجام نشد.'});
  }
});

app.put('/api/admin/books/:bookId/chapters/:chapterNumber', requireAuth, requireAdmin, async (req, res) => {
  try {
    const bookId = String(req.params.bookId || '').trim();
    const number = Number(req.params.chapterNumber);
    const title = String(req.body.title || '').trim().slice(0,180);
    const body = typeof req.body.body_text === 'string' ? req.body.body_text : '';
    const published = typeof req.body.published === 'boolean' ? req.body.published : false;
    if (!/^[a-z0-9_-]{1,80}$/i.test(bookId) || !Number.isInteger(number) || number < 0 || number > 1000)
      return res.status(400).json({error:'شناسه کتاب یا شماره فصل نامعتبر است.'});
    if (!title || !body.trim() || body.length > 100000)
      return res.status(400).json({error:'عنوان و متن فصل لازم است؛ حداکثر متن ۱۰۰ هزار نویسه است.'});
    const r = await pool.query(
      `INSERT INTO book_chapters(id,book_id,chapter_number,title,body_text,published,updated_by)
       VALUES($1,$2,$3,$4,$5,$6,$7)
       ON CONFLICT(book_id,chapter_number) DO UPDATE SET
       title=EXCLUDED.title,body_text=EXCLUDED.body_text,published=EXCLUDED.published,
       updated_by=EXCLUDED.updated_by,updated_at=NOW()
       RETURNING chapter_number,title,published,updated_at`,
      [crypto.randomUUID(),bookId,number,title,body,published,req.user.id]
    );
    res.json({data:r.rows[0]});
  } catch(e) {
    console.error('Book chapter save failed:',e);
    res.status(500).json({error:'ذخیره فصل انجام نشد.'});
  }
});

app.get('/api/content/:id/stream-url', requireAuth, async (req, res) => {
  try {
    const r = await pool.query(
      "SELECT id,stored_name,mime_type FROM content WHERE id=$1 AND (published=TRUE OR $2='admin')",
      [req.params.id, req.user.role]
    );
    if (!r.rowCount) return res.status(404).json({error:'محتوا پیدا نشد.'});

    const f = r.rows[0];
    const mime = String(f.mime_type || '');
    if (!f.stored_name || !(mime.startsWith('audio/') || mime.startsWith('video/'))) {
      return res.status(400).json({error:'این فایل برای پخش مستقیم صوتی یا تصویری نیست.'});
    }

    const accessToken = jwt.sign(
      {
        sub: String(req.user.id),
        contentId: String(req.params.id),
        purpose: 'media-stream'
      },
      process.env.JWT_SECRET,
      {expiresIn:'10m', issuer:'donyae-faravani'}
    );

    res.setHeader('Cache-Control','no-store');
    return res.json({data:{accessToken,expiresIn:600}});
  } catch (e) {
    console.error('Create media stream URL failed:',e);
    return res.status(500).json({error:'ساخت نشانی پخش انجام نشد.'});
  }
});

// پخش مستقیم فایل با پشتیبانی از درخواست‌های Range برای جلو و عقب بردن
app.get('/api/content/:id/stream', async (req, res) => {
  try {
    const payload = jwt.verify(
      String(req.query.access || ''),
      process.env.JWT_SECRET,
      {issuer:'donyae-faravani'}
    );

    if (
      payload.purpose !== 'media-stream' ||
      !payload.sub ||
      String(payload.contentId) !== String(req.params.id)
    ) {
      return res.status(401).json({error:'نشانی پخش معتبر نیست.'});
    }

    const userResult = await pool.query(
      'SELECT role,disabled FROM users WHERE id=$1',
      [payload.sub]
    );
    if (!userResult.rowCount || userResult.rows[0].disabled) {
      return res.status(401).json({error:'حساب کاربری معتبر نیست.'});
    }

    const contentResult = await pool.query(
      "SELECT * FROM content WHERE id=$1 AND (published=TRUE OR $2='admin')",
      [req.params.id,userResult.rows[0].role]
    );
    if (!contentResult.rowCount) {
      return res.status(404).json({error:'محتوا پیدا نشد یا منتشر نشده است.'});
    }

    const f = contentResult.rows[0];
    const mime = String(f.mime_type || '');
    if (!f.stored_name || !(mime.startsWith('audio/') || mime.startsWith('video/'))) {
      return res.status(400).json({error:'نوع فایل قابل پخش نیست.'});
    }

    const isSupabase = f.stored_name.startsWith('supabase/');
    let totalSize;

    if (isSupabase) {
      const head = await s3.send(new HeadObjectCommand({
        Bucket: storageBucket,
        Key: f.stored_name
      }));
      totalSize = Number(head.ContentLength);
    } else {
      const file = path.join(uploadDir,f.stored_name);
      const stat = await fs.promises.stat(file);
      if (!stat.isFile()) return res.status(404).json({error:'فایل پیدا نشد.'});
      totalSize = stat.size;
    }

    if (!Number.isSafeInteger(totalSize) || totalSize < 0) {
      return res.status(404).json({error:'اندازه فایل معتبر نیست.'});
    }

    res.setHeader('Content-Type',mime);
    res.setHeader('Accept-Ranges','bytes');
    res.setHeader('Cache-Control','private, no-store');
    res.setHeader('X-Content-Type-Options','nosniff');
    res.setHeader(
      'Content-Disposition',
      `inline; filename*=UTF-8''${encodeURIComponent(f.original_name || 'media')}`
    );

    const range = req.headers.range;
    let start = 0;
    let end = totalSize - 1;
    let partial = false;

    if (range) {
      const match = /^bytes=(\d*)-(\d*)$/.exec(range);
      if (!match || (!match[1] && !match[2])) {
        res.setHeader('Content-Range',`bytes */${totalSize}`);
        return res.status(416).end();
      }

      if (!match[1]) {
        const suffix = Number(match[2]);
        if (!Number.isSafeInteger(suffix) || suffix <= 0) {
          res.setHeader('Content-Range',`bytes */${totalSize}`);
          return res.status(416).end();
        }
        start = Math.max(totalSize - suffix,0);
      } else {
        start = Number(match[1]);
        end = match[2] ? Number(match[2]) : totalSize - 1;
      }

      end = Math.min(end,totalSize - 1);

      if (
        !Number.isSafeInteger(start) ||
        !Number.isSafeInteger(end) ||
        start < 0 ||
        start >= totalSize ||
        end < start
      ) {
        res.setHeader('Content-Range',`bytes */${totalSize}`);
        return res.status(416).end();
      }

      partial = true;
    }

    let source;
    if (isSupabase) {
      const command = new GetObjectCommand({
        Bucket: storageBucket,
        Key: f.stored_name,
        ...(partial ? {Range:`bytes=${start}-${end}`} : {})
      });
      const object = await s3.send(command);
      source = object.Body;
    } else {
      const file = path.join(uploadDir,f.stored_name);
      source = partial
        ? fs.createReadStream(file,{start,end})
        : fs.createReadStream(file);
    }

    if (partial) {
      res.status(206);
      res.setHeader('Content-Range',`bytes ${start}-${end}/${totalSize}`);
      res.setHeader('Content-Length',end - start + 1);
    } else {
      res.setHeader('Content-Length',totalSize);
    }

    source.on('error',err=>{
      console.error('Media stream error:',err);
      if (!res.headersSent) res.status(500).end();
      else res.destroy(err);
    });

    return source.pipe(res);
  } catch (e) {
    if (e.name === 'JsonWebTokenError' || e.name === 'TokenExpiredError') {
      return res.status(401).json({error:'نشانی پخش نامعتبر یا منقضی شده است.'});
    }
    console.error('Media streaming failed:',e);
    if (!res.headersSent) return res.status(500).json({error:'خطا در پخش فایل.'});
    return res.destroy(e);
  }
});


app.get('/api/content/:id/download', requireAuth, async (req,res)=>{
  try {
    const r = await pool.query(
      "SELECT * FROM content WHERE id=$1 AND (published=TRUE OR $2='admin')",
      [req.params.id,req.user.role]
    );

    if (!r.rowCount) {
      return res.status(404).json({error:'محتوا پیدا نشد.'});
    }

    const f = r.rows[0];

    if (!f.stored_name) {
      return res.status(400).json({error:'این درس متنی است و فایل جداگانه ندارد.'});
    }

    res.setHeader('Content-Type',f.mime_type || 'application/octet-stream');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename*=UTF-8''${encodeURIComponent(f.original_name || 'download')}`
    );
    res.setHeader('Cache-Control','private, no-store');
    res.setHeader('X-Content-Type-Options','nosniff');

    if (f.stored_name.startsWith('supabase/')) {
      const object = await s3.send(new GetObjectCommand({
        Bucket: storageBucket,
        Key: f.stored_name
      }));

      if (object.ContentLength !== undefined) {
        res.setHeader('Content-Length',object.ContentLength);
      }

      if (!object.Body) {
        return res.status(404).json({error:'فایل در فضای ذخیره‌سازی پیدا نشد.'});
      }

      object.Body.on('error',err=>{
        console.error('Supabase download stream error:',err);
        if (!res.headersSent) res.status(500).end();
        else res.destroy(err);
      });

      return object.Body.pipe(res);
    }

    const file = path.join(uploadDir,f.stored_name);

    try {
      await fs.promises.access(file);
    } catch {
      return res.status(404).json({error:'فایل روی سرور موجود نیست.'});
    }

    const stat = await fs.promises.stat(file);
    res.setHeader('Content-Length',stat.size);

    const source = fs.createReadStream(file);
    source.on('error',err=>{
      console.error('Local download stream error:',err);
      if (!res.headersSent) res.status(500).end();
      else res.destroy(err);
    });

    return source.pipe(res);
  } catch(e) {
    console.error('Content download failed:',e);
    if (!res.headersSent) {
      return res.status(500).json({error:'دانلود فایل انجام نشد.'});
    }
    return res.destroy(e);
  }
});
app.use((err, req, res, next) => {
  console.error(err);
  res.status(500).json({ error: 'خطای داخلی سرور.' });
});

const port = Number(process.env.PORT || 8080);

initDb()
  .then(async () => {
    await migrateContentSchema();
    await migrateBookLibrarySchema();
    await migrateSupportSchema();
    await migrateAiSchema();
    await migrateAbundanceGameSchema();
    app.listen(port, () => {
      console.log(`Donyae Faravani API listening on ${port}`);
      let settlementRunning = false;
      const runAbundanceSettlement = async () => {
        if (settlementRunning) return;
        settlementRunning = true;
        try {
          await settleAllAbundanceGames();
        } finally {
          settlementRunning = false;
        }
      };
      runAbundanceSettlement().catch(e => console.error('Initial abundance settlement:', e));
      setInterval(() => {
        runAbundanceSettlement().catch(e => console.error('Scheduled abundance settlement:', e));
      }, 30000);
    });
  })
  .catch(e => {
    console.error('Database initialization failed', e);
    process.exit(1);
  });
