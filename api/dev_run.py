import os
from pathlib import Path

BASE = Path(__file__).resolve().parent
DATA = BASE.parent / "data"

os.environ.setdefault("FLASK_ENV", "development")
os.environ.setdefault("DATABASE_URL", f"sqlite:///{(DATA / 'dev.db').as_posix()}")
os.environ.setdefault("HUB_UPLOAD_FOLDER", str(DATA / "uploads"))
os.environ.setdefault("CORS_ORIGINS", "http://127.0.0.1:5180,http://localhost:5180")
os.environ.setdefault("AI_DAILY_LIMIT", "30")
os.environ.setdefault("ALLOW_PUBLIC_REGISTRATION", "false")
os.environ.setdefault("EMAIL_DELIVERY_MODE", "console")
os.environ.setdefault("EMAIL_DEV_REVEAL_CODE", "true")

from app import create_app
from app.schema import has_admin

app = create_app()

with app.app_context():
    if not has_admin():
        print(
            "本地数据库还没有管理员账号。请设置 ADMIN_PASSWORD 后重启，"
            "或在 api/ 目录运行 flask --app wsgi ensure-admin --password <密码>。",
            flush=True,
        )

if __name__ == "__main__":
    app.run(host="127.0.0.1", port=1001, debug=False, use_reloader=False, threaded=True)
