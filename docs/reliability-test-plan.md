# 可用性、可靠性、持久性测试与验证方案

日期：2026-12-22

本文件的「可用性」指服务可用性（HTTP 可达、关键页面与 API 正常）；编辑器的人机易用性验证见 `docs/editor-experience-test-plan.md`。

## 1. 验收原则

- **可用性**：公开页面、健康检查、统计 API、站点文件均能访问；服务进程运行；证书、域名可访问。
- **可靠性**：保存失败、页面关闭、刷新、切换页面等异常路径下不丢内存内容、不破坏旧数据，并能恢复保存。
- **持久性**：刷新、跳转、关闭并重启浏览器后数据仍在；大文档可写入并读回；数据库文件完整性正常。

## 2. 自动化测试

### 2.1 服务可用性探测

脚本：`web/scripts/availability-check.mjs`

```bash
node web/scripts/availability-check.mjs https://markdowntopdf.cn
# 可设 AVAILABILITY_ROUNDS=10（默认 5）
```

每轮请求 10 个入口并同时校验响应内容：

| 入口 | 校验 |
|---|---|
| `/`、`/help`、`/terms`、`/privacy` | HTTP 200 + 页面关键文案（预渲染 HTML） |
| `/health` | HTTP 200 + `"status":"healthy"` |
| `/api/stats/summary?days=1` | HTTP 200 + `"timezone":"UTC+8"` |
| `/robots.txt` | HTTP 200 + 指向 `sitemap.xml` |
| `/sitemap.xml` | HTTP 200 + `<urlset` |
| `/llms.txt`、`/llms-full.txt` | HTTP 200 + 标题标记 |

失败时脚本以非 0 退出。

### 2.2 存储可靠性 / 持久性（真实浏览器）

脚本：`web/scripts/storage-reliability-check.mjs`

```bash
cd web
npm run build
./node_modules/.bin/vite preview --port 4173 --strictPort --host 127.0.0.1
node scripts/storage-reliability-check.mjs http://127.0.0.1:4173
# 可选：CHROME_PATH / CDP_PORT（默认 9241）
```

使用独立临时 Chrome profile 和 CDP 做 18 项断言，并捕获 `console.error` 与未处理异常：

| 编号 | 场景 | 预期 |
|---|---|---|
| R01 | 编辑后等待 400ms 防抖 | 内容写入 localStorage，状态显示已保存 |
| R02 | 输入后 400ms 内立即刷新 | 刷新前尚未落盘；`pagehide` 时同步 flush，刷新后内容不丢 |
| R03 | 输入后立即跳转离开再回来 | 离开前 flush，回来内容完整 |
| R04 | 让 `mdp_workspace_v1` 写入抛 `QuotaExceededError` | 显示「本地存储空间不足」提示；编辑器内内容还在；旧存储不被破坏 |
| R05 | 恢复存储可写后再输入 | 自动重新保存成功、错误提示消失 |
| R06 | 设置约 1MB 文档并等待保存后刷新 | 刷新后长度、开头、结尾完全一致 |
| R07 | 把 localStorage 中的工作区写入非法 JSON 后刷新 | 页面不崩溃、回退到示例文档、无 console error |
| R08 | 保存后彻底关闭 Chrome 并同 profile 重启 | 内容仍然存在 |

### 2.3 已有回归

- 单元测试：`editorStore` 覆盖文档创建/切换/删除与保存数据；`localDocuments` 覆盖非法数据归一化；`watermarkStore`、`pdfPagination` 等。
- 浏览器：`mdp-smoke-flow`（自动保存/多文档）、`editor-experience-check`（编辑体验）、`mdp-selection-check` 等。
- 服务端：SQLite `PRAGMA integrity_check`、systemd 状态与重启次数、发布备份文件清单（部署时执行）。

## 3. 本轮执行结果（2026-12-22）

### 可用性

`AVAILABILITY_ROUNDS=10`，10 个入口 × 10 轮 = **100/100 次成功**：

- `/` 10/10，`/help` 10/10，`/terms` 10/10，`/privacy` 10/10，`/health` 10/10，`/api/stats/summary?days=1` 10/10，`/robots.txt`、`/sitemap.xml`、`/llms.txt`、`/llms-full.txt` 各 10/10。
- 健康检查中位约 13ms；站点 API 中位 19ms；页面中位 25–62ms。个别请求受至测试机链路影响出现数百毫秒峰值，但均成功（测试机非中国境内网络，结果不能代替监控系统）。

服务端：`systemd` 的 nginx 与 markdowntopdf 均 active；`NRestarts=0`；SQLite `PRAGMA integrity_check` 返回 `ok`；最近发布备份 `app-20261222T030557Z.db` 存在。主机 uptime 455 天。

### 可靠性 / 持久性

`storage-reliability-check.mjs` 在本地 preview 执行：**18 PASS / 0 FAIL / 0 console error**。其中：

- 400ms 防抖前刷新和跳转，`pagehide`/`beforeunload` flush 均保住内容；
- 模拟配额失败：弹本地化提示、内容仍在内存、旧 localStorage 未被覆盖；恢复后自动保存重新成功；
- 1MB 文档写入并刷新后长度与首尾一致；
- localStorage 写入非法 JSON 后刷新不崩溃，回退示例文档（旧坏数据被回退，不保留备份）；
- 关闭 Chrome 后同 profile 重启，内容仍在。

### 结论与风险

通过：主链路可用性、常规保存、关闭前落盘、配额失败与恢复、1MB 文档持久化、浏览器重启持久性。已知边界：

1. 非法 localStorage 数据会回退到示例文档，不会保留损坏原文备份；极端情况下可能丢失旧草稿。
2. 多标签页同时编辑同一文档没有冲突合并，仍是后写覆盖先写。
3. 仅 localStorage 持久化；清除站点数据、无痕模式、换设备会丢失本地文档（界面已提示并建议导出备份）。
4. 没有 Service Worker，离线时刷新无法打开页面。
5. 本轮未模拟真实磁盘满、浏览器崩溃、配额逐渐逼近 5MB 上限等场景；可用自动化模拟和 warning 阈值继续覆盖。

## 4. 建议持续监控

- 用外部探针定时运行 `availability-check.mjs`，对 HTTP 非 200、超时、标记缺失告警。
- 记录 `/health` 延迟与错误率；检查 `systemctl show -p NRestarts` 与磁盘余量。
- 发布后检查 SQLite 备份文件与 `PRAGMA integrity_check`。
- 若多用户反馈，补充多标签页 `storage` 事件合并、localStorage 损坏备份与容量预警。
