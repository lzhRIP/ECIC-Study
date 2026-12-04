from flask import Blueprint, jsonify, request
from flask_jwt_extended import get_jwt_identity, jwt_required
from sqlalchemy import func, or_

from app import db
from app.models.forum import ForumComment, ForumOption, ForumPost, ForumRating, ForumVote
from app.models.user import User
from app.services.access import write_guard
from app.services.moderation import check_high, flag_low, record_deletion


bp = Blueprint('forum', __name__, url_prefix='/api/forum')


def _like_pattern(keyword):
    """把用户输入转成 LIKE 模式，转义通配符，避免搜 % 或 _ 时命中全表。"""
    escaped = keyword.replace('\\', '\\\\').replace('%', '\\%').replace('_', '\\_')
    return f'%{escaped}%'

KINDS = {'post', 'poll', 'rating'}
CATEGORIES = {'闲聊', '提问', '资料', '活动', '其他', '打分'}
RATING_TARGETS = {'老师', '同学'}
MAX_OPTIONS = 8
MIN_SCORE = 1
MAX_SCORE = 5


def _current_user():
    try:
        user_id = int(get_jwt_identity())
    except (TypeError, ValueError):
        return None
    return db.session.get(User, user_id)


def _clean(value, limit):
    return str(value or '').strip()[:limit]


def _author_name(post_or_comment, viewer_id):
    if post_or_comment.anonymous:
        return '匿名'
    author = post_or_comment.author
    if not author:
        return '匿名'
    return author.real_name or author.nickname or author.username


def _rating_summary(post_id, viewer_id=None):
    rows = db.session.query(ForumRating.score, func.count(ForumRating.id)).filter(
        ForumRating.post_id == post_id
    ).group_by(ForumRating.score).all()
    distribution = {str(score): 0 for score in range(MIN_SCORE, MAX_SCORE + 1)}
    total = 0
    weighted = 0
    for score, count in rows:
        distribution[str(score)] = count
        total += count
        weighted += score * count
    my_rating = None
    if viewer_id:
        mine = ForumRating.query.filter_by(post_id=post_id, rater_id=viewer_id).first()
        my_rating = mine.score if mine else None
    return {
        'count': total,
        'average': round(weighted / total, 1) if total else 0,
        'distribution': distribution,
        'my_rating': my_rating,
    }


def _serialize_many(posts, viewer_id):
    """批量组装帖子响应。

    逐条序列化会让每篇帖子各查 4-5 次（选项、票数、评论数、评分、作者），
    200 篇就是上千次往返；这里把同一批帖子的关联数据一次性取回再拼装。
    """
    if not posts:
        return []

    ids = [post.id for post in posts]

    options_by_post = {}
    for option in ForumOption.query.filter(
        ForumOption.post_id.in_(ids),
    ).order_by(ForumOption.position).all():
        options_by_post.setdefault(option.post_id, []).append(option)

    vote_counts = dict(db.session.query(
        ForumVote.option_id, func.count(ForumVote.id),
    ).filter(ForumVote.post_id.in_(ids)).group_by(ForumVote.option_id).all())

    my_votes = {}
    my_ratings = {}
    if viewer_id:
        for vote in ForumVote.query.filter(
            ForumVote.post_id.in_(ids), ForumVote.voter_id == viewer_id,
        ).all():
            my_votes[vote.post_id] = vote.option_id
        for rating in ForumRating.query.filter(
            ForumRating.post_id.in_(ids), ForumRating.rater_id == viewer_id,
        ).all():
            my_ratings[rating.post_id] = rating.score

    comment_counts = dict(db.session.query(
        ForumComment.post_id, func.count(ForumComment.id),
    ).filter(
        ForumComment.post_id.in_(ids),
        ForumComment.is_hidden.is_(False),
    ).group_by(ForumComment.post_id).all())

    rating_rows = db.session.query(
        ForumRating.post_id, ForumRating.score, func.count(ForumRating.id),
    ).filter(ForumRating.post_id.in_(ids)).group_by(
        ForumRating.post_id, ForumRating.score,
    ).all()
    rating_map = {}
    for post_id, score, count in rating_rows:
        rating_map.setdefault(post_id, {})[score] = count

    author_ids = {post.author_id for post in posts if post.author_id}
    authors = {}
    if author_ids:
        authors = {
            user.id: user
            for user in User.query.filter(User.id.in_(author_ids)).all()
        }

    payload = []
    for post in posts:
        options = options_by_post.get(post.id, [])
        counts = {option.id: vote_counts.get(option.id, 0) for option in options}
        total = sum(counts.values())

        author = authors.get(post.author_id)
        if post.anonymous or author is None:
            author_name = '匿名'
            author_role = ''
        else:
            author_name = author.real_name or author.nickname or author.username
            author_role = author.role

        rating = None
        if post.kind == 'rating':
            raw = rating_map.get(post.id, {})
            count = sum(raw.values())
            weighted = sum(score * number for score, number in raw.items())
            rating = {
                'count': count,
                'average': round(weighted / count, 1) if count else 0,
                'distribution': {
                    str(score): raw.get(score, 0)
                    for score in range(MIN_SCORE, MAX_SCORE + 1)
                },
                'my_rating': my_ratings.get(post.id),
            }

        payload.append({
            'id': post.id,
            'uid': post.uid,
            'kind': post.kind,
            'title': post.title,
            'body': post.body,
            'category': post.category,
            'target_name': post.target_name or '',
            'target_type': post.target_type or '',
            'anonymous': post.anonymous,
            'author_name': author_name,
            'author_role': author_role,
            'author_id': None if post.anonymous else post.author_id,
            'mine': bool(viewer_id and post.author_id == viewer_id),
            'created_at': post.created_at.isoformat() + 'Z' if post.created_at else None,
            'comment_count': comment_counts.get(post.id, 0),
            'options': [
                {'id': option.id, 'label': option.label, 'votes': counts.get(option.id, 0)}
                for option in options
            ],
            'total_votes': total,
            'my_vote': my_votes.get(post.id),
            'rating': rating,
        })
    return payload


