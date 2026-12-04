from datetime import date

from app import db


class AIUsageDaily(db.Model):
    __tablename__ = 'ai_usage_daily'
    __table_args__ = (
        db.UniqueConstraint('user_id', 'day', name='uq_ai_usage_user_day'),
    )

    id = db.Column(db.Integer, primary_key=True)
    user_id = db.Column(
        db.Integer, db.ForeignKey('user.id'), nullable=False, index=True,
    )
    day = db.Column(db.Date, nullable=False, default=date.today, index=True)
    request_count = db.Column(db.Integer, nullable=False, default=0)

    user = db.relationship(
        'User', backref=db.backref('ai_usage', lazy='dynamic'),
    )