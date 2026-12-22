// Generate the offline service worker after vite build + prerender-seo.
// It precaches the complete built app (HTML, JS, CSS, images, common PDF
// fonts and KaTeX fonts) except the rarely used full-coverage CJK TTFs.
import { createHash } from 'node:crypto'
import { readFile, readdir, stat, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const webRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const dist = path.join(webRoot, 'dist')
const templatePath = path.join(webRoot, 'scripts/offline-sw.template.js')

// These big full-coverage fonts are fetched only when the text contains a
// character outside the common subset. They're runtime-cached when used; the
// common subsets below are part of the offline pack.
const EXCLUDED = new Set([
  'manifest.json',
  'offline-manifest.json',
  'sw.js',
  'fonts/NotoSansSC-Bold.ttf',
  'fonts/SourceHanSansSC-Regular.ttf',
])

// Must match COMMON_FONT_QUERY in src/utils/textPdfGenerator.tsx. A returning
// visitor can still be controlled by the previous service worker while the new
// one installs; the query keeps that old cache from serving the previous
// Common glyph subset after the subset has changed.
const COMMON_FONT_QUERY = '?v=2'
const COMMON_FONT_PATHS = new Set([
  '/fonts/SourceHanSansSC-Regular-Common.ttf',
  '/fonts/NotoSansSC-Bold-Common.ttf',
])

// Univer and the sheet editor are large, on-demand tools. They are runtime
// cached (like any other same-origin asset) the first time the user opens a
// sheet, but must not inflate the install-time precache for every visitor.
// Read the Vite manifest so hashed chunk names stay in sync with the build.
const manifest = JSON.parse(await readFile(path.join(dist, 'manifest.json'), 'utf8'))
const EXCLUDED_SHEET_PATHS = new Set()
for (const [key, entry] of Object.entries(manifest)) {
  if (
    key.startsWith('node_modules/@univerjs/') ||
    key.includes('SheetCanvas') ||
    key === 'src/components/GfmTableEditorModal.tsx' ||
    key === 'src/pages/SheetEditorPage.tsx'
  ) {
    if (typeof entry.file === 'string') EXCLUDED_SHEET_PATHS.add(entry.file)
  }
}

const walk = async (dir, prefix = '') => {
  const entries = await readdir(dir, { withFileTypes: true })
  const files = []
  for (const entry of entries) {
    const rel = prefix ? `${prefix}/${entry.name}` : entry.name
    if (entry.isDirectory()) files.push(...(await walk(path.join(dir, entry.name), rel)))
    else files.push(rel)
  }
  return files
}

const files = (await walk(dist))
  .filter((rel) => !EXCLUDED.has(rel) && !rel.startsWith('sw.') && !EXCLUDED_SHEET_PATHS.has(rel))
  .sort()
const urls = new Set()
for (const rel of files) {
  if (rel === 'index.html') {
    urls.add('/')
    urls.add('/index.html')
  } else if (rel.endsWith('/index.html')) {
    urls.add('/' + rel.slice(0, -'index.html'.length).replace(/\/$/, ''))
    urls.add('/' + rel)
  } else {
    const url = '/' + rel
    urls.add(COMMON_FONT_PATHS.has(url) ? url + COMMON_FONT_QUERY : url)
  }
}

const hash = createHash('sha256')
let totalBytes = 0
for (const rel of files) {
  const content = await readFile(path.join(dist, rel))
  hash.update(rel)
  hash.update('\0')
  hash.update(content)
  totalBytes += content.length
}
const version = hash.digest('hex').slice(0, 12)

const template = await readFile(templatePath, 'utf8')
const sw = template
  .replaceAll('__CACHE_VERSION__', version)
  .replaceAll('__PRECACHE_URLS__', JSON.stringify([...urls].sort(), null, 2))
await writeFile(path.join(dist, 'sw.js'), sw)
await writeFile(
  path.join(dist, 'offline-manifest.json'),
  JSON.stringify({ version, cacheName: `mdp-offline-${version}`, files: files.length, urls: urls.size, totalBytes }, null, 2)
)

console.log(
  `offline precache generated: ${urls.size} URLs, ${(totalBytes / 1048576).toFixed(1)} MB, version ${version}`
)
