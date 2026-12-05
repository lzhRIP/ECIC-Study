"""管理员后台接口（权限代码 0 可访问）。

接口与前端解耦：现有构建产物只覆盖评论管理与意见箱，
其余治理能力通过本模块的 REST 接口提供。
"""

import re
import uuid
from datetime import datetime, timedelta

from flask import Blueprint, current_app, jsonify, request
from sqlalchemy import case, func, or_
from sqlalchemy.exc import IntegrityError

from app import db
from app.models.forum import ForumComment, ForumPost, ForumRating, ForumVote
from app.models.hub import ContentAttachment, ContentComment, ContentItem
from app.models.moderation import (
    Appeal,
    Ban,
    DeletionRecord,
    EditRecord,
    EditRequest,
    Report,
    UserWarning,
)
from app.models.user import User
from app.routes.hub import MODULES
from app.services.access import (
    active_ban,
    admin_required,
    current_user,
    iso,
    online_payload,
    role_label,
)
from app.services.attachment_storage import delete_stored_object
from app.services.moderation import (
    SETTING_RULES,
    SETTING_WORDS_HIGH,
    SETTING_WORDS_LOW,
    TARGET_LABELS,
    approve_page,
    ban_days_choices,
    ban_user,
    get_setting,
    hide_report_target,
    reject_page,
    record_deletion,
    set_setting,
    warn_user,
    warning_count,
)

bp = Blueprint('admin_api', __name__, url_prefix='/api/admin')

USERNAME_PATTERN = re.compile(r'^[A-Za-z0-9_\-\u4e00-\u9fff]{3,24}$')
PAGE_STATUS_LABELS = {
    'pending': '待审',
    'published': '已发布',
    'rejected': '已驳回',
    'hidden': '已隐藏',
}
REPORT_STATUS_LABELS = {'pending': '未处理', 'dismissed': '已驳回', 'actioned': '已处置'}
BAN_DAY_CHOICES = (1, 3, 7, 14, 30)


# ---------- 公共小工具 ----------

def _page_args(default_size=20, max_size=100):
    try:
        page = max(1, int(request.args.get('page', 1)))
    except (TypeError, ValueError):
        page = 1
    try:
        per_page = min(max_size, max(1, int(request.args.get('per_page', default_size))))
    except (TypeError, ValueError):
        per_page = default_size
    return page, per_page


def _json():
    return request.get_json(silent=True) or {}


def _page_payload(item):
    reviewer = db.session.get(User, item.reviewed_by_id) if item.reviewed_by_id else None
    author = db.session.get(User, item.author_id) if item.author_id else None
    return {
        'id': item.id,
        'uid': item.uid,
        'module': item.module,
        'title': item.title,
        'summary': item.summary,
        'body': item.body,
        'category': item.category,
        'status': item.status,
        'status_label': PAGE_STATUS_LABELS.get(item.status, item.status),
        'review_note': item.review_note or '',
        'reviewer': '系统代管' if item.reviewed_by_id is None and item.reviewed_at else (
            (reviewer.username if reviewer else '')
        ),
        'reviewed_at': iso(item.reviewed_at),
        'reject_count': item.reject_count or 0,
        'last_reject_date': item.last_reject_date or '',
        'assigned_admin_id': item.assigned_admin_id,
        'author_id': item.author_id,
        'author': author.username if author else '',
        'author_role': author.role if author else '',
        'created_at': iso(item.created_at),
        'submitted_at': iso(item.submitted_at),
        'updated_at': iso(item.updated_at),
        'attachments': [
            {
                'id': attachment.id,
                'original_name': attachment.original_name,
                'url': f'/api/hub/attachments/{attachment.id}',
                'preview_url': f'/api/hub/attachments/{attachment.id}?preview=1',
            }
            for attachment in item.attachments.order_by(ContentAttachment.id.asc()).all()
        ],
    }


def _edit_request_payload(item):
    page = db.session.get(ContentItem, item.page_id)
    requester = db.session.get(User, item.requester_id)
    reviewer = db.session.get(User, item.reviewed_by_id) if item.reviewed_by_id else None
    return {
        'id': item.id,
        'status': item.status,
        'reason': item.reason,
        'requester_id': item.requester_id,
        'requester': requester.username if requester else '',
        'requester_role': requester.role if requester else '',
        'page_id': item.page_id,
        'page_title': page.title if page else '',
        'page_summary': page.summary if page else '',
        'page_body': page.body if page else '',
        'reviewer': reviewer.username if reviewer else ('系统代管' if item.reviewed_at else ''),
        'review_note': item.review_note or '',
        'reviewed_at': iso(item.reviewed_at),
        'expires_at': iso(item.expires_at),
        'created_at': iso(item.created_at),
    }


