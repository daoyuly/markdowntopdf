# markdowntopdf.cn 部署方案

> 调研日期：2026-12-21  
> 状态：已按本方案完成首次上线与验收（2026-12-21）。本文保留调研与设计依据，实际发布结果见第 10 节。

## 1. 结论

推荐采用现有单机上的轻量部署，不引入 Docker，也不改动该机器上其他站点的业务配置：

```text
用户
  │ HTTPS 443
  ▼
Nginx（现有进程，新增本项目的 80/443 server 配置）
  ├── /api/  → http://127.0.0.1:8000（FastAPI，systemd 管理，1 个 worker）
  │              └── SQLite：/var/lib/markdowntopdf/app.db
  └── /、/assets/、/login、/register
                 → /work/markdowntopdf.cn/current/dist（Vite 静态构建）
```

- **前端**：静态文件，由 Nginx 直接提供；页面路由回退到 `index.html`。
- **后端**：FastAPI + Uvicorn，只监听 `127.0.0.1:8000`，由 systemd 常驻、开机自启。
- **接口路径**：浏览器使用同源的 `/api/...`，Nginx 反向代理到后端，不再跨域访问 `localhost:8000`。
- **数据**：当前体量用单文件 SQLite 足够；不接入服务器上已有的 MySQL，避免改动未知数据库及凭据。
- **HTTPS**：给 `markdowntopdf.cn` 和 `www.markdowntopdf.cn` 同时签发证书，HTTP 跳 HTTPS。
- **主域名**：建议以 `https://markdowntopdf.cn` 为 canonical，`www` 301 到根域；这与现有 `web/index.html` 的 canonical/OG 地址一致。若要以 `www` 为主域名，则需要交换跳转方向并同步修改页面元数据。

## 2. 本地项目是什么形态

| 部分 | 现状 | 部署含义 |
|---|---|---|
| 前端 | React 18 + Vite 4 + TypeScript，源码在 `web/` | 构建成 `web/dist` 后只需静态托管 |
| PDF 转换 | 默认 dompdf.js（Web Worker + WASM）文字版；jsPDF + html2canvas 图片版回退。全部在浏览器内完成 | 不需要服务器端 Chromium 或 PDF 库；`public/fonts/` 随前端发布 |
| 后端 | FastAPI + SQLAlchemy + JWT，源码在 `backend/` | 需要 Python 3.8+ 常驻进程；账号和文档接口依赖它 |
| 数据库 | 默认 SQLite；依赖中有 PostgreSQL 驱动，没有 MySQL 驱动 | 初版建议 SQLite；不直接使用机器上的 MySQL 5.7 |
| 启动脚本 | `run.sh` 使用 `npm run dev` 和开发模式 Uvicorn | 仅适合开发，不能作为线上启动方式 |

本次验证结果：

- `cd web && npm run build` 成功（Vite 4.5.14，约 7 秒）。主 JS 为 1.47 MB，gzip 约 463 KB；有体积警告，但不阻断上线。
- 在临时目录里用 Python 3.11 + 当前依赖启动后端：`/health` 返回 200，注册返回 201，随后登录返回 200；本轮冒烟测试没有改动线上或项目源码。
- 仓库没有 `uv.lock`，依赖只有最低版本约束。即时可运行不等于可复现，部署前应锁定依赖。

## 3. 服务器现状（只读实测）

服务器：`root@8.147.135.17`，主机名 `iZ2zejap4twswksqp55c8oZ`。

- 系统：Alibaba Cloud Linux 3（OpenAnolis），2 核 CPU、3.5 GiB 内存、约 207 GiB 可用磁盘。
- Nginx 1.20.1：正在运行，监听 80，配置测试通过；**服务为 disabled，机器重启后不会自动拉起**。
- 主机上 Nginx 监听 80、MySQL 监听 3306；外网 80 可达、443 被拒绝、3306 超时，8000 当前没有监听。
- 运行环境：Node 20.19.2、npm 10.8.2、uv 0.11.6，uv 已安装 Python 3.11.15 和 3.14.9；系统默认 Python 仍是 3.6.8，不能直接用于本项目。
- 未安装 Docker；MySQL 5.7.44 正在运行，监听 `*:3306`，本机 firewalld 未启用。外网探针不到 3306，推测由阿里云安全组拦截；应继续保持 3306 不对外，不能把这当作已经安全。
- `/etc/nginx/conf.d/` 存在，但 `nginx.conf` **没有 include 这个目录**；目录内的 `default.conf`、`daoyuly.cn.conf` 当前并未生效。
- Certbot 已安装并存在 `certbot-renew.timer`；现有证书只有已过期的 `daoyuly.cn`，本项目还没有证书。
- GitHub 远端仓库当前 `main` 仍是 `819615c`；本地 `main` 比 origin 多 6 个提交。直接从服务器 clone 会部署到旧版本。

### 当前公网访问的真实情况

| 地址 | 实测结果 |
|---|---|
| DNS `www.markdowntopdf.cn`、`markdowntopdf.cn` | 均 A 记录到 `8.147.135.17`，解析无需调整 |
| `http://www.markdowntopdf.cn/` | 200，但内容属于 `ai-deal.co`，标题是「AI Agent定制开发专家… AI 智能战甲」 |
| `http://markdowntopdf.cn/` | 403，站点根目录 `/work/markdowntopdf.cn` 存在但为空 |
| `https://...` | 连接被拒绝，Nginx 未监听 443，也没有匹配证书 |

原因：

1. 现有 `server_name markdowntopdf.cn` 只匹配根域，没有 `www`。没有匹配到的 Host 会落到文件中第一个 server 块（`ai-deal.co`），所以 `www` 返回了另一个站的首页。
2. `nginx.conf` 当前没有 `default_server`；`/etc/nginx/conf.d/default.conf` 里的 `default_server` 没被加载。
3. `/work/markdowntopdf.cn` 为空，根域 server 块既没有 index 也没有可回退文件，因此 403。
4. 全局只监听 80，且证书与本域名不匹配。

因此，**现在还没有这个项目的线上站点，不能把现有 200 当作部署成功**。

## 4. 上线前必须处理的代码/配置问题（已修正）

这些不是可选的运维优化，不处理会导致线上登录、注册不可用或泄露配置。以下问题均已修正并进入线上版本：

1. **前端接口写死了本机地址**：  
   `web/src/services/login.ts` 和 `web/src/services/register.ts` 共 4 处请求 `http://localhost:8000/api/...`；重新构建后产物中仍有这些地址。用户浏览器会把 `localhost` 理解成用户自己的电脑，登录、注册必然失败。  
   方案：引入 `VITE_API_BASE_URL`（生产为空，走同源）或统一的 API 基础路径，改为 `/api/...`；开发环境用 Vite proxy。上线前用构建产物搜索确认不含 `localhost:8000`。
2. **后端默认配置是开发配置**：`DEBUG` 默认 true，默认 JWT `SECRET_KEY` 是公开示例值，CORS 只允许 localhost，数据库是相对路径的 SQLite。生产必须设置 `DEBUG=false`、随机生成的 `SECRET_KEY`、绝对路径 `DATABASE_URL`、明确的 `CORS_ORIGINS`（同源部署下不需要跨域）。  
   SQLite 绝对路径应写成四个斜杠，例如 `sqlite:////var/lib/markdowntopdf/app.db`，并提前创建其父目录。
3. **会输出所有 SQL**：`backend/db/database.py` 中 `echo=True` 写死，会把查询、用户邮箱、密码哈希等写入日志。生产前应加环境开关并关闭；同时不要把 `/docs`、`/redoc`、`/openapi.json` 反代到公网（只反代 `/api/` 和健康检查即可）。
4. **依赖未锁定、Python 版本不匹配**：使用服务器的 Python 3.11 创建虚拟环境，并提交 `uv.lock`；部署时用 `uv sync --frozen --no-dev`。不要动系统 Python 3.6。
5. **发布源问题**：调研时本地 `main` 比远端多 6 个提交；实施时已先推送并部署指定 commit。每次发布由 `deploy/release.sh` 在发布目录写入 `REVISION`，不要直接把「服务器能 clone 到的旧 main」上线。

Nginx 侧还需要：

- 用同一份 vhost 同时覆盖 `markdowntopdf.cn`、`www.markdowntopdf.cn`，并处理 `markdowntopdf.cn` 原 server 块，避免重复 `server_name`。
- **不要**简单新增 `include /etc/nginx/conf.d/*.conf;`：那会把现有 `default.conf`（返回 444 的 default_server）和 `daoyuly.cn.conf` 一并启用，与现有配置冲突，影响无关站点。应只替换原目标块，或显式 include 一个独立的本项目配置文件。
- 静态资源带内容哈希，可长缓存；`index.html` 不缓存。`try_files $uri $uri/ /index.html` 必须保留，否则刷新 `/login`、`/register` 会 404。
- 反代 `/api/` 时 `proxy_pass http://127.0.0.1:8000;` 不带尾部斜杠，保留 `/api/...` 原路径；传 `Host`、`X-Forwarded-For`、`X-Forwarded-Proto`。不要让后端监听 `0.0.0.0`。
- `/health` 可反代或只本机检查；`/docs` 等不要暴露。限制请求体大小，拒绝隐藏文件访问。
- 为两个域名一起签发证书（`-d markdowntopdf.cn -d www.markdowntopdf.cn`），保留 ACME HTTP-01 路径；配置自动续期后的 reload hook 并做 dry-run。确认阿里云安全组放行入站 TCP 443（当前本机没有 443 监听，外网表现为 connection refused）。
- 最后 `systemctl enable nginx`，保证重启后 Nginx 能启动。

## 5. 推荐目录、进程与配置

| 对象 | 建议值 |
|---|---|
| 静态站点 | `/work/markdowntopdf.cn/current/dist`；`releases/<release-id>/` 放版本，`current` 软链接原子切换 |
| 后端源码 | `/work/markdowntopdf.cn/current/backend`（同样按 release 存放） |
| Python 环境 | `/opt/markdowntopdf/venv`，Python 3.11，`uv sync --frozen --no-dev` |
| 配置 | `/etc/markdowntopdf/backend.env`，root 所有、仅服务用户可读，权限 640 |
| 数据库 | `/var/lib/markdowntopdf/app.db`，服务用户所有，权限 600 |
| 服务账号 | 新建 `markdowntopdf` 系统用户（nologin）；不用 root 跑后端 |
| systemd 服务 | `/etc/systemd/system/markdowntopdf.service` |
| 后端监听 | `127.0.0.1:8000`，`--workers 1 --proxy-headers --forwarded-allow-ips=127.0.0.1` |
| 日志 | journald（Uvicorn/应用）与 `/var/log/nginx/`，配置轮转和保留期 |
| 备份 | `/var/backups/markdowntopdf/`，发布前备份 SQLite，另保存一份到机器外（如 OSS） |

Uvicorn 使用单 worker 是为了避免多个进程同时操作同一个 SQLite 文件；对当前访问规模足够。这个应用没有引入缓存、后台任务或 WebSocket，不需要额外组件。若后续出现多实例、高并发写入或需要高可用，再把数据库迁到阿里云 RDS 并补迁移脚本和连接池，不要在单机 SQLite 上横向扩容。

systemd 的核心做法：

```ini
[Unit]
Description=markdowntopdf.cn FastAPI
After=network.target

[Service]
User=markdowntopdf
Group=markdowntopdf
WorkingDirectory=/work/markdowntopdf.cn/current/backend
EnvironmentFile=/etc/markdowntopdf/backend.env
ExecStart=/opt/markdowntopdf/venv/bin/uvicorn app.main:app --host 127.0.0.1 --port 8000 --workers 1 --proxy-headers --forwarded-allow-ips=127.0.0.1
Restart=on-failure
RestartSec=3
NoNewPrivileges=true
PrivateTmp=true
ProtectSystem=full
ReadWritePaths=/var/lib/markdowntopdf

[Install]
WantedBy=multi-user.target
```

先 `systemctl daemon-reload`、启动后端并 `systemctl enable markdowntopdf.service`。后端应用启动时会自动建表（`create_tables()`）；目前没有 Alembic 版本脚本，也未发现本项目的线上数据，首次部署可接受。以后修改模型结构前必须先备份数据库并补 Alembic 迁移，不能认为 `create_tables()` 会自动改表。

## 6. 第一次上线顺序

1. **完成第 4 节的代码/配置修正**，推送代码并生成/记录一个 release。本地 `npm run build` 必须通过，检查 dist 中无 `localhost:8000`，提交 `uv.lock`。
2. 备份当前 `/etc/nginx/nginx.conf`，记录现有配置；部署 `markdowntopdf` 用户、目录、虚拟环境、env 文件和 systemd 单元；`nginx -t` 必须通过。
3. 在发布目录中放入前端 dist 和后端源码，创建 `current` 软链接；启动后端。先在服务器本机验证 `curl http://127.0.0.1:8000/health`，并用本机 Host 头验证 Nginx 新配置未影响其他站点。
4. 配置 HTTP 的 ACME 路径，用 webroot 给两个域名签发证书，再启用 443 server；配置 HTTP→HTTPS 和 www→根域 301。不要在没有备份和 `nginx -t` 验证的情况下直接 reload。
5. 启用并启动 `markdowntopdf.service`、`systemctl enable nginx`，在阿里云安全组确认 443 可入站（见第 7 节验收）。
6. 保留上一版 release 和 Nginx 备份；小流量或低峰时段切换，验证后再归档旧版本。

建议保留最近若干版本的 `releases/<id>`，用 `current` 指向上一个版本即可回滚前端和后端；回滚后重启 API。涉及数据库结构变更时先备份/恢复数据库，不要只回滚代码。

## 7. 上线验收清单

- `http://markdowntopdf.cn/`、`http://www.markdowntopdf.cn/` 均跳到 `https://markdowntopdf.cn/`；`https://www...` 也 301 到 apex，最终 200，且返回的是本项目页面（不是「AI 智能战甲」）。
- 证书链有效，SAN 包含根域和 www，HTTPS 无混合内容；`curl` 验证有效。
- `/login`、`/register` 直接访问和刷新都返回 200 SPA；静态资源 `/assets/...` 正常加载。
- 用不存在账号的错误登录请求 `/api/auth/login` 应返回 JSON 401，而不是 SPA 的 HTML 或浏览器报错。
- 浏览器实际完成：打开首页、编辑 Markdown、导出 PDF；登录/注册弹窗和页面能够访问接口；Network 面板里没有 `localhost:8000` 请求。
- `ss -lntp` 显示 80/443 由 Nginx 监听、8000 只在 `127.0.0.1`；`systemctl is-enabled nginx markdowntopdf.service` 均为 enabled；重启后服务仍能起来。
- 300+ 次静态请求和并发 API 请求无 502/超时；`nginx -t`、`systemctl status`、journald 无启动错误。
- `/docs`、`/redoc`、`/openapi.json`、配置和数据库文件不能被公网访问。
- 证书自动续期 `certbot renew --dry-run` 通过；Nginx 日志和 SQLite 备份可用。

