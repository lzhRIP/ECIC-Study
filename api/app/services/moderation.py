"""敏感词、页面审批、举报、封禁申诉与系统代管（flask auto-moderate）。"""

import os
import random
import secrets
from datetime import datetime, timedelta, timezone

import click
from flask import current_app
from flask.cli import with_appcontext

from app import db
from app.models.forum import ForumComment, ForumPost
from app.models.hub import ContentComment, ContentItem
from app.models.moderation import (
    Appeal,
    Ban,
    DeletionRecord,
    EditRecord,
    EditRequest,
    Report,
    SiteSetting,
    UserWarning,
)
from app.models.user import User

SETTING_RULES = 'rules_md'
SETTING_WORDS_HIGH = 'words_high'
SETTING_WORDS_LOW = 'words_low'
SETTING_WORDS_SEEDED = 'words_seeded'
SETTING_LAST_SCAN_DATE = 'last_scan_date'
SETTING_SCAN_COUNT = 'scan_count'
SETTING_SCAN_LAST_AT = 'scan_last_at'

TARGET_LABELS = {
    'page': '页面',
    'forum_post': '论坛内容',
    'forum_comment': '论坛评论',
    'hub_comment': '页面评论',
}

# “当天”“每日”按站点所在时区（Asia/Shanghai）计算
SITE_TZ = timezone(timedelta(hours=8))


def local_today():
    return datetime.now(SITE_TZ).date().isoformat()


def local_day_start_utc():
    local_now = datetime.now(SITE_TZ)
    start = local_now.replace(hour=0, minute=0, second=0, microsecond=0)
    return start.astimezone(timezone.utc).replace(tzinfo=None)

DEFAULT_RULES = """## ECIC 学习库使用规则

欢迎使用 ECIC 学习库！为了维护良好的学习氛围，请遵守以下规则：

1. **账号**：打开网站即为访客，可以浏览全部内容；发帖、评论、上传资料时设置一个自己的 ID 即可，立刻生效，不需要审核。ID 一人一个，不能重复。
2. **发布**：内容发布后立刻可见，管理员会事后巡查；违规内容会被删除或隐藏。
3. **编辑权限**：编辑他人页面需要申请授权，授权仅对该页面生效，有效期为 24 小时。
4. **内容规范**：不发布违法、色情、暴力、广告、人身攻击等不良信息。
5. **举报机制**：发现违规内容可点击举报，系统也会自动识别部分内容并提交管理员复核。
6. **处罚措施**：违规者将被封禁（1/3/7/14/30 天）；被封禁者最多可申诉 5 次。

请文明使用学习库，共同维护良好的学习环境。
"""


# ---------- 站点设置 ----------

def get_setting(key, default=''):
    row = db.session.get(SiteSetting, key)
    return row.value if row else default


def set_setting(key, value):
    row = db.session.get(SiteSetting, key)
    if row:
        row.value = value or ''
    else:
        db.session.add(SiteSetting(key=key, value=value or ''))


_DATA_DIR = os.path.join(os.path.dirname(__file__), '..', 'data')


def _default_words(filename):
    """读取随包内置的预置词库文件；文件缺失时返回空串。"""
    try:
        with open(os.path.join(_DATA_DIR, filename), encoding='utf-8') as fh:
            return fh.read().strip()
    except OSError:
        return ''


def ensure_default_settings():
    defaults = {
        SETTING_RULES: DEFAULT_RULES,
        SETTING_WORDS_HIGH: _default_words('words_high_default.txt'),
        SETTING_WORDS_LOW: _default_words('words_low_default.txt'),
        SETTING_LAST_SCAN_DATE: '',
        SETTING_SCAN_COUNT: '0',
        SETTING_SCAN_LAST_AT: '',
    }
    changed = False
    # words_seeded 只在首次初始化时写入：预置词库注入一次后，
    # 管理员后续清空或修改词库都不会再被默认文件覆盖。
    seeded = db.session.get(SiteSetting, SETTING_WORDS_SEEDED)
    for key, value in defaults.items():
        row = db.session.get(SiteSetting, key)
        if row is None:
            db.session.add(SiteSetting(key=key, value=value))
            changed = True
        elif seeded is None and key in (SETTING_WORDS_HIGH, SETTING_WORDS_LOW) \
                and not (row.value or '').strip():
            row.value = value
            changed = True
    if seeded is None:
        db.session.add(SiteSetting(key=SETTING_WORDS_SEEDED, value='1'))
        changed = True
    if changed:
        db.session.commit()