def _report_payload(report):
    reporter = report.reporter
    author = db.session.get(User, report.target_author_id) if report.target_author_id else None
    return {
        'id': report.id,
        'target_type': report.target_type,
        'target_type_label': TARGET_LABELS.get(report.target_type, report.target_type),
        'target_id': report.target_id,
        'target_title': report.target_title,
        'content': report.evidence,
        'reason': report.reason,
        'status': report.status,
        'status_label': REPORT_STATUS_LABELS.get(report.status, report.status),
        'reporter': reporter.username if reporter else '系统识别',
        'reporter_role': reporter.role if reporter else '',
        'system': report.reporter_id is None,
        'target_author_id': report.target_author_id,
        'target_author': author.username if author else '',
        'target_author_role': author.role if author else '',
        'author_warning_count': warning_count(report.target_author_id) if report.target_author_id else 0,
        'handler': report.handled_by.username if report.handled_by else '',
        'handled_at': iso(report.handled_at),
        'created_at': iso(report.created_at),
    }


def _appeal_payload(appeal, admin):
    ban = appeal.ban
    appellant = appeal.appellant
    banner = db.session.get(User, ban.banned_by_id) if ban.banned_by_id else None
    reviewer = db.session.get(User, appeal.reviewed_by_id) if appeal.reviewed_by_id else None
    reviewed_by_me = Appeal.query.filter_by(
        ban_id=ban.id, reviewed_by_id=admin.id,
    ).first() is not None
    appeals_used = Appeal.query.filter_by(ban_id=ban.id).count()
    return {
        'id': appeal.id,
        'status': appeal.status,
        'content': appeal.content,
        'appellant_id': appeal.appellant_id,
        'appellant': appellant.username if appellant else '',
        'appellant_role': appellant.role if appellant else '',
        'ban_id': ban.id,
        'ban_reason': ban.reason,
        'evidence': ban.evidence,
        'banned_until': iso(ban.banned_until),
        'lifted_at': iso(ban.lifted_at),
        'appeals_used': appeals_used,
        'appeals_left': max(0, 5 - appeals_used),
        'banner': banner.username if banner else '系统代管',
        'reviewer': reviewer.username if reviewer else ('系统代管' if appeal.reviewed_at else ''),
        'review_note': appeal.review_note or '',
        'reviewed_at': iso(appeal.reviewed_at),
        'created_at': iso(appeal.created_at),
        'can_review': appeal.status == 'pending' and not reviewed_by_me,
    }


def _ban_payload(ban, now=None):
    now = now or datetime.utcnow()
    user = ban.user
    banner = db.session.get(User, ban.banned_by_id) if ban.banned_by_id else None
    active = ban.lifted_at is None and ban.banned_until > now
    remaining = max(0, int((ban.banned_until - now).total_seconds())) if active else 0
    return {
        'id': ban.id,
        'user_id': ban.user_id,
        'username': user.username if user else '',
        'user_role': user.role if user else '',
        'reason': ban.reason,
        'evidence': ban.evidence,
        'banned_by': banner.username if banner else '系统代管',
        'banned_until': iso(ban.banned_until),
        'lifted_at': iso(ban.lifted_at),
        'days': max(1, int(round((ban.banned_until - ban.created_at).total_seconds() / 86400)))
        if ban.created_at else None,
        'active': active,
        'remaining_seconds': remaining,
        'created_at': iso(ban.created_at),
    }


def _user_payload(user, now=None):
    ban = active_ban(user.id)
    return {
        'id': user.id,
        'username': user.username,
        'role': user.role,
        'role_label': role_label(user),
        'signature': user.description or '',
        'nickname': user.nickname or '',
        'created_at': iso(user.created_at),
        'last_active_at': iso(user.last_active_at),
        'banned': bool(ban),
        'ban_until': iso(ban.banned_until) if ban else None,
    }


def _delete_stored(names):
    for stored_name in names:
        try:
            delete_stored_object(stored_name)
        except Exception:
            current_app.logger.exception('Failed to delete stored attachment %s', stored_name)


# ---------- 概览 / 在线 ----------

@bp.route('/overview', methods=['GET'])
@admin_required
def overview():
    pending_pages = ContentItem.query.filter_by(status='pending').count()
    pending_requests = EditRequest.query.filter_by(status='pending').count()
    pending_reports = Report.query.filter_by(status='pending').count()
    pending_appeals = Appeal.query.filter_by(status='pending').count()
    unread_feedback = 0
    from app.models.feedback import FeedbackNote
    unread_feedback = FeedbackNote.query.filter_by(status='new').count()

    stats = {
        'users': User.query.filter(User.role != 'guest').count(),
        'pages': ContentItem.query.filter(ContentItem.module.in_(MODULES)).count(),
        'forum_posts': ForumPost.query.count(),
        'forum_comments': ForumComment.query.count(),
        'hub_comments': ContentComment.query.count(),
        'pending_pages': pending_pages,
        'pending_edit_requests': pending_requests,
        'pending_reports': pending_reports,
        'pending_appeals': pending_appeals,
        'unread_feedback': unread_feedback,
    }
    todo = {
        'pages': pending_pages,
        'edit_requests': pending_requests,
        'reports': pending_reports,
        'appeals': pending_appeals,
        'feedback': unread_feedback,
    }
    return jsonify({
        'stats': stats,
        'todo': todo,
        'todo_text': (
            f'待审页面 {pending_pages} · 编辑申请 {pending_requests} · '
            f'未处理举报 {pending_reports} · 待审申诉 {pending_appeals} · '
            f'未读意见 {unread_feedback}'
        ),
        'online': online_payload(),
    }), 200


