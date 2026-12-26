from pathlib import Path
from datetime import datetime
import re
import sys

app = Path("app/src/main/assets/app.js")
html = Path("app/src/main/assets/index.html")
server = Path("server/server.js")

a = app.read_text()
h = html.read_text()
s = server.read_text()

# بررسی پیش‌نیازها قبل از هر تغییری
required = [
    "async function requestOtp()",
    "async function verifyOtp()",
    "async function passwordLogin()",
    "async function requestPasswordReset()",
    "async function completePasswordReset()",
    "async function requestLoginOtp()",
    "async function verifyLoginOtp()",
    "let currentUser=null;",
    "let loginOtpChannel = 'email';"
]
for item in required:
    if item not in a:
        sys.exit("STOP: مورد لازم در app.js پیدا نشد: " + item)

if "DF_AUTH_TIMER_PATCH_V1" in a:
    sys.exit("STOP: پچ تایمر قبلاً اضافه شده است.")

if "id=\"otpTimer\"" in h or "id=\"loginOtpTimer\"" in h:
    sys.exit("STOP: عناصر تایمر از قبل در HTML وجود دارند.")

if "RETURNING id,email,username,display_name,role" not in s:
    sys.exit("STOP: ساختار پاسخ set-password متفاوت است.")

if "RETURNING id,email,username,display_name,role" not in s:
    sys.exit("STOP: ساختار پاسخ سرور متفاوت است.")

stamp = datetime.now().strftime("%Y%m%d_%H%M%S")
for p in (app, html, server):
    backup = Path(str(p) + ".backup_auth_timer_" + stamp)
    backup.write_text(p.read_text())
    print("BACKUP:", backup)

# کامل کردن پاسخ ورود با رمز
old = """token: signToken(u),
        name: u.display_name,
        role: u.role,
        email: u.email,
        username: u.username || ''"""

new = """token: signToken(u),
        id: u.id,
        name: u.display_name,
        display_name: u.display_name,
        role: u.role,
        email: u.email || '',
        phone: u.phone || '',
        username: u.username || ''"""

if old not in s:
    sys.exit("STOP: قالب پاسخ login پیدا نشد.")
s = s.replace(old, new, 1)

# کامل کردن پاسخ set-password
old = """'UPDATE users SET username=$1,password_hash=$2 WHERE id=$3 RETURNING id,email,username,display_name,role',"""
new = """'UPDATE users SET username=$1,password_hash=$2 WHERE id=$3 RETURNING id,email,phone,username,display_name,role',"""
if old not in s:
    sys.exit("STOP: کوئری set-password پیدا نشد.")
s = s.replace(old, new, 1)

old = """return res.json({ data: { token: signToken(u), username: u.username, email: u.email || '' } });"""
new = """return res.json({ data: {
      token: signToken(u), id: u.id, role: u.role,
      name: u.display_name, display_name: u.display_name,
      username: u.username || '', email: u.email || '',
      phone: u.phone || ''
    } });"""
if old not in s:
    sys.exit("STOP: پاسخ set-password پیدا نشد.")
s = s.replace(old, new, 1)

# کامل کردن پاسخ reset-password
old = """'UPDATE users SET password_hash=$1 WHERE id=$2 AND disabled=FALSE RETURNING id,email,username,display_name,role',"""
new = """'UPDATE users SET password_hash=$1 WHERE id=$2 AND disabled=FALSE RETURNING id,email,phone,username,display_name,role',"""
if old not in s:
    sys.exit("STOP: کوئری reset-password پیدا نشد.")
s = s.replace(old, new, 1)

old = """return res.json({ data: { token: signToken(user), role: user.role, email: user.email || '', username: user.username || '' } });"""
new = """return res.json({ data: {
        token: signToken(user), id: user.id, role: user.role,
        name: user.display_name, display_name: user.display_name,
        email: user.email || '', phone: user.phone || '',
        username: user.username || ''
      } });"""
if old not in s:
    sys.exit("STOP: پاسخ reset-password پیدا نشد.")
s = s.replace(old, new, 1)

