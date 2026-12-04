"""匿名意见。

这个表刻意不包含任何可以关联到提交者的字段：
没有 user_id、没有 IP、没有 User-Agent、没有设备指纹。
提交接口也不会读取登录态或请求头，只保存正文、分类和收件编号。
"""

from datetime import datetime
import secrets

from app import db


def new_receipt():
    return secrets.token_hex(4).upper()


def today_start():
    """只保留日期，避免通过精确提交时刻反推是谁提交的。"""
    now = datetime.utcnow()
    return datetime(now.year, now.month, now.day)


class FeedbackNote(db.Model):
    __tablename__ = 'feedback_note'

    id = db.Column(db.Integer, primary_key=True)
    receipt = db.Column(db.String(12), unique=True, nullable=False, index=True, default=new_receipt)
    content = db.Column(db.Text, nullable=False)
    category = db.Column(db.String(16), nullable=False, default='suggestion', index=True)
    status = db.Column(db.String(12), nullable=False, default='new', index=True)
    created_at = db.Column(db.DateTime, nullable=False, default=today_start, index=True)
    handled_at = db.Column(db.DateTime)
    handled_by_id = db.Column(db.Integer, nullable=True)