@bp.route('/online', methods=['GET'])
@admin_required
def online():
    return jsonify(online_payload()), 200


# ---------- 页面审批 / 页面管理 ----------

@bp.route('/pages', methods=['GET'])
@admin_required
def list_pages():
    status = (request.args.get('status') or '').strip()
    keyword = (request.args.get('q') or '').strip()[:80]
    page, per_page = _page_args()

    query = ContentItem.query.filter(ContentItem.module.in_(MODULES))
    if status in PAGE_STATUS_LABELS:
        query = query.filter(ContentItem.status == status)
    if keyword:
        like = f'%{keyword}%'
        query = query.filter(or_(
            ContentItem.title.ilike(like),
            ContentItem.body.ilike(like),
        ))
    pagination = query.order_by(
        ContentItem.submitted_at.desc().nullslast(),
        ContentItem.updated_at.desc(),
    ).paginate(page=page, per_page=per_page, error_out=False)

    counts = {
        key: ContentItem.query.filter(
            ContentItem.module.in_(MODULES), ContentItem.status == key,
        ).count()
        for key in PAGE_STATUS_LABELS
    }
    counts['all'] = ContentItem.query.filter(ContentItem.module.in_(MODULES)).count()
    return jsonify({
        'pages': [_page_payload(item) for item in pagination.items],
        'page': page,
        'per_page': per_page,
        'total': pagination.total,
        'has_more': pagination.has_next,
        'counts': counts,
    }), 200


@bp.route('/pages/<int:page_id>/approve', methods=['POST'])
@admin_required
def approve_page_view(page_id):
    admin = current_user()
    item = db.session.get(ContentItem, page_id)
    if not item or item.module not in MODULES:
        return jsonify({'msg': '页面不存在'}), 404
    if item.status != 'pending':
        return jsonify({'msg': '该页面不在待审状态'}), 409
    approve_page(item, reviewer_id=admin.id)
    db.session.commit()
    return jsonify({'page': _page_payload(item)}), 200


@bp.route('/pages/<int:page_id>/reject', methods=['POST'])
@admin_required
def reject_page_view(page_id):
    admin = current_user()
    item = db.session.get(ContentItem, page_id)
    if not item or item.module not in MODULES:
        return jsonify({'msg': '页面不存在'}), 404
    if item.status != 'pending':
        return jsonify({'msg': '该页面不在待审状态'}), 409
    reason = str(_json().get('reason') or '').strip()
    if not reason:
        return jsonify({'msg': '驳回必须填写理由'}), 400
    reject_page(item, reason, reviewer_id=admin.id)
    db.session.commit()
    return jsonify({'page': _page_payload(item)}), 200


@bp.route('/pages/<int:page_id>', methods=['DELETE'])
@admin_required
def delete_page_view(page_id):
    admin = current_user()
    item = db.session.get(ContentItem, page_id)
    if not item or item.module not in MODULES:
        return jsonify({'msg': '页面不存在'}), 404
    reason = str(_json().get('reason') or '').strip()
    if not reason:
        return jsonify({'msg': '删除必须给出理由，理由会公开发布到公示栏'}), 400
    stored_names = [attachment.stored_name for attachment in item.attachments.all()]
    for comment in item.comments.all():
        stored_names.extend(attachment.stored_name for attachment in comment.attachments.all())
    EditRequest.query.filter_by(page_id=item.id).delete(synchronize_session=False)
    record_deletion(admin, 'page', item.title, reason)
    db.session.delete(item)
    db.session.commit()
    _delete_stored(stored_names)
    return jsonify({'msg': '页面已删除，删除记录已公示'}), 200


@bp.route('/hub-comments/<int:comment_id>', methods=['DELETE'])
@admin_required
def delete_hub_comment_view(comment_id):
    admin = current_user()
    comment = db.session.get(ContentComment, comment_id)
    if not comment:
        return jsonify({'msg': '评论不存在'}), 404
    reason = str(_json().get('reason') or '').strip()
    if not reason:
        return jsonify({'msg': '删除必须给出理由，理由会公开发布到公示栏'}), 400
    title = f'页面评论（{comment.content.title if comment.content else ""}）：{(comment.body or "")[:40]}'
    stored_names = [attachment.stored_name for attachment in comment.attachments.all()]
    record_deletion(admin, 'hub_comment', title, reason)
    db.session.delete(comment)
    db.session.commit()
    _delete_stored(stored_names)
    return jsonify({'msg': '评论已删除，删除记录已公示'}), 200


@bp.route('/forum/posts/<int:post_id>', methods=['DELETE'])
@admin_required
def delete_forum_post_view(post_id):
    admin = current_user()
    post = db.session.get(ForumPost, post_id)
    if not post:
        return jsonify({'msg': '论坛内容不存在'}), 404
    reason = str(_json().get('reason') or '').strip()
    if not reason:
        return jsonify({'msg': '删除必须给出理由，理由会公开发布到公示栏'}), 400
    record_deletion(admin, 'forum_post', post.title, reason)
    db.session.delete(post)
    db.session.commit()
    return jsonify({'msg': '论坛内容已删除，删除记录已公示'}), 200


