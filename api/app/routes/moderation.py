"""用户侧与全站公开接口：举报、编辑申请、封禁申诉、使用规则、公示栏、在线人数、改密码。"""

from datetime import datetime

from flask import Blueprint, jsonify, request

from app import db
from app.models.hub import ContentItem
from app.models.moderation import Appeal, Ban, DeletionRecord, EditRecord, EditRequest, Report
from app.services.access import (
    active_ban,
    current_user,
    iso,
    online_payload,
    write_guard,
)
from app.services.moderation import (
    SETTING_RULES,
    TARGET_LABELS,
    active_grant,
    get_setting,
    pending_request,
    target_snapshot,
)

bp = Blueprint('moderation', __name__, url_prefix='/api')

MAX_REASON = 500
MAX_APPEAL = 1000


def _json():
    return request.get_json(silent=True) or {}


@bp.route('/reports', methods=['POST'])
def submit_report():
    user = current_user()
    guard = write_guard(user)
    if guard:
        return guard
    data = _json()
    target_type = str(data.get('target_type') or '').strip()
    if target_type not in TARGET_LABELS:
        return jsonify({'msg': '举报对象类型不正确'}), 400
    try:
        target_id = int(data.get('target_id'))
    except (TypeError, ValueError):
        return jsonify({'msg': '举报对象不存在'}), 400
    snapshot = target_snapshot(target_type, target_id)
    if not snapshot:
        return jsonify({'msg': '举报对象不存在'}), 404
    title, body, author_id = snapshot
    if author_id == user.id:
        return jsonify({'msg': '不能举报自己发布的内容'}), 400
    reason = str(data.get('reason') or '').strip()
    if not reason:
        return jsonify({'msg': '请填写举报理由'}), 400
    if len(reason) > MAX_REASON:
        return jsonify({'msg': f'举报理由请控制在 {MAX_REASON} 字以内'}), 400

    report = Report(
        reporter_id=user.id,
        target_type=target_type,
        target_id=target_id,
        target_author_id=author_id,
        target_title=(title or '')[:180],
        evidence=(body or '')[:4000],
        reason=reason,
        status='pending',
    )
    db.session.add(report)
    db.session.commit()
    return jsonify({'id': report.id, 'msg': '举报已提交，管理员会尽快处理'}), 201


# ---------- 编辑申请 ----------

def _page_or_404(page_id):
    item = db.session.get(ContentItem, page_id)
    if not item:
        return None
    return item


@bp.route('/hub/items/<int:page_id>/edit-request', methods=['POST'])
def create_edit_request(page_id):
    user = current_user()
    guard = write_guard(user)
    if guard:
        return guard
    page = _page_or_404(page_id)
    if not page:
        return jsonify({'msg': '页面不存在'}), 404
    if page.status != 'published':
        return jsonify({'msg': '只有已发布的页面可以申请编辑'}), 400
    if page.author_id == user.id:
        return jsonify({'msg': '这是你自己创建的页面，无需申请编辑权'}), 400
    if active_grant(user.id, page.id):
        return jsonify({'msg': '你已拥有该页面未过期的编辑权'}), 409
    if pending_request(user.id, page.id):
        return jsonify({'msg': '你对这个页面已有一条待审申请，请等待管理员处理'}), 409

    reason = str(_json().get('reason') or '').strip()
    if not reason:
        return jsonify({'msg': '请填写申请理由'}), 400
    if len(reason) > MAX_REASON:
        return jsonify({'msg': f'申请理由请控制在 {MAX_REASON} 字以内'}), 400

    item = EditRequest(
        requester_id=user.id,
        page_id=page.id,
        reason=reason,
        status='pending',
    )
    db.session.add(item)
    db.session.commit()
    return jsonify({
        'id': item.id,
        'status': item.status,
        'msg': '编辑申请已提交，批准后 24 小时内对该页面有效',
    }), 201


@bp.route('/hub/items/<int:page_id>/edit-request', methods=['GET'])
def read_edit_request(page_id):
    user = current_user()
    if not user:
        return jsonify({'msg': '请先登录'}), 401
    page = _page_or_404(page_id)
    if not page:
        return jsonify({'msg': '页面不存在'}), 404
    grant = active_grant(user.id, page.id)
    pending = pending_request(user.id, page.id)
    return jsonify({
        'can_edit': bool(grant),
        'expires_at': iso(grant.expires_at) if grant else None,
        'pending': bool(pending),
    }), 200


# ---------- 封禁与申诉 ----------

