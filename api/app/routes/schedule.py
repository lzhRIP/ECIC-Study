from datetime import date, datetime, time
import json
import os
import re

import pytz
from flask import Blueprint, jsonify, request
from flask_jwt_extended import get_jwt_identity, jwt_required
from sqlalchemy import and_, func, or_

from app import db
from app.models.schedule_event import ScheduleEvent
from app.models.user import User
from app.services.access import write_guard
from app.services.moderation import check_high

bp = Blueprint('schedule', __name__, url_prefix='/api/schedule')

GRADES = {'g10': '高一', 'g11': '高二', 'g12': '高三'}
GRADE_KEYS = {'G10': 'g10', 'G11': 'g11', 'G12': 'g12'}
SCHEDULE_KEYS = {'g10': 'G10', 'g11': 'G11', 'g12': 'G12'}

CATEGORIES = {
    'activity': '活动',
    'ddr': 'DDR',
    'deadline': '截止日期',
    'course': '课程',
    'other': '其他',
}
SCOPES = {
    'public': 'ECIC 公共',
    'grade': '年级',
    'club': '社团',
    'personal': '仅自己',
}
TIME_RE = re.compile(r'^([01]\d|2[0-3]):[0-5]\d$')


def _load_schedules():
    current_dir = os.path.dirname(os.path.abspath(__file__))
    json_path = os.path.join(current_dir, '..', 'data', 'schedules.json')
    try:
        with open(json_path, 'r', encoding='utf-8') as handle:
            data = json.load(handle)
        return data if isinstance(data, dict) else {}
    except (OSError, ValueError):
        return {}


SCHEDULES = _load_schedules()


def _current_user():
    identity = get_jwt_identity()
    if identity is None:
        return None
    try:
        return db.session.get(User, int(identity))
    except (TypeError, ValueError):
        return None


def _grade_of(user):
    if not user:
        return None
    grade = (user.grade or '').strip().lower()
    if grade in GRADES:
        return grade
    return GRADE_KEYS.get((user.class_name or '').strip().upper())


def _grade_label(grade):
    return GRADES.get(grade or '', '')


def _parse_date(value):
    try:
        return date.fromisoformat(str(value))
    except (TypeError, ValueError):
        return None


def _clean_text(value, limit):
    return str(value or '').strip()[:limit]


def _can_create(user, scope):
    if not user:
        return False
    if user.role == 'admin':
        return True
    if scope == 'club':
        return bool((user.club_name or '').strip())
    return scope == 'personal'


def _can_manage(user, event):
    if not user:
        return False
    if user.role == 'admin':
        return True
    if event.created_by_id != user.id:
        return False
    return event.scope in ('personal', 'club')


def _visible_clauses(user):
    clauses = [ScheduleEvent.scope.in_(['public', 'club'])]
    grade = _grade_of(user)
    if grade:
        clauses.append(and_(ScheduleEvent.scope == 'grade', ScheduleEvent.grade == grade))
    if user:
        clauses.append(and_(ScheduleEvent.scope == 'personal', ScheduleEvent.created_by_id == user.id))
    return clauses


def _serialize(event, user):
    return {
        'uid': event.uid,
        'title': event.title,
        'description': event.description,
        'category': event.category,
        'category_label': CATEGORIES.get(event.category, CATEGORIES['other']),
        'scope': event.scope,
        'scope_label': SCOPES.get(event.scope, SCOPES['personal']),
        'grade': event.grade,
        'grade_label': _grade_label(event.grade),
        'club_name': event.club_name,
        'start_date': event.start_date.isoformat() if event.start_date else '',
        'end_date': event.end_date.isoformat() if event.end_date else '',
        'start_time': event.start_time or '',
        'end_time': event.end_time or '',
        'can_manage': _can_manage(user, event),
    }


def _viewer_payload(user):
    grade = _grade_of(user)
    return {
        'grade': grade,
        'grade_label': _grade_label(grade),
        'club_name': (user.club_name or '').strip() if user else '',
        'is_admin': bool(user and user.role == 'admin'),
        'can_create': [scope for scope in SCOPES if _can_create(user, scope)],
    }


