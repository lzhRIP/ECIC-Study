import os
from datetime import timedelta
from pathlib import Path
from urllib.parse import quote_plus


def _env_bool(name, default=False):
    value = os.environ.get(name)
    if value is None:
        return default
    return value.strip().lower() in {'1', 'true', 'yes', 'on'}


def _env_int(name, default):
    try:
        return int(os.environ.get(name, default))
    except (TypeError, ValueError):
        return default


def _env_list(name, default=None):
    raw = os.environ.get(name)
    if not raw:
        return list(default or [])
    return [part.strip() for part in raw.split(',') if part.strip()]


def _is_production():
    return (
        _env_bool('ECIC_PRODUCTION', False)
        or os.environ.get('FLASK_ENV', '').strip().lower() == 'production'
    )


def _secret(name):
    value = (os.environ.get(name) or '').strip()
    if value:
        return value
    if _is_production():
        raise RuntimeError(f'{name} must be set in production')
    return f'dev-only-{name.lower()}-change-me'


def _database_uri():
    explicit = (os.environ.get('DATABASE_URL') or '').strip()
    if explicit:
        return explicit

    production = _is_production()
    db_vars = ('DB_USER', 'DB_PASSWORD', 'DB_HOST', 'DB_PORT', 'DB_NAME')
    if not production and not any(name in os.environ for name in db_vars):
        return f"sqlite:///{(Path(__file__).resolve().parents[1] / 'data' / 'dev.db').as_posix()}"

    user = (os.environ.get('DB_USER') or 'ecic').strip()
    password = (os.environ.get('DB_PASSWORD') or '').strip()
    host = (os.environ.get('DB_HOST') or '127.0.0.1').strip()
    port = (os.environ.get('DB_PORT') or '5432').strip()
    name = (os.environ.get('DB_NAME') or 'ecic').strip()
    if not password and production:
        raise RuntimeError('DB_PASSWORD must be set in production')
    return (
        'postgresql+psycopg2://'
        f'{quote_plus(user)}:{quote_plus(password)}@{host}:{port}/{name}'
    )


