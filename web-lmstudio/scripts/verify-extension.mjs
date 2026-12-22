import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '..');
const extension = resolve(root, 'extension');
function findChromiumForTesting() {
  const candidates = [process.env.WEB_LMSTUDIO_CHROMIUM_PATH, chromium.executablePath()].filter(Boolean);
  for (const candidate of candidates) {
    if (existsSync(candidate)) return candidate;
  }
  const cacheRoot =
    process.env.PLAYWRIGHT_BROWSERS_PATH ||
    (process.platform === 'darwin'
      ? join(homedir(), 'Library', 'Caches', 'ms-playwright')
      : process.platform === 'win32'
        ? join(homedir(), 'AppData', 'Local', 'ms-playwright')
        : join(homedir(), '.cache', 'ms-playwright'));
  if (!existsSync(cacheRoot)) return '';
  const revisions = readdirSync(cacheRoot)
    .filter((name) => /^chromium-\d+$/.test(name))
    .sort()
    .reverse();
  for (const revision of revisions) {
    const base = join(cacheRoot, revision);
    const possible = [
      join(base, 'chrome-mac-arm64', 'Google Chrome for Testing.app', 'Contents', 'MacOS', 'Google Chrome for Testing'),
      join(base, 'chrome-mac', 'Google Chrome for Testing.app', 'Contents', 'MacOS', 'Google Chrome for Testing'),
      join(base, 'chrome-linux', 'chrome'),
      join(base, 'chrome-win', 'chrome.exe'),
      join(base, 'chrome-mac', 'Chromium.app', 'Contents', 'MacOS', 'Chromium'),
    ];
    for (const candidate of possible) {
      if (existsSync(candidate)) return candidate;
    }
  }
  return '';
}

const executablePath = findChromiumForTesting();

const results = [];
function record(name, ok, detail) {
  results.push({ name, ok, detail });
  console.log(`${ok ? '  PASS' : '  FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
}

async function main() {
  if (!existsSync(executablePath)) {
    console.log(`Extension verification skipped: Chromium for Testing not found at ${executablePath}`);
    console.log('Set WEB_LMSTUDIO_CHROMIUM_PATH to a Chromium for Testing build that can load --load-extension.');
    return;
  }

  const manifest = JSON.parse(readFileSync(join(extension, 'manifest.json'), 'utf8'));
  assert.equal(manifest.manifest_version, 3);
  assert.equal(manifest.side_panel.default_path, 'app/sidepanel.html');
  assert.ok(existsSync(join(extension, 'app', 'index.html')), 'extension/app must be built first');
  record('manifest: MV3 shell is present and points at built side panel', true, manifest.name);

  const profile = mkdtempSync(join(tmpdir(), 'web-lmstudio-extension-check-'));
  const context = await chromium.launchPersistentContext(profile, {
    executablePath,
    headless: true,
    viewport: { width: 1440, height: 1000 },
    args: [
      `--disable-extensions-except=${extension}`,
      `--load-extension=${extension}`,
      '--enable-unsafe-webgpu',
      '--enable-features=WebGPU',
    ],
  });

  try {
    let worker = context.serviceWorkers()[0];
    if (!worker) worker = await context.waitForEvent('serviceworker', { timeout: 12000 });
    const extensionId = new URL(worker.url()).host;
    assert.ok(extensionId, 'extension id should be available from the service worker URL');
    record('service worker: extension loads and registers', true, extensionId);
    const userAgent = await worker.evaluate(() => navigator.userAgent);

    const loadedManifest = await worker.evaluate(() => chrome.runtime.getManifest());
    assert.match(loadedManifest.name, /web-lmstudio/);
    assert.equal(loadedManifest.side_panel.default_path, 'app/sidepanel.html');
    record('runtime: manifest is active inside Chrome', true, loadedManifest.version);

    const behavior = await worker.evaluate(async () => {
      try {
        return await chrome.sidePanel.getPanelBehavior();
      } catch (error) {
        return { error: String(error) };
      }
    });
    assert.equal(behavior.openPanelOnActionClick, true, JSON.stringify(behavior));
    record('sidePanel: action opens the side panel (setPanelBehavior)', true, JSON.stringify(behavior));

    const commands = await worker.evaluate(async () =>
      (await chrome.commands.getAll()).map((command) => ({ name: command.name, shortcut: command.shortcut })),
    );
    assert.ok(commands.some((command) => command.name === 'open-studio'));
    record('commands: open-studio shortcut registered', true);

    const studio = await context.newPage();
    const errors = [];
    studio.on('pageerror', (error) => errors.push(error.message));
    studio.on('console', (message) => {
      if (message.type() === 'error') errors.push(message.text());
    });
    await studio.goto(`chrome-extension://${extensionId}/app/index.html`, { waitUntil: 'networkidle' });
    await studio.evaluate(() => document.fonts.ready);
    await studio.waitForTimeout(500);
    assert.equal(await studio.title(), 'web-lmstudio — Chrome 里的本地 AI 工作室');
    assert.equal(await studio.locator('.msg').count(), 2);
    assert.ok(await studio.locator('.sidebar').isVisible());
    assert.deepEqual(errors, []);
    record('extension page: the full Studio works at chrome-extension://…/app/index.html', true);

    const side = await context.newPage();
    await side.setViewportSize({ width: 400, height: 900 });
    const sideErrors = [];
    side.on('pageerror', (error) => sideErrors.push(error.message));
    side.on('console', (message) => {
      if (message.type() === 'error') sideErrors.push(message.text());
    });
    await side.goto(`chrome-extension://${extensionId}/app/sidepanel.html`, { waitUntil: 'networkidle' });
    await side.evaluate(() => document.fonts.ready);
    await side.waitForTimeout(500);
    assert.equal(await side.evaluate(() => document.documentElement.classList.contains('embedded')), true);
    const geometry = await side.locator('.sp-shell').evaluate((element) => {
      const rect = element.getBoundingClientRect();
      return { width: Math.round(rect.width), height: Math.round(rect.height) };
    });
    assert.equal(geometry.width, 400);
    assert.ok(geometry.height >= 895, `side panel should fill the viewport height, got ${geometry.height}`);
    assert.equal(await side.locator('.sp-context-card').count(), 1);
    assert.deepEqual(sideErrors, []);
    record('extension page: side panel embeds full-bleed at 400px', true, JSON.stringify(geometry));

    const report = {
      generatedAt: new Date().toISOString(),
      executablePath,
      extensionId,
      userAgent,
      manifestVersion: loadedManifest.version,
      checks: results,
    };
    writeFileSync(resolve(root, 'docs', 'extension-verification.json'), `${JSON.stringify(report, null, 2)}\n`);
  } finally {
    await context.close();
  }

  const failed = results.filter((result) => !result.ok);
  if (failed.length) process.exitCode = 1;
  console.log(`\nExtension checks: ${results.length - failed.length}/${results.length} passed.\n`);
}

await main();
