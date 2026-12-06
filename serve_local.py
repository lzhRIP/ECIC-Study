import os
import shutil
import subprocess
import sys
from pathlib import Path

from flask import Response, send_from_directory

BASE = Path(__file__).resolve().parent
UI_DIR = BASE / "ui"
DIST = UI_DIR / "dist"
sys.path.insert(0, str(BASE / "api"))
DATA = BASE / "data"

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


@app.after_request
def no_store_html(response):
    if response.mimetype == "text/html":
        response.headers["Cache-Control"] = "no-store, max-age=0"
    return response


def ensure_frontend_built() -> bool:
    if (DIST / "index.html").is_file():
        return True

    print("[serve_local] 未找到前端构建产物 ui/dist/index.html，开始自动构建...", flush=True)

    if not (UI_DIR / "node_modules").is_dir():
        npm_cmd = shutil.which("npm")
        if not npm_cmd:
            print("[serve_local] 未检测到 npm，请先安装 Node.js 18+，再在 ui 目录执行 npm install 与 node build-local.mjs。", flush=True)
            return False
        print("[serve_local] 未检测到 ui/node_modules，正在执行 npm install...", flush=True)
        install_res = subprocess.run([npm_cmd, "install"], cwd=str(UI_DIR), check=False)
        if install_res.returncode != 0:
            print(f"[serve_local] npm install 失败（退出码 {install_res.returncode}）。", flush=True)
            return False

    node_cmd = shutil.which("node")
    if not node_cmd:
        print("[serve_local] 未检测到 node，请先安装 Node.js 18+，再在 ui 目录执行 node build-local.mjs。", flush=True)
        return False

    print("[serve_local] 正在执行 node build-local.mjs 构建前端...", flush=True)
    build_res = subprocess.run([node_cmd, "build-local.mjs"], cwd=str(UI_DIR), check=False)
    if build_res.returncode != 0:
        print(f"[serve_local] 前端构建失败（退出码 {build_res.returncode}）。", flush=True)
        return False

    return (DIST / "index.html").is_file()


@app.route("/", defaults={"path": ""})
@app.route("/<path:path>")
def spa(path):
    if path.startswith("api/"):
        return {"error": "not found"}, 404
    if not (DIST / "index.html").is_file():
        html = (
            "<!doctype html><html lang='zh-CN'><head><meta charset='utf-8'>"
            "<title>前端尚未构建</title></head>"
            "<body style='font-family:sans-serif;max-width:640px;margin:48px auto;padding:0 16px;line-height:1.6'>"
            "<h2>前端尚未构建（缺少 ui/dist/index.html）</h2>"
            "<p>请在项目根目录依次执行以下命令构建前端，然后刷新页面或重启 <code>serve_local.py</code>：</p>"
            "<pre style='background:#f5f5f4;padding:12px;border-radius:6px'>cd ui\nnpm install\nnode build-local.mjs</pre>"
            "</body></html>"
        )
        return Response(html, status=503, mimetype="text/html")

    if path:
        try:
            dist_root = DIST.resolve()
            target = (DIST / path).resolve()
            if target.is_relative_to(dist_root) and target.is_file():
                return send_from_directory(DIST, path)
        except (OSError, ValueError):
            pass
    return send_from_directory(DIST, "index.html")


if __name__ == "__main__":
    if os.environ.get("SKIP_FRONTEND_AUTOBUILD") != "1":
        ensure_frontend_built()
    app.run(host="127.0.0.1", port=5180, debug=False, use_reloader=False, threaded=True)
