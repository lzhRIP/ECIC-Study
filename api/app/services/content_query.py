"""Shared content query helpers and visibility rules."""

from app.models.hub import ContentItem


MODULES = {'course', 'competition', 'club', 'legacy'}


def like_pattern(keyword):
    """Return a literal substring pattern for LIKE with escape='\\'."""
    escaped = keyword.replace('\\', '\\\\').replace('%', '\\%').replace('_', '\\_')
    return f'%{escaped}%'


def user_brief(user):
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


def published_page_filter():
    return ContentItem.module.in_(MODULES) & (ContentItem.status == 'published')


def _is_admin(viewer):
    return viewer is not None and viewer.role == 'admin'


def can_download_page_attachment(item, viewer):
    if item is None or item.module not in MODULES:
        return False
    if item.status == 'published':
        return True
    if item.status == 'hidden':
        return _is_admin(viewer)
    return (
        item.status in {'pending', 'rejected'}
        and viewer is not None
        and (_is_admin(viewer) or viewer.id == item.author_id)
    )


def can_download_comment_attachment(comment, viewer):
    return (
        comment is not None
        and (not comment.is_hidden or _is_admin(viewer))
        and can_download_page_attachment(comment.content, viewer)
    )


def can_view_forum_post(post, viewer):
    return post is not None and (not post.is_hidden or _is_admin(viewer))
