import os
import sys
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app import create_app, db
from app.models.user import User
from app.schema import ensure_admin, has_admin
from config import Config, _database_uri


class DatabaseUriTests(unittest.TestCase):
    def test_local_fallback(self):
        path = Path(__file__).resolve().parents[2] / 'data' / 'dev.db'
        with patch.dict(os.environ, {'DATABASE_URL': ' '}, clear=True):
            self.assertEqual(_database_uri(), f'sqlite:///{path.as_posix()}')

    def test_explicit_uri_takes_precedence_in_production(self):
        uri = 'postgresql+psycopg2://explicit@localhost/db'
        with patch.dict(os.environ, {'ECIC_PRODUCTION': '1', 'DATABASE_URL': uri}, clear=True):
            self.assertEqual(_database_uri(), uri)

    def test_db_variables_select_postgresql(self):
        with patch.dict(os.environ, {'DB_HOST': 'db.internal'}, clear=True):
            self.assertEqual(_database_uri(), 'postgresql+psycopg2://ecic:@db.internal:5432/ecic')

    def test_production_requires_db_password_without_explicit_uri(self):
        with patch.dict(os.environ, {'FLASK_ENV': 'production'}, clear=True):
            with self.assertRaisesRegex(RuntimeError, 'DB_PASSWORD must be set in production'):
                _database_uri()


class BootstrapAdminTests(unittest.TestCase):
    def setUp(self):
        self.temp_dir = Path(self.enterContext(TemporaryDirectory()))

    def create_test_app(self, password='', uri='sqlite://'):
        with patch.multiple(
            Config,
            SQLALCHEMY_DATABASE_URI=uri,
            HUB_UPLOAD_FOLDER=str(self.temp_dir / 'uploads'),
            ADMIN_USERNAME='admin',
            ADMIN_EMAIL='admin@ecic.local',
            ADMIN_PASSWORD=password,
        ):
            app = create_app()
        with app.app_context():
            self.addCleanup(db.engine.dispose)
        return app

    def create_student(self, username='admin'):
        user = User(username=username, email='student@example.test', role='student')
        user.set_password('student-password')
        db.session.add(user)
        db.session.commit()
        return user

    def test_empty_password_does_not_create_or_promote_on_startup(self):
        path = self.temp_dir / 'nested' / 'dev.db'
        uri = f'sqlite:///{path.as_posix()}'
        app = self.create_test_app(uri=uri)
        self.assertTrue(path.is_file())
        with app.app_context():
            self.assertFalse(has_admin())
            self.create_student()
        app = self.create_test_app(uri=uri)
        with app.app_context():
            self.assertFalse(has_admin())
            self.assertEqual(User.query.one().role, 'student')

    def test_startup_creates_admin_and_preserves_password_on_repeat(self):
        app = self.create_test_app(password='initial-password')
        with app.app_context():
            self.assertTrue(has_admin())
            admin = User.query.one()
            self.assertEqual((admin.username, admin.email), ('admin', 'admin@ecic.local'))
            self.assertTrue(admin.check_password('initial-password'))
            password_hash = admin.password_hash
            user, status = ensure_admin(app, username=' ADMIN ', password='replacement')
            self.assertEqual((user.id, status), (admin.id, 'exists'))
            self.assertEqual(user.password_hash, password_hash)

    def test_ensure_admin_promotes_case_insensitively_with_configured_password(self):
        app = self.create_test_app()
        with app.app_context():
            student = self.create_student('AdMiN')
            app.config['ADMIN_PASSWORD'] = 'configured-password'
            self.assertEqual(ensure_admin(app, password='   '), (None, 'skipped'))
            self.assertEqual(student.role, 'student')
            user, status = ensure_admin(app)
            self.assertEqual((user.id, status, user.role), (student.id, 'promoted', 'admin'))
            self.assertTrue(user.check_password('student-password'))

    def test_cli_creates_admin_with_options(self):
        app = self.create_test_app()
        result = app.test_cli_runner().invoke(args=[
            'ensure-admin', '--username', ' operator ', '--email', ' operator@example.test ',
            '--password', 'cli-password',
        ])
        self.assertEqual(result.exit_code, 0, result.output)
        self.assertIn('已创建', result.output)
        with app.app_context():
            user = User.query.one()
            self.assertEqual((user.username, user.email, user.role),
                             ('operator', 'operator@example.test', 'admin'))
            self.assertTrue(user.check_password('cli-password'))

    def test_cli_creates_admin_with_configured_password(self):
        app = self.create_test_app()
        app.config['ADMIN_PASSWORD'] = 'configured-password'
        result = app.test_cli_runner().invoke(args=['ensure-admin'])
        self.assertEqual(result.exit_code, 0, result.output)
        self.assertIn('已创建', result.output)
        with app.app_context():
            user = User.query.filter_by(role='admin').one()
            self.assertTrue(user.check_password('configured-password'))

    def test_cli_requires_password_and_removes_old_command(self):
        app = self.create_test_app()
        result = app.test_cli_runner().invoke(args=['ensure-admin'])
        self.assertNotEqual(result.exit_code, 0)
        self.assertIn('ADMIN_PASSWORD', result.output)
        self.assertIn('--password', result.output)
        self.assertNotIn('ensure-admins', app.cli.commands)
        self.assertIn('auto-moderate', app.cli.commands)
        with app.app_context():
            self.assertEqual(User.query.count(), 0)
