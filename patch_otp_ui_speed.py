from pathlib import Path
from datetime import datetime
import re
import sys

app_path = Path("app/src/main/assets/app.js")
html_path = Path("app/src/main/assets/index.html")
server_path = Path("server/server.js")

for p in (app_path, html_path, server_path):
    if not p.exists():
        raise SystemExit(f"فایل پیدا نشد: {p}")

app = app_path.read_text()
html = html_path.read_text()
server = server_path.read_text()

# بررسی اینکه patch قبلاً اضافه نشده باشد
if "DF_OTP_TIMER_V1" in app:
    raise SystemExit("تغییرات تایمر قبلاً اضافه شده‌اند؛ اسکریپت را دوباره اجرا نکن.")

# جایگزینی‌های سرور باید دقیقاً یک‌بار پیدا شوند.
replacements = [
    (
        "data: {\n        token: signToken(u),\n        name: u.display_name,\n        role: u.role,\n        email: u.email,\n        username: u.username || ''\n      }",
        "data: {\n        token: signToken(u), id: u.id,\n        name: u.display_name, display_name: u.display_name,\n        role: u.role, email: u.email || '', phone: u.phone || '',\n        username: u.username || ''\n      }",
        "پاسخ ورود با رمز"
    ),
    (
        "return res.json({ data: { token: signToken(u), username: u.username, email: u.email || '' } });",
        "return res.json({ data: { token: signToken(u), id: u.id, name: u.display_name, display_name: u.display_name, role: u.role, phone: u.phone || '', username: u.username, email: u.email || '' } });",
        "پاسخ ثبت رمز"
    ),
    (
        "return res.json({ data: { token: signToken(user), role: user.role, email: user.email || '', username: user.username || '' } });",
        "return res.json({ data: { token: signToken(user), id: user.id, name: user.display_name, display_name: user.display_name, role: user.role, phone: user.phone || '', email: user.email || '', username: user.username || '' } });",
        "پاسخ بازیابی رمز"
    )
]

new_server = server
for old, new, label in replacements:
    count = new_server.count(old)
    if count != 1:
        raise SystemExit(f"{label}: انتظار یک تطبیق بود، تعداد واقعی {count}؛ هیچ فایلی تغییر نکرد.")
    new_server = new_server.replace(old, new, 1)

# سه دکمه ارسال کد و محل نمایش تایمر
html_replacements = [
    (
        '<button class="primary" onclick="requestOtp()">ارسال کد تأیید</button>',
        '<button class="primary" id="registerOtpSendButton" onclick="requestOtp()">ارسال کد تأیید</button>\n<div id="registerOtpTimer" class="notice" aria-live="polite"></div>'
    ),
    (
        '<button onclick="requestLoginOtp()">ارسال کد ورود</button>',
        '<button id="loginOtpSendButton" onclick="requestLoginOtp()">ارسال کد ورود</button>\n<div id="loginOtpTimer" class="notice" aria-live="polite"></div>'
    ),
    (
        '<button class="primary" onclick="requestPasswordReset()">ارسال کد بازیابی</button>',
        '<button class="primary" id="resetOtpSendButton" onclick="requestPasswordReset()">ارسال کد بازیابی</button>\n<div id="resetOtpTimer" class="notice" aria-live="polite"></div>'
    )
]

new_html = html
for old, new in html_replacements:
    count = new_html.count(old)
    if count != 1:
        raise SystemExit(f"HTML: عبارت دکمه پیدا نشد یا تکراری است: {old}؛ هیچ فایلی تغییر نکرد.")
    new_html = new_html.replace(old, new, 1)

