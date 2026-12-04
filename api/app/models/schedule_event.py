from datetime import datetime
import uuid

from app import db


class ScheduleEvent(db.Model):
    """时间规划图上的一条安排。

    scope 决定可见范围：
    - public   所有年级都可见的 ECIC 公共活动（仅管理员可建）
    - grade    只对某个年级可见的课表/年级事项（仅管理员可建）
    - club     社团活动，所有年级可见（社团成员或管理员可建）
    - personal 仅创建者本人可见（任何访问者都可建）
    """

    __tablename__ = 'schedule_event'

    id = db.Column(db.Integer, primary_key=True)
    uid = db.Column(db.String(36), unique=True, nullable=False, default=lambda: str(uuid.uuid4()))
    title = db.Column(db.String(160), nullable=False)
    description = db.Column(db.Text, nullable=False, default='')
    category = db.Column(db.String(16), nullable=False, default='activity', index=True)
    scope = db.Column(db.String(16), nullable=False, default='personal', index=True)
    grade = db.Column(db.String(8), index=True)
    club_name = db.Column(db.String(64), nullable=False, default='')
    start_date = db.Column(db.Date, nullable=False, index=True)
    end_date = db.Column(db.Date)
    start_time = db.Column(db.String(5), nullable=False, default='')
    end_time = db.Column(db.String(5), nullable=False, default='')
    created_by_id = db.Column(db.Integer, db.ForeignKey('user.id'), nullable=False, index=True)
    created_at = db.Column(db.DateTime, nullable=False, default=datetime.utcnow)
    updated_at = db.Column(
        db.DateTime,
        nullable=False,
        default=datetime.utcnow,
        onupdate=datetime.utcnow,
    )
