import json
import os
import re
from datetime import datetime
from urllib.parse import quote, urlparse

from flask import Blueprint, current_app, jsonify, make_response, redirect, request, send_from_directory
from flask_jwt_extended import get_jwt_identity, jwt_required
from sqlalchemy import func, or_

from app import db
from app.models.hub import (
    CommentAttachment,
    ContentAttachment,
    ContentComment,
    ContentItem,
    ContentReaction,
)
from app.models.user import User
from app.services.access import write_guard
from app.services.moderation import (
    active_grant,
    check_high,
    flag_low,
    page_locked_today,
    record_deletion,
    record_edit,
    submit_page,
)
from app.services.attachment_storage import (
    AttachmentStorageError,
    DEFAULT_MIME_TYPE,
    delete_stored_object,
    is_inline_safe,
    mime_type_for,
    signed_download_url,
    store_upload,
)


bp = Blueprint('hub', __name__, url_prefix='/api/hub')

MODULES = {'course', 'competition', 'club', 'legacy'}
REACTIONS = {'like', 'favorite'}
ALLOWED_EXTENSIONS = {
    'pdf', 'doc', 'docx', 'ppt', 'pptx', 'xls', 'xlsx', 'txt', 'md',
    'png', 'jpg', 'jpeg', 'gif', 'webp', 'zip',
}
MAX_FILE_BYTES = 20 * 1024 * 1024


def _load_json(raw, fallback):
    if not raw:
        return fallback
    try:
        value = json.loads(raw)
        return value if isinstance(value, type(fallback)) else fallback
    except (TypeError, ValueError, json.JSONDecodeError):
        return fallback


def _iso(value):
    return value.isoformat() + 'Z' if value else None


def _user_id():
    identity = get_jwt_identity()
    if identity is None:
        return None
    try:
        return int(identity)
    except (TypeError, ValueError):
        return None


def _current_user():
    user_id = _user_id()
    return db.session.get(User, user_id) if user_id else None


def _user_brief(user):
    if not user:
        return None
    return {
        'id': user.id,
        'username': user.username,
        'name': user.real_name or user.nickname or user.username,
        'nickname': user.nickname or '',
        'role': user.role,
        'class_name': user.class_name or '',
        'avatar_url': user.avatar_url or '',
    }


def _clean_text(value, limit=2000):
    return str(value or '').strip()[:limit]


def _validated_link_url(value):
    link = _clean_text(value, 600)
    if not link:
        return ''
    if link.startswith('/') and not link.startswith('//') and '\\' not in link:
        return link
    if re.match(r'^[a-z][a-z0-9+.-]*:', link, flags=re.IGNORECASE):
        if not re.match(r'^https?://', link, flags=re.IGNORECASE):
            raise ValueError('资料链接格式不正确')
    elif link.startswith('//') or '\\' in link:
        raise ValueError('资料链接格式不正确')
    else:
        link = f'https://{link}'
    parsed = urlparse(link)
    if parsed.scheme not in {'http', 'https'} or not parsed.netloc:
        raise ValueError('资料链接格式不正确')
    return link


def _clean_tags(value):
    if not isinstance(value, list):
        return []
    tags = []
    for tag in value:
        text = _clean_text(tag, 30)
        if text and text not in tags:
            tags.append(text)
        if len(tags) >= 8:
            break
    return tags


def _clean_metadata(value):
    if not isinstance(value, dict):
        return {}
    cleaned = {}
    for key, raw in value.items():
        if not isinstance(key, str):
            continue
        text = _clean_text(raw, 500)
        if text:
            cleaned[key[:60]] = text
    return cleaned


