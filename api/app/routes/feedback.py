"""意见共享箱。

匿名约定（必须保持）：
1. 提交接口不读取登录态、cookie、IP、User-Agent 或任何请求头；
2. 数据表没有 user_id 及任何设备/网络字段；
3. 返回给管理员的数据只有正文、状态和日期（不含时分秒）；
4. 限流只使用进程内的全局计数，不按 IP、不落库、不写日志。
"""

from collections import deque
from datetime import datetime
import threading
import time

from flask import Blueprint, jsonify, request
from flask_jwt_extended import get_jwt_identity, jwt_required

from app import db
from app.models.feedback import FeedbackNote, today_start
from app.models.user import User

bp = Blueprint('feedback', __name__, url_prefix='/api/feedback')

STATUSES = {'new', 'read', 'archived'}
MAX_CONTENT = 2000
MIN_CONTENT = 5

# 仅用于阻挡脚本批量灌水：进程内滑动窗口，不关联任何请求信息。
_RECENT_SUBMITS = deque()
_RECENT_LOCK = threading.Lock()
SUBMIT_WINDOW_SECONDS = 60
SUBMIT_WINDOW_LIMIT = 30


def _allow_submit():
    now = time.monotonic()
    with _RECENT_LOCK:
        while _RECENT_SUBMITS and now - _RECENT_SUBMITS[0] > SUBMIT_WINDOW_SECONDS:
            _RECENT_SUBMITS.popleft()
        if len(_RECENT_SUBMITS) >= SUBMIT_WINDOW_LIMIT:
            return False
        _RECENT_SUBMITS.append(now)
        return True


def _admin_user():
    identity = get_jwt_identity()
    if identity is None:
        return None
    try:
        user = db.session.get(User, int(identity))
    except (TypeError, ValueError):
        return None
    return user if user and user.role == 'admin' else None


def _serialize(note):
    # 只给日期，不给时分秒，避免和某次在线时间对上号。
    return {
        'receipt': note.receipt,
        'content': note.content,
        'status': note.status,
        'date': note.created_at.strftime('%Y-%m-%d') if note.created_at else '',
    }


@bp.route('', methods=['POST'])
def submit_note():
    """匿名提交。这个函数刻意不调用 get_jwt_identity / request.remote_addr。"""
    if request.content_length and request.content_length > 8192:
        return jsonify({'msg': '内容过长，请精简后再提交。'}), 413

    data = request.get_json(silent=True) or {}
    content = str(data.get('content') or '').strip()
    if len(content) < MIN_CONTENT:
        return jsonify({'msg': f'请至少写 {MIN_CONTENT} 个字。'}), 400
    if len(content) > MAX_CONTENT:
        return jsonify({'msg': f'内容请控制在 {MAX_CONTENT} 字以内。'}), 400

    if not _allow_submit():
        return jsonify({'msg': '提交有点频繁，请稍后再试。'}), 429

    note = FeedbackNote(content=content, status='new', created_at=today_start())
    db.session.add(note)
    db.session.commit()

    return jsonify({
        'receipt': note.receipt,
        'message': '已匿名送达。',
        'anonymous': True,
    }), 201


@bp.route('', methods=['GET'])
@jwt_required()
def list_notes():
    admin = _admin_user()
    if not admin:
        return jsonify({'msg': '没有管理员权限'}), 403

    status = request.args.get('status', 'all').strip()
    if status not in STATUSES and status != 'all':
        status = 'all'

    try:
        page = max(1, int(request.args.get('page', 1)))
    except (TypeError, ValueError):
        page = 1
    try:
        per_page = min(50, max(1, int(request.args.get('per_page', 20))))
    except (TypeError, ValueError):
        per_page = 20

    query = FeedbackNote.query
    if status != 'all':
        query = query.filter(FeedbackNote.status == status)

    total = query.count()
    notes = (
        query.order_by(FeedbackNote.created_at.desc(), FeedbackNote.id.desc())
        .offset((page - 1) * per_page)
        .limit(per_page)
        .all()
    )

    counts = {
        'total': FeedbackNote.query.count(),
        'new': FeedbackNote.query.filter(FeedbackNote.status == 'new').count(),
        'read': FeedbackNote.query.filter(FeedbackNote.status == 'read').count(),
        'archived': FeedbackNote.query.filter(FeedbackNote.status == 'archived').count(),
    }

    return jsonify({
        'notes': [_serialize(note) for note in notes],
        'page': page,
        'per_page': per_page,
        'total': total,
        'has_more': page * per_page < total,
        'counts': counts,
    }), 200


@bp.route('/<receipt>', methods=['DELETE'])
@jwt_required()
def delete_note(receipt):
    admin = _admin_user()
    if not admin:
        return jsonify({'msg': '没有管理员权限'}), 403
    note = FeedbackNote.query.filter_by(receipt=receipt).first()
    if not note:
        return jsonify({'msg': '没有找到这条意见'}), 404
    db.session.delete(note)
    db.session.commit()
    return jsonify({'msg': '意见已删除'}), 200


@bp.route('/<receipt>/handle', methods=['POST'])
@jwt_required()
def handle_note(receipt):
    admin = _admin_user()
    if not admin:
        return jsonify({'msg': '没有管理员权限'}), 403
    note = FeedbackNote.query.filter_by(receipt=receipt).first()
    if not note:
        return jsonify({'msg': '没有找到这条意见'}), 404
    note.handled_at = datetime.utcnow()
    note.handled_by_id = admin.id
    if note.status == 'new':
        note.status = 'read'
    db.session.commit()
    return jsonify({'note': _serialize(note)}), 200


@bp.route('/<receipt>', methods=['PATCH'])
@jwt_required()
def update_note(receipt):
    admin = _admin_user()
    if not admin:
        return jsonify({'msg': '没有管理员权限'}), 403

    note = FeedbackNote.query.filter_by(receipt=receipt).first()
    if not note:
        return jsonify({'msg': '没有找到这条意见'}), 404

    data = request.get_json(silent=True) or {}
    status = str(data.get('status') or '').strip()
    if status in ('handled', '已处理'):
        status = 'read'
    if status not in STATUSES:
        return jsonify({'msg': '状态不正确'}), 400

    note.status = status
    db.session.commit()
    return jsonify({'note': _serialize(note)}), 200