def _serialize(post, viewer_id):
    return _serialize_many([post], viewer_id)[0]


@bp.route('/posts', methods=['GET'])
@jwt_required(optional=True)
def list_posts():
    user = _current_user()
    viewer_id = user.id if user else None
    category = (request.args.get('category') or '').strip()
    kind = (request.args.get('kind') or '').strip()

    query = ForumPost.query
    if not (user and user.role == 'admin' and request.args.get('include_hidden') == '1'):
        query = query.filter(ForumPost.is_hidden.is_(False))
    if category in CATEGORIES:
        query = query.filter(ForumPost.category == category)
    if kind in KINDS:
        query = query.filter(ForumPost.kind == kind)

    keyword = (request.args.get('q') or '').strip()
    if keyword:
        like = _like_pattern(keyword)
        query = query.filter(or_(
            ForumPost.title.ilike(like, escape='\\'),
            ForumPost.body.ilike(like, escape='\\'),
            ForumPost.target_name.ilike(like, escape='\\'),
        ))

    posts = query.order_by(ForumPost.created_at.desc()).limit(200).all()
    return jsonify({'posts': _serialize_many(posts, viewer_id)}), 200


@bp.route('/posts', methods=['POST'])
@jwt_required()
def create_post():
    user = _current_user()
    guard = write_guard(user)
    if guard:
        return guard

    data = request.get_json(silent=True) or {}
    kind = _clean(data.get('kind'), 16) or 'post'
    if kind not in KINDS:
        return jsonify({'error': '内容类型不正确。'}), 400

    title = _clean(data.get('title'), 180)
    if not title and kind != 'rating':
        return jsonify({'error': '请填写标题。'}), 400

    body = _clean(data.get('body'), 4000)
    if kind == 'post' and not body:
        return jsonify({'error': '请填写内容。'}), 400

    category = _clean(data.get('category'), 40) or '闲聊'
    if category not in CATEGORIES:
        category = '其他'

    target_name = ''
    target_type = ''
    if kind == 'rating':
        target_name = _clean(data.get('target_name'), 80)
        if not target_name:
            return jsonify({'error': '请填写打分对象的名字。'}), 400
        # 类型已从发布表单移除：字段保留仅为兼容历史数据，传了就校验，不传留空。
        target_type = _clean(data.get('target_type'), 16)
        if target_type not in RATING_TARGETS:
            target_type = ''
        title = f'给{target_name}打分'
        category = '打分'

    options = []
    if kind == 'poll':
        raw_options = data.get('options')
        if not isinstance(raw_options, list):
            return jsonify({'error': '请填写投票选项。'}), 400
        seen = set()
        for raw in raw_options:
            label = _clean(raw, 120)
            if label and label not in seen:
                seen.add(label)
                options.append(label)
            if len(options) >= MAX_OPTIONS:
                break
        if len(options) < 2:
            return jsonify({'error': '投票至少需要两个不同选项。'}), 400

    blocked = check_high(title, body, target_name, ' '.join(options))
    if blocked:
        return jsonify({'error': blocked}), 400

    post = ForumPost(
        kind=kind,
        title=title,
        body=body,
        category=category,
        target_name=target_name,
        target_type=target_type,
        anonymous=bool(data.get('anonymous')),
        author_id=user.id,
    )
    db.session.add(post)
    db.session.flush()

    for position, label in enumerate(options):
        db.session.add(ForumOption(post_id=post.id, position=position, label=label))

    flag_low('forum_post', post.id, user.id, post.title, post.title, post.body)
    db.session.commit()
    return jsonify({'post': _serialize(post, user.id)}), 201


