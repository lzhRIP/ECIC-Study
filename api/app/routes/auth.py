import re
import secrets
from datetime import timedelta

from flask import Blueprint, current_app, jsonify, make_response, request
from flask_jwt_extended import (
    create_access_token,
    get_jwt,
    get_jwt_identity,
    jwt_required,
    set_access_cookies,
    unset_jwt_cookies,
    verify_jwt_in_request,
)
from sqlalchemy import func
from sqlalchemy.exc import IntegrityError

from app import db
from app.models.token_blocklist import TokenBlocklist
from app.models.user import User
from app.services.auth_service import AuthService


bp = Blueprint('auth', __name__, url_prefix='/api/auth')

# 自助设置的 ID：3-24 个字符，中英文、数字、下划线、短横线。
USERNAME_PATTERN = re.compile(r'^[A-Za-z0-9_\-\u4e00-\u9fff]{3,24}$')


def _user_payload(user):
    if not user:
        return None
    payload = {
        'id': user.id,
        'username': user.username,
        'email': user.email,
        'role': user.role,
        'nickname': user.nickname or '',
        'real_name': user.real_name or '',
        'avatar_url': user.avatar_url or '',
        'class_name': user.class_name or '',
        'grade': user.grade or '',
        'club_name': user.club_name or '',
    }
    if user.role not in ('admin', 'guest'):
        from app.services.moderation import warning_count
        payload['warning_count'] = warning_count(user.id)
    return payload


def _session_user():
    try:
        verify_jwt_in_request(optional=True)
        identity = get_jwt_identity()
    except Exception:
        return None
    if identity is None:
        return None
    try:
        return db.session.get(User, int(identity))
    except (TypeError, ValueError):
        return None


def _create_guest_user():
    for _ in range(8):
        suffix = secrets.token_hex(3)
        username = f'guest-{suffix}'
        email = f'{username}@guest.ecic.local'
        if User.query.filter((User.username == username) | (User.email == email)).first():
            continue

        user = User(
            username=username,
            email=email,
            role='guest',
            nickname=f'访客 {suffix[:4].upper()}',
        )
        user.set_password(secrets.token_urlsafe(32))
        db.session.add(user)
        try:
            db.session.commit()
            return user
        except IntegrityError:
            db.session.rollback()
    return None


def _user_token(user, remember=False):
    # identity 统一用字符串：新版 PyJWT 要求 sub 必须是字符串
    if remember:
        days = max(1, int(current_app.config.get('REMEMBER_LOGIN_DAYS', 30)))
        return create_access_token(identity=str(user.id), expires_delta=timedelta(days=days))
    if user.role == 'guest':
        days = max(1, int(current_app.config.get('GUEST_SESSION_DAYS', 30)))
        return create_access_token(
            identity=str(user.id),
            expires_delta=timedelta(days=days),
        )
    return create_access_token(identity=str(user.id))


def _session_response(user, created=False, status=200):
    response = make_response(jsonify({
        'authenticated': bool(user),
        'created': created,
        'user': _user_payload(user),
    }))
    if user:
        set_access_cookies(response, _user_token(user))
    return response, status


@bp.route('/session', methods=['GET'])
def session():
    user = _session_user()
    response = make_response(jsonify({
        'authenticated': bool(user),
        'user': _user_payload(user),
    }))
    if not user and request.cookies.get(current_app.config['JWT_ACCESS_COOKIE_NAME']):
        unset_jwt_cookies(response)
    return response, 200


@bp.route('/guest', methods=['POST'])
def guest_session():
    # 访客可自由浏览，发布/评论/点赞等写操作由 write_guard 拦截，需正式账号。
    user = _session_user()
    if user:
        return _session_response(user)

    user = _create_guest_user()
    if not user:
        return jsonify({'msg': '暂时无法建立访客身份，请稍后再试。'}), 503
    return _session_response(user, created=True, status=201)