@bp.route('/forum/comments/<int:comment_id>', methods=['DELETE'])
@admin_required
def delete_forum_comment_view(comment_id):
    admin = current_user()
    comment = db.session.get(ForumComment, comment_id)
    if not comment:
        return jsonify({'msg': '评论不存在'}), 404
    reason = str(_json().get('reason') or '').strip()
    if not reason:
        return jsonify({'msg': '删除必须给出理由，理由会公开发布到公示栏'}), 400
    title = f'论坛评论：{(comment.body or "")[:40]}'
    record_deletion(admin, 'forum_comment', title, reason)
    db.session.delete(comment)
    db.session.commit()
    return jsonify({'msg': '评论已删除，删除记录已公示'}), 200


# ---------- 编辑申请审批 ----------

@bp.route('/edit-requests', methods=['GET'])
@admin_required
def list_edit_requests():
    status = (request.args.get('status') or '').strip()
    page, per_page = _page_args()
    query = EditRequest.query
    if status in {'pending', 'approved', 'rejected', 'revoked'}:
        query = query.filter(EditRequest.status == status)
    pagination = query.order_by(
        EditRequest.created_at.desc(),
    ).paginate(page=page, per_page=per_page, error_out=False)
    counts = {
        key: EditRequest.query.filter_by(status=key).count()
        for key in ('pending', 'approved', 'rejected', 'revoked')
    }
    return jsonify({
        'requests': [_edit_request_payload(item) for item in pagination.items],
        'page': page,
        'per_page': per_page,
        'total': pagination.total,
        'has_more': pagination.has_next,
        'counts': counts,
    }), 200


@bp.route('/edit-requests/<int:request_id>/approve', methods=['POST'])
@admin_required
def approve_edit_request(request_id):
    admin = current_user()
    item = db.session.get(EditRequest, request_id)
    if not item:
        return jsonify({'msg': '申请不存在'}), 404
    if item.status != 'pending':
        return jsonify({'msg': '该申请不在待审状态'}), 409
    page = db.session.get(ContentItem, item.page_id)
    if not page:
        return jsonify({'msg': '目标页面不存在'}), 404
    hours = int(current_app.config.get('EDIT_GRANT_HOURS', 24))

    # 同一用户对同一页面只保留一条有效授权
    EditRequest.query.filter(
        EditRequest.requester_id == item.requester_id,
        EditRequest.page_id == item.page_id,
        EditRequest.status == 'approved',
    ).update({'status': 'revoked'}, synchronize_session=False)

    item.status = 'approved'
    item.reviewed_by_id = admin.id
    item.reviewed_at = datetime.utcnow()
    item.expires_at = datetime.utcnow() + timedelta(hours=hours)
    item.review_note = ''
    db.session.commit()
    return jsonify({'request': _edit_request_payload(item)}), 200


@bp.route('/edit-requests/<int:request_id>/reject', methods=['POST'])
@admin_required
def reject_edit_request(request_id):
    admin = current_user()
    item = db.session.get(EditRequest, request_id)
    if not item:
        return jsonify({'msg': '申请不存在'}), 404
    if item.status != 'pending':
        return jsonify({'msg': '该申请不在待审状态'}), 409
    reason = str(_json().get('reason') or '').strip()
    if not reason:
        return jsonify({'msg': '驳回必须填写理由'}), 400
    item.status = 'rejected'
    item.reviewed_by_id = admin.id
    item.reviewed_at = datetime.utcnow()
    item.review_note = reason
    db.session.commit()
    return jsonify({'request': _edit_request_payload(item)}), 200


@bp.route('/edit-requests/<int:request_id>/revoke', methods=['POST'])
@admin_required
def revoke_edit_request(request_id):
    item = db.session.get(EditRequest, request_id)
    if not item:
        return jsonify({'msg': '申请不存在'}), 404
    if item.status != 'approved':
        return jsonify({'msg': '只有已批准的授权可以撤销'}), 409
    item.status = 'revoked'
    item.reviewed_at = datetime.utcnow()
    db.session.commit()
    return jsonify({'request': _edit_request_payload(item)}), 200


# ---------- 举报处置 ----------

@bp.route('/reports', methods=['GET'])
@admin_required
def list_reports():
    status = (request.args.get('status') or 'all').strip()
    page, per_page = _page_args()
    query = Report.query
    if status in {'pending', 'dismissed', 'actioned'}:
        query = query.filter(Report.status == status)
    pagination = query.order_by(
        case((Report.status == 'pending', 0), else_=1),
        Report.created_at.desc(),
    ).paginate(page=page, per_page=per_page, error_out=False)
    counts = {
        key: Report.query.filter_by(status=key).count()
        for key in ('pending', 'dismissed', 'actioned')
    }
    counts['all'] = Report.query.count()
    return jsonify({
        'reports': [_report_payload(item) for item in pagination.items],
        'page': page,
        'per_page': per_page,
        'total': pagination.total,
        'has_more': pagination.has_next,
        'counts': counts,
    }), 200


