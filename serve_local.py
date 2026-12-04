import os
import sys
from pathlib import Path

from flask import send_from_directory

BASE = Path(__file__).resolve().parent
DIST = BASE / "ui" / "dist"
sys.path.insert(0, str(BASE / "api"))
DATA = BASE / "data"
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


@app.after_request
def no_store_html(response):
    if response.mimetype == "text/html":
        response.headers["Cache-Control"] = "no-store, max-age=0"
    return response


@app.route("/", defaults={"path": ""})
@app.route("/<path:path>")
def spa(path):
    if path.startswith("api/"):
        return {"error": "not found"}, 404
    target = DIST / path
    if path and target.is_file():
        return send_from_directory(DIST, path)
    return send_from_directory(DIST, "index.html")


if __name__ == "__main__":
    app.run(host="127.0.0.1", port=5180, debug=False, use_reloader=False, threaded=True)