@bp.route('/posts/<int:post_id>', methods=['DELETE'])
@jwt_required()
def delete_post(post_id):
    user = _current_user()
    guard = write_guard(user)
    if guard:
        return guard
    post = db.session.get(ForumPost, post_id)
    if not post:
        return jsonify({'error': '内容不存在。'}), 404
    if post.author_id != user.id and user.role != 'admin':
        return jsonify({'error': '只能删除自己发布的内容。'}), 403
    if user.role == 'admin' and post.author_id != user.id:
        reason = str((request.get_json(silent=True) or {}).get('reason') or '').strip()
        if not reason:
            return jsonify({'error': '管理员删除必须给出理由，理由会公开发布到公示栏。'}), 400
        record_deletion(user, 'forum_post', post.title, reason)
    db.session.delete(post)
    db.session.commit()
    return jsonify({'ok': True}), 200


@bp.route('/posts/<int:post_id>/vote', methods=['POST'])
@jwt_required()
def vote(post_id):
    user = _current_user()
    guard = write_guard(user)
    if guard:
        return guard
    post = db.session.get(ForumPost, post_id)
    if not post or post.kind != 'poll':
        return jsonify({'error': '这不是投票帖。'}), 404

    data = request.get_json(silent=True) or {}
    try:
        option_id = int(data.get('option_id'))
    except (TypeError, ValueError):
        return jsonify({'error': '请选择选项。'}), 400
    option = db.session.get(ForumOption, option_id)
    if not option or option.post_id != post.id:
        return jsonify({'error': '选项不存在。'}), 400

    existing = ForumVote.query.filter_by(post_id=post.id, voter_id=user.id).first()
    if existing:
        existing.option_id = option_id
    else:
        db.session.add(ForumVote(post_id=post.id, option_id=option_id, voter_id=user.id))
    db.session.commit()
    return jsonify({'post': _serialize(post, user.id)}), 200


def _get_rating_post(post_id):
    post = db.session.get(ForumPost, post_id)
    if not post or post.kind != 'rating':
        return None
    return post


@bp.route('/posts/<int:post_id>/rate', methods=['POST'])
@jwt_required()
def rate_post(post_id):
    user = _current_user()
    guard = write_guard(user)
    if guard:
        return guard
    post = _get_rating_post(post_id)
    if not post:
        return jsonify({'error': '这不是打分帖。'}), 404

    data = request.get_json(silent=True) or {}
    try:
        score = int(data.get('score'))
    except (TypeError, ValueError):
        return jsonify({'error': '请选择分数。'}), 400
    if score < MIN_SCORE or score > MAX_SCORE:
        return jsonify({'error': '分数需要在 1 到 5 之间。'}), 400

    rating = ForumRating.query.filter_by(post_id=post.id, rater_id=user.id).first()
    if rating:
        rating.score = score
        rating.anonymous = bool(data.get('anonymous', rating.anonymous))
    else:
        db.session.add(ForumRating(
            post_id=post.id,
            rater_id=user.id,
            score=score,
            anonymous=bool(data.get('anonymous')),
        ))
    db.session.commit()
    return jsonify({'post': _serialize(post, user.id)}), 200