# ---------- 敏感词 ----------

def parse_words(raw):
    normalized = (raw or '').replace('\r', '').replace('\n', ',')
    normalized = normalized.replace('，', ',').replace('、', ',')
    return [word.strip() for word in normalized.split(',') if word.strip()]


def get_words(level):
    key = SETTING_WORDS_HIGH if level == 'high' else SETTING_WORDS_LOW
    return parse_words(get_setting(key))


def scan_text(text, words):
    value = text or ''
    return sorted({word for word in words if word and word in value})


def check_high(*texts):
    """高危词实时拦截：命中返回提示文案，未命中返回 None。"""
    hits = scan_text('\n'.join(str(text or '') for text in texts), get_words('high'))
    if hits:
        return f'内容包含不允许发布的词语（{", ".join(hits[:5])}），请修改后再提交。'
    return None


def low_hits(*texts):
    return scan_text('\n'.join(str(text or '') for text in texts), get_words('low'))


def target_snapshot(target_type, target_id):
    """返回 (标题, 正文, 作者ID)；对象不存在时返回 None。"""
    if target_type == 'page':
        item = db.session.get(ContentItem, target_id)
        if not item:
            return None
        return item.title, item.body or item.summary or '', item.author_id
    if target_type == 'forum_post':
        post = db.session.get(ForumPost, target_id)
        if not post:
            return None
        return post.title, post.body or '', post.author_id
    if target_type == 'forum_comment':
        comment = db.session.get(ForumComment, target_id)
        if not comment:
            return None
        return f'论坛评论：{comment.post.title if comment.post else ""}'[:180], comment.body or '', comment.author_id
    if target_type == 'hub_comment':
        comment = db.session.get(ContentComment, target_id)
        if not comment:
            return None
        return f'页面评论：{comment.content.title if comment.content else ""}'[:180], comment.body or '', comment.author_id
    return None


def create_report(target_type, target_id, reason, reporter_id=None, author_id=None,
                  title='', evidence=''):
    report = Report(
        reporter_id=reporter_id,
        target_type=target_type,
        target_id=target_id,
        target_author_id=author_id,
        target_title=(title or '')[:180],
        evidence=(evidence or '')[:4000],
        reason=reason,
        status='pending',
    )
    db.session.add(report)
    return report


def flag_low(target_type, target_id, author_id, title, *texts):
    """中危词：正常保存，同时自动生成一条“系统识别”举报。"""
    hits = low_hits(*texts)
    if not hits:
        return []
    existing = Report.query.filter_by(
        target_type=target_type,
        target_id=target_id,
        reporter_id=None,
        status='pending',
    ).first()
    if existing:
        return hits
    evidence = '\n'.join(str(text or '') for text in texts if text)[:4000]
    create_report(
        target_type, target_id,
        reason=f'系统识别：内容包含需人工复核的词语（{", ".join(hits[:5])}）',
        reporter_id=None,
        author_id=author_id,
        title=title,
        evidence=evidence,
    )
    return hits


def _has_system_report_today(target_type, target_id):
    start = local_day_start_utc()
    return Report.query.filter(
        Report.target_type == target_type,
        Report.target_id == target_id,
        Report.reporter_id.is_(None),
        Report.reason.like('系统识别：每日扫描%'),
        Report.created_at >= start,
    ).first() is not None


# ---------- 页面审批 ----------

def pick_admin():
    admins = User.query.filter_by(role='admin').all()
    return random.choice(admins).id if admins else None


def submit_page(item):
    """新提交或驳回后重提：进入待审并随机分配给一位管理员。"""
    item.status = 'pending'
    item.submitted_at = datetime.utcnow()
    item.review_note = ''
    item.reviewed_by_id = None
    item.reviewed_at = None
    item.assigned_admin_id = pick_admin()


def approve_page(item, reviewer_id=None, note=''):
    item.status = 'published'
    item.reviewed_by_id = reviewer_id
    item.reviewed_at = datetime.utcnow()
    item.review_note = note or ''
    item.reject_count = 0
    item.last_reject_date = ''
    item.assigned_admin_id = None