## 8. 运维与安全基线

- 每次发布前备份 SQLite（用 SQLite 的在线备份方式），至少保留本地最近 7 天，并每月验证一次恢复；重要数据另存到机器外。
- 阿里云安全组只放行必要的 22/80/443；3306 继续不对外。SSH 仅用密钥，限制来源；不要把 8000 暴露出去。
- 轮转 Nginx access/error 日志并设置保留期，避免磁盘被占满；检查磁盘、内存、证书到期和 `/health`。
- HTTPS 稳定后可以再加 HSTS；先确认所有子域名都支持 HTTPS 再开启 includeSubDomains。
- 依赖升级先在临时环境跑冒烟并更新锁文件；上线后再做一次登录/注册与 PDF 下载回归测试。

## 9. 已确认的决策

1. **主域名**：已确认以 `https://markdowntopdf.cn` 为 canonical，并将 HTTP 与 HTTPS 的 `www` 都 301 到根域。
2. **实施范围**：已确认修改同源 API/生产配置，并完成服务器部署、证书申请及线上验收。

## 10. 实施与验收结果（2026-12-21）

### 线上版本与运行状态

- 当前发布：`/work/markdowntopdf.cn/releases/20261221T133854Z`，`current` 指向该目录；`REVISION` 为 commit `31eaebc75e1877e35c9a8708e3e49e665583ecd8`。
- 服务器代码已推送到 GitHub `main`；Nginx 配置与本仓库 `deploy/nginx/markdowntopdf.cn.conf` 的 SHA-256 一致。
- `nginx`、`markdowntopdf.service` 均为 active 且 enabled；Uvicorn 仅监听 `127.0.0.1:8000`，Nginx 仅对外监听 80/443。
- 发布前 Nginx 配置备份：`/var/backups/markdowntopdf/nginx.conf.20261221T213139+0800.pre-markdowntopdf`。各次发布前 SQLite 备份为 `/var/backups/markdowntopdf/app-<release-id>.db`（权限 600）。
- 发证：Let's Encrypt，证书有效期 2026-12-21 至 2027-03-21，SAN 包含根域和 `www`；`certbot renew --cert-name markdowntopdf.cn --dry-run` 通过，续期后自动 reload 的 hook 已安装并执行验证。

### 实际修复并验证的项目

- 前端 4 处硬编码 `localhost:8000` 改为同源 `/api/...`，开发环境增加 Vite proxy。
- 后端生产配置启用 `DEBUG=false`、`SQL_ECHO=false`，使用随机 JWT 密钥、绝对路径 SQLite 和明确 CORS 来源；依赖锁定到 `backend/uv.lock`，运行时使用 uv 管理的 Python 3.11.15。
- 联调时额外发现并修复：登录页按邮箱登录而后端只查用户名（现支持用户名或邮箱）；登录 token 未持久化（现在刷新后保持会话、退出时清除）；侧边栏 logo 生产路径失效（改为随构建打包）。
- Nginx 单 vhost 匹配根域与 `www`，SPA 回退、`/api/` 反代、`/health`、静态资源长缓存、WASM `application/wasm` MIME、隐藏文件与 `/docs`、`/redoc`、`/openapi.json` 拦截均通过。
- 公网实测四种 host/protocol 组合均最终落到 `www`/HTTP → `https://markdowntopdf.cn` 的 301，再返回 200；证书链校验正常，HTTP/2 生效；其他现有站点的 Host 响应保持正常。
- 线上 API 验证通过：注册 201、邮箱登录 200、用户名登录 200、携带 token 的 `/api/auth/me` 200、错误密码 401 JSON、同源 CORS 预检正确。临时测试用户已删除（`users` 表计数为 0）。
- 无头 Chrome 真实页面流程通过：注册 → 邮箱登录 → 刷新后仍保持登录并显示 Welcome → 退出清理本地存储；页面实际点击「下载 PDF」得到有效 PDF（1 页，约 99 KB）；无 console error、无失败请求、无 4xx/5xx 资源响应，侧边栏 logo 正常显示。

### 仍需后续跟进

- `cd web && npm audit --omit=dev` 报告 26 项生产依赖告警：1 critical（jsPDF）、4 high（含 react-router、dompurify 相关）、4 moderate、17 low。升级涉及主版本和回归验证，本次没有擅自做依赖大版本升级；建议作为下一步专项处理。
- 尚未开启 HSTS；本次未实际重启整台服务器（`systemctl is-enabled` 已确认两个服务开机自启），也未配置机器外的定时备份。后续可按第 8 节补齐。

### 功能迭代：本地自动保存与多文档管理（2026-12-21）

- 发布：`/work/markdowntopdf.cn/releases/20261221T135315Z`，`REVISION` 为 commit `16be41348777e96cae7f65481c1bb878bb3d7dd5`；SQLite 已备份为 `/var/backups/markdowntopdf/app-20261221T135315Z.db`，发布后 `markdowntopdf.service`、`nginx` 均为 active，`/health` 返回 200。
- 新增：浏览器本地文档工作区（`localStorage` 键 `mdp_workspace_v1`）——保存文档列表、当前文档、标题与内容；停止输入约 400ms 自动保存，`pagehide` / `beforeunload` / 页面隐藏时立即写入。
- 新增：侧边栏「新建 Markdown 文档」、文档切换与删除（删除当前文档后切到最近编辑的文档；删除最后一篇后自动创建空白文档）；顶部「上传」与编辑器拖入 `.md/.markdown/.txt` 都作为新文档打开，不覆盖当前文档；标题修改也自动保存。
- 验证：`npm run build` 通过；新增 `web/src/utils/localDocuments.test.ts`、`web/src/stores/editorStore.test.ts`，与既有 `watermarkLayout.test.ts`、`pdfPagination.test.ts` 全部通过；无头 Chrome 在本地与 https://markdowntopdf.cn 上都验证了新建、输入并自动保存、刷新恢复、切换、删除、上传新文档、编辑后未等 debounce 立即刷新仍通过 pagehide 落盘；无 console error。

### 功能迭代：备案号展示（2026-12-21）

- 发布：`/work/markdowntopdf.cn/releases/20261221T135706Z`，`REVISION` 为 commit `b5ece4ffd5f58c904d19c3e2123beb76d5874259`。
- 首页底部新增全宽页脚，展示 `京ICP备16032693号-8` 并链接到 `https://beian.miit.gov.cn/`（新窗口、`noopener noreferrer`）；登录页、注册页也展示同一备案链接。首页增加页脚后侧边栏改为自适应高度，编辑器区域仍保持整屏无页面滚动。
- 验证：`npm run build` 通过；无头 Chrome 检查 `/`、`/login`、`/register` 均展示精确的备案号并正确链接到工信部备案系统，页脚在视口内、无横向溢出；本地与线上完整自动保存/多文档回归测试继续通过。

### 功能迭代：多语言支持（2026-12-21）

- 发布：`/work/markdowntopdf.cn/releases/20261221T142103Z`，`REVISION` 为 commit `e9e2d98dc54269aa0a3390c92f9d186fcc04a20d`。
- 新增 24 种语言界面：English (US)、简体中文、繁體中文、日本語、Español、Français、Português、Deutsch、Italiano、Nederlands、Polski、Русский、Українська、한국어、العربية、हिन्दी、Bahasa Indonesia、Bahasa Melayu、Türkçe、Tiếng Việt、ไทย、Svenska、Čeština、עברית。
- 自动检测浏览器语言并记住选择；语言切换器改为可点击的 24 语言面板（可滚动，支持 Escape 与点击外部关闭）；登录、注册页也加入切换器；`<html lang dir>` 与页面标题/描述同步；阿拉伯语、希伯来语使用 RTL。
- 全量 UI 文案接入 i18n：侧边栏、编辑器工具栏、自动保存状态、上传、水印设置、空状态、登录/注册页面与校验提示；新建文档默认标题随当前语言；文档时间用 Intl 本地化；保存失败改为错误码并在 UI 中翻译。
- 验证：`npm run build` 通过；新增 `web/src/i18n/locales.test.ts` 验证 24 个 locale 与 en 的 98 个键及占位符完全一致，既有单测全部通过；无头 Chrome 在本地和线上逐一验证 24 种语言切换（html lang、方向、侧边栏文案、无横向溢出）、语言持久化、日文默认文档标题与保存状态、登录/注册页翻译；多文档自动保存回归继续通过，无 console error。

### 功能迭代：增强 Markdown 格式支持（2026-12-21）

- 发布：`/work/markdowntopdf.cn/releases/20261221T143520Z`，`REVISION` 为 commit `035ce7870c6214694a20d4bb50bdbefc67ac6e4c`。
- 对照 markdowntopdf.com 的 Markdown Syntax Guide 补齐：Code fence 语法高亮（highlight.js）、行内/块级 KaTeX 数学公式及 `math`/`latex`/`katex` 代码围栏（remark-math + rehype-katex）、Mermaid 图表（动态加载 mermaid，错误源码显示错误块）、rehype-raw 内联 HTML + rehype-sanitize 白名单清洗、rehype-slug 标题锚点与目录跳转、表格列对齐、任务列表样式、脚注。
- PDF：导出等待 Mermaid 图表与字体就绪后再截图；Mermaid 使用 SVG 文本标签（`htmlLabels: false`），避免 html2canvas 丢失图形文字。
- 安全：禁止 script、事件属性与 `javascript:` 链接；HTML 注释不渲染；允许的 className 以保留插件样式。
- 验证：`npm run build` 通过；新增 `web/src/components/MarkdownDocument.test.ts` 覆盖公式、代码高亮、HTML 清洗、锚点、表格对齐、任务列表、Mermaid 占位；locale 一致性测试更新为 24 × 99 键；浏览器实测预览渲染、内部锚点跳转、编辑器模式与预览模式 PDF 导出（含 Mermaid 文字）、无效 Mermaid 错误块，无 console error。

### 功能迭代：统一中文语言旗帜（2026-12-21）

- 发布：`/work/markdowntopdf.cn/releases/20261221T153634Z`，`REVISION` 为 commit `eec909d`。
- `config.ts` 新增 `CHINA_FLAG = '🇨🇳'`：简体中文、繁體中文统一显示中华人民共和国国旗；后续加入的国内少数民族语言也使用该常量。
- 验证：`npm run build` 通过；线上 i18n smoke 确认语言切换器中 24 种语言完整，简体/繁体中文均显示 🇨🇳，不再出现 🇹🇼。

### 功能迭代：站点统计（2026-12-21）

- 发布：`/work/markdowntopdf.cn/releases/20261221T154919Z`，`REVISION` 为 commit `cd7d394`；发布后 `/api/stats/summary` 正常，`site_events` 表已自动创建。
- 新增第一方匿名统计：后端 `site_events` 表 + `POST /api/stats/events`（`page_view` / `pdf_export` / `new_document`）+ `GET /api/stats/summary?days=30`（UTC+8 自然日、今日与累计、每日趋势、热门页面）。
- 前端新增 `/stats` 站点统计仪表盘与页脚入口（首页、登录/注册页）；访问路由、成功导出 PDF、新建文档时上报匿名事件。访客标识仅为浏览器本地随机 UUID（`mdp_visitor_id`），不存 IP / 账号，尊重 Do Not Track；`/stats` 自身不计入浏览。
- 验证：前端构建通过；locale 一致性测试更新为 24 × 117 键；本地与线上站点统计浏览器流程通过（页面浏览/独立访客/导出/新建文档事件、SPA 统计页跳转不重复计数、语言切换）；原有 i18n、自动保存和 Markdown 回归通过。线上验收产生的测试统计行已清理。

### Bug修复：行号点击选中整行（2026-12-21）

- 发布：`/work/markdowntopdf.cn/releases/20261221T155537Z`，`REVISION` 为 commit `6bd273b`。
- 原因：CodeMirror 6 的 `lineNumbers()` 默认不处理行号区域的鼠标事件，点击行号只能得到空白选区。
- 修复：给 `lineNumbers` 添加 `domEventHandlers.mousedown`，按被点击行的 `from..to+1` 设置选区（包含换行符），Shift 点击从原锚点扩展；行号区域显示 pointer 光标。
- 验证：本地与线上无头 Chrome 实测拖拽选字、三击选行、Shift+End 均正常；点击第 3 行行号选中整行，Shift 点击第 5 行行号可扩展多行选区。

### 功能迭代：行号拖选多行（2026-12-21）

- 发布：`/work/markdowntopdf.cn/releases/20261221T160140Z`，`REVISION` 为 commit `c7afeea`。
- 在行号 `mousedown` 选中整行的基础上增加 window `mousemove` / `mouseup` 监听：向下或向上拖过多个行号时，按整行范围扩展选区；松开鼠标后清理监听；Shift 点击仍按原锚点扩展。
- 验证：本地与线上无头 Chrome 验证点击整行、复制、Shift 扩展、向下拖选与向上拖选；原有自动保存回归通过，无 console error。

### 功能迭代：新增中国少数民族语言（2026-12-22）

- 发布：`/work/markdowntopdf.cn/releases/20261221T161050Z`，`REVISION` 为 commit `b840b71`。
- 新增 4 个中国少数民族语言语言包与语言切换项：藏语 `བོད་སྐད` (bo)、维吾尔语 `ئۇيغۇرچە` (ug，RTL)、蒙古语 `Монгол хэл` (mn)、哈萨克语 `Қазақша` (kk)，每种均覆盖 117 个翻译键；全部使用中华人民共和国国旗标识（`CHINA_FLAG`）。
- 语言代码接入 `LanguageCode`、`LANGUAGE_DEFINITIONS`、`normalizeLanguageCode` 与 i18next resources；维吾尔语自动切换 `<html dir="rtl">`。
- 说明：这 4 个语言包为机器翻译后经人工修正关键术语；蒙古语、哈萨克语使用西里尔字母语言资源；藏文、维吾尔文使用其通行文字。
- 验证：`npm run build` 通过；locale 一致性测试 28 × 117 键通过；无头 Chrome 在本地、线上逐一验证 28 种语言的 html lang、方向、侧边栏文案与无横向溢出，及原多语言/自动保存回归。

### Bug修复：行号选区不再包含换行符（2026-12-22）