# اتصال تازه‌سازی تایمر به ورودی‌های شناسه
input_replacements = [
    ('id="authEmail" type="email"', 'id="authEmail" type="email" oninput="otpRefresh(\'register\')"'),
    ('id="authPhone" type="tel"', 'id="authPhone" type="tel" oninput="otpRefresh(\'register\')"'),
    ('id="loginOtpEmail" type="email"', 'id="loginOtpEmail" type="email" oninput="otpRefresh(\'login\')"'),
    ('id="loginOtpPhone" type="tel"', 'id="loginOtpPhone" type="tel" oninput="otpRefresh(\'login\')"'),
    ('id="resetEmail" type="email"', 'id="resetEmail" type="email" oninput="otpRefresh(\'reset\')"'),
    ('id="resetPhone" type="tel"', 'id="resetPhone" type="tel" oninput="otpRefresh(\'reset\')"')
]
for old, new in input_replacements:
    if new not in new_html:
        if new_html.count(old) != 1:
            raise SystemExit(f"ورودی HTML پیدا نشد یا تکراری است: {old}؛ هیچ فایلی تغییر نکرد.")
        new_html = new_html.replace(old, new, 1)

# کدهای نهایی به انتهای app.js اضافه می‌شوند تا تعریف‌های قبلی را override کنند.
append_code = r"""

/* DF_OTP_TIMER_V1 */
const DF_OTP_FLOWS = {
  register: { label: 'registerOtpTimer', button: 'registerOtpSendButton' },
  login: { label: 'loginOtpTimer', button: 'loginOtpSendButton' },
  reset: { label: 'resetOtpTimer', button: 'resetOtpSendButton' }
};
const DF_OTP_INTERVALS = {};

function otpIdentity(flow) {
  let ch = 'email', value = '';
  if (flow === 'register') {
    ch = channel || 'email';
    value = ch === 'sms' ? $('authPhone').value : $('authEmail').value;
  } else if (flow === 'login') {
    ch = loginOtpChannel || 'email';
    value = ch === 'sms' ? $('loginOtpPhone').value : $('loginOtpEmail').value;
  } else {
    ch = resetChannel || 'email';
    value = ch === 'sms' ? $('resetPhone').value : $('resetEmail').value;
  }
  value = String(value || '').trim();
  if (ch === 'email') value = value.toLowerCase();
  return { channel: ch, identity: value };
}

function otpStorageKey(flow, channelName, identity) {
  return 'df_otp_exp_' + flow + '_' + channelName + '_' + identity;
}

function otpRefresh(flow, seconds) {
  const cfg = DF_OTP_FLOWS[flow];
  if (!cfg) return;
  const label = document.getElementById(cfg.label);
  const button = document.getElementById(cfg.button);
  if (!label || !button) return;

  const info = otpIdentity(flow);
  if (!info.identity) {
    button.disabled = false;
    label.textContent = '';
    if (DF_OTP_INTERVALS[flow]) {
      clearInterval(DF_OTP_INTERVALS[flow]);
      delete DF_OTP_INTERVALS[flow];
    }
    return;
  }

  const key = otpStorageKey(flow, info.channel, info.identity);
  if (typeof seconds === 'number' && seconds > 0) {
    localStorage.setItem(key, String(Date.now() + seconds * 1000));
  }

  const expiry = Number(localStorage.getItem(key) || 0);
  const remaining = Math.max(0, Math.ceil((expiry - Date.now()) / 1000));

  if (remaining <= 0) {
    button.disabled = false;
    label.textContent = expiry
      ? 'زمان اعتبار کد تمام شده است؛ اکنون می‌توانید کد جدید درخواست کنید.'
      : '';
    if (DF_OTP_INTERVALS[flow]) {
      clearInterval(DF_OTP_INTERVALS[flow]);
      delete DF_OTP_INTERVALS[flow];
    }
    return;
  }

  button.disabled = true;
  const mins = Math.floor(remaining / 60);
  const secs = remaining % 60;
  label.textContent = 'ارسال مجدد کد پس از ' +
    String(mins).padStart(2, '0') + ':' +
    String(secs).padStart(2, '0');

  if (DF_OTP_INTERVALS[flow]) clearInterval(DF_OTP_INTERVALS[flow]);
  DF_OTP_INTERVALS[flow] = setInterval(() => otpRefresh(flow), 1000);
}

function otpStart(flow, seconds) {
  otpRefresh(flow, Math.max(1, Number(seconds) || 180));
}

function otpStartFromError(flow, error) {
  if (error && Number(error.expiresIn) > 0) {
    otpStart(flow, Number(error.expiresIn));
  }
}

function acceptAuthSession(userData) {
  if (!userData || !userData.token || !userData.role) {
    throw new Error('اطلاعات نشست از سرور کامل دریافت نشد؛ دوباره تلاش کنید.');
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

const dfOldSetChannel = setChannel;
setChannel = function(next) {
  dfOldSetChannel(next);
  otpRefresh('register');
};

const dfOldSetResetChannel = setResetChannel;
setResetChannel = function(next) {
  dfOldSetResetChannel(next);
  otpRefresh('reset');
};

const dfOldSetLoginOtpChannel = setLoginOtpChannel;
setLoginOtpChannel = function(next) {
  dfOldSetLoginOtpChannel(next);
  otpRefresh('login');
};

async function requestOtp() {
  const info = otpIdentity('register');
  const name = $('authName').value.trim();
  if (!info.identity) {
    toast(info.channel === 'email' ? 'ایمیل را وارد کنید.' : 'شماره تلفن را وارد کنید.');
    return;
  }
  try {
    const body = { channel: info.channel, mode: 'register', name };
    if (info.channel === 'email') body.email = info.identity;
    else body.phone = info.identity;
    const r = await api('/api/auth/request-otp', body);
    otpStart('register', r.expiresIn || 180);
    $('authMsg').textContent = r.message || 'کد تأیید ارسال شد.';
    toast('کد تأیید ارسال شد.');
  } catch (e) {
    otpStartFromError('register', e);
    $('authMsg').textContent = e.message;
    toast(e.message);
  }
}

async function verifyOtp() {
  const info = otpIdentity('register');
  const code = $('otpCode').value.trim();
  const username = $('newUsername').value.trim();
  const password = $('newPassword').value;
  if (!info.identity || !code) return toast('اطلاعات و کد تأیید را وارد کنید.');
  if (username.length < 3 || password.length < 8) {
    return toast('نام کاربری حداقل ۳ و رمز عبور حداقل ۸ نویسه باشد.');
  }
  try {
    const body = {
      channel: info.channel,
      mode: 'register',
      code,
      name: $('authName').value.trim()
    };
    if (info.channel === 'email') body.email = info.identity;
    else body.phone = info.identity;

    const verified = await api('/api/auth/verify-otp', body);
    if (!verified.data || !verified.data.token) {
      throw new Error('تأیید کد از سرور ناموفق بود.');
    }
    token = verified.data.token;
    localStorage.setItem('df_token', token);

    const saved = await api('/api/auth/set-password', { username, password });
    acceptAuthSession(saved.data);
    await loadState();

    $('authMsg').textContent = 'ثبت‌نام و ورود با موفقیت انجام شد.';
    $('otpCode').value = '';
    toast('حساب شما ایجاد شد.');
  } catch (e) {
    $('authMsg').textContent = e.message;
    toast(e.message);
  }
}

async function passwordLogin() {
  try {
    const r = await api('/api/auth/login', {
      username: $('loginUsername').value.trim(),
      password: $('loginPassword').value
    });
    acceptAuthSession(r.data);
    await loadState();
    $('authMsg').textContent = 'ورود موفق؛ سوابق شما بارگذاری شد.';
    toast('خوش آمدید.');
  } catch (e) {
    $('authMsg').textContent = e.message;
    toast(e.message);
  }
}

async function requestLoginOtp() {
  const info = otpIdentity('login');
  if (!info.identity) {
    toast(info.channel === 'email' ? 'ایمیل حساب را وارد کنید.' : 'شماره تلفن حساب را وارد کنید.');
    return;
  }
  try {
    const body = { channel: info.channel, mode: 'login' };
    if (info.channel === 'email') body.email = info.identity;
    else body.phone = info.identity;
    const r = await api('/api/auth/request-otp', body);
    otpStart('login', r.expiresIn || 180);
    toast('کد ورود ارسال شد.');
  } catch (e) {
    otpStartFromError('login', e);
    toast(e.message);
  }
}

async function verifyLoginOtp() {
  const info = otpIdentity('login');
  const code = $('loginOtpCode').value.trim();
  if (!info.identity || !code) return toast('اطلاعات و کد ورود را وارد کنید.');
  try {
    const body = { channel: info.channel, mode: 'login', code };
    if (info.channel === 'email') body.email = info.identity;
    else body.phone = info.identity;
    const r = await api('/api/auth/verify-otp', body);
    acceptAuthSession(r.data);
    await loadState();
    $('loginOtpCode').value = '';
    toast('ورود موفق؛ خوش آمدید.');
  } catch (e) {
    toast(e.message);
  }
}

async function requestPasswordReset() {
  const info = otpIdentity('reset');
  if (!info.identity) {
    toast(info.channel === 'email' ? 'ایمیل حساب را وارد کنید.' : 'شماره تلفن حساب را وارد کنید.');
    return;
  }
  try {
    const body = { channel: info.channel };
    if (info.channel === 'email') body.email = info.identity;
    else body.phone = info.identity;
    const r = await api('/api/auth/request-password-reset', body);
    otpStart('reset', r.expiresIn || 180);
    toast(r.message || 'در صورت وجود حساب، کد بازیابی ارسال شد.');
  } catch (e) {
    otpStartFromError('reset', e);
    toast(e.message);
  }
}

async function completePasswordReset() {
  const info = otpIdentity('reset');
  const code = $('resetOtpCode').value.trim();
  const password = $('resetNewPassword').value;
  if (!info.identity || !code || password.length < 8) {
    return toast('اطلاعات، کد و رمز جدید حداقل ۸ نویسه‌ای را وارد کنید.');
  }
  try {
    const body = { channel: info.channel, code };
    if (info.channel === 'email') body.email = info.identity;
    else body.phone = info.identity;

    const verified = await api('/api/auth/verify-password-reset-otp', body);
    const changed = await api('/api/auth/reset-password', {
      resetToken: verified.data.resetToken,
      password
    });
    acceptAuthSession(changed.data);
    await loadState();
    $('resetOtpCode').value = '';
    $('resetNewPassword').value = '';
    toast('رمز عبور با موفقیت تغییر کرد.');
  } catch (e) {
    toast(e.message);
  }
}

document.addEventListener('DOMContentLoaded', () => {
  otpRefresh('register');
  otpRefresh('login');
  otpRefresh('reset');
});
"""

