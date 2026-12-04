"""管理员后台控制台入口：/admin-console 提供独立管理界面。"""

import os

from flask import Blueprint, redirect, send_from_directory

bp = Blueprint('console', __name__)

_STATIC_DIR = os.path.join(
    os.path.dirname(os.path.dirname(os.path.abspath(__file__))), 'static',
)


@bp.route('/admin-console')
def admin_console():
    return send_from_directory(_STATIC_DIR, 'admin_console.html')


@bp.route('/admin')
def admin_short():
    return redirect('/admin-console')