def _count_maps(ids):
    if not ids:
        return {}, {}, {}, {}

    reaction_rows = db.session.query(
        ContentReaction.content_id,
        ContentReaction.reaction_type,
        func.count(ContentReaction.id),
    ).filter(ContentReaction.content_id.in_(ids)).group_by(
        ContentReaction.content_id, ContentReaction.reaction_type,
    ).all()
    likes, favorites = {}, {}
    for content_id, reaction_type, count in reaction_rows:
        if reaction_type == 'like':
            likes[content_id] = count
        elif reaction_type == 'favorite':
            favorites[content_id] = count

    comment_rows = db.session.query(
        ContentComment.content_id, func.count(ContentComment.id),
    ).filter(
        ContentComment.content_id.in_(ids),
        ContentComment.is_hidden.is_(False),
    ).group_by(ContentComment.content_id).all()
    comments = dict(comment_rows)

    attachment_rows = db.session.query(
        ContentAttachment.content_id, func.count(ContentAttachment.id),
    ).filter(ContentAttachment.content_id.in_(ids)).group_by(ContentAttachment.content_id).all()
    attachments = dict(attachment_rows)

    return likes, favorites, comments, attachments


def _user_reaction_map(ids, user_id):
    result = {}
    if not ids or not user_id:
        return result
    rows = ContentReaction.query.filter(
        ContentReaction.content_id.in_(ids),
        ContentReaction.user_id == user_id,
    ).all()
    for row in rows:
        result.setdefault(row.content_id, set()).add(row.reaction_type)
    return result


def _like_pattern(keyword):
    """转义 LIKE 通配符，否则搜 % 或 _ 会命中整张表。"""
    escaped = keyword.replace('\\', '\\\\').replace('%', '\\%').replace('_', '\\_')
    return f'%{escaped}%'


def _attachment_urls(path, attachment_id):
    url = f'{path}/{attachment_id}'
    return url, f'{url}?preview=1'


def _attachment_mime(attachment):
    """类型只看扩展名。库里的历史值可能是客户端伪造的，不能直接回写。"""
    try:
        return mime_type_for(attachment.original_name)
    except ValueError:
        return DEFAULT_MIME_TYPE


def _serve_attachment(attachment):
    mime_type = _attachment_mime(attachment)
    # 只有图片/PDF/纯文本允许内联渲染，其他一律按附件下载
    inline = request.args.get('preview') == '1' and is_inline_safe(mime_type)
    signed_url = signed_download_url(attachment.stored_name, attachment.original_name, inline=inline)
    if signed_url:
        return redirect(signed_url, code=302)

    value = str(attachment.stored_name or '')
    local_name = os.path.basename(value.split(':', 1)[1] if ':' in value else value)
    if current_app.config.get('USE_X_ACCEL_REDIRECT'):
        filename = quote(os.path.basename(str(attachment.original_name or '')), safe='')
        mode = 'inline' if inline else 'attachment'
        response = make_response('', 200)
        response.headers['X-Accel-Redirect'] = f'/__ecic_uploads/{local_name}'
        response.headers['Content-Type'] = mime_type
        response.headers['Content-Disposition'] = f"{mode}; filename*=UTF-8''{filename}" if filename else mode
        response.headers['Cache-Control'] = 'private, max-age=3600'
        return response

    response = send_from_directory(
        current_app.config['HUB_UPLOAD_FOLDER'],
        local_name,
        as_attachment=not inline,
        download_name=attachment.original_name,
        mimetype=mime_type,
    )
    # 附件文件名唯一、内容不变，允许浏览器缓存一段时间，重复预览/下载不再回源
    response.cache_control.no_cache = None
    response.cache_control.public = False
    response.cache_control.private = True
    response.cache_control.max_age = 3600
    return response


def _serialize_attachment(attachment):
    url, preview_url = _attachment_urls('/api/hub/attachments', attachment.id)
    return {
        'id': attachment.id,
        'original_name': attachment.original_name,
        'mime_type': attachment.mime_type,
        'size': attachment.size,
        'url': url,
        'preview_url': preview_url,
        'created_at': _iso(attachment.created_at),
    }


def _serialize_comment(comment, current_user):
    can_delete = bool(
        current_user and (
            current_user.id == comment.author_id or current_user.role == 'admin'
        )
    )
    return {
        'id': comment.id,
        'body': comment.body,
        'author': _user_brief(comment.author),
        'created_at': _iso(comment.created_at),
        'can_delete': can_delete,
        'attachments': [
            {
                'id': attachment.id,
                'original_name': attachment.original_name,
                'mime_type': attachment.mime_type,
                'size': attachment.size,
                'url': _attachment_urls('/api/hub/comment-attachments', attachment.id)[0],
                'preview_url': _attachment_urls('/api/hub/comment-attachments', attachment.id)[1],
            }
            for attachment in comment.attachments.order_by(CommentAttachment.id.asc()).all()
        ],
    }


