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
const fs = require('fs');
const path = require('path');

const required = ['DATABASE_URL', 'JWT_SECRET', 'ADMIN_BOOTSTRAP_KEY'];
for (const key of required) if (!process.env[key]) throw new Error(`Missing required environment variable: ${key}`);
if (process.env.JWT_SECRET.length < 32) throw new Error('JWT_SECRET must be at least 32 characters');
const pool = new Pool({ connectionString: process.env.DATABASE_URL, ssl: process.env.DATABASE_URL.includes('localhost') ? false : { rejectUnauthorized: true } });
const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);
app.use(helmet());
const origins = (process.env.CORS_ORIGINS || '').split(',').map(x => x.trim()).filter(Boolean);
app.use(cors({ origin: origins.length ? origins : false, methods: ['GET','POST','DELETE'], allowedHeaders: ['Content-Type','Authorization'] }));
app.use(express.json({ limit: '32kb' }));
app.use('/api/', rateLimit({ windowMs: 15 * 60 * 1000, limit: 180, standardHeaders: 'draft-7', legacyHeaders: false }));
const authLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 12, standardHeaders: 'draft-7', legacyHeaders: false, message: { error: 'تعداد تلاش‌ها زیاد است؛ کمی بعد دوباره تلاش کنید.' } });
const aiLimiter = rateLimit({ windowMs: 60 * 1000, limit: 10, standardHeaders: 'draft-7', legacyHeaders: false });

async function initDb() {
  await pool.query(`CREATE TABLE IF NOT EXISTS users (
    id BIGSERIAL PRIMARY KEY, email TEXT UNIQUE NOT NULL, password_hash TEXT NOT NULL,
    display_name TEXT NOT NULL, role TEXT NOT NULL DEFAULT 'user' CHECK (role IN ('user','admin')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), disabled BOOLEAN NOT NULL DEFAULT FALSE
  )`);
  await pool.query(`CREATE TABLE IF NOT EXISTS content (
    id UUID PRIMARY KEY, original_name TEXT NOT NULL, stored_name TEXT NOT NULL,
    mime_type TEXT NOT NULL, size_bytes BIGINT NOT NULL, uploaded_by BIGINT REFERENCES users(id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`);
}
function signToken(user) { return jwt.sign({ sub: String(user.id), role: user.role }, process.env.JWT_SECRET, { expiresIn: '7d', issuer: 'donyae-faravani' }); }
async function requireAuth(req,res,next) {
  try {
    const h = req.headers.authorization || ''; if (!h.startsWith('Bearer ')) return res.status(401).json({error:'ابتدا وارد حساب شوید.'});
    const payload = jwt.verify(h.slice(7), process.env.JWT_SECRET, { issuer:'donyae-faravani' });
    const r = await pool.query('SELECT id,email,display_name,role,disabled FROM users WHERE id=$1', [payload.sub]);
    if (!r.rowCount || r.rows[0].disabled) return res.status(401).json({error:'حساب معتبر نیست.'});
    req.user = r.rows[0]; next();
  } catch (_) { return res.status(401).json({error:'نشست نامعتبر یا منقضی شده است.'}); }
}
function requireAdmin(req,res,next) { if (!req.user || req.user.role !== 'admin') return res.status(403).json({error:'دسترسی مدیر لازم است.'}); next(); }
function cleanEmail(v) { return String(v || '').trim().toLowerCase(); }
function validPassword(v) { return typeof v === 'string' && v.length >= 8 && v.length <= 128; }

