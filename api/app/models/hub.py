from datetime import datetime
import uuid

from app import db


class ContentItem(db.Model):
    __tablename__ = 'hub_content'

    id = db.Column(db.Integer, primary_key=True)
    uid = db.Column(db.String(36), unique=True, nullable=False, default=lambda: str(uuid.uuid4()))
    module = db.Column(db.String(24), nullable=False, index=True)
    title = db.Column(db.String(180), nullable=False)
    summary = db.Column(db.String(500), nullable=False, default='')
    body = db.Column(db.Text, nullable=False, default='')
    category = db.Column(db.String(80), nullable=False, default='', index=True)
    tags = db.Column(db.Text, nullable=False, default='[]')
    link_url = db.Column(db.String(600))
    metadata_json = db.Column(db.Text, nullable=False, default='{}')
    author_id = db.Column(db.Integer, db.ForeignKey('user.id'), nullable=False, index=True)
    views = db.Column(db.Integer, nullable=False, default=0)
    is_pinned = db.Column(db.Boolean, nullable=False, default=False)
    # 页面状态：published / pending / rejected / hidden；历史数据默认 published
    status = db.Column(db.String(16), nullable=False, default='published', index=True)
    review_note = db.Column(db.Text, nullable=False, default='')
    reviewed_by_id = db.Column(db.Integer, db.ForeignKey('user.id'), nullable=True)
    reviewed_at = db.Column(db.DateTime)
    reject_count = db.Column(db.Integer, nullable=False, default=0)
    last_reject_date = db.Column(db.String(10), nullable=False, default='')
    assigned_admin_id = db.Column(db.Integer, nullable=True)
    submitted_at = db.Column(db.DateTime)
    created_at = db.Column(db.DateTime, nullable=False, default=datetime.utcnow, index=True)
    # 只在真正编辑内容时手动更新时间，浏览量/点赞等操作不应改变“更新时间”
    updated_at = db.Column(db.DateTime, nullable=False, default=datetime.utcnow)

    author = db.relationship(
        'User',
        foreign_keys=[author_id],
        backref=db.backref('hub_items', lazy='dynamic'),
    )
    comments = db.relationship(
        'ContentComment', backref='content', lazy='dynamic',
        cascade='all, delete-orphan',
    )
    attachments = db.relationship(
        'ContentAttachment', backref='content', lazy='dynamic',
        cascade='all, delete-orphan',
    )
    reactions = db.relationship(
        'ContentReaction', backref='content', lazy='dynamic',
        cascade='all, delete-orphan',
    )
class ContentComment(db.Model):
    __tablename__ = 'hub_comment'

    id = db.Column(db.Integer, primary_key=True)
    content_id = db.Column(
        db.Integer, db.ForeignKey('hub_content.id', ondelete='CASCADE'),
        nullable=False, index=True,
    )
    author_id = db.Column(db.Integer, db.ForeignKey('user.id'), nullable=False, index=True)
    body = db.Column(db.Text, nullable=False)
    created_at = db.Column(db.DateTime, nullable=False, default=datetime.utcnow, index=True)
    is_hidden = db.Column(db.Boolean, nullable=False, default=False, index=True)
    hidden_at = db.Column(db.DateTime)
    hidden_by_id = db.Column(db.Integer, db.ForeignKey('user.id'), nullable=True)

    author = db.relationship(
        'User',
        foreign_keys=[author_id],
        backref=db.backref('hub_comments', lazy='dynamic'),
    )
    hidden_by = db.relationship('User', foreign_keys=[hidden_by_id])


class ContentAttachment(db.Model):
    __tablename__ = 'hub_attachment'

    id = db.Column(db.Integer, primary_key=True)
    content_id = db.Column(
        db.Integer, db.ForeignKey('hub_content.id', ondelete='CASCADE'),
        nullable=False, index=True,
    )
    original_name = db.Column(db.String(255), nullable=False)
    stored_name = db.Column(db.String(255), nullable=False, unique=True)
    mime_type = db.Column(db.String(120), nullable=False, default='application/octet-stream')
    size = db.Column(db.Integer, nullable=False, default=0)
    created_at = db.Column(db.DateTime, nullable=False, default=datetime.utcnow)


class ContentReaction(db.Model):
    __tablename__ = 'hub_reaction'
    __table_args__ = (
        db.UniqueConstraint('content_id', 'user_id', 'reaction_type', name='uq_hub_reaction'),
    )

    id = db.Column(db.Integer, primary_key=True)
    content_id = db.Column(
        db.Integer, db.ForeignKey('hub_content.id', ondelete='CASCADE'),
        nullable=False, index=True,
    )
    user_id = db.Column(db.Integer, db.ForeignKey('user.id'), nullable=False, index=True)
    reaction_type = db.Column(db.String(16), nullable=False)
    created_at = db.Column(db.DateTime, nullable=False, default=datetime.utcnow)

    user = db.relationship('User', backref=db.backref('hub_reactions', lazy='dynamic'))


class CommentAttachment(db.Model):
    __tablename__ = 'hub_comment_attachment'

    id = db.Column(db.Integer, primary_key=True)
    comment_id = db.Column(
        db.Integer, db.ForeignKey('hub_comment.id', ondelete='CASCADE'),
        nullable=False, index=True,
    )
    original_name = db.Column(db.String(255), nullable=False)
    stored_name = db.Column(db.String(255), nullable=False, unique=True)
    mime_type = db.Column(db.String(120), nullable=False, default='application/octet-stream')
    size = db.Column(db.Integer, nullable=False, default=0)
    created_at = db.Column(db.DateTime, nullable=False, default=datetime.utcnow)

    comment = db.relationship(
        'ContentComment',
        backref=db.backref('attachments', lazy='dynamic', cascade='all, delete-orphan'),
    )