def _serialize_item(item, current_user=None, count_maps=None, reaction_map=None, detail=False):
    likes, favorites, comments, attachments = count_maps or ({}, {}, {}, {})
    reaction_map = reaction_map or {}
    user_reactions = reaction_map.get(item.id, set())
    can_manage = bool(
        current_user and (
            current_user.id == item.author_id or current_user.role == 'admin'
        )
    )
    payload = {
        'id': item.id,
        'uid': item.uid,
        'module': item.module,
        'title': item.title,
        'summary': item.summary,
        'category': item.category,
        'tags': _load_json(item.tags, []),
        'link_url': item.link_url or '',
        'metadata': _load_json(item.metadata_json, {}),
        'author': _user_brief(item.author),
        'views': item.views,
        'likes': likes.get(item.id, 0),
        'favorites': favorites.get(item.id, 0),
        'comments_count': comments.get(item.id, 0),
        'attachments_count': attachments.get(item.id, 0),
        'liked': 'like' in user_reactions,
        'favorited': 'favorite' in user_reactions,
        'is_owner': bool(current_user and current_user.id == item.author_id),
        'can_manage': can_manage,
        'is_pinned': item.is_pinned,
        'status': item.status or 'published',
        'review_note': item.review_note or '',
        'reject_count': item.reject_count or 0,
        'last_reject_date': item.last_reject_date or '',
        'submitted_at': _iso(item.submitted_at),
        'created_at': _iso(item.created_at),
        'updated_at': _iso(item.updated_at),
    }
    if detail:
        payload['body'] = item.body
        payload['attachments'] = [
            _serialize_attachment(attachment)
            for attachment in item.attachments.order_by(ContentAttachment.created_at.asc()).all()
        ]
        payload['comments'] = [
            _serialize_comment(comment, current_user)
            for comment in item.comments.filter(
                ContentComment.is_hidden.is_(False),
            ).order_by(ContentComment.created_at.asc()).all()
        ]
    return payload


def _serialize_items(items, current_user):
    ids = [item.id for item in items]
    count_maps = _count_maps(ids)
    reaction_map = _user_reaction_map(ids, current_user.id if current_user else None)
    return [_serialize_item(item, current_user, count_maps, reaction_map) for item in items]


