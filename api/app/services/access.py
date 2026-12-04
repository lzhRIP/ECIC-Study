"""登录态、角色、在线状态与封禁判定的统一入口。"""

from datetime import datetime, timedelta
from functools import wraps

from flask import jsonify
from flask_jwt_extended import get_jwt_identity, verify_jwt_in_request

from app import db
from app.models.moderation import Ban
from app.models.user import User

ROLE_LABELS = {'admin': '管理员', 'student': '学生', 'guest': '访客'}
ONLINE_WINDOW_MINUTES = 10


def current_user():
    """从 Cookie 中的 JWT 解析当前用户；未登录或令牌失效返回 None。"""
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


def admin_required(view):
    """仅权限代码 0（管理员）可访问；未登录 401，其他身份 403。"""

    @wraps(view)
    def wrapped(*args, **kwargs):
        user = current_user()
        if not user:
            return jsonify({'msg': '请先登录'}), 401
        if user.role != 'admin':
            return jsonify({'msg': '没有管理员权限'}), 403
        return view(*args, **kwargs)

    return wrapped


def role_label(user_or_role):
    role = user_or_role.role if hasattr(user_or_role, 'role') else user_or_role
    return ROLE_LABELS.get(role or '', '学生')


def active_ban(user_id):
    """当前生效中的封禁记录（未解封且未到期）。"""
    if not user_id:
        return None
    now = datetime.utcnow()
    return Ban.query.filter(
        Ban.user_id == user_id,
        Ban.lifted_at.is_(None),
        Ban.banned_until > now,
    ).order_by(Ban.banned_until.desc()).first()


def write_guard(user):
    """写操作前的统一检查：游客只读、封禁用户禁止发言。

    返回 (响应, 状态码) 表示拒绝，返回 None 表示放行。
    """
    if not user:
        return jsonify({'msg': '请先登录'}), 401
    if user.role == 'guest':
        return jsonify({
            'msg': '先设置一个自己的 ID 就能发布内容，不需要审核。',
            'code': 'guest_write',
        }), 403
    if user.role != 'admin':
        ban = active_ban(user.id)
        if ban:
            until = ban.banned_until.strftime('%Y-%m-%d %H:%M')
            return jsonify({'msg': f'账号处于封禁状态，解除时间 {until}（UTC）。'}), 403
    return None


def touch_active(user):
    """刷新最后活跃时间；同一次请求内只在超过 30 秒未更新时写库。"""
    if not user or user.role == 'guest':
        return
    now = datetime.utcnow()
    if user.last_active_at and (now - user.last_active_at) < timedelta(seconds=30):
        return
    try:
        user.last_active_at = now
        db.session.commit()
    except Exception:
        db.session.rollback()


def online_users():
    """最近 10 分钟内有操作的登录用户（游客不计入），按最后活跃倒序。"""
    cutoff = datetime.utcnow() - timedelta(minutes=ONLINE_WINDOW_MINUTES)
    return User.query.filter(
        User.role != 'guest',
        User.last_active_at.isnot(None),
        User.last_active_at >= cutoff,
    ).order_by(User.last_active_at.desc()).all()


def online_payload():
    users = online_users()
    return {
        'count': len(users),
        'window_minutes': ONLINE_WINDOW_MINUTES,
        'users': [
            {
                'id': user.id,
                'username': user.username,
                'role': user.role,
                'role_label': role_label(user),
                'last_active_at': user.last_active_at.isoformat() + 'Z' if user.last_active_at else None,
            }
            for user in users
        ],
    }


def iso(value):
    return value.isoformat() + 'Z' if value else None
