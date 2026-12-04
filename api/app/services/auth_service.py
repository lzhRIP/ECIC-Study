from sqlalchemy import func, or_

from app.models.user import User
from app import db

class AuthService:
    @staticmethod
    def authenticate_user(username, password):
        key = str(username or '').strip()
        if not key:
            return None
        user = User.query.filter(
            or_(
                func.lower(User.username) == key.lower(),
                func.lower(User.email) == key.lower(),
            )
        ).first()
        if user and user.check_password(password):
            return user
        return None

    @staticmethod
    def register_user(username, email, password, role='student', nickname=None, real_name=None, class_name=None, student_id=None, description=None):
        if User.query.filter((User.username == username) | (User.email == email)).first():
            return False
        new_user = User(username=username, email=email, role=role, nickname=nickname, real_name=real_name, class_name=class_name, student_id=student_id, description=description)
        new_user.set_password(password)
        db.session.add(new_user)
        db.session.commit()
        return True