@bp.route('/login', methods=['POST'])
def login():
    data = request.get_json(silent=True) or {}
    username = str(data.get('username') or '').strip()
    if '@' in username:
        username = username.lower()
    password = str(data.get('password') or '')
    remember = bool(data.get('remember'))

    user = AuthService.authenticate_user(username, password)
    if not user or user.role == 'guest':
        return jsonify({'msg': '账号或密码错误'}), 401

    resp = make_response(jsonify({'login': True, 'user': _user_payload(user)}))
    if remember:
        # 勾选「自动登录」：持久化 Cookie + 长有效期令牌，关掉浏览器也保持登录。
        days = max(1, int(current_app.config.get('REMEMBER_LOGIN_DAYS', 30)))
        set_access_cookies(resp, _user_token(user, remember=True), max_age=days * 86400)
    else:
        # 未勾选：维持原行为（会话 Cookie，关闭浏览器后需重新登录）。
        set_access_cookies(resp, _user_token(user))
    return resp, 200


@bp.route('/claim', methods=['POST'])
@jwt_required()
def claim_account():
    """访客自助设置 ID 与密码，立即生效，不需要任何审批。"""
    user = _session_user()
    if not user:
        return jsonify({'msg': '请先刷新页面，再设置 ID。'}), 401
    if user.role != 'guest':
        return jsonify({'msg': '当前账号已经设置过 ID。'}), 409

    data = request.get_json(silent=True) or {}
    username = str(data.get('username') or '').strip()
    password = str(data.get('password') or '')
    password_confirm = str(data.get('password_confirm') or '')

    if not USERNAME_PATTERN.fullmatch(username):
        return jsonify({'msg': 'ID 需要 3-24 个字符，只能用中英文、数字、下划线或短横线。'}), 400
    if username.lower().startswith('guest-'):
        return jsonify({'msg': 'ID 不能以 guest- 开头。'}), 400
    if len(password) < 6:
        return jsonify({'msg': '密码至少 6 位。'}), 400
    if len(password) > 72:
        return jsonify({'msg': '密码太长了，请控制在 72 位以内。'}), 400
    if password != password_confirm:
        return jsonify({'msg': '两次输入的密码不一致。'}), 400

    existing = User.query.filter(func.lower(User.username) == username.lower()).first()
    if existing and existing.id != user.id:
        return jsonify({'msg': '这个 ID 已经有人用了，换一个试试。'}), 409

    user.username = username
    user.email = f'user-{user.uid[:8]}@member.ecic.local'
    if not user.nickname or user.nickname.startswith('访客'):
        user.nickname = username
    user.role = 'student'
    user.set_password(password)
    try:
        db.session.commit()
    except IntegrityError:
        db.session.rollback()
        return jsonify({'msg': '这个 ID 已经有人用了，换一个试试。'}), 409

    return _session_response(user)


@bp.route('/register', methods=['POST'])
def register():
    return jsonify({'msg': '打开网站会自动获得访客身份；在「个人资料」里设置 ID 与密码即可，不需要审核。'}), 410


@bp.route('/email/request-code', methods=['POST'])
def request_email_code():
    return jsonify({'msg': '设置 ID 即可使用，不需要邮箱验证。管理员请使用密码登录。'}), 410


@bp.route('/email/verify-code', methods=['POST'])
def verify_email_code():
    return jsonify({'msg': '邮箱登录已停用，请使用 ID 与密码登录。'}), 410


@bp.route('/logout', methods=['POST'])
def logout():
    try:
        verify_jwt_in_request(optional=True)
        jti = get_jwt().get('jti')
    except Exception:
        jti = None
    if jti and not TokenBlocklist.query.filter_by(jti=jti).first():
        db.session.add(TokenBlocklist(jti=jti))
        db.session.commit()
    resp = jsonify({'msg': '已退出登录'})
    unset_jwt_cookies(resp)
    return resp, 200
