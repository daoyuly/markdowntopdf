import { cpSync, existsSync, rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join, relative, resolve } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const projectRoot = resolve(here, '..');
const dist = join(projectRoot, 'dist');
const destination = join(projectRoot, 'extension', 'app');

if (!existsSync(dist)) {
  console.error('dist/ not found. Run `npm run build` first.');
  process.exit(1);
}

// Guard destructive delete: only remove a directory inside this project.
const relativeTarget = relative(projectRoot, destination);
if (relativeTarget.startsWith('..') || relativeTarget === '') {
  console.error('Refusing to write outside the project:', destination);
  process.exit(1);
}

if (existsSync(destination)) rmSync(destination, { recursive: true, force: true });
cpSync(dist, destination, { recursive: true });
console.log('Synced dist/ → extension/app/');