def reject_page(item, reason, reviewer_id=None):
    today = local_today()
    if item.last_reject_date == today:
        item.reject_count = (item.reject_count or 0) + 1
    else:
        item.reject_count = 1
    item.last_reject_date = today
    item.status = 'rejected'
    item.reviewed_by_id = reviewer_id
    item.reviewed_at = datetime.utcnow()
    item.review_note = reason or ''
    item.assigned_admin_id = None


def page_locked_today(item):
    today = local_today()
    return item.last_reject_date == today and (item.reject_count or 0) >= 3


def record_deletion(admin, target_type, title, reason):
    db.session.add(DeletionRecord(
        target_type=target_type,
        title=(title or '')[:180],
        reason=reason or '',
        admin_id=admin.id if admin else None,
        admin_name=admin.username if admin else '系统代管',
    ))


def hide_report_target(report, admin, reason):
    """举报处置时隐藏被举报内容（等价于删除展示），并写入删除公示。返回实际隐藏的标题。"""
    if not report.target_id:
        return ''
    title = report.target_title or ''
    hidden = False
    if report.target_type == 'page':
        item = db.session.get(ContentItem, report.target_id)
        if item and item.status != 'hidden':
            title = item.title or title
            item.status = 'hidden'
            item.review_note = (reason or '')[:500]
            hidden = True
    elif report.target_type == 'forum_post':
        post = db.session.get(ForumPost, report.target_id)
        if post and not post.is_hidden:
            title = post.title or title
            post.is_hidden = True
            post.hidden_at = datetime.utcnow()
            post.hidden_by_id = admin.id if admin else None
            post.hidden_reason = (reason or '')[:255]
            hidden = True
    elif report.target_type == 'forum_comment':
        comment = db.session.get(ForumComment, report.target_id)
        if comment and not comment.is_hidden:
            title = title or (comment.body or '')[:80]
            comment.is_hidden = True
            comment.hidden_at = datetime.utcnow()
            comment.hidden_by_id = admin.id if admin else None
            comment.hidden_reason = (reason or '')[:255]
            hidden = True
    elif report.target_type == 'hub_comment':
        comment = db.session.get(ContentComment, report.target_id)
        if comment and not comment.is_hidden:
            title = title or (comment.body or '')[:80]
            comment.is_hidden = True
            comment.hidden_at = datetime.utcnow()
            comment.hidden_by_id = admin.id if admin else None
            hidden = True
    if hidden and title:
        record_deletion(admin, report.target_type, title, reason)
    return title if hidden else ''


def warning_count(user_id):
    return UserWarning.query.filter(UserWarning.user_id == user_id).count()


def warn_user(user, reason, admin, report_id=None):
    """记录一条警告；累计满 3 次时自动生成一条待处理的封禁评估举报。"""
    db.session.add(UserWarning(
        user_id=user.id,
        reason=(reason or '')[:1000],
        report_id=report_id,
        issued_by_id=admin.id if admin else None,
    ))
    db.session.flush()
    count = warning_count(user.id)
    if count >= 3 and user.role != 'admin':
        exists = Report.query.filter(
            Report.target_author_id == user.id,
            Report.status == 'pending',
            Report.reason.like('警告累计%'),
        ).first()
        if not exists:
            history = UserWarning.query.filter_by(user_id=user.id).order_by(UserWarning.created_at).all()
            evidence = '\n'.join(
                f'[{w.created_at.strftime("%Y-%m-%d")}] {w.reason}' for w in history if w.reason
            )
            create_report(
                'forum_post', 0,
                reason=f'警告累计 {count} 次：请审核是否封禁 {user.username}',
                reporter_id=None,
                author_id=user.id,
                title=f'{user.username} 的封禁评估',
                evidence=evidence or '累计三次警告',
            )
    return count


def record_edit(editor, page, reason):
    db.session.add(EditRecord(
        page_id=page.id,
        page_title=(page.title or '')[:180],
        editor_id=editor.id if editor else None,
        editor_name=editor.username if editor else '系统代管',
        reason=reason or '',
    ))


def active_grant(user_id, page_id):
    if not user_id:
        return None
    return EditRequest.query.filter(
        EditRequest.requester_id == user_id,
        EditRequest.page_id == page_id,
        EditRequest.status == 'approved',
        EditRequest.expires_at.isnot(None),
        EditRequest.expires_at > datetime.utcnow(),
    ).first()


