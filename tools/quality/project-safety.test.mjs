import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { buildServer } from '../../apps/server/src/app.ts';
import { ProjectStore } from '../../apps/server/src/storage.ts';
import { addHall, createEmptyProject, createGpuExampleProject, removeHall } from '../../packages/core/src/index.ts';

// Optional overrides. The default is a fresh web build and Playwright Chromium.
const screenshots = process.env.AIDC_PROJECT_TEST_SCREENSHOTS;
const route = id => '/api/projects/' + id;

test('project recovery, comparison and browser storage', async t => {
  const fixture = await mkdtemp(join(tmpdir(), 'aidc-project-safety-'));
  let app, browser;
  try {
    const webDist = process.env.AIDC_PROJECT_TEST_WEB_DIST ? resolve(process.env.AIDC_PROJECT_TEST_WEB_DIST) : join(fixture, 'web-dist');
    if (!process.env.AIDC_PROJECT_TEST_WEB_DIST) {
      const { build } = await import('vite');
      await build({ root: fileURLToPath(new URL('../../apps/web', import.meta.url)), build: { outDir: webDist, emptyOutDir: true }, logLevel: 'warn' });
    }
    delete process.env.AIDC_SHARED_SECRET;
    app = await buildServer({
      webDist, seed: false, dataDir: join(fixture, 'projects'), catalogDir: join(fixture, 'catalog'), trashDir: join(fixture, 'trash'),
    });
    const address = await app.listen({ host: '127.0.0.1', port: 0 });
    browser = await chromium.launch({ headless: true, executablePath: process.env.AIDC_PROJECT_TEST_CHROMIUM });
    if (screenshots) await mkdir(screenshots, { recursive: true });
    const shot = async (page, file) => {
      if (!screenshots) return;
      await page.evaluate(() => document.fonts.ready);
      await page.mouse.move(3, 3);
      await page.screenshot({ path: join(screenshots, file) });
    };
    const add = async project => {
      const response = await app.inject({ method: 'POST', url: '/api/projects', payload: project });
      assert.equal(response.statusCode, 201, response.body);
      return response.json();
    };
    const withPage = async run => {
      const context = await browser.newContext({ viewport: { width: 1920, height: 1080 } });
      await context.addInitScript(() => localStorage.setItem('aidc:uiLocale', 'ko'));
      const page = await context.newPage();
      page.setDefaultTimeout(12_000);
      const errors = [];
      page.on('pageerror', error => errors.push(error.message));
      try { await run(page); assert.deepEqual(errors, []); }
      finally { await context.close(); }
    };
    const active = (page, id) => page.waitForFunction(wanted => {
      const state = window.__aidcApp?.getState();
      return state?.bootStatus === 'ready' && state.project.id === wanted && !state.projectLoading && !state.atHome;
    }, id);
    const open = async (page, id = '') => {
      await page.goto(address + (id ? '?project=' + id : ''));
      if (id) await active(page, id);
      else await page.locator('[data-home-screen]').waitFor();
    };
    const projectAction = async (page, selector) => {
      await page.locator('button[aria-controls="project-actions"]').click();
      await page.locator('#project-actions').locator(selector).click();
    };
    const importFile = async (page, project) => {
      await page.locator('[data-home-screen] input[type=file]').setInputFiles({
        name: 'copy.aidc.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(project)),
      });
      await page.getByRole('button', { name: '사본 만들기', exact: true }).click();
      await page.locator('[data-project-dialog=import]').waitFor({ state: 'hidden' });
      return page.evaluate(() => window.__aidcApp.getState().project.id);
    };
    const a = await add({ ...createGpuExampleProject('mi355x', 128), name: 'QA 설계 A' });
    const b = await add(createEmptyProject({ name: 'QA 설계 B' }));

    await t.test('preserves the unsaved edit before switching after remote deletion', () => withPage(async page => {
      const target = await add(createEmptyProject({ name: 'QA 서버 삭제' }));
      await open(page, target.id);
      await page.waitForFunction(id => window.__aidcApp.getState().projects.some(project => project.id === id), target.id);
      assert.equal((await app.inject({ method: 'DELETE', url: route(target.id) })).statusCode, 200);

      const accepted = await page.evaluate(async () => {
        const get = window.__aidcApp.getState;
        const edited = get().update(project => { project.client = 'QA 삭제 직전 편집'; });
        await get().refreshProjects();
        return edited;
      });
      assert.equal(accepted, true);
      await page.waitForFunction(() => window.__aidcApp.getState().project.id.startsWith('recovery-'));
      const copyId = await page.evaluate(() => window.__aidcApp.getState().project.id);
      assert.equal(await page.evaluate(() => window.__aidcApp.getState().project.client), 'QA 삭제 직전 편집');
      assert.equal((await app.inject(route(copyId))).statusCode, 404);
      await shot(page, 'remote-delete-recovery.png');
      await open(page, copyId);
      assert.equal(await page.evaluate(() => window.__aidcApp.getState().project.client), 'QA 삭제 직전 편집');
    }));

    await t.test('syncs edits to the same file after the original import response is lost', () => withPage(async page => {
      await open(page);
      let id;
      await page.route('**/api/projects/import', async intercepted => {
        const committed = await intercepted.fetch();
        assert.equal(committed.status(), 201);
        id = (await committed.json()).id;
        await intercepted.abort('connectionreset');
      });
      const source = createEmptyProject({ name: 'QA 응답 유실 사본' });
      const localId = await importFile(page, source);
      assert.ok(id);
      assert.equal(localId, id);
      await page.evaluate(async () => {
        const get = window.__aidcApp.getState;
        get().update(project => { project.client = 'QA 응답 유실 후 편집'; });
        await get().save();
      });
      await open(page, id);
      const save = page.waitForResponse(response => response.url() === address + route(id)
        && response.request().method() === 'PUT' && response.status() === 200);
      await page.locator('[data-project-save]').click();
      assert.equal((await save).status(), 200);
      await page.waitForFunction(() => !window.__aidcApp.getState().dirty);
      assert.equal((await app.inject(route(id))).json().client, 'QA 응답 유실 후 편집');
      const list = (await app.inject('/api/projects')).json();
      assert.equal(list.filter(project => project.name === source.name).length, 1);
    }));

    await t.test('keeps a newer browser draft through a reload while another upload is waiting', () => withPage(async page => {
      const original = await add(createEmptyProject({ name: 'QA 저장 중 추가 편집' }));
      await open(page, original.id);
      let sawUpload, releaseUpload;
      const uploading = new Promise(resolve => { sawUpload = resolve; });
      const hold = new Promise(resolve => { releaseUpload = resolve; });
      await page.route('**' + route(original.id), async request => {
        if (request.request().method() !== 'PUT') return request.continue();
        sawUpload();
        await hold;
        await request.abort().catch(() => undefined);
      });
      try {
        const edit = value => page.evaluate(name => window.__aidcApp.getState().update(project => { project.name = name; }), value);
        assert.equal(await edit('QA 먼저 보낸 편집'), true);
        await page.locator('[data-project-save]').click();
        await uploading;
        assert.equal(await edit('QA 저장 중에 입력한 편집'), true);
        await page.waitForFunction(() => window.__aidcApp.getState().saveStatus === 'browser');
        await open(page, original.id);
        assert.equal(await page.evaluate(() => window.__aidcApp.getState().project.name), 'QA 저장 중에 입력한 편집');
        assert.equal(await page.evaluate(() => window.__aidcApp.getState().saveStatus), 'browser');
        await shot(page, 'newer-edit-reopened.png');
      } finally { releaseUpload(); }
    }));

    await t.test('resumes the first upload of an offline copy after the response is lost', () => withPage(async page => {
      const offline = '**/api/**';
      await page.route(offline, request => request.abort());
      await open(page);
      const source = createEmptyProject({ name: 'QA 오프라인 첫 저장' });
      const id = await importFile(page, source);
      await page.unroute(offline);
      const lost = async request => {
        if (request.request().method() !== 'PUT') return request.continue();
        assert.equal((await request.fetch()).status(), 201);
        await request.abort('connectionreset');
      };
      await page.route('**' + route(id), lost);
      await page.locator('[data-project-save]').click();
      await page.waitForFunction(() => {
        const state = window.__aidcApp.getState();
        return state.saveStatus === 'browser' && !state.serverOnline && !!state.saveOrigin.saveReceipts?.length;
      });
      await page.unroute('**' + route(id), lost);
      await page.evaluate(async () => {
        const get = window.__aidcApp.getState;
        get().update(project => { project.client = 'QA 첫 저장 응답 유실 뒤 편집'; });
        await get().save();
      });
      await open(page, id);
      const saved = page.waitForResponse(response => response.url() === address + route(id)
        && response.request().method() === 'PUT' && response.status() === 200);
      await page.locator('[data-project-save]').click();
      await saved;
      await page.waitForFunction(() => !window.__aidcApp.getState().dirty);
      assert.equal((await app.inject(route(id))).json().client, 'QA 첫 저장 응답 유실 뒤 편집');
      const list = (await app.inject('/api/projects')).json();
      assert.equal(list.filter(project => project.name === source.name).length, 1);
    }));

    await t.test('retries a large trash restore with the original ID and version history', () => withPage(async page => {
      const id = 'qa-large-restore-'.padEnd(128, 'a');
      const size = 6 * 1024 * 1024;
      const project = { ...createEmptyProject({ name: 'QA 대용량 프로젝트 복원' }), id, description: 'A'.repeat(size) };
      const imported = await app.inject({ method: 'POST', url: '/api/projects/import', headers: { 'x-aidc-import-id': id }, payload: project });
      assert.equal(imported.statusCode, 201);
      const note = 'QA 삭제 전 버전 기록';
      const checkpoint = await app.inject({ method: 'POST', url: route(id) + '/versions', payload: { note } });
      assert.equal(checkpoint.statusCode, 201);

      await open(page, id);
      await projectAction(page, '[data-menu-delete]');
      const deleting = page.locator('[data-project-dialog=delete]');
      await deleting.locator('[data-project-confirm]').click();
      await deleting.waitFor({ state: 'hidden' });
      await page.waitForFunction(deleted => window.__aidcApp.getState().project.id !== deleted, id);
      await projectAction(page, '[data-menu-trash]');
      const trash = page.locator('[data-project-dialog=trash]');
      const row = trash.locator('[data-trash-entry]').filter({ hasText: project.name });
      await row.waitFor();
      await shot(page, 'large-project-in-trash.png');

      const put = ProjectStore.prototype.put;
      ProjectStore.prototype.put = async function (saved, options) {
        if (saved.id === id) throw Object.assign(new Error('No space left on device'), { code: 'ENOSPC' });
        return put.call(this, saved, options);
      };
      try {
        await row.locator('[data-trash-restore]').click();
        await trash.getByRole('alert').filter({ hasText: 'No space left on device' }).waitFor();
        await shot(page, 'large-project-restore-failed.png');
      } finally {
        ProjectStore.prototype.put = put;
      }

      let extraDownloads = 0;
      page.on('request', request => {
        if (request.method() === 'GET' && new URL(request.url()).pathname === route(id)) extraDownloads++;
      });
      await row.locator('[data-trash-restore]').click();
      await active(page, id);
      await trash.waitFor({ state: 'hidden' });
      assert.equal(extraDownloads, 0);
      assert.equal(await page.evaluate(length => window.__aidcApp.getState().project.description === 'A'.repeat(length), size), true);
      await projectAction(page, '[data-versions-button]');
      const history = page.locator('[data-versions-drawer]');
      await history.getByText(note, { exact: true }).waitFor();
      await shot(page, 'large-project-restored.png');
    }));

    await t.test('stops comparison until the removed hall is explicitly replaced', () => withPage(async page => {
      const expansion = addHall({ ...createGpuExampleProject('mi355x', 128), name: 'QA 증설 설계' }, { name: 'QA 선택한 증설 홀' });
      const remote = await add(expansion.project);
      await open(page, a.id);
      await page.locator('[data-nav-page=comparison]').click();
      const panel = page.locator('[data-design-comparison]');
      await panel.getByRole('combobox', { name: 'B안', exact: true }).selectOption('p/' + remote.id);
      const hall = panel.getByRole('combobox', { name: 'B안의 홀', exact: true });
      await hall.selectOption(expansion.hallId);
      const run = panel.getByRole('button', { name: '비교 실행' });
      await run.click();
      await panel.getByRole('table').waitFor();
      const update = await app.inject({
        method: 'PUT', url: route(remote.id), headers: { 'if-match': '"' + remote.updatedAt + '"' }, payload: removeHall(remote, expansion.hallId),
      });
      assert.equal(update.statusCode, 200);
      await run.click();
      await panel.getByRole('alert').filter({ hasText: '선택한 홀이 이 설계에 없습니다.' }).waitFor();
      assert.equal(await run.isDisabled(), true);
      assert.equal(await panel.getByRole('table').count(), 0);
      await shot(page, 'comparison-hall-reselect.png');
      await hall.selectOption(update.json().halls[0].id);
      await run.click();
      await panel.getByRole('table').waitFor();
    }));

    await t.test('keeps separate offline projects, compares them, and removes only the selected copy', () => withPage(async page => {
      await open(page, a.id);
      await projectAction(page, '[data-menu-browser]');
      const dialog = page.locator('[data-project-dialog=browser]');
      const entry = id => dialog.locator('[data-browser-entry="' + id + '"][data-browser-kind=offline]');
      for (const item of [a, b]) {
        await dialog.getByLabel('오프라인에서 열 프로젝트').selectOption(item.id);
        await dialog.locator('[data-browser-pin]').click();
        await entry(item.id).waitFor();
      }
      await entry(b.id).getByRole('button', { name: '용량 확인' }).click();
      await entry(b.id).getByText('JSON 용량', { exact: false }).waitFor();
      await shot(page, 'browser-storage.png');

      await page.route('**/api/**', request => request.abort());
      await open(page, a.id);
      await open(page, b.id);
      await page.locator('[data-nav-page=comparison]').click();
      const panel = page.locator('[data-design-comparison]');
      await panel.getByRole('combobox', { name: 'B안', exact: true }).selectOption('o/' + a.id);
      await panel.getByRole('button', { name: '비교 실행' }).click();
      await panel.getByRole('table').waitFor();

      await projectAction(page, '[data-menu-browser]');
      await entry(a.id).getByRole('button', { name: '브라우저에서 삭제' }).click();
      await dialog.locator('[data-browser-confirm-remove]').click();
      await entry(a.id).waitFor({ state: 'detached' });
      assert.equal(await entry(b.id).count(), 1);
      assert.equal((await app.inject(route(a.id))).statusCode, 200);
      await open(page, b.id);
    }));

    await t.test('compares browser-only file copies and discards an open copy without recreating it', () => withPage(async page => {
      await page.route('**/api/**', request => request.abort());
      await open(page);
      const first = await importFile(page, createEmptyProject({ name: 'QA 브라우저 사본 A' }));
      await page.locator('button.brand').click();
      const second = await importFile(page, createEmptyProject({ name: 'QA 브라우저 사본 B' }));
      assert.notEqual(first, second);
      await page.locator('[data-nav-page=comparison]').click();
      const panel = page.locator('[data-design-comparison]');
      await panel.getByRole('combobox', { name: 'B안', exact: true }).selectOption('d/' + first);
      await panel.getByRole('button', { name: '비교 실행' }).click();
      await panel.getByRole('table').waitFor();

      await projectAction(page, '[data-menu-browser]');
      const dialog = page.locator('[data-project-dialog=browser]');
      const row = dialog.locator('[data-browser-entry="' + second + '"]');
      await row.getByRole('button', { name: '브라우저에서 삭제' }).click();
      await dialog.locator('[data-browser-confirm-remove]').click();
      await row.waitFor({ state: 'detached' });
      await page.reload();
      await page.locator('[data-home-recent="' + first + '"]').waitFor();
      assert.equal(await page.locator('[data-home-recent="' + second + '"]').count(), 0);
      assert.equal((await app.inject(route(second))).statusCode, 404);
    }));
  } finally {
    await browser?.close();
    app?.server.closeAllConnections?.();
    await app?.close();
    await rm(fixture, { recursive: true, force: true });
  }
});