@bp.route('/posts/<int:post_id>/rate', methods=['DELETE'])
@jwt_required()
def cancel_rating(post_id):
    user = _current_user()
    guard = write_guard(user)
    if guard:
        return guard
    post = _get_rating_post(post_id)
    if not post:
        return jsonify({'error': '这不是打分帖。'}), 404
    rating = ForumRating.query.filter_by(post_id=post.id, rater_id=user.id).first()
    if rating:
        db.session.delete(rating)
        db.session.commit()
    return jsonify({'post': _serialize(post, user.id)}), 200


@bp.route('/posts/<int:post_id>/ratings', methods=['GET'])
@jwt_required(optional=True)
def list_ratings(post_id):
    user = _current_user()
    viewer_id = user.id if user else None
    post = _get_rating_post(post_id)
    if not post:
        return jsonify({'error': '这不是打分帖。'}), 404
    if post.is_hidden and not (user and user.role == 'admin'):
        return jsonify({'error': '内容不存在。'}), 404
    ratings = ForumRating.query.filter_by(post_id=post.id).order_by(ForumRating.updated_at.asc()).limit(500).all()
    return jsonify({
        'summary': _rating_summary(post.id, viewer_id),
        'ratings': [
            {
                'id': rating.id,
                'score': rating.score,
                'anonymous': bool(rating.anonymous),
                'author_name': '匿名' if rating.anonymous or not rating.rater else (
                    rating.rater.real_name or rating.rater.nickname or rating.rater.username
                ),
                'mine': bool(viewer_id and rating.rater_id == viewer_id),
                'updated_at': rating.updated_at.isoformat() + 'Z' if rating.updated_at else None,
            }
            for rating in ratings
        ],
    }), 200


@bp.route('/posts/<int:post_id>/comments', methods=['POST'])
@jwt_required()
def add_comment(post_id):
    user = _current_user()
    guard = write_guard(user)
    if guard:
        return guard
    post = db.session.get(ForumPost, post_id)
    if not post:
        return jsonify({'error': '内容不存在。'}), 404
    if post.is_hidden and user.role != 'admin':
        return jsonify({'error': '内容不存在。'}), 404

    data = request.get_json(silent=True) or {}
    body = _clean(data.get('body'), 1000)
    if not body:
        return jsonify({'error': '请填写回复内容。'}), 400
    blocked = check_high(body)
    if blocked:
        return jsonify({'error': blocked}), 400

    comment = ForumComment(
        post_id=post.id,
        author_id=user.id,
        body=body,
        anonymous=bool(data.get('anonymous')),
    )
    db.session.add(comment)
    db.session.flush()
    flag_low(
        'forum_comment', comment.id, user.id,
        f'论坛评论：{post.title}', body,
    )
    db.session.commit()
    return jsonify({'comment': _serialize_comment(comment, user.id)}), 201


@bp.route('/posts/<int:post_id>/comments', methods=['GET'])
@jwt_required(optional=True)
def list_comments(post_id):
    user = _current_user()
    viewer_id = user.id if user else None
    post = db.session.get(ForumPost, post_id)
    if not post:
        return jsonify({'error': '内容不存在。'}), 404
    include_hidden = user and user.role == 'admin' and request.args.get('include_hidden') == '1'
    if post.is_hidden and not (user and user.role == 'admin'):
        return jsonify({'error': '内容不存在。'}), 404
    comment_query = ForumComment.query.filter(ForumComment.post_id == post_id)
    if not include_hidden:
        comment_query = comment_query.filter(ForumComment.is_hidden.is_(False))
    comments = comment_query.order_by(ForumComment.created_at.asc()).limit(300).all()
    return jsonify({'comments': [_serialize_comment(comment, viewer_id) for comment in comments]}), 200


def _serialize_comment(comment, viewer_id):
    author = comment.author
    return {
        'id': comment.id,
        'body': comment.body,
        'anonymous': comment.anonymous,
        'author_name': _author_name(comment, viewer_id),
        'author_role': '' if (comment.anonymous or author is None) else author.role,
        'mine': bool(viewer_id and comment.author_id == viewer_id),
        'is_hidden': bool(comment.is_hidden),
        'hidden_reason': comment.hidden_reason or '',
        'created_at': comment.created_at.isoformat() + 'Z' if comment.created_at else None,
    }
