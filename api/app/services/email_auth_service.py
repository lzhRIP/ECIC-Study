import hashlib
import hmac
import math
import re
import secrets
import smtplib
import ssl
from datetime import datetime, timedelta, timezone
from email.message import EmailMessage
from email.utils import formataddr

from flask import current_app
from sqlalchemy import func

from app import db
from app.models.email_verification import EmailVerificationCode
from app.models.user import User


EMAIL_PATTERN = re.compile(
    r"^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@"
    r"[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?"
    r"(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)+$"
)
CODE_PATTERN = re.compile(r'^\d{6}$')


class EmailAuthError(Exception):
    def __init__(self, message, status_code=400, retry_after=None):
        super().__init__(message)
        self.message = message
        self.status_code = status_code
        self.retry_after = retry_after


class EmailDeliveryError(EmailAuthError):
    def __init__(self, message='验证码邮件没有发出去，请稍后再试。'):
        super().__init__(message, status_code=503)


def _now():
    return datetime.now(timezone.utc).replace(tzinfo=None)


def normalise_email(raw):
    email = str(raw or '').strip().lower()
    if len(email) > 254 or not EMAIL_PATTERN.fullmatch(email):
        raise EmailAuthError('请输入有效的邮箱地址。')
    domains = current_app.config.get('EMAIL_ALLOWED_DOMAINS') or []
    if domains and email.rsplit('@', 1)[-1] not in domains:
        raise EmailAuthError('这个邮箱不在允许注册的域名内。')
    return email


def _hash_code(email, code):
    secret = str(current_app.config['SECRET_KEY']).encode('utf-8')
    payload = f'{email}:{code}'.encode('utf-8')
    return hmac.new(secret, payload, hashlib.sha256).hexdigest()


def _find_user(email):
    return User.query.filter(func.lower(User.email) == email).first()


def _smtp_configured():
    return bool(
        current_app.config.get('SMTP_HOST')
        and current_app.config.get('SMTP_FROM_EMAIL')
    )


def _deliver_code(email, code):
    mode = str(current_app.config.get('EMAIL_DELIVERY_MODE') or 'smtp').lower()
    if mode == 'console':
        current_app.logger.warning(
            'ECIC_EMAIL_CODE email=%s code=%s expires_minutes=%s',
            email,
            code,
            current_app.config.get('EMAIL_CODE_TTL_MINUTES', 10),
        )
        return
    if mode != 'smtp':
        raise EmailDeliveryError('邮件发送方式配置无效。')
    if not _smtp_configured():
        raise EmailDeliveryError('邮件服务还没有配置，请联系管理员。')

    ttl = int(current_app.config.get('EMAIL_CODE_TTL_MINUTES', 10) or 10)
    from_email = str(current_app.config['SMTP_FROM_EMAIL']).strip()
    from_name = str(current_app.config.get('SMTP_FROM_NAME') or 'ECIC 学习库').strip()
    message = EmailMessage()
    message['Subject'] = 'ECIC 学习库登录验证码'
    message['From'] = formataddr((from_name, from_email))
    message['To'] = email
    message.set_content(
        f'你的登录验证码是 {code}。\n\n'
        f'验证码 {ttl} 分钟内有效。如果不是你本人操作，请直接忽略这封邮件。'
    )
    message.add_alternative(
        f'''<!doctype html>
<html lang="zh-CN">
  <body style="margin:0;background:#faf9f6;color:#1c1b18;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI','PingFang SC','Microsoft YaHei',sans-serif;">
    <div style="max-width:520px;margin:0 auto;padding:40px 20px;">
      <div style="border:1px solid #e7e2d8;border-radius:14px;background:#ffffff;padding:32px;">
        <p style="margin:0;font-size:13px;color:#827a6d;">ECIC 学习库</p>
        <h1 style="margin:18px 0 10px;font-size:24px;line-height:1.35;font-weight:600;">登录验证码</h1>
        <p style="margin:0;font-size:14px;line-height:1.8;color:#625b50;">在登录页面输入下面的验证码：</p>
        <p style="margin:22px 0;font-size:34px;font-weight:700;letter-spacing:8px;color:#9b4632;">{code}</p>
        <p style="margin:0;font-size:12px;line-height:1.8;color:#827a6d;">验证码 {ttl} 分钟内有效。如果不是你本人操作，请直接忽略这封邮件。</p>
      </div>
    </div>
  </body>
</html>''',
        subtype='html',
    )

    host = str(current_app.config['SMTP_HOST']).strip()
    port = int(current_app.config.get('SMTP_PORT', 465) or 465)
    timeout = int(current_app.config.get('SMTP_TIMEOUT_SECONDS', 12) or 12)
    username = str(current_app.config.get('SMTP_USERNAME') or '').strip()
    password = str(current_app.config.get('SMTP_PASSWORD') or '')
    try:
        if current_app.config.get('SMTP_USE_SSL', True):
            with smtplib.SMTP_SSL(host, port, timeout=timeout, context=ssl.create_default_context()) as client:
                if username:
                    client.login(username, password)
                client.send_message(message)
        else:
            with smtplib.SMTP(host, port, timeout=timeout) as client:
                client.ehlo()
                if current_app.config.get('SMTP_USE_STARTTLS', False):
                    client.starttls(context=ssl.create_default_context())
                    client.ehlo()
                if username:
                    client.login(username, password)
                client.send_message(message)
    except (OSError, smtplib.SMTPException) as error:
        current_app.logger.exception('Verification email delivery failed for %s', email)
        raise EmailDeliveryError() from error