@bp.route('/current', methods=['GET'])
@jwt_required()
def get_current_class():
    user = _current_user()
    if not user:
        return jsonify({'msg': '用户不存在'}), 404

    schedule_key = SCHEDULE_KEYS.get(_grade_of(user))
    schedule = SCHEDULES.get(schedule_key, []) if schedule_key else []
    if not schedule:
        return jsonify({'current_class': 'N/A', 'next_class': 'N/A'}), 200

    beijing_tz = pytz.timezone('Asia/Shanghai')
    now = datetime.now(beijing_tz)
    current_time = now.time()
    day = now.strftime('%a').lower()
    is_weekend = day in ['sat', 'sun']

    school_start = time(7, 20)
    school_end = time(16, 30)
    current_class = next_class = '今日无课' if is_weekend else 'N/A'

    if not is_weekend:
        if current_time < school_start:
            current_class = '未上课'
            next_class = schedule[0].get(day, 'N/A')
        elif current_time >= school_end:
            current_class = '已放学'
            next_class = '今日课程结束'
        else:
            for index, period in enumerate(schedule):
                start = datetime.strptime(period['start'], '%H:%M').time()
                end = datetime.strptime(period['end'], '%H:%M').time()
                if start <= current_time < end:
                    current_class = period.get(day, 'N/A')
                    next_class = (
                        schedule[index + 1].get(day, 'N/A')
                        if index + 1 < len(schedule)
                        else '今日课程结束'
                    )
                    break
                if current_time < start:
                    current_class = '下课'
                    next_class = period.get(day, 'N/A')
                    break

    return jsonify({'current_class': current_class, 'next_class': next_class}), 200


@bp.route('/events', methods=['GET'])
@jwt_required(optional=True)
def list_events():
    user = _current_user()

    today = date.today()
    start = _parse_date(request.args.get('start')) or today
    end = _parse_date(request.args.get('end')) or date.fromordinal(today.toordinal() + 400)
    if end < start:
        start, end = end, start

    category = request.args.get('category', 'all').strip()
    query = ScheduleEvent.query.filter(
        or_(*_visible_clauses(user)),
        ScheduleEvent.start_date <= end,
        func.coalesce(ScheduleEvent.end_date, ScheduleEvent.start_date) >= start,
    )
    if category in CATEGORIES:
        query = query.filter(ScheduleEvent.category == category)

    events = (
        query.order_by(
            ScheduleEvent.start_date.asc(),
            ScheduleEvent.start_time.asc(),
            ScheduleEvent.id.asc(),
        )
        .limit(500)
        .all()
    )

    return jsonify({
        'events': [_serialize(event, user) for event in events],
        'viewer': _viewer_payload(user),
        'categories': CATEGORIES,
        'scopes': SCOPES,
        'grades': GRADES,
    }), 200


@bp.route('/events', methods=['POST'])
@jwt_required()
def create_event():
    user = _current_user()
    guard = write_guard(user)
    if guard:
        return guard

    data = request.get_json(silent=True) or {}

    title = _clean_text(data.get('title'), 160)
    if not title:
        return jsonify({'msg': '请填写标题'}), 400

    description = _clean_text(data.get('description'), 2000)
    blocked = check_high(title, description)
    if blocked:
        return jsonify({'msg': blocked}), 400

    category = str(data.get('category') or 'other').strip()
    if category not in CATEGORIES:
        return jsonify({'msg': '事项类型不正确'}), 400

    scope = str(data.get('scope') or 'personal').strip()
    if scope not in SCOPES:
        return jsonify({'msg': '可见范围不正确'}), 400
    if not _can_create(user, scope):
        return jsonify({'msg': '当前身份不能添加这个范围的安排'}), 403

    start_date = _parse_date(data.get('start_date'))
    if not start_date:
        return jsonify({'msg': '请选择开始日期'}), 400
    end_date = _parse_date(data.get('end_date')) if data.get('end_date') else None
    if end_date and end_date < start_date:
        return jsonify({'msg': '结束日期不能早于开始日期'}), 400

    start_time = str(data.get('start_time') or '').strip()
    end_time = str(data.get('end_time') or '').strip()
    if start_time and not TIME_RE.match(start_time):
        return jsonify({'msg': '开始时间格式不正确'}), 400
    if end_time and not TIME_RE.match(end_time):
        return jsonify({'msg': '结束时间格式不正确'}), 400
    if start_time and end_time and end_time < start_time:
        return jsonify({'msg': '结束时间不能早于开始时间'}), 400

    grade = None
    if scope == 'grade':
        grade = str(data.get('grade') or '').strip().lower()
        if grade not in GRADES:
            return jsonify({'msg': '请选择年级'}), 400

    club_name = ''
    if scope == 'club':
        if user.role == 'admin':
            club_name = _clean_text(data.get('club_name'), 64) or (user.club_name or '').strip()
        else:
            club_name = (user.club_name or '').strip()
        if not club_name:
            return jsonify({'msg': '请先在设置里填写社团名称'}), 400

    event = ScheduleEvent(
        title=title,
        description=description,
        category=category,
        scope=scope,
        grade=grade,
        club_name=club_name,
        start_date=start_date,
        end_date=end_date,
        start_time=start_time,
        end_time=end_time,
        created_by_id=user.id,
    )
    db.session.add(event)
    db.session.commit()
    return jsonify({'event': _serialize(event, user)}), 201