@bp.route('/items', methods=['GET'])
@jwt_required(optional=True)
def list_items():
    current_user = _current_user()
    module = request.args.get('module', '').strip()
    if module and module not in MODULES:
        return jsonify({'msg': '未知模块'}), 400

    query = ContentItem.query.filter(ContentItem.module.in_(MODULES))
    if module:
        query = query.filter(ContentItem.module == module)

    mine = request.args.get('mine') == '1'
    status_arg = (request.args.get('status') or '').strip()
    is_admin = bool(current_user and current_user.role == 'admin')
    if is_admin and status_arg in {'all', 'pending', 'published', 'rejected', 'hidden'}:
        if status_arg != 'all':
            query = query.filter(ContentItem.status == status_arg)
    elif mine and current_user:
        pass  # 作者可以在“我的发布”里看到自己各状态的页面
    elif status_arg in {'pending', 'published', 'rejected', 'hidden'} and is_admin:
        query = query.filter(ContentItem.status == status_arg)
    else:
        query = query.filter(ContentItem.status == 'published')

    category = request.args.get('category', '').strip()
    if category:
        query = query.filter(ContentItem.category == category)

    tag = request.args.get('tag', '').strip()
    if tag:
        query = query.filter(ContentItem.tags.ilike(f'%"{tag}"%'))

    keyword = request.args.get('q', '').strip()
    if keyword:
        like = _like_pattern(keyword)
        query = query.filter(or_(
            ContentItem.title.ilike(like, escape='\\'),
            ContentItem.summary.ilike(like, escape='\\'),
            ContentItem.body.ilike(like, escape='\\'),
            ContentItem.category.ilike(like, escape='\\'),
            ContentItem.tags.ilike(like, escape='\\'),
            ContentItem.metadata_json.ilike(like, escape='\\'),
        ))

    if request.args.get('mine') == '1':
        if not current_user:
            return jsonify({'msg': '请先登录'}), 401
        query = query.filter(ContentItem.author_id == current_user.id)

    if request.args.get('favorites') == '1':
        if not current_user:
            return jsonify({'msg': '请先登录'}), 401
        query = query.join(
            ContentReaction,
            ContentReaction.content_id == ContentItem.id,
        ).filter(
            ContentReaction.user_id == current_user.id,
            ContentReaction.reaction_type == 'favorite',
        ).distinct()

    sort = request.args.get('sort', 'latest')
    if sort == 'hot':
        query = query.order_by(ContentItem.is_pinned.desc(), ContentItem.views.desc(), ContentItem.updated_at.desc())
    elif sort == 'oldest':
        query = query.order_by(ContentItem.created_at.asc())
    else:
        query = query.order_by(ContentItem.is_pinned.desc(), ContentItem.updated_at.desc())

    try:
        page = max(1, int(request.args.get('page', 1)))
        per_page = min(30, max(1, int(request.args.get('per_page', 12))))
    except ValueError:
        return jsonify({'msg': '分页参数无效'}), 400

    pagination = query.paginate(page=page, per_page=per_page, error_out=False)
    return jsonify({
        'items': _serialize_items(pagination.items, current_user),
        'page': page,
        'per_page': per_page,
        'total': pagination.total,
        'pages': pagination.pages,
        'has_more': pagination.has_next,
    }), 200


@bp.route('/items/<int:item_id>', methods=['GET'])
@jwt_required(optional=True)
def get_item(item_id):
    current_user = _current_user()
    item = db.session.get(ContentItem, item_id)
    if not item:
        return jsonify({'msg': '内容不存在'}), 404
    if item.module not in MODULES:
        return jsonify({'msg': '内容不存在'}), 404
    if (item.status or 'published') != 'published':
        allowed = bool(
            current_user and (
                current_user.role == 'admin' or current_user.id == item.author_id
            )
        )
        if not allowed:
            return jsonify({'msg': '内容不存在'}), 404

    item.views = (item.views or 0) + 1
    db.session.commit()
    count_maps = _count_maps([item.id])
    reaction_map = _user_reaction_map([item.id], current_user.id if current_user else None)
    return jsonify(_serialize_item(item, current_user, count_maps, reaction_map, detail=True)), 200


@bp.route('/items', methods=['POST'])
@jwt_required()
def create_item():
    current_user = _current_user()
    guard = write_guard(current_user)
    if guard:
        return guard

    data = request.get_json(silent=True) or {}
    module = _clean_text(data.get('module'), 24)
    title = _clean_text(data.get('title'), 180)
    if module not in MODULES:
        return jsonify({'msg': '未知模块'}), 400
    if not title:
        return jsonify({'msg': '标题不能为空'}), 400

    body = _clean_text(data.get('body'), 30000)
    summary = _clean_text(data.get('summary'), 500) or body[:160]
    blocked = check_high(title, summary, body)
    if blocked:
        return jsonify({'msg': blocked}), 400
    try:
        link_url = _validated_link_url(data.get('link_url'))
    except ValueError as error:
        return jsonify({'msg': str(error)}), 400

    item = ContentItem(
        module=module,
        title=title,
        summary=summary,
        body=body,
        category=_clean_text(data.get('category'), 80),
        tags=json.dumps(_clean_tags(data.get('tags')), ensure_ascii=False),
        link_url=link_url or None,
        metadata_json=json.dumps(_clean_metadata(data.get('metadata')), ensure_ascii=False),
        author_id=current_user.id,
        status='published',
        submitted_at=datetime.utcnow(),
    )
    db.session.add(item)
    db.session.flush()
    flag_low('page', item.id, current_user.id, item.title, item.title, item.body)
    db.session.commit()
    return jsonify(_serialize_item(item, current_user, detail=True)), 201


