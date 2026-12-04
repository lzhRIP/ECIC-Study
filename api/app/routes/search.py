from flask import Blueprint, jsonify, request
from flask_jwt_extended import jwt_required
from sqlalchemy import or_

from app.models.forum import ForumPost
from app.models.hub import ContentItem
from app.services.access import iso
from app.services.content_query import like_pattern, published_page_filter


bp = Blueprint('search', __name__, url_prefix='/api')

HUB_LIMIT = 8
POST_LIMIT = 6
MAX_KEYWORD = 80


def _snippet(text, keyword, limit=90):
    """截一段包含关键词的上下文，前端用来展示命中位置。"""
    value = str(text or '').strip()
    if not value:
        return ''
    index = value.lower().find(keyword.lower())
    if index < 0:
        return value[:limit]
    start = max(0, index - 24)
    end = min(len(value), start + limit)
    prefix = '…' if start > 0 else ''
    suffix = '…' if end < len(value) else ''
    return f'{prefix}{value[start:end]}{suffix}'


def _hub_row(item, keyword):
    return {
        'id': item.id,
        'module': item.module,
        'title': item.title,
        'summary': item.summary or '',
        'category': item.category or '',
        'snippet': _snippet(item.summary or item.body, keyword),
        'updated_at': iso(item.updated_at),
    }


def _post_row(post, keyword):
    return {
        'id': post.id,
        'kind': post.kind,
        'title': post.title,
        'body': _snippet(post.body, keyword),
        'category': post.category or '',
        'target_name': post.target_name or '',
        'created_at': iso(post.created_at),
    }


@bp.route('/search', methods=['GET'])
@jwt_required(optional=True)
def search():
    """顶部搜索面板用：一次请求同时命中资料库与论坛，避免前后端各写一套匹配规则。"""
    keyword = (request.args.get('q') or '').strip()[:MAX_KEYWORD]
    if not keyword:
        return jsonify({'q': '', 'items': [], 'posts': [], 'total': 0}), 200

    like = like_pattern(keyword)

    items = ContentItem.query.filter(
        published_page_filter(),
        or_(
            ContentItem.title.ilike(like, escape='\\'),
            ContentItem.summary.ilike(like, escape='\\'),
            ContentItem.body.ilike(like, escape='\\'),
            ContentItem.category.ilike(like, escape='\\'),
            ContentItem.tags.ilike(like, escape='\\'),
        ),
    ).order_by(
        ContentItem.is_pinned.desc(),
        ContentItem.updated_at.desc(),
    ).limit(HUB_LIMIT).all()

    posts = ForumPost.query.filter(
        ForumPost.is_hidden.is_(False),
        or_(
            ForumPost.title.ilike(like, escape='\\'),
            ForumPost.body.ilike(like, escape='\\'),
            ForumPost.target_name.ilike(like, escape='\\'),
        ),
    ).order_by(ForumPost.created_at.desc()).limit(POST_LIMIT).all()

    payload_items = [_hub_row(item, keyword) for item in items]
    payload_posts = [_post_row(post, keyword) for post in posts]
    return jsonify({
        'q': keyword,
        'items': payload_items,
        'posts': payload_posts,
        'total': len(payload_items) + len(payload_posts),
    }), 200