@bp.route('/reports/<int:report_id>/dismiss', methods=['POST'])
@admin_required
def dismiss_report(report_id):
    admin = current_user()
    report = db.session.get(Report, report_id)
    if not report:
        return jsonify({'msg': '举报不存在'}), 404
    if report.status != 'pending':
        return jsonify({'msg': '该举报已处理'}), 409
    report.status = 'dismissed'
    report.handled_by_id = admin.id
    report.handled_at = datetime.utcnow()
    db.session.commit()
    return jsonify({'report': _report_payload(report)}), 200


@bp.route('/reports/<int:report_id>/ban', methods=['POST'])
@admin_required
def ban_from_report(report_id):
    admin = current_user()
    report = db.session.get(Report, report_id)
    if not report:
        return jsonify({'msg': '举报不存在'}), 404
    if report.status != 'pending':
        return jsonify({'msg': '该举报已处理'}), 409
    data = _json()
    try:
        days = int(data.get('days'))
    except (TypeError, ValueError):
        return jsonify({'msg': '请选择封禁时长（1/3/7/14/30 天）'}), 400
    if days not in ban_days_choices():
        return jsonify({'msg': '封禁时长不合法'}), 400
    target = db.session.get(User, report.target_author_id) if report.target_author_id else None
    if not target:
        return jsonify({'msg': '被举报内容的作者已不存在'}), 404
    if target.role == 'admin':
        return jsonify({'msg': '管理员账号不可被封禁'}), 400
    if active_ban(target.id):
        return jsonify({'msg': '该用户已有生效中的封禁，不能重复封禁'}), 409

    evidence = report.evidence
    if not evidence:
        from app.services.moderation import target_snapshot
        snapshot = target_snapshot(report.target_type, report.target_id)
        evidence = snapshot[1] if snapshot else ''
    reason = str(data.get('reason') or '').strip() or f'举报处置：{report.reason}'
    ban_user(target, days, reason, admin, evidence=evidence)
    hidden_title = hide_report_target(report, admin, f'{reason}（封禁 {target.username} {days} 天，内容一并隐藏）')
    report.status = 'actioned'
    report.handled_by_id = admin.id
    report.handled_at = datetime.utcnow()
    db.session.commit()
    return jsonify({
        'msg': f'已封禁 {target.username} {days} 天，内容《{hidden_title or report.target_title}》已删除',
        'report': _report_payload(report),
    }), 200


@bp.route('/reports/<int:report_id>/warn', methods=['POST'])
@admin_required
def warn_from_report(report_id):
    """删除被举报内容但不封禁作者，同时给作者记一次警告。"""
    admin = current_user()
    report = db.session.get(Report, report_id)
    if not report:
        return jsonify({'msg': '举报不存在'}), 404
    if report.status != 'pending':
        return jsonify({'msg': '该举报已处理'}), 409
    target = db.session.get(User, report.target_author_id) if report.target_author_id else None
    if not target:
        return jsonify({'msg': '被举报内容的作者已不存在'}), 404
    if target.role == 'admin':
        return jsonify({'msg': '管理员账号不可被警告'}), 400
    data = _json()
    reason = str(data.get('reason') or '').strip() or f'举报处置：{report.reason}'
    hidden_title = hide_report_target(report, admin, f'{reason}（删除内容并警告 {target.username}）')
    count = warn_user(target, reason, admin, report_id=report.id)
    report.status = 'actioned'
    report.handled_by_id = admin.id
    report.handled_at = datetime.utcnow()
    db.session.commit()
    msg = f'已删除内容《{hidden_title or report.target_title}》并警告 {target.username}（累计 {count} 次）'
    if count >= 3:
        msg += '，已自动提交封禁评估'
    return jsonify({'msg': msg, 'warning_count': count, 'report': _report_payload(report)}), 200


# ---------- 申诉审批 ----------

@bp.route('/appeals', methods=['GET'])
@admin_required
def list_appeals():
    admin = current_user()
    status = (request.args.get('status') or 'all').strip()
    page, per_page = _page_args()
    query = Appeal.query
    if status in {'pending', 'approved', 'rejected'}:
        query = query.filter(Appeal.status == status)
    pagination = query.order_by(
        case((Appeal.status == 'pending', 0), else_=1),
        Appeal.created_at.desc(),
    ).paginate(page=page, per_page=per_page, error_out=False)
    counts = {
        key: Appeal.query.filter_by(status=key).count()
        for key in ('pending', 'approved', 'rejected')
    }
    counts['all'] = Appeal.query.count()
    return jsonify({
        'appeals': [_appeal_payload(item, admin) for item in pagination.items],
        'page': page,
        'per_page': per_page,
        'total': pagination.total,
        'has_more': pagination.has_next,
        'counts': counts,
    }), 200


