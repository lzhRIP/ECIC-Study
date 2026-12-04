import os
from pathlib import Path

BASE = Path(__file__).resolve().parent
DATA = BASE.parent / "data"
DATA.mkdir(parents=True, exist_ok=True)

os.environ.setdefault("FLASK_ENV", "development")
os.environ.setdefault("DATABASE_URL", f"sqlite:///{(DATA / 'dev.db').as_posix()}")
os.environ.setdefault("HUB_UPLOAD_FOLDER", str(DATA / "uploads"))
os.environ.setdefault("CORS_ORIGINS", "http://127.0.0.1:5180,http://localhost:5180")
os.environ.setdefault("AI_DAILY_LIMIT", "30")
os.environ.setdefault("ALLOW_PUBLIC_REGISTRATION", "false")
os.environ.setdefault("EMAIL_DELIVERY_MODE", "console")
os.environ.setdefault("EMAIL_DEV_REVEAL_CODE", "true")

from app import create_app, db
from app.schema import ensure_schema

app = create_app()

with app.app_context():
    db.create_all()
    ensure_schema()

if __name__ == "__main__":
    app.run(host="127.0.0.1", port=1001, debug=False, use_reloader=False, threaded=True)