@bp.route('/items/<int:item_id>', methods=['PUT'])
@jwt_required()
def update_item(item_id):
    current_user = _current_user()
    guard = write_guard(current_user)
    if guard:
        return guard
    item = db.session.get(ContentItem, item_id)
    if not item:
        return jsonify({'msg': '内容不存在'}), 404
    grant = None
    if current_user.role != 'admin' and current_user.id != item.author_id:
        grant = active_grant(current_user.id, item.id)
        if not grant:
            return jsonify({'msg': '没有权限修改该内容，请先申请编辑权'}), 403
    if (item.status or 'published') == 'hidden' and current_user.role != 'admin':
        return jsonify({'msg': '该内容已被隐藏，不能编辑'}), 403
    if current_user.id == item.author_id and item.status == 'rejected' and page_locked_today(item):
        return jsonify({'msg': '该页面今天已被连续驳回 3 次，请明天再重新提交'}), 403

    data = request.get_json(silent=True) or {}
    if 'title' in data:
        title = _clean_text(data.get('title'), 180)
        if not title:
            return jsonify({'msg': '标题不能为空'}), 400
        item.title = title
    if 'summary' in data:
        item.summary = _clean_text(data.get('summary'), 500)
    if 'body' in data:
        item.body = _clean_text(data.get('body'), 30000)
        if not item.summary:
            item.summary = item.body[:160]
    if 'category' in data:
        item.category = _clean_text(data.get('category'), 80)
    if 'tags' in data:
        item.tags = json.dumps(_clean_tags(data.get('tags')), ensure_ascii=False)
    if 'metadata' in data:
        item.metadata_json = json.dumps(_clean_metadata(data.get('metadata')), ensure_ascii=False)
    if 'link_url' in data:
        try:
            link_url = _validated_link_url(data.get('link_url'))
        except ValueError as error:
            return jsonify({'msg': str(error)}), 400
        item.link_url = link_url or None

    blocked = check_high(item.title, item.summary, item.body)
    if blocked:
        db.session.rollback()
        return jsonify({'msg': blocked}), 400

    if grant is not None:
        # 通过编辑授权修改他人页面：写入全局编辑记录
        record_edit(current_user, item, grant.reason)
    if current_user.id == item.author_id and item.status == 'rejected':
        submit_page(item)
    elif current_user.id == item.author_id and item.status == 'pending':
        item.submitted_at = datetime.utcnow()

    item.updated_at = datetime.utcnow()
    flag_low('page', item.id, item.author_id, item.title, item.title, item.body)
    db.session.commit()
    return jsonify(_serialize_item(item, current_user, detail=True)), 200


@bp.route('/items/<int:item_id>', methods=['DELETE'])
@jwt_required()
def delete_item(item_id):
    current_user = _current_user()
    guard = write_guard(current_user)
    if guard:
        return guard
    item = db.session.get(ContentItem, item_id)
    if not item:
        return jsonify({'msg': '内容不存在'}), 404
    if current_user.id != item.author_id and current_user.role != 'admin':
        return jsonify({'msg': '没有权限删除该内容'}), 403
    if current_user.role == 'admin' and current_user.id != item.author_id:
        reason = str((request.get_json(silent=True) or {}).get('reason') or '').strip()
        if not reason:
            return jsonify({'msg': '管理员删除必须给出理由，理由会公开发布到公示栏'}), 400
        record_deletion(current_user, 'page', item.title, reason)

    stored_names = [attachment.stored_name for attachment in item.attachments.all()]
    for comment in item.comments.all():
        stored_names.extend(
            attachment.stored_name for attachment in comment.attachments.all()
        )
    db.session.delete(item)
    db.session.commit()
    for stored_name in stored_names:
        delete_stored_object(stored_name)
    return jsonify({'msg': '已删除'}), 200


