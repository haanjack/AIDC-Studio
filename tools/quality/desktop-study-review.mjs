// Exercise the packaged app and its real local server using a throwaway profile.
// node tools/quality/desktop-study-review.mjs --executable /path/to/AIDC-Studio [--output directory] [--view3d] [--mcp]
import assert from 'node:assert/strict';
import { copyFile, mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { _electron as electron } from 'playwright';

const { values } = parseArgs({ options: {
  executable: { type: 'string' }, output: { type: 'string', default: '_workspace/desktop-study-review' },
  view3d: { type: 'boolean' }, mcp: { type: 'boolean' },
} });
assert.ok(values.executable, 'Specify the packaged app executable with --executable');
await mkdir(values.output, { recursive: true });
const out = await mkdtemp(resolve(values.output, 'run-'));
const data = resolve(out, 'projects'), profile = resolve(out, 'profile');
await mkdir(data);
const id = 'rail-tp8-ep8';
await copyFile(resolve('examples/architecture', id + '.aidc.json'), resolve(data, id + '.json'));
const env = { ...process.env, AIDC_DESKTOP_USER_DATA: profile, AIDC_DATA_DIR: data, AIDC_SEED: '0' };
delete env.ELECTRON_RUN_AS_NODE;
const report = { platform: process.platform, arch: process.arch, errors: [], checks: [] };
console.log(out);
let desktop, page;
const el = selector => page.locator(selector);
const shot = async name => {
  await page.waitForTimeout(300);
  await page.screenshot({ path: resolve(out, name + '.png'), scale: 'css' });
  report.checks.push(name);
  console.log(name);
};
const press = key => page.keyboard.press(key);
const mod = process.platform === 'darwin' ? 'Meta' : 'Control';
const ready = () => page.waitForFunction(() => {
  const state = window.__aidcApp?.getState();
  return state && !state.atHome && !state.projectLoading && !state.analysisPending && state.analysis;
});
async function start() {
  desktop = await electron.launch({ executablePath: resolve(values.executable), env, args: ['--user-data-dir=' + profile], timeout: 60000 });
  page = await desktop.firstWindow({ timeout: 60000 });
  page.setDefaultTimeout(20000);
  page.on('pageerror', err => report.errors.push(err.message));
  page.on('console', msg => { if (msg.type() === 'error') report.errors.push(msg.text()); });
  await el('.app').waitFor();
  report.runtime = await desktop.evaluate(({ app }) => ({
    electron: process.versions.electron, packaged: app.isPackaged, userData: app.getPath('userData'),
  }));
  assert.ok(report.runtime.packaged);
  const recent = el('[data-home-recent="' + id + '"]');
  await recent.or(el('[data-quick-find]')).first().waitFor();
  if (await recent.isVisible()) {
    await recent.click();
    await el('[data-home-open]').click();
  }
  await ready();
  assert.equal(await page.evaluate(() => window.__aidcApp.getState().project.id), id);
  await desktop.evaluate(({ BrowserWindow }) => {
    const win = BrowserWindow.getAllWindows()[0];
    win.setContentSize(1920, 1080);
    win.center();
  });
  await page.waitForFunction(() => innerWidth === 1920 && innerHeight === 1080);
  report.screen = await page.evaluate(() => ({ width: innerWidth, height: innerHeight, dpr: devicePixelRatio }));
}
async function checkControls(selector) {
  const controls = await el(selector).evaluateAll(nodes => nodes.filter(n => n.offsetWidth).map(n => {
    const style = getComputedStyle(n);
    return {
      label: n.labels?.[0]?.innerText || n.getAttribute('aria-label') || n.textContent.slice(0, 36),
      fits: n.scrollWidth <= n.clientWidth + 1 && n.scrollHeight <= n.clientHeight + 2,
      height: n.offsetHeight === parseFloat(style.getPropertyValue('--control-height')),
      font: style.fontSize === style.getPropertyValue('--control-font-size').trim(),
    };
  }));
  assert.ok(controls.length > 0, 'No visible controls matched ' + selector);
  assert.deepEqual(controls.filter(c => !c.fits || !c.height || !c.font), []);
}
async function appearance(language, theme) {
  const menu = el('.topbar-more');
  const settings = el('.workspace-sidebar [data-settings-button]');
  const hall = el('[data-hall-tabs-bar] [data-hall-menu-toggle]');
  await el('.nav').evaluate(nav => { nav.scrollTop = nav.scrollHeight; });
  const prefs = await settings.boundingBox(), project = await menu.boundingBox(), manage = await hall.boundingBox();
  assert.ok(prefs.x < 24 && prefs.y + prefs.height >= report.screen.height - 16);
  assert.ok(project.y < 24 && project.x + project.width <= report.screen.width && project.x > report.screen.width - 230);
  assert.ok(manage.y >= project.y + project.height);
  for (const button of [menu, hall, settings]) assert.match(await button.innerText(), /[A-Za-z가-힣]/);
  await el('.nav').evaluate(nav => { nav.scrollTop = 0; });
  await hall.click();
  await el('[data-hall-tabs-bar] [data-hall-action="rename"]').waitFor();
  await press('Escape');
  assert.equal(await hall.getAttribute('aria-expanded'), 'false');
  await hall.click();
  await el('[data-open-analysis]').focus();
  await page.waitForFunction(() => !document.querySelector('[data-hall-tabs-bar] .hall-menu-pop'));
  await menu.click();
  await el('[data-menu-project-settings]').click();
  await el('[data-settings-content="project"]').waitFor();
  await press('Escape');
  await page.waitForFunction(() => document.activeElement?.matches('.topbar-more'));
  await settings.click();
  await el('[data-settings-dialog] [data-ui-locale-select]').selectOption(language);
  await el('[data-settings-theme]').selectOption(theme);
  await checkControls('.settings-content :is(select, input[type=text], .btn), .settings-footer .btn');
  await el('[data-settings-close]').click();
  await page.waitForFunction(() => document.activeElement?.matches('[data-settings-button]'));
  assert.equal(await menu.getAttribute('aria-expanded'), 'false');
  await press(mod + '+,');
  await el('[data-settings-dialog]').waitFor();
  await press('Escape');
  await el('[data-settings-dialog]').waitFor({ state: 'detached' });
  await hall.click();
  await shot('hall-' + language);
  await menu.click();
  assert.equal(await hall.getAttribute('aria-expanded'), 'false');
  await shot('project-' + language);
  await press('Escape');
}
async function checkSuAssistant(language) {
  await el('[data-nav-page=architecture]').click();
  const count = el('[data-su-definition] input[type=number]').last();
  await count.waitFor();
  const requests = [];
  const watch = r => { if (r.url().endsWith('/api/chat')) requests.push(r.url()); };
  page.on('request', watch);
  try {
    const ask = async text => {
      const input = el('[data-assistant-input]');
      await input.fill(text);
      await el('[data-assistant-send]').click();
    };
    await el('[data-assistant-button]').click();
    await ask(language === 'en' ? 'SU를 4개를 사용하도록 설정해줘' : 'Please set 4 SU at the compute');
    const apply = el('[data-apply-su-draft]');
    await apply.waitFor();
    assert.equal(await apply.innerText(), language === 'en' ? 'Apply to SU draft' : 'SU 초안에 반영');
    assert.match(await el('[data-assistant-msg=app]').last().innerText(), /2,048/);
    assert.equal(await count.inputValue(), '1');
    await apply.click();
    await page.waitForFunction(() =>
      [...document.querySelectorAll('[data-su-definition] input[type=number]')].at(-1)?.value === '4');
    await ask(language === 'en' ? '현재 출력 처리량을 알려줘' : 'Show current output throughput');
    await el('[data-assistant-msg=app]').filter({ hasText: '65,536 tok/s' }).waitFor();
    assert.equal(await page.evaluate(() => window.__aidcApp.getState().analysis.summary.gpus), 512);
    assert.deepEqual(requests, []);
    await shot('su-assistant-' + language);
    await el('.assistant-drawer .help-head button').nth(1).click();
    await press('Escape');
  } finally {
    page.off('request', watch);
  }
}
async function find(query) {
  await press(mod + '+k');
  await el('.quick-find input').fill(query);
  await el('.quick-find [cmdk-item][aria-selected=true]').waitFor();
}
const run = async study => {
  await el('[data-' + study + '-run]').click();
  await el('[data-' + study + '-results]').waitFor();
};
async function checkSplit() {
  const [input, output] = await Promise.all([el('.study-inputs').boundingBox(), el('.study-output').boundingBox()]);
  assert.ok(output.x >= input.x + input.width && Math.abs(input.y - output.y) < 2, 'Expected adjacent panes');
  assert.ok(await el('.panel-body').evaluate(e => e.scrollWidth <= e.clientWidth + 1), 'Horizontal overflow');
}
// Use only the temporary profile and the packaged app's actual client settings.
async function checkMcp() {
  const { Client } = await import('@modelcontextprotocol/client');
  const { StdioClientTransport } = await import('@modelcontextprotocol/client/stdio');
  const client = new Client({ name: 'aidc-desktop-review', version: '1' });
  const setup = async () => {
    await el('[data-settings-button]').click();
    await el('[data-settings-tab=mcp]').click();
    await el('[data-mcp-config]').waitFor();
  };
  const query = () => client.callTool({ name: 'aidc_design', arguments: {} });
  const checkActions = async () => {
    const buttons = await el('.settings-content .btn, [data-mcp-duration], .settings-footer .btn')
      .evaluateAll(nodes => nodes.map(b => [b.offsetWidth, b.offsetHeight, b.scrollWidth <= b.clientWidth + 1]));
    assert.ok(buttons.length >= 4);
    for (const size of buttons) assert.deepEqual(size, [152, 34, true], 'Preference action size or clipped label');
  };
  try {
    await setup();
    await checkActions();
    assert.equal(await el('[data-mcp-duration]').inputValue(), 'temporary');
    await el('[data-mcp-duration]').selectOption('persistent');
    await el('[data-mcp-publish]').click();
    await el('[data-mcp-indicator]').waitFor();
    await el('[data-mcp-stop]').waitFor();
    await checkActions();
    const positions = selector => el(selector).evaluateAll(nodes => nodes.map(b => {
      const { x, y } = b.getBoundingClientRect();
      return [Math.round(x), Math.round(y)];
    }));
    const actions = await positions('.mcp-actions :is(select, button)');
    const clients = await positions('.mcp-setup button');
    assert.equal(clients.length, 3);
    assert.deepEqual(clients.map(([x]) => x), actions.map(([x]) => x));
    assert.equal(clients[2][0], (await positions('.settings-footer .btn'))[0][0]);
    for (const row of [actions, clients]) assert.equal(new Set(row.map(([, y]) => y)).size, 1);
    await el('[data-settings-tab=ai]').click();
    await el('[data-assistant-test]').waitFor();
    await checkActions();
    await el('[data-settings-tab=mcp]').click();
    await el('[data-mcp-stop]').waitFor();
    report.checks.push('preferences-action-size-and-alignment');
    const text = el('[data-mcp-config]');
    assert.equal(await text.evaluate(e => e.isContentEditable || e.matches('input,textarea')), false);
    const toml = await text.textContent();
    await shot('mcp-ko');
    await el('[data-mcp-client=claude]').click();
    const cfg = JSON.parse(await text.textContent()).mcpServers.aidc_studio;
    assert.ok(toml.includes(JSON.stringify(cfg.args)));
    assert.equal(cfg.env.ELECTRON_RUN_AS_NODE, '1');
    await client.connect(new StdioClientTransport(cfg));
    const overview = (await query()).structuredContent;
    assert.equal(overview.projectTotals.gpus, 512);
    assert.equal(overview.hall.scalableUnits[0].plannedGpus, 512);
    assert.equal(overview.hall.scalableUnits[0].management.total, 1);
    assert.equal(overview.available.hallHydraulics, true);
    await desktop.close();
    desktop = undefined;
    assert.equal((await query()).isError, true);
    await start();
    await el('[data-mcp-indicator]').waitFor();
    await setup();
    assert.equal(await el('[data-mcp-duration]').inputValue(), 'persistent');
    assert.deepEqual((await query()).structuredContent, overview);
    const flow = await client.callTool({ name: 'aidc_hydraulics', arguments: { snapshotId: overview.snapshotId, view: 'racks' } });
    assert.ok(flow.structuredContent.total > 0);
    await el('[data-mcp-stop]').click();
    await el('[data-mcp-indicator]').waitFor({ state: 'detached' });
    assert.equal((await query()).isError, true);
    report.checks.push('mcp-restart-revoke');
  } finally { await client.close(); }
}
try {
  await start();
  await appearance('en', 'dark');
  await checkSuAssistant('en');
  await el('[data-nav-page=cooling]').click();
  const air = page.getByRole('spinbutton', { name: 'Supply air temperature', exact: true }).first();
  const before = await air.inputValue();
  await checkControls('.panel-body .field :is(input[type=number], select)');
  await air.fill('');
  await air.press('Tab');
  assert.equal(await air.inputValue(), before);
  assert.equal(await page.evaluate(() => window.__aidcApp.getState().project.cooling.supplyAirC), Number(before));
  report.checks.push('shared-controls-and-blank-temperature');
  // Tab can land on a glossary term whose tooltip is still closing.
  const term = el('[data-term=heat-capture]').first();
  await term.focus();
  const tooltipId = await term.getAttribute('aria-describedby');
  assert.ok(tooltipId);
  const tooltip = el(`.term-pop[id="${tooltipId}"]`);
  await tooltip.waitFor();
  await press('Escape');
  await tooltip.waitFor({ state: 'detached' });
  await find('수랭');
  await press('Enter');
  await el('[data-hydraulics-preview]').waitFor();
  await checkSplit();
  const sort = el('[data-hydraulics-preview] .table-sort');
  await sort.press('Enter');
  assert.equal(await el('[data-hydraulics-preview] th[aria-sort]').getAttribute('aria-sort'), 'descending');
  await sort.press('Space');
  assert.equal(await el('[data-hydraulics-preview] th[aria-sort]').getAttribute('aria-sort'), 'ascending');
  await run('hydraulics');
  report.before = await el('.hydraulic-stats').innerText();
  await shot('hydraulics-en');
  await find('rack pressure');
  await press('Tab');
  await press('Enter');
  await el('.quick-find').waitFor({ state: 'detached' });
  assert.equal(await el('.study-inputs details[open]').count(), 1);
  await find('rack pressure');
  await shot('quick-find');
  await press('Enter');
  await page.waitForFunction(() => document.activeElement?.labels?.[0]?.textContent.includes('Rack pressure loss'));
  await el('[data-quick-find]').click();
  await el('.quick-find input').fill('CDU pump speed');
  await press('Enter');
  await page.waitForFunction(() => document.activeElement?.labels?.[0]?.textContent === 'CDU pump speed');
  const speed = page.getByRole('spinbutton', { name: 'CDU pump speed' });
  const changed = Number(await speed.inputValue()) + 10;
  await speed.fill(String(changed));
  await speed.press('Tab');
  await el('[data-hydraulics-stale]').waitFor();
  assert.equal(await el('[data-hydraulics-results]').count(), 0);
  await ready();
  await run('hydraulics');
  report.after = await el('.hydraulic-stats').innerText();
  assert.notEqual(report.after, report.before);
  await el('[data-show-pipe-checks]').click();
  const pipes = el('[data-hydraulic-pipe-results][open]');
  await pipes.waitFor();
  assert.equal(await el('.hydraulic-remedies').count(), 0, 'Do not diagnose low flow for a velocity warning');
  await pipes.locator('.table-sort').click();
  assert.ok(await pipes.locator('tbody tr').count() > 0);
  await pipes.locator('summary').click();
  const filter = page.getByRole('searchbox', { name: 'Find a rack' });
  await filter.fill('SU01 B 03');
  const matches = el('[data-hydraulics-results] table:visible tbody tr');
  assert.equal(await matches.count(), 1);
  assert.match(await matches.first().innerText(), /SU01-B-03/);
  await filter.press('Escape');
  assert.equal(await matches.count(), 8);
  await page.getByRole('button', { name: 'Stacked', exact: true }).click();
  await el('[data-layout=stacked]').waitFor();
  assert.equal(await speed.inputValue(), String(changed));
  await page.getByRole('button', { name: 'Side by side', exact: true }).click();
  await checkSplit();
  await el('[data-project-save]').click();
  await page.waitForFunction(() => !window.__aidcApp.getState().dirty);
  if (values.view3d) {
    await el('[data-hydraulics-3d]').click();
    await el('[data-analysis-window][open] canvas').first().waitFor({ timeout: 60000 });
    // A mounted WebGL canvas can still be black while shaders compile. Inspect the
    // centre of the actual desktop frame, excluding the legend and controls.
    const deadline = Date.now() + 60000;
    do {
      await page.waitForTimeout(800);
      report.frameColors = await desktop.evaluate(async ({ BrowserWindow }) => {
        const frame = await BrowserWindow.getAllWindows()[0].webContents.capturePage({ x: 500, y: 280, width: 920, height: 520 });
        const pixels = frame.toBitmap(), colors = new Set();
        for (let i = 0; i < pixels.length; i += 244) colors.add(pixels.readUInt32LE(i));
        return colors.size;
      });
    } while (report.frameColors < 100 && Date.now() < deadline);
    await shot('hydraulics-3d');
    assert.ok(report.frameColors >= 100, 'No rendered 3D view');
    await el('[data-analysis-close]').click();
    await el('[data-analysis-window][open]').waitFor({state:'detached'});
  }
  await appearance('ko', 'light');
  await checkSuAssistant('ko');
  await find('PUE');
  await press('Enter');
  await el('[data-energy-preview]').waitFor();
  await checkSplit();
  await find('외기온 13');
  await press('Enter');
  await page.waitForFunction(() => document.activeElement?.closest('.energy-trace-row')?.ariaLabel === '13:00');
  const handle = el('.study-body [role=separator]');
  await handle.press('Home');
  await checkSplit();
  await handle.press('End');
  await checkSplit();
  await handle.dblclick();
  await page.getByRole('button', { name: '2D 보기', exact: true }).click();
  await el('.study-body[data-layout=stacked]').waitFor();
  await run('energy');
  await el('.study-output > button').first().click();
  await page.getByRole('button', { name: '2D 숨기기', exact: true }).click();
  await el('.study-body[data-layout=split]').waitFor();
  await el('[data-energy-preset=summer]').click();
  await ready();
  await el('.panel-body').evaluate(e => e.scrollTo(0, 0));
  await shot('summer-ko');
  await run('energy');
  report.summer = await el('.energy-summary').innerText();
  await shot('energy-ko');
  await el('[data-energy-preset=idle]').click();
  await el('[data-energy-stale]').waitFor();
  await ready();
  await run('energy');
  report.idle = await el('.energy-summary').innerText();
  assert.notEqual(report.summer, report.idle);
  await el('[data-project-save]').click();
  await page.waitForFunction(() => !window.__aidcApp.getState().dirty);
  await desktop.close();
  desktop = undefined;
  await start();
  await find('hydraulics');
  await press('Enter');
  await el('[data-hydraulics-preview]').waitFor();
  await checkSplit();
  assert.equal(await page.evaluate(() => window.__aidcApp.getState().project.cooling.hydraulics.pumpSpeedPct), changed);
  assert.equal(await page.evaluate(() => window.__aidcApp.getState().project.power.energyStudy.points[0].loadPct), 0);
  await run('hydraulics');
  await shot('reopened-ko');
  if (values.mcp) await checkMcp();
  assert.deepEqual(report.errors, []);
  report.passed = true;
} catch (error) {
  if (page && !page.isClosed()) await shot('failure').catch(() => {});
  throw error;
} finally {
  await writeFile(resolve(out, 'report.json'), JSON.stringify(report, null, 2));
  await desktop?.close();
}
