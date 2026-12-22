import { mkdir } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { startStaticServer } from './lib/static-server.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '..');
const shots = resolve(root, 'docs', 'screenshots');
const dist = resolve(root, 'dist');

const server = await startStaticServer(dist);
const browser = await chromium.launch({
  channel: 'chrome',
  headless: true,
  args: ['--enable-unsafe-webgpu', '--enable-features=WebGPU'],
});

async function newPage(width, height, { mobile = false, scale = 1 } = {}) {
  const context = await browser.newContext({
    viewport: { width, height },
    deviceScaleFactor: scale,
    isMobile: mobile,
  });
  await context.addInitScript(() => {
    try {
      localStorage.setItem('web-lmstudio.design-preview', '1')
    } catch {
      /* ignore */
    }
  });
  const page = await context.newPage();
  return { context, page };
}

async function settle(page, extra = 500) {
  await page.evaluate(async () => {
    await document.fonts.ready;
  });
  await page.waitForTimeout(extra);
}

async function shot(page, name) {
  await page.mouse.move(720, 26);
  await page.screenshot({ path: resolve(shots, name) });
  console.log('captured', name);
}

await mkdir(shots, { recursive: true });

try {
  // 01 — default studio chat
  {
    const { context, page } = await newPage(1440, 1000);
    await page.goto(`${server.url}/`, { waitUntil: 'networkidle' });
    await settle(page, 700);
    await shot(page, '01-studio-chat.png');
    await context.close();
  }

  // 02 / 02b — model library
  {
    const { context, page } = await newPage(1440, 1000);
    await page.goto(`${server.url}/#/models`, { waitUntil: 'networkidle' });
    await page.locator('.hardware-main h2').waitFor();
    await page.waitForFunction(
      () => !document.querySelector('.hardware-panel h2')?.textContent?.includes('正在检查'),
      null,
      { timeout: 10000 },
    );
    await settle(page, 400);
    await shot(page, '02-models.png');
    await page.locator('.page-view').evaluate((element) => element.scrollTo(0, element.scrollHeight));
    await page.waitForTimeout(300);
    await shot(page, '02b-models-runtimes.png');
    await context.close();
  }

  // 03 — prompt library
  {
    const { context, page } = await newPage(1440, 1000);
    await page.goto(`${server.url}/#/prompts`, { waitUntil: 'networkidle' });
    await settle(page, 500);
    await shot(page, '03-prompt-library.png');
    await context.close();
  }

  // 04 — developer view
  {
    const { context, page } = await newPage(1440, 1000);
    await page.goto(`${server.url}/#/developer`, { waitUntil: 'networkidle' });
    await settle(page, 500);
    await shot(page, '04-developer.png');
    await context.close();
  }

  // 05–08 — onboarding steps
  {
    const { context, page } = await newPage(1440, 1000);
    await page.goto(`${server.url}/#/onboarding`, { waitUntil: 'networkidle' });
    await page.locator('.probe-row').first().waitFor();
    await page.waitForFunction(() => !document.querySelector('.probe-state-pending'), null, {
      timeout: 10000,
    });
    await settle(page, 300);
    await shot(page, '05-onboarding-check.png');
    await page.getByRole('button', { name: /继续，选模型/ }).click();
    await page.waitForTimeout(300);
    await shot(page, '06-onboarding-choose.png');
    await page.getByRole('button', { name: /就用它/ }).click();
    await page.waitForTimeout(300);
    await shot(page, '07-onboarding-ready-to-download.png');
    await page.getByRole('button', { name: /下载并加载/ }).click();
    await page.waitForTimeout(550);
    await shot(page, '08-onboarding-downloading.png');
    await page.getByText('模型已就绪', { exact: true }).waitFor({ timeout: 15000 });
    await page.waitForTimeout(250);
    await shot(page, '09-onboarding-ready.png');
    await context.close();
  }

  // 10 — side panel (standalone preview)
  {
    const { context, page } = await newPage(1200, 1000);
    await page.goto(`${server.url}/sidepanel.html`, { waitUntil: 'networkidle' });
    await settle(page, 600);
    await shot(page, '10-sidepanel.png');
    await context.close();
  }

  // 11 — dark studio
  {
    const { context, page } = await newPage(1440, 1000);
    await page.goto(`${server.url}/`, { waitUntil: 'networkidle' });
    await settle(page, 400);
    await page.getByRole('button', { name: '切换到深色主题' }).click();
    await page.waitForFunction(() => document.documentElement.dataset.theme === 'dark');
    await page.waitForTimeout(350);
    await shot(page, '11-dark-studio.png');
    await context.close();
  }

  // 12 — mobile chat
  {
    const { context, page } = await newPage(390, 844, { mobile: true, scale: 2 });
    await page.goto(`${server.url}/`, { waitUntil: 'networkidle' });
    await settle(page, 600);
    await shot(page, '12-mobile-studio.png');
    await context.close();
  }

  // 13 / 14 — model detail + settings
  {
    const { context, page } = await newPage(1440, 1000);
    await page.goto(`${server.url}/#/models`, { waitUntil: 'networkidle' });
    await page.locator('.model-name').nth(3).click();
    await page.locator('.modal-card').waitFor();
    await page.waitForTimeout(250);
    await shot(page, '13-model-detail.png');
    await page.locator('.modal-head .icon-btn').click();
    await page.getByRole('button', { name: '打开设置' }).click();
    await page.locator('.modal-card').waitFor();
    await page.waitForTimeout(250);
    await shot(page, '14-settings.png');
    await context.close();
  }

  // 15 — architecture page (light) full page
  {
    const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
    const page = await context.newPage();
    await page.goto(`file://${resolve(root, 'docs', 'architecture.html')}?theme=light`, {
      waitUntil: 'domcontentloaded',
    });
    await page.addStyleTag({ content: '.toolbar { display: none !important; }' });
    await page.waitForTimeout(900);
    await page.screenshot({ path: resolve(shots, '15-architecture.png'), fullPage: true });
    console.log('captured 15-architecture.png');
    await context.close();
  }
} finally {
  await browser.close();
  await server.close();
}