class Config:
    PRODUCTION = _is_production()

    SECRET_KEY = _secret('SECRET_KEY')
    JWT_SECRET_KEY = _secret('JWT_SECRET_KEY')

    SQLALCHEMY_DATABASE_URI = _database_uri()
    SQLALCHEMY_TRACK_MODIFICATIONS = False
    SQLALCHEMY_ENGINE_OPTIONS = {
        'pool_pre_ping': True,
        'pool_recycle': 280,
    }

    JWT_ACCESS_TOKEN_EXPIRES = timedelta(days=_env_int('JWT_ACCESS_DAYS', 7))
    GUEST_SESSION_DAYS = _env_int('GUEST_SESSION_DAYS', 30)
    # 登录页勾选「自动登录」后的保持天数：签发长有效期令牌并写入持久化 Cookie。
    REMEMBER_LOGIN_DAYS = _env_int('REMEMBER_LOGIN_DAYS', 30)
    JWT_TOKEN_LOCATION = ['cookies']
    JWT_COOKIE_SECURE = _env_bool('JWT_COOKIE_SECURE', PRODUCTION)
    JWT_COOKIE_SAMESITE = 'Lax'
    JWT_COOKIE_DOMAIN = (os.environ.get('JWT_COOKIE_DOMAIN') or '').strip() or None
    JWT_COOKIE_CSRF_PROTECT = False
    JWT_COOKIE_PATH = '/'

    SESSION_COOKIE_SECURE = JWT_COOKIE_SECURE
    SESSION_COOKIE_HTTPONLY = True
    SESSION_COOKIE_SAMESITE = 'Lax'
    PREFERRED_URL_SCHEME = 'https' if PRODUCTION else 'http'
    PROPAGATE_EXCEPTIONS = False

    CORS_ORIGINS = _env_list(
        'CORS_ORIGINS',
        ['http://localhost:5180', 'http://127.0.0.1:5180'],
    )

    MAX_CONTENT_LENGTH = _env_int('MAX_CONTENT_LENGTH_MB', 100) * 1024 * 1024

    HUB_UPLOAD_FOLDER = (
        os.environ.get('HUB_UPLOAD_FOLDER')
        or os.path.join(os.path.dirname(__file__), 'instance', 'hub_uploads')
    )
    OSS_BUCKET = (os.environ.get('OSS_BUCKET') or '').strip()
    OSS_ENDPOINT = (os.environ.get('OSS_ENDPOINT') or 'https://oss-cn-hongkong.aliyuncs.com').strip()
    OSS_INTERNAL_ENDPOINT = (
        os.environ.get('OSS_INTERNAL_ENDPOINT') or 'https://oss-cn-hongkong-internal.aliyuncs.com'
    ).strip()
    OSS_ACCESS_KEY_ID = (os.environ.get('OSS_ACCESS_KEY_ID') or '').strip()
    OSS_ACCESS_KEY_SECRET = (os.environ.get('OSS_ACCESS_KEY_SECRET') or '').strip()
    OSS_PREFIX = (os.environ.get('OSS_PREFIX') or 'hub/').strip()
    OSS_SIGNED_URL_TTL = _env_int('OSS_SIGNED_URL_TTL', 300)
    USE_X_ACCEL_REDIRECT = _env_bool('USE_X_ACCEL_REDIRECT', False)

    AI_DAILY_LIMIT = _env_int('AI_DAILY_LIMIT', 30)
    AI_ALLOWED_HOSTS = _env_list(
        'AI_ALLOWED_HOSTS',
        [
            'api.deepseek.com',
            'api.openai.com',
            'api.moonshot.cn',
            'api.siliconflow.cn',
        ],
    )
    ALLOW_PUBLIC_REGISTRATION = _env_bool(
        'ALLOW_PUBLIC_REGISTRATION',
        not PRODUCTION,
    )

    EMAIL_DELIVERY_MODE = (
        os.environ.get('EMAIL_DELIVERY_MODE')
        or ('smtp' if PRODUCTION else 'console')
    ).strip().lower()
    EMAIL_DEV_REVEAL_CODE = _env_bool('EMAIL_DEV_REVEAL_CODE', not PRODUCTION)
    EMAIL_ALLOW_SIGNUP = _env_bool('EMAIL_ALLOW_SIGNUP', True)
    EMAIL_ALLOWED_DOMAINS = [
        value.lower().lstrip('@')
        for value in _env_list('EMAIL_ALLOWED_DOMAINS', [])
    ]
    EMAIL_CODE_TTL_MINUTES = _env_int('EMAIL_CODE_TTL_MINUTES', 10)
    EMAIL_CODE_RESEND_SECONDS = _env_int('EMAIL_CODE_RESEND_SECONDS', 60)
    EMAIL_CODE_MAX_ATTEMPTS = _env_int('EMAIL_CODE_MAX_ATTEMPTS', 5)
    EMAIL_HOURLY_LIMIT = _env_int('EMAIL_HOURLY_LIMIT', 5)
    EMAIL_IP_HOURLY_LIMIT = _env_int('EMAIL_IP_HOURLY_LIMIT', 20)
    SMTP_HOST = (os.environ.get('SMTP_HOST') or '').strip()
    SMTP_PORT = _env_int('SMTP_PORT', 465)
    SMTP_USE_SSL = _env_bool('SMTP_USE_SSL', True)
    SMTP_USE_STARTTLS = _env_bool('SMTP_USE_STARTTLS', False)
    SMTP_USERNAME = (os.environ.get('SMTP_USERNAME') or '').strip()
    SMTP_PASSWORD = os.environ.get('SMTP_PASSWORD') or ''
    SMTP_FROM_EMAIL = (os.environ.get('SMTP_FROM_EMAIL') or SMTP_USERNAME).strip()
    SMTP_FROM_NAME = (os.environ.get('SMTP_FROM_NAME') or 'ECIC 学习库').strip()
    SMTP_TIMEOUT_SECONDS = _env_int('SMTP_TIMEOUT_SECONDS', 12)

    ADMIN_USERNAME = (os.environ.get('ADMIN_USERNAME') or 'admin').strip()
    ADMIN_EMAIL = (os.environ.get('ADMIN_EMAIL') or 'admin@ecic.local').strip()
    ADMIN_PASSWORD = os.environ.get('ADMIN_PASSWORD') or ''