@bp.route('/items/<int:item_id>/attachments', methods=['POST'])
@jwt_required()
def upload_attachments(item_id):
    current_user = _current_user()
    guard = write_guard(current_user)
    if guard:
        return guard
    item = db.session.get(ContentItem, item_id)
    if not item:
        return jsonify({'msg': '内容不存在'}), 404
    if not current_user or (
        current_user.id != item.author_id
        and current_user.role != 'admin'
        and not active_grant(current_user.id, item.id)
    ):
        return jsonify({'msg': '没有权限上传附件'}), 403

    files = request.files.getlist('files')
    if not files:
        return jsonify({'msg': '没有选择文件'}), 400

    created = []
    for file_storage in files:
        original_name = os.path.basename(file_storage.filename or '').strip()[:255]
        if not original_name or '.' not in original_name:
            continue
        extension = original_name.rsplit('.', 1)[1].lower()
        if extension not in ALLOWED_EXTENSIONS:
            continue
        try:
            stored_name, size = store_upload(
                file_storage,
                original_name,
                max_bytes=MAX_FILE_BYTES,
            )
        except (ValueError, AttachmentStorageError) as error:
            current_app.logger.info('Skipped attachment %s: %s', original_name, error)
            continue
        except Exception:
            current_app.logger.exception('Failed to store attachment %s', original_name)
            continue
        attachment = ContentAttachment(
            content_id=item.id,
            original_name=original_name,
            stored_name=stored_name,
            mime_type=mime_type_for(original_name),
            size=size,
        )
        db.session.add(attachment)
        created.append(attachment)

    if not created:
        return jsonify({'msg': '文件类型不支持、文件为空或文件超过 20MB'}), 400
    db.session.commit()
    item.updated_at = datetime.utcnow()
    db.session.commit()
    return jsonify({
        'attachments': [_serialize_attachment(attachment) for attachment in created],
    }), 201


@bp.route('/attachments/<int:attachment_id>', methods=['GET'])
@jwt_required(optional=True)
def download_attachment(attachment_id):
    attachment = db.session.get(ContentAttachment, attachment_id)
    if not attachment:
        return jsonify({'msg': '附件不存在'}), 404
    return _serve_attachment(attachment)


@bp.route('/attachments/<int:attachment_id>', methods=['DELETE'])
@jwt_required()
def delete_attachment(attachment_id):
    current_user = _current_user()
    guard = write_guard(current_user)
    if guard:
        return guard
    attachment = db.session.get(ContentAttachment, attachment_id)
    if not attachment:
        return jsonify({'msg': '附件不存在'}), 404
    item = attachment.content
    if not current_user or (
        current_user.id != item.author_id
        and current_user.role != 'admin'
        and not active_grant(current_user.id, item.id)
    ):
        return jsonify({'msg': '没有权限删除附件'}), 403

    stored_name = attachment.stored_name
    db.session.delete(attachment)
    db.session.commit()
    delete_stored_object(stored_name)
    return jsonify({'msg': '附件已删除'}), 200


@bp.route('/items/<int:item_id>/comments', methods=['POST'])
@jwt_required()
def add_comment(item_id):
    current_user = _current_user()
    guard = write_guard(current_user)
    if guard:
        return guard
    item = db.session.get(ContentItem, item_id)
    if not item:
        return jsonify({'msg': '内容不存在'}), 404
    if current_user is None:
        return jsonify({'msg': '请先登录'}), 401
    if (item.status or 'published') != 'published' and current_user.role != 'admin' \
            and current_user.id != item.author_id:
        return jsonify({'msg': '内容不存在'}), 404

    data = request.get_json(silent=True) or {}
    body = _clean_text(data.get('body'), 2000)
    if not body:
        return jsonify({'msg': '评论不能为空'}), 400
    blocked = check_high(body)
    if blocked:
        return jsonify({'msg': blocked}), 400

    comment = ContentComment(
        content_id=item.id,
        author_id=current_user.id,
        body=body,
        is_hidden=False,
    )
    db.session.add(comment)
    item.updated_at = datetime.utcnow()
    db.session.flush()
    flag_low('hub_comment', comment.id, current_user.id, f'页面评论：{item.title}', body)
    db.session.commit()
    return jsonify(_serialize_comment(comment, current_user)), 201


