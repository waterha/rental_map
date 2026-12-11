# 生产部署记录

## 访问与架构

- 入口：<https://rentalmap.top>，`www` 与 HTTP 均自动跳转主域 HTTPS。
- 宝塔 Nginx 终止 TLS，转发到 `127.0.0.1:8080`。
- Go 服务由 systemd 管理，以非 root 用户 `rentalatlas` 运行并开机启动。
- PostgreSQL 仅监听回环地址；应用使用受限角色 `rental_app`，数据库 `rental_atlas`，schema `rental`。
- 未使用 Docker；没有将本地 SQLite 数据库上传到服务器。
- 站点底部展示备案号 `桂ICP备2026030985号`，链接至工信部备案系统。

## 服务器位置

| 用途 | 路径 |
| --- | --- |
| 程序与静态资源 | `/opt/rental-atlas` |
| 可写业务文件 | `/opt/rental-atlas/data/runtime` |
| 后端环境与凭据 | `/etc/rental-atlas/server.env`（root，0600） |
| 后端服务 | `/etc/systemd/system/rental-atlas.service` |
| 站点配置 | `/www/server/panel/vhost/nginx/www.rentalmap.top.conf` |
| 限流与安全日志格式 | `/www/server/panel/vhost/nginx/0.rental-limits.conf` |
| 代理配置 | `/www/server/nginx/conf/rental-proxy.conf` |
| 证书 | `/etc/letsencrypt/live/rentalmap.top/`（另有 IP 证书 `rental-atlas-ip`） |
| ACME 验证目录 | `/var/lib/rental-acme` |
| 续期定时器 | `rental-cert-renew.timer` |
| 访问日志 | `/www/wwwlogs/rental-atlas.access.log` |

环境文件包含数据库密码和 QQ SMTP 授权码，不要复制到前端、截图、聊天或 Git。生产强制启用安全 Cookie，当前来源为 `https://rentalmap.top`。直接访问 `https://47.107.240.172` 会被应用以 421 拒绝，属预期行为，不要据此判断服务故障。

## 证书维护

主域使用 Let's Encrypt 证书，Certbot 安装在 `/opt/rental-certbot`，定时器每天检查四次；续期成功后通过 deploy hook 验证并重载 Nginx。另有 `rental-atlas-ip` 短期 IP 证书供 IP 入口使用。

```bash
systemctl list-timers rental-cert-renew.timer
journalctl -u rental-cert-renew.service --since yesterday
/opt/rental-certbot/bin/certbot certificates
/opt/rental-certbot/bin/certbot renew --dry-run
```

必须保留 80 端口的 ACME 验证路径并监控续期失败；不要让宝塔覆盖此站点配置或重复管理同一证书。

## 日常运维

```bash
systemctl status rental-atlas --no-pager
journalctl -u rental-atlas -n 100 --no-pager
curl --fail https://rentalmap.top/api/health
systemctl restart rental-atlas
/www/server/nginx/sbin/nginx -t
```

后续发布只替换程序与构建资源，不覆盖 `data/runtime`、数据库、环境文件或证书。更新程序前备份数据库与上传文件；服务器数据库不是本地开发数据库。当前未配置异地自动备份，正式运营前应补充备份和恢复演练。

## Nginx 自愈与 2026-12-10 故障

2026-12-10 06:32，`unattended-upgrades` 升级 glibc 后，`needrestart` 重启了依赖 libc 的全部服务。宝塔 `/etc/init.d/nginx` 的 `stop` 只发送退出信号而不等待主进程结束，紧接着的 `start` 发现旧 PID 仍在，报 `nginx (pid ...) already running` 并失败，Nginx 因此停机约 29 小时（`rental-atlas` 是 Go 静态二进制，未被重启，应用本身一直正常）。任何 `systemctl restart nginx` 或面板重启都可能复现该竞态。

已做两处修改（备份在 `/root/init.d-nginx.orig-*`）：

- `stop` 现在最多等待 10 秒，超时用 TERM/KILL 收尾并清理 PID 文件；`start` 启动前删除残留 PID 文件。修改后 `systemctl restart nginx` 已实测可正常往返。
- 新增 `rental-nginx-guard.timer`，每分钟检查 80/443 是否在监听，缺失时先 `nginx -t` 再 `systemctl start nginx`，必要时直接拉起二进制；日志用 `journalctl -t rental-nginx-guard` 查看。计划内停机前先 `touch /etc/rental-atlas/nginx-guard.disabled`，结束后删除该文件。

宝塔面板升级可能覆盖 `/etc/init.d/nginx`，升级后检查脚本内是否仍有 `# rental-guard` 标记；即使被覆盖，守护定时器也会在约一分钟内恢复站点。

## 本次核验结果

- 公网域名 HTTPS 首页、JS/CSS 静态资源、健康检查、房源接口与 `/adminer` 外壳均返回 200，健康状态为 `ok`。
- 首页底部居中显示 `桂ICP备2026030985号`，链接 `http://beian.miit.gov.cn/`，桌面与 390px 手机均不溢出；管理控制台页脚同样展示。
- 后台接口匿名访问返回 401，权限不受前端隐藏影响。
- 私有环境文件、数据库路径、认证密钥路径和 Git 配置请求返回 404。
- Nginx 配置检查通过；服务处于 active。
- 本地前端构建、Go 测试、`go vet`、隐私检查及 diff 空白检查通过。

## 清理范围与验证边界

已按确认删除本地全部 218 条测试房源、1 个测试账号及关联会话、验证码、限流记录和上传文件；移除了自动种子数据、测试用例、测试脚本、测试报告及 Playwright 开发依赖。保留真实行政区和地铁数据。

生产新建空数据库，不导入测试数据。删除测试不等于通过业务回归：构建、静态检查、HTTP/API 与 SMTP 连接核验不能代替浏览器内完整的注册、登录、发布、上传和地图 SDK 联调。没有发送测试邮件或创建生产测试账号、房源。
