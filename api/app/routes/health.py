from flask import Blueprint, current_app, jsonify
from sqlalchemy import text
from app import db

bp = Blueprint('health', __name__, url_prefix='/api/health')

@bp.route('/status', methods=['GET'])
def health_check():
    try:
        # 使用 text() 函数来包装 SQL 查询
        db.session.execute(text('SELECT 1'))
        db.session.commit()
        return jsonify({
            "status": "healthy",
            "database": "connected"
        }), 200
    except Exception:
        current_app.logger.exception('Database health check failed')
        return jsonify({
            "status": "unhealthy",
            "database": "disconnected",
        }), 500