# افزودن تایمرها و دکمه‌های ارسال مجدد به HTML
def add_timer(button_name, button_id, timer_id, resend_id, resend_call, label):
    global h
    pattern = re.compile(
        r'<button\b(?=[^>]*onclick="' + re.escape(button_name) +
        r'\(\)")([^>]*)>(.*?)</button>',
        re.DOTALL
    )
    matches = list(pattern.finditer(h))
    if len(matches) != 1:
        sys.exit("STOP: دکمه HTML پیدا نشد یا تکراری است: " + button_name)

    m = matches[0]
    attrs = m.group(1)
    if re.search(r'\bid=', attrs):
        sys.exit("STOP: دکمه از قبل id دارد: " + button_name)

    replacement = (
        '<button id="' + button_id + '"' + attrs + '>' + m.group(2) + '</button>'
        '<p id="' + timer_id + '" class="auth-otp-timer" aria-live="polite"></p>'
        '<button type="button" id="' + resend_id +
        '" class="muted" onclick="' + resend_call +
        '()" hidden disabled>' + label + '</button>'
    )
    h = h[:m.start()] + replacement + h[m.end():]

add_timer("requestOtp", "requestOtpBtn", "otpTimer",
          "resendOtpBtn", "requestOtp", "ارسال مجدد کد ثبت‌نام")
add_timer("requestLoginOtp", "requestLoginOtpBtn", "loginOtpTimer",
          "resendLoginOtpBtn", "requestLoginOtp", "ارسال مجدد کد ورود")
add_timer("requestPasswordReset", "requestResetOtpBtn", "resetOtpTimer",
          "resendResetOtpBtn", "requestPasswordReset", "ارسال مجدد کد بازیابی")