app.get('/health', (req,res) => res.json({status:'ok', service:'donyae-faravani-api'}));
app.post('/api/auth/register', authLimiter, async (req,res) => {
  try {
    const email = cleanEmail(req.body.email); const password = req.body.password;
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !validPassword(password)) return res.status(400).json({error:'ایمیل معتبر و رمز ۸ تا ۱۲۸ نویسه‌ای لازم است.'});
    const name = String(req.body.name || email.split('@')[0]).trim().slice(0,60) || 'کاربر';
    const hash = await bcrypt.hash(password, 12);
    const r = await pool.query('INSERT INTO users(email,password_hash,display_name) VALUES($1,$2,$3) RETURNING id,email,display_name,role', [email,hash,name]);
    const u = r.rows[0]; res.status(201).json({data:{token:signToken(u),name:u.display_name,role:u.role,email:u.email}});
  } catch (e) { if (e.code === '23505') return res.status(409).json({error:'این ایمیل قبلاً ثبت شده است.'}); console.error(e); res.status(500).json({error:'ثبت‌نام انجام نشد.'}); }
});
app.post('/api/auth/login', authLimiter, async (req,res) => {
  try {
    const email = cleanEmail(req.body.email); const r = await pool.query('SELECT * FROM users WHERE email=$1', [email]);
    const u = r.rows[0]; if (!u || u.disabled || !(await bcrypt.compare(String(req.body.password || ''),u.password_hash))) return res.status(401).json({error:'ایمیل یا رمز عبور اشتباه است.'});
    res.json({data:{token:signToken(u),name:u.display_name,role:u.role,email:u.email}});
  } catch(e) { console.error(e); res.status(500).json({error:'ورود انجام نشد.'}); }
});
// One-time admin creation. Keep ADMIN_BOOTSTRAP_KEY secret; never put it in the Android app.
app.post('/api/admin/bootstrap', authLimiter, async (req,res) => {
  try {
    const supplied=Buffer.from(String(req.body.setupKey || '')); const expected=Buffer.from(process.env.ADMIN_BOOTSTRAP_KEY);
    if (supplied.length !== expected.length || !crypto.timingSafeEqual(supplied, expected)) return res.status(403).json({error:'کلید راه‌اندازی مدیر نادرست است.'});
    const email=cleanEmail(req.body.email), password=req.body.password, name=String(req.body.name||'مدیر').slice(0,60);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !validPassword(password)) return res.status(400).json({error:'ایمیل و رمز معتبر وارد کنید.'});
    const existing=await pool.query("SELECT 1 FROM users WHERE role='admin' LIMIT 1");
    if(existing.rowCount) return res.status(409).json({error:'حساب مدیر قبلاً راه‌اندازی شده است؛ از فرم ورود مدیر استفاده کنید.'});
    const hash=await bcrypt.hash(password,12);
    const r=await pool.query(`INSERT INTO users(email,password_hash,display_name,role) VALUES($1,$2,$3,'admin') RETURNING id,email,display_name,role`,[email,hash,name]);
    res.status(201).json({data:{email:r.rows[0].email,role:r.rows[0].role}});
  } catch(e) { console.error(e); res.status(500).json({error:'ساخت مدیر انجام نشد.'}); }
});
app.get('/api/admin/users', requireAuth, requireAdmin, async (req,res) => {
  const r=await pool.query('SELECT id,email,display_name,role,disabled,created_at FROM users ORDER BY created_at DESC LIMIT 500'); res.json({data:r.rows});
});
app.post('/api/ai/chat', requireAuth, aiLimiter, async (req,res) => {
  try {
    const message=String(req.body.message||'').trim();
    if (!message || message.length>4000) return res.status(400).json({error:'پیام باید بین ۱ تا ۴۰۰۰ نویسه باشد.'});
    if (!process.env.OPENAI_API_KEY) return res.status(503).json({error:'سرویس هوش مصنوعی هنوز در سرور پیکربندی نشده است.'});
    const upstream=await fetch('https://api.openai.com/v1/chat/completions',{method:'POST',headers:{'Authorization':`Bearer ${process.env.OPENAI_API_KEY}`,'Content-Type':'application/json'},body:JSON.stringify({model:process.env.OPENAI_MODEL||'gpt-4.1-mini',messages:[{role:'system',content:'تو دستیار فارسی‌زبان برنامه دنیای فراوانی هستی. پاسخ‌ها مفید، محترمانه و ایمن باشند. درباره امور مالی وعده قطعی نده.'},{role:'user',content:message}],temperature:0.6,max_tokens:700})});
    const data=await upstream.json(); if(!upstream.ok){console.error('AI provider error',upstream.status);return res.status(502).json({error:'سرویس هوش مصنوعی موقتاً پاسخ‌گو نیست.'});}
    res.json({data:{answer:data.choices?.[0]?.message?.content||'پاسخی دریافت نشد.'}});
  } catch(e) { console.error(e); res.status(502).json({error:'ارتباط با سرویس هوش مصنوعی برقرار نشد.'}); }
});
const uploadDir=path.join(__dirname,'uploads'); fs.mkdirSync(uploadDir,{recursive:true});
const storage=multer.diskStorage({destination:uploadDir,filename:(req,file,cb)=>cb(null,crypto.randomUUID())});
const upload=multer({storage,limits:{fileSize:100*1024*1024},fileFilter:(req,file,cb)=>{
  const ok=/^(application\/(pdf|epub\+zip|msword|vnd\.openxmlformats-officedocument\.wordprocessingml\.document)|text\/plain|audio\/|video\/|image\/)/.test(file.mimetype||''); cb(ok?null:new Error('نوع فایل پشتیبانی نمی‌شود.'),ok);
}});
app.post('/api/admin/content', requireAuth, requireAdmin, (req,res)=>upload.single('file')(req,res,async err=>{
  if(err)return res.status(400).json({error:err.message||'بارگذاری فایل ناموفق بود.'});
  if(!req.file)return res.status(400).json({error:'فایلی ارسال نشده است.'});
  try{const id=crypto.randomUUID();const r=await pool.query('INSERT INTO content(id,original_name,stored_name,mime_type,size_bytes,uploaded_by) VALUES($1,$2,$3,$4,$5,$6) RETURNING id,original_name,mime_type,size_bytes,created_at',[id,path.basename(req.file.originalname).slice(0,180),req.file.filename,req.file.mimetype,req.file.size,req.user.id]);res.status(201).json({data:r.rows[0]});}
  catch(e){fs.unlink(req.file.path,()=>{});console.error(e);res.status(500).json({error:'ثبت اطلاعات فایل ناموفق بود.'});}
}));
app.get('/api/content', requireAuth, async (req,res)=>{const r=await pool.query('SELECT id,original_name,mime_type,size_bytes,created_at FROM content ORDER BY created_at DESC LIMIT 300');res.json({data:r.rows});});
app.get('/api/content/:id/download', requireAuth, async (req,res)=>{
  try{const r=await pool.query('SELECT * FROM content WHERE id=$1',[req.params.id]);if(!r.rowCount)return res.status(404).json({error:'فایل پیدا نشد.'});const f=r.rows[0];const file=path.join(uploadDir,f.stored_name);if(!fs.existsSync(file))return res.status(404).json({error:'فایل روی سرور موجود نیست.'});res.setHeader('Content-Type',f.mime_type);res.setHeader('Content-Disposition',`attachment; filename*=UTF-8''${encodeURIComponent(f.original_name)}`);fs.createReadStream(file).pipe(res);}catch(e){res.status(400).json({error:'شناسه فایل نامعتبر است.'});}
});
app.use((err,req,res,next)=>{console.error(err);res.status(500).json({error:'خطای داخلی سرور.'});});
const port=Number(process.env.PORT||8080);
initDb().then(()=>app.listen(port,()=>console.log(`Donyae Faravani API listening on ${port}`))).catch(e=>{console.error('Database initialization failed',e);process.exit(1);});