- 发布：`/work/markdowntopdf.cn/releases/20261221T172015Z`，`REVISION` 为 commit `e655245`（含 commit `c38dbbf` 的选区修复）。
- 修复：点击行号/行号拖选/Shift 扩展及键盘 `Ctrl+L`（非 macOS 为 `Alt+L`）选中整行时，不再把行尾换行符纳入选区；光标和当前行高亮留在被选中的行，不会跳到下一行；拖选上下方向与旧选区扩展逻辑同步适配。
- 验证：本地与生产无头 Chrome 实测单行选区、Shift 扩展、上下拖选、复制、Ctrl+L 选区均通过；编辑器/自动保存回归通过。

### 功能：登录后默认用户名水印（2026-12-22）

- 实现：`watermarkStore` 新增持久化 `autoUser` 标记和 `syncUserDefault()`，`App` 监听登录状态切换；登录用户默认启用“用户名”文字水印（`enabled=true, text=username`），退出登录时若仍为自动水印则恢复为关闭 + “机密”。
- 手动修改任意水印设置后清除 `autoUser` 标记，后续登录/刷新不会覆盖用户自定义；在线状态切换账号会更新为新用户名；水印设置的“重置默认”在登录时恢复为用户名水印。
- 验证：新增 `watermarkStore.test.ts`（登录默认水印、切换账号、退出清除、自定义保留、重置）；本地浏览器实测登录→预览水印→刷新→退出→第二账号登录→自定义修改→刷新；生产存储态验证登录水印显示、刷新保持及退出清除；所有单测、28 语言 i18n smoke、自动保存回归通过，无 console error。

### 功能迭代：帮助页面与服务协议（2026-12-22）

- 发布：`/work/markdowntopdf.cn/releases/20261221T173234Z`，`REVISION` 为 commit `2581782`。
- 新增 `/help` 帮助页面：快速开始、数据仅保存在当前浏览器 localStorage、内联 HTML 清洗、匿名统计、账号安全、PDF 本地生成及 FAQ。
- 新增 `/terms` 服务协议：服务内容、账号、使用规范、内容与知识产权、数据与备份、隐私与统计、免责声明、协议变更、适用法律和项目仓库联系方式；更新日期 2026-12-22。
- 抽取 `SiteFooterLinks`：首页、登录页、注册页、站点统计页和新增信息页的页脚统一展示「京ICP备16032693号-8 · 站点统计 · 帮助 · 服务协议」。
- 新增 51 个翻译键并覆盖全部 28 个 locale（现为 168 键）；新增 `HelpPage`、`TermsPage` 与 `InfoPageLayout`。
- 验证：构建通过；locale 一致性 28 × 168 通过；本地与生产无头 Chrome 验证首页/登录/注册/统计页页脚链接、/help 与 /terms 内容与互链、中英文切换、390px 移动端无横向溢出；i18n 与自动保存回归通过，无 console error。

### 功能迭代：隐私政策与语法示例更新（2026-12-22）