@bp.route('/bans/me', methods=['GET'])
def my_ban():
    user = current_user()
    if not user:
        return jsonify({'msg': '请先登录'}), 401
    ban = active_ban(user.id)
    if not ban:
        return jsonify({'banned': False}), 200
    used = Appeal.query.filter_by(ban_id=ban.id).count()
    limit = 5
    return jsonify({
        'banned': True,
        'ban_id': ban.id,
        'reason': ban.reason,
        'evidence': ban.evidence,
        'banned_until': iso(ban.banned_until),
        'appeals_used': used,
        'appeals_left': max(0, limit - used),
        'can_appeal': used < limit,
    }), 200


@bp.route('/bans/<int:ban_id>/appeals', methods=['POST'])
def create_appeal(ban_id):
    user = current_user()
    if not user:
        return jsonify({'msg': '请先登录'}), 401
    ban = db.session.get(Ban, ban_id)
    if not ban or ban.user_id != user.id:
        return jsonify({'msg': '封禁记录不存在'}), 404
    if ban.lifted_at is not None or ban.banned_until <= datetime.utcnow():
        return jsonify({'msg': '该封禁已结束，无需申诉'}), 400
    limit = 5
    used = Appeal.query.filter_by(ban_id=ban.id).count()
    if used >= limit:
        return jsonify({'msg': f'每条封禁最多申诉 {limit} 次'}), 400

    content = str(_json().get('content') or '').strip()
    if not content:
        return jsonify({'msg': '请填写申诉内容'}), 400
    if len(content) > MAX_APPEAL:
        return jsonify({'msg': f'申诉内容请控制在 {MAX_APPEAL} 字以内'}), 400

    appeal = Appeal(
        ban_id=ban.id,
        appellant_id=user.id,
        content=content,
        status='pending',
    )
    db.session.add(appeal)
    db.session.commit()
    return jsonify({
        'id': appeal.id,
        'status': appeal.status,
        'appeals_left': max(0, limit - used - 1),
        'msg': '申诉已提交',
    }), 201


# ---------- 全站公开内容 ----------

@bp.route('/site/rules', methods=['GET'])
def site_rules():
    return jsonify({'rules_md': get_setting(SETTING_RULES)}), 200


@bp.route('/site/board', methods=['GET'])
def site_board():
    try:
        page = max(1, int(request.args.get('page', 1)))
        per_page = min(50, max(1, int(request.args.get('per_page', 20))))
    except (TypeError, ValueError):
        return jsonify({'msg': '分页参数无效'}), 400

    deletions = DeletionRecord.query.order_by(
        DeletionRecord.created_at.desc(),
    ).offset((page - 1) * per_page).limit(per_page).all()
    edits = EditRecord.query.order_by(
        EditRecord.created_at.desc(),
    ).offset((page - 1) * per_page).limit(per_page).all()
    return jsonify({
        'deletions': [
            {
                'id': row.id,
                'target_type': row.target_type,
                'title': row.title,
                'reason': row.reason,
                'admin': row.admin_name,
                'created_at': iso(row.created_at),
            }
            for row in deletions
        ],
        'edits': [
            {
                'id': row.id,
                'page_id': row.page_id,
                'page_title': row.page_title,
                'reason': row.reason,
                'editor': row.editor_name,
                'created_at': iso(row.created_at),
            }
            for row in edits
        ],
        'page': page,
        'per_page': per_page,
        'deletions_total': DeletionRecord.query.count(),
        'edits_total': EditRecord.query.count(),
    }), 200


@bp.route('/presence/online', methods=['GET'])
def presence_online():
    payload = online_payload()
    # 明细只给管理员，公开页面只拿数字。
    user = current_user()
    if not user or user.role != 'admin':
        payload = {'count': payload['count'], 'window_minutes': payload['window_minutes']}
    return jsonify(payload), 200


# ---------- 自助改密码 ----------

@bp.route('/user/password', methods=['POST'])
def change_password():
    user = current_user()
    if not user:
        return jsonify({'msg': '请先登录'}), 401
    if user.role == 'guest':
        return jsonify({'msg': '先设置 ID，再改密码。'}), 403
    data = _json()
    old_password = str(data.get('old_password') or '')
    new_password = str(data.get('new_password') or '')
    if not user.check_password(old_password):
        return jsonify({'msg': '原密码不正确'}), 400
    if len(new_password) < 6:
        return jsonify({'msg': '新密码至少 6 位'}), 400
    if len(new_password) > 72:
        return jsonify({'msg': '新密码太长了，请控制在 72 位以内'}), 400
    user.set_password(new_password)
    db.session.commit()
    return jsonify({'msg': '密码已修改'}), 200
