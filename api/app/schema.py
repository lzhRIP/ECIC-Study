from datetime import datetime

from sqlalchemy import func, inspect, text

from app import db
from app.models.user import User

COMMENT_COLUMNS = {
    'is_hidden': 'BOOLEAN NOT NULL DEFAULT FALSE',
    'hidden_at': 'TIMESTAMP',
    'hidden_by_id': 'INTEGER',
}

FORUM_COLUMNS = {
    'target_name': "VARCHAR(80) NOT NULL DEFAULT ''",
    'target_type': "VARCHAR(16) NOT NULL DEFAULT ''",
    'is_hidden': 'BOOLEAN NOT NULL DEFAULT FALSE',
    'hidden_at': 'TIMESTAMP',
    'hidden_by_id': 'INTEGER',
    'hidden_reason': "VARCHAR(255) NOT NULL DEFAULT ''",
}

FORUM_COMMENT_COLUMNS = {
    'is_hidden': 'BOOLEAN NOT NULL DEFAULT FALSE',
    'hidden_at': 'TIMESTAMP',
    'hidden_by_id': 'INTEGER',
    'hidden_reason': "VARCHAR(255) NOT NULL DEFAULT ''",
}

USER_COLUMNS = {
    'grade': 'VARCHAR(8)',
    'club_name': "VARCHAR(64) NOT NULL DEFAULT ''",
    'created_at': 'TIMESTAMP',
    'last_active_at': 'TIMESTAMP',
}

# 页面审批：历史页面全部视为已发布，新提交才进入 pending。
HUB_CONTENT_COLUMNS = {
    'status': "VARCHAR(16) NOT NULL DEFAULT 'published'",
    'review_note': "TEXT NOT NULL DEFAULT ''",
    'reviewed_by_id': 'INTEGER',
    'reviewed_at': 'TIMESTAMP',
    'reject_count': 'INTEGER NOT NULL DEFAULT 0',
    'last_reject_date': "VARCHAR(10) NOT NULL DEFAULT ''",
    'assigned_admin_id': 'INTEGER',
    'submitted_at': 'TIMESTAMP',
}

FEEDBACK_COLUMNS = {
    'handled_at': 'TIMESTAMP',
    'handled_by_id': 'INTEGER',
}


def _add_missing_columns(table_name, columns, inspector):
    if table_name not in inspector.get_table_names():
        return
    existing = {column['name'] for column in inspector.get_columns(table_name)}
    pending = [(name, ddl) for name, ddl in columns.items() if name not in existing]
    if not pending:
        return
    with db.engine.begin() as connection:
        for name, ddl in pending:
            connection.execute(text(f'ALTER TABLE "{table_name}" ADD COLUMN {name} {ddl}'))


def ensure_schema():
    inspector = inspect(db.engine)
    _add_missing_columns('hub_comment', COMMENT_COLUMNS, inspector)
    _add_missing_columns('forum_post', FORUM_COLUMNS, inspector)
    _add_missing_columns('forum_comment', FORUM_COMMENT_COLUMNS, inspector)
    _add_missing_columns('user', USER_COLUMNS, inspector)
    _add_missing_columns('hub_content', HUB_CONTENT_COLUMNS, inspector)
    _add_missing_columns('feedback_note', FEEDBACK_COLUMNS, inspector)

    from app.services.moderation import ensure_default_settings

    ensure_default_settings()


def has_admin() -> bool:
    return db.session.query(User.id).filter_by(role='admin').first() is not None


def ensure_admin(app, username=None, email=None, password=None):
    username = (username or app.config.get('ADMIN_USERNAME') or '').strip() or 'admin'
    email = (email or app.config.get('ADMIN_EMAIL') or '').strip() or 'admin@ecic.local'
    if password is None:
        password = app.config.get('ADMIN_PASSWORD') or ''
    if not password.strip():
        return None, 'skipped'

    user = User.query.filter(func.lower(User.username) == username.lower()).first()
    if user is not None:
        if user.role == 'admin':
            return user, 'exists'
        user.role = 'admin'
        db.session.commit()
        return user, 'promoted'

    user = User(
        username=username,
        email=email,
        role='admin',
        nickname='管理员',
        real_name='管理员',
        description='',
        created_at=datetime.utcnow(),
    )
    user.set_password(password)
    db.session.add(user)
    db.session.commit()
    return user, 'created'