# بررسی اینکه توابع/متغیرهای موردنیاز در فایل وجود دارند.
required = [
    "let channel", "function setChannel", "function setResetChannel",
    "function setLoginOtpChannel", "function applyRoleUI",
    "function show(", "async function loadState"
]
for item in required:
    if item not in app:
        raise SystemExit(f"بخش لازم در app.js پیدا نشد: {item}؛ هیچ فایلی تغییر نکرد.")

# اطمینان از اینکه کد انتهایی ناقص یا تکراری نیست.
new_app = app.rstrip() + "\n\n" + append_code + "\n"

# پشتیبان‌ها فقط پس از اعتبارسنجی تمام تطبیق‌ها ساخته می‌شوند.
stamp = datetime.now().strftime("%Y%m%d_%H%M%S")
backups = [
    (app_path, Path(str(app_path) + f".backup_otp_final_{stamp}")),
    (html_path, Path(str(html_path) + f".backup_otp_final_{stamp}")),
    (server_path, Path(str(server_path) + f".backup_otp_final_{stamp}"))
]
for original, backup in backups:
    backup.write_text(original.read_text())

# نوشتن فایل‌ها
app_path.write_text(new_app)
html_path.write_text(new_html)
server_path.write_text(new_server)

print("PATCH APPLIED")
for _, backup in backups:
    print("BACKUP:", backup)