def request_login_code(email, request_ip=None):
    email = normalise_email(email)
    now = _now()
    ttl_minutes = max(1, min(30, int(current_app.config.get('EMAIL_CODE_TTL_MINUTES', 10) or 10)))
    resend_seconds = max(30, min(300, int(current_app.config.get('EMAIL_CODE_RESEND_SECONDS', 60) or 60)))
    hourly_limit = max(1, int(current_app.config.get('EMAIL_HOURLY_LIMIT', 5) or 5))
    ip_limit = max(1, int(current_app.config.get('EMAIL_IP_HOURLY_LIMIT', 20) or 20))

    user = _find_user(email)
    if not user and not current_app.config.get('EMAIL_ALLOW_SIGNUP', True):
        raise EmailAuthError('当前未开放新账号注册，请使用已注册邮箱登录。', status_code=403)

    latest = EmailVerificationCode.query.filter_by(email=email).order_by(
        EmailVerificationCode.created_at.desc(),
    ).first()
    if latest and latest.created_at:
        elapsed = (now - latest.created_at).total_seconds()
        if elapsed < resend_seconds:
            retry_after = max(1, math.ceil(resend_seconds - elapsed))
            raise EmailAuthError(
                f'验证码发送太频繁，请 {retry_after} 秒后再试。',
                status_code=429,
                retry_after=retry_after,
            )

    since = now - timedelta(hours=1)
    email_count = EmailVerificationCode.query.filter(
        EmailVerificationCode.email == email,
        EmailVerificationCode.created_at >= since,
    ).count()
    if email_count >= hourly_limit:
        raise EmailAuthError('这个邮箱获取验证码的次数太多，请稍后再试。', status_code=429, retry_after=3600)
    if request_ip:
        ip_count = EmailVerificationCode.query.filter(
            EmailVerificationCode.request_ip == str(request_ip)[:64],
            EmailVerificationCode.created_at >= since,
        ).count()
        if ip_count >= ip_limit:
            raise EmailAuthError('请求次数太多，请稍后再试。', status_code=429, retry_after=3600)

    EmailVerificationCode.query.filter_by(email=email, consumed_at=None).update(
        {EmailVerificationCode.consumed_at: now},
        synchronize_session=False,
    )
    code = f'{secrets.randbelow(900000) + 100000:06d}'
    record = EmailVerificationCode(
        email=email,
        code_hash=_hash_code(email, code),
        purpose='login',
        request_ip=str(request_ip or '')[:64] or None,
        expires_at=now + timedelta(minutes=ttl_minutes),
    )
    db.session.add(record)
    db.session.commit()

    try:
        _deliver_code(email, code)
    except EmailAuthError:
        record.consumed_at = _now()
        db.session.commit()
        raise

    result = {
        'sent': True,
        'email': email,
        'expires_in': ttl_minutes * 60,
        'resend_after': resend_seconds,
    }
    if (
        not current_app.config.get('PRODUCTION', False)
        and current_app.config.get('EMAIL_DEV_REVEAL_CODE', False)
        and str(current_app.config.get('EMAIL_DELIVERY_MODE') or '').lower() == 'console'
    ):
        result['dev_code'] = code
    return result


def _username_for(email):
    local = email.split('@', 1)[0].lower()
    base = re.sub(r'[^a-z0-9._-]+', '', local).strip('._-')[:48] or 'student'
    candidate = base
    while User.query.filter_by(username=candidate).first():
        candidate = f'{base[:43]}-{secrets.token_hex(2)}'
    return candidate


def verify_login_code(email, code):
    email = normalise_email(email)
    code = str(code or '').strip().replace(' ', '')
    if not CODE_PATTERN.fullmatch(code):
        raise EmailAuthError('请输入 6 位数字验证码。')

    now = _now()
    record = EmailVerificationCode.query.filter(
        EmailVerificationCode.email == email,
        EmailVerificationCode.consumed_at.is_(None),
        EmailVerificationCode.expires_at > now,
    ).order_by(EmailVerificationCode.created_at.desc()).first()
    if not record:
        raise EmailAuthError('验证码已过期，请重新获取。', status_code=401)

    max_attempts = max(1, int(current_app.config.get('EMAIL_CODE_MAX_ATTEMPTS', 5) or 5))
    if record.attempts >= max_attempts:
        record.consumed_at = now
        db.session.commit()
        raise EmailAuthError('验证码尝试次数已用完，请重新获取。', status_code=429)

    if not hmac.compare_digest(record.code_hash, _hash_code(email, code)):
        record.attempts += 1
        db.session.commit()
        remaining = max(0, max_attempts - record.attempts)
        raise EmailAuthError(f'验证码不正确，还可以试 {remaining} 次。', status_code=401)

    user = _find_user(email)
    created = False
    if not user:
        if not current_app.config.get('EMAIL_ALLOW_SIGNUP', True):
            raise EmailAuthError('当前未开放新账号注册，请联系管理员。', status_code=403)
        local = email.split('@', 1)[0]
        nickname = re.sub(r'[._-]+', ' ', local).strip()[:24] or 'ECIC 成员'
        user = User(
            username=_username_for(email),
            email=email,
            role='student',
            nickname=nickname,
        )
        user.set_password(secrets.token_urlsafe(48))
        db.session.add(user)
        created = True

    record.consumed_at = now
    db.session.commit()
    return user, created

