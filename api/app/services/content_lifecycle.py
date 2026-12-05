"""Manage content removal and attachment storage across the hub and forum."""

from contextlib import contextmanager
from datetime import datetime
from os.path import basename

from flask import current_app
from sqlalchemy import or_

from app import db
from app.models.ai_usage import AIUsageDaily
from app.models.forum import ForumComment, ForumPost, ForumRating, ForumVote
from app.models.hub import CommentAttachment, ContentAttachment, ContentComment, ContentItem, ContentReaction
from app.models.moderation import (
    Appeal,
    Ban,
    DeletionRecord,
    EditRecord,
    EditRequest,
    Report,
    UserWarning,
)
from app.models.schedule_event import ScheduleEvent
from app.services.attachment_storage import (
    AttachmentStorageError,
    delete_stored_object,
    mime_type_for,
    store_upload,
)
from app.services.moderation import record_deletion


ALLOWED_EXTENSIONS = {
    'pdf', 'doc', 'docx', 'ppt', 'pptx', 'xls', 'xlsx', 'txt', 'md',
    'png', 'jpg', 'jpeg', 'gif', 'webp', 'zip',
}
MAX_FILE_BYTES = 20 * 1024 * 1024
MAX_COMMENT_ATTACHMENTS = 5


class LifecycleError(Exception):
    def __init__(self, message, status_code):
        super().__init__(message)
        self.message = message
        self.status_code = status_code


def _audit_deletion(actor, author_id, target_type, title, reason, *, as_moderator, forbidden):
    if actor.id == author_id and not as_moderator:
        return
    if actor.role != 'admin':
        raise LifecycleError(forbidden, 403)

    reason = str(reason or '').strip()
    if not reason:
        message = '删除必须给出理由，理由会公开发布到公示栏'
        if not as_moderator:
            message = '管理员' + message
            if target_type.startswith('forum_'):
                message += '。'
        raise LifecycleError(message, 400)

    record_deletion(actor, target_type, title, reason)


def _remove_stored_objects(stored_names):
    for stored_name in dict.fromkeys(stored_names):
        try:
            delete_stored_object(stored_name)
        except Exception:
            current_app.logger.exception('Failed to delete stored attachment %s', stored_name)


@contextmanager
def _removal_transaction():
    stored_names = []
    try:
        yield stored_names
        db.session.commit()
    except Exception:
        db.session.rollback()
        raise
    _remove_stored_objects(stored_names)


def _lock_record(record, missing_message):
    # On PostgreSQL, serialize attachment changes with removal of their parent.
    locked = db.session.get(type(record), record.id, with_for_update=True)
    if locked is None:
        raise LifecycleError(missing_message, 404)
    return locked


def _stage_page_removals(items):
    if not items:
        return []

    EditRequest.query.filter(
        EditRequest.page_id.in_([item.id for item in items]),
    ).delete(synchronize_session=False)
    stored_names = []
    for item in items:
        stored_names.extend(attachment.stored_name for attachment in item.attachments.all())
        for comment in item.comments.order_by(ContentComment.id).with_for_update().all():
            stored_names.extend(attachment.stored_name for attachment in comment.attachments.all())
        db.session.delete(item)
    return stored_names


def delete_page(item, actor, reason=None, *, as_moderator=False):
    with _removal_transaction() as stored_names:
        item = _lock_record(item, '页面不存在' if as_moderator else '内容不存在')
        _audit_deletion(
            actor, item.author_id, 'page', item.title, reason,
            as_moderator=as_moderator, forbidden='没有权限删除该内容',
        )
        stored_names.extend(_stage_page_removals([item]))


def _stage_hub_comment_removal(comment):
    stored_names = [attachment.stored_name for attachment in comment.attachments.all()]
    db.session.delete(comment)
    return stored_names


def delete_hub_comment(comment, actor, reason=None, *, as_moderator=False):
    with _removal_transaction() as stored_names:
        comment = _lock_record(comment, '评论不存在')
        page_title = comment.content.title if comment.content else ''
        title = f'页面评论（{page_title}）：{(comment.body or "")[:40]}'
        _audit_deletion(
            actor, comment.author_id, 'hub_comment', title, reason,
            as_moderator=as_moderator, forbidden='没有权限删除该评论',
        )
        stored_names.extend(_stage_hub_comment_removal(comment))


def delete_forum_post(post, actor, reason=None, *, as_moderator=False):
    with _removal_transaction():
        _audit_deletion(
            actor, post.author_id, 'forum_post', post.title, reason,
            as_moderator=as_moderator, forbidden='只能删除自己发布的内容。',
        )
        db.session.delete(post)


def delete_forum_comment(comment, actor, reason=None, *, as_moderator=False):
    title = f'论坛评论：{(comment.body or "")[:40]}'
    with _removal_transaction():
        _audit_deletion(
            actor, comment.author_id, 'forum_comment', title, reason,
            as_moderator=as_moderator, forbidden='只能删除自己发布的评论。',
        )
        db.session.delete(comment)


def delete_attachment(attachment):
    with _removal_transaction() as stored_names:
        stored_names.append(attachment.stored_name)
        db.session.delete(attachment)