@bp.route('/comments/<int:comment_id>', methods=['DELETE'])
@jwt_required()
def delete_comment(comment_id):
    current_user = _current_user()
    guard = write_guard(current_user)
    if guard:
        return guard
    comment = db.session.get(ContentComment, comment_id)
    if not comment:
        return jsonify({'msg': '评论不存在'}), 404
    if not current_user or (current_user.id != comment.author_id and current_user.role != 'admin'):
        return jsonify({'msg': '没有权限删除该评论'}), 403
    stored_names = [attachment.stored_name for attachment in comment.attachments.all()]
    db.session.delete(comment)
    db.session.commit()
    for stored_name in stored_names:
        delete_stored_object(stored_name)
    return jsonify({'msg': '评论已删除'}), 200


@bp.route('/comments/<int:comment_id>/attachments', methods=['POST'])
@jwt_required()
def upload_comment_attachments(comment_id):
    current_user = _current_user()
    guard = write_guard(current_user)
    if guard:
        return guard
    comment = db.session.get(ContentComment, comment_id)
    if not comment:
        return jsonify({'msg': '评论不存在'}), 404
    if not current_user or (current_user.id != comment.author_id and current_user.role != 'admin'):
        return jsonify({'msg': '没有权限上传附件'}), 403
    if comment.is_hidden and current_user.role != 'admin':
        return jsonify({'msg': '评论已隐藏，不能继续上传附件'}), 403

    files = request.files.getlist('files')
    if not files:
        return jsonify({'msg': '没有选择文件'}), 400
    remaining = max(0, 5 - comment.attachments.count())
    if not remaining:
        return jsonify({'msg': '每条评论最多 5 个附件'}), 400
    files = files[:remaining]

    created = []
    for file_storage in files:
        original_name = os.path.basename(file_storage.filename or '').strip()[:255]
        if not original_name or '.' not in original_name:
            continue
        extension = original_name.rsplit('.', 1)[1].lower()
        if extension not in ALLOWED_EXTENSIONS:
            continue
        try:
            stored_name, size = store_upload(
                file_storage,
                original_name,
                max_bytes=MAX_FILE_BYTES,
            )
        except (ValueError, AttachmentStorageError):
            continue
        except Exception:
            current_app.logger.exception('Failed to store comment attachment')
            continue

        record = CommentAttachment(
            comment_id=comment.id,
            original_name=original_name,
            stored_name=stored_name,
            mime_type=mime_type_for(original_name),
            size=size,
        )
        db.session.add(record)
        db.session.flush()
        url, preview_url = _attachment_urls('/api/hub/comment-attachments', record.id)
        created.append({
            'id': record.id,
            'original_name': record.original_name,
            'mime_type': record.mime_type,
            'size': record.size,
            'url': url,
            'preview_url': preview_url,
        })

    db.session.commit()
    if not created:
        return jsonify({'msg': '没有可上传的文件（检查扩展名与大小）'}), 400
    return jsonify({'attachments': created}), 201


@bp.route('/comment-attachments/<int:attachment_id>', methods=['GET'])
@jwt_required(optional=True)
def download_comment_attachment(attachment_id):
    attachment = db.session.get(CommentAttachment, attachment_id)
    if not attachment:
        return jsonify({'msg': '附件不存在'}), 404
    current_user = _current_user()
    if attachment.comment.is_hidden and (not current_user or current_user.role != 'admin'):
        return jsonify({'msg': '附件不存在'}), 404
    return _serve_attachment(attachment)


@bp.route('/comment-attachments/<int:attachment_id>', methods=['DELETE'])
@jwt_required()
def delete_comment_attachment(attachment_id):
    current_user = _current_user()
    guard = write_guard(current_user)
    if guard:
        return guard
    attachment = db.session.get(CommentAttachment, attachment_id)
    if not attachment:
        return jsonify({'msg': '附件不存在'}), 404
    comment = attachment.comment
    if not current_user or (current_user.id != comment.author_id and current_user.role != 'admin'):
        return jsonify({'msg': '没有权限删除附件'}), 403
    stored_name = attachment.stored_name
    db.session.delete(attachment)
    db.session.commit()
    delete_stored_object(stored_name)
    return jsonify({'msg': '附件已删除'}), 200


