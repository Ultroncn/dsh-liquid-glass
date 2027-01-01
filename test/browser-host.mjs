// Exercise the installed client bundles and Cordis lifetimes in an isolated
// document. Only the settings transport and surrounding shell are stand-ins.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import vm from 'node:vm';

export async function checkBrowserHost(options) {
  await checkClient(options, false);
  await checkClient(options, true);
}

async function checkClient({ packages, version, seeds, bundle, manifest, checkNegativeControl }, isolated) {
  const requireHost = createRequire(join(packages, 'dsh-client-modules/package.json'));
  const requireTest = process.env.DSH_HOST_TEST_DEPS
    ? createRequire(resolve(process.env.DSH_HOST_TEST_DEPS, 'package.json')) : requireHost;
  const { JSDOM } = requireTest('jsdom');
  const dom = new JSDOM('<!doctype html><div id="root"></div>', {
    url: 'https://test.invalid/', runScripts: 'outside-only', pretendToBeVisual: true,
  });
  Object.assign(dom.window, { TextEncoder, TextDecoder, structuredClone });
  const evaluate = path => vm.runInContext(readFileSync(path, 'utf8'), dom.getInternalVMContext(), { filename: String(path) });
  const native = name => import(pathToFileURL(join(packages, name, 'lib/index.js')));
  const clientPath = name => join(packages, 'dsh-client-' + name);
  let system;
  try {
    const cordis = await native('cordis');
    const store = await native('dsh-client-store');
    const staticModules = [
      { id: '@deepseek-ai/cordis', factory: () => cordis },
      { id: 'zod', factory: () => requireHost('zod') },
      store.__$dsh_client_module_manifest,
    ];
    assert.deepEqual(new Set(staticModules.map(row => row.id)), seeds);
    for (const id of seeds) assert.ok(bundle.includes(`"${id}"`), `missing shell seed: ${id}`);
    let bootstrap;
    dom.window.__ModuleLoader__ = { load(row) { bootstrap = row; } };
    evaluate(join(clientPath('modules'), 'lib/client.js'));
    const loader = bootstrap.factory(id => assert.fail(`unexpected bootstrap dependency: ${id}`));
    const target = { mode: 'queue', pendingQueue: [], load(row) { this.pendingQueue.push(row); } };
    dom.window.__ModuleLoader__ = target;
    const entries = [];
    for (const name of ['ui-react', 'ui-slots', 'ui-primitives', 'ui-renderer', 'locale', 'ui-theme']) {
      const dir = clientPath(name);
      const pkg = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'));
      assert.equal(pkg.version, version, `mixed Host fixture: ${pkg.name}`);
      entries.push({ id: pkg.name, rev: pkg.version, url: pkg.name + '/client.js', ...pkg.dsh.client });
      const lib = join(dir, 'lib');
      for (const file of readdirSync(lib)) if (/^client\..+\.js$/.test(file)) evaluate(join(lib, file));
      evaluate(join(lib, 'client.js'));
    }
    const page = dom.window.document;
    page.documentElement.dataset.platform = 'darwin';
    const reduced = Object.assign(new dom.window.EventTarget(), { matches: false });
    page.defaultView.matchMedia = media => media === '(prefers-reduced-transparency: reduce)'
      ? reduced : Object.assign(new dom.window.EventTarget(), { media, matches: false });
    page.defaultView.localStorage.setItem('dsh-liquid-glass:wallpaper', 'https://example.com/fixture.png');
    const entry = { id: manifest.name, rev: manifest.version, url: manifest.name + '/client.js', ...manifest.dsh.client };
    const clientFile = new URL('../lib/client.js', import.meta.url);
    // Stand in for the Host's iframe transport. The real loader owns the
    // isolation flags, module resolution and activation in both runs.
    let frame;
    if (isolated) {
      entry.isolation = 'scriptandstyle';
      frame = page.body.appendChild(page.createElement('iframe'));
      frame.hidden = true;
      frame.contentWindow.__ModuleLoader__ = target;
      frame.contentWindow.eval(readFileSync(clientFile, 'utf8'));
    } else evaluate(clientFile);
    entries.push(entry);
    system = loader.createClientModuleSystem(target, { id: bootstrap.id, exports: loader }, {
      boot: { rev: 'contract', release: { version }, entries,
        batches: [{ phase: 'bootstrap', url: 'boot.js', rev: '1', entries: entries.filter(row => !row.isolation).map(row => row.id) }] },
      staticModules, loadBundle: () => assert.fail('unexpected network load'),
    });
    await checkNegativeControl(target, system);
    const React = await system.import('react');
    const { flushSync, version: rendererVersion } = await system.import('react-dom');
    assert.match(React.version, /^19\./);
    assert.equal(rendererVersion, React.version);
    const client = name => system.import('@deepseek-ai/dsh-client-' + name + '/client');
    assert.ok((await client('ui-primitives')).Switch);
    const ctx = new cordis.Context();
    try {
      ctx.provide('modules', system);
      ctx.provide('remote', {});
      ctx.provide('configForms', { get: () => ({ getSnapshot: () => ({}), subscribe: () => () => {} }) });
      for (const name of ['ui-renderer', 'locale', 'ui-theme']) await ctx.plugin(await client(name)).await();
      const slots = ctx.get('slots');
      const noSession = { key: undefined, hooks: {}, keyedHooks: {}, props: {} };
      const current = { getSnapshot: () => noSession, subscribe: () => () => {} };
      slots.installScope('session', { current, bindingSource: () => current });
      const slot = 'settings.general.item';
      const list = { kind: 'list', scope: 'root' };
      slots.register({ name: 'root', children: { [slot]: list, 'shell.overlay': list } },
        ({ renderSlot }) => React.createElement(React.Fragment, null,
          renderSlot('shell.overlay', {}), renderSlot(slot, {}, { only: 'liquid-glass' })));
      const tokens = () => ctx.get('theme').getTheme().active.tokens;
      const before = tokens();
      const fiber = ctx.plugin(await system.import(manifest.name + '/client'));
      await fiber.await();
      const rows = () => slots.entriesOfSlot(slot).filter(row => row.options.id === 'liquid-glass');
      assert.equal(rows().length, 1);
      assert.equal(slots.entriesOfSlot('shell.overlay').length, Number(isolated));
      const root = page.getElementById('root');
      const unmount = ctx.get('uiRenderer').mount(root);
      try {
        const wallpaper = page.getElementById('dsh-liquid-glass-wallpaper-dim');
        assert.ok(wallpaper);
        if (frame) assert.equal(frame.contentDocument.getElementById(wallpaper.id), null);
        const sidebar = '--dsw-specific-sidebar-fill';
        const windowed = tokens()[sidebar];
        assert.notEqual(windowed, before[sidebar]);
        for (const fullscreen of [true, false]) {
          page.documentElement.toggleAttribute('data-fullscreen', fullscreen);
          await new Promise(resolve => setImmediate(resolve));
          assert.equal(tokens()[sidebar], fullscreen ? before[sidebar] : windowed);
          assert.equal(page.getElementById(wallpaper.id), wallpaper);
        }
        const toggle = root.querySelector('[data-liquid-glass-settings] [role="switch"]');
        assert.equal(toggle?.getAttribute('aria-checked'), 'true');
        flushSync(() => toggle.click());
        assert.equal(toggle.getAttribute('aria-checked'), 'false');
        assert.deepEqual(tokens(), before);
        flushSync(() => toggle.click());
        assert.equal(toggle.getAttribute('aria-checked'), 'true');
        assert.notDeepEqual(tokens(), before);
        const disclosure = root.querySelector('[data-liquid-glass-disclosure]');
        flushSync(() => disclosure.click());
        assert.equal(disclosure.getAttribute('aria-expanded'), 'true');
        assert.ok(root.querySelector('[data-liquid-glass-preview]'));
        // Simulate Windows with system transparency effects turned off.
        page.documentElement.dataset.platform = 'win32';
        reduced.matches = true;
        flushSync(() => reduced.dispatchEvent(new dom.window.Event('change')));
        assert.equal(page.getElementById(wallpaper.id), null);
        const advanced = root.querySelector('[aria-controls$="-advanced"]');
        flushSync(() => advanced.click());
        const panel = page.getElementById(advanced.getAttribute('aria-controls'));
        const follow = [...panel.querySelectorAll('input[type="checkbox"]')].find(input =>
          /Reduce Transparency|减少透明度/.test(input.labels[0]?.textContent));
        assert.ok(follow?.checked);
        flushSync(() => follow.click());
        assert.equal(follow.checked, false);
        assert.ok(page.getElementById(wallpaper.id));
        assert.equal(tokens()[sidebar], windowed);
        flushSync(() => follow.click());
        assert.ok(follow.checked);
        assert.equal(page.getElementById(wallpaper.id), null);
      } finally { unmount(); }
      await fiber.dispose();
      assert.equal(rows().length, 0);
      assert.equal(slots.entriesOfSlot('shell.overlay').length, 0);
      assert.equal(page.getElementById('dsh-liquid-glass-wallpaper-dim'), null);
      assert.deepEqual(tokens(), before);
      console.log(`  ✅ Host ${version} / React ${React.version} / ${isolated ? 'scriptandstyle' : 'default'}: real loader, settings, fullscreen, wallpaper and unload in jsdom`);
    } finally { await ctx.fiber.dispose(); }
  } finally {
    await system?.dispose?.();
    dom.window.close();
  }
}