def _store_attachments(files, attachment_model, parent_fields, invalid_message, *, touch_page=None):
    created = []
    stored_names = []
    try:
        for file_storage in files:
            original_name = basename(file_storage.filename or '').strip()[:255]
            _, separator, extension = original_name.rpartition('.')
            if not separator or extension.lower() not in ALLOWED_EXTENSIONS:
                continue
            try:
                stored_name, size = store_upload(
                    file_storage, original_name, max_bytes=MAX_FILE_BYTES,
                )
            except (ValueError, AttachmentStorageError) as error:
                current_app.logger.info('Skipped attachment %s: %s', original_name, error)
                continue
            except Exception:
                current_app.logger.exception('Failed to store attachment %s', original_name)
                continue

            stored_names.append(stored_name)
            attachment = attachment_model(
                **parent_fields,
                original_name=original_name,
                stored_name=stored_name,
                mime_type=mime_type_for(original_name),
                size=size,
            )
            db.session.add(attachment)
            created.append(attachment)

        if not created:
            raise LifecycleError(invalid_message, 400)
        if touch_page is not None:
            touch_page.updated_at = datetime.utcnow()
        db.session.commit()
    except Exception:
        db.session.rollback()
        _remove_stored_objects(stored_names)
        raise

    return created


def store_page_uploads(item, files):
    if not files:
        raise LifecycleError('没有选择文件', 400)
    item = _lock_record(item, '内容不存在')
    return _store_attachments(
        files, ContentAttachment, {'content_id': item.id},
        '文件类型不支持、文件为空或文件超过 20MB', touch_page=item,
    )


def store_comment_uploads(comment, files):
    if not files:
        raise LifecycleError('没有选择文件', 400)
    comment = _lock_record(comment, '评论不存在')
    remaining = MAX_COMMENT_ATTACHMENTS - comment.attachments.count()
    if remaining <= 0:
        raise LifecycleError('每条评论最多 5 个附件', 400)
    return _store_attachments(
        files[:remaining], CommentAttachment, {'comment_id': comment.id},
        '没有可上传的文件（检查扩展名与大小）',
    )


def purge_user(target):
    """Delete the account and its data, then remove the committed attachment objects."""
    with _removal_transaction() as stored_names:
        stored_names.extend(_stage_user_purge(target))


def _stage_user_purge(target):
    target = _lock_record(target, '用户不存在')
    user_id = target.id
    items = ContentItem.query.filter_by(author_id=user_id).order_by(
        ContentItem.id,
    ).with_for_update().all()
    stored_names = _stage_page_removals(items)

    # The query flushes page deletions first, leaving only comments on surviving pages.
    comments = ContentComment.query.filter_by(author_id=user_id).order_by(
        ContentComment.id,
    ).with_for_update().all()
    for comment in comments:
        stored_names.extend(_stage_hub_comment_removal(comment))

    for comment in ForumComment.query.filter_by(author_id=user_id).all():
        db.session.delete(comment)
    for post in ForumPost.query.filter_by(author_id=user_id).all():
        db.session.delete(post)
    ForumVote.query.filter_by(voter_id=user_id).delete(synchronize_session=False)
    ForumRating.query.filter_by(rater_id=user_id).delete(synchronize_session=False)
    ContentReaction.query.filter_by(user_id=user_id).delete(synchronize_session=False)
    ScheduleEvent.query.filter_by(created_by_id=user_id).delete(synchronize_session=False)
    AIUsageDaily.query.filter_by(user_id=user_id).delete(synchronize_session=False)

    EditRequest.query.filter_by(requester_id=user_id).delete(synchronize_session=False)
    bans = db.session.query(Ban.id).filter_by(user_id=user_id)
    Appeal.query.filter(or_(
        Appeal.appellant_id == user_id,
        Appeal.ban_id.in_(bans),
    )).delete(synchronize_session=False)
    Ban.query.filter_by(user_id=user_id).delete(synchronize_session=False)
    UserWarning.query.filter_by(user_id=user_id).delete(synchronize_session=False)
    Report.query.filter(or_(
        Report.reporter_id == user_id,
        Report.target_author_id == user_id,
    )).delete(synchronize_session=False)

    # Keep moderation and audit history, including records from former administrators.
    EditRecord.query.filter_by(editor_id=user_id).update(
        {'editor_id': None}, synchronize_session=False,
    )
    ContentItem.query.filter_by(reviewed_by_id=user_id).update(
        {'reviewed_by_id': None}, synchronize_session=False,
    )
    ContentComment.query.filter_by(hidden_by_id=user_id).update(
        {'hidden_by_id': None}, synchronize_session=False,
    )
    Report.query.filter_by(handled_by_id=user_id).update(
        {'handled_by_id': None}, synchronize_session=False,
    )
    Ban.query.filter_by(banned_by_id=user_id).update(
        {'banned_by_id': None}, synchronize_session=False,
    )
    Appeal.query.filter_by(reviewed_by_id=user_id).update(
        {'reviewed_by_id': None}, synchronize_session=False,
    )
    EditRequest.query.filter_by(reviewed_by_id=user_id).update(
        {'reviewed_by_id': None}, synchronize_session=False,
    )
    DeletionRecord.query.filter_by(admin_id=user_id).update(
        {'admin_id': None}, synchronize_session=False,
    )
    UserWarning.query.filter_by(issued_by_id=user_id).update(
        {'issued_by_id': None}, synchronize_session=False,
    )

    db.session.delete(target)
    return stored_names
