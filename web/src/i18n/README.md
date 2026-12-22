# 国际化 (i18n) 系统

项目使用 `react-i18next`，界面覆盖 28 种语言（含藏语、维吾尔语、蒙古语、哈萨克语），支持自动检测、手动切换、持久化与 RTL。

## 支持的语言

English (US)、简体中文、繁體中文、日本語、Español、Français、Português、Deutsch、Italiano、Nederlands、Polski、Русский、Українська、한국어、العربية、हिन्दी、Bahasa Indonesia、Bahasa Melayu、Türkçe、Tiếng Việt、ไทย、Svenska、Čeština、עברית、བོད་སྐད、ئۇيغۇرچە、Монгол хэл、Қазақша。

阿拉伯语和希伯来语为 RTL；切换语言时会同步更新 `<html lang dir>`、页面标题和 description。

## 目录结构

| 文件 | 作用 |
|---|---|
| `config.ts` | `LANGUAGE_DEFINITIONS`（代码、本地语言名、locale、旗帜、方向）、`normalizeLanguageCode` |
| `types.ts` | `LanguageCode` / `LanguageInfo` 类型 |
| `index.ts` | 引入全部 `locales/*.json`，初始化 i18next、检测器，并同步 `<html lang dir>` |
| `locales/*.json` | 每种语言一份翻译（en.json 为基准） |
| `locales.test.ts` | 检查各语言与 en 的键和 `{{placeholder}}` 是否一致 |
| `utils.ts` | 日期/数字/货币格式化和语言辅助函数 |
| `hooks.ts` | `useI18n` / `useLanguageSwitcher`（演示用途） |

## 翻译键结构

```text
common.{close,language}
auth.*                 登录、注册、校验提示、登录/注册页标题
editor.{editor,preview,fullscreen,exitFullscreen,upload,uploadFileTitle,
        uploadAria,watermark,downloadPdf,exporting,documentName}
editor.errors.*        导出/上传错误
editor.autosave.*      保存状态、失败提示和 tooltip
editor.toolbar.*       标题、加粗、列表、引用、链接等工具栏提示
documents.*            侧边栏、默认文档名、欢迎语、删除确认
watermark.*            水印设置弹窗
uploader.*             空文档时的上传提示
markdown.{empty,diagramError} 预览空状态与 Mermaid 错误提示
meta.{title,description} 浏览器标签标题与描述
```

所有语言必须有与 `en.json` 相同的键，且保留相同的 `{{name}}`／`{{time}}`／`{{value}}` 占位符。
带数字的值用 `Intl.RelativeTimeFormat` / `Intl.DateTimeFormat` 格式化，不写死中文日期。

## 使用

```tsx
import { useTranslation } from 'react-i18next'

const { t } = useTranslation()
t('documents.newDocument')
t('documents.deleteConfirm', { title })
```

切换语言使用 `LanguageSwitcher` 组件（点击展开、28 种语言、支持 Escape 与点击外部关闭）。
加载时按 `localStorage.i18nextLng` → `navigator.language` → `<html lang>` 的顺序检测。自动检测结果**不写入**
`i18nextLng`：没有手动选择过时，每次加载都跟随当前系统/浏览器语言；只有用户在语言切换器中主动选择
（`LanguageSwitcher` 或 `utils.changeLanguage`）才写入 `i18nextLng` 记住该选择。地区语言会归一化：
`zh-HK` / `zh-MO` / `zh-Hant*` → `zh-TW`，`zh-CN` → `zh`，`en-*` → `en`，未知语言回退到 `en`。

## 默认语言检测验证

`web/scripts/language-default-check.mjs` 会用浏览器 locale 覆盖验证：

- 无 `i18nextLng` 时，首次加载跟随当前系统/浏览器语言；
- 未手动选择时切换系统语言并刷新，会跟随新语言，自动检测结果不会写入 localStorage；
- 手动在语言切换器选语言后写入 `i18nextLng`，刷新及系统语言改变后仍保留；
- 删除 `i18nextLng` 后重新跟随系统。

## 添加一种语言

1. 在 `locales/` 新增 `<code>.json`，键结构与 `en.json` 完全一致（可先复制英文后逐项翻译）。
2. 在 `config.ts` 的 `LANGUAGE_DEFINITIONS` 中加入 `{ code, name, englishName, flag, locale, direction }`。
3. 在 `types.ts` 的 `LanguageCode` union 中加入该语言代码。
4. 在 `index.ts` 中 `import` 该 JSON 并加入 `resources`。
5. 运行 locale 一致性测试（`locales.test.ts`）和 `npm run build`。

## 格式化工具

```ts
import { formatDate, formatNumber, formatCurrency, getTextDirection } from './utils'
```

`getSupportedLanguages()` 返回 `LANGUAGE_DEFINITIONS`，`getLanguageName(code)` 返回本地语言名。

## 相关链接

- [react-i18next 文档](https://react.i18next.com/)
- [i18next 文档](https://www.i18next.com/)
- [i18next 最佳实践](https://www.i18next.com/overview/best-practices)
