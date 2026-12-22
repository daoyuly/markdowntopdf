import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { chromium } from 'playwright-core';
import { startStaticServer } from './lib/static-server.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '..');
const dist = resolve(root, 'dist');

const results = [];
let browser;
let server;

async function step(name, fn) {
  const started = Date.now();
  try {
    await fn();
    results.push({ name, ok: true, ms: Date.now() - started });
    console.log(`  PASS  ${name} (${Date.now() - started}ms)`);
  } catch (error) {
    results.push({ name, ok: false, ms: Date.now() - started, error: String(error?.message ?? error) });
    console.error(`  FAIL  ${name}\n        ${error?.message ?? error}`);
    throw error;
  }
}

function trackErrors(page) {
  const errors = [];
  page.on('pageerror', (error) => errors.push(`pageerror: ${error.message}`));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(`console: ${message.text()}`);
  });
  return errors;
}

async function openPage(context, path = '/') {
  const page = await context.newPage();
  // verify-ui covers the full design-demo surface. The default beta UI hides
  // the simulated WebGPU model manager; opt in to the design preview here.
  await page.addInitScript(() => {
    try {
      localStorage.setItem('web-lmstudio.design-preview', '1')
    } catch {
      /* ignore */
    }
  });
  const errors = trackErrors(page);
  await page.goto(`${server.url}${path}`, { waitUntil: 'networkidle' });
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(350);
  return { page, errors };
}

