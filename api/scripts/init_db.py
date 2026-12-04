#!/usr/bin/env python3
import os
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from app import create_app, db
from app.schema import ensure_schema
from app.models.user import User


def ensure_admin(app):
    username = (os.environ.get('ADMIN_USERNAME') or 'admin').strip()
    email = (os.environ.get('ADMIN_EMAIL') or 'admin@ecic.local').strip()
    password = os.environ.get('ADMIN_PASSWORD') or ''

    user = User.query.filter_by(username=username).first()
    if user:
        if user.role != 'admin':
            user.role = 'admin'
            db.session.commit()
            print(f'已提升现有用户为管理员: {username}')
        else:
            print(f'管理员已存在，保留现有密码: {username}')
        return user

    if not password:
        print('ADMIN_PASSWORD 为空，跳过管理员创建')
        return None

    user = User(
        username=username,
        email=email,
        role='admin',
        nickname='管理员',
        real_name='管理员',
        description='',
    )
    user.set_password(password)
    db.session.add(user)
    db.session.commit()
    print(f'已创建管理员: {username}')
    return user


def main():
    app = create_app()
    with app.app_context():
        db.create_all()
        ensure_schema()
        ensure_admin(app)
        print('数据库初始化完成')


if __name__ == '__main__':
    main()