def pending_request(user_id, page_id):
    return EditRequest.query.filter_by(
        requester_id=user_id, page_id=page_id, status='pending',
    ).first()


# ---------- 举报 / 封禁 ----------

def ban_user(target, days, reason, admin, evidence=''):
    banned_until = datetime.utcnow() + timedelta(days=int(days))
    ban = Ban(
        user_id=target.id,
        reason=reason or '',
        evidence=(evidence or '')[:4000],
        banned_by_id=admin.id if admin else None,
        banned_until=banned_until,
    )
    db.session.add(ban)
    return ban


def ban_days_choices():
    return tuple(current_app.config.get('BAN_DAY_CHOICES', (1, 3, 7, 14, 30)))


# ---------- 系统代管 ----------

def _auto_review_pages(hours):
    cutoff = datetime.utcnow() - timedelta(hours=hours)
    pages = ContentItem.query.filter(
        ContentItem.status == 'pending',
        ContentItem.submitted_at.isnot(None),
        ContentItem.submitted_at <= cutoff,
    ).all()
    published = rejected = 0
    for page in pages:
        hits = low_hits(page.title, page.body)
        if hits:
            reject_page(
                page,
                f'系统代管：提交后 {hours} 小时未处理，且内容含需复核词语'
                f'（{", ".join(hits[:5])}），自动驳回。',
                reviewer_id=None,
            )
            rejected += 1
        else:
            approve_page(
                page,
                reviewer_id=None,
                note=f'系统代管：提交后 {hours} 小时无管理员处理，自动发布。',
            )
            published += 1
    return published, rejected


def _auto_reject_appeals(hours):
    cutoff = datetime.utcnow() - timedelta(hours=hours)
    appeals = Appeal.query.filter(
        Appeal.status == 'pending',
        Appeal.created_at <= cutoff,
    ).all()
    for appeal in appeals:
        appeal.status = 'rejected'
        appeal.reviewed_by_id = None
        appeal.reviewed_at = datetime.utcnow()
        appeal.review_note = f'系统代管：{hours} 小时无人处理，自动驳回。'
    return len(appeals)


def _scan_once(force=False):
    """每日全站扫描（最多 2 次，同一内容不重复生成举报）。"""
    now = datetime.utcnow()
    today = local_today()
    last_date = get_setting(SETTING_LAST_SCAN_DATE)
    count = int(get_setting(SETTING_SCAN_COUNT) or 0) if last_date == today else 0
    max_runs = int(current_app.config.get('DAILY_SCAN_RUNS', 2))
    if not force:
        if count >= max_runs:
            return 0
        last_raw = get_setting(SETTING_SCAN_LAST_AT)
        if last_raw:
            try:
                last_at = datetime.fromisoformat(last_raw)
                interval = int(current_app.config.get('DAILY_SCAN_MIN_INTERVAL_HOURS', 8))
                if now - last_at < timedelta(hours=interval):
                    return 0
            except ValueError:
                pass

    low_words = get_words('low')
    hidden = 0
    if low_words:
        for page in ContentItem.query.filter(ContentItem.status == 'published').all():
            if _has_system_report_today('page', page.id):
                continue
            hits = scan_text(f'{page.title}\n{page.body}', low_words)
            if hits:
                page.status = 'hidden'
                create_report(
                    'page', page.id,
                    reason=f'系统识别：每日扫描发现需复核词语（{", ".join(hits[:5])}），已自动隐藏。',
                    author_id=page.author_id,
                    title=page.title,
                    evidence=f'{page.title}\n{page.body}'[:4000],
                )
                hidden += 1
        for post in ForumPost.query.filter(ForumPost.is_hidden.is_(False)).all():
            if _has_system_report_today('forum_post', post.id):
                continue
            hits = scan_text(f'{post.title}\n{post.body}', low_words)
            if hits:
                post.is_hidden = True
                post.hidden_at = now
                post.hidden_reason = '每日扫描命中中危词，自动隐藏'
                create_report(
                    'forum_post', post.id,
                    reason=f'系统识别：每日扫描发现需复核词语（{", ".join(hits[:5])}），已自动隐藏。',
                    author_id=post.author_id,
                    title=post.title,
                    evidence=f'{post.title}\n{post.body}'[:4000],
                )
                hidden += 1
        for comment in ForumComment.query.filter(ForumComment.is_hidden.is_(False)).all():
            if _has_system_report_today('forum_comment', comment.id):
                continue
            hits = scan_text(comment.body, low_words)
            if hits:
                comment.is_hidden = True
                comment.hidden_at = now
                comment.hidden_reason = '每日扫描命中中危词，自动隐藏'
                create_report(
                    'forum_comment', comment.id,
                    reason=f'系统识别：每日扫描发现需复核词语（{", ".join(hits[:5])}），已自动隐藏。',
                    author_id=comment.author_id,
                    title='论坛评论',
                    evidence=comment.body or '',
                )
                hidden += 1
        for comment in ContentComment.query.filter(ContentComment.is_hidden.is_(False)).all():
            if _has_system_report_today('hub_comment', comment.id):
                continue
            hits = scan_text(comment.body, low_words)
            if hits:
                comment.is_hidden = True
                comment.hidden_at = now
                create_report(
                    'hub_comment', comment.id,
                    reason=f'系统识别：每日扫描发现需复核词语（{", ".join(hits[:5])}），已自动隐藏。',
                    author_id=comment.author_id,
                    title='页面评论',
                    evidence=comment.body or '',
                )
                hidden += 1

    set_setting(SETTING_LAST_SCAN_DATE, today)
    set_setting(SETTING_SCAN_COUNT, str(count + 1))
    set_setting(SETTING_SCAN_LAST_AT, now.isoformat())
    return hidden


