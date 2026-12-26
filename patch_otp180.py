from pathlib import Path

p = Path("server/server.js")
s = p.read_text(encoding="utf-8")

def replace_between(start, end, replacement, label):
    global s
    a = s.find(start)
    if a < 0:
        raise SystemExit("STOP: شروع بخش پیدا نشد: " + label)
    b = s.find(end, a + len(start))
    if b < 0:
        raise SystemExit("STOP: پایان بخش پیدا نشد: " + label)
    s = s[:a] + replacement + "\n\n" + s[b:]
    print("PATCH:", label)

# ایجاد جدول مستقل برای کدهای ایمیل و پیامک
if "CREATE TABLE IF NOT EXISTS auth_otp_sessions" not in s:
    marker = "  await pool.query(`CREATE TABLE IF NOT EXISTS app_settings ("
    table = """  await pool.query(`CREATE TABLE IF NOT EXISTS auth_otp_sessions (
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

"""
    if marker not in s:
        raise SystemExit("STOP: محل ایجاد جدول پیدا نشد.")
    s = s.replace(marker, table + marker, 1)
    print("PATCH: OTP database table")
else:
    print("SKIP: OTP database table exists")

s = s.replace(
    "این کد تا ۱۰ دقیقه معتبر است.",
    "این کد فقط تا ۳ دقیقه معتبر است."
)

request_route = r"""app.post('/api/auth/request-otp', authLimiter, async (req, res) => {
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
});"""

verify_route = r"""app.post('/api/auth/verify-otp', authLimiter, async (req, res) => {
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
        token: signToken(u),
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
});"""

reset_request_route = r"""app.post('/api/auth/request-password-reset', authLimiter, async (req, res) => {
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
});"""

reset_verify_route = r"""app.post('/api/auth/verify-password-reset-otp', authLimiter, async (req, res) => {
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
});"""

replace_between(
    "app.post('/api/auth/request-otp'",
    "app.post('/api/auth/verify-otp'",
    request_route,
    "OTP request"
)
replace_between(
    "app.post('/api/auth/verify-otp'",
    "// Password recovery:",
    verify_route,
    "OTP verification"
)
replace_between(
    "app.post('/api/auth/request-password-reset'",
    "app.post('/api/auth/verify-password-reset-otp'",
    reset_request_route,
    "password reset request"
)
replace_between(
    "app.post('/api/auth/verify-password-reset-otp'",
    "app.post('/api/auth/reset-password'",
    reset_verify_route,
    "password reset verification"
)

p.write_text(s, encoding="utf-8")
print("SUCCESS: server.js updated")