def _review_appeal(appeal_id, approve):
    admin = current_user()
    appeal = db.session.get(Appeal, appeal_id)
    if not appeal:
        return jsonify({'msg': '申诉不存在'}), 404
    if appeal.status != 'pending':
        return jsonify({'msg': '该申诉已处理'}), 409
    if Appeal.query.filter_by(ban_id=appeal.ban_id, reviewed_by_id=admin.id).first():
        return jsonify({'msg': '每条封禁的申诉，每位管理员只能审批一次'}), 403

    data = _json()
    note = str(data.get('reason') or '').strip()
    appeal.reviewed_by_id = admin.id
    appeal.reviewed_at = datetime.utcnow()
    appeal.review_note = note
    if approve:
        appeal.status = 'approved'
        ban = appeal.ban
        if ban and ban.lifted_at is None:
            ban.lifted_at = datetime.utcnow()
    else:
        appeal.status = 'rejected'
    db.session.commit()
    return jsonify({'appeal': _appeal_payload(appeal, admin)}), 200


@bp.route('/appeals/<int:appeal_id>/approve', methods=['POST'])
@admin_required
def approve_appeal(appeal_id):
    return _review_appeal(appeal_id, True)


@bp.route('/appeals/<int:appeal_id>/reject', methods=['POST'])
@admin_required
def reject_appeal(appeal_id):
    return _review_appeal(appeal_id, False)


# ---------- 封禁管理 ----------

@bp.route('/bans', methods=['GET'])
@admin_required
def list_bans():
    page, per_page = _page_args()
    pagination = Ban.query.order_by(Ban.created_at.desc()).paginate(
        page=page, per_page=per_page, error_out=False,
    )
    now = datetime.utcnow()
    return jsonify({
        'bans': [_ban_payload(item, now) for item in pagination.items],
        'page': page,
        'per_page': per_page,
        'total': pagination.total,
        'has_more': pagination.has_next,
    }), 200


@bp.route('/bans/<int:ban_id>/lift', methods=['POST'])
@admin_required
def lift_ban(ban_id):
    ban = db.session.get(Ban, ban_id)
    if not ban:
        return jsonify({'msg': '封禁记录不存在'}), 404
    if ban.lifted_at:
        return jsonify({'msg': '该封禁已解除'}), 409
    ban.lifted_at = datetime.utcnow()
    db.session.commit()
    return jsonify({'ban': _ban_payload(ban)}), 200


# ---------- 用户管理 ----------

@bp.route('/users', methods=['GET'])
@admin_required
def list_users():
    page, per_page = _page_args(default_size=50)
    keyword = (request.args.get('q') or '').strip()[:80]
    include_guest = request.args.get('include_guest') == '1'
    query = User.query
    if not include_guest:
        query = query.filter(User.role != 'guest')
    if keyword:
        like = f'%{keyword}%'
        query = query.filter(or_(
            User.username.ilike(like),
            User.nickname.ilike(like),
            User.description.ilike(like),
        ))
    pagination = query.order_by(User.id.asc()).paginate(
        page=page, per_page=per_page, error_out=False,
    )
    return jsonify({
        'users': [_user_payload(item) for item in pagination.items],
        'page': page,
        'per_page': per_page,
        'total': pagination.total,
        'has_more': pagination.has_next,
    }), 200


@bp.route('/users/<int:user_id>/role', methods=['PATCH'])
@admin_required
def set_user_role(user_id):
    admin = current_user()
    target = db.session.get(User, user_id)
    if not target:
        return jsonify({'msg': '用户不存在'}), 404
    if target.id == admin.id:
        return jsonify({'msg': '不能修改自己的身份'}), 400
    role = str(_json().get('role') or '').strip()
    if role not in {'admin', 'student'}:
        return jsonify({'msg': '身份只能是管理员或学生'}), 400
    if role == 'admin' and target.role != 'admin':
        limit = int(current_app.config.get('ADMIN_MAX_COUNT', 5))
        if User.query.filter_by(role='admin').count() >= limit:
            return jsonify({'msg': f'管理员数量已达上限（{limit} 位）'}), 400
    target.role = role
    db.session.commit()
    return jsonify({'user': _user_payload(target)}), 200


@bp.route('/users/<int:user_id>/username', methods=['PATCH'])
@admin_required
def rename_user(user_id):
    """管理员修改用户的 ID（用于重名、冒名或不合适的 ID）。"""
    target = db.session.get(User, user_id)
    if not target:
        return jsonify({'msg': '用户不存在'}), 404
    if target.role == 'guest':
        return jsonify({'msg': '访客没有固定 ID，无需修改'}), 400
    username = str(_json().get('username') or '').strip()
    if not USERNAME_PATTERN.fullmatch(username):
        return jsonify({'msg': 'ID 需要 3-24 个字符，只能用中英文、数字、下划线或短横线'}), 400
    if username.lower().startswith('guest-'):
        return jsonify({'msg': 'ID 不能以 guest- 开头'}), 400
    existing = User.query.filter(func.lower(User.username) == username.lower()).first()
    if existing and existing.id != target.id:
        return jsonify({'msg': '这个 ID 已经有人用了'}), 409
    old = target.username
    target.username = username
    # 昵称还停留在旧 ID 的，一并改掉，避免右上角显示的还是旧名字
    if (target.nickname or '').strip() in ('', old):
        target.nickname = username
    try:
        db.session.commit()
    except IntegrityError:
        db.session.rollback()
        return jsonify({'msg': '这个 ID 已经有人用了'}), 409
    return jsonify({'msg': f'已把 {old} 改为 {username}', 'user': _user_payload(target)}), 200