- 发布：`/work/markdowntopdf.cn/releases/20261222T015216Z`，`REVISION` 为 commit `93973ec`（含 `7b627de` 隐私政策与 `93973ec` 语法示例）。
- 新增 `/privacy` 隐私政策页（9 个章节）：浏览器本地数据、账号信息、匿名统计、数据使用、共享披露、保存与删除、用户权利、政策更新与联系方式；页脚统一加入「隐私政策」链接。
- 新增 22 个 privacy 翻译键，覆盖全部 28 个 locale（现为 190 键）。
- 更新默认 Markdown 示例：补充标题锚点、表格列对齐、KaTeX 行内/块级公式、`math`/`latex`/`katex` 围栏公式、Mermaid、脚注、`details/summary`、`kbd`/`sup` 内联 HTML 示例；修复原先 ```math 围栏未转成公式的问题（加入 `math` 别名）。
- 验证：干净 worktree 构建通过；全部单测（含新增 math fence 断言）、locale 28 × 190、i18n smoke、自动保存与富 Markdown 回归通过；本地与生产无头 Chrome 验证帮助/协议/隐私政策和页脚链接、示例预览渲染（KaTeX 3 处、Mermaid SVG、脚注、标题锚点、表格对齐）及移动端无横向溢出。

### 补丁：旧默认示例自动迁移（2026-12-22）

- 发布：`/work/markdowntopdf.cn/releases/20261222T015454Z`，`REVISION` 为 commit `b060b37`（含 `b8324bc`）。
- 修复既有浏览器本地 `mdp_workspace_v1` 中的旧默认示例不会显示新示例的问题：加载时若某篇文档内容与旧默认示例完全一致，则替换为新示例并写回 localStorage；改过的示例和其他文档不受影响，文档列表与当前文档 ID 保持不变。
- 验证：生产无头 Chrome 以旧示例种子加载 → 自动更新并持久化；其他自定义文档不变；编辑过的旧示例不被覆盖；所有测试与构建通过。


### 功能迭代：可选中文字的真文字 PDF（2026-12-22）

- 发布：`/work/markdowntopdf.cn/releases/20261222T015700Z`，`REVISION` 为 commit `8a46b8d`。
- 默认导出改为 **dompdf.js**（Web Worker + WASM）生成的矢量文字 PDF：文字可选中、复制、搜索；A4/12mm 边距；页脚 `${currentPage} / ${totalPages}` 页码；写入 PDF 标题等元数据；`tagged: true` 输出 Tagged PDF；`lang` 跟随当前界面语言。
- 分页：启用 `paginationRules.keepHeadingsWithNext`、`orphans/widows`；范围内 CSS 增加标题 `break-after: avoid`、代码块/表格/引用/图片/公式/Mermaid `break-inside: avoid`，表格跨页重复 `<thead>`。长代码块在导出前按行包成 `span.mdp-code-line`（`pdfDomFixes.ts`），避免 dompdf.js 在页底把一行代码从中间切开。
- 字体：首次导出按需加载并本地嵌入 Source Han Sans SC（`public/fonts/SourceHanSansSC-Regular.ttf`，OFL）与 KaTeX 的 20 个 TTF 字体子集；`fontConfig` 还注册相同的 700 字重以兜住粗体请求。`web/.gitignore` 放行 `public/fonts/`。
- 水印：把既有水印设置映射到 dompdf.js 的 `WatermarkConfig`（rgba 颜色、字号、角度、间距、粗体），作为每页真文字水印绘制；设置关闭或文案为空时不传。
- 回退：文字版管线任一步（字体加载、WASM 等）失败时，`EditorHeader` 捕获并回退到原 `generatePDF` 的 jsPDF + html2canvas 图片版，仍能下载 PDF。
- 修复一个 dompdf.js 分页陷阱：离屏导出容器使用 `position: fixed` 时第 2 页起内容全部空白，改为 `position: absolute; left: -10000px` 后 10 页长文正常。
- 验证：`tsc --noEmit`、`npm run build` 通过；新增 `textPdfOptions.test.ts`（`hexToRgba`、水印映射、KaTeX 字体文件名解析），加上既有 7 个测试文件共 8 个测试全部通过；`npx tsx --test ...`。
- 无头 Chrome（本地 dev、`vite preview`、线上 https://markdowntopdf.cn）加载含中文/表格/代码/KaTeX/Mermaid/脚注/60 节长文的文档，点击「下载 PDF」得到 10 页 167 KB PDF：`pdftotext` 可提取正文与页码，`pdfinfo` 显示 `Tagged: yes`、Title 为文档名，KaTeX 公式与 Mermaid 图可见；长表格（80 行）每页重复表头；60 函数长代码块按行断页、无行内截断；启用水印后水印文字出现在 `pdftotext` 输出且可视化正常。阻断 `/fonts/**` 请求时仍可下载 jsPDF 图片回退版。
- 已知限制：当前只嵌入 Source Han Sans SC + KaTeX 字体，其他非拉丁文字（阿拉伯语、泰语、印地语等）暂按回退字体处理；未提供自定义纸张、页边距、模板设置。

### 功能迭代：SEO 与 GEO（2026-12-22）

- 发布：`/work/markdowntopdf.cn/releases/20261222T020240Z`，`REVISION` 为 commit `4e3f20e`。
- 技术 SEO：新增 `robots.txt`（排除 `/api/`、登录、注册、统计、wasm 演示；公开页允许）、`sitemap.xml`（首页/help/terms/privacy，含 lastmod）、`og-image.png`（1200×630）；`index.html` 增加绝对 URL 的 Open Graph / Twitter 标签、canonical、robots 指令、WebSite / WebApplication / Organization JSON-LD 与 `<noscript>` 静态摘要。
- 动态页面元信息：`src/seo/pageSeo.ts` + `usePageSeo.ts` 按路由与语言更新 title / description / canonical / og / twitter / robots；登录、注册、统计和其他非公开路由设为 `noindex, follow`；帮助页注入 BreadcrumbList + HowTo + FAQPage，条款与隐私页注入 WebPage + dateModified。
- GEO（Generative Engine Optimization）：新增 `llms.txt`、`llms-full.txt`，包含站点事实、页面索引、支持语法、使用步骤、隐私说明和 FAQ，并附该文件在 `robots.txt` 中允许常见 AI 爬虫。
- 验证：构建、全部单测（含新增 `pageSeo.test.ts`、190 翻译键）、i18n smoke 通过；生产无头 Chrome 验证 5 条路由的 title/description/canonical/robots/JSON-LD、中英文切换；线上 `robots.txt`、`sitemap.xml`、`llms.txt`、`llms-full.txt`、`og-image.png` 均返回 200。

### 功能迭代：内容页预渲染（2026-12-22）

- 发布：`/work/markdowntopdf.cn/releases/20261222T020827Z`，`REVISION` 为 commit `be35d7a`；随后 Nginx 规则修正提交为 `5e52cef`。
- 构建时执行 `web/scripts/prerender-seo.mjs`：用 React SSR 生成 `/help`、`/terms`、`/privacy` 的中文静态 HTML，替换各页 title/description/canonical/OG/Twitter，并写入对应 JSON-LD；不执行 JavaScript 的爬虫也能读取正文。`web/package.json` 的 `build` 已包含该步骤。
- 预渲染输出为 `dist/<route>/index.html`。Nginx 的 `location /` 改为 `try_files $uri $uri/index.html /index.html;`，使 `/help` 以 200 返回静态 HTML 而不是 301 到 `/help/`，canonical 保持一致；已同步 `/etc/nginx/markdowntopdf.cn.conf` 并 reload。
- 验证：构建（含 prerender）通过；原始 curl 验证三个 URL 均为 200，HTML 有正确 title、H1、正文与 JSON-LD；生产无头 Chrome 验证预渲染后的 hydration/路由元信息、语言切换与结构化数据全部通过，原有单测/190 翻译键校验继续通过。

### 性能优化：首屏加载（2026-12-22）

- 发布：`/work/markdowntopdf.cn/releases/20261222T025249Z`，`REVISION` 为 commit `18ed5d5`。随后 Nginx 增加 `gzip_comp_level 6`（commit `9178a46`）。
- 入口 JS `index-*.js` 从 2.6MB（gzip 约 794KB）降至约 157KB（gzip 约 54KB）。路由页面、编辑器、Markdown 预览、PDF 生成器和 25 个非内置语言包全部按需加载；语言包仅内置 en / zh / zh-TW。
- 首屏 `index.html` 内置 `boot-screen`（样式内联），主脚本加载前即可绘制；App useEffect 挂载后移除。manifest + `modulepreload` 提前加载 Editor chunk；logo/favicon 由 96KB/45KB PNG/ICO 改用 4KB WebP。
- 验证：`npm run build`、全部单测通过；`npm run build` 输出中 Editor 等 chunk 分离正常；本地 preview 冷缓存无头 Chrome FCP 24–60ms、编辑器就绪约 100–140ms；生产 FCP 108–120ms、LCP 140ms（测试机网络下载 Editor 约 1.4s，缓存后更快）。i18n、样本预览、信息页、SEO、选区、富 Markdown PDF 导出回归全部通过。

### 功能迭代：编辑体验与验证（2026-12-22）

- 发布：`/work/markdowntopdf.cn/releases/20261222T030557Z`，`REVISION` 为 commit `d1994d5`（含 `a8684db` 的 PDF 书签/锚点/排版与 `75692ee` 的编辑状态优化）。
- 编辑体验：Tab/Shift+Tab 缩进、Cmd/Ctrl+S 立即保存、打开/新建/切换文档自动聚焦、工具栏操作保持选区与焦点、每个文档保留撤销历史与滚动位置（预览切换后也恢复）、工具栏本地化 aria-label 与 aria-pressed。
- 新增 `web/scripts/editor-experience-check.mjs`：基于 Chrome CDP 的编辑体验自动化，覆盖焦点、输入、撤销/重做、保存、Tab 缩进、Markdown 列表续行、搜索、工具栏、文档切换、预览切换共 27 个断言。测试设计、用例表与手工验收清单见 `docs/editor-experience-test-plan.md`。
- 验证：本地与生产自动化全部通过、0 console error；i18n、自动保存、行号选区、默认示例、信息页、SEO、`MarkdownDocument` 与全部单元测试回归通过。

### 质量验证：可用性、可靠性与持久性（2026-12-22）

- 验证对象：当前线上 `REVISION` `d1994d5`（release `20261222T030557Z`）。
- 新增 `web/scripts/availability-check.mjs` 与 `web/scripts/storage-reliability-check.mjs`；方案、场景与结果记录在 `docs/reliability-test-plan.md`。
- 可用性：`AVAILABILITY_ROUNDS=10` 探测 10 个入口共 100 次请求，100/100 通过；nginx 与 markdowntopdf 服务 active、`NRestarts=0`；SQLite `PRAGMA integrity_check` 为 `ok`，发布备份存在。
- 存储可靠性/持久性：18 项断言全部通过——400ms 防抖前刷新/跳转的 pagehide flush、配额失败提示与内存内容保留、恢复保存、1MB 文档跨刷新完整、损坏 JSON 安全回退、Chrome 完全重启后数据仍在；0 console error。
- 已知边界：损坏 localStorage 回退不保留坏数据备份；多标签页无冲突合并；清除站点数据/换设备会丢本地数据；无离线 Service Worker。


### 性能优化：文字版 PDF 的字体子集与按需回退（2026-12-22）

- 发布：`/work/markdowntopdf.cn/releases/20261222T031944Z`，`REVISION` 为 commit `3ec1ea8`（在 `a8684db` 书签/锚点/排版与 `75692ee` 编辑状态优化之后）。
- 背景：第一次真文字 PDF 导出需要加载 4.69MB 的 Source Han Sans 常规、10.59MB 的 Noto Sans SC 粗体、0.54MB JetBrains Mono 与 0.51MB KaTeX 字体；线上实测下载速率约 137 KB/s，字体加载约 42 秒。
- 方案：用 fontTools 生成「常用 3500 字 + 标点/假名/符号」子集 `SourceHanSansSC-Regular-Common.ttf`（2.04MB）与 `NotoSansSC-Bold-Common.ttf`（1.36MB），默认只加载它们。导出前用 `needsFullFontCoverage()` 对照子集 cmap（自动生成在 `pdfFontCoverage.ts`）；文档出现子集外、但完整字体包含的汉字时，自动改用完整字体（15.27MB 的常规+粗体），不会缺字。KaTeX 的隐藏 MathML 注记（含 `^`、`∫`、`∞` 等）通过 `collectCoverageText()` 排除，避免把整篇文档误判为需要完整字体。
- Nginx：`gzip_types` 增加 `font/ttf`；新增 `location /fonts/` 显式 `types { font/ttf ttf; }`、`Cache-Control: public, max-age=604800`（7 天）。备份 `/var/backups/markdowntopdf/nginx.conf.20261222T110244` 后替换、`nginx -t` 通过并 reload；线上 `/fonts/NotoSansSC-Bold.ttf` 返回 `content-type: font/ttf`、`content-encoding: gzip`。
- 验证：线上用 10 页长文导出（含公式、Mermaid、脚注、水印）请求的是 `*-Common.ttf` 字体，10 页、66 个书签、Tagged PDF 正常；含生僻字「龘靐」的文档自动使用完整字体且可提取。`tsc --noEmit`、`npm run build` 与 9 个测试文件通过（`MarkdownDocument.test.ts` 需用 CSS import stub loader 绕过其 CSS 导入，属于并行提交的测试环境问题）。
- 剩余：子集之外字符会回退到较大的完整字体（首次较慢，HTTP 缓存 7 天）；KaTeX 仍加载完整的 20 个字体；尚未覆盖阿拉伯语、泰语、印地语等非 CJK 字体。

### 功能：集成 Excalidraw 画图能力（2026-12-22）

- 发布：`/work/markdowntopdf.cn/releases/20261222T032437Z`，`REVISION` 为 commit `deaf2b7`。
- 编辑器顶部新增「画图」按钮，按需加载 Excalidraw；导出为 PNG 后以 Markdown 引用式图片插入光标处（PNG data URL 定义放在文档末尾）。每个文档在 `mdp_drawing_scene_v1:<documentId>` 记住最近一次场景。画板界面语言跟随站点语言，28 种界面语言的 6 个 `drawing.*` 文案已补齐。
- 安全：sanitize 只为 img src 增加 data 协议，`transformImageUri` 仅放行 `data:image/png;base64` 的严格形状；其他 URL 保持默认过滤。
- 构建：新增 DrawingModal 懒加载 chunk 1.14MB（gzip 360KB）与 CSS 145KB（gzip 23KB），入口 JS 仍约 149KB。固定 `@types/d3-dispatch@3.0.6` 兼容 TS 4.9。
- 验证：`web/scripts/drawing-integration-check.mjs` 19 个断言本地与线上均通过（0 console error）；覆盖懒加载、中文工具栏、空画布提示、鼠标拖拽矩形、引用插图、预览解码、PDF 图像、刷新持久化、场景恢复。`editor-experience-check`、`mdp-md-format-test`、smoke、selection、默认示例、信息页、SEO、i18n 回归与全部单元测试通过。线上冷启动首次 PDF 等待超过 30s，放宽到 120s 后通过。


### Bug修复：工具栏连续点击不再嵌套 Markdown 语法（2026-12-22）

- 发布：`/work/markdowntopdf.cn/releases/20261222T033003Z`，`REVISION` 为 commit `e5a1229`。
- 原因：旧实现把光标/选区停在刚刚插入的语法的里面（如 `**|**`、`[|](url)`），没有选区时连续点其他工具栏按钮会把新语法包在旧语法里，最终得到类似 `[> 1. - \`***### ## # ***\`](url)` 的嵌套垃圾。
- 行内格式（粗体、斜体、行内代码、链接、图片、代码块）：无选区时插入占位文字并选中它（`**text**`、`[text](url)`、`![alt](url)` 等），输入会直接替换占位文字；若紧接着再点另一个行内按钮且选区仍是刚才的占位文字，则整段替换为新的格式（后点的生效），不会叠加；选区跨过块级格式后会映射 pending 占位区间。
- 块级格式（标题 1–3、引用、无序/有序列表）：改为按所选行修改行首前缀；同级标题/列表再次点击可关闭，切换标题级别或列表类型不会叠语法；英文/中文 `1.` 列表重新编号；行变更只改前缀/后缀，保持选区映射合法。
- 验证：新增 `markdownLineTools.test.ts`（标题切换、引用/列表切换、多行有序列表）；10 个测试文件通过；`editor-experience-check.mjs` 全部通过；本地与线上无头 Chrome 复现原按钮序列，结果从嵌套垃圾变为 `### - > [text](url)`（后点的行内格式覆盖、无 `### ##` 或 `> 1.` 嵌进链接文字），并确认插入占位文字/替换、标题切换、列表切换、多行列表等 15 个断言。

### 页面文案：页脚 slogan（2026-12-22）

- 线上发布 `20261222T033003Z`，`REVISION` 为 commit `e5a1229`，包含 `58b539a`「增加本地化页脚 slogan」与 `e5a1229` 工具栏格式修复。
- `SiteFooterLinks` 在 ICP/帮助等链接上方新增 slogan；简体中文按原文使用「本地运行，不经过 AI，这里是你的思考领地。」，28 种语言均有对应 `footer.slogan` 文案；首页 footer 上下间距略增。
- 验证：本地 clean worktree 与线上均通过页脚检查——7 个页面均显示 slogan、位于 ICP 之前、28 种语言切换均显示对应文案、英文链接未受影响、375px 移动端无横向溢出、0 console error；`locales.test.ts`（28 种语言 × 197 键）、信息页与编辑体验回归通过。

### 功能：工具栏字号缩放（仅编辑器文字，2026-12-22）

- 首版发布：`/work/markdowntopdf.cn/releases/20261222T033703Z`（`aa0afe3`）曾把字号控制实现为全站 root font-size 缩放；需求澄清后已更正为只缩放编辑区文字。
- 更正发布：`/work/markdowntopdf.cn/releases/20261222T035206Z`，`REVISION` 为 commit `4439611`。
- 编辑器工具栏最右侧新增字号控件：`A−` / 当前百分比 / `A+`，范围 80%–200%、每次 10%；点击百分比恢复 100%，到达上下限时对应按钮禁用。`aria-label`、`role=group`、`aria-live` 覆盖全部 28 个 locale（4 个翻译键，现为 194 键）。
- 实现：`fontScaleStore` 持久化到 localStorage `mdp_font_scale`；启动时 `main.tsx` 在渲染前应用。`applyFontScale` 只在 documentElement 设置 CSS 变量 `--mdp-editor-font-scale`；仅 CodeMirror `.cm-editor` 字号用 `calc(14px * var(...))`、行号用 `calc(12px * var(...))`。其他界面、预览和标题不读取该变量，字号都不变（110% 时预览仍为 16px、h1 仍为 30px）；字号变化后 `requestMeasure` 重测。
- PDF：不再改动 root font-size，无需导出时临时中和；140% 下导出仍为 10 页、66 个书签，与 100% 时一致。
- 验证：`fontScaleStore.test.ts` 增加断言（scale 写入编辑器 CSS 变量、`style.fontSize` 不变）；11 个单测文件通过；`tsc --noEmit`、`npm run build` 通过；本地与线上无头 Chrome：100%→110% 时 CM 字号 14→15.4px、root font-size 保持空、body 16px、sidebar 14px/256px、文档标题 18px 不变，预览 16px/h1 30px 不变；110% 重载保持；200% 时编辑器 28px 且按钮禁用，80% 边界同样禁用。
### 统计接入：百度统计（2026-12-22）

- 发布：`/work/markdowntopdf.cn/releases/20261222T033919Z`，`REVISION` 为 commit `3c0abcf`（含 `0705832` 百度统计接入、`4b2ac40` SPA 页面浏览修复，以及并行提交的字体缩放 `ee237b3`）。
- 在 `web/index.html` 注入百度统计（`hm.baidu.com/hm.js?d721598ca0c834e898acf6f6c8447267`）：仅 `markdowntopdf.cn` / `www.markdowntopdf.cn` 且无 Do Not Track 时加载；设置 `_setAutoPageview=false`，由 SPA 路由切换通过 `_hmt.push(['_trackPageview', path])` 手动上报，`/stats` 页面排除；回退到被排除页面时仍会正常计数。
- 隐私政策新增「第三方访问统计」章节（28 种语言），说明百度统计可能采集的数据及 DNT 行为；README 与 LLM 站点说明同步更新。
- 验证：本地队列断言（初始 `/`、点击 `/help`、`/stats` 排除、back 后再次计数）通过；线上确认 hm.js 加载、初始仅 1 次 hm.gif、`/help` 新增 1 次、`/stats` 不计数、隐私页显示第三方统计说明、DNT 下不发任何百度请求；0 console error。locale 测试（203 键）、信息页、SEO、smoke 回归通过；测试产生的 4 条第一方统计事件已清理。

### 功能：离线使用与 PWA（2026-12-22）

- 发布：`/work/markdowntopdf.cn/releases/20261222T035206Z`，`REVISION` 为 commit `4439611`（包含 `0029f02` 离线支持，以及并行的字号作用范围修复）。
- 新增 `web/scripts/generate-offline.mjs` 在 `vite build`/prerender 后生成 `dist/sw.js` 与 `dist/offline-manifest.json`：预缓存 345 个 URL、19.3MB 静态资源（HTML、JS、CSS、图片、KaTeX 与 common CJK 字体），不预缓存两个 full-coverage CJK 字体（运行时按需缓存）。
- Service Worker：安装 8 并发 fetch 并 `skipWaiting`；激活清旧缓存并 `clients.claim`；导航网络优先+SPA 回退 `/index.html`，同源静态 Cache First，绕过 API/health/自身；版本为内容 hash。`main.tsx` 在页面 load 后注册，不阻塞首屏。
- PWA：新增 `manifest.webmanifest`（192/512 图标、Apple touch icon）与页面 manifest link；离线提示条（28 语言）。Nginx 新增 `/sw.js` no-cache 与 `.webmanifest` MIME，备份原配置至 `/var/backups/markdowntopdf/nginx.conf.20261222T115200` 后 reload。
- 验证：`web/scripts/offline-check.mjs` 20 个断言本地与线上全部通过（Service Worker 控制页面、345 URL 预缓存、断网刷新、KaTeX/Mermaid 离线渲染、离线编辑自动保存、离线 PDF 文本可提取、离线 `/help`、恢复网络提示消失、0 console error），Chrome installability errors 为空；locale（204 键）、信息页、SEO、编辑体验回归通过。测试产生 2 条 page_view 已清理。

### 布局：统一页脚并压缩编辑区占用（2026-12-22）

- 发布：`/work/markdowntopdf.cn/releases/20261222T040723Z`，`REVISION` 为 commit `3a14fbb`。
- 新增 `SiteFooter` 共享页脚容器（白底、顶部细线、统一 `py-1.5`），首页、帮助/条款/隐私、登录、注册、统计页全部改用同一组件；Home/Info/Stats 用 flex 列撑开剩余高度，Login/Register 用 flex 容器把原有表单保持居中，并把页脚固定在底部。
- `SiteFooterLinks` 改为单行换行排布：slogan、ICP、站点统计、帮助、服务协议、隐私政策在同一行开始；桌面高度从原双行降到 33px，375px 下 77px；均无横向溢出。首页 1440×1000 视口下编辑器容器 840px。
- 验证：7 个页面的 footer class / 内容 / 高度完全一致，短页页脚在视口底部；移动端 4 页高度一致且无横向滚动；`editor-experience-check`、离线检查本地回归通过，0 console error。线上同套 footer 检查通过（测试产生的 11 条 page_view 已清理）。


### 功能：侧边栏「用 DeepSeek 继续讨论」链接（2026-12-22）

- 发布：`/work/markdowntopdf.cn/releases/20261222T041255Z`，`REVISION` 为 commit `26aa2e4`。
- 侧边栏底部（保存提示上方）新增按钮链接：把编辑器中选中的文本（`editorSelection` 记录当前 CodeMirror view；无选区则用整个文档）编码成 `https://chat.deepseek.com/?q=...` 并在新标签页打开。该 `q` 参数当前会被 DeepSeek 前端读取并填入新对话输入框（未登录时经 sessionStorage `chat_url_prefill` 暂存、登录后恢复；该参数未官方文档化）。
- 长度保护：编码后总 URL 超过 6000 字符时（实测原站 7900 返回 200、8200 返回 414），将全文写入剪贴板、打开 `https://chat.deepseek.com/` 首页并显示提示；剪贴板失败则弹出只读 textarea 供手动全选复制。空文档与弹窗被拦截均有提示。默认只预填，不设置 `autosend`。
- 验证：新增 `deepseekLink.test.ts`（URL 编码、选区优先、长度边界）；12 个单测文件通过，`tsc --noEmit`、`npm run build` 与 `editor-experience-check.mjs` 通过；本地与线上无头 Chrome 验证：无选区发送全文、有选区只发选中文字、空文档提示、长文走剪贴板并打开首页、剪贴板被拒绝时弹出手动复制框；28 个 locale 一致性（211 键）通过。

### 页面适配：窄视口编辑头部抖动修复（2026-12-22）

- 发布：`/work/markdowntopdf.cn/releases/20261222T041622Z`，`REVISION` 为 commit `20ccbc8`（含 DeepSeek 继续链接等并行提交）。
- 现象：右侧打开 DevTools 后输入，header 在「正在保存…」与「已保存到本地 HH:MM」之间因文案宽度不同在单行/多行间切换，header 高度变化导致编辑器上下抖动。修复前 1100px 为 82↔106px，960px 为 126↔142px，900px 达 158px，800px 出现横向溢出。
- 修复（`EditorHeader.tsx`、`LanguageSwitcher.tsx`）：顶部行可换行，左侧 `flex-1 basis-[16rem]`；小于 xl 隐藏按钮文字和语言名但保留 aria-label/title；状态文本 nowrap，静态“Markdown to PDF”状态字样仅在 xl 显示；窄视口 p-3。
- 修复后：1440px header 82px；1100–900px 70px；860–700px 稳定 114px；所有测试宽度保存状态切换时高度不变、无横向溢出；900px 下 28 种语言全部稳定。
- 验证：`web/scripts/responsive-layout-check.mjs` 37 断言本地与线上通过；编辑体验、i18n、离线检查回归通过。测试产生的 49 条 page_view 已清理。

### 功能：思维导图（2026-12-22）

- 首次发布 `20261222T042854Z`（`REVISION 40fcaf2`），随后修复 `20261222T043155Z`（`REVISION a738c96`）：两者合并后的线上版本包含「思维导图」视图。
- 编辑器视图栏新增「思维导图」：按标题/列表结构在浏览器内用 Markmap 生成可交互导图；支持缩放、折叠、适配视图、下载 SVG、空状态与错误状态。原有 Mermaid `mindmap` 代码块仍可在预览/PDF 中渲染。
- 新增依赖 `markmap-lib@0.18.13` / `markmap-view@0.18.13`，`MindMapView` 懒加载 chunk 370KB（gzip 147KB），首屏不下载；28 种语言新增 5 个 `mindmap.*` 文案。
- 安全：Markmap 的 markdown-it 设 `html:false` 且不启用 checkbox HTML 插件；压平列表空容器节点；测试覆盖 `<script>`/`<img onerror>` 不执行。
- 稳定性：快速切换视图会触发 Markmap ResizeObserver 在销毁后的 D3 `SVGLength NotSupportedError`；已在 `<svg>` 加初始 `viewBox="0 0 800 600"`，并把 10 次快速切换加入回归。
- 验证：`web/scripts/mindmap-check.mjs` 27 断言本地与线上通过；编辑体验、Markdown/PDF、i18n、响应式、离线回归通过，0 console error。离线预缓存增至 347 URL / 19.7MB。

### 页面适配：移动端（<1024px）侧栏抽屉与单行横滑工具栏（2026-12-22）

- 范围：320–1023px 的手机与竖屏平板；≥1024px 保持静态 256px 侧栏。`EditorHeader` 在 `<1024px` 增加菜单按钮，侧栏改为从行首滑出的抽屉（遮罩、关闭按钮、Esc、焦点移入/回到菜单按钮、Tab 循环、`role=dialog` + `aria-modal`）；新建/切换文档与登录后自动收起。RTL 语言下抽屉从右侧滑出。遮罩/抽屉 `z-[60]` 高于全屏编辑（`z-50`），全屏时同样可用。
- 顶栏：窄屏只显示图标按钮（保留 `aria-label` / title），`<sm` 的语言下拉改为视口内 fixed 面板；视图切换栏与格式工具栏 `<lg` 单行横向滑动（隐藏滚动条、不换行），`lg` 恢复换行；视图按钮窄屏 `px-2 py-1.5`，390px 中文 5 个按钮完整可见。
- 触屏与视口：`pointer: coarse` 下顶栏/语言/菜单/工具按钮最小高度 44px；首页 `.app-height` 用 `100dvh`（`100vh` 回退）；viewport 增加 `interactive-widget=resizes-content`；`.modal-content` 限高 `calc(100dvh - 2rem)` 并可滚动；手机下删除文档按钮不再依赖 hover。
- 验证：`npm run build` 通过；`responsive-layout-check.mjs` 37 → 141 断言，Vite dev 与 build 产物 preview 均通过——320/360/375/390/414/430/640/768/1023 九档宽度 header 稳定、无溢出、可访问名称、触控 ≥44px；≥390px 时 5 个视图按钮无需横滑；390px 下 28 语言无溢出、RTL 抽屉、抽屉/语言菜单交互、5 个内容与登录注册路由无溢出；1024px 恢复静态侧栏；0 console error。
- 回归：export-all 31、editor-experience 27、mindmap 28、offline 21、drawing 19、storage-reliability 18 断言均通过；14 个单测文件通过。文档见 `docs/responsive-layout.md`，README 新增「手机端」小节。
- 发布：`/work/markdowntopdf.cn/releases/20261222T050203Z`，`REVISION` 为 commit `a57590a`（含移动端适配与前置 export-all 提交）。
- 线上验证：发布后 `REVISION` 一致、`/health` 返回 200；同套 `responsive-layout-check.mjs` 141 断言在 `https://markdowntopdf.cn` 通过，0 console error。测试产生 85 条 page_view 与 1 条 new_document 已清理（site_events 恢复为 179 条、max id 179）。

### 功能：导出全部 Markdown 数据（2026-12-22）

- 发布：`/work/markdowntopdf.cn/releases/20261222T044359Z`，`REVISION` 为 commit `f6339a9`。
- 侧栏「新建 Markdown 文档」下方新增「导出全部 Markdown」：一键下载 `markdowntopdf-markdown-YYYY-MM-DD-HHmm.zip`。ZIP 内每篇本地文档一个 `.md`（UTF-8，正文原样），按侧栏同顺序（updatedAt 从新到旧），另附 `manifest.json`（format/version/exportedAt 与每篇 fileName、id、title、contentLength、createdAt、updatedAt）。
- 导出读取 store 的当前内容，刚输入、尚未等到 400ms 自动保存的内容也会被导出；文件名清理非法字符并截断、空标题用当前语言的「未命名文档」、重名追加 ` (2)`/` (3)`、Windows 保留名加 `-document`。
- 实现：`web/src/utils/exportDocuments.ts` + `Sidebar.tsx` 按钮/状态/反馈；28 语言新增 5 个 `documents.export*` 文案；`fflate@0.8.2` 改为直接依赖并动态加载（独立 chunk 31.5KB / gzip 12.05KB，首屏不下载，离线预缓存自动包含）；Blob URL 下载，导出期间禁用避免重复点击，不经过网络上传。
- 验证：单测 `exportDocuments.test.ts`；浏览器端 `web/scripts/export-all-check.mjs` 30 断言（ZIP 内容/条目/逐字节一致、重名与非法文件名、空标题、manifest、反馈、重复导出、刚输入未自动保存内容、0 console error）在干净构建本地与线上均通过；locale parity 221 键、响应式、编辑体验、离线、思维导图回归通过。离线预缓存增至 348 URL / 19.8MB（Cache Storage 349 含 manifest）。
- 本轮线上测试产生 1 条 page_view 已清理（保留此前已有的 site_events #177）。

### 产品：暂时隐藏站点统计展示（2026-12-22）

- 发布：`/work/markdowntopdf.cn/releases/20261222T050919Z`，`REVISION` 为 commit `e53d2b0`。
- 新增 `web/src/config/features.ts` 的 `SHOW_SITE_STATS` 开关（当前 `false`）：页脚不渲染「站点统计」链接，帮助页移除仪表盘入口，访问 `/stats` 用 `<Navigate to="/" replace />` 回到首页。匿名事件采集与 `/api/stats/*` 后端接口保持不变；开关改回 `true` 即恢复入口、链接和仪表盘。
- `web/public/llms.txt` / `llms-full.txt` 删除 `/stats` 页面入口链接与过期 Baidu 例外措辞；README 的「站点统计」小节注明开关。
- 验证：`npm run build` 通过，14 个单测文件通过；本地与线上 CDP 检查首页/帮助页无 `/stats` 链接、`/stats` 重定向到 `/` 并显示编辑器、`/api/stats/summary` 仍返回 200。线上检查产生的 3 条 page_view 已清理（site_events 恢复 182 条）。

### 功能：思维导图节点编辑并回写 Markdown（2026-12-22）

- 发布：`/work/markdowntopdf.cn/releases/20261222T053147Z`，`REVISION` 为 commit `210b6ef`。
- 「思维导图」支持选中高亮（`map.setHighlight`）、双击或按钮「编辑节点」、「添加子节点」、「删除节点」；改写直接回写 Markdown 原文并触发既有自动保存。保留标题 `#` 前缀、ATX 收尾 `#`、列表缩进/编号/任务标记及行内 Markdown；根节点和表格/代码块/图片/Setext 标题等非标题/列表节点只读。
- `MindMapView` 引入 Markmap `sourceLines` 插件与 `mindmapEditing.ts`：用 `payload.lines` 定位源行；标题 section 边界由 markdown-it heading token map 计算（覆盖 Setext 标题与 fenced code 里的伪标题）；删除标题会删除完整子树。添加子节点尝试标题/列表候选并重新解析验证，只有保留所有既有节点且 +1 的候选才写回，避免 Markmap 的混合标题/列表限制导致节点消失；无候选时显示写回失败。
- 双击用 `onDoubleClickCapture`（Markmap 在 foreignObject 上 stopPropagation）；弹窗支持 Enter/取消/Escape/空输入禁用；28 语言思维导图文案从 5 增至 15（总键数 231）。
- 同时修复前版 `<svg viewBox="0 0 800 600">` 导致 `fit()` 按 client rect 算缩放但固定 viewBox 再缩放的错位：改为数值 `width="800" height="600"`，仍避免快速切换销毁时 D3 `SVGLength NotSupportedError`。`MindMapView` 懒加载 chunk 376.72KB（gzip 149.11KB）。
- 验证：`mindmapEditing.test.ts` 通过；`mindmap-edit-check.mjs` 33 断言、`mindmap-check.mjs` 27 断言本地与线上通过；editor-experience、responsive（28 语言/窄屏）、offline 回归通过；locale parity 231 键；0 console error。线上测试产生 2 条 page_view 已清理（保留既有事件 #178–#182）。


### 功能：编辑器粘贴图片（2026-12-22）

- 发布：`/work/markdowntopdf.cn/releases/20261222T060156Z`，`REVISION` 为 commit `20f9bb6`。
- 在编辑模式下监听 CodeMirror 的 `paste` 事件：通过 `getClipboardImageFiles()` 读取 `clipboardData.files`（回退 `items`），识别 `image/*` 或常见图片扩展名；若剪贴板同时带非空 `text/plain` 则交还普通文本粘贴。截屏/复制图片没有纯文本，会被识别为图片。
- 图片通过 `FileReader.readAsDataURL` 转 data URL；在光标处（有选区则替换选区）插入 `![alt][mdp-paste-…]`，并把 `[mdp-paste-…]: data:image/...` 追加到文档末尾（与画图引用定义一致），一次可粘贴多张；插入后光标放到图片块后。预览、导出与刷新后仍有效。
- 单文件上限 2MB（base64 仍受 localStorage 容量约束）；超过时底部错误提示，不修改文档；读失败同样提示。alt 使用文件名去扩展名，空则用工具栏 Image 的本地化文案。新增 2 个翻译键，28 个 locale 保持一致。
- 验证：新增 `pasteImage.test.ts`（alt 转义、剪贴板文件提取、单/多图插入、选区到文末替换、引用定义与光标位置）；本地与线上无头 Chrome 验证合成 ClipboardEvent 与真实 Ctrl/Cmd+V 粘贴、选区替换、多图、只文本粘贴不受影响、超 2MB 提示、预览渲染插入的 data 图片；`tsc --noEmit`、`npm run build`、全部单测与既有编辑体验检查通过。
- 已知：不支持在预览模式直接粘贴（需在编辑模式使用）；未实现拖拽图片文件；图片内嵌 base64 会使文档快速占用 localStorage 配额。

### 功能：预览中点击已插入画图并原地编辑（2026-12-22）

- 首次发布 `20261222T060410Z`（`REVISION 8d907c8`）；随后与并行提交的「编辑器粘贴图片」合并，最终线上版本为 `20261222T060556Z`（`REVISION 2ce6051`），同时包含画图编辑与粘贴图片。
- 预览中的画图图片右上角显示「编辑画图」按钮；点击打开对应 Excalidraw 场景（弹窗变为编辑模式，按钮为「更新图片」），保存后使用 `replaceDrawingReferenceData` 原地替换同一 `mdp-drawing-…` 引用定义的 PNG data URL，不新增图片，也不改变图片引用、alt 或位置。
- 场景绑定：保留文档级最近场景 `mdp_drawing_scene_v1:<documentId>` 供新建画图，另为每张新画图保存 `mdp_drawing_scene_v1:<documentId>:<label>`。旧图片无专属场景时回退文档最近场景并显示提示，关闭/保存后绑定；没有场景时从空白画板开始并提示。
- `MarkdownDocument` 用 remark 插件给 `imageReference` 传入 drawing label，sanitize 白名单接受 `data-drawing-label`/`dataDrawingLabel`；仅 preview 包裹可点击按钮（PDF 无按钮），按钮带可访问名称与「编辑画图」徽标。`MarkdownPreview` → `Editor` → `DrawingModal` 传递 `drawingSession` 与 `onEditDrawing`；`DrawingModal` 的 `onInsert` 改为返回 boolean，写回失败保持弹窗并显示 `drawing.writeFailed`。
- 28 语言新增 6 个画图编辑文案；新增 `drawingReferences.test.ts`、`MarkdownDocument.test.ts` 覆盖，以及 `drawing-edit-check.mjs` 23 断言（点击图片→编辑→画第二矩形→原地更新→验证引用与原数据 URL 改变、per-image scene 2 个矩形→模拟 legacy 场景回退提示与重新绑定）。
- 验证：干净构建及线上通过 `drawing-edit-check` 23、`drawing-integration-check` 19、`MarkdownDocument.test.ts`、`drawingReferences.test.ts`、`pasteImage.test.ts`；editor-experience、mindmap、offline、responsive 回归通过，0 console error。线上测试产生的 page_view 已清理（保留既有 #183–#184）。

### 修复：默认语言跟随系统语言（2026-12-22）

- 发布：`/work/markdowntopdf.cn/releases/20261222T061822Z`，`REVISION` 为 commit `a0527bd`。
- 原因：`i18next-browser-languagedetector` 的 `caches: ['localStorage']` 会把首次自动检测到的语言也写进 `i18nextLng`，之后系统/浏览器语言改变时仍会优先读这个自动缓存，表现为“默认语言不是系统语言”。
- 修复：`web/src/i18n/config.ts` 将检测器 `caches` 设为 `[]`。检测顺序仍为 `localStorage → navigator.language → html lang`；未手动选择时每次加载都按当前系统语言；只有用户通过语言切换器（或 `utils.changeLanguage`）主动选择时才写入 `i18nextLng`，清除该键后重新跟随系统。
- 新增 `web/scripts/language-default-check.mjs` 11 断言：无存储时首次加载为系统语言（ja-JP）、不写 localStorage；未手动选择时切换系统语言并刷新会跟随新语言（fr-FR）且仍不写存储；手动选项（es）写入 `i18nextLng` 并在系统语言变为 de-DE 后保持；移除键后重新跟随系统（de-DE）。
- 验证：`tsc --noEmit`、`npm run build`、干净 worktree 构建；28 locale parity（239 键）、responsive（含 28 语言/手机/RTL）通过；`language-default-check` 本地干净构建与线上通过，0 console error。文档更新 `README.md` 与 `web/src/i18n/README.md`。


### 功能：演示模式（Slides）与结构化内容抽取（2026-12-22）

- 发布：`/work/markdowntopdf.cn/releases/20261222T062058Z`，`REVISION` 为 commit `eb706ff`（功能提交 `f7d0416`，后附移动端 view bar 适配与 README）。
- 编辑器顶部新增「演示」标签；进入 fixed 全屏 16:9 画布，支持方向键 / PageUp/PageDown / 空格 / Shift+空格 / Home/End 翻页、Esc 退出、底部翻页按钮与浏览器 Fullscreen API；`ResizeObserver` 保持画布 16:9 并随视口缩放；body 滚动锁定与退出恢复。
- 内容抽取（`slidesExtraction.ts`，纯函数 `extractSlides`）：
  - 先剥离代码块外的引用定义（画图/粘贴图片的大 base64 不参与分页），按页回填且只回填本页出现 `[label]` 的定义；跨页引用仍可渲染；
  - 显式分页：`<!-- slide -->`，或多条顶层 `---`/`***`/`___`；有标题时单条 `---` 当作普通水平线（默认文档防误切），无标题时单条也分页；
  - 标题分页：取出现次数最多的标题层级，所有 `<=` 该层级的标题均是边界（默认文档 11 页：H1 封面 + H2 节页 + 10 个 H3 内容页）；没有重复层级时取最深层级（`# Deck` + `## Section` 得两页）；无标题按顶层块分组；
  - 长节：正文超过 600 非空白字符则在顶层块边界拆页、重复标题并标记 `continued`；围栏代码块不拆、单块过大保留；
  - 复用 `MarkdownDocument` 渲染表格/代码/KaTeX/Mermaid/脚注/图片；大块内容兜底可滚动。
- 同时修复预览图片 data URL 白名单：从仅 PNG 改为 png/jpeg/jpg/gif/webp/bmp/avif（SVG 仍拒绝），使粘贴的 JPEG/WebP 图片在预览与幻灯片中正常显示。
- 响应式：新增第六个视图按钮后 390px 下会溢出；为 `.editor-view-bar` 增加窄屏紧凑字号/内边距并保持按钮 44px 最小宽（不影响格式工具栏），responsive 回归通过。
- 验证：新增 `slidesExtraction.test.ts`（空文档、主导层级、单/多分隔线、注释分隔、围栏隔离、引用定义回填、长节拆页、无标题块分组、代码空白保留）；全部 18 个单测文件通过；`tsc --noEmit`、build、editor-experience 与 responsive 回归通过；本地与线上无头 Chrome 通过 23 断言（默认 11 页、键盘/按钮、16:9、body 锁定、Esc 回归、3 页显式分隔与跨页图片定义、空状态、深标题层级回退）。详见 `docs/slides.md`。


### 功能：5 套可选幻灯片样式模板（2026-12-22）

- 发布：`/work/markdowntopdf.cn/releases/20261222T062934Z`，`REVISION` 为 commit `7cd4c47`。
- 演示界面右上角新增调色板「主题」菜单：经典 Classic（白/蓝，默认）、午夜 Midnight（深蓝/浅色字/蓝色强调）、纸感 Paper（米色衬线字/焦糖色）、薄荷 Mint（浅绿/深绿）、极光 Aurora（深紫渐变/青色强调）。
- 主题以 `.slides-canvas.slides-theme-<id>` 的 CSS 变量驱动背景/渐变、标题/正文/弱化文字、强调色、边框、表头、代码背景等，并对 MarkdownDocument 的 Tailwind 颜色类做覆盖；Paper 切换为宋体/衬线字体；代码块在所有主题保留浅色表面 + GitHub 高亮，暗色主题 Mermaid 加浅色底板。
- 选择立即生效并写入 `localStorage` 的 `mdp_slides_theme_v1`，下次进入演示/刷新后沿用；非法值或存储不可用回退 Classic。菜单含 3 色色样、选中态（menuitemradio / aria-checked），Esc 先关菜单（不会退出演示），点击外部关闭，选中项自动聚焦。
- 新增 `slideThemes.ts` / `slideThemes.test.ts`；28 语言新增 6 个主题文案键（共 253 键）；全部 19 个单测文件、tsc、build 通过；本地与线上无头 Chrome 验证主题菜单五项、选中态、Esc 优先级、五套主题即时生效、离开/刷新保持、Midnight 背景/标题色、Paper 衬线字体、深色主题代码块与行内代码对比度。

### 功能：页脚「问题反馈-盗愚斎」链接（2026-12-22）

- 发布：`/work/markdowntopdf.cn/releases/20261222T064251Z`，`REVISION` 为 commit `69f3bb3`。
- 在共享页脚（`SiteFooterLinks`，首页编辑器、帮助、协议、隐私、登录/注册页通用）末尾新增外链「问题反馈-盗愚斎」，链接为 `https://daoyuly.cn/2026/…(2026-12-21)-…/`（与需求原文一致；URL 已验证返回 200）。使用 `target="_blank"` 与 `rel="noopener noreferrer"`。
- 28 个 locale 的 `footer.feedback` 文案按需求原文固定为同一个名称，locale 键数 254；README 功能列表同步说明。
- 新增 `web/scripts/footer-feedback-check.mjs` 16 断言：首页链接文字/href/target/rel、只出现一次、既有链接保留；`/help`、`/terms`、`/privacy`、`/login`、`/register` 共享页脚；390px 宽度无横向溢出；0 console error。本地干净构建与线上通过；responsive 28 语言回归通过；测试设置 DNT，未新增 site_events（基线 #189）。

### 性能优化：恢复 Editor modulepreload 与视图意图预取（2026-12-22）

- 发布：`/work/markdowntopdf.cn/releases/20261222T070232Z`，`REVISION` 为 commit `2f61bc1`。
- 发现：`scripts/prerender-seo.mjs` 通过 `manifest['src/components/Editor.tsx']` 找入口，但当前 Vite manifest 将动态入口输出为 `_Editor-<hash>.js`，导致 `dist/index.html` 实际没有 Editor 的 `modulepreload`（仅 vendor）。首页只能等主脚本执行后才发现 208KB gzip 的 Editor chunk。
- 修复：manifest 找不到 source key 时，按 `isDynamicEntry` + `/Editor-<hash>.js/` 文件模式定位；首页恢复 Editor `modulepreload`（信息页不注入）。Editor 的四个 lazy loader 提成具名函数；Preview/Slides/Mindmap/Drawing 按钮在 `onPointerEnter` / `onFocus` 时调用 `import()` 预取，不切换视图，不影响首屏懒加载边界。
- 验证：新增 `scripts/performance-check.mjs` 17 断言：HTML Editor preload、vendor preload 保留、四视图首屏未加载、缓存禁用下 Editor 请求早于 DCL、真实鼠标 hover preview 预取、键盘 focus 导图预取、不切换视图/重复下载、0 console error。本地干净构建与线上通过；editor-experience、mindmap、responsive、offline 回归通过。
- 基准（CDP `Network.emulateNetworkConditions`：1.6Mbps、100ms RTT、cache disabled，多次采样）：恢复 preload 后 editorReady 中位约 2.12s→2.01s；代价是首屏并发下载 Editor，应用内容首帧约 0.86s→1.15s、boot FCP 约 0.38–0.42s。若以后以 LCP 为唯一目标，可再做连接感知的 preload 开关。详见 `docs/performance.md`。

### 功能：web-lmstudio 文本协同与本地服务对话（2026-12-22）

- 将上一轮的设计提案 `Localist` 暂定名为 **web-lmstudio**，来源与设计文档位于 `web-lmstudio/`；构建产物作为同源静态子应用进入 `web/public/web-lmstudio/`，入口 `/web-lmstudio/index.html`，随主站 Vite 构建与离线 precache 一起发布（本轮 build：376 URL / 20.8 MB）。
- 编辑器视图栏新增「用 web-lmstudio 协同」：有选区发送选区、无选区发送全文。新标签页带 `session` + `editor` id；双方用同源 BroadcastChannel 交换 `context.request` / `context.update`，不把正文写入 storage/URL。多编辑器标签页按 `editorId` 隔离。
- web-lmstudio 显示 `EDITOR CONTEXT` 卡与快捷动作（润色 / 更简洁 / 提炼要点 / 续写 / 译成英文），回答提供「替换选区 / 替换全文」「插入到编辑器」。编辑器对 `apply` 校验文档 id、范围与 expected 快照：选择范围变化时唯一匹配替换、否则插入到当前光标；全文变了则拒绝覆盖；写入走 CodeMirror transaction（保留撤销栈）；成功后自动刷新上下文。文档切换/空文档/弹窗被拦截有对应提示。
- 本地模型：web-lmstudio 模型库的「LM Studio 本地服务」改为 `GET /models` → 选择模型 → 启用 → 真正 `POST /chat/completions`（SSE 流式、停止、首字/tok/s、错误块）；系统提示词与隐藏的 `<editor_context>` 随 messages 发送。未启用时保留原演示回复并明确标注；WebGPU 模型目录/下载/加载与 Chrome 内置 AI 对话仍未实现。Beta 默认隐藏 WebGPU 模型目录与下载/加载按钮（模型库显示“暂未开放”），设计预览通过 `?mode=design` 或 localStorage 标志开启。
- 新增：`web/src/utils/webLmStudioLink.ts`（+test）、`web-lmstudio/src/lib/editorBridge.ts`、`web-lmstudio/scripts/verify-editor-collab.mjs`；修改 `web/src/components/Editor.tsx`、`web-lmstudio/src/{store.tsx,views/ChatView.tsx,views/ModelsView.tsx,components/Inspector.tsx,components/TopBar.tsx,lib/reply.ts}` 等；28 个 locale 新增 9 个 `webLmStudio.*` 键（共 263 键）。
- 验证：主站 `npx tsc --noEmit`、`npm run build`（含 prerender、offline）通过；`editor-experience-check` 与 `responsive-layout-check` 通过（视图栏第 7 个动作使 <680px 该栏横向滑动，断言改为 ≥680px 不滚动）；vite preview 生产产物下 E2E 10/10 通过；`webLmStudioLink.test.ts`、locale parity 28×263 通过；web-lmstudio `verify-ui` 23/23、`verify-extension` 7/7；`verify-editor-collab.mjs` 10/10（选区打开 → 演示回复插入 → mock 本地模型流式 → 替换选区 → 刷新 → 全文 scope）；截图 `web-lmstudio/docs/screenshots/16-editor-entry.png`、`17-editor-collaboration.png`。设计与协议详见 `docs/web-lmstudio-integration.md`。

### 发布：web-lmstudio Beta（2026-12-22）

- **已上线**：`/work/markdowntopdf.cn/releases/20261222T074056Z`，`REVISION` = `3a0b70127e0e4772b1cccb14ad4b4b4f6cb529ae`（`feat: add web-lmstudio text collaboration beta`）。
- 发布前：`npm run build`（377 URLs / 20.9 MB，SW cache version `aa4cb2c54299`）、`tsc --noEmit`、locale parity 28×263、`verify-ui` 23/23（设计预览模式）、`verify-extension` 7/7、协同 E2E 10/10（开发服务器）、editor-experience-check、responsive-layout-check、offline-check 全部通过。
- Beta 默认隐藏 WebGPU 模型目录与下载/加载模拟按钮；模型库显示「浏览器内的模型下载，暂未开放」，对话顶部未连接本地服务时显示 BETA 提示，Onboarding 显示 Beta 范围。`?mode=design` / localStorage 设计预览标志保留原设计稿与测试路径。真实可用范围：编辑器文本协同 + LM Studio 本地服务（OpenAI 兼容 SSE）。
- 线上验收（DNT 开启）：`https://markdowntopdf.cn/` 编辑器出现「用 web-lmstudio 协同」；点击后新标签页为 `https://markdowntopdf.cn/web-lmstudio/index.html?session=…&editor=…#/chat`，`EDITOR CONTEXT` 卡拿到当前选区、创建「协同 · <文档名>」线程、显示 Beta 提示；模型库显示 Beta gate（1 个提示卡、0 个模拟模型行、2 个运行时卡）。子应用 HTML 200、SW 包含 26 处 web-lmstudio URL；HTTPS 页面可 `fetch` 本地 `http://127.0.0.1` OpenAI 服务（mock `/models` 返回 200）。

### SEO 优化：双语指南、结构化数据与运行时一致性（2026-12-22）

- 发布：`/work/markdowntopdf.cn/releases/20261222T083745Z`，`REVISION` 为 commit `647cf4f`。
- 审计：移动 Lighthouse SEO 100（改前/改后均 100），但覆盖之外仍缺：首页运行时无 H1/main；首页 JSON-LD 缺 WebPage/screenshot/softwareHelp/logo；`og:locale` 不随语言切换；sitemap 只有 4 个 URL，没有长尾检索落地页；静态 HTML 与运行时 meta 文案不一致。
- 内容：新增静态中英双语指南 `/guides/markdown-to-pdf/` 与 `/en/guides/markdown-to-pdf/`（三步 HowTo、支持格式表、文字版/图片版 PDF 区别、5 条排错建议、6 个可见 FAQ）；双向 hreflang + x-default、可见语言切换、面包屑、返回编辑器/帮助的链接。`sitemap.xml` 加入两页与 `xhtml:link`；`llms.txt` / `llms-full.txt` 收录；首页 noscript 增加中文指南内链；Vite 自动复制，离线预缓存自动包含。
- 语义/schema：首页 Editor 加唯一 `sr-only` H1；首页编辑列改为 `<main>`；首页 JSON-LD 加 WebPage，WebApplication 加 screenshot/softwareHelp/dateModified，Organization 加 512px logo；中英文 home meta 文案与静态 HTML/OG/Twitter/WebPage 统一（中文 desc 80 字符，英文 155）；`pageSeo.ts` 增加 `getOpenGraphLocale`，运行时语言切换同步 `og:locale`。
- 测试：新增 `web/scripts/seo-check.mjs` 168 断言（构建后静态 HTML/JSON-LD/canonical/robots/OG/hreflang/正文、sitemap URL 200、robots/llms、运行时 H1/main/中英文 title·description·og:locale·html lang）；新增 OG locale 单测。干净构建通过 pageSeo 单测、seo-check、language-default、editor-experience、responsive、offline；0 console error；Lighthouse SEO 1.0。
- 线上：`seo-check.mjs https://markdowntopdf.cn` 168 断言通过。首次线上运行发现自动化等待时机问题（`Page.reload` 后旧 `.cm-content` 让 title 先于懒加载 Editor 的 H1 被观察到），修正为等待标题和 H1 同时匹配（commit `9a968f8`）后通过；该提交仅改测试脚本。线上测试设置 DNT，site_events 无新增（基线 #217）。

### 功能：前端 Web 表格（Univer）（2026-12-22）

- 发布：`/work/markdowntopdf.cn/releases/20261222T093533Z`，`REVISION` 为 commit `592f494822d593e1d16ec7b16b5930037ff39fdd`。
- 确认范围：编辑器内 GFM 表格与独立页共用同一个本地 `SheetDoc`；GFM 表格只写回值和列对齐；不做多人实时协同，不做 `.xlsx` 导入/导出。
- 独立页 `/sheets`（新建/打开/复制引用/删除）与 `/sheets/:id`（Univer：公式、样式、合并、冻结、多 sheet）使用 IndexedDB `mdp_sheets_v1` 保存快照；`revision` 的检查与写入在同一个 IndexedDB transaction 内完成。同浏览器标签页通过 BroadcastChannel 更新，stale/conflict 时提示 reload。
- 编辑器格式工具栏新增「插入工作表」选择器，插入 `sheet` fenced block（id 引用 + 自动 GFM 回退表）；预览读取 SheetDoc 的 `preview` 显示，可点「打开编辑」进入独立页；PDF 继续走静态 SheetEmbed，不加载 Univer。
- 预览中 GFM 表格可「用表格编辑」：懒加载 Univer 弹层，保存时只写回值/列对齐，未改行与分隔行字节不变，CodeMirror transaction 保留撤销；公式只写回显示值并在保存前确认。
- Univer 核心 preset 按需加载：`SheetCanvas` chunk 6,135.00 kB（gzip 1,525.58 kB）、CSS 128.68 kB；首屏入口静态闭包不含 Univer。`generate-offline.mjs` 按 Vite manifest 排除 `@univerjs/*`、SheetCanvas、GfmTableEditorModal、SheetEditorPage，改为首次在线打开时运行时缓存；首次离线进入 `/sheets/:id` 由 `LazyLoadBoundary` 显示「无法加载工作表编辑器…」而非白屏。发布构建预缓存 390 URL / 21.0 MB（SW version `f5b5a0f1b08f`）。
- 发布前验证：`npx tsc --noEmit`、`npm run build`、全部相关单测、locale parity 28×313、`sheet-integration-check.mjs` 18 断言、offline-check 21 断言、editor-experience、responsive-layout 均通过。新增文档 `docs/web-sheet.md`、`docs/web-sheet-collaboration.md`。
- 线上验证：`current/REVISION` 与本地 HEAD 一致；`/health` 200，`markdowntopdf.service` active、`NRestarts=0`；`https://markdowntopdf.cn` 上 `sheet-integration-check.mjs` 18 断言全部通过（测试注入 DNT，site_events 无新增：views/visitors/pdf_exports/new_documents 仍为 107/57/6/105）；线上 `sw.js` 不含 SheetCanvas 或 `@univerjs` 预缓存条目。

### 兼容：说明文字粘连表头的 GFM 表格（2026-12-22）

- 发布：`/work/markdowntopdf.cn/releases/20261222T100923Z`，`REVISION` 为 commit `5fbe31e8f847557c5aed462e93f74b62f7caca8a`。
- 用户给出的块为 `兼容这种表格 | 异常 | 真正丢的东西 | 通常靠哪些机制接住 |`，下一行是 3 列分隔行。GFM 因为表头被切成 4 格、分隔行只有 3 格而把整块当普通段落；真正表头是「异常 / 真正丢的东西 / 通常靠哪些机制接住」，`兼容这种表格` 是说明文字。
- 新增 `normalizeGfmTableLeadIns`：对顶层、非围栏代码块、表头无开头 `|` 且恰好多一个前置单元格的行，在该单元格与表头之间的最后一个空白处换成换行（只换一个字符，字符串长度/源偏移不变）。`MarkdownDocument` 的预览、PDF、幻灯片，以及 `findGfmTables` 使用同一份派生文本；编辑器源 Markdown 不改写，普通 GFM 表格与无外框 `|` 表格保持原样。
- 验证：`gfmTables.test.ts` 覆盖精确输入、幂等、偏移、编辑写回、无外框和对齐表、围栏代码；`MarkdownDocument.test.ts` 覆盖段落 + 表格、单元格与编辑入口偏移；新增 `web/scripts/table-compat-check.mjs` 9 断言（真实 Chrome：预览、源内容未改写、无外框表格、GFM 表格编辑器打开）；`rich-paste-check` 27 断言、`sheet-integration-check` 18 断言回归通过；`tsc --noEmit` 与 `npm run build` 通过（390 URL / 21.0 MB，SW `9191774528d2`）。详阅 `docs/table-compat.md`。
- 线上验证：`table-compat-check.mjs` 9 断言通过，0 console error；`current/REVISION` 与 HEAD 一致，`/health` 200，service active、`NRestarts=0`。测试注入 DNT，site_events 前后均为 MAX(id)=219、COUNT=219，无新增。
- 发布备注：本机 `npm ci` 第一次因 `~/.npm/_cacache` 权限失败，使用可写的 `NPM_CONFIG_CACHE` 重试后成功；不是应用构建错误。

### 修复：演示中有序列表的自定义起始序号丢失（2026-12-22）

- 发布：`/work/markdowntopdf.cn/releases/20261222T103025Z`，`REVISION` 为 commit `a5e2e7da5056d75b4ad41a14d25482b14386208c`。
- 现象：以 `5. 第五项` 开头的 Markdown 有序列表，在「演示」里显示为 `1.`，没有按 5、6、7 自增。根因是 `MarkdownDocument` 自定义的 `ol` 组件只接收 `children`，丢弃了 ReactMarkdown 透传的 `start` 属性；预览与 PDF 也受影响。
- 修复：`ol` 显式透传 `start`（`<ol start={start}>`），继续使用 `list-decimal`。预览、PDF 与幻灯片共用该组件，因此全部生效；`slides-list-check.mjs` 还验证了两页演示各自从 5 / 10 开始及翻页。
- 验证：`MarkdownDocument.test.ts` 新增 `<ol start="5">` 与列表文本断言；`slidesExtraction.test.ts`、`slideThemes.test.ts`、`editor-experience-check.mjs` 回归通过；`tsc --noEmit`、`npm run build` 通过（390 URL / 21.0 MB，SW `bc189b8f7784`）；新增 `web/scripts/slides-list-check.mjs` 本地 9 断言通过，0 console error。详阅 `docs/slides.md`。
- 线上验证：`slides-list-check.mjs` 9 断言通过，0 console error；`current/REVISION` 与 HEAD 一致，`/health` 200，service active、`NRestarts=0`。测试注入 DNT，site_events 前后均为 MAX(id)=219、COUNT=219，无新增。

### 修复：预览水印只覆盖首屏（2026-12-22）

- 发布：`/work/markdowntopdf.cn/releases/20261222T121156Z`，`REVISION` 为 commit `a51840480ed166627158322a8e93144a49ef001c`。
- 现象：长文档在预览中向下滚动后，水印只在当前屏幕出现，下一屏没有。根因：`WatermarkOverlay` 的平铺层固定为 `900×1400`，锚点也只按 1400px 生成。
- 修复：移除固定尺寸内层，外层 `absolute inset-0` 覆盖完整预览内容；`useLayoutEffect` + `ResizeObserver` 读取实际 `clientWidth/clientHeight`，按整篇内容高度重新计算平铺锚点。内容、窗口宽度或图片高度变化时自动重算；启用/预览开关条件、`pointer-events-none` 和既有导出水印不变。新增 `data-watermark-overlay` 供自动化验证定位。
- 验证：新增 `web/scripts/watermark-overlay-check.mjs` 10 断言（真实 Chrome）：60 节长文首屏可见、覆盖层与整篇高度一致、锚点越过旧的 1400px 固定区、滚到底部后水印仍可见、0 console error；`watermarkLayout.test.ts`、`watermarkStore.test.ts`、`editor-experience-check.mjs` 通过；`tsc --noEmit`、`npm run build` 通过（390 URL / 21.0 MB，SW `0605642c117a`）。详阅 `docs/watermark-overlay.md`。
- 线上验证：`watermark-overlay-check.mjs` 10 断言通过，0 console error；`current/REVISION` 与 HEAD 一致，`/health` 200，service active、`NRestarts=0`。测试注入 DNT，site_events 前后均为 MAX(id)=220、COUNT=220，无新增。

### 功能：演示中一级标题成为居中放大的独立封面页（2026-12-22）

- 发布：`/work/markdowntopdf.cn/releases/20261222T121759Z`，`REVISION` 为 commit `0bc6c8be77b55728929155963af6ddff224289fb`。
- 现象：H1 与紧随其后的正文混在同一页，没有作为单独的封面展示，字号也只有固定 3rem、左对齐。
- 实现：自动按标题分页时，`splitH1Chunks` 将每个 `#` 拆为只含标题的独立页，正文按原顺序顺延到下一页；`Slide` 新增 `layout: 'cover' | 'content'`，封面带 `data-slide-layout="cover"`。CSS 将幻灯片 H1 调整为 `clamp(3rem, 5vw, 4.5rem)`、居中；封面在画布内水平垂直居中。显式分隔线模式不额外拆分 H1。源 Markdown 和预览/PDF 不改。
- 验证：`slidesExtraction.test.ts` 更新/新增 H1 封面、多个 H1、仅标题、正文顺延断言；新增 `web/scripts/slides-title-check.mjs` 17 断言（真实 Chrome：封面只含 H1、字体变大、水平垂直居中、正文移到下一页、后续 H2 仍为普通页、0 console error）；`slides-list-check.mjs` 9 断言、`slideThemes.test.ts`、`tsc --noEmit`、`npm run build` 通过（390 URL / 21.0 MB，SW `3a77a052b190`）。详阅 `docs/slides.md`。
- 线上验证：`slides-title-check.mjs` 17 断言与 `slides-list-check.mjs` 9 断言通过，0 console error；`current/REVISION` 与 HEAD 一致，`/health` 200，service active、`NRestarts=0`。测试 bootstrap 设置 DNT；抓包确认无 `/api/stats/events` 请求。部署窗口内 site_events 从 220 增至 222，是同一访客在 12:19:40/43 UTC 的两次非测试 page_view（测试没有 visitor id），未清理。

### 功能：思维导图三级节点默认折叠（2026-12-22）

- 发布：`/work/markdowntopdf.cn/releases/20261222T123222Z`，`REVISION` 为 commit `e7d88dbe6b248ec345b9c0e0df16c4d581ab23d3`。
- 实现：`MindMapView` 的 `Markmap.create` 选项增加 `initialExpandLevel: 3`。Markmap 0.18.13 的 `state.depth` 实际从 1 开始（根为 1），因此根和二级节点默认展开，三级节点默认带 `fold=1`，其子节点（四级/五级）折叠隐藏并有折叠圆点；点击圆点仍按 Markmap 逻辑逐级展开。重新进入导图或内容更新重建时恢复默认折叠；源 Markdown 不受影响。
- 测试：新增 `web/scripts/mindmap-fold-check.mjs` 15 断言（真实 Chrome：根/二级不折叠、三级折叠、四级/五级默认隐藏、点击折叠圆点逐级展开、重新进入恢复默认、0 console error）；`mindmap-edit-check.mjs` 增加默认折叠与展开路径验证（36 断言，原有编辑/删除/添加流程仍通过）；`mindmap-check.mjs` 27 断言通过；`tsc --noEmit`、`npm run build` 通过（390 URL / 21.0 MB，SW `d63e3069342f`）。详阅 `docs/mindmap.md`。
- 线上验证：`mindmap-fold-check.mjs` 15、`mindmap-check.mjs` 27、`mindmap-edit-check.mjs` 36 断言均通过，0 console error；`current/REVISION` 与 HEAD 一致，`/health` 200，service active、`NRestarts=0`。三个脚本都设置 DNT，site_events 前后均为 MAX(id)=223、COUNT=223，无新增。

### 文案更正：隐私政策「数据使用方式」明确不上传用户数据（2026-12-22）

- 发布：`/work/markdowntopdf.cn/releases/20261222T123929Z`，`REVISION` 为 commit `3d2244efd8c975338625f486f633960673f70e05`。
- 更正：28 个 locale 的 `privacy.sections.use.body` 均改为「我们不会上传你的文档或其他用户数据。目前服务端只处理注册、登录和账号认证，以及本政策所述的匿名使用事件。文档编辑、预览、PDF 生成等所有其他数据操作都在你的浏览器本地完成。账号数据仅用于身份验证和账号管理，匿名统计仅用于了解使用情况。我们不会将这些数据用于广告投放、用户画像或自动化决策。」（现存的匿名统计 API 不接收文档内容，因此正文同时保留该例外说明。）
- 同步更新 `web/public/llms.txt` 与 `llms-full.txt` 中「只为转换上传」的旧措辞；中文和英文隐私文案增加回归断言。SSR 的 `/privacy` 已包含新段落，`/llms.txt` 已包含「服务端仅处理注册、登录、账号认证及匿名事件」的说明。
- 验证：`locales.test.ts`（28 × 313 键及隐私文案断言）、`tsc --noEmit`、`npm run build`（390 URL / 21.1 MB，SW `4fafd965d1d6`）、本地与线上 `seo-check.mjs` 均通过，0 console error。线上 `current/REVISION` 与 HEAD 一致，`/health` 200，service active、`NRestarts=0`；site_events 前后均为 MAX(id)=223、COUNT=223，测试未新增事件。

### 调整：思维导图默认折叠层级改为第二级（2026-12-22）

- 发布：`/work/markdowntopdf.cn/releases/20261222T130854Z`，`REVISION` 为 commit `c6f9f225223c45a5b8dcd0364a93831049116c50`。
- 修改：`Markmap.create` 的 `initialExpandLevel` 从 `3` 改为 `2`。按 Markmap 0.18.13 的实际深度（根节点 depth=1），现在根节点展开，二级节点默认折叠；三级及更深子节点隐藏，点击二级节点的折叠圆点后逐级展开。
- 回归：更新 `mindmap-fold-check.mjs` 16 断言（二级折叠、根/二级可见、逐级展开三级/四级/五级、其他二级分支、重新进入恢复默认）、`mindmap-check.mjs` 30 断言（先验证默认折叠再展开验证 9 节点）、`mindmap-edit-check.mjs` 36 断言（编辑后通过 `revealNode` 展开新出现的折叠分支）；`tsc --noEmit`、`npm run build` 通过（390 URL / 21.1 MB，SW `9c2bf2f76128`）。详阅 `docs/mindmap.md`。
- 线上验证：三套思维导图检查 16 / 30 / 36 断言全部通过，0 console error；`current/REVISION` 与 HEAD 一致，`/health` 200，service active、`NRestarts=0`。测试均设置 DNT，site_events 前后均为 MAX(id)=227、COUNT=227，无新增。

### 性能：PDF 导出不再误载完整中文字库与未使用 KaTeX 字体（2026-12-22）

- 首次发布：`20261222T134509Z`，commit `70ae61e093d4ea352b5c674746709c3026f84dcf`；立即补发：`20261222T135056Z`，commit `4037e00f738580d6fc559ea58a9a7c3ce8e7fac8`（最终 `current`）。
- 根因：Common 字集只有 3,872 字，缺《通用规范汉字表》一级字表 119 字以及 ASCII `!`、`^`；默认示例的「浏」等触发 `needsFullFontCoverage`，一次加载 15.27MB 完整常规+粗体字库。同时每次都加载全部 20 个 KaTeX 字体并交给 dompdf，默认示例实际只用 3 个、公式只用 2 个。
- 修改：fontTools 重建两个 Common 子集到 4,182 字（补齐一级字表；`SourceHanSansSC-Regular-Common.ttf` 2,109,416 B、`NotoSansSC-Bold-Common.ttf` 1,434,276 B），`pdfFontCoverage.ts` 从 cmap 重新生成。按 `.katex-html` computed style 只加载实际使用的 KaTeX face；无 `pre/code/kbd` 不加载 JetBrains Mono；Font Bytes 按路径缓存；字体与 `dompdf` import 并行，首帧后即开始字体下载并在 Mermaid 完成后复核。Common 字体 URL 加 `?v=2`，`generate-offline.mjs` 同步带 query，避免旧 Service Worker 在安装期返回旧字库。
- 基准：生产、独立 profile、页面加载后立即导出，默认示例 77.8s → 28.3–29.1s（仍受首次字库下载和 SW 后台预缓存竞争）；等 `navigator.serviceWorker.ready` 后 66.7s → 0.511s；再次导出 0.357s。PDF 体积：默认示例 148,550 → 85,374 B，公式 98,501 → 23,831 B，长文 110,810 → 36,713 B。详见 `docs/pdf-performance.md`。
- 测试：新增 `web/scripts/pdf-performance-check.mjs` 16 断言（默认示例不请求完整字体、KaTeX ≤5 实际 3 个、公式 2 个 face、纯文本 0 个 KaTeX/mono、生僻字仍回退完整字体），本地与线上通过；`textPdfOptions.test.ts` 补充覆盖断言；`tsc --noEmit`、`npm run build` 通过（390 URL / 21.2 MB，SW `00bebee0d0e8`）；`offline-check.mjs` 本地通过。
- 线上验证：发布时 `current/REVISION` 与代码 HEAD 一致，`/health` 200，service active、`NRestarts=0`；`pdf-performance-check.mjs https://markdowntopdf.cn` 16 断言通过，0 console error；测试注入 DNT，site_events 前后均为 MAX(id)=231、COUNT=231，无新增。
- 边界：首次新会话仍需下载压缩后约 2.1–2.4MB 的 Common 字库（本次最慢网络实测约 28 秒）；生僻字仍走 15.27MB 完整字体（线上实测约 69 秒），未在本次改为动态子集或多级字库。

### 修复：演示模式多个二级标题被合并（2026-12-23）

- 发布：`/work/markdowntopdf.cn/releases/20261223T031837Z`，`REVISION` 为 commit `101401d5bbd809e27857822f62b63d9d302c89d2`。
- 现象：一张文档有 3 个 H1，其中某个 H1 下有 2 个 H2 时，整篇最频繁的标题层级是 H1（3 次 > 2 次）；旧 `chooseSlideLevel` 选 H1，导致这两个 H2 被塞进同一个内容页，只有第一个 H2 成为页首标题。H1/H2 数量打平时「平局取较浅」也会合并。
- 修改：`chooseSlideLevel` 改为选择**出现至少两次的最深标题层级**；没有重复层级时仍取最深层级。原默认文档是 1 个 H1、1 个 H2、9 个 H3，仍选 H3、仍为 12 页；`# Deck` + `## Section` 仍为两页。`docs/slides.md` 同步规则说明。
- 测试：`slidesExtraction.test.ts` 增加 H1 多于 H2 与 H1/H2 打平两组回归。新增 `web/scripts/slides-subheadings-check.mjs` 14 断言（真实 Chrome：5 页不是合并的 4 页、两个 H2 各自成页且标题正文不丢、后续 H1 仍为封面、打平同样拆页、0 console error）。
- 回归：本地 `slidesExtraction.test.ts`、`slides-title-check.mjs`（17 断言）、`slides-list-check.mjs`（9 断言）、`tsc --noEmit`、`npm run build` 通过（390 URL / 21.2 MB，SW `e192b60b215e`）。
- 线上验证：`current/REVISION` 与代码 HEAD 一致，`/health` 200，service active、`NRestarts=0`。线上 `slides-subheadings-check.mjs` 14 断言、`slides-title-check.mjs` 17 断言、`slides-list-check.mjs` 9 断言全部通过，0 console error；测试注入 DNT，site_events 前后均为 MAX(id)=242、COUNT=242（部署前自然增长到 242），无新增。

### 交互：演示模式有滚动条时翻页与滚动统一（2026-12-23）

- 发布：`/work/markdowntopdf.cn/releases/20261223T044045Z`，`REVISION` 为 commit `91c7bf98c1e58959a411206714f3be188855e76c`。
- 实现：`SlidesView` 的 `.slides-document` 作为当前页滚动容器，键盘、按钮和滚轮走同一套 `step(direction, unit)`：该方向还有内容就滚动，到顶/底边界才翻页。`ArrowDown`/`ArrowUp` 每次滚视口 10%，`PageDown`/`PageUp`/空格/左右方向键/按钮滚 85%；无滚动条时保持立即翻页。向前翻页从顶部开始，向后返回时定位到上一页底部，继续向上滚动可回看。
- 交互细节：`onScroll` + `ResizeObserver` 更新滚动边界，上一页/下一页按钮的禁用态同时考虑当前索引与能否继续滚动；点击翻页按钮后焦点回到演示对话框，`Shift+Space` 不会因按钮焦点再次向前。滚轮在边界处 `preventDefault`，累积到阈值后翻页；连续手势最多翻一页，间隔约 160ms 后的新手势才能再次触发。
- 测试：新增 `web/scripts/slides-scroll-check.mjs` 31 断言（真实 Chrome：滚动条页面键盘/按钮/滚轮先滚动，到边界才翻页；反向回上一页在底部；短页立即翻页；边界不回弹；按钮焦点与 Shift+Space；0 console error）。本地通过 `slidesExtraction.test.ts`、`slides-title-check.mjs` 17 断言、`slides-list-check.mjs` 9 断言、`slides-subheadings-check.mjs` 14 断言、`tsc --noEmit`、`npm run build`（390 URL / 21.2 MB，SW `e1eee97f83b6`）。
- 线上验证：`current/REVISION` 与代码 HEAD 一致，`/health` 200，service active、`NRestarts=0`。线上四套演示检查（31 / 17 / 9 / 14 断言）全部通过，0 console error；测试注入 DNT，site_events 前后均为 MAX(id)=243、COUNT=243，无新增。

### 修复：演示中 Mermaid 图表 + 文字溢出一页时滚动闪烁（2026-12-23）

- 发布：`/work/markdowntopdf.cn/releases/20261223T085917Z`，`REVISION` 为 commit `ea7b21d684e158afb6ac737c36abe7c5c464e168`。
- 现象：上一轮滚动交互上线后，当一页同时含 Mermaid 流程图和较长文字、内容超出画布时，滚动会反复闪回图表的 loading 占位并再次显示，`data-mermaid-state` 在 `loading` / `loaded` 之间循环。
- 根因：滚动边界 state 更新导致 `SlidesView` 重渲染；`MarkdownDocument` 每次渲染重新调用 `createComponents()`，react-markdown 拿到新的 React 组件函数后会卸载并重建整棵内容树，`MermaidDiagram` 随之重新挂载、重新进入 loading；图表加载后高度变化触发 `ResizeObserver` → 边界 state 再更新 → 再次重挂载，形成闪烁循环。
- 修复：`MarkdownDocument` 用 `useMemo` 缓存 `createComponents()` 结果（依赖 mode、编辑回调、翻译标签、gfmTables）。滚动引起父组件重渲染时复用同一组组件类型，`MermaidDiagram` 的 state/effect 不再重置。未改滚动规则。
- 回归：`slides-scroll-check.mjs` 新增第 [4] 场景「Mermaid + 文字溢出页」，用 `MutationObserver` 断言加载后滚动期间状态变化只有 `["loaded"]`，滚动位置保持、SVG 仍在；总计 34 断言。本地通过 `slides-title-check` 17、`slides-list-check` 9、`slides-subheadings-check` 14、`MarkdownDocument.test.ts`（esbuild CSS stub）、`tsc --noEmit` 与 `npm run build`（390 URL / 21.2 MB，SW `0ce82c19a417`）。
- 线上验证：`current/REVISION` 与代码 HEAD 一致，`/health` 200，service active、`NRestarts=0`；线上 `slides-scroll-check.mjs` 34 断言及三套既有演示检查全部通过，0 console error。测试注入 DNT，site_events 前后均为 MAX(id)=247、COUNT=247，无新增。

### 演示功能：固定逻辑画布、放映态、大纲、检查与 16:9 PDF 导出（2026-12-23）

- 发布：`/work/markdowntopdf.cn/releases/20261223T101032Z`，`REVISION` 为 commit `3d8ecf130d7c1b84505406a53ce295ae3fc6809b`；构建为 392 URL / 21.2 MB，SW 版本 `36c2520ef477`。设计和取舍见 `docs/slides-redesign.md`、`docs/slides.md`。
- 固定画布：新增 `SlideCanvas` 与 `slideCanvas.ts`，屏幕播放、离屏测量、PDF 导出共用固定 1440×810 逻辑画布；`SlidesView` 用 `computeSlideScale` 只做外层等比缩放，移除 H1 的 `vw/clamp`。在 800×600 下同一页的排版、字号和溢出量与 1440×913 相同。
- 放映与导航：新增从当前页开始的「放映」态（隐藏全部 chrome、指针、2.5 秒自动隐藏、指针/键盘唤出、B/W 黑屏、Esc 返回预览）；`SlidesView` 支持键盘焦点保持 chrome、Tab 模态内循环、标题+内容指纹的 sessionStorage 页码恢复；尝试 Fullscreen API / Keyboard Lock，并处理 `fullscreenchange`。主翻页键和按钮永远翻页，ArrowDown/ArrowUp 只在溢出页滚动；大纲（G）、跳页和问题页跳转已接入。
- 放映前检查与导出：新增 `slidesPreflight.tsx`、`slidesPdfGenerator.tsx`。检查逐页 `flushSync` 渲染、等待图片/字体/Mermaid，并检查内部可滚动容器；有溢出时阻止导出，取消或切换主题使进行中的扫描结果失效。工具栏新增「插入幻灯片分页」；导出为 960×540 pt、一页一张、使用当前主题的图片型 PDF，按需加载。`MarkdownDocument` 新增 slides 专用的 eager 图片加载，避免离屏 lazy 图永不完结。
- 验证：本地和线上均通过 `slides-presentation-check` 72、`slides-scroll-check` 26、`slides-title-check` 17、`slides-list-check` 9、`slides-subheadings-check` 14 断言，0 console error；`slidesExtraction.test.ts`、`slideThemes.test.ts`、`slideCanvas.test.ts`、`locales.test.ts`（28×337 键）、`MarkdownDocument.test.ts`、`editor-experience-check.mjs`、`responsive-layout-check.mjs`、`tsc --noEmit`、`npm run build` 均通过。
- 线上：`current/REVISION` 为 `3d8ecf130d7c1b84505406a53ce295ae3fc6809b`，`/health` 200，service active、`NRestarts=0`；`site_events` 在线上浏览器测试前后均为 MAX(id)=248、COUNT=248（测试设置 DNT，无新增）。无头浏览器无法授予真实全屏，真实 Fullscreen/Keyboard Lock 路径需由实际浏览器交互再确认；无 chrome 的放映态和 Esc/黑屏/焦点路径已覆盖。

### 演示顶部栏：去掉顶部页码，标题居中（2026-12-23）

- 发布：`/work/markdowntopdf.cn/releases/20261223T105118Z`，`REVISION` 为 commit `fa2b23211dcd2d79f0bf96ef37fd93588fbcfd8e`；构建 392 URL / 21.2 MB，SW `9b3cb81fe829`。
- 修改：`SlidesView` 顶部栏移除「第 N / M 页 — 标题」页码，也不再在左侧显示文档名；中央显示当前页标题（`slide.title`，无标题回退文档名，续页带「续」）。顶部标题在桌面宽度绝对居中，窄屏独占一行；检查/导出按钮在窄一些的桌面宽度下改为图标以留出居中空间。底部页码和翻页按钮保留，屏读 live region 仍带页码。
- 同时把当前页溢出提示从顶部栏长文本改为检查按钮琥珀色 + 悬停/无障碍文本，避免挤压居中标题；检查弹窗仍列出完整溢出页码、标题和像素。
- 测试/验证：`slides-presentation-check.mjs` 扩为 76 断言（新增顶部无页码、1440 与 800 宽度标题居中、底部页码保留；旧 readState 改为读取检查按钮的 `data-overflow`）。本地与线上五套演示检查均通过：76 / 26 / 17 / 9 / 14 断言，0 console error；`tsc --noEmit`、`npm run build` 通过。
- 线上：`current/REVISION` 与代码 commit 一致，`/health` 200，service active、`NRestarts=0`；DNT 浏览器测试前后 `site_events` 均为 MAX(id)=249、COUNT=249。

### 演示导航：左右键翻页，上下键/滚轮只滚动（2026-12-23）

- 发布：`/work/markdowntopdf.cn/releases/20261223T105702Z`，`REVISION` 为 commit `cfd70a67fa1e917895171ab6b1f28368041d7246`；构建 392 URL / 21.2 MB，SW `ff62239f3bff`。
- 修改：`SlidesView` 的 `step(..., 'line')` 不再在到达边界时调用 `goTo`；鼠标滚轮事件只保留边界处 `preventDefault`，删除旧的滚轮累积翻页状态 `wheelStateRef`。现在 `ArrowDown`/`ArrowUp` 和滚轮永远不会改变页码；`ArrowLeft`/`ArrowRight`、PageUp/PageDown、Space、Shift+Space、Enter、上下页按钮和 Home/End 继续翻页。上下键的单屏页测试与滚轮在顶部/底部不翻页测试已补。
- 文案：中文和英文的键盘提示增加「↑ / ↓ 滚动」。
- 测试/验证：`slides-scroll-check.mjs` 改为 28 断言（覆盖单屏页上下键不翻页、滚轮边界不翻页），`slides-presentation-check.mjs` 保持 76 断言。本地和线上五套演示检查全部通过（28 / 76 / 17 / 9 / 14），0 console error；`tsc --noEmit`、`npm run build` 通过。
- 线上：`current/REVISION` 与代码 commit 一致，`/health` 200，service active、`NRestarts=0`；DNT 浏览器测试前后 `site_events` 均为 MAX(id)=249、COUNT=249。
