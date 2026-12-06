import json
import sys
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch

from flask_jwt_extended import create_access_token

# The app uses top-level imports from api/, including when run locally.
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app import create_app, db
from app.models.forum import ForumOption, ForumPost, ForumRating, ForumVote
from app.models.hub import (
    CommentAttachment, ContentAttachment, ContentComment, ContentItem, ContentReaction,
)
from app.models.user import User
from config import Config


DOWNLOAD_CASES = (
    ('published', 'course', {'anonymous', 'student', 'author', 'admin', 'guest'}),
    ('pending', 'course', {'author', 'admin'}),
    ('rejected', 'course', {'author', 'admin'}),
    ('hidden', 'course', {'admin'}),
    ('published', 'unknown', set()),
)


class ContentQueryTests(unittest.TestCase):
    def setUp(self):
        self.upload_dir = Path(self.enterContext(TemporaryDirectory()))
        with patch.multiple(
            Config,
            SQLALCHEMY_DATABASE_URI='sqlite://',
            ADMIN_PASSWORD='',
            HUB_UPLOAD_FOLDER=str(self.upload_dir),
            OSS_BUCKET='',
            USE_X_ACCEL_REDIRECT=False,
            JWT_SECRET_KEY='test-only-jwt-signing-key-for-content-query',
        ):
            app = create_app()
        app.config.update(TESTING=True)
        self.enterContext(app.app_context())
        self.addCleanup(db.engine.dispose)
        self.addCleanup(db.session.remove)
        self.author = self.create_user('author')
        self.student = self.create_user('student')
        self.admin = self.create_user('admin', role='admin')
        guest = self.create_user('guest', role='guest')
        db.session.commit()
        self.clients = {'anonymous': app.test_client()}
        for user in (self.author, self.student, self.admin, guest):
            client = app.test_client()
            client.set_cookie('access_token_cookie', create_access_token(identity=str(user.id)))
            self.clients[user.username] = client

    def create_user(self, username, role='student', **fields):
        user = User(
            username=username,
            email=f'{username}@example.test',
            password_hash='unused-in-these-tests',
            role=role,
            **fields,
        )
        db.session.add(user)
        return user

    def create_page(self, module='course', title='Notes', **fields):
        page = ContentItem(author=self.author, module=module, title=title, **fields)
        db.session.add(page)
        return page

    def add_attachment(self, attachment, filename):
        (self.upload_dir / filename).write_bytes(b'notes')
        attachment.original_name = filename
        attachment.stored_name = f'local:{filename}'
        db.session.add(attachment)
        db.session.commit()
        return attachment.id

    def assert_download(self, role, endpoint, allowed):
        with self.clients[role].get(endpoint) as response:
            self.assertEqual(response.status_code, 200 if allowed else 404)
            if allowed:
                self.assertEqual(response.get_data(), b'notes')
            else:
                self.assertEqual(response.get_json(), {'msg': '附件不存在'})

    def test_page_attachment_visibility(self):
        for status, module, allowed_roles in DOWNLOAD_CASES:
            page = self.create_page(status=status, module=module)
            attachment_id = self.add_attachment(ContentAttachment(content=page), f'{status}-{module}.txt')
            for role in self.clients:
                with self.subTest(status=status, module=module, role=role):
                    self.assert_download(role, f'/api/hub/attachments/{attachment_id}', role in allowed_roles)

    def test_comment_attachment_requires_visible_comment_and_page(self):
        for status, module, allowed_roles in DOWNLOAD_CASES:
            page = self.create_page(status=status, module=module)
            for hidden in (False, True):
                # The comment author and page author are different people.
                comment = ContentComment(content=page, author=self.student, body='Reply', is_hidden=hidden)
                attachment_id = self.add_attachment(
                    CommentAttachment(comment=comment), f'{status}-{module}-{hidden}.txt',
                )
                visible_roles = allowed_roles & {'admin'} if hidden else allowed_roles
                for role in self.clients:
                    with self.subTest(status=status, module=module, hidden=hidden, role=role):
                        self.assert_download(
                            role, f'/api/hub/comment-attachments/{attachment_id}', role in visible_roles,
                        )

    def test_attachment_download_requires_existing_ancestors(self):
        orphan_comment = ContentComment(content_id=999, author=self.student, body='Reply')
        cases = (
            ('attachments', ContentAttachment(content_id=999)),
            ('comment-attachments', CommentAttachment(comment_id=999)),
            ('comment-attachments', CommentAttachment(comment=orphan_comment)),
        )
        for index, (prefix, attachment) in enumerate(cases):
            with self.subTest(prefix=prefix, case=index):
                attachment_id = self.add_attachment(attachment, f'orphan-{index}.txt')
                self.assert_download('admin', f'/api/hub/{prefix}/{attachment_id}?preview=1', False)

    def test_only_published_pages_in_known_modules_can_receive_reactions(self):
        for status, module, _ in DOWNLOAD_CASES:
            page = self.create_page(status=status, module=module)
            db.session.commit()
            allowed = status == 'published' and module == 'course'
            roles = ('author', 'student', 'guest', 'admin')
            for role in roles:
                for reaction, flag in (('like', 'liked'), ('favorite', 'favorited')):
                    with self.subTest(status=status, module=module, role=role, reaction=reaction):
                        response = self.clients[role].post(
                            f'/api/hub/items/{page.id}/reactions', json={'reaction_type': reaction},
                        )
                        self.assertEqual(response.status_code, 200 if allowed else 404)
                        if allowed:
                            self.assertIs(response.get_json()[flag], True)
                        else:
                            self.assertEqual(response.get_json(), {'msg': '内容不存在'})
            with self.subTest(status=status, module=module):
                self.assertEqual(
                    ContentReaction.query.filter_by(content_id=page.id).count(),
                    2 * len(roles) if allowed else 0,
                )

    def test_hidden_poll_and_rating_interactions_require_admin(self):
        poll = ForumPost(author=self.student, title='Poll', kind='poll', is_hidden=True)
        option = ForumOption(post=poll, label='Yes')
        rating_post = ForumPost(author=self.student, title='Rating', kind='rating', is_hidden=True)
        db.session.add_all([poll, option, rating_post])
        db.session.flush()
        db.session.add(ForumRating(post_id=rating_post.id, rater_id=self.student.id, score=2))
        db.session.commit()

        vote_url = f'/api/forum/posts/{poll.id}/vote'
        rate_url = f'/api/forum/posts/{rating_post.id}/rate'
        for method, url, body in (
            ('POST', vote_url, {'option_id': option.id}),
            ('POST', rate_url, {'score': 4}),
            ('DELETE', rate_url, None),
        ):
            with self.subTest(method=method, url=url):
                response = self.clients['student'].open(url, method=method, json=body)
                self.assertEqual(response.status_code, 404)
                self.assertEqual(response.get_json(), {'error': '内容不存在。'})
                response = self.clients['admin'].open(url, method=method, json=body)
                self.assertEqual(response.status_code, 200)
                self.assertIn('post', response.get_json())
                if method == 'POST' and url == rate_url:
                    self.assertEqual(ForumRating.query.filter_by(rater_id=self.admin.id).one().score, 4)

        self.assertEqual(ForumVote.query.one().voter_id, self.admin.id)
        student_rating = ForumRating.query.one()
        self.assertEqual((student_rating.rater_id, student_rating.score), (self.student.id, 2))

    def test_search_treats_like_metacharacters_as_literal_text(self):
        other_page = self.create_page(title='Study X notes')
        db.session.add_all([
            ContentComment(content=other_page, author=self.author, body='Reply'),
            ForumPost(author=self.author, title='Study X notes'),
        ])
        for keyword in ('%', '_', '\\'):
            title = f'Study {keyword} notes'
            page = self.create_page(title=title)
            comment = ContentComment(content=page, author=self.author, body='Reply')
            post = ForumPost(author=self.author, title=title)
            user = self.create_user(f'learner{ord(keyword)}', description=title)
            db.session.add_all([comment, post])
            db.session.commit()

            for role, url, key, expected in (
                ('anonymous', '/api/search', 'items', page),
                ('anonymous', '/api/search', 'posts', post),
                ('anonymous', '/api/hub/items', 'items', page),
                ('anonymous', '/api/forum/posts', 'posts', post),
                ('admin', '/api/admin/pages', 'pages', page),
                ('admin', '/api/admin/comments', 'comments', comment),
                ('admin', '/api/admin/users', 'users', user),
            ):
                with self.subTest(keyword=keyword, url=url, key=key):
                    response = self.clients[role].get(url, query_string={'q': keyword})
                    self.assertEqual(response.status_code, 200)
                    self.assertEqual([row['id'] for row in response.get_json()[key]], [expected.id])

    def test_tag_filter_matches_literal_complete_json_tags(self):
        for tag in ('unit%', 'unit_', 'unit\\'):
            with self.subTest(tag=tag):
                page = self.create_page(tags=json.dumps([tag, 'notes']))
                self.create_page(tags=json.dumps(['unitX', f'{tag} extra']))
                db.session.commit()

                response = self.clients['anonymous'].get('/api/hub/items', query_string={'tag': tag})
                self.assertEqual(response.status_code, 200)
                self.assertEqual([row['id'] for row in response.get_json()['items']], [page.id])


if __name__ == '__main__':
    unittest.main()