@bp.route('/users/<int:user_id>/password', methods=['POST'])
@admin_required
def reset_user_password(user_id):
    target = db.session.get(User, user_id)
    if not target:
        return jsonify({'msg': '用户不存在'}), 404
    password = str(_json().get('password') or '')
    if len(password) < 6:
        return jsonify({'msg': '密码至少 6 位'}), 400
    if len(password) > 72:
        return jsonify({'msg': '密码太长了，请控制在 72 位以内'}), 400
    target.set_password(password)
    db.session.commit()
    return jsonify({'msg': f'已重置 {target.username} 的密码'}), 200


@bp.route('/users/<int:user_id>/ban', methods=['POST'])
@admin_required
def ban_user_view(user_id):
    admin = current_user()
    target = db.session.get(User, user_id)
    if not target:
        return jsonify({'msg': '用户不存在'}), 404
    if target.role == 'admin':
        return jsonify({'msg': '管理员账号不可被封禁'}), 400
    data = _json()
    try:
        days = int(data.get('days'))
    except (TypeError, ValueError):
        return jsonify({'msg': '请选择封禁时长（1/3/7/14/30 天）'}), 400
    if days not in ban_days_choices():
        return jsonify({'msg': '封禁时长不合法'}), 400
    if active_ban(target.id):
        return jsonify({'msg': '该用户已有生效中的封禁'}), 409
    reason = str(data.get('reason') or '').strip() or '管理员手动封禁'
    ban = ban_user(target, days, reason, admin)
    db.session.commit()
    return jsonify({'ban': _ban_payload(ban)}), 201


@bp.route('/users/<int:user_id>', methods=['DELETE'])
@admin_required
def delete_user(user_id):
    """删除用户：需同时提交管理员自己的登录密码与确认标记（对应两次确认）。"""
    admin = current_user()
    target = db.session.get(User, user_id)
    if not target:
        return jsonify({'msg': '用户不存在'}), 404
    if target.id == admin.id:
        return jsonify({'msg': '不能删除自己的账号'}), 400
    if target.role == 'admin':
        return jsonify({'msg': '管理员账号不可删除'}), 400

    data = _json()
    if not admin.check_password(str(data.get('password') or '')):
        return jsonify({'msg': '删除确认失败：您输入的管理员登录密码不正确'}), 403
    if data.get('confirm') is not True:
        return jsonify({'msg': '请在确认框再次确认删除'}), 400

    stored_names = _purge_user(target)
    db.session.commit()
    _delete_stored(stored_names)
    return jsonify({'msg': f'用户 {target.username} 及其发布的内容已删除'}), 200


def _purge_user(target):
    """删除用户及其发布内容，返回待清理的附件存储名。"""
    stored_names = []
    items = ContentItem.query.filter_by(author_id=target.id).all()
    item_ids = [item.id for item in items]
    for item in items:
        stored_names.extend(attachment.stored_name for attachment in item.attachments.all())
        for comment in item.comments.all():
            stored_names.extend(attachment.stored_name for attachment in comment.attachments.all())
    comments = ContentComment.query.filter(
        ContentComment.author_id == target.id,
        ~ContentComment.content_id.in_(item_ids),
    ).all() if item_ids else ContentComment.query.filter_by(author_id=target.id).all()
    for comment in comments:
        stored_names.extend(attachment.stored_name for attachment in comment.attachments.all())
        db.session.delete(comment)
    for item in items:
        db.session.delete(item)
    if item_ids:
        EditRequest.query.filter(
            EditRequest.page_id.in_(item_ids),
        ).delete(synchronize_session=False)

    for comment in ForumComment.query.filter_by(author_id=target.id).all():
        db.session.delete(comment)
    for post in ForumPost.query.filter_by(author_id=target.id).all():
        db.session.delete(post)
    ForumVote.query.filter_by(voter_id=target.id).delete(synchronize_session=False)
    ForumRating.query.filter_by(rater_id=target.id).delete(synchronize_session=False)
    from app.models.hub import ContentReaction
    ContentReaction.query.filter_by(user_id=target.id).delete(synchronize_session=False)

    EditRequest.query.filter_by(requester_id=target.id).delete(synchronize_session=False)
    # 公示栏的编辑记录保留文字快照，只断开用户外键
    EditRecord.query.filter_by(editor_id=target.id).update(
        {'editor_id': None}, synchronize_session=False,
    )
    Appeal.query.filter_by(appellant_id=target.id).delete(synchronize_session=False)
    Ban.query.filter_by(user_id=target.id).delete(synchronize_session=False)
    Report.query.filter(or_(
        Report.reporter_id == target.id,
        Report.target_author_id == target.id,
    )).delete(synchronize_session=False)

    # 目标账号即使曾被降级，也可能留下审批/处置类外键；保留记录文字，断开引用
    ContentItem.query.filter_by(reviewed_by_id=target.id).update(
        {'reviewed_by_id': None}, synchronize_session=False,
    )
    ContentComment.query.filter_by(hidden_by_id=target.id).update(
        {'hidden_by_id': None}, synchronize_session=False,
    )
    Report.query.filter_by(handled_by_id=target.id).update(
        {'handled_by_id': None}, synchronize_session=False,
    )
    Ban.query.filter_by(banned_by_id=target.id).update(
        {'banned_by_id': None}, synchronize_session=False,
    )
    Appeal.query.filter_by(reviewed_by_id=target.id).update(
        {'reviewed_by_id': None}, synchronize_session=False,
    )
    EditRequest.query.filter_by(reviewed_by_id=target.id).update(
        {'reviewed_by_id': None}, synchronize_session=False,
    )
    DeletionRecord.query.filter_by(admin_id=target.id).update(
        {'admin_id': None}, synchronize_session=False,
    )

    db.session.delete(target)
    return stored_names


