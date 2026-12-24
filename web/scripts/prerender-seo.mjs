// Generate language-neutral (zh) static shells for the content pages so
// crawlers that do not execute JavaScript still get their real content.
import { build } from 'esbuild'
import { mkdir, readFile, writeFile, rm } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createRequire } from 'node:module'

const webRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const dist = path.join(webRoot, 'dist')
const cacheDir = path.join(webRoot, 'node_modules/.cache/mdp-prerender-seo')
const bundlePath = path.join(cacheDir, 'entry.cjs')

await mkdir(cacheDir, { recursive: true })
await build({
  entryPoints: [path.join(webRoot, 'src/seo/prerenderEntry.tsx')],
  bundle: true,
  platform: 'node',
  format: 'cjs',
  target: 'node18',
  jsx: 'automatic',
  define: {
    'import.meta.env.DEV': 'false',
    'import.meta.env.VITE_API_BASE_URL': '""',
  },
  outfile: bundlePath,
  logLevel: 'warning',
})

const { PRERENDER_ROUTES, renderRoute, getRouteSeo } = createRequire(import.meta.url)(bundlePath)
const baseHtml = await readFile(path.join(dist, 'index.html'), 'utf8')

let editorPreload = ''
try {
  const manifest = JSON.parse(await readFile(path.join(dist, 'manifest.json'), 'utf8'))
  // Vite can emit a dynamic entry under a hashed key (for example
  // "_Editor-abc123.js") instead of its source path. Look up both forms so
  // the editor chunk is really discovered from the HTML before the app boots.
  const editorChunk =
    manifest['src/components/Editor.tsx'] ??
    Object.values(manifest).find(
      (entry) => entry.isDynamicEntry && /(?:^|\/)Editor-[^/]+\.js$/.test(entry.file)
    )
  if (editorChunk?.file) {
    editorPreload = `<link rel="modulepreload" crossorigin href="/${editorChunk.file}">`
  }
} catch {
  // The manifest is optional for correctness; the editor still lazy-loads.
}

const escapeHtml = (value) =>
  value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
const escapeAttr = (value) => escapeHtml(value).replaceAll('"', '&quot;')

const replaceMeta = (html, attr, name, value) => {
  const pattern = new RegExp(`(<meta ${attr}="${name}" content=")[^"]*(")`)
  if (!pattern.test(html)) throw new Error(`missing meta ${attr}="${name}"`)
  return html.replace(pattern, (_, start, end) => `${start}${escapeAttr(value)}${end}`)
}

const replaceCanonical = (html, value) => {
  const pattern = /(<link rel="canonical" href=")[^"]*(")/
  if (!pattern.test(html)) throw new Error('missing canonical link')
  return html.replace(pattern, (_, start, end) => `${start}${escapeAttr(value)}${end}`)
}

const originalConsoleError = console.error
console.error = (...args) => {
  if (String(args[0]).includes('useLayoutEffect does nothing on the server')) return
  originalConsoleError(...args)
}

for (const route of PRERENDER_ROUTES) {
  const seo = getRouteSeo(route)
  const page = renderRoute(route)
  // The fallback instructions belong to the editor. Content routes already
  // have their own full HTML, including their own main landmark.
  let html = baseHtml.replace(/<noscript>\s*<main[\s\S]*?<\/main>\s*<\/noscript>/, '')

  html = html.replace(/<title>[\s\S]*?<\/title>/, `<title>${escapeHtml(seo.title)}</title>`)
  html = replaceMeta(html, 'name', 'description', seo.description)
  html = replaceMeta(html, 'property', 'og:title', seo.title)
  html = replaceMeta(html, 'property', 'og:description', seo.description)
  html = replaceMeta(html, 'property', 'og:url', seo.url)
  html = replaceMeta(html, 'name', 'twitter:title', seo.title)
  html = replaceMeta(html, 'name', 'twitter:description', seo.description)
  html = replaceCanonical(html, seo.url)

  const schema = JSON.stringify(seo.structuredData).replaceAll('<', '\\u003c')
  html = html.replace(
    '</head>',
    `    <script type="application/ld+json" id="mdp-page-jsonld">${schema}</script>\n  </head>`
  )

  const root = '<div id="root"></div>'
  if (!html.includes(root)) throw new Error('missing #root placeholder')
  html = html.replace(root, `<div id="root">${page}</div>`)

  html = html.replace('</head>', '    <style>#boot-screen{display:none!important}</style>\n  </head>')

  const outDir = path.join(dist, route.slice(1))
  await mkdir(outDir, { recursive: true })
  await writeFile(path.join(outDir, 'index.html'), html)
  console.log(`prerendered ${route}`)
}

if (editorPreload) {
  await writeFile(
    path.join(dist, 'index.html'),
    baseHtml.replace('</head>', `    ${editorPreload}\n  </head>`)
  )
}

console.error = originalConsoleError
await rm(cacheDir, { recursive: true, force: true })
