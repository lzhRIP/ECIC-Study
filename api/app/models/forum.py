from datetime import datetime
import uuid

from app import db


class ForumPost(db.Model):
    __tablename__ = 'forum_post'

    id = db.Column(db.Integer, primary_key=True)
    uid = db.Column(db.String(36), unique=True, nullable=False, default=lambda: str(uuid.uuid4()))
    kind = db.Column(db.String(16), nullable=False, default='post', index=True)
    title = db.Column(db.String(180), nullable=False)
    body = db.Column(db.Text, nullable=False, default='')
    category = db.Column(db.String(40), nullable=False, default='闲聊', index=True)
    target_name = db.Column(db.String(80), nullable=False, default='')
    target_type = db.Column(db.String(16), nullable=False, default='')
    anonymous = db.Column(db.Boolean, nullable=False, default=False)
    author_id = db.Column(db.Integer, db.ForeignKey('user.id'), nullable=True, index=True)
    is_hidden = db.Column(db.Boolean, nullable=False, default=False, index=True)
    hidden_at = db.Column(db.DateTime)
    hidden_by_id = db.Column(db.Integer, nullable=True)
    hidden_reason = db.Column(db.String(255), nullable=False, default='')
    created_at = db.Column(db.DateTime, nullable=False, default=datetime.utcnow, index=True)
    updated_at = db.Column(db.DateTime, nullable=False, default=datetime.utcnow, onupdate=datetime.utcnow)

    author = db.relationship('User', backref=db.backref('forum_posts', lazy='dynamic'))
    options = db.relationship(
        'ForumOption', backref='post', lazy='dynamic',
        cascade='all, delete-orphan', order_by='ForumOption.position',
    )
    comments = db.relationship(
        'ForumComment', backref='post', lazy='dynamic',
        cascade='all, delete-orphan',
    )
    ratings = db.relationship(
        'ForumRating', backref='post', lazy='dynamic',
        cascade='all, delete-orphan',
    )


class ForumOption(db.Model):
    __tablename__ = 'forum_option'

    id = db.Column(db.Integer, primary_key=True)
    post_id = db.Column(
        db.Integer, db.ForeignKey('forum_post.id', ondelete='CASCADE'),
        nullable=False, index=True,
    )
    position = db.Column(db.Integer, nullable=False, default=0)
    label = db.Column(db.String(120), nullable=False)
    votes = db.relationship(
        'ForumVote', backref='option', lazy='dynamic',
        cascade='all, delete-orphan',
    )


class ForumVote(db.Model):
    __tablename__ = 'forum_vote'
    __table_args__ = (
        db.UniqueConstraint('post_id', 'voter_id', name='uq_forum_vote_post_voter'),
    )

    id = db.Column(db.Integer, primary_key=True)
    post_id = db.Column(
        db.Integer, db.ForeignKey('forum_post.id', ondelete='CASCADE'),
        nullable=False, index=True,
    )
    option_id = db.Column(
        db.Integer, db.ForeignKey('forum_option.id', ondelete='CASCADE'),
        nullable=False, index=True,
    )
    voter_id = db.Column(db.Integer, db.ForeignKey('user.id'), nullable=False, index=True)
    created_at = db.Column(db.DateTime, nullable=False, default=datetime.utcnow)


class ForumComment(db.Model):
    __tablename__ = 'forum_comment'

    id = db.Column(db.Integer, primary_key=True)
    post_id = db.Column(
        db.Integer, db.ForeignKey('forum_post.id', ondelete='CASCADE'),
        nullable=False, index=True,
    )
    author_id = db.Column(db.Integer, db.ForeignKey('user.id'), nullable=True, index=True)
    body = db.Column(db.Text, nullable=False)
    anonymous = db.Column(db.Boolean, nullable=False, default=False)
    is_hidden = db.Column(db.Boolean, nullable=False, default=False, index=True)
    hidden_at = db.Column(db.DateTime)
    hidden_by_id = db.Column(db.Integer, nullable=True)
    hidden_reason = db.Column(db.String(255), nullable=False, default='')
    created_at = db.Column(db.DateTime, nullable=False, default=datetime.utcnow, index=True)

    author = db.relationship('User', backref=db.backref('forum_comments', lazy='dynamic'))


class ForumRating(db.Model):
    __tablename__ = 'forum_rating'
    __table_args__ = (
        db.UniqueConstraint('post_id', 'rater_id', name='uq_forum_rating_post_rater'),
    )

    id = db.Column(db.Integer, primary_key=True)
    post_id = db.Column(
        db.Integer, db.ForeignKey('forum_post.id', ondelete='CASCADE'),
        nullable=False, index=True,
    )
    rater_id = db.Column(db.Integer, db.ForeignKey('user.id'), nullable=False, index=True)
    score = db.Column(db.Integer, nullable=False)
    anonymous = db.Column(db.Boolean, nullable=False, default=False)
    created_at = db.Column(db.DateTime, nullable=False, default=datetime.utcnow, index=True)
    updated_at = db.Column(db.DateTime, nullable=False, default=datetime.utcnow, onupdate=datetime.utcnow)

    rater = db.relationship('User', backref=db.backref('forum_ratings', lazy='dynamic'))