@bp.route('/items/<int:item_id>/reactions', methods=['POST'])
@jwt_required()
def toggle_reaction(item_id):
    current_user = _current_user()
    # 点赞、收藏不算发布内容，访客也能用；封禁仍然只针对正式账号
    if current_user and current_user.role != 'guest':
        guard = write_guard(current_user)
        if guard:
            return guard
    item = db.session.get(ContentItem, item_id)
    if not item:
        return jsonify({'msg': '内容不存在'}), 404
    if not current_user:
        return jsonify({'msg': '请先登录'}), 401

    data = request.get_json(silent=True) or {}
    reaction_type = _clean_text(data.get('reaction_type'), 16)
    if reaction_type not in REACTIONS:
        return jsonify({'msg': '无效的互动类型'}), 400

    existing = ContentReaction.query.filter_by(
        content_id=item.id, user_id=current_user.id, reaction_type=reaction_type,
    ).first()
    if existing:
        db.session.delete(existing)
    else:
        db.session.add(ContentReaction(
            content_id=item.id, user_id=current_user.id, reaction_type=reaction_type,
        ))
    db.session.commit()

    count_maps = _count_maps([item.id])
    reaction_map = _user_reaction_map([item.id], current_user.id)
    likes, favorites, _, _ = count_maps
    user_reactions = reaction_map.get(item.id, set())
    return jsonify({
        'likes': likes.get(item.id, 0),
        'favorites': favorites.get(item.id, 0),
        'liked': 'like' in user_reactions,
        'favorited': 'favorite' in user_reactions,
    }), 200


@bp.route('/stats', methods=['GET'])
@jwt_required(optional=True)
def stats():
    current_user = _current_user()
    module_counts = {module: 0 for module in MODULES}
    for module, count in db.session.query(
        ContentItem.module, func.count(ContentItem.id),
    ).filter(
        ContentItem.module.in_(MODULES),
        ContentItem.status == 'published',
    ).group_by(ContentItem.module).all():
        module_counts[module] = count

    category_rows = db.session.query(
        ContentItem.module, ContentItem.category,
    ).filter(
        ContentItem.module.in_(MODULES),
        ContentItem.status == 'published',
        ContentItem.category != '',
    ).distinct().all()
    categories = {}
    for module, category in category_rows:
        categories.setdefault(module, []).append(category)

    recent_items = ContentItem.query.filter(
        ContentItem.module.in_(MODULES),
        ContentItem.status == 'published',
    ).order_by(ContentItem.updated_at.desc()).limit(6).all()
    popular_items = ContentItem.query.filter(
        ContentItem.module.in_(MODULES),
        ContentItem.status == 'published',
    ).order_by(
        ContentItem.views.desc(), ContentItem.updated_at.desc(),
    ).limit(4).all()

    # 首页只要 10 条，这里合成一批查计数：线上单次查询有网络往返，
    # 一次多查 4 遍就是几秒钟的首屏等待。
    highlight_ids = sorted({item.id for item in recent_items} | {item.id for item in popular_items})
    count_maps = _count_maps(highlight_ids)
    reaction_map = _user_reaction_map(
        highlight_ids, current_user.id if current_user else None,
    )

    # 点赞/收藏总数一次分组查完，不再分两条 count
    reaction_totals = dict(db.session.query(
        ContentReaction.reaction_type, func.count(ContentReaction.id),
    ).group_by(ContentReaction.reaction_type).all())

    payload = {
        'total': sum(module_counts.values()),
        'by_module': module_counts,
        'likes': reaction_totals.get('like', 0),
        'favorites': reaction_totals.get('favorite', 0),
        'comments': ContentComment.query.filter(ContentComment.is_hidden.is_(False)).count(),
        'categories': categories,
        'recent': [
            _serialize_item(item, current_user, count_maps, reaction_map)
            for item in recent_items
        ],
        'popular': [
            _serialize_item(item, current_user, count_maps, reaction_map)
            for item in popular_items
        ],
        'my_items': 0,
        'my_favorites': 0,
    }
    if current_user:
        payload['my_items'] = ContentItem.query.filter_by(author_id=current_user.id).count()
        payload['my_favorites'] = ContentReaction.query.filter_by(
            user_id=current_user.id, reaction_type='favorite',
        ).count()
    return jsonify(payload), 200