# توابع نهایی؛ این توابع نسخه‌های قبلی را بدون حذف آن‌ها بازتعریف می‌کنند.
patch = r"""

/* ================= DF_AUTH_TIMER_PATCH_V1 ================= */

const dfOtpIntervals = {};

const dfOtpConfig = {
  register: {
    key: 'df_otp_register_until',
    timer: 'otpTimer',
    send: 'requestOtpBtn',
    resend: 'resendOtpBtn'
  },
  login: {
    key: 'df_otp_login_until',
    timer: 'loginOtpTimer',
    send: 'requestLoginOtpBtn',
    resend: 'resendLoginOtpBtn'
  },
  reset: {
    key: 'df_otp_reset_until',
    timer: 'resetOtpTimer',
    send: 'requestResetOtpBtn',
    resend: 'resendResetOtpBtn'
  }
};

function dfUpdateOtpTimer(kind) {
  const cfg = dfOtpConfig[kind];
  if (!cfg) return;

  const timer = $(cfg.timer);
  const send = $(cfg.send);
  const resend = $(cfg.resend);
  const deadline = Number(localStorage.getItem(cfg.key) || 0);
  const remaining = Math.max(0, Math.ceil((deadline - Date.now()) / 1000));

  if (remaining > 0) {
    if (timer) timer.textContent =
      'زمان باقی‌مانده اعتبار کد: ' +
      String(Math.floor(remaining / 60)).padStart(2, '0') + ':' +
      String(remaining % 60).padStart(2, '0');

    if (send) send.disabled = true;
    if (resend) {
      resend.hidden = true;
      resend.disabled = true;
    }
    return true;
  }

  if (timer && deadline) {
    timer.textContent = 'مهلت کد پایان یافت؛ اکنون می‌توانید کد جدید درخواست کنید.';
  } else if (timer) {
    timer.textContent = '';
  }

  if (send) send.disabled = false;
  if (resend) {
    resend.hidden = !deadline;
    resend.disabled = false;
  }

  if (dfOtpIntervals[kind]) {
    clearInterval(dfOtpIntervals[kind]);
    delete dfOtpIntervals[kind];
  }

  return false;
}

function dfStartOtpTimer(kind, seconds) {
  const cfg = dfOtpConfig[kind];
  if (!cfg) return;

  const duration = Math.max(1, Number(seconds) || 180);
  localStorage.setItem(cfg.key, String(Date.now() + duration * 1000));

  if (dfOtpIntervals[kind]) clearInterval(dfOtpIntervals[kind]);

  dfUpdateOtpTimer(kind);
  dfOtpIntervals[kind] = setInterval(
    () => dfUpdateOtpTimer(kind), 1000
  );
}

function dfClearOtpTimer(kind) {
  const cfg = dfOtpConfig[kind];
  if (!cfg) return;

  localStorage.removeItem(cfg.key);
  if (dfOtpIntervals[kind]) clearInterval(dfOtpIntervals[kind]);
  delete dfOtpIntervals[kind];

  const timer = $(cfg.timer);
  const send = $(cfg.send);
  const resend = $(cfg.resend);

  if (timer) timer.textContent = '';
  if (send) send.disabled = false;
  if (resend) {
    resend.hidden = true;
    resend.disabled = true;
  }
}

function dfRestoreOtpTimers() {
  Object.keys(dfOtpConfig).forEach(kind => {
    const cfg = dfOtpConfig[kind];
    const deadline = Number(localStorage.getItem(cfg.key) || 0);
    if (deadline > Date.now()) {
      if (dfOtpIntervals[kind]) clearInterval(dfOtpIntervals[kind]);
      dfOtpIntervals[kind] = setInterval(
        () => dfUpdateOtpTimer(kind), 1000
      );
      dfUpdateOtpTimer(kind);
    } else if (deadline) {
      dfUpdateOtpTimer(kind);
    }
  });
}

function acceptAuthSession(userData) {
  if (!userData || !userData.token || !userData.role) {
    throw Error('پاسخ ورود سرور کامل نیست؛ لطفاً دوباره تلاش کنید.');
  }

  token = userData.token;
  currentUser = {
    id: userData.id,
    name: userData.name || userData.display_name || '',
    display_name: userData.display_name || userData.name || '',
    role: userData.role,
    email: userData.email || '',
    phone: userData.phone || '',
    username: userData.username || ''
  };

  role = userData.role;
  guestMode = false;

  localStorage.setItem('df_token', token);
  localStorage.setItem('df_role', role);
  localStorage.removeItem('df_guest');

  applyRoleUI();
  show('home');
}

async function requestOtp() {
  try {
    const body = { channel, mode: 'register', name: $('authName').value.trim() };

    if (channel === 'email') {
      body.email = $('authEmail').value.trim();
      if (!body.email) throw Error('ایمیل را وارد کنید.');
    } else {
      body.phone = $('authPhone').value.trim();
      if (!/^\+[1-9]\d{7,14}$/.test(body.phone))
        throw Error('شماره را با پیش‌شماره کشور وارد کنید؛ مانند +98912...');
    }

    const result = await api('/api/auth/request-otp', body);
    dfStartOtpTimer('register', result.expiresIn || 180);
    $('authMsg').textContent = result.message || 'کد ارسال شد.';
    toast('کد تأیید ارسال شد.');
  } catch (e) {
    if (e.expiresIn > 0) dfStartOtpTimer('register', e.expiresIn);
    $('authMsg').textContent = e.message;
    toast(e.message);
  }
}

async function verifyOtp() {
  try {
    const body = {
      channel,
      code: $('otpCode').value.trim(),
      name: $('authName').value.trim()
    };

    if (channel === 'email') body.email = $('authEmail').value.trim();
    else body.phone = $('authPhone').value.trim();

    const username = $('newUsername').value.trim();
    const password = $('newPassword').value;

    if (!/^[a-z0-9_.]{3,32}$/i.test(username))
      throw Error('نام کاربری باید ۳ تا ۳۲ نویسه انگلیسی، عدد، نقطه یا زیرخط باشد.');

    if (password.length < 8 || password.length > 128)
      throw Error('رمز عبور باید بین ۸ تا ۱۲۸ نویسه باشد.');

    const verified = await api('/api/auth/verify-otp', body);
    token = verified.data.token;
    localStorage.setItem('df_token', token);

    const completed = await api('/api/auth/set-password', { username, password });

    acceptAuthSession(completed.data);
    dfClearOtpTimer('register');
    await loadState();

    $('authMsg').textContent = 'ثبت‌نام و ورود با موفقیت انجام شد.';
    toast('حساب شما ایجاد شد.');
  } catch (e) {
    $('authMsg').textContent = e.message;
    toast(e.message);
  }
}

async function passwordLogin() {
  try {
    const result = await api('/api/auth/login', {
      username: $('loginUsername').value.trim(),
      password: $('loginPassword').value
    });

    acceptAuthSession(result.data);
    await loadState();

    $('authMsg').textContent = 'ورود موفق؛ سوابق حساب بارگذاری شد.';
    toast('خوش آمدید.');
  } catch (e) {
    $('authMsg').textContent = e.message;
    toast(e.message);
  }
}

async function requestLoginOtp() {
  try {
    const body = { channel: loginOtpChannel, mode: 'login' };

    if (loginOtpChannel === 'email') {
      body.email = $('loginOtpEmail').value.trim();
      if (!body.email) throw Error('ایمیل حساب را وارد کنید.');
    } else {
      body.phone = $('loginOtpPhone').value.trim();
      if (!/^\+[1-9]\d{7,14}$/.test(body.phone))
        throw Error('شماره را با پیش‌شماره کشور وارد کنید.');
    }

    const result = await api('/api/auth/request-otp', body);
    dfStartOtpTimer('login', result.expiresIn || 180);
    $('authMsg').textContent = result.message || 'کد ورود ارسال شد.';
    toast('کد ورود ارسال شد.');
  } catch (e) {
    if (e.expiresIn > 0) dfStartOtpTimer('login', e.expiresIn);
    $('authMsg').textContent = e.message;
    toast(e.message);
  }
}

async function verifyLoginOtp() {
  try {
    const body = {
      channel: loginOtpChannel,
      mode: 'login',
      code: $('loginOtpCode').value.trim()
    };

    if (loginOtpChannel === 'email')
      body.email = $('loginOtpEmail').value.trim();
    else
      body.phone = $('loginOtpPhone').value.trim();

    const result = await api('/api/auth/verify-otp', body);

    acceptAuthSession(result.data);
    dfClearOtpTimer('login');
    $('loginOtpCode').value = '';

    await loadState();

    $('authMsg').textContent = 'ورود با کد یک‌بارمصرف موفق بود.';
    toast('ورود موفق.');
  } catch (e) {
    $('authMsg').textContent = e.message;
    toast(e.message);
  }
}

async function requestPasswordReset() {
  try {
    const body = { channel: resetChannel };

    if (resetChannel === 'email') {
      body.email = $('resetEmail').value.trim();
      if (!body.email) throw Error('ایمیل ثبت‌شده را وارد کنید.');
    } else {
      body.phone = $('resetPhone').value.trim();
      if (!/^\+[1-9]\d{7,14}$/.test(body.phone))
        throw Error('شماره را با پیش‌شماره کشور وارد کنید.');
    }

    const result = await api('/api/auth/request-password-reset', body);
    dfStartOtpTimer('reset', result.expiresIn || 180);

    $('authMsg').textContent =
      result.message || 'در صورت وجود حساب، کد بازیابی ارسال می‌شود.';
    toast('درخواست بازیابی ثبت شد.');
  } catch (e) {
    if (e.expiresIn > 0) dfStartOtpTimer('reset', e.expiresIn);
    $('authMsg').textContent = e.message;
    toast(e.message);
  }
}

async function completePasswordReset() {
  try {
    const body = {
      channel: resetChannel,
      code: $('resetCode').value.trim()
    };

    if (resetChannel === 'email')
      body.email = $('resetEmail').value.trim();
    else
      body.phone = $('resetPhone').value.trim();

    const verified = await api('/api/auth/verify-password-reset-otp', body);
    passwordResetToken = verified.data.resetToken;

    const password = $('resetPassword').value;
    if (password.length < 8 || password.length > 128)
      throw Error('رمز جدید باید بین ۸ تا ۱۲۸ نویسه باشد.');

    const result = await api('/api/auth/reset-password', {
      resetToken: passwordResetToken,
      password
    });

    passwordResetToken = '';
    acceptAuthSession(result.data);
    dfClearOtpTimer('reset');

    await loadState();

    $('authMsg').textContent = 'رمز عبور با موفقیت تغییر کرد و وارد حساب شدید.';
    $('resetCode').value = '';
    $('resetPassword').value = '';
    setAuthMode('login');
    toast('رمز عبور تغییر کرد.');
  } catch (e) {
    $('authMsg').textContent = e.message;
    toast(e.message);
  }
}

dfRestoreOtpTimers();

/* =============== END DF_AUTH_TIMER_PATCH_V1 =============== */
"""

a += "\n" + patch

# نوشتن تغییرات
server.write_text(s)
html.write_text(h)
app.write_text(a)

print("\nPATCH APPLIED")
