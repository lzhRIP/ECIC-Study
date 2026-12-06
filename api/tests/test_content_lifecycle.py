import sys
import unittest
from datetime import date
from io import BytesIO
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch

from flask_jwt_extended import create_access_token
from sqlalchemy.exc import IntegrityError
from werkzeug.datastructures import FileStorage

# The app uses top-level imports from api/, including when run locally.
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app import create_app, db
from app.models.ai_usage import AIUsageDaily
from app.models.forum import ForumComment, ForumPost
from app.models.hub import CommentAttachment, ContentAttachment, ContentComment, ContentItem
from app.models.moderation import Ban, DeletionRecord, EditRequest, Report, UserWarning
from app.models.schedule_event import ScheduleEvent
from app.models.user import User
from config import Config


class ContentLifecycleTests(unittest.TestCase):
    def setUp(self):
        self.upload_dir = Path(self.enterContext(TemporaryDirectory()))
        with patch.multiple(
            Config,
            SQLALCHEMY_DATABASE_URI='sqlite://',
            ADMIN_PASSWORD='',
            HUB_UPLOAD_FOLDER=str(self.upload_dir),
            OSS_BUCKET='',
            JWT_SECRET_KEY='test-only-jwt-signing-key-for-content-lifecycle',
        ):
            self.app = create_app()
        self.app.config.update(TESTING=True, PROPAGATE_EXCEPTIONS=True)
        self.enterContext(self.app.app_context())
        self.addCleanup(db.engine.dispose)
        self.addCleanup(db.session.remove)
        self.client = self.app.test_client()
        self.author = self.create_user('author')
        self.admin = self.create_user('admin', role='admin')

    def create_user(self, username, role='student'):
        user = User(
            username=username,
            email=f'{username}@example.test',
            password_hash='unused-in-these-tests',
            role=role,
        )
        db.session.add(user)
        db.session.commit()
        return user

    def sign_in(self, user):
        token = create_access_token(identity=str(user.id))
        self.client.set_cookie('access_token_cookie', token)

    def create_page(self, author):
        page = ContentItem(module='course', title='Learning notes', author=author)
        db.session.add(page)
        db.session.flush()
        return page

    def create_comment(self, page, author):
        comment = ContentComment(content=page, author=author, body='A comment')
        db.session.add(comment)
        db.session.flush()
        return comment

    def add_attachment(self, parent, filename):
        path = self.upload_dir / filename
        path.write_bytes(b'notes')
        if isinstance(parent, ContentItem):
            attachment = ContentAttachment(content=parent)
        else:
            attachment = CommentAttachment(comment=parent)
        attachment.original_name = filename
        attachment.stored_name = f'local:{filename}'
        db.session.add(attachment)
        return path

    def upload(self, filename, data=b'notes'):
        upload = FileStorage(stream=BytesIO(data), filename=filename)
        self.addCleanup(upload.close)
        return upload

    def test_page_deletion_removes_edit_requests_and_all_attachments(self):
        # Without SQLite's optional FK cascades, the service must remove requests.
        page = self.create_page(self.author)
        comment = self.create_comment(page, self.admin)
        edit_request = EditRequest(page_id=page.id, requester=self.admin)
        page_file = self.add_attachment(page, 'page.txt')
        comment_file = self.add_attachment(comment, 'comment.txt')
        db.session.add(edit_request)
        db.session.commit()
        page_id = page.id
        self.sign_in(self.author)

        response = self.client.delete(f'/api/hub/items/{page_id}')

        self.assertEqual(response.status_code, 200)
        self.assertIsNone(db.session.get(ContentItem, page_id))
        self.assertEqual(EditRequest.query.filter_by(page_id=page_id).count(), 0)
        self.assertEqual(ContentComment.query.count(), 0)
        self.assertEqual(ContentAttachment.query.count(), 0)
        self.assertEqual(CommentAttachment.query.count(), 0)
        self.assertFalse(page_file.exists())
        self.assertFalse(comment_file.exists())

    def test_failed_page_deletion_preserves_files_and_rolls_back_audit(self):
        from app.services.content_lifecycle import delete_page
        page = self.create_page(self.author)
        page_file = self.add_attachment(page, 'page.txt')
        db.session.add(EditRequest(page_id=page.id, requester=self.admin))
        db.session.commit()
        with db.engine.begin() as connection:
            connection.exec_driver_sql("""
                CREATE TRIGGER reject_page_deletion BEFORE DELETE ON hub_content
                BEGIN SELECT RAISE(ABORT, 'test deletion failure'); END
            """)

        with self.assertRaises(IntegrityError):
            delete_page(page, self.admin, 'Duplicate page')

        self.assertEqual(ContentItem.query.count(), 1)
        self.assertEqual(EditRequest.query.count(), 1)
        self.assertEqual(ContentAttachment.query.count(), 1)
        self.assertEqual(DeletionRecord.query.count(), 0)
        self.assertEqual(page_file.read_bytes(), b'notes')

    def test_failed_page_upload_rolls_back_row_and_removes_written_file(self):
        from app.services.content_lifecycle import store_page_uploads
        page = self.create_page(self.author)
        db.session.commit()
        with db.engine.begin() as connection:
            connection.exec_driver_sql("""
                CREATE TRIGGER reject_page_attachment BEFORE INSERT ON hub_attachment
                BEGIN SELECT RAISE(ABORT, 'test upload failure'); END
            """)

        with self.assertRaises(IntegrityError):
            store_page_uploads(page, [self.upload('notes.txt')])

        self.assertEqual(ContentAttachment.query.count(), 0)
        self.assertEqual(list(self.upload_dir.iterdir()), [])

    def test_individual_attachment_deletions_remove_files_and_preserve_parents(self):
        page = self.create_page(self.author)
        comment = self.create_comment(page, self.author)
        page_file = self.add_attachment(page, 'page.txt')
        comment_file = self.add_attachment(comment, 'comment.txt')
        db.session.commit()
        self.sign_in(self.author)

        page_attachment_id = ContentAttachment.query.one().id
        response = self.client.delete(f'/api/hub/attachments/{page_attachment_id}')
        self.assertEqual(response.status_code, 200)
        self.assertEqual(ContentAttachment.query.count(), 0)
        self.assertFalse(page_file.exists())
        self.assertTrue(comment_file.exists())

        comment_attachment_id = CommentAttachment.query.one().id
        response = self.client.delete(f'/api/hub/comment-attachments/{comment_attachment_id}')
        self.assertEqual(response.status_code, 200)
        self.assertEqual(CommentAttachment.query.count(), 0)
        self.assertFalse(comment_file.exists())
        self.assertEqual(ContentItem.query.count(), 1)
        self.assertEqual(ContentComment.query.count(), 1)

    def test_admin_hub_comment_deletion_requires_reason_and_records_it(self):
        page = self.create_page(self.admin)
        comment = self.create_comment(page, self.author)
        comment_file = self.add_attachment(comment, 'comment.txt')
        db.session.commit()
        comment_id = comment.id
        self.sign_in(self.admin)
        endpoint = f'/api/hub/comments/{comment_id}'

        denied = self.client.delete(endpoint, json={'reason': '   '})

        self.assertEqual(denied.status_code, 400)
        self.assertIsNotNone(db.session.get(ContentComment, comment_id))
        self.assertTrue(comment_file.exists())
        self.assertEqual(DeletionRecord.query.count(), 0)

        response = self.client.delete(endpoint, json={'reason': '  Duplicate comment  '})

        self.assertEqual(response.status_code, 200)
        self.assertIsNone(db.session.get(ContentComment, comment_id))
        self.assertFalse(comment_file.exists())
        record = DeletionRecord.query.one()
        self.assertEqual(record.target_type, 'hub_comment')
        self.assertEqual(record.admin_id, self.admin.id)
        self.assertEqual(record.reason, 'Duplicate comment')
        self.assertIn('A comment', record.title)

    def test_author_hub_comment_deletion_does_not_require_reason_or_record(self):
        page = self.create_page(self.admin)
        comment = self.create_comment(page, self.author)
        db.session.commit()
        comment_id = comment.id
        self.sign_in(self.author)

        response = self.client.delete(f'/api/hub/comments/{comment_id}')

        self.assertEqual(response.status_code, 200)
        self.assertIsNone(db.session.get(ContentComment, comment_id))
        self.assertEqual(DeletionRecord.query.count(), 0)

    def test_legacy_comment_deletion_uses_fallback_and_admin_api_requires_reason(self):
        page = self.create_page(self.admin)
        comment = self.create_comment(page, self.author)
        db.session.commit()
        comment_id = comment.id
        self.sign_in(self.admin)

        denied = self.client.delete(f'/api/admin/hub-comments/{comment_id}')
        self.assertEqual(denied.status_code, 400)
        self.assertEqual(DeletionRecord.query.count(), 0)

        response = self.client.delete(f'/api/admin/comments/{comment_id}')
        self.assertEqual(response.status_code, 200)
        self.assertIsNone(db.session.get(ContentComment, comment_id))
        record = DeletionRecord.query.one()
        self.assertEqual(record.target_type, 'hub_comment')
        self.assertTrue(record.reason)

    def test_forum_post_deletion_by_admin_requires_reason_and_keeps_response_shape(self):
        post = ForumPost(author=self.author, title='A forum post')
        db.session.add(post)
        db.session.commit()
        endpoint = f'/api/forum/posts/{post.id}'
        self.sign_in(self.admin)

        denied = self.client.delete(endpoint)
        self.assertEqual(denied.status_code, 400)
        self.assertIn('error', denied.get_json())
        self.assertEqual(DeletionRecord.query.count(), 0)

        response = self.client.delete(endpoint, json={'reason': 'Duplicate post'})
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.get_json(), {'ok': True})
        self.assertEqual(ForumPost.query.count(), 0)
        record = DeletionRecord.query.one()
        self.assertEqual((record.target_type, record.reason), ('forum_post', 'Duplicate post'))

    def test_admin_forum_comment_route_requires_reason_for_admin_own_comment(self):
        post = ForumPost(author=self.author, title='A forum post')
        comment = ForumComment(post=post, author=self.admin, body='A moderator comment')
        db.session.add_all([post, comment])
        db.session.commit()
        endpoint = f'/api/admin/forum/comments/{comment.id}'
        self.sign_in(self.admin)

        denied = self.client.delete(endpoint)
        self.assertEqual(denied.status_code, 400)
        self.assertIn('msg', denied.get_json())
        self.assertEqual(DeletionRecord.query.count(), 0)

        response = self.client.delete(endpoint, json={'reason': 'Duplicate comment'})
        self.assertEqual(response.status_code, 200)
        self.assertEqual(ForumComment.query.count(), 0)
        self.assertEqual(ForumPost.query.count(), 1)
        record = DeletionRecord.query.one()
        self.assertEqual((record.target_type, record.reason), ('forum_comment', 'Duplicate comment'))

    def test_purge_removes_owned_content_and_storage_with_foreign_keys_on(self):
        # Enable the pragma before starting the ORM transaction for this test.
        with db.engine.connect() as connection:
            connection.exec_driver_sql('PRAGMA foreign_keys=ON')
        self.assertEqual(db.session.connection().exec_driver_sql('PRAGMA foreign_keys').scalar(), 1)
        owned_page = self.create_page(self.author)
        retained_page = self.create_page(self.admin)
        comment_on_owned_page = self.create_comment(owned_page, self.admin)
        comment_on_retained_page = self.create_comment(retained_page, self.author)
        page_file = self.add_attachment(owned_page, 'page.txt')
        nested_file = self.add_attachment(comment_on_owned_page, 'nested.txt')
        separate_file = self.add_attachment(comment_on_retained_page, 'separate.txt')
        retained_file = self.add_attachment(retained_page, 'retained.txt')
        post = ForumPost(author=self.author, title='A forum post')
        forum_comment = ForumComment(post=post, author=self.admin, body='A forum reply')
        schedule = ScheduleEvent(
            created_by_id=self.author.id, title='Study session', start_date=date(2026, 1, 1),
        )
        usage = AIUsageDaily(user=self.author, request_count=1)
        other_user = self.create_user('other')
        warning_received = UserWarning(user_id=self.author.id, reason='Warning', issued_by_id=self.admin.id)
        warning_issued = UserWarning(user_id=other_user.id, reason='Issued by former mod', issued_by_id=self.author.id)
        db.session.add_all([post, forum_comment, schedule, usage, warning_received, warning_issued])
        db.session.commit()
        target_id, retained_id, surviving_warning_id = self.author.id, retained_page.id, warning_issued.id

        # Import here so HTTP regression tests can also run against the old routes.
        from app.services.content_lifecycle import purge_user
        purge_user(self.author)

        self.assertIsNone(db.session.get(User, target_id))
        self.assertIsNotNone(db.session.get(ContentItem, retained_id))
        self.assertEqual(ContentItem.query.count(), 1)
        self.assertEqual(ContentAttachment.query.count(), 1)
        self.assertEqual(UserWarning.query.filter_by(user_id=target_id).count(), 0)
        surviving_warning = db.session.get(UserWarning, surviving_warning_id)
        self.assertIsNotNone(surviving_warning)
        self.assertIsNone(surviving_warning.issued_by_id)
        for model in (
            ContentComment, CommentAttachment, ForumPost, ForumComment, ScheduleEvent, AIUsageDaily,
        ):
            with self.subTest(model=model.__name__):
                self.assertEqual(model.query.count(), 0)
        for path in (page_file, nested_file, separate_file):
            self.assertFalse(path.exists())
        self.assertTrue(retained_file.exists())

    def test_page_upload_accepts_allowed_extension_and_skips_invalid_files(self):
        from app.services.content_lifecycle import store_page_uploads
        page = self.create_page(self.author)
        db.session.commit()

        attachments = store_page_uploads(page, [
            self.upload('notes.TXT'), self.upload('page.html'), self.upload('empty.pdf', b''),
        ])

        self.assertEqual([item.original_name for item in attachments], ['notes.TXT'])
        self.assertEqual(ContentAttachment.query.count(), 1)
        stored, = self.upload_dir.iterdir()
        self.assertEqual(stored.read_bytes(), b'notes')

    def test_page_upload_rejects_batch_without_valid_files(self):
        from app.services.content_lifecycle import LifecycleError, store_page_uploads
        page = self.create_page(self.author)
        db.session.commit()

        with self.assertRaises(LifecycleError) as error:
            store_page_uploads(page, [self.upload('page.html'), self.upload('empty.pdf', b'')])

        self.assertEqual(error.exception.status_code, 400)
        self.assertEqual(ContentAttachment.query.count(), 0)
        self.assertEqual(list(self.upload_dir.iterdir()), [])

    def test_comment_upload_enforces_five_attachment_limit_across_requests(self):
        from app.services.content_lifecycle import LifecycleError, store_comment_uploads
        page = self.create_page(self.author)
        comment = self.create_comment(page, self.author)
        db.session.commit()

        first = store_comment_uploads(comment, [self.upload(f'{i}.txt') for i in range(4)])
        remaining = store_comment_uploads(comment, [self.upload('four.txt'), self.upload('five.txt')])
        with self.assertRaises(LifecycleError) as error:
            store_comment_uploads(comment, [self.upload('over-limit.txt')])

        self.assertEqual(error.exception.status_code, 400)
        self.assertEqual(len(first), 4)
        self.assertEqual([item.original_name for item in remaining], ['four.txt'])
        self.assertEqual(CommentAttachment.query.count(), 5)
        self.assertEqual(len(list(self.upload_dir.iterdir())), 5)

    def test_assessment_report_rejects_warn_and_bans_without_fake_deletion_record(self):
        report = Report(
            reporter_id=None,
            target_type='forum_post',
            target_id=0,
            target_author_id=self.author.id,
            target_title=f'{self.author.username} 的封禁评估',
            reason='警告累计 3 次：请审核是否封禁',
            evidence='[2026-12-05] reason',
        )
        db.session.add(report)
        db.session.commit()

        self.sign_in(self.admin)
        warn_resp = self.client.post(f'/api/admin/reports/{report.id}/warn', json={})
        self.assertEqual(warn_resp.status_code, 400)
        self.assertEqual(UserWarning.query.count(), 0)
        self.assertEqual(DeletionRecord.query.count(), 0)

        ban_resp = self.client.post(f'/api/admin/reports/{report.id}/ban', json={'days': 3, 'reason': '多次违规'})
        self.assertEqual(ban_resp.status_code, 200)
        self.assertNotIn('已删除', ban_resp.get_json()['msg'])
        self.assertEqual(Ban.query.filter_by(user_id=self.author.id).count(), 1)
        self.assertEqual(DeletionRecord.query.count(), 0)

    def test_hide_report_target_skips_already_hidden_content(self):
        reporter = self.create_user('reporter')
        post = ForumPost(author=self.author, title='Hidden post', is_hidden=True)
        db.session.add(post)
        db.session.flush()
        report = Report(
            reporter_id=reporter.id,
            target_type='forum_post',
            target_id=post.id,
            target_author_id=self.author.id,
            target_title=post.title,
            reason='违规内容',
        )
        db.session.add(report)
        db.session.commit()

        from app.services.moderation import hide_report_target
        hidden_title = hide_report_target(report, self.admin, '再次隐藏')
        db.session.commit()

        self.assertEqual(hidden_title, '')
        self.assertEqual(DeletionRecord.query.count(), 0)


if __name__ == '__main__':
    unittest.main()
