# 邮箱验证码登录与游客浏览

## 现在的行为

- 游客可以打开主页、四个资料库、详情页、委托板、模型工作台、词汇和设置。
- 游客可以查看和下载资料、查看公开评论。
- 发布、评论、回复、点赞、收藏、上传附件、接委托、运行 AI 时需要登录。
- 登录后回到刚才要操作的页面；例如在资料库点上传，会回到上传窗口。
- 第一次验证码登录自动创建学生账号，不需要设置密码。
- 管理员仍可使用用户名和密码登录。

验证码为 6 位数字，10 分钟过期、只能使用一次。同一邮箱 60 秒内不能重复发送，每小时最多 5 次；同一 IP 每小时最多 20 次；每个验证码最多尝试 5 次。

## 本地测试

本地由 `serve_local.py` 使用控制台投递模式：

```text
EMAIL_DELIVERY_MODE=console
EMAIL_DEV_REVEAL_CODE=true
```

页面会直接显示“本地测试验证码”，不会发送真实邮件。生产环境不要开启 `EMAIL_DEV_REVEAL_CODE`。

## 正式发信需要准备

需要一组可用的 SMTP 信息：

| 配置项 | 含义 |
| --- | --- |
| `SMTP_HOST` | 邮件服务商 SMTP 地址 |
| `SMTP_PORT` | 通常为 465（SSL）或 587（STARTTLS） |
| `SMTP_USE_SSL` | 465 端口通常为 `true` |
| `SMTP_USE_STARTTLS` | 587 端口使用 TLS 时设为 `true` |
| `SMTP_USERNAME` | SMTP 登录账号 |
| `SMTP_PASSWORD` | SMTP 密码或服务商生成的授权码 |
| `SMTP_FROM_EMAIL` | 发件地址，通常与登录账号相同或属于已验证域名 |
| `SMTP_FROM_NAME` | 发件人名称，例如 `ECIC 学习库` |

生产环境的基础配置：

```text
EMAIL_DELIVERY_MODE=smtp
EMAIL_ALLOW_SIGNUP=true
EMAIL_ALLOWED_DOMAINS=
EMAIL_DEV_REVEAL_CODE=false
```

`EMAIL_ALLOWED_DOMAINS` 留空表示允许任何有效邮箱。只允许校内邮箱时，填写逗号分隔的域名，例如 `ecic.space,example.edu.cn`。

## 可选方案

1. 学校或现有域名邮箱：如果学校提供 SMTP，直接使用学校给的服务器、账号和授权码。
2. 阿里云邮件推送：适合已有阿里云账号和独立域名；需要在控制台验证发信域名并创建 SMTP 密码。
3. Resend：海外送达率较好，免费额度足够小规模使用；需要在后台验证发信域名，SMTP 主机为 `smtp.resend.com`，端口 `465`，用户名为 `resend`，密码为 API Key。
4. QQ 邮箱：上手最快，不需要域名；在 QQ 邮箱设置中开启 SMTP 服务并生成授权码，主机 `smtp.qq.com`，端口 `465`，账号和发件地址填写完整 QQ 邮箱。

无论选择哪种服务，都要使用 465 或 587 端口。阿里云 ECS 通常不开放出站 25 端口，不要使用未加密的 25 端口发信。

## 上线配置顺序

1. 选择邮件服务并完成发信账号或域名验证。
2. 把 SMTP 信息写入服务器 `/etc/ecic/ecic.env`，权限保持 `640 root:ecic`。
3. 部署新版本，确保 `init_db.py` 创建 `email_verification_code` 表。
4. 使用一个真实邮箱请求验证码，确认能收到邮件并完成登录。
5. 检查服务日志，确认没有 SMTP 认证或端口连接错误。

如果使用自己搭建的 SMTP，还需要配置 SPF、DKIM 和 DMARC，否则验证码邮件容易被收件方判为垃圾邮件。使用托管邮件服务时，按其域名验证指引配置即可。
