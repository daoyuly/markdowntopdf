import { cpSync, existsSync, mkdirSync, rmSync } from 'node:fs'
import { dirname, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const projectRoot = resolve(here, '..', '..')
const dist = resolve(here, '..', 'dist')
const target = resolve(projectRoot, 'web', 'public', 'web-lmstudio')

if (!existsSync(dist)) {
  console.error('web-lmstudio/dist not found. Run `npm run build` first.')
  process.exit(1)
}
if (!target.startsWith(projectRoot)) {
  console.error('Refusing to write outside the repository:', target)
  process.exit(1)
}
rmSync(target, { recursive: true, force: true })
mkdirSync(dirname(target), { recursive: true })
cpSync(dist, target, { recursive: true })
console.log(`Synced web-lmstudio/dist → ${relative(projectRoot, target)}`)