@bp.route('/events/<uid>', methods=['PUT'])
@jwt_required()
def update_event(uid):
    user = _current_user()
    guard = write_guard(user)
    if guard:
        return guard

    event = ScheduleEvent.query.filter_by(uid=uid).first()
    if not event:
        return jsonify({'msg': '没有找到这条安排'}), 404
    if not _can_manage(user, event):
        return jsonify({'msg': '没有修改权限'}), 403

    data = request.get_json(silent=True) or {}

    if 'title' in data:
        title = _clean_text(data.get('title'), 160)
        if not title:
            return jsonify({'msg': '请填写标题'}), 400
        event.title = title
    if 'description' in data:
        event.description = _clean_text(data.get('description'), 2000)
    if 'category' in data:
        category = str(data.get('category') or '').strip()
        if category not in CATEGORIES:
            return jsonify({'msg': '事项类型不正确'}), 400
        event.category = category
    if 'start_date' in data:
        start_date = _parse_date(data.get('start_date'))
        if not start_date:
            return jsonify({'msg': '请选择开始日期'}), 400
        event.start_date = start_date
    if 'end_date' in data:
        event.end_date = _parse_date(data.get('end_date')) if data.get('end_date') else None
    if 'start_time' in data:
        start_time = str(data.get('start_time') or '').strip()
        if start_time and not TIME_RE.match(start_time):
            return jsonify({'msg': '开始时间格式不正确'}), 400
        event.start_time = start_time
    if 'end_time' in data:
        end_time = str(data.get('end_time') or '').strip()
        if end_time and not TIME_RE.match(end_time):
            return jsonify({'msg': '结束时间格式不正确'}), 400
        event.end_time = end_time

    if 'scope' in data:
        scope = str(data.get('scope') or '').strip()
        if scope not in SCOPES:
            return jsonify({'msg': '可见范围不正确'}), 400
        if scope != event.scope and not _can_create(user, scope):
            return jsonify({'msg': '当前身份不能改为这个范围'}), 403
        event.scope = scope
        if scope == 'grade':
            grade = str(data.get('grade') or '').strip().lower()
            if grade not in GRADES:
                return jsonify({'msg': '请选择年级'}), 400
            event.grade = grade
        else:
            event.grade = None
        if scope == 'club':
            if user.role == 'admin':
                event.club_name = _clean_text(data.get('club_name'), 64) or (user.club_name or '').strip()
            else:
                event.club_name = (user.club_name or '').strip()
            if not event.club_name:
                return jsonify({'msg': '请先在设置里填写社团名称'}), 400
        else:
            event.club_name = ''

    if event.end_date and event.end_date < event.start_date:
        return jsonify({'msg': '结束日期不能早于开始日期'}), 400
    if event.start_time and event.end_time and event.end_time < event.start_time:
        return jsonify({'msg': '结束时间不能早于开始时间'}), 400
    blocked = check_high(event.title, event.description)
    if blocked:
        db.session.rollback()
        return jsonify({'msg': blocked}), 400

    db.session.commit()
    return jsonify({'event': _serialize(event, user)}), 200


@bp.route('/events/<uid>', methods=['DELETE'])
@jwt_required()
def delete_event(uid):
    user = _current_user()
    guard = write_guard(user)
    if guard:
        return guard
    if not user:
        return jsonify({'msg': '请先打开网站建立访问身份'}), 401

    event = ScheduleEvent.query.filter_by(uid=uid).first()
    if not event:
        return jsonify({'msg': '没有找到这条安排'}), 404
    if not _can_manage(user, event):
        return jsonify({'msg': '没有删除权限'}), 403

    db.session.delete(event)
    db.session.commit()
    return jsonify({'msg': '已删除'}), 200


@bp.route('/week', methods=['GET'])
@jwt_required(optional=True)
def get_week_schedule():
    user = _current_user()
    viewer_grade = _grade_of(user)

    requested = request.args.get('grade', '').strip().lower()
    grade = viewer_grade
    if requested in GRADES:
        if requested == viewer_grade or (user and user.role == 'admin'):
            grade = requested

    periods = SCHEDULES.get(SCHEDULE_KEYS.get(grade or ''), [])
    return jsonify({
        'grade': grade,
        'grade_label': _grade_label(grade),
        'periods': periods,
        'days': [
            {'key': 'mon', 'label': '周一'},
            {'key': 'tue', 'label': '周二'},
            {'key': 'wed', 'label': '周三'},
            {'key': 'thu', 'label': '周四'},
            {'key': 'fri', 'label': '周五'},
        ],
        'has_schedule': bool(periods),
    }), 200
