import os
import re

from flask import Flask, jsonify, request
from flask_cors import CORS
from flask_jwt_extended import JWTManager
from flask_migrate import Migrate
from flask_sqlalchemy import SQLAlchemy
from werkzeug.middleware.proxy_fix import ProxyFix

from config import Config

db = SQLAlchemy()
jwt = JWTManager()
migrate = Migrate()


def create_app():
    app = Flask(__name__)
    app.config.from_object(Config)
    app.json.ensure_ascii = False

    app.wsgi_app = ProxyFix(
        app.wsgi_app,
        x_for=1,
        x_proto=1,
        x_host=1,
        x_port=1,
        x_prefix=0,
    )

    app.config.setdefault(
        'HUB_UPLOAD_FOLDER',
        os.path.join(app.instance_path, 'hub_uploads'),
    )
    os.makedirs(app.config['HUB_UPLOAD_FOLDER'], exist_ok=True)

    db.init_app(app)
    jwt.init_app(app)
    migrate.init_app(app, db)

    # 启动时自动同步表结构与默认设置（幂等）；预置敏感词库只注入一次。
    # 必须先导入全部模型再建表，否则新库缺表、ensure_schema 会读不到 site_setting 而启动失败。
    with app.app_context():
        from app import models as _models  # noqa: F401  注册所有模型
        from app.schema import ensure_schema

        db.create_all()
        try:
            ensure_schema()
        except Exception:  # 补列失败不应阻止站点启动
            app.logger.exception('数据库结构同步失败，已跳过（站点继续启动）')

    origins = app.config.get('CORS_ORIGINS') or []
    if origins:
        CORS(
            app,
            resources={r'/api/*': {'origins': origins, 'supports_credentials': True}},
        )

    from app.routes import (
        admin,
        admin_api,
        auth,
        console,
        feedback,
        forum,
        health,
        hub,
        moderation,
        schedule,
        search,
        user,
    )

    app.register_blueprint(auth.bp)
    app.register_blueprint(user.bp)
    app.register_blueprint(schedule.bp)
    app.register_blueprint(hub.bp)
    app.register_blueprint(forum.bp)
    app.register_blueprint(feedback.bp)
    app.register_blueprint(health.bp)
    app.register_blueprint(admin.bp)
    app.register_blueprint(admin_api.bp)
    app.register_blueprint(moderation.bp)
    app.register_blueprint(console.bp)
    app.register_blueprint(search.bp)

    from app.services.moderation import register_cli

    register_cli(app)

    @app.before_request
    def api_access_gate():
        """API 访问闸门：访客可浏览，写操作要求正式账号。

        - 登录/会话/登出/访客建号/健康检查保持公开；
        - GET/HEAD 一律放行（访客可看资料、帖子、课程表）；
        - 其余写操作要求已登录且非访客身份，具体拦截由各路由的 write_guard 负责；
        - 同时兼做在线状态刷新（正式账号有操作即算在线）。
        """
        if request.method == 'OPTIONS':
            return None
        path = request.path
        if not path.startswith('/api/'):
            return None
        public_paths = {
            '/api/auth/session',
            '/api/auth/login',
            '/api/auth/logout',
            '/api/auth/guest',
            '/api/health/status',
        }
        if path in public_paths or path.startswith('/api/health/'):
            return None
        # 意见共享箱本身就是匿名入口，访客也能提交
        if path == '/api/feedback' and request.method == 'POST':
            return None
        # 访客升级为正式 ID 的入口，本身就是给访客用的
        if path == '/api/auth/claim':
            return None
        # 点赞、收藏不是发布内容，访客也该能点
        if request.method == 'POST' and re.fullmatch(r'/api/hub/items/\d+/reactions', path):
            return None

        from app.services.access import current_user, touch_active

        try:
            user = current_user()
        except Exception:
            return None

        # 浏览类请求：游客放行，正式账号顺带记为在线
        if request.method in ('GET', 'HEAD'):
            if user and user.role != 'guest':
                touch_active(user)
            return None

        if not user:
            return jsonify({'msg': '请先登录'}), 401
        if user.role == 'guest':
            return jsonify({
                'msg': '先设置一个自己的 ID 就能发布内容，不需要审核。',
                'code': 'guest_write',
            }), 403
        touch_active(user)
        return None

    @app.after_request
    def no_store_api(response):
        """API 响应禁止浏览器缓存，避免登录状态被旧缓存污染。"""
        if request.path.startswith('/api/'):
            response.headers['Cache-Control'] = 'no-store, must-revalidate'
        return response

    from app.models.token_blocklist import TokenBlocklist

    @jwt.token_in_blocklist_loader
    def check_if_token_revoked(jwt_header, jwt_payload):
        jti = jwt_payload['jti']
        token = db.session.query(TokenBlocklist.id).filter_by(jti=jti).scalar()
        return token is not None

    @app.after_request
    def add_security_headers(response):
        response.headers.setdefault('X-Content-Type-Options', 'nosniff')
        response.headers.setdefault('Referrer-Policy', 'strict-origin-when-cross-origin')
        # 附件预览用同源 iframe 打开，不能用 DENY，否则 PDF/图片预览会被浏览器拦掉
        response.headers.setdefault('X-Frame-Options', 'SAMEORIGIN')
        response.headers.setdefault('Permissions-Policy', 'camera=(), microphone=(), geolocation=()')
        return response

    return app
