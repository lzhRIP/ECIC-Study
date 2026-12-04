"""集中导入所有模型模块，保证 db.create_all() 能建出全部表。

新增模型文件后请在这里补一个模块导入，否则首次启动不会建表。
"""

from app.models import (  # noqa: F401
    ai_usage,
    email_verification,
    feedback,
    forum,
    hub,
    moderation,
    schedule_event,
    token_blocklist,
    user,
)