async function main() {
  server = await startStaticServer(dist);
  browser = await chromium.launch({
    channel: 'chrome',
    headless: true,
    args: ['--enable-unsafe-webgpu', '--enable-features=WebGPU'],
  });

  const browserVersion = browser.version();
  console.log(`\nweb-lmstudio prototype verification — Chrome ${browserVersion} · ${server.url}\n`);

  // ------------------------------------------------------------
  // 1. Shell & primary views
  // ------------------------------------------------------------
  const shellContext = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  const { page: shellPage, errors: shellErrors } = await openPage(shellContext);

  await step('shell: seed conversation and chat chrome render', async () => {
    assert.equal(await shellPage.title(), 'web-lmstudio — Chrome 里的本地 AI 工作室');
    assert.equal(await shellPage.locator('.msg').count(), 2);
    assert.match(await shellPage.locator('.chat-heading h1').innerText(), /会议纪要/);
    assert.ok(await shellPage.locator('.inspector.is-open').isVisible());
    assert.ok(await shellPage.locator('.sidebar').isVisible());
    assert.equal(await shellPage.locator('.new-chat-btn').count(), 1);
    const overflow = await shellPage.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
    assert.equal(overflow, false, 'desktop should not have horizontal overflow');
  });

  await step('models: real capability probe, records and runtime cards', async () => {
    await shellPage.locator('.nav-item', { hasText: '模型库' }).click();
    await shellPage.locator('.page-heading h1').waitFor();
    assert.match(await shellPage.locator('.page-heading h1').innerText(), /模型库/);
    await shellPage.waitForFunction(
      () => !document.querySelector('.hardware-panel h2')?.textContent?.includes('正在检查'),
      null,
      { timeout: 10000 },
    );
    assert.equal(await shellPage.locator('.model-row').count(), 5);
    assert.equal(await shellPage.locator('.runtime-card').count(), 2);
    assert.ok((await shellPage.locator('.hardware-stats').innerText()).includes('模型缓存'));
    const webgpuText = await shellPage.locator('.hardware-main h2').innerText();
    assert.match(webgpuText, /WebGPU/);
    console.log(`        probed: ${webgpuText} · ${await shellPage.locator('.hardware-main p').innerText()}`);
  });

  await step('models: detail modal opens and closes', async () => {
    await shellPage.locator('.model-name').nth(1).click();
    await shellPage.locator('.modal-card').waitFor();
    assert.match(await shellPage.locator('.modal-card').innerText(), /Llama 3.2 1B Instruct/);
    await shellPage.locator('.modal-head .icon-btn').click();
    assert.equal(await shellPage.locator('.modal-card').count(), 0);
  });

  await step('prompts and developer views render', async () => {
    await shellPage.locator('.nav-item', { hasText: '提示词' }).click();
    await shellPage.locator('.prompt-card').first().waitFor();
    assert.equal(await shellPage.locator('.prompt-card').count(), 6);
    await shellPage.locator('.nav-item', { hasText: '开发者' }).click();
    await shellPage.locator('.dev-grid').waitFor();
    assert.equal(await shellPage.locator('.dev-card').count(), 4);
    assert.match(await shellPage.locator('.dev-gateway').innerText(), /未启用/);
  });

  assert.deepEqual(shellErrors, [], `unexpected console errors: ${shellErrors.join('; ')}`);
  await shellContext.close();

  // ------------------------------------------------------------
  // 2. Chat: send, stream, stop, regenerate, persistence
  // ------------------------------------------------------------
  const chatContext = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  const { page: chatPage, errors: chatErrors } = await openPage(chatContext);

  await step('chat: new conversation shows starter prompts', async () => {
    await chatPage.locator('.new-chat-btn').click();
    await chatPage.locator('.chat-empty').waitFor();
    assert.equal(await chatPage.locator('.msg').count(), 0);
    assert.equal(await chatPage.locator('.suggestion-card').count(), 3);
    assert.equal(await chatPage.locator('.chat-heading h1').innerText(), '新对话');
  });

  await step('chat: send prompt, stream answer and render code', async () => {
    await chatPage.locator('.composer textarea').fill(
      '用 TypeScript 写一个 fetchWithRetry，要求支持超时、取消和指数退避。',
    );
    await chatPage.locator('.composer textarea').press('Enter');
    await chatPage.locator('.msg-assistant .code-block').waitFor({ timeout: 9000 });
    await chatPage.waitForFunction(() => !document.querySelector('.send-btn.is-stop'), null, {
      timeout: 9000,
    });
    assert.equal(await chatPage.locator('.msg').count(), 2);
    assert.match(await chatPage.locator('.chat-heading h1').innerText(), /TypeScript/i);
    assert.match(await chatPage.locator('.msg-assistant .code-block').innerText(), /fetchWithRetry/);
    assert.ok(await chatPage.locator('.msg-stats').isVisible());
    assert.equal(await chatPage.locator('.composer textarea').inputValue(), '');
  });

  await step('chat: stop generation keeps partial text; regenerate completes', async () => {
    await chatPage.locator('.composer textarea').fill(
      '请把这段想法整理成一条可执行的建议：把离线当成默认场景，而不是异常处理。',
    );
    await chatPage.locator('.composer textarea').press('Enter');
    await chatPage.locator('.send-btn.is-stop').waitFor({ timeout: 3000 });
    await chatPage.waitForTimeout(180);
    await chatPage.locator('.send-btn.is-stop').click();
    await chatPage.waitForFunction(() => !document.querySelector('.send-btn.is-stop'));
    assert.equal(await chatPage.locator('.msg').count(), 4);
    const lastText = await chatPage.locator('.msg-assistant').last().innerText();
    assert.ok(lastText.length > 12, 'assistant message should keep partial text after stop');
    await chatPage.locator('.msg-assistant').last().getByRole('button', { name: '重新生成' }).click();
    await chatPage.waitForFunction(() => !document.querySelector('.send-btn.is-stop'), null, {
      timeout: 9000,
    });
    assert.equal(await chatPage.locator('.msg').count(), 4);
    assert.ok(await chatPage.locator('.msg-assistant').last().locator('.md').innerText());
  });

  await step('chat: state survives a page reload', async () => {
    await chatPage.reload({ waitUntil: 'networkidle' });
    await chatPage.locator('.chat-heading h1').waitFor();
    assert.equal(await chatPage.locator('.msg').count(), 4);
    assert.match(await chatPage.locator('.chat-heading h1').innerText(), /TypeScript/i);
  });

  await step('chat: model picker lists installed models', async () => {
    await chatPage.locator('.model-switch-btn').click();
    await chatPage.locator('.model-picker').waitFor();
    assert.ok((await chatPage.locator('.picker-row').count()) >= 2);
    await chatPage.locator('.popover-scrim').click({ position: { x: 8, y: 8 } });
    assert.equal(await chatPage.locator('.model-picker').count(), 0);
  });

  assert.deepEqual(chatErrors, [], `unexpected console errors: ${chatErrors.join('; ')}`);
  await chatContext.close();

  // ------------------------------------------------------------
  // 3. Model download / load / active model switch
  // ------------------------------------------------------------
  const modelContext = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  const { page: modelPage, errors: modelErrors } = await openPage(modelContext, '/#/models');

  await step('models: filter tabs change the visible model rows', async () => {
    await modelPage.locator('.hardware-main h2').waitFor();
    await modelPage.waitForFunction(
      () => !document.querySelector('.hardware-panel h2')?.textContent?.includes('正在检查'),
      null,
      { timeout: 10000 },
    );
    await modelPage.getByRole('tab', { name: /已安装/ }).click();
    assert.equal(await modelPage.locator('.model-row').count(), 2);
    await modelPage.getByRole('tab', { name: /待下载/ }).click();
    assert.equal(await modelPage.locator('.model-row').count(), 3);
    await modelPage.getByRole('tab', { name: /全部/ }).click();
    assert.equal(await modelPage.locator('.model-row').count(), 5);
  });

  await step('models: download, integrity toast, load and switch active model', async () => {
    const row = modelPage.locator('.model-row', { hasText: 'Gemma 2 2B' });
    await row.getByRole('button', { name: '下载' }).click();
    await row.locator('.model-progress').waitFor();
    await row.getByRole('button', { name: '加载' }).waitFor({ timeout: 12000 });
    await row.getByRole('button', { name: '加载' }).click();
    await row.locator('.loaded-label').waitFor({ timeout: 12000 });
    assert.match(await row.innerText(), /运行中/);
    assert.equal(await modelPage.locator('.model-row.is-active').count(), 1);
    assert.match(await modelPage.locator('.model-row.is-active').innerText(), /Gemma 2 2B/);
    await modelPage.locator('.nav-item', { hasText: '对话' }).click();
    await modelPage.locator('.chat-view').waitFor();
    assert.match(await modelPage.locator('.model-switch-btn').innerText(), /Gemma 2 2B/);
  });

  await step('models: cancel a download returns the row to 待下载', async () => {
    await modelPage.locator('.nav-item', { hasText: '模型库' }).click();
    await modelPage.locator('.page-heading h1').waitFor();
    const row = modelPage.locator('.model-row', { hasText: 'Qwen2.5 3B' });
    await row.getByRole('button', { name: '下载' }).click();
    await row.locator('.model-progress').waitFor();
    await row.getByRole('button', { name: '取消' }).click();
    await row.getByRole('button', { name: '下载' }).waitFor();
    assert.equal(await row.locator('.model-progress').count(), 0);
  });

  assert.deepEqual(modelErrors, [], `unexpected console errors: ${modelErrors.join('; ')}`);
  await modelContext.close();

  // ------------------------------------------------------------
  // 4. Prompt library: use template, create prompt, settings
  // ------------------------------------------------------------
  const promptContext = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  const { page: promptPage, errors: promptErrors } = await openPage(promptContext, '/#/prompts');

  await step('prompts: using a template starts a new conversation with a filled draft', async () => {
    await promptPage.locator('.prompt-card').first().getByRole('button', { name: /使用模板/ }).click();
    await promptPage.locator('.chat-view').waitFor();
    assert.equal(await promptPage.locator('.chat-heading h1').innerText(), '新对话');
    assert.match(await promptPage.locator('.composer textarea').inputValue(), /会议记录/);
  });

  await step('prompts: create a custom prompt through the modal', async () => {
    await promptPage.locator('.nav-item', { hasText: '提示词' }).click();
    await promptPage.locator('.page-heading h1').waitFor();
    await promptPage.locator('.page-heading').getByRole('button', { name: '新建提示词' }).click();
    await promptPage.locator('.prompt-form').waitFor();
    await promptPage.locator('.prompt-form input').nth(0).fill('需求 → 验收清单');
    await promptPage.locator('.prompt-form input').nth(1).fill('把需求描述转成可执行的验收清单。');
    await promptPage.locator('.prompt-form textarea').fill('按 Given / When / Then 输出。\n\n{{input}}');
    await promptPage.getByRole('button', { name: '保存提示词' }).click();
    await promptPage.waitForFunction(() => !document.querySelector('.prompt-form'));
    assert.equal(await promptPage.locator('.prompt-card').count(), 7);
    assert.match(await promptPage.locator('.prompt-grid').innerText(), /需求 → 验收清单/);
  });

  await step('settings: theme switch, confirmation flows and persistence', async () => {
    await promptPage.getByRole('button', { name: '打开设置' }).click();
    await promptPage.locator('.modal-card').waitFor();
    await promptPage.locator('.theme-option', { hasText: '深色' }).click();
    await promptPage.waitForFunction(() => document.documentElement.dataset.theme === 'dark', null, { timeout: 5000 }).catch((e) => { throw new Error('stage A: theme did not become dark: ' + e.message); });
    await promptPage.getByRole('button', { name: '关闭弹窗' }).click();
    await promptPage.reload({ waitUntil: 'networkidle' });
    await promptPage.waitForFunction(() => document.documentElement.dataset.theme === 'dark', null, { timeout: 5000 }).catch((e) => { throw new Error('stage B: dark theme did not persist: ' + e.message); });
    await promptPage.getByRole('button', { name: '打开设置' }).click();
    await promptPage.locator('.settings-row-action', { hasText: '清空所有对话' }).click();
    await promptPage.getByRole('button', { name: '确认清空' }).click();
    await promptPage.waitForFunction(() => !document.querySelector('.modal-card'), null, { timeout: 5000 }).catch((e) => { throw new Error('stage C: modal did not close after clear: ' + e.message); });
    assert.equal(await promptPage.locator('.conversation-item').count(), 1);
    await promptPage.locator('.nav-item', { hasText: '对话' }).click();
    await promptPage.locator('.chat-empty').waitFor();
    assert.equal(await promptPage.locator('.msg').count(), 0);
  });

  assert.deepEqual(promptErrors, [], `unexpected console errors: ${promptErrors.join('; ')}`);
  await promptContext.close();

  // ------------------------------------------------------------
  // 5. Onboarding: probe -> choose -> download/load -> enter studio
  // ------------------------------------------------------------
  const onboardingContext = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  const { page: onboardingPage, errors: onboardingErrors } = await openPage(
    onboardingContext,
    '/#/onboarding',
  );

  await step('onboarding: real probe rows and model choice render', async () => {
    await onboardingPage.locator('.probe-row').first().waitFor();
    assert.equal(await onboardingPage.locator('.probe-row').count(), 4);
    await onboardingPage.waitForFunction(
      () => !document.querySelector('.probe-state-pending'),
      null,
      { timeout: 10000 },
    );
    assert.match(await onboardingPage.locator('.onb-card').innerText(), /CAPABILITY CHECK/);
    await onboardingPage.getByRole('button', { name: /继续，选模型/ }).click();
    await onboardingPage.locator('.onb-choice').first().waitFor();
    assert.equal(await onboardingPage.locator('.onb-choice').count(), 2);
    await onboardingPage.getByRole('button', { name: /就用它/ }).click();
    await onboardingPage.locator('.onb-progress-block').waitFor();
    assert.match(await onboardingPage.locator('.onb-card').innerText(), /Qwen2.5 3B Instruct/);
  });

  await step('onboarding: download + load simulated model and enter an empty chat', async () => {
    await onboardingPage.getByRole('button', { name: /下载并加载/ }).click();
    await onboardingPage.getByText('模型已就绪', { exact: true }).waitFor({ timeout: 15000 });
    assert.ok(await onboardingPage.getByRole('button', { name: /进入工作台/ }).isEnabled());
    await onboardingPage.getByRole('button', { name: /进入工作台/ }).click();
    await onboardingPage.locator('.chat-empty').waitFor();
    assert.match(await onboardingPage.locator('.model-switch-btn').innerText(), /Qwen2.5 3B/);
    assert.equal(await onboardingPage.locator('.conversation-item').first().innerText().then((t) => t.includes('新对话')), true);
  });

  assert.deepEqual(onboardingErrors, [], `unexpected console errors: ${onboardingErrors.join('; ')}`);
  await onboardingContext.close();

  // ------------------------------------------------------------
  // 6. Side panel: context card, quick action, new thread, remove context
  // ------------------------------------------------------------
  const sideContext = await browser.newContext({ viewport: { width: 1200, height: 1000 } });
  const { page: sidePage, errors: sideErrors } = await openPage(sideContext, '/sidepanel.html');

  await step('side panel: context card and seeded page thread render', async () => {
    await sidePage.locator('.sp-shell').waitFor();
    assert.equal(await sidePage.locator('.sp-context-card').count(), 1);
    assert.match(await sidePage.locator('.sp-context-card').innerText(), /Local-first interfaces/);
    assert.equal(await sidePage.locator('.sp-msg').count(), 2);
    assert.equal(await sidePage.locator('.sp-quick-actions button').count(), 3);
  });

  await step('side panel: quick action sends a prompt and streams an answer', async () => {
    await sidePage.getByRole('button', { name: '解释这段' }).click();
    await sidePage.waitForFunction(() => document.querySelectorAll('.sp-msg').length >= 4, null, {
      timeout: 3000,
    });
    await sidePage.waitForFunction(() => !document.querySelector('.sp-composer .send-btn.is-stop'), null, {
      timeout: 9000,
    });
    assert.equal(await sidePage.locator('.sp-msg').count(), 4);
    assert.match(await sidePage.locator('.sp-msg').last().innerText(), /先写本地/);
  });

  await step('side panel: new thread and removable context', async () => {
    await sidePage.getByRole('button', { name: '新建侧边栏对话' }).click();
    await sidePage.locator('.sp-empty').waitFor();
    await sidePage.getByRole('button', { name: '移除页面上下文' }).click();
    assert.equal(await sidePage.locator('.sp-context-card').count(), 0);
    assert.equal(await sidePage.locator('.sp-context-restore').count(), 1);
  });

  assert.deepEqual(sideErrors, [], `unexpected console errors: ${sideErrors.join('; ')}`);
  await sideContext.close();

  // ------------------------------------------------------------
  // 7. Mobile: no horizontal overflow and drawer navigation
  // ------------------------------------------------------------
  const mobileContext = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    isMobile: true,
  });
  const { page: mobilePage, errors: mobileErrors } = await openPage(mobileContext);

  await step('mobile: chat fits the viewport; sidebar drawer navigates to models', async () => {
    assert.equal(
      await mobilePage.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
      true,
    );
    await mobilePage.getByRole('button', { name: '打开侧栏' }).click();
    await mobilePage.locator('.sidebar.is-open').waitFor();
    await mobilePage.locator('.sidebar .nav-item', { hasText: '模型库' }).click();
    await mobilePage.locator('.page-heading h1').waitFor();
    assert.equal(await mobilePage.locator('.sidebar.is-open').count(), 0);
    assert.equal(
      await mobilePage.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
      true,
    );
    assert.equal(await mobilePage.locator('.model-row').count(), 5);
  });

  await step('mobile: onboarding fits the viewport', async () => {
    await mobilePage.goto(`${server.url}/#/onboarding`, { waitUntil: 'networkidle' });
    await mobilePage.locator('.onb-card').waitFor();
    assert.equal(
      await mobilePage.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
      true,
    );
  });

  assert.deepEqual(mobileErrors, [], `unexpected console errors: ${mobileErrors.join('; ')}`);
  await mobileContext.close();

  // ------------------------------------------------------------
  // 8. Keyboard / theme
  // ------------------------------------------------------------
  const keyContext = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const { page: keyPage, errors: keyErrors } = await openPage(keyContext);

  await step('keyboard: N creates a new conversation; theme toggle works', async () => {
    const before = await keyPage.locator('.conversation-item').count();
    await keyPage.locator('body').click({ position: { x: 5, y: 5 } });
    await keyPage.keyboard.press('n');
    await keyPage.locator('.chat-empty').waitFor();
    assert.equal(await keyPage.locator('.conversation-item').count(), before + 1);
    await keyPage.getByRole('button', { name: '切换到深色主题' }).click();
    await keyPage.waitForFunction(() => document.documentElement.dataset.theme === 'dark');
  });

  assert.deepEqual(keyErrors, [], `unexpected console errors: ${keyErrors.join('; ')}`);
  await keyContext.close();

  const failed = results.filter((result) => !result.ok);
  const report = {
    generatedAt: new Date().toISOString(),
    browser: `Chrome ${browserVersion}`,
    viewport: '1440x1000 desktop / 390x844 mobile',
    network: 'local static server; no external network requests required for the flow',
    passed: results.length - failed.length,
    failed: failed.length,
    results,
  };
  await writeFile(resolve(root, 'docs', 'verification.json'), `${JSON.stringify(report, null, 2)}\n`);
  console.log(`\n${report.passed}/${results.length} checks passed.\n`);
}

try {
  await main();
} catch (error) {
  console.error('\nVerification stopped early:', error?.message ?? error);
  process.exitCode = 1;
} finally {
  if (browser) await browser.close();
  if (server) await server.close();
}
