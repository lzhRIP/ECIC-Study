from datetime import datetime

from flask import Blueprint, jsonify, request
from flask_jwt_extended import get_jwt_identity, jwt_required
from sqlalchemy import or_

from app import db
from app.models.hub import CommentAttachment, ContentComment, ContentItem
from app.models.user import User
from app.routes.hub import MODULES, _iso, _user_brief
from app.services.attachment_storage import delete_stored_object
from app.services.moderation import record_deletion


bp = Blueprint('admin', __name__, url_prefix='/api/admin')


def _current_admin():
    try:
        user_id = int(get_jwt_identity())
    except (TypeError, ValueError):
        return None
    user = db.session.get(User, user_id)
    return user if user and user.role == 'admin' else None


def _comment_query():
    return ContentComment.query.join(
        ContentItem,
        ContentItem.id == ContentComment.content_id,
    ).join(
        User,
        User.id == ContentComment.author_id,
    ).filter(ContentItem.module.in_(MODULES))


def _serialize_comment(comment):
    item = comment.content
    return {
        'id': comment.id,
        'body': comment.body,
        'created_at': _iso(comment.created_at),
        'is_hidden': bool(comment.is_hidden),
        'hidden_at': _iso(comment.hidden_at),
        'author': _user_brief(comment.author),
        'item': {
            'id': item.id,
            'title': item.title,
            'module': item.module,
        },
        'attachments': [
            {
                'id': attachment.id,
                'original_name': attachment.original_name,
                'mime_type': attachment.mime_type,
                'size': attachment.size,
                'url': f'/api/hub/comment-attachments/{attachment.id}',
            }
            for attachment in comment.attachments.order_by(CommentAttachment.id.asc()).all()
        ],
    }


@bp.route('/comments', methods=['GET'])
@jwt_required()
def list_comments():
    if not _current_admin():
        return jsonify({'msg': '没有管理员权限'}), 403

    status = (request.args.get('status') or 'all').strip()
    if status not in {'all', 'visible', 'hidden'}:
        return jsonify({'msg': '筛选条件无效'}), 400
    keyword = (request.args.get('q') or '').strip()[:80]
    try:
        page = max(1, int(request.args.get('page', 1)))
        per_page = min(50, max(1, int(request.args.get('per_page', 20))))
    except ValueError:
        return jsonify({'msg': '分页参数无效'}), 400

    query = _comment_query()
    if status == 'hidden':
        query = query.filter(ContentComment.is_hidden.is_(True))
    elif status == 'visible':
        query = query.filter(ContentComment.is_hidden.is_(False))

    if keyword:
        like = f'%{keyword}%'
        query = query.filter(or_(
            ContentComment.body.ilike(like),
            ContentItem.title.ilike(like),
            User.username.ilike(like),
            User.nickname.ilike(like),
            User.real_name.ilike(like),
        ))

    pagination = query.order_by(
        ContentComment.created_at.desc(),
    ).paginate(page=page, per_page=per_page, error_out=False)
    total = _comment_query().count()
    hidden = _comment_query().filter(ContentComment.is_hidden.is_(True)).count()

    return jsonify({
        'comments': [_serialize_comment(comment) for comment in pagination.items],
        'page': page,
        'per_page': per_page,
        'total': pagination.total,
        'pages': pagination.pages,
        'has_more': pagination.has_next,
        'counts': {
            'total': total,
            'hidden': hidden,
            'visible': total - hidden,
        },
    }), 200


@bp.route('/comments/<int:comment_id>', methods=['PATCH'])
@jwt_required()
def moderate_comment(comment_id):
    admin = _current_admin()
    if not admin:
        return jsonify({'msg': '没有管理员权限'}), 403
    comment = db.session.get(ContentComment, comment_id)
    if not comment or comment.content.module not in MODULES:
        return jsonify({'msg': '评论不存在'}), 404

    data = request.get_json(silent=True) or {}
    hidden = data.get('hidden')
    if not isinstance(hidden, bool):
        return jsonify({'msg': '隐藏状态无效'}), 400

    comment.is_hidden = hidden
    comment.hidden_at = datetime.utcnow() if hidden else None
    comment.hidden_by_id = admin.id if hidden else None
    db.session.commit()
    return jsonify({'comment': _serialize_comment(comment)}), 200


@bp.route('/comments/<int:comment_id>', methods=['DELETE'])
@jwt_required()
def delete_comment(comment_id):
    admin = _current_admin()
    if not admin:
        return jsonify({'msg': '没有管理员权限'}), 403
    comment = db.session.get(ContentComment, comment_id)
    if not comment or comment.content.module not in MODULES:
        return jsonify({'msg': '评论不存在'}), 404

    # 旧版评论管理页没有理由输入框，这里保留记录并使用说明性理由；
    # 需要填写具体理由时使用 /api/admin/hub-comments/<id>。
    reason = str((request.get_json(silent=True) or {}).get('reason') or '').strip()
    title = f'页面评论（{comment.content.title}）：{(comment.body or "")[:40]}'
    record_deletion(
        admin, 'hub_comment', title,
        reason or '管理员从评论管理删除（未填写理由）',
    )
    stored_names = [attachment.stored_name for attachment in comment.attachments.all()]
    db.session.delete(comment)
    db.session.commit()
    for stored_name in stored_names:
        delete_stored_object(stored_name)
    return jsonify({'msg': '评论已删除'}), 200
