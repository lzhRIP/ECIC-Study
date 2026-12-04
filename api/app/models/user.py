from datetime import datetime

from app import db
from werkzeug.security import generate_password_hash, check_password_hash
import uuid

# 密码统一使用 pbkdf2（旧账号已有的其他哈希仍可正常校验）。
PASSWORD_HASH_METHOD = 'pbkdf2:sha256'


class User(db.Model):
    id = db.Column(db.Integer, primary_key=True)
    uid = db.Column(db.String(36), unique=True, default=lambda: str(uuid.uuid4()))
    username = db.Column(db.String(64), unique=True, nullable=False)
    email = db.Column(db.String(120), unique=True, nullable=False)
    password_hash = db.Column(db.String(255), nullable=False)
    role = db.Column(db.String(20), nullable=False, default="student")
    nickname = db.Column(db.String(64))
    real_name = db.Column(db.String(64))
    class_name = db.Column(db.String(64))
    student_id = db.Column(db.String(20))
    description = db.Column(db.Text)
    avatar_url = db.Column(db.String(256))
    grade = db.Column(db.String(8))
    club_name = db.Column(db.String(64), nullable=False, default="")
    created_at = db.Column(db.DateTime)
    last_active_at = db.Column(db.DateTime)

    def set_password(self, password):
        self.password_hash = generate_password_hash(
            password, method=PASSWORD_HASH_METHOD,
        )

    def check_password(self, password):
        return check_password_hash(self.password_hash, password)

    @property
    def is_admin(self):
        return self.role == 'admin'

    @property
    def is_guest(self):
        return self.role == 'guest'
