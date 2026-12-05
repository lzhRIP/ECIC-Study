"""治理相关数据表：站点设置、举报、封禁、申诉、编辑申请与公示记录。

所有表都通过 db.create_all() 新建，不修改、不删除既有表数据；
既有表新增的列由 app/schema.py 以补列方式完成。
"""

from datetime import datetime

from app import db


class SiteSetting(db.Model):
    __tablename__ = 'site_setting'

    key = db.Column(db.String(64), primary_key=True)
    value = db.Column(db.Text, nullable=False, default='')


class Report(db.Model):
    """举报记录。reporter_id 为空表示“系统识别”。"""

    __tablename__ = 'moderation_report'

    id = db.Column(db.Integer, primary_key=True)
    reporter_id = db.Column(db.Integer, db.ForeignKey('user.id'), nullable=True, index=True)
    # page / forum_post / forum_comment / hub_comment
    target_type = db.Column(db.String(24), nullable=False, index=True)
    target_id = db.Column(db.Integer, nullable=False, index=True)
    target_author_id = db.Column(db.Integer, nullable=True, index=True)
    target_title = db.Column(db.String(180), nullable=False, default='')
    evidence = db.Column(db.Text, nullable=False, default='')
    reason = db.Column(db.Text, nullable=False, default='')
    status = db.Column(db.String(12), nullable=False, default='pending', index=True)
    handled_by_id = db.Column(db.Integer, db.ForeignKey('user.id'), nullable=True)
    handled_at = db.Column(db.DateTime)
    created_at = db.Column(db.DateTime, nullable=False, default=datetime.utcnow, index=True)

    reporter = db.relationship('User', foreign_keys=[reporter_id])
    handled_by = db.relationship('User', foreign_keys=[handled_by_id])


class Ban(db.Model):
    __tablename__ = 'user_ban'

    id = db.Column(db.Integer, primary_key=True)
    user_id = db.Column(db.Integer, db.ForeignKey('user.id'), nullable=False, index=True)
    reason = db.Column(db.Text, nullable=False, default='')
    evidence = db.Column(db.Text, nullable=False, default='')
    banned_by_id = db.Column(db.Integer, db.ForeignKey('user.id'), nullable=True)
    banned_until = db.Column(db.DateTime, nullable=False, index=True)
    lifted_at = db.Column(db.DateTime)
    created_at = db.Column(db.DateTime, nullable=False, default=datetime.utcnow, index=True)

    user = db.relationship('User', foreign_keys=[user_id])
    banned_by = db.relationship('User', foreign_keys=[banned_by_id])


class UserWarning(db.Model):
    """删除内容但不封禁作者时发出的警告。累计三次会生成一条封禁评估举报。"""

    __tablename__ = 'user_warning'

    id = db.Column(db.Integer, primary_key=True)
    user_id = db.Column(db.Integer, db.ForeignKey('user.id'), nullable=False, index=True)
    reason = db.Column(db.Text, nullable=False, default='')
    report_id = db.Column(db.Integer, nullable=True, index=True)
    issued_by_id = db.Column(db.Integer, db.ForeignKey('user.id'), nullable=True)
    created_at = db.Column(db.DateTime, nullable=False, default=datetime.utcnow, index=True)

    user = db.relationship('User', foreign_keys=[user_id])
    issued_by = db.relationship('User', foreign_keys=[issued_by_id])


class Appeal(db.Model):
    __tablename__ = 'ban_appeal'

    id = db.Column(db.Integer, primary_key=True)
    ban_id = db.Column(db.Integer, db.ForeignKey('user_ban.id'), nullable=False, index=True)
    appellant_id = db.Column(db.Integer, db.ForeignKey('user.id'), nullable=False, index=True)
    content = db.Column(db.Text, nullable=False, default='')
    status = db.Column(db.String(12), nullable=False, default='pending', index=True)
    reviewed_by_id = db.Column(db.Integer, db.ForeignKey('user.id'), nullable=True)
    reviewed_at = db.Column(db.DateTime)
    review_note = db.Column(db.Text, nullable=False, default='')
    created_at = db.Column(db.DateTime, nullable=False, default=datetime.utcnow, index=True)

    ban = db.relationship('Ban', backref=db.backref('appeals', lazy='dynamic'))
    appellant = db.relationship('User', foreign_keys=[appellant_id])
    reviewed_by = db.relationship('User', foreign_keys=[reviewed_by_id])


class EditRequest(db.Model):
    """页面编辑权申请：批准后仅对该页面、24 小时内有效。"""

    __tablename__ = 'page_edit_request'

    id = db.Column(db.Integer, primary_key=True)
    requester_id = db.Column(db.Integer, db.ForeignKey('user.id'), nullable=False, index=True)
    page_id = db.Column(
        db.Integer, db.ForeignKey('hub_content.id', ondelete='CASCADE'),
        nullable=False, index=True,
    )
    reason = db.Column(db.Text, nullable=False, default='')
    status = db.Column(db.String(12), nullable=False, default='pending', index=True)
    reviewed_by_id = db.Column(db.Integer, db.ForeignKey('user.id'), nullable=True)
    reviewed_at = db.Column(db.DateTime)
    review_note = db.Column(db.Text, nullable=False, default='')
    expires_at = db.Column(db.DateTime)
    created_at = db.Column(db.DateTime, nullable=False, default=datetime.utcnow, index=True)

    requester = db.relationship('User', foreign_keys=[requester_id])
    reviewer = db.relationship('User', foreign_keys=[reviewed_by_id])


class EditRecord(db.Model):
    """全局编辑记录（公示栏展示）：被编辑文章、理由、编辑者、时间。"""

    __tablename__ = 'page_edit_record'

    id = db.Column(db.Integer, primary_key=True)
    page_id = db.Column(db.Integer, nullable=True, index=True)
    page_title = db.Column(db.String(180), nullable=False, default='')
    editor_id = db.Column(db.Integer, db.ForeignKey('user.id'), nullable=True)
    editor_name = db.Column(db.String(64), nullable=False, default='')
    reason = db.Column(db.Text, nullable=False, default='')
    created_at = db.Column(db.DateTime, nullable=False, default=datetime.utcnow, index=True)


class DeletionRecord(db.Model):
    """删除公示：被删文章名、理由、删除者、时间。"""

    __tablename__ = 'public_deletion'

    id = db.Column(db.Integer, primary_key=True)
    target_type = db.Column(db.String(24), nullable=False, default='page')
    title = db.Column(db.String(180), nullable=False, default='')
    reason = db.Column(db.Text, nullable=False, default='')
    admin_id = db.Column(db.Integer, db.ForeignKey('user.id'), nullable=True)
    admin_name = db.Column(db.String(64), nullable=False, default='')
    created_at = db.Column(db.DateTime, nullable=False, default=datetime.utcnow, index=True)
