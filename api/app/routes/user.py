from flask import Blueprint, jsonify, request
from flask_jwt_extended import jwt_required, get_jwt_identity

from app import db
from app.models.user import User

bp = Blueprint('user', __name__, url_prefix='/api/user')

GRADE_LABELS = {'g10': '高一', 'g11': '高二', 'g12': '高三'}


@bp.route('/info', methods=['GET'])
@jwt_required()
def get_user_info():
    current_user_id = get_jwt_identity()
    user = db.session.get(User, int(current_user_id))
    if not user:
        return jsonify({"msg": "User not found"}), 404
    return jsonify({
        "id": user.id,
        "uid": user.uid,
        "username": user.username,
        "email": user.email,
        "role": user.role,
        "nickname": user.nickname,
        "real_name": user.real_name,
        "class_name": user.class_name,
        "student_id": user.student_id,
        "description": user.description,
        "avatar_url": user.avatar_url,
        "grade": user.grade or "",
        "club_name": user.club_name or "",
    }), 200


@bp.route('/update', methods=['PUT'])
@jwt_required()
def update_user_info():
    current_user_id = get_jwt_identity()
    user = db.session.get(User, int(current_user_id))
    if not user:
        return jsonify({"msg": "User not found"}), 404

    data = request.get_json(silent=True) or {}

    if 'nickname' in data:
        nickname = str(data.get('nickname') or '').strip()[:64]
        if not nickname:
            return jsonify({"msg": "昵称不能为空"}), 400
        user.nickname = nickname
    if 'description' in data:
        user.description = str(data.get('description') or '').strip()[:500]
    if 'grade' in data:
        grade = str(data.get('grade') or '').strip().lower()
        if grade and grade not in GRADE_LABELS:
            return jsonify({'msg': '年级不正确'}), 400
        user.grade = grade or None
    if 'club_name' in data:
        user.club_name = str(data.get('club_name') or '').strip()[:64]

    db.session.commit()
    return jsonify({
        "msg": "ok",
        "nickname": user.nickname,
        "description": user.description,
        "grade": user.grade or "",
        "club_name": user.club_name or "",
    }), 200