# ---------- 导入成员名单 ----------

def _username_exists(username):
    return User.query.filter(func.lower(User.username) == username.lower()).first() is not None


@bp.route('/users/import', methods=['POST'])
@admin_required
def import_users():
    file_storage = request.files.get('file')
    if file_storage is None or not file_storage.filename:
        return jsonify({'msg': '请选择要导入的 .xlsx 文件'}), 400
    if not file_storage.filename.lower().endswith('.xlsx'):
        return jsonify({'msg': '仅支持 .xlsx 格式（可在 Excel/WPS 中另存为 .xlsx）'}), 400
    try:
        from openpyxl import load_workbook
    except ImportError:
        return jsonify({'msg': '服务器缺少 openpyxl，无法解析 Excel，请联系运维安装'}), 500

    limit = int(current_app.config.get('ADMIN_MAX_COUNT', 5))
    admin_count = User.query.filter_by(role='admin').count()
    imported = []
    skipped = []
    try:
        workbook = load_workbook(file_storage, read_only=True, data_only=True)
        sheet = workbook.active
        first_row = True
        for row_no, row in enumerate(sheet.iter_rows(values_only=True), start=1):
            password = str(row[0]).strip() if row and row[0] is not None else ''
            username = str(row[1]).strip() if row and len(row) > 1 and row[1] is not None else ''
            code = str(row[2]).strip() if row and len(row) > 2 and row[2] is not None else ''
            if not password and not username:
                continue
            if first_row and username.lower() in {'用户名', 'username', '账号'}:
                first_row = False
                continue
            first_row = False

            reason = None
            role = 'student'
            if code == '' or code in {'1', '2', '3'}:
                role = 'student'
            elif code == '0':
                role = 'admin'
            else:
                reason = '权限代码无效（只接受 0/1/2/3，留空默认为 3）'
            if reason is None and not USERNAME_PATTERN.fullmatch(username):
                reason = '用户名超长或含非法字符（需 3-24 位中英文、数字、下划线或短横线）'
            if reason is None and len(password) < 6:
                reason = '密码不足 6 位'
            if reason is None and len(password) > 72:
                reason = '密码超过 72 位'
            if reason is None and _username_exists(username):
                reason = '用户名已存在（保留原账号及其全部数据，未做任何覆盖）'
            if reason is None and role == 'admin' and admin_count >= limit:
                reason = f'管理员已满 {limit} 位，该行被拒绝'

            if reason:
                skipped.append({'row': row_no, 'username': username, 'reason': reason})
                continue

            user = User(
                username=username,
                email=f'user-{uuid.uuid4().hex[:16]}@member.ecic.local',
                role=role,
                nickname=username,
                created_at=datetime.utcnow(),
            )
            user.set_password(password)
            db.session.add(user)
            db.session.flush()
            if role == 'admin':
                admin_count += 1
            imported.append({
                'row': row_no,
                'username': username,
                'role': role,
                'role_label': '管理员' if role == 'admin' else '学生',
            })
        workbook.close()
        db.session.commit()
    except Exception:
        db.session.rollback()
        current_app.logger.exception('成员名单导入失败')
        return jsonify({'msg': '文件解析失败，请确认是有效的 .xlsx 文件后重试'}), 400

    return jsonify({
        'imported': imported,
        'skipped': skipped,
        'imported_count': len(imported),
        'skipped_count': len(skipped),
        'msg': f'导入成功 {len(imported)} 个账号，跳过 {len(skipped)} 行',
    }), 200


# ---------- 站点设置 ----------

@bp.route('/settings', methods=['GET'])
@admin_required
def read_settings():
    return jsonify({
        'rules_md': get_setting(SETTING_RULES),
        'words_high': get_setting(SETTING_WORDS_HIGH),
        'words_low': get_setting(SETTING_WORDS_LOW),
    }), 200


@bp.route('/settings', methods=['PATCH'])
@admin_required
def update_settings():
    data = _json()
    if 'rules_md' in data:
        set_setting(SETTING_RULES, str(data.get('rules_md') or ''))
    if 'words_high' in data:
        set_setting(SETTING_WORDS_HIGH, str(data.get('words_high') or ''))
    if 'words_low' in data:
        set_setting(SETTING_WORDS_LOW, str(data.get('words_low') or ''))
    db.session.commit()
    return jsonify({'msg': '设置已保存'}), 200