def run_auto_moderate(force_scan=False):
    hours = int(current_app.config.get('PAGE_REVIEW_TIMEOUT_HOURS', 24))
    appeal_hours = int(current_app.config.get('APPEAL_TIMEOUT_HOURS', 48))
    published, rejected = _auto_review_pages(hours)
    appeals = _auto_reject_appeals(appeal_hours)
    hidden = _scan_once(force=force_scan)
    db.session.commit()
    return {
        'published': published,
        'rejected': rejected,
        'appeals_rejected': appeals,
        'hidden': hidden,
    }


# ---------- CLI ----------

@click.command('auto-moderate')
@click.option('--force-scan', is_flag=True, default=False, help='忽略每日次数限制，立即执行一次扫描')
@with_appcontext
def auto_moderate_command(force_scan):
    """系统代管：页面超时审批、申诉超时驳回、每日全站扫描（供 cron 每小时调用）。"""
    result = run_auto_moderate(force_scan=force_scan)
    click.echo(
        '[auto-moderate] 自动发布 {published} 篇；自动驳回 {rejected} 篇；'
        '系统驳回申诉 {appeals_rejected} 条；扫描隐藏 {hidden} 条内容。'.format(**result)
    )


@click.command('ensure-admins')
@with_appcontext
def ensure_admins_command():
    """预置 admin1 / admin2（密码取 ADMIN1_PASSWORD / ADMIN2_PASSWORD，未提供则随机生成并输出）。"""
    max_admins = int(current_app.config.get('ADMIN_MAX_COUNT', 5))
    for username, env_key in (('admin1', 'ADMIN1_PASSWORD'), ('admin2', 'ADMIN2_PASSWORD')):
        existing = User.query.filter(func_lower(username)).first()
        if existing:
            if existing.role != 'admin':
                click.echo(f'EXISTS {username} 已存在但不是管理员，未做修改')
            else:
                click.echo(f'EXISTS {username} 已是管理员')
            continue
        if User.query.filter_by(role='admin').count() >= max_admins:
            click.echo(f'SKIP {username} 管理员数量已达上限 {max_admins}')
            continue
        password = (os.environ.get(env_key) or '').strip()
        generated = not password
        if generated:
            password = secrets.token_urlsafe(9)
        user = User(
            username=username,
            email=f'{username}@ecic.local',
            role='admin',
            nickname=username,
            created_at=datetime.utcnow(),
        )
        user.set_password(password)
        db.session.add(user)
        db.session.commit()
        prefix = 'CREATED_PASSWORD' if generated else 'CREATED'
        click.echo(f'{prefix} {username} {password}')


def func_lower(value):
    from sqlalchemy import func
    return func.lower(User.username) == value.lower()


def register_cli(app):
    app.cli.add_command(auto_moderate_command)
    app.cli.add_command(ensure_admins_command)
