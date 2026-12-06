# ECIC 学习库 · 源码

版本 1.7.4。前端 React + TypeScript + Vite，后端 Flask + SQLAlchemy。

## 目录

```
ui/                 前端
  src/              页面、组件、数据请求
  public/           图标、manifest、service worker、后台脚本
  index.html        入口
api/                后端
  app/models/       数据表
  app/routes/       接口
  app/services/     业务逻辑（权限、附件、邮件、审核等）
  app/static/       管理后台页面
  app/data/         预置敏感词库（高危 / 中危，首次启动自动注入）
  config.py         配置读取
  wsgi.py           生产入口（gunicorn 用）
nginx/              nginx 配置样例（http / https 各一份）
docs/               更新日志、管理员指南
serve_local.py      本地一起跑前后端（前端读 ui/dist）
```

## 本地跑

需要 Python 3.11+、Node 18+。

后端依赖：

```bash
pip install -r requirements.txt
```

前端依赖与构建：

```bash
cd ui
npm install
npm run build
```

然后回项目根目录：

```bash
python serve_local.py
```

打开 http://127.0.0.1:5180 。没有数据库也能跑，默认用 SQLite，首次启动自动建表，文件在 `data/dev.db`。

只调前端的话，用 `cd ui && npm run dev` 起 Vite，改后端时再跑一次 `npm run build`。

Linux / macOS 用 `./run-local.sh`，Windows 双击 `run-local.cmd`，作用等同上面两条命令。

## 配置

全部通过环境变量，见 `api/config.py`。常用几个：

| 变量 | 说明 |
| --- | --- |
| `DATABASE_URL` | 数据库地址。开发环境未配置此项和 `DB_*` 时使用 `data/dev.db` |
| `DB_USER` / `DB_PASSWORD` / `DB_HOST` / `DB_PORT` / `DB_NAME` | PostgreSQL 连接参数。生产环境未设置 `DATABASE_URL` 时必须设置 `DB_PASSWORD` |
| `ADMIN_USERNAME` | 初始化使用的管理员用户名，默认 `admin` |
| `ADMIN_PASSWORD` | 设置后，启动时创建管理员或将同名账号设为管理员。默认留空 |
| `SECRET_KEY` / `JWT_SECRET_KEY` | 会话与令牌密钥，生产必填 |
| `ECIC_PRODUCTION` | 设为 `1` 时启用生产配置，要求设置会话密钥与数据库连接 |
| `HUB_UPLOAD_FOLDER` | 附件存放目录 |
| `MAX_CONTENT_LENGTH_MB` | 单次上传上限，默认 50 |
| `SMTP_*` | 邮件发送；本地可用 `EMAIL_DELIVERY_MODE=console` 把验证码打到终端 |
| `REMEMBER_LOGIN_DAYS` | 登录页勾选「30 天内自动登录」后的保持天数，默认 30 |
| `USE_X_ACCEL_REDIRECT` | 设为 `1` 时由 nginx 直接发附件，Flask 只给内部跳转 |

`SECRET_KEY`、`JWT_SECRET_KEY`、数据库密码、`AI_API_KEY`、OSS 密钥这些不要写进代码，也不要提交。

## 生产部署

`nginx/` 里是两份配置样例，注意路径要按服务器实际情况改：

- `root` 指向前端构建产物
- `location /api/` 反代到 gunicorn
- `location /__ecic_uploads/` 指向附件目录（内部跳转用）

后端启动：

```bash
gunicorn -w 4 -b 127.0.0.1:8000 wsgi:app
```

工作目录是 `api/`，`wsgi.py` 里已经处理好应用创建与建表。数据库表结构用 `db.create_all()` 加 `app/schema.py` 里的补列逻辑维护，没有迁移版本库。

## 约定

`AGENTS.md` 里写了界面、文案、安全方面的约定，改代码前先看一眼。

## 版本与回退


**代码回退（GitHub / 本地仓库）**

```bash
git tag -l                       # 列出所有版本标签
git checkout v1.7.3              # 整个工作区回到上一版
```

**生产服务器回退**

1. 服务器上保留上一版的部署包（或 `git checkout` 上一标签）；
2. 恢复上一版前端构建产物到 nginx `root` 目录；
3. 重启 gunicorn 与 nginx。

**数据库不用回滚**：本项目的版本变更全部是建表 / 补列，旧版代码遇到多出来的列不受影响。唯一要求是回退前照常备份一次数据库（SQLite 备份 `data/dev.db`；PostgreSQL 用 `pg_dump`），以防万一。

## 说明

- 这个包里不含数据库、不含用户上传的文件、不含 `node_modules` 和构建产物，也不含服务器上的密钥。
- 安卓壳工程不在这个包里，它带签名文件，单独保存。
