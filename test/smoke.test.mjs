/**
 * dsh-liquid-glass smoke test — runs the real client.js under a mocked DSH
 * browser runtime (ModuleLoader, document, localStorage, cordis ctx) and
 * exercises the whole plugin lifecycle plus every user-facing action.
 * Run: node test/smoke.test.mjs
 */
import { readFileSync } from 'node:fs';
import { indexedDB } from 'fake-indexeddb';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const source = readFileSync(join(here, '../lib/client.js'), 'utf8');
const manifest = JSON.parse(readFileSync(join(here, '../package.json'), 'utf8'));

let failures = 0;
function assert(cond, label) {
  if (cond) { console.log(`  ✅ ${label}`); }
  else { failures += 1; console.log(`  ❌ ${label}`); }
}

//#region mocks
const storageMap = new Map();
const createdElements = [];
const headChildren = [];
const bodyChildren = [];
const canvasCalls = [];
const pendingImages = [];
const visibilityListeners = new Set();
let videoDecodeFails = false;
let videoPlayBlocked = false;
const revokedVideoURLs = [];
const compressedDataUrl = 'data:image/jpeg;base64,compressed';
let samplePixels = new Uint8ClampedArray([255, 255, 255, 255]);
let sampleError = false;
const materialCalls = [];
const liveLayers = new Map();
const eventHandlers = [];
const effectCleanups = [];
let publishThemeEvents = false;
let activeScheme = 'light';
const emitThemeChange = () => { for (const handler of eventHandlers) handler(); };
const mediaQueries = new Map();
function mediaQuery(query) {
  if (!mediaQueries.has(query)) mediaQueries.set(query, {
    matches: false, listeners: new Set(),
    addEventListener(type, listener) { this.listeners.add(listener); },
    removeEventListener(type, listener) { this.listeners.delete(listener); },
    change(matches) { this.matches = matches; for (const listener of [...this.listeners]) listener(); },
  });
  return mediaQueries.get(query);
}
const shortcutCommands = new Map();
let shortcutConflict = false;
let shortcutsAvailable = true;
let shortcutFailure = false;
let shortcutBindingOverride; // undefined = default; null = removed by the user.
let shortcutRegistrations = 0;
function dispatchShortcut(gesture = {}, context = { region: 'page', modal: null, target: null }, profile = 'web:windows') {
  const event = { code: 'KeyG', control: true, meta: false, shift: true, alt: false, repeat: false, composing: false, defaultPrevented: false, ...gesture };
  if (event.composing || event.defaultPrevented || event.repeat) return false;
  for (const command of shortcutCommands.values()) {
    const binding = shortcutBindingOverride === undefined ? command.defaults[profile] : shortcutBindingOverride;
    if (!binding) continue;
    const modifiers = binding.modifiers.map((m) => m === 'primary' ? profile.endsWith('macos') ? 'meta' : 'control' : m);
    if (binding.code !== event.code || ['control', 'meta', 'shift', 'alt'].some((m) => event[m] !== modifiers.includes(m))) continue;
    if (!command.regions.includes(context.region) || context.modal && !command.modals.includes(context.modal)) return false;
    const resolution = command.resolve(context);
    if (resolution.status === 'handled') { resolution.run(); return true; }
  }
  return false;
}

class ImageMock {
  width = 4000;
  height = 2000;
  set src(value) { this.source = value; pendingImages.push(this); }
}

class FileReaderMock {
  readAsDataURL(file) {
    this.result = file.dataUrl;
    if (file.readError) this.onerror?.();
    else this.onload?.();
  }
}

function finishImage(success = true) {
  const image = pendingImages.shift();
  if (!image) throw new Error('Expected an image decode/load request');
  if (success) image.onload();
  else image.onerror();
  return image;
}

function makeElement(tag) {
  const el = {
    tagName: tag.toUpperCase(),
    id: '',
    style: { setProperty() {}, },
    children: [],
    attrs: {},
    textContent: '',
    setAttribute(k, v) { this.attrs[k] = v; },
    removeAttribute(k) { delete this.attrs[k]; },
    appendChild(c) { this.children.push(c); return c; },
    prepend(c) { this.children.unshift(c); return c; },
    remove() {
      this.removed = true;
      for (const children of [bodyChildren, headChildren]) {
        const index = children.indexOf(this);
        if (index >= 0) children.splice(index, 1);
      }
    },
    contains() { return true; },
  };
  if (tag === 'video') {
    Object.assign(el, { videoWidth: 640, paused: true,
      pause() { this.paused = true; }, load() {},
      play() { if (videoPlayBlocked) return Promise.reject(new DOMException('Blocked', 'NotAllowedError')); this.paused = false; return Promise.resolve(); },
    });
    Object.defineProperty(el, 'src', { set(value) { this.source = value; queueMicrotask(() => { videoDecodeFails ? this.onerror?.() : this.onloadeddata?.(); }); } });
  }
  if (tag === 'canvas') {
    el.getContext = () => ({
      drawImage: (...args) => canvasCalls.push({ args }),
      getImageData: () => {
        if (sampleError) throw new DOMException('Tainted canvas', 'SecurityError');
        return { data: samplePixels };
      },
    });
    el.toDataURL = (type, quality) => {
      Object.assign(canvasCalls.at(-1), { type, quality, width: el.width, height: el.height });
      return compressedDataUrl;
    };
  }
  createdElements.push(el);
  return el;
}

const documentMock = {
  hidden: false,
  addEventListener(type, listener) { if (type === "visibilitychange") visibilityListeners.add(listener); },
  removeEventListener(type, listener) { if (type === "visibilitychange") visibilityListeners.delete(listener); },
  createElement: (tag) => makeElement(tag),
  head: { appendChild: (c) => headChildren.push(c) },
  body: {
    prepend: (c) => bodyChildren.unshift(c),
    appendChild: (c) => bodyChildren.push(c),
    contains: (c) => bodyChildren.includes(c) && !c.removed,
  },
  getElementById: (id) => createdElements.find((e) => e.id === id && !e.removed) || null,
};

// Both older static seeds and the replaceable UI providers in DSH 0.3
// expose these module IDs to the shared desktop and browser client.
const officialUI = Object.fromEntries(['Switch', 'Button', 'Input', 'Checkbox', 'Menu', 'SegmentedControl', 'IconChevronDownOutlineRegular', 'IconChevronRightOutlineRegular', 'Modal', 'IconPlusOutlineRegular', 'IconRefreshOutlineRegular', 'IconTrashOutlineRegular', 'IconPlayOutlineRegular', 'IconPauseOutlineRegular'].map(name => [name, Object.defineProperty((props) => ({ type: name, props }), 'name', { value: name })]));
const moduleTable = {
  '@deepseek-ai/dsh-client-ui-primitives': officialUI,
  'react/jsx-runtime': {
    jsx: (type, props) => ({ type, props }),
    jsxs: (type, props) => ({ type, props }),
  },
  react: {
    useState: (initial) => {
      const render = activeRender;
      const index = render.cursor++;
      if (!(index in render.hooks)) render.hooks[index] = initial;
      return [render.hooks[index], (value) => {
        if (!Object.is(render.hooks[index], value)) render.updated = true;
        render.hooks[index] = value;
      }];
    },
    useEffect: (effect, deps) => {
      const render = activeRender;
      const index = render.cursor++;
      const previous = render.hooks[index];
      if (!previous || deps.some((value, i) => !Object.is(value, previous[i]))) {
        render.hooks[index] = deps;
        render.effects.push(() => { render.cleanups[index]?.(); render.cleanups[index] = effect(); });
      }
    },
    useRef: (v) => {
      const render = activeRender, index = render.cursor++;
      return render.hooks[index] ??= { current: v };
    },
    useId: () => 'glass-test',
    Fragment: Symbol('Fragment'),
  },
  '@deepseek-ai/dsh-client-store': {
    // Official StoreHandle / StoreInstance contract, not the old fictitious
    // { state, actions } handle. This plugin's sync action updates flat fields.
    defineStore: (spec) => ({
      spec,
      create() {
        let state = Object.freeze(spec.init());
        const listeners = new Set();
        const store = {
          getSnapshot: () => state,
          subscribe: (listener) => { listeners.add(listener); return () => listeners.delete(listener); },
          update: (mutate) => {
            const next = { ...state };
            mutate(next);
            if (Object.keys(next).every((key) => Object.is(next[key], state[key]))) return;
            state = Object.freeze(next);
            for (const listener of [...listeners]) listener();
          },
        };
        const actions = Object.fromEntries(Object.entries(spec.actions).map(([name, mutate]) => [
          name, (...args) => store.update((draft) => mutate(draft, ...args)),
        ]));
        return { ...store, store, actions, clearPersisted() {} };
      },
    }),
  },
};
const requestedModules = new Set();
function requireFromHostTable(name) {
  if (!Object.hasOwn(moduleTable, name)) throw new Error(`client-modules: require("${name}") missed the module table`);
  requestedModules.add(name);
  return moduleTable[name];
}

let loadedModule = null;
const windowMock = {
  indexedDB, crypto: globalThis.crypto,
  URL: { createObjectURL: URL.createObjectURL, revokeObjectURL(url) { revokedVideoURLs.push(url); URL.revokeObjectURL(url); } },
  location: { href: 'https://dsh.local/app', origin: 'https://dsh.local' },
  matchMedia: mediaQuery,
  __ModuleLoader__: {
    load: (def) => { loadedModule = def; },
  },
  localStorage: {
    get length() { return storageMap.size; },
    key: (index) => [...storageMap.keys()][index] ?? null,
    getItem: (k) => (storageMap.has(k) ? storageMap.get(k) : null),
    setItem: (k, v) => storageMap.set(k, String(v)),
    removeItem: (k) => storageMap.delete(k),
  },
};

// Render the real settings component and retain its hook state across events.
let activeRender;
function mountComponent(component, getProps) {
  const render = { hooks: [], cleanups: [] };
  const draw = () => {
    let tree;
    do {
      Object.assign(render, { cursor: 0, effects: [], updated: false });
      activeRender = render;
      tree = component(getProps());
      activeRender = null;
      for (const effect of render.effects) effect();
    } while (render.updated);
    return tree;
  };
  draw.unmount = () => { for (const cleanup of render.cleanups) cleanup?.(); };
  return draw;
}

function findNode(tree, predicate) {
  if (!tree || typeof tree !== 'object') return null;
  if (Array.isArray(tree)) {
    for (const child of tree) {
      const found = findNode(child, predicate);
      if (found) return found;
    }
    return null;
  }
  return predicate(tree) ? tree : findNode(tree.props?.children, predicate);
}

const ctxCalls = { overrideTokens: [], register: [], slotRegister: [], localeRegister: [], effects: [], on: [] };
const ctxMock = {
  theme: {
    register: (t) => { ctxCalls.register.push(t); return () => {}; },
    setTheme: () => {},
    getTheme: () => ({ preference: 'system', revision: 1, active: { id: 'custom', colorScheme: activeScheme } }),
    overrideTokens: (source, overrides) => {
      // Preserve the original eight-token layer assertions; the new material
      // layer has separate coverage below and is tracked in the same live map.
      if (source === 'dsh-liquid-glass:material') materialCalls.push({ source, overrides });
      else ctxCalls.overrideTokens.push({ source, overrides });
      liveLayers.set(source, overrides);
      if (publishThemeEvents) emitThemeChange();
      return () => {
        if (liveLayers.get(source) !== overrides) return;
        liveLayers.delete(source);
        if (publishThemeEvents) emitThemeChange();
      };
    },
  },
  slots: {
    inject: (name, cb) => cb(),
    register: (meta, component) => { ctxCalls.slotRegister.push({ meta, component }); return () => {}; },
  },
  locale: {
    bind: (ns) => (key) => (ctxCalls.localeRegister[0]?.dicts?.zh?.[key]) || key,
    register: (ns, dicts) => { ctxCalls.localeRegister.push({ ns, dicts }); return () => {}; },
    get: (ns, key) => (ctxCalls.localeRegister[0]?.dicts?.zh?.[key]) || key,
  },
  inject: (names, callback) => { if (shortcutsAvailable) callback(ctxMock); },
  shortcuts: {
    register: (command) => {
      shortcutRegistrations++;
      if (shortcutFailure || shortcutConflict && Object.keys(command.defaults).length) throw new Error('Conflicting shortcut defaults');
      if (shortcutCommands.has(command.id)) throw new Error('Duplicate shortcut');
      shortcutCommands.set(command.id, command);
      return () => { if (shortcutCommands.get(command.id) === command) shortcutCommands.delete(command.id); };
    },
  },
  effect: (fn, label) => {
    ctxCalls.effects.push(label);
    if (typeof fn === 'function') {
      const cleanup = fn();
      if (typeof cleanup === 'function') effectCleanups.push({ label, cleanup });
    }
  },
  on: (event, cb) => { ctxCalls.on.push(event); eventHandlers.push(cb); },
};
//#endregion

//#region execute the real client.js
const fn = new Function('window', 'document', 'require', 'Image', 'FileReader', source);
fn(windowMock, documentMock, requireFromHostTable, ImageMock, FileReaderMock);
//#endregion

console.log('\n[1] module registration');
assert(loadedModule !== null, 'client.js registers itself via __ModuleLoader__.load');
assert(loadedModule.id === 'dsh-liquid-glass', `module id is "dsh-liquid-glass" (got "${loadedModule.id}")`);

console.log('\n[2] factory exports');
let factoryResult = loadedModule.factory(requireFromHostTable);
if (process.env.DSH_HOST_INSTALL) {
  const { importWithHostTable } = await import('./host-module-table.mjs');
  factoryResult = await importWithHostTable(process.env.DSH_HOST_INSTALL, loadedModule, moduleTable, manifest);
}
assert(typeof factoryResult.apply === 'function', 'exports.apply is a function');
assert(Array.isArray(factoryResult.inject), 'exports.inject is an array');
// Manifest edges are package names; exports.inject contains Cordis service names.
// slots is provided by the web shell (no package edge); locale/theme are plugins.
const serviceProviders = {
  locale: '@deepseek-ai/dsh-client-locale',
  theme: '@deepseek-ai/dsh-client-ui-theme',
};
const expectedPackages = Object.values(serviceProviders);
assert(JSON.stringify(manifest.dsh.client.inject) === JSON.stringify(expectedPackages), 'real manifest inject declares exactly the installed locale and theme packages');
const expectedServices = ['slots', ...Object.keys(serviceProviders).filter((service) => manifest.dsh.client.inject.includes(serviceProviders[service]))];
assert(JSON.stringify(factoryResult.inject) === JSON.stringify(expectedServices), 'Cordis service injection matches the real manifest providers and shell slots service');
assert(manifest.dsh.client.platform === 'web' && !manifest.dsh.client.immediately, 'the shared client permits the Host to isolate script execution');
assert(manifest.peerDependencies.react === '^18.2.0 || ^19.0.0', 'the React peer range covers older hosts and DSH 0.3');
assert(JSON.stringify([...requestedModules].sort()) === JSON.stringify(Object.keys(moduleTable).sort()), 'factory imports only the verified client modules');
for (const missing of ['@deepseek-ai/dsh-client-runtime/client', '@deepseek-ai/dsh-client-store/client', 'unknown-package']) {
  let rejected = false;
  try { requireFromHostTable(missing); } catch (error) { rejected = error.message.includes('missed the module table'); }
  assert(rejected, `module table rejects unsupported require: ${missing}`);
}

console.log('\n[3] apply() under a mocked cordis ctx');
factoryResult.apply(ctxMock);
assert(ctxCalls.overrideTokens.length === 1, `glass layer applied on boot (default ON) — overrideTokens called ${ctxCalls.overrideTokens.length}x`);
const boot = ctxCalls.overrideTokens[0];
assert(boot.source === 'dsh-liquid-glass:glass', 'glass override uses the glass source id');
const tokenKeys = Object.keys(boot.overrides);
assert(tokenKeys.includes('--dsw-alias-bg-base'), 'page base token is translucent (full-shell transparency)');
assert(tokenKeys.includes('--dsw-alias-bg-layer-1'), 'surface layer token included');
assert(tokenKeys.length === 8, `exactly 8 surface tokens covered (got ${tokenKeys.length})`);
const baseLight = boot.overrides['--dsw-alias-bg-base'].light;
assert(/rgba\(255, 255, 255, 0.62\)/.test(baseLight), `light surface is rgba(255,255,255,0.62) by default (got ${baseLight})`);
assert(headChildren.length === 0, 'boot does not inject settings CSS into the application head');

console.log('\n[4] settings row registration');
assert(ctxCalls.slotRegister.length === 1, `exactly one settings row (got ${ctxCalls.slotRegister.length})`);
const rowMeta = ctxCalls.slotRegister[0].meta;
assert(typeof rowMeta.store.create === 'function' && rowMeta.store.spec && !('state' in rowMeta.store) && !('actions' in rowMeta.store), 'settings registers an official StoreHandle, not a pre-created mutable store');
assert(rowMeta.store.spec.persist === undefined, 'store does not add a new persistence namespace or replace the existing localStorage keys');
assert(rowMeta.name === 'settings.general.item', 'row lands in Settings → General');
assert(rowMeta.locale === 'settings.liquid-glass', 'row carries the locale namespace');
assert(ctxCalls.localeRegister.length === 1, 'locale dictionaries registered once');
const zhDict = ctxCalls.localeRegister[0].dicts.zh;
assert(zhDict['row.title'] === '主题背景', 'zh title is 主题背景');
assert(!('theme.paper' in zhDict), 'no leftover theme-catalog strings in the dictionary');

console.log('\n[5] user actions — toggle off');
const slotInjectFn = rowMeta.inject;
const rowStore = rowMeta.store.create();
const actions = slotInjectFn(rowStore.actions);
const initialSnapshot = rowStore.getSnapshot();
let notifications = 0;
const unsubscribe = rowStore.subscribe(() => notifications++);
assert(typeof actions.setGlass === 'function', 'setGlass action exposed');
assert(typeof actions.setAlpha === 'function', 'setAlpha action exposed');
assert(typeof actions.setWallpaper === 'function', 'setWallpaper action exposed');
ctxCalls.overrideTokens.length = 0;
actions.setGlass(false);
assert(notifications === 1 && !rowStore.getSnapshot().on && initialSnapshot.on, 'a mounted settings subscriber receives a new snapshot without mutating its previous snapshot');
unsubscribe();
assert(storageMap.get('dsh-liquid-glass:glass') === 'off', 'toggle-off persisted as "off"');
assert(ctxCalls.overrideTokens.length === 0, 'toggle-off removes the token layer (no new overrideTokens)');
assert(headChildren.length === 0, 'toggling the glass leaves global styles untouched');

console.log('\n[6] user actions — toggle on + sliders');
actions.setGlass(true);
assert(notifications === 1, 'settings subscriber cleanup stops notifications');
assert(ctxCalls.overrideTokens.length === 1, 'toggle-on reapplies the token layer');
actions.setAlpha(40);
assert(storageMap.get('dsh-liquid-glass:glass-alpha') === '0.6', 'transparency 40% persisted as surface alpha 0.6');
const afterAlpha = ctxCalls.overrideTokens.at(-1).overrides['--dsw-alias-bg-base'].light;
assert(afterAlpha.includes('0.6'), `override reflects surface alpha 0.6 for 40% transparency (got ${afterAlpha})`);

console.log('\n[7] wallpaper actions');
actions.setWallpaper('https://example.com/bg.jpg');
assert(storageMap.get('dsh-liquid-glass:wallpaper') === 'https://example.com/bg.jpg', 'wallpaper URL persisted');
const wpEl = createdElements.filter((e) => e.tagName === 'DIV' && !e.removed).at(-1);
assert(wpEl && /example\.com/.test(wpEl.style.backgroundImage || ''), 'wallpaper element created with the URL as background-image');
actions.setWallpaper(null);
assert(storageMap.get('dsh-liquid-glass:wallpaper') === undefined, 'wallpaper removal clears storage');

console.log('\n[8] slider bounds and persisted transparency');
let currentStore = rowStore;
let currentActions = actions;
for (const [percent, expectedAlpha] of [[-10, 0.97], [3, 0.97], [38, 0.62], [70, 0.3], [95, 0.05], [110, 0.05]]) {
  currentActions.setAlpha(percent);
  const label = `${percent}% transparency uses alpha ${expectedAlpha}`;
  assert(Math.abs(Number(storageMap.get('dsh-liquid-glass:glass-alpha')) - expectedAlpha) < 1e-12, `${label} in storage`);
  if (percent === 70 || percent === 95) {
    assert(storageMap.get('dsh-liquid-glass:glass-alpha') === String(expectedAlpha), `${percent}% transparency stores exactly "${expectedAlpha}"`);
  }
  const surfaceAlpha = Number(/rgba\(255, 255, 255, ([0-9.]+)\)/.exec(ctxCalls.overrideTokens.at(-1).overrides['--dsw-alias-bg-base'].light)?.[1]);
  assert(Math.abs(surfaceAlpha - expectedAlpha) < 1e-12, `${label} in the rendered surface`);
  assert(Math.abs(currentStore.getSnapshot().alpha - expectedAlpha) < 1e-12, `${label} in the settings store`);

  // Recreate the plugin to exercise the saved value on the boot path too.
  factoryResult.apply(ctxMock);
  const reloadedMeta = ctxCalls.slotRegister.at(-1).meta;
  currentStore = reloadedMeta.store.create();
  currentActions = reloadedMeta.inject(currentStore.actions);
  const reloadedSurfaceAlpha = Number(/rgba\(255, 255, 255, ([0-9.]+)\)/.exec(ctxCalls.overrideTokens.at(-1).overrides['--dsw-alias-bg-base'].light)?.[1]);
  assert(Math.abs(reloadedSurfaceAlpha - expectedAlpha) < 1e-12, `${label} after reload`);
  assert(Math.abs(currentStore.getSnapshot().alpha - expectedAlpha) < 1e-12, `${label} in the reloaded settings store`);
}

console.log('\n[9] GIF uploads and storage estimates');
const WALLPAPER_KEY = 'dsh-liquid-glass:wallpaper';
const dictionaries = ctxCalls.localeRegister[0].dicts;
for (const locale of ['zh', 'en']) {
  assert(['wallpaper.tooLarge', 'wallpaper.saveFailed', 'wallpaper.badFile'].every((key) => typeof dictionaries[locale][key] === 'string' && dictionaries[locale][key].length > 0), `${locale} includes GIF quota, save failure, and decode failure messages`);
}
const t = (key) => dictionaries.en[key] ?? key;
const rowComponent = ctxCalls.slotRegister.at(-1).component;
const mountRow = mountComponent(rowComponent, () => ({ t, useStore: (select) => select(currentStore.getSnapshot()), ...currentActions }));
let row = mountRow();
console.log('\n[native settings] compact official controls');
assert(requestedModules.has('@deepseek-ai/dsh-client-ui-primitives'), 'uses the official host UI primitives');
assert(!!findNode(row, n => n.props?.label === t('row.title') && n.type?.name === 'Switch'), 'master switch uses the official named Switch');
assert(!!findNode(row, n => n.props?.children === t('row.description')), 'stable product description is visible even when off');
assert(!findNode(row, n => n.type?.name === 'Slider'), 'General settings does not expand appearance sliders');
const configure = findNode(row, n => n.type?.name === 'Expander' && n.props.label === t('row.configure'));
assert(!!configure && configure.props.open === false, 'settings use an initially collapsed inline disclosure');
assert(ctxCalls.slotRegister.at(-1).meta.order === 10.5, 'settings sit after Appearance (10) and before Font size (11)');
if (configure) { configure.props.onClick(); row = mountRow(); }

const section = findNode(row, (node) => node.type?.name === 'WallpaperSection');
const renderWallpaper = mountComponent(section.type, () => ({ ...section.props, url: currentStore.getSnapshot().wallpaper }));
let wallpaperTree = renderWallpaper();
const upload = (file) => {
  findNode(wallpaperTree, (node) => node.type === 'input' && node.props.type === 'file').props.onChange({ target: { files: [file], value: 'picked' } });
  wallpaperTree = renderWallpaper();
};
const save = () => {
  findNode(wallpaperTree, (node) => node.type === officialUI.Button && node.props.children === t('wallpaper.save')).props.onClick();
  wallpaperTree = renderWallpaper();
};
const inlineError = (key) => !!findNode(wallpaperTree, (node) => node.type === 'div' && node.props.children === t(key) && node.props.role === 'alert');
const previewHas = (value) => !!findNode(wallpaperTree, (node) => node.type === 'img' && node.props?.src === value);
// A two-frame GIF fixture; the mocked decoder checks control flow, not playback.
const gifDataUrl = 'data:image/gif;base64,R0lGODlhAQABAIEAAAAAAP///////////yH/C05FVFNDQVBFMi4wAwEAAAAh+QQICgAAACwAAAAAAQABAAAIBAABBAQAIfkECAoAAAAsAAAAAAEAAQCB/wAA////////CAQAAQQEADs=';
const gifFile = { type: 'image/gif', dataUrl: gifDataUrl };
upload(gifFile);
assert(!previewHas(gifDataUrl) && !storageMap.has(WALLPAPER_KEY), 'GIF is not drafted or stored before image decoding succeeds');
assert(finishImage().source === gifDataUrl, 'GIF validation decodes the original FileReader data URL');
wallpaperTree = renderWallpaper();
assert(previewHas(gifDataUrl), 'pickImageFile keeps the exact image/gif data URL as the draft');
assert(canvasCalls.length === 0, 'GIF bypasses canvas re-encoding');
save();
assert(storageMap.get(WALLPAPER_KEY) === gifDataUrl && currentStore.getSnapshot().wallpaper === gifDataUrl, 'saving a GIF preserves its original data in storage and the settings store');

// Leave enough room for either GIF by itself, but not both together.
const replacementGif = { type: 'image/gif', dataUrl: `${gifDataUrl}AAAA` };
const otherLength = [...storageMap].filter(([key]) => key !== WALLPAPER_KEY).reduce((sum, [, value]) => sum + value.length, 0);
storageMap.set('other-plugin:padding', 'x'.repeat(5 * 1024 * 1024 / 2 - otherLength - replacementGif.dataUrl.length));
upload(replacementGif);
finishImage();
wallpaperTree = renderWallpaper();
assert(previewHas(replacementGif.dataUrl), 'storage estimate counts other values and reclaims the wallpaper being replaced');
save();
assert(storageMap.get(WALLPAPER_KEY) === replacementGif.dataUrl, 'GIF fits exactly at the estimated budget');
const overQuotaGif = { type: 'image/gif', dataUrl: `${replacementGif.dataUrl}AAAA` };
upload(overQuotaGif);
finishImage();
wallpaperTree = renderWallpaper();
assert(inlineError('wallpaper.tooLarge'), 'over-quota GIF shows the inline storage error');
assert(previewHas(replacementGif.dataUrl) && storageMap.get(WALLPAPER_KEY) === replacementGif.dataUrl, 'over-quota GIF leaves the previous draft and storage unchanged');
storageMap.delete('other-plugin:padding');
upload(gifFile);
finishImage();
wallpaperTree = renderWallpaper();
storageMap.set('other-plugin:padding', 'x'.repeat(5 * 1024 * 1024 / 2));
save();
assert(inlineError('wallpaper.tooLarge') && storageMap.get(WALLPAPER_KEY) === replacementGif.dataUrl, 'save rechecks GIF room when storage fills after selection');
storageMap.delete('other-plugin:padding');

console.log('\n[10] image validation and static compression');
const previousDraft = gifDataUrl;
upload({ type: 'image/gif', dataUrl: 'data:image/gif;base64,corrupt' });
finishImage(false);
wallpaperTree = renderWallpaper();
assert(inlineError('wallpaper.badFile') && previewHas(previousDraft), 'corrupt GIF is rejected after decode failure without replacing the draft');
upload({ ...gifFile, readError: true });
assert(inlineError('wallpaper.badFile'), 'file read failure appears inline');
upload({ type: 'text/plain', dataUrl: 'data:text/plain,hello' });
assert(inlineError('wallpaper.badType') && pendingImages.length === 0, 'unsupported files are rejected before decoding');
for (const type of ['image/jpeg', 'image/png', 'image/webp']) {
  upload({ type, dataUrl: `data:${type};base64,fixture` });
  finishImage();
  wallpaperTree = renderWallpaper();
  const call = canvasCalls.at(-1);
  assert(previewHas(compressedDataUrl) && call.type === 'image/jpeg' && call.quality === 0.85 && call.width === 1920 && call.height === 960, `${type} retains the 1920px JPEG compression path at quality 0.85`);
}

console.log('\n[11] storage write failures and recovery');
const savedWallpaper = storageMap.get(WALLPAPER_KEY);
const savedRevision = currentStore.getSnapshot().revision;
const previousBodyCount = bodyChildren.length;
const previousElement = bodyChildren.at(-1);
const previousBackground = previousElement.style.backgroundImage;
const originalSetItem = windowMock.localStorage.setItem;
windowMock.localStorage.setItem = () => { throw new DOMException('Storage full', 'QuotaExceededError'); };
assert(currentActions.setWallpaper('data:image/jpeg;base64,unpersisted') === false, 'setWallpaper returns false when setItem throws QuotaExceededError');
save();
assert(inlineError('wallpaper.saveFailed'), 'failed local wallpaper save shows the inline error');
assert(storageMap.get(WALLPAPER_KEY) === savedWallpaper && currentStore.getSnapshot().wallpaper === savedWallpaper && currentStore.getSnapshot().revision === savedRevision, 'failed save leaves persisted wallpaper and store revision unchanged');
assert(bodyChildren.length === previousBodyCount && !previousElement.removed && previousElement.style.backgroundImage === previousBackground, 'failed save does not apply or replace the wallpaper layer');
windowMock.localStorage.setItem = originalSetItem;
save();
wallpaperTree = renderWallpaper();
assert(storageMap.get(WALLPAPER_KEY) === compressedDataUrl && currentStore.getSnapshot().wallpaper === compressedDataUrl && !inlineError('wallpaper.saveFailed'), 'retry succeeds and clears the save error once storage works');
const originalRemoveItem = windowMock.localStorage.removeItem;
windowMock.localStorage.removeItem = () => { throw new DOMException('Storage blocked', 'SecurityError'); };
findNode(wallpaperTree, (node) => node.type === officialUI.Button && node.props['aria-label'] === t('wallpaper.remove')).props.onClick();
wallpaperTree = renderWallpaper();
save();
assert(inlineError('wallpaper.saveFailed') && currentStore.getSnapshot().wallpaper === compressedDataUrl, 'failed wallpaper removal reports an inline error and preserves the applied value');
windowMock.localStorage.removeItem = originalRemoveItem;

console.log('\n[12] Official switch and named slider contract');
const toggle = findNode(row, node => node.type === officialUI.Switch);
assert(toggle.props.label === t('row.title'), 'official Switch receives the localized accessible name');
const slider = findNode(row, (node) => node.type?.name === 'Slider');
assert(slider.props.min === 3 && slider.props.max === 95, 'transparency slider range stays 3%–95%');


console.log('\n[13] scoped frost, presets, and tint');
const OPTIONS_KEY = 'dsh-liquid-glass:options';
const ALPHA_KEY = 'dsh-liquid-glass:glass-alpha';
const currentCss = () => findNode(mountRow(), node => node.type === 'style').props.children;
const material = () => materialCalls.at(-1).overrides;
const baseAlpha = () => Number(/, ([\d.]+)\)$/.exec(ctxCalls.overrideTokens.at(-1).overrides['--dsw-alias-bg-base'].light)[1]);
const findAdvanced = tree => findNode(tree, node => node.type === officialUI.Button && node.props['aria-controls']?.endsWith('-advanced'));
const renderRow = () => {
  let tree = mountRow();
  const advanced = findAdvanced(tree);
  if (advanced && !advanced.props['aria-expanded']) { advanced.props.onClick(); tree = mountRow(); }
  return tree;
};
function reload() {
  factoryResult.apply(ctxMock);
  const meta = ctxCalls.slotRegister.at(-1).meta;
  currentStore = meta.store.create();
  currentActions = meta.inject(currentStore.actions);
}
const wallpaperLayer = () => bodyChildren.find((el) => !el.removed && el.style.backgroundImage);
const dimLayer = () => documentMock.getElementById('dsh-liquid-glass-wallpaper-dim');
const sampleImage = () => createdElements.filter((el) => el.tagName === 'IMG' && el.onload).at(-1);
assert(materialCalls[0].overrides['--dsw-menu-backdrop-filter'].light === 'blur(12px) saturate(180%)', 'default frost extends the existing host menu material token');
assert(!/body\s*>|body\s*\{|html\s*\{|\[class|\.\w*__[\w-]+/.test(currentCss()), 'no blanket body rules, host class guesses, or root filters');
const filterRules = [...currentCss().matchAll(/([^{}]+)\{([^{}]*backdrop-filter[^{}]*)\}/g)];
assert(filterRules.length === 1 && filterRules[0][1].trim() === '[data-liquid-glass-settings] [data-liquid-glass-preview]::before', 'new backdrop filters are scoped only to a childless plugin preview decoration');
assert([...currentCss().matchAll(/([^{}]+)\{/g)].every(([, selector]) => /^\s*(?:@media|\[data-liquid-glass-settings[=\]])/.test(selector)),
  'settings styles stay inside the plugin panel, including overlays, disclosures, and dark previews');
assert(!/backdrop-filter/.test(source.slice(source.indexOf('function applyWallpaper()'), source.indexOf('function teardownWallpaper()'))), 'wallpaper never receives a backdrop filter');
assert(!currentCss().includes('!important') && !source.slice(source.indexOf('function glassCss'), source.indexOf('//#region settings presentation')).includes('querySelector'), 'material styling neither overrides host selectors nor scans host DOM (leave guard is separate)');
for (const [preset, alpha, blur, saturation] of [['regular', 0.62, 12, 180], ['clear', 0.35, 6, 140], ['frost', 0.78, 20, 200]]) {
  const control = findNode(renderRow(), node => node.type?.name === 'MaterialCards');
  control.props.onChange(preset);
  findNode(renderRow(), node => node.type === officialUI.Button && node.props.children === t('glass.applyPreset')).props.onClick();
  const slider = findNode(renderRow(), (node) => node.type?.name === 'Slider' && node.props.label === t('glass.alpha'));
  assert(baseAlpha() === alpha && slider.props.value === Math.round((1 - alpha) * 100) && JSON.parse(storageMap.get(OPTIONS_KEY)).preset === preset, `${preset} synchronizes token opacity, slider, and persisted preset`);
  assert([...liveLayers.values()].every(tokens => !Object.keys(tokens).some(key => key === '--dsw-alias-settings-card-stroke' || key.startsWith('--dsw-alias-border-'))), `${preset} keeps the Host's settings-card and border colors instead of whitening light-mode list outlines`);
  assert(material()['--dsw-menu-backdrop-filter'].light === `blur(${blur}px) saturate(${saturation}%)` && currentCss().includes(`blur(var(--preview-blur,${blur}px)) saturate(${saturation}%)`), `${preset} uses its exact blur and saturation recipe in host material and preview`);
}
currentActions.setPreset('regular');
currentActions.setAlpha(80);
assert(material()['--dsw-menu-backdrop-filter'].light === 'blur(3.9px) saturate(180%)' && currentStore.getSnapshot().options.preset === 'regular', 'manual transparency fine-tunes a preset and reduces blur');
const filterCheck = findNode(renderRow(), (node) => node.type?.name === 'Check' && node.props.label === t('glass.filter'));
filterCheck.type(filterCheck.props).props.onChange(false);
assert(material()['--dsw-menu-backdrop-filter'].light === 'none' && currentCss().includes('backdrop-filter:none'), 'filter switch disables both host material blur and preview blur');
currentActions.setGlass(false);
assert(liveLayers.size === 0 && headChildren.length === 0, 'glass off disposes both token layers without global styles');
currentActions.setGlass(true);
assert(material()['--dsw-menu-backdrop-filter'].light === 'none', 'filter preference survives a glass off/on cycle');
currentActions.setOption('filter', true);
for (const [tint, light, dark] of [['cool', '237, 245, 255', '21, 27, 38'], ['warm', '245, 240, 232', '36, 32, 28'], ['ink', '220, 226, 235', '16, 20, 28']]) {
  currentActions.setOption('tint', tint);
  const modes = ctxCalls.overrideTokens.at(-1).overrides['--dsw-alias-bg-base'];
  assert(modes.light === `rgba(${light}, 0.2)` && modes.dark === `rgba(${dark}, 0.2)`, `${tint} tint supplies explicit light and dark surface colors`);
}
reload();
assert(currentStore.getSnapshot().options.tint === 'ink' && currentStore.getSnapshot().options.filter && baseAlpha() === 0.2, 'tint, filter, and fine-tuned opacity survive reload');
assert(currentCss().includes('inset 0 1px 0') && currentCss().includes('border:1px solid') && currentCss().includes('[data-liquid-glass-settings="dark"] [data-liquid-glass-preview]::before'), 'preview rim has a 1px border and separate light/dark inset highlights independent of the Host DOM');
assert([...liveLayers.values()].every(tokens => !Object.keys(tokens).some(key => key === '--dsw-alias-settings-card-stroke' || key.startsWith('--dsw-alias-border-'))), 'reloading tinted glass preserves the Host border palette for light, dark and custom themes');
assert(Object.keys(material()).sort().join('|') === ['--dsw-menu-backdrop-filter', '--dsw-menu-surface-fill', '--dsw-specific-menu'].sort().join('|'), 'material layer only changes verified menu materials and leaves Host borders untouched');
currentActions.setAlpha(95);
assert(material()['--dsw-menu-surface-fill'].light.endsWith(', 0.94)') && material()['--dsw-specific-menu'].dark.endsWith(', 0.94)'), 'reading protection raises menu fill to 0.94 at maximum shell transparency');
currentActions.setOption('autoDim', false);
assert(material()['--dsw-menu-surface-fill'].light.endsWith(', 0.55)'), 'unprotected menus retain the existing 0.55 opacity floor');
currentActions.setOption('autoDim', true);

console.log('\n[14] wallpaper fit, nine positions, brightness, and manual dim');
currentActions.setWallpaper('https://remote.example/wallpaper.jpg');
for (const [fit, cssSize] of [['cover', 'cover'], ['contain', 'contain'], ['fill', '100% 100%']]) {
  currentActions.setOption('fit', fit);
  reload();
  assert(wallpaperLayer().style.backgroundSize === cssSize && currentStore.getSnapshot().options.fit === fit, `${fit} persists and reapplies its wallpaper size after reload`);
}
const positions = ['left top', 'center top', 'right top', 'left center', 'center center', 'right center', 'left bottom', 'center bottom', 'right bottom'];
for (const position of positions) {
  currentActions.setOption('position', position);
  reload();
  assert(wallpaperLayer().style.backgroundPosition === position && currentStore.getSnapshot().options.position === position, `${position} persists and reapplies after reload`);
}
for (const [input, expected] of [[-10, 20], [20, 20], [100, 100], [200, 200], [900, 200]]) {
  currentActions.setOption('brightness', input);
  reload();
  assert(wallpaperLayer().style.filter === `brightness(${expected}%)` && currentStore.getSnapshot().options.brightness === expected, `brightness ${input}% clamps to ${expected}% and survives reload`);
}
for (const [input, expected] of [[-2, 0], [25, 25], [60, 60], [90, 60]]) {
  currentActions.setOption('dim', input);
  reload();
  assert(dimLayer().style.backgroundColor === `rgba(0, 0, 0, ${expected / 100})` && currentStore.getSnapshot().options.dim === expected, `manual dim ${input}% clamps to ${expected}% and survives reload`);
}
assert(!dimLayer().style.filter && bodyChildren.indexOf(dimLayer()) > bodyChildren.indexOf(wallpaperLayer()), 'dim paints after the wallpaper and is independent of image brightness');
const beforeInvalid = storageMap.get(OPTIONS_KEY);
assert(['position', 'fit', 'tint', 'filter', 'autoDim', 'brightness', 'unknown', '__proto__'].every((key) => currentActions.setOption(key, 'invalid') === false) && currentActions.setOption('dim', NaN) === false && currentActions.setPreset('invalid') === false && storageMap.get(OPTIONS_KEY) === beforeInvalid, 'invalid option and preset values do not mutate persisted settings');

console.log('\n[15] automatic wallpaper readability protection');
currentActions.setOption('brightness', 100);
currentActions.setOption('dim', 10);
currentActions.setWallpaper('data:image/png;base64,white');
samplePixels = new Uint8ClampedArray([255, 255, 255, 255]);
sampleImage().onload();
assert(dimLayer().style.backgroundColor === 'rgba(0, 0, 0, 0.35)', 'bright local wallpaper automatically receives 35% black dim');
const sampleCall = canvasCalls.at(-1);
assert(sampleCall.args.slice(1).join(',') === '0,0,16,16', 'automatic luminance analysis downsamples to 16 by 16 pixels');
currentActions.setOption('dim', 50);
assert(dimLayer().style.backgroundColor === 'rgba(0, 0, 0, 0.5)', 'manual dim above 35% wins without compounding two dark layers');
currentActions.setOption('dim', 0);
currentActions.setOption('autoDim', false);
assert(dimLayer().style.backgroundColor === 'rgba(0, 0, 0, 0)', 'automatic dim can be disabled independently');
currentActions.setOption('autoDim', true);
currentActions.setOption('brightness', 20);
assert(dimLayer().style.backgroundColor === 'rgba(0, 0, 0, 0)', 'brightness adjustment is considered before automatic dim');
currentActions.setOption('brightness', 100);
assert(dimLayer().style.backgroundColor === 'rgba(0, 0, 0, 0.35)', 'restoring brightness reuses the sample and restores automatic dim');
currentActions.setWallpaper('data:image/png;base64,black');
samplePixels = new Uint8ClampedArray([0, 0, 0, 255]);
sampleImage().onload();
assert(dimLayer().style.backgroundColor === 'rgba(0, 0, 0, 0)', 'black wallpaper receives no automatic darkening');
currentActions.setWallpaper('data:image/png;base64,mixed');
samplePixels = new Uint8ClampedArray([255, 255, 255, 255, 0, 0, 0, 255]);
sampleImage().onload();
assert(dimLayer().style.backgroundColor === 'rgba(0, 0, 0, 0)', 'mixed wallpaper uses average luminance rather than its brightest pixel');
currentActions.setWallpaper('data:image/png;base64,transparent');
samplePixels = new Uint8ClampedArray([255, 255, 255, 0]);
sampleImage().onload();
assert(dimLayer().style.backgroundColor === 'rgba(0, 0, 0, 0)', 'fully transparent samples do not trigger bright-image protection');
currentActions.setWallpaper('data:image/png;base64,old');
const staleSample = sampleImage().onload;
currentActions.setWallpaper('data:image/png;base64,new');
samplePixels = new Uint8ClampedArray([255, 255, 255, 255]);
staleSample();
assert(dimLayer().style.backgroundColor === 'rgba(0, 0, 0, 0)', 'late image results cannot darken a replacement wallpaper');
sampleImage().onload();
assert(dimLayer().style.backgroundColor === 'rgba(0, 0, 0, 0.35)', 'the current wallpaper sample is still accepted');
const sampleCount = createdElements.filter((el) => el.tagName === 'IMG').length;
currentActions.setOption('dim', 20);
currentActions.setWallpaper('https://cross-origin.example/image.jpg');
assert(createdElements.filter((el) => el.tagName === 'IMG').length === sampleCount && dimLayer().style.backgroundColor === 'rgba(0, 0, 0, 0.2)', 'cross-origin URLs skip pixel probes and clear stale automatic dim');
currentActions.setWallpaper('/same-origin.jpg');
sampleError = true;
sampleImage().onload();
sampleError = false;
assert(dimLayer().style.backgroundColor === 'rgba(0, 0, 0, 0.2)', 'tainted canvas safely falls back to manual dim');
currentActions.setWallpaper('/same-origin-white.jpg');
sampleImage().onload();
assert(dimLayer().style.backgroundColor === 'rgba(0, 0, 0, 0.35)', 'same-origin wallpaper can be sampled');
currentActions.setWallpaper('/broken.jpg');
sampleImage().onerror();
assert(dimLayer().style.backgroundColor === 'rgba(0, 0, 0, 0.2)', 'failed analysis image load retains manual dim');
currentActions.setWallpaper(null);
assert(!wallpaperLayer() && !dimLayer(), 'wallpaper removal removes both image and dim layers');

console.log('\n[16] system accessibility response and preference restoration');
const reducedTransparency = mediaQuery('(prefers-reduced-transparency: reduce)');
const increasedContrast = mediaQuery('(prefers-contrast: more)');
currentActions.setOption('tint', 'neutral');
currentActions.setPreset('clear');
currentActions.setAlpha(95);
const savedOptions = storageMap.get(OPTIONS_KEY);
reducedTransparency.change(true);
assert(baseAlpha() === 1 && currentStore.getSnapshot().alpha === 1 && material()['--dsw-menu-backdrop-filter'].light === 'none', 'reduced transparency uses an opaque surface without a menu backdrop filter');
let accessibleRow = renderRow();
assert(!findNode(accessibleRow, (node) => node.type?.name === 'Slider' && node.props.label === t('glass.alpha')) && findNode(accessibleRow, (node) => node.props?.children === t('glass.opaqueSystem')).props.role === 'status', 'settings explain the system’s opaque appearance and hide its overridden slider');
assert(findNode(accessibleRow, node => node.type?.name === 'MaterialCards').props.disabled && currentActions.setPreset('clear') === false, 'preset controls cannot bypass an active system preference');
assert(storageMap.get(ALPHA_KEY) === '0.05' && storageMap.get(OPTIONS_KEY) === savedOptions, 'system protection never overwrites saved appearance preferences');
reload();
assert(baseAlpha() === 1 && currentStore.getSnapshot().accessibility, 'system protection is read on boot, not only on change');
const followTransparency = () => findNode(renderRow(), node => node.type?.name === 'Check' && node.props.label === t('glass.followSystemTransparency'));
const followKey = 'dsh-liquid-glass:follow-system-transparency';
currentActions.setWallpaper('/system-transparency.jpg');
assert(followTransparency()?.props.checked && !wallpaperLayer(), 'advanced settings default to honoring reduced transparency and hiding the wallpaper');
assert(!currentActions.setFollowSystemTransparency('off'), 'only a boolean can change the system preference override');
windowMock.localStorage.setItem = (key, value) => {
  if (key === followKey) throw new DOMException('Storage full', 'QuotaExceededError');
  return originalSetItem(key, value);
};
assert(!followTransparency().props.onChange(false) && currentStore.getSnapshot().settingsError
  && followTransparency().props.checked && baseAlpha() === 1 && !wallpaperLayer(), 'a failed opt-out leaves the system protection and checkbox intact');
windowMock.localStorage.setItem = originalSetItem;
assert(followTransparency().props.onChange(false) && !followTransparency().props.checked
  && baseAlpha() === 0.05 && wallpaperLayer()?.style.backgroundImage.includes('system-transparency.jpg')
  && !currentStore.getSnapshot().accessibility && !currentStore.getSnapshot().settingsError, 'opt-out restores the saved wallpaper and opacity immediately');
assert(currentActions.getDiagnostics().accessibility.reducedTransparency
  && !currentActions.getDiagnostics().accessibility.followSystemTransparency, 'diagnostics distinguish the OS request from the plugin setting');
reducedTransparency.change(false);
reducedTransparency.change(true);
reload();
assert(!followTransparency().props.checked && baseAlpha() === 0.05 && wallpaperLayer(), 'opt-out survives system changes and reload');
increasedContrast.change(true);
assert(baseAlpha() === 0.5 && wallpaperLayer() && !currentActions.setPreset('regular'), 'opt-out still honors increased contrast');
increasedContrast.change(false);
assert(followTransparency().props.onChange(true) && baseAlpha() === 1 && !wallpaperLayer()
  && storageMap.get(OPTIONS_KEY) === savedOptions && storageMap.get(ALPHA_KEY) === '0.05', 'following again restores the opaque fallback without rewriting the saved appearance');
currentActions.setWallpaper(null);
increasedContrast.change(true);
reducedTransparency.change(false);
assert(baseAlpha() === 0.5 && currentStore.getSnapshot().accessibility, 'increased contrast independently keeps protection active');
increasedContrast.change(false);
assert(baseAlpha() === 0.05 && currentStore.getSnapshot().options.preset === 'clear' && !currentStore.getSnapshot().accessibility, 'normal system settings restore the original preset and opacity');
increasedContrast.change(true);
currentActions.setAlpha(3);
assert(baseAlpha() === 0.97, 'system protection never makes an already opaque preference more transparent');
currentActions.setGlass(false);
increasedContrast.change(false);
assert(liveLayers.size === 0, 'system preference changes respect glass being disabled');
currentActions.setGlass(true);

console.log('\n[17] host-managed shortcut, settings overrides, and conflict handling');
const command = shortcutCommands.get('liquid-glass.toggle');
assert(command?.label() === dictionaries.zh['glass.shortcut'] && shortcutCommands.size === 1, 'one localized command is registered through the official shortcut service');
assert(Object.keys(command.defaults).length === 5 && !command.defaults['web:linux'] && Object.values(command.defaults).every((v) => v.code === 'KeyG' && v.modifiers.join(',') === 'primary,shift'), 'Ctrl/Cmd+Shift+G is declared only for locally verified supported profiles');
assert(dispatchShortcut() && !currentStore.getSnapshot().on && storageMap.get('dsh-liquid-glass:glass') === 'off', 'host-dispatched Ctrl+Shift+G toggles glass off and synchronizes settings');
assert(dispatchShortcut({ control: false, meta: true }, undefined, 'web:macos') && currentStore.getSnapshot().on, 'host-dispatched Cmd+Shift+G toggles glass on');
assert(!dispatchShortcut({}, undefined, 'web:linux'), 'Linux Web does not receive an unsupported default binding');
assert([{ repeat: true }, { composing: true }, { defaultPrevented: true }, { alt: true }, { shift: false }].every((event) => !dispatchShortcut(event)) && currentStore.getSnapshot().on, 'repeats, IME, consumed input, and mismatched modifiers do not toggle');
assert(['editable', 'terminal'].every((region) => !dispatchShortcut({}, { region, modal: null })) && !dispatchShortcut({}, { region: 'page', modal: 'settings' }), 'editable input, terminals, and modal dialogs retain their keyboard ownership');
assert(command.resolve({ region: 'editable', modal: null }).status === 'pass' && command.resolve({ region: 'page', modal: 'settings' }).status === 'pass', 'command resolver also protects input and dialogs under desktop dispatch');
shortcutBindingOverride = null;
assert(!dispatchShortcut() && currentStore.getSnapshot().on, 'removing the binding in host settings disables the shortcut');
shortcutBindingOverride = { code: 'KeyL', modifiers: ['primary', 'shift'] };
assert(!dispatchShortcut() && dispatchShortcut({ code: 'KeyL' }) && !currentStore.getSnapshot().on, 'a host settings remap takes effect without a private key listener');
shortcutBindingOverride = undefined;
currentActions.setGlass(true);
windowMock.localStorage.setItem = () => { throw new DOMException('Storage full', 'QuotaExceededError'); };
dispatchShortcut();
assert(currentStore.getSnapshot().on && currentStore.getSnapshot().settingsError, 'shortcut storage failure preserves glass state and exposes an inline error');
windowMock.localStorage.setItem = originalSetItem;
shortcutConflict = true;
reload();
assert(currentStore.getSnapshot().shortcutStatus === 'unbound' && Object.keys(shortcutCommands.get('liquid-glass.toggle').defaults).length === 0 && !dispatchShortcut(), 'host default conflicts fall back to an editable unbound command');
shortcutConflict = false;
shortcutFailure = true;
reload();
assert(currentStore.getSnapshot().shortcutStatus === 'unavailable' && liveLayers.size === 2, 'shortcut registration failure leaves the theme usable');
shortcutFailure = false;
shortcutsAvailable = false;
reload();
assert(shortcutCommands.size === 0 && currentStore.getSnapshot().shortcutStatus === 'unavailable' && liveLayers.size === 2, 'compositions without the optional shortcut service keep working');
shortcutsAvailable = true;
reload();
assert(!source.includes('addEventListener("keydown",') || source.match(/addEventListener\("keydown",/g).length === 1, 'the only DOM key listener remains the pre-existing lightbox Escape handler');

console.log('\n[18] new settings validation, storage failure, and localization');
currentActions.setPreset('regular');
const priorOptions = storageMap.get(OPTIONS_KEY);
const priorAlpha = storageMap.get(ALPHA_KEY);
windowMock.localStorage.setItem = (key, value) => {
  if (key === OPTIONS_KEY) throw new DOMException('Storage full', 'QuotaExceededError');
  return originalSetItem(key, value);
};
assert(currentActions.setPreset('clear') === false && storageMap.get(ALPHA_KEY) === priorAlpha && storageMap.get(OPTIONS_KEY) === priorOptions && baseAlpha() === 0.62, 'failed preset persistence rolls opacity back and preserves the rendered material');
assert(currentActions.setOption('dim', 40) === false && currentStore.getSnapshot().settingsError && !!findNode(renderRow(), (node) => node.props?.role === 'alert' && node.props.children === t('glass.saveFailed')), 'new settings write failures produce a visible inline error');
windowMock.localStorage.setItem = originalSetItem;
assert(currentActions.setOption('dim', 40) && !currentStore.getSnapshot().settingsError, 'successful retry clears the new settings error');
for (const corrupt of ['{broken', 'null', '42', '{"preset":"unknown","tint":"unknown","fit":"stretch","position":"bad","brightness":"huge","dim":null,"filter":"no","autoDim":"no"}']) {
  storageMap.set(OPTIONS_KEY, corrupt);
  reload();
  assert(currentStore.getSnapshot().options.preset === 'regular' && currentStore.getSnapshot().options.tint === 'neutral' && currentStore.getSnapshot().options.fit === 'cover' && currentStore.getSnapshot().options.brightness === 100 && currentStore.getSnapshot().options.dim === 0 && currentStore.getSnapshot().options.filter && currentStore.getSnapshot().options.autoDim, `corrupt options safely fall back: ${corrupt}`);
}
assert(Object.keys(dictionaries.en).sort().join('|') === Object.keys(dictionaries.zh).sort().join('|'), 'every settings and position label has both English and Chinese translations');
currentActions.setWallpaper('data:image/png;base64,controls');
const fitChoice = findNode(renderRow(), (node) => node.type?.name === 'Choices' && node.props.label === t('wallpaper.fit'));
const fitTree = mountComponent(fitChoice.type, () => fitChoice.props)();
findNode(fitTree, node => node.type === officialUI.Menu).props.onSelect('contain');
assert(currentStore.getSnapshot().options.fit === 'contain', 'wallpaper fit UI is wired to the persisted action');
const positionChoice = findNode(renderRow(), (node) => node.type?.name === 'Choices' && node.props.label === t('wallpaper.position'));
assert(positionChoice.props.values.length === 9 && findNode(mountComponent(positionChoice.type, () => positionChoice.props)(), node => node.type === officialUI.Menu).props.anchor.props['aria-label'] === t('wallpaper.position'), 'nine-position control has a visible accessible label');

console.log('\n[19] theme events, cleanup, and missing browser capabilities');
publishThemeEvents = true;
const beforeEvent = ctxCalls.overrideTokens.length;
emitThemeChange();
assert(ctxCalls.overrideTokens.length === beforeEvent + 1 && liveLayers.size === 2, 'theme change reapplies both layers once despite synchronous override/dispose events');
currentActions.setGlass(false);
assert(liveLayers.size === 0 && headChildren.length === 0, 'toggle off cannot resurrect token layers through synchronous theme events');
currentActions.setGlass(true);
currentActions.setWallpaper('data:image/png;base64,pending-disposal');
const lateLoad = sampleImage().onload;
const registeredCommand = shortcutCommands.get('liquid-glass.toggle');
const disposeRuntime = effectCleanups.filter(({ label }) => label === 'liquid-glass: cleanup').at(-1).cleanup;
disposeRuntime();
const afterDispose = ctxCalls.overrideTokens.length;
lateLoad();
emitThemeChange();
reducedTransparency.change(true);
assert(liveLayers.size === 0 && ctxCalls.overrideTokens.length === afterDispose && headChildren.length === 0 && !wallpaperLayer() && !dimLayer(), 'disposal removes both wallpaper layers and ignores late image/theme/media callbacks');
assert(shortcutCommands.size === 0 && [...mediaQueries.values()].every((q) => q.listeners.size === 0) && registeredCommand.resolve({ region: 'page', modal: null }).status === 'pass', 'disposal releases the shortcut and all accessibility listeners');
disposeRuntime();
assert(liveLayers.size === 0, 'runtime cleanup is idempotent');
publishThemeEvents = false;
reducedTransparency.matches = false;
const modernMatchMedia = windowMock.matchMedia;
windowMock.matchMedia = undefined;
reload();
assert(!currentStore.getSnapshot().accessibility && liveLayers.size === 2, 'browsers without matchMedia retain normal appearance');
windowMock.matchMedia = () => { throw new Error('Unavailable'); };
reload();
assert(!currentStore.getSnapshot().accessibility, 'matchMedia failures do not block plugin startup');
const legacyListeners = new Set();
const legacyQuery = { matches: true, addListener: (listener) => legacyListeners.add(listener), removeListener: (listener) => legacyListeners.delete(listener) };
windowMock.matchMedia = () => legacyQuery;
reload();
assert(currentStore.getSnapshot().accessibility && legacyListeners.size === 1, 'legacy MediaQueryList listeners also activate protection');
effectCleanups.filter(({ label }) => label === 'liquid-glass: cleanup').at(-1).cleanup();
assert(legacyListeners.size === 0, 'legacy media listeners are removed on disposal');
windowMock.matchMedia = modernMatchMedia;

console.log('\n[20] Video background persistence');
reload();
assert(typeof currentActions.setVideo === 'function', 'video background can be saved through the settings action');
const flushVideo = async () => { for (let i = 0; i < 40; i++) await new Promise(resolve => setImmediate(resolve)); };
const currentVideo = () => documentMock.getElementById('dsh-liquid-glass-video');
const videoFile = new File(['test-video'], 'background.webm', { type: 'video/webm' });
const videoKey = 'dsh-liquid-glass:video';
currentActions.setGlass(true);
if (typeof currentActions.setVideo === 'function') {
  assert(await currentActions.setVideo(videoFile), 'decodable local video commits its Blob and selection');
  await flushVideo();
  const savedVideo = storageMap.get(videoKey);
  assert(JSON.parse(savedVideo).name === 'background.webm' && !savedVideo.includes('test-video'), 'preferences hold metadata rather than video bytes');
  assert(currentVideo()?.muted && currentVideo().loop && currentVideo().playsInline && !currentVideo().paused, 'video is a muted inline loop');
  assert(currentStore.getSnapshot().video.status === 'playing', 'UI reports playing only after play resolves');
  assert(dimLayer().style.backgroundColor === 'rgba(0, 0, 0, 0.35)', 'reading protection dims all video frames by at least 35%');
  currentActions.setVideoPaused(true);
  assert(currentVideo().paused, 'Pause immediately stops the video');
  reload(); await flushVideo();
  assert(currentVideo().paused && currentStore.getSnapshot().video.meta.name === 'background.webm', 'video selection and paused preference survive a runtime restart');
  currentActions.setVideoPaused(false); await flushVideo();
  documentMock.hidden = true; for (const listener of visibilityListeners) listener();
  assert(currentVideo().paused, 'hidden pages pause their video');
  documentMock.hidden = false; for (const listener of visibilityListeners) listener(); await flushVideo();
  assert(!currentVideo().paused, 'visible pages resume only when the user has not paused');
  mediaQuery('(prefers-reduced-motion: reduce)').change(true);
  assert(currentVideo().paused && currentStore.getSnapshot().video.reducedMotion, 'system reduce-motion preference pauses playback');
  reducedTransparency.change(true);
  currentActions.setFollowSystemTransparency(false);
  await flushVideo();
  assert(currentVideo()?.paused && currentStore.getSnapshot().video.reducedMotion, 'restoring video wallpaper does not override reduced motion');
  reducedTransparency.change(false);
  currentActions.setFollowSystemTransparency(true);
  mediaQuery('(prefers-reduced-motion: reduce)').change(false); await flushVideo();
  currentActions.setVideoPaused(true); videoPlayBlocked = true;
  currentActions.setVideoPaused(false); await flushVideo();
  assert(currentStore.getSnapshot().video.error === 'video.blocked', 'autoplay rejection produces a recoverable visible state');
  videoPlayBlocked = false; currentActions.setVideoPaused(false); await flushVideo();
  assert(currentStore.getSnapshot().video.error === '' && !currentVideo().paused, 'explicit retry recovers blocked playback');
  videoDecodeFails = true;
  assert(!await currentActions.setVideo(videoFile) && storageMap.get(videoKey) === savedVideo, 'undecodable video leaves the previous selection intact');
  videoDecodeFails = false;
  assert(!await currentActions.setVideo(new File(['bad'], 'bad.avi', { type: 'video/x-msvideo' })) && storageMap.get(videoKey) === savedVideo, 'unsupported video formats are rejected without replacing the current video');
  assert(!await currentActions.setVideo({ type: 'video/mp4', name: 'large.mp4', size: 101 * 1024 * 1024 }), 'oversized videos are rejected before reading them');
  const originalIndexedDB = windowMock.indexedDB;
  windowMock.indexedDB = undefined;
  assert(!await currentActions.setVideo(videoFile) && storageMap.get(videoKey) === savedVideo, 'unavailable media storage preserves the previous selection');
  windowMock.indexedDB = originalIndexedDB;
  const originalSetItem = windowMock.localStorage.setItem;
  windowMock.localStorage.setItem = (key, value) => { if (key === videoKey) throw new Error('quota'); originalSetItem(key, value); };
  assert(!await currentActions.setVideo(videoFile) && storageMap.get(videoKey) === savedVideo, 'failed metadata commit does not discard the current video');
  windowMock.localStorage.setItem = originalSetItem;
  const removeItemBeforeVideoTest = windowMock.localStorage.removeItem;
  windowMock.localStorage.removeItem = (key) => { if (key === videoKey) throw new Error('blocked'); removeItemBeforeVideoTest(key); };
  assert(!currentActions.setWallpaper(null) && storageMap.get(videoKey) === savedVideo, 'failed video removal preserves selection');
  windowMock.localStorage.removeItem = removeItemBeforeVideoTest;
  currentActions.setOption('tint', 'warm'); currentActions.setAlpha(80);
  assert(currentActions.resetAppearance() && storageMap.get(videoKey) === savedVideo && currentStore.getSnapshot().alpha === 0.62, 'reset restores appearance while preserving the video');
  currentActions.setGlass(false);
  assert(!currentVideo() && !wallpaperLayer() && liveLayers.size === 0, 'master switch off removes video, wallpaper and glass together');
  currentActions.setGlass(true); await flushVideo();
  assert(!!currentVideo(), 're-enabling restores the saved video');
  const staleVideo = currentVideo();
  assert(currentActions.setWallpaper('data:image/png;base64,replacement'), 'an image can replace a video');
  assert(!currentVideo() && staleVideo.paused && storageMap.get(videoKey) === undefined && !!wallpaperLayer(), 'image selection removes and stops the old video');
  const pendingVideo = currentActions.setVideo(videoFile);
  currentActions.setWallpaper('data:image/png;base64,newer-choice');
  assert(!await pendingVideo && storageMap.get(videoKey) === undefined && currentStore.getSnapshot().wallpaper === 'data:image/png;base64,newer-choice', 'pending video validation cannot overwrite a later image selection');
  assert(revokedVideoURLs.length > 0, 'probe and playback Blob URLs are released');
  effectCleanups.filter(({ label }) => label === 'liquid-glass: cleanup').at(-1).cleanup();
  assert(visibilityListeners.size === 0 && mediaQuery('(prefers-reduced-motion: reduce)').listeners.size === 0, 'video lifecycle releases visibility and motion listeners');
}


console.log('\n[21] Background drafts, leave confirmation and material cards');
renderWallpaper.unmount();
reload(); currentActions.setGlass(true);
const eventListeners = new Map();
windowMock.addEventListener = (type, listener) => { if (!eventListeners.has(type)) eventListeners.set(type, new Set()); eventListeners.get(type).add(listener); };
windowMock.removeEventListener = (type, listener) => eventListeners.get(type)?.delete(listener);
documentMock.querySelector = () => null;
const dispatch = (type, target) => {
  const event = { target, key: 'Escape', prevented: false, preventDefault() { this.prevented = true; }, stopImmediatePropagation() {} };
  for (const listener of [...eventListeners.get(type) || []]) listener(event);
  return event;
};
const savedImage = 'https://example.com/saved.jpg';
currentActions.setWallpaper(savedImage);
let applyFails = false, navigations = 0;
const navButton = { getAttribute: () => null, closest: () => navButton, hasAttribute: () => false, click: () => { navigations++; dispatch('click', navButton); } };
const panel = { querySelector: selector => selector === 'nav' ? { contains: node => node === navButton } : navButton };
const renderEditor = mountComponent(section.type, () => ({
  t, url: currentStore.getSnapshot().wallpaper, video: currentStore.getSnapshot().video,
  previewBackground: currentActions.previewBackground, setVideoPaused: currentActions.setVideoPaused,
  onApply: value => applyFails ? false : currentActions.setWallpaper(value), onVideo: currentActions.setVideo,
}));
let editor;
const drawEditor = () => { editor = renderEditor(); editor.props.ref.current = { closest: () => panel }; return editor; };
const button = key => findNode([editor, modal()?.props.footer], node => node.type === officialUI.Button && (node.props.children === t(key) || node.props['aria-label'] === t(key)));
const modal = () => findNode(editor, node => node.type === officialUI.Modal);
drawEditor();
assert(!!findNode(editor, node => node.props?.['data-background-upload'] === '') && !button('wallpaper.save'), 'saved media occupies the permanent uploader without a redundant Save button');
button('wallpaper.remove').props.onClick(); drawEditor();
assert(storageMap.get(WALLPAPER_KEY) === savedImage && !wallpaperLayer(), 'removing media is immediately previewed without deleting the saved image');
assert(button('wallpaper.choose') && button('wallpaper.save'), 'empty upload card remains available in a removal draft');
assert(dispatch('click', navButton).prevented, 'dirty navigation is intercepted before the host unmounts settings');
drawEditor();
assert(modal().props.open && navigations === 0, 'official confirmation opens without navigating');
button('wallpaper.keepEditing').props.onClick(); drawEditor();
assert(!modal().props.open && button('wallpaper.save'), 'continue editing retains the draft');
dispatch('click', navButton); drawEditor(); applyFails = true;
await button('wallpaper.saveLeave').props.onClick(); drawEditor();
assert(modal().props.open && navigations === 0 && storageMap.get(WALLPAPER_KEY) === savedImage, 'failed save keeps the confirmation open and the previous background intact');
applyFails = false;
button('wallpaper.discard').props.onClick(); drawEditor();
assert(navigations === 1 && !!wallpaperLayer() && !button('wallpaper.save'), 'discard restores the saved background and replays navigation exactly once');
assert(!eventListeners.get('beforeunload')?.size, 'clean editor removes unload protection');
// Video validation stages a Blob without committing metadata or removing the image.
findNode(editor, node => node.type === 'input').props.onChange({ target: { files: [videoFile], value: 'picked' } });
await flushVideo(); drawEditor(); await flushVideo(); drawEditor();
assert(!!findNode(editor, node => node.type === 'video') && !!currentVideo() && !storageMap.has(videoKey) && storageMap.get(WALLPAPER_KEY) === savedImage, 'video selection previews in the card and page before any persistent selection change');
assert(!findNode(editor, node => node.props?.children === videoFile.name), 'video filename does not add a separate description row');
assert(dispatch('keydown').prevented, 'Escape with an unsaved video opens the same leave confirmation');
drawEditor(); await button('wallpaper.saveLeave').props.onClick(); drawEditor(); await flushVideo();
assert(navigations === 2 && storageMap.has(videoKey) && !button('wallpaper.save'), 'Save and leave commits video before replaying the intended close');
button('wallpaper.remove').props.onClick(); drawEditor();
assert(!currentVideo() && storageMap.has(videoKey), 'video removal also stays reversible until Save');
renderEditor.unmount(); await flushVideo();
assert(!!currentVideo() && [...eventListeners.values()].every(set => set.size === 0), 'editor disposal restores saved media and releases leave listeners');
const cardSpec = findNode(mountRow(), node => node.type?.name === 'MaterialCards');
const renderCards = mountComponent(cardSpec.type, () => cardSpec.props);
const cards = renderCards().props.children;
assert(cards.length === 3 && cards.every(card => card.type === officialUI.Button && typeof card.props['aria-pressed'] === 'boolean'), 'all three material previews use official buttons with explicit selection state');
assert(cards.filter(card => card.props['aria-pressed']).length === 1 && cards.every(card => findNode(card, node => node.props?.['data-liquid-glass-preview'] === '')), 'one selected material and a miniature surface preview are present in each card');
currentActions.setGlass(false);
assert(findNode(mountRow(), node => node.type === 'style').props.children.includes('[data-liquid-glass-preview]::before'), 'preview card styling remains available with the master effect disabled');
effectCleanups.filter(({ label }) => label === 'liquid-glass: cleanup').at(-1).cleanup();

console.log('\n[22] Runtime teardown before editor unmount');
reload(); currentActions.setGlass(true); currentActions.setWallpaper(savedImage);
const stoppedActions = currentActions;
const stoppedEditor = mountComponent(section.type, () => ({ t, url: savedImage, video: currentStore.getSnapshot().video, previewBackground: stoppedActions.previewBackground, setVideoPaused: stoppedActions.setVideoPaused, onApply: stoppedActions.setWallpaper, onVideo: stoppedActions.setVideo }));
stoppedEditor();
effectCleanups.filter(({ label }) => label === 'liquid-glass: cleanup').at(-1).cleanup();
stoppedEditor.unmount(); await flushVideo();
assert(!wallpaperLayer() && !dimLayer() && !currentVideo(), 'late editor cleanup cannot resurrect a stopped runtime background');
reload(); currentActions.setGlass(true);
currentActions.previewBackground({ kind: 'image', url: 'https://example.com/new-runtime-draft.jpg' });
stoppedActions.previewBackground(null);
assert(wallpaperLayer()?.style.backgroundImage.includes('new-runtime-draft.jpg'), 'an old runtime action cannot discard the new runtime draft');
effectCleanups.filter(({ label }) => label === 'liquid-glass: cleanup').at(-1).cleanup();

console.log('\n[23] Reading protection and appearance profiles');
reload(); currentActions.setGlass(true); currentActions.resetAppearance(); currentActions.setAlpha(85);
const layerAlpha = key => Number(/, ([0-9.]+)\)/.exec(ctxCalls.overrideTokens.at(-1).overrides[key].light)?.[1]);
assert(baseAlpha() === 0.15 && layerAlpha('--dsw-alias-bg-layer-1') === 0.94 && layerAlpha('--dsw-alias-markdown-code-block') === 0.94, 'reading protection preserves base transparency but shields content and code');
assert(layerAlpha('--dsw-alias-bg-layer-2') === 1 && layerAlpha('--dsw-alias-bg-overlay') === 1, 'protected dialogs are opaque so underlying text cannot bleed through');
currentActions.setOption('autoDim', false);
assert(layerAlpha('--dsw-alias-bg-layer-1') === 0.15, 'turning protection off restores the selected content transparency');
const PROFILE_KEY = 'dsh-liquid-glass:appearances';
assert(typeof currentActions.setSeparateAppearance === 'function', 'separate appearance action exists');
if (currentActions.setSeparateAppearance) {
  currentActions.setOption('tint', 'warm');
  assert(currentActions.setSeparateAppearance(true), 'enabling profiles copies the current appearance');
  activeScheme = 'dark'; emitThemeChange();
  assert(currentStore.getSnapshot().options.scheme === 'dark' && currentStore.getSnapshot().alpha === 0.15 && currentStore.getSnapshot().options.tint === 'warm', 'custom dark themes use colorScheme and initially retain existing settings');
  currentActions.setPreset('frost'); currentActions.setOption('tint', 'cool');
  activeScheme = 'light'; emitThemeChange();
  assert(currentStore.getSnapshot().alpha === 0.15 && currentStore.getSnapshot().options.tint === 'warm', 'dark edits leave light appearance intact');
  const profilesBefore = storageMap.get(PROFILE_KEY);
  const originalSet = windowMock.localStorage.setItem;
  windowMock.localStorage.setItem = (key, value) => { if (key === PROFILE_KEY) throw new Error('Quota'); originalSet(key, value); };
  assert(!currentActions.setPreset('clear') && storageMap.get(PROFILE_KEY) === profilesBefore && currentStore.getSnapshot().alpha === 0.15, 'profile write failure preserves both profiles and rendered settings');
  assert(!currentActions.setSeparateAppearance(false) && currentStore.getSnapshot().options.separateAppearance, 'failed profile transition leaves separation enabled');
  windowMock.localStorage.setItem = originalSet;
  currentActions.setGlass(false); activeScheme = 'dark'; emitThemeChange();
  assert(currentStore.getSnapshot().options.scheme === 'dark' && currentStore.getSnapshot().alpha === 0.78 && liveLayers.size === 0, 'scheme switching while disabled updates preferences without applying effects');
  reload(); currentActions.setGlass(true);
  assert(currentStore.getSnapshot().alpha === 0.78 && currentStore.getSnapshot().options.tint === 'cool', 'scheme-specific appearance survives reload');
  currentActions.resetAppearance(); activeScheme = 'light'; emitThemeChange();
  assert(currentStore.getSnapshot().alpha === 0.15, 'reset changes only the active scheme');
  assert(currentActions.setSeparateAppearance(false), 'separate profiles can be disabled');
  activeScheme = 'dark'; emitThemeChange();
  assert(currentStore.getSnapshot().alpha === 0.15 && !currentStore.getSnapshot().options.separateAppearance, 'disabling uses current appearance in both schemes');
  const fallbackAppearance = currentStore.getSnapshot();
  for (const invalid of ['{broken', 'null', '{"version":1,"separate":true}', '{"version":1,"separate":true,"light":null,"dark":42}', '{"version":2,"separate":true,"light":{"alpha":0.37,"options":{}},"dark":{"alpha":0.37,"options":{}}}', '{"version":1,"separate":"yes","light":{"alpha":0.37,"options":{}},"dark":{"alpha":0.37,"options":{}}}', '{"version":1,"separate":true,"light":{"alpha":"high","options":{}},"dark":{"alpha":0.37,"options":{}}}', '{"version":1,"separate":true,"light":{"alpha":0.37},"dark":{"alpha":0.37,"options":{}}}', '{"version":1,"separate":true,"light":{"alpha":0.37,"options":"wide"},"dark":{"alpha":0.37,"options":{}}}', '{"version":1,"separate":true,"light":{"alpha":0.37,"options":[]},"dark":{"alpha":0.37,"options":{}}}', '{"version":1,"separate":true,"light":{"alpha":0.37,"options":{}},"dark":{"alpha":0.37}}', '{"separate":true,"light":{"alpha":0.37,"options":{}},"dark":{"alpha":0.37,"options":{}}}', '{"version":1,"light":{"alpha":0.37,"options":{}},"dark":{"alpha":0.37,"options":{}}}', '{"version":1,"separate":true,"light":{"alpha":0.37,"options":{}}}']) {
    storageMap.set(PROFILE_KEY, invalid); reload();
    const snapshot = currentStore.getSnapshot();
    assert(snapshot.alpha === fallbackAppearance.alpha && snapshot.options.tint === fallbackAppearance.options.tint && !snapshot.options.separateAppearance, 'invalid profile record falls back to regular appearance: ' + invalid);
  }
  storageMap.delete(PROFILE_KEY); activeScheme = 'light'; reload();
}
console.log('\n[24] Still video mode');
currentActions.resetAppearance(); currentActions.setGlass(true); currentActions.setVideoPaused(false);
await currentActions.setVideo(videoFile); await flushVideo();
assert(currentActions.setOption('videoMode', 'still'), 'still video mode is a validated appearance option');
await flushVideo();
assert(currentVideo()?.paused && currentStore.getSnapshot().video.still, 'still mode pauses the visible video and exposes its reason');
currentActions.setVideoPaused(false); await flushVideo();
assert(currentVideo()?.paused, 'a play action cannot bypass still mode');
reload(); await flushVideo();
assert(currentVideo()?.paused && currentStore.getSnapshot().options.videoMode === 'still', 'still mode survives reload without starting playback');
documentMock.hidden = true; for (const listener of visibilityListeners) listener();
documentMock.hidden = false; for (const listener of visibilityListeners) listener(); await flushVideo();
assert(currentVideo()?.paused, 'visibility changes cannot resume still mode');
currentActions.setVideoPaused(true); currentActions.setOption('videoMode', 'motion'); await flushVideo();
assert(currentVideo()?.paused, 'returning to motion retains an explicit user pause');
currentActions.setVideoPaused(false); await flushVideo();
assert(!currentVideo()?.paused, 'motion playback resumes when no pause condition remains');
assert(!currentActions.setOption('videoMode', 'unknown'), 'invalid motion modes are rejected');
effectCleanups.filter(({ label }) => label === 'liquid-glass: cleanup').at(-1).cleanup();

console.log('\n[25] Corrupt persisted video, alpha, and glass records on boot');
reload(); currentActions.setGlass(true); await flushVideo();
assert(!!currentVideo(), 'a valid video selection is restored before corrupting its record');
const validVideo = storageMap.get(videoKey);
for (const record of ['{broken', 'null', '[]', '{"id":"bad id!","name":"background.webm"}', `{"id":"${'x'.repeat(81)}","name":"background.webm"}`, '{"id":"video-1"}', '{"id":"video-1","name":42}', '{"name":"background.webm"}']) {
  storageMap.set(videoKey, record);
  reload(); await flushVideo();
  assert(!currentVideo() && currentStore.getSnapshot().video.meta === null && currentStore.getSnapshot().video.error === '', `corrupt video record falls back to no video: ${record.slice(0, 40)}`);
  assert(liveLayers.size === 2, 'corrupt video record still applies both glass layers');
}
storageMap.set(videoKey, validVideo);
reload(); await flushVideo();
assert(!!currentVideo() && currentStore.getSnapshot().video.meta?.name === 'background.webm', 'restoring the valid video record brings the saved video back');
for (const [raw, expected] of [['not-a-number', 0.62], ['0', 0.62], ['-1', 0.62], ['2', 0.97], ['0.03', 0.05]]) {
  storageMap.set(ALPHA_KEY, raw);
  reload();
  assert(Math.abs(baseAlpha() - expected) < 1e-12 && Math.abs(currentStore.getSnapshot().alpha - expected) < 1e-12, `corrupt alpha "${raw}" falls back to ${expected} on boot`);
}
storageMap.set('dsh-liquid-glass:glass', 'maybe');
reload();
assert(!currentStore.getSnapshot().on && liveLayers.size === 0, 'an unrecognized glass switch value disables glass instead of crashing');
storageMap.set('dsh-liquid-glass:glass', 'on');
reload();
assert(currentStore.getSnapshot().on && liveLayers.size === 2, 'glass recovers after the switch value is repaired');

console.log('\n[26] Wallpaper rotation pool');
const ROTATION_KEY = 'dsh-liquid-glass:rotation';
const setRotationRecord = (record) => storageMap.set(ROTATION_KEY, JSON.stringify(record));
const readVideoBlob = (id) => new Promise((resolve, reject) => {
  const request = indexedDB.open('dsh-liquid-glass-media', 1);
  request.onerror = () => reject(new Error('open failed'));
  request.onsuccess = () => {
    const db = request.result;
    const tx = db.transaction('videos', 'readonly');
    const get = tx.objectStore('videos').get(id);
    get.onsuccess = () => { const value = get.result; db.close(); resolve(value); };
    get.onerror = () => { db.close(); reject(new Error('get failed')); };
  };
});
const findAll = (tree, predicate, out = []) => {
  if (!tree || typeof tree !== 'object') return out;
  if (Array.isArray(tree)) { for (const child of tree) findAll(child, predicate, out); return out; }
  if (predicate(tree)) out.push(tree);
  findAll(tree.props?.children, predicate, out);
  return out;
};
reload(); currentActions.setGlass(true); await flushVideo();
let rotation = currentStore.getSnapshot().rotation;
assert(rotation && rotation.enabled === false && rotation.order === 'sequential' && rotation.timing === 'refresh' && rotation.items.length === 0 && rotation.index === 0, 'rotation defaults to off, sequential, on every open, empty pool');
for (const corrupt of ['{broken', 'null', '42', '{"enabled":"yes","order":"shuffle","timing":"weekly","items":[{"id":"x","kind":"image"}]}']) {
  storageMap.set(ROTATION_KEY, corrupt);
  reload();
  rotation = currentStore.getSnapshot().rotation;
  assert(rotation.enabled === false && rotation.order === 'sequential' && rotation.timing === 'refresh' && rotation.items.length === 0 && rotation.index === 0, `corrupt rotation record falls back to defaults: ${corrupt.slice(0, 40)}`);
}
storageMap.set(ROTATION_KEY, '{"version":1,"enabled":true,"order":"random","timing":"hourly","items":[{"id":"bad id!","kind":"image","url":"data:image/png;base64,a"}],"index":5,"lastSwitch":-1}');
reload();
rotation = currentStore.getSnapshot().rotation;
assert(rotation.enabled && rotation.order === 'random' && rotation.timing === 'hourly' && rotation.items.length === 0 && rotation.index === 0 && rotation.lastSwitch === 0, 'invalid pool entries are dropped and the index is clamped');
storageMap.delete(ROTATION_KEY);
reload(); currentActions.setGlass(true);
currentActions.setWallpaper('data:image/png;base64,pool-a');
assert(currentActions.setRotationEnabled(true), 'rotation can be enabled');
rotation = currentStore.getSnapshot().rotation;
assert(rotation.enabled && rotation.items.length === 1 && rotation.items[0].kind === 'image' && rotation.items[0].url === 'data:image/png;base64,pool-a' && rotation.index === 0, 'enabling seeds the pool with the saved background');
currentActions.setWallpaper('data:image/png;base64,pool-b');
assert(currentActions.addCurrentToRotation() === true, 'a second saved background joins the pool');
rotation = currentStore.getSnapshot().rotation;
assert(rotation.items.length === 2 && rotation.items[1].url === 'data:image/png;base64,pool-b' && rotation.index === 1, 'pool holds both backgrounds and tracks the current one');
assert(currentActions.addCurrentToRotation() === true && currentStore.getSnapshot().rotation.items.length === 2, 'adding the same background again does not duplicate it');
assert(currentActions.setRotationOrder('random') && currentStore.getSnapshot().rotation.order === 'random', 'random order persists');
assert(!currentActions.setRotationOrder('shuffle') && currentStore.getSnapshot().rotation.order === 'random', 'invalid rotation order is rejected');
assert(currentActions.setRotationTiming('hourly') && currentStore.getSnapshot().rotation.timing === 'hourly', 'hourly timing persists');
assert(!currentActions.setRotationTiming('weekly') && currentStore.getSnapshot().rotation.timing === 'hourly', 'invalid rotation timing is rejected');
currentActions.setRotationOrder('sequential');
currentActions.setRotationTiming('refresh');
reload();
assert(currentStore.getSnapshot().wallpaper === 'data:image/png;base64,pool-a' && currentStore.getSnapshot().rotation.index === 0, 'every-open timing switches to the next pool entry on reload');
reload();
assert(currentStore.getSnapshot().wallpaper === 'data:image/png;base64,pool-b' && currentStore.getSnapshot().rotation.index === 1, 'sequential rotation continues through the pool');
currentActions.setRotationOrder('random');
assert(currentActions.nextRotation() === true, 'manual advance switches immediately');
assert(currentStore.getSnapshot().wallpaper === 'data:image/png;base64,pool-a' && currentStore.getSnapshot().rotation.index === 0, 'random order with two entries picks the other one');
currentActions.setRotationOrder('sequential');
currentActions.setRotationTiming('hourly');
setRotationRecord({ ...currentStore.getSnapshot().rotation, lastSwitch: Date.now() });
reload();
assert(currentStore.getSnapshot().wallpaper === 'data:image/png;base64,pool-a', 'hourly rotation does not switch within the same hour');
setRotationRecord({ ...currentStore.getSnapshot().rotation, lastSwitch: Date.now() - 2 * 60 * 60 * 1000 });
reload();
assert(currentStore.getSnapshot().wallpaper === 'data:image/png;base64,pool-b' && currentStore.getSnapshot().rotation.index === 1, 'hourly rotation switches after an hour passes');
currentActions.setRotationTiming('daily');
setRotationRecord({ ...currentStore.getSnapshot().rotation, lastSwitch: Date.now() });
reload();
assert(currentStore.getSnapshot().wallpaper === 'data:image/png;base64,pool-b', 'daily rotation does not switch on the same calendar day');
setRotationRecord({ ...currentStore.getSnapshot().rotation, lastSwitch: Date.now() - 25 * 60 * 60 * 1000 });
reload();
assert(currentStore.getSnapshot().wallpaper === 'data:image/png;base64,pool-a' && currentStore.getSnapshot().rotation.index === 0, 'daily rotation switches on a new calendar day');
currentActions.setRotationTiming('timeslot');
setRotationRecord({ ...currentStore.getSnapshot().rotation, lastSwitch: Date.now() });
reload();
assert(currentStore.getSnapshot().wallpaper === 'data:image/png;base64,pool-a', 'time-of-day rotation does not switch inside the same slot');
setRotationRecord({ ...currentStore.getSnapshot().rotation, lastSwitch: Date.now() - 7 * 60 * 60 * 1000 });
reload();
assert(currentStore.getSnapshot().wallpaper === 'data:image/png;base64,pool-b' && currentStore.getSnapshot().rotation.index === 1, 'time-of-day rotation switches when the slot changes');
assert(currentActions.nextRotation() === true && currentStore.getSnapshot().wallpaper === 'data:image/png;base64,pool-a', 'manual advance follows the pool order');
currentActions.setRotationEnabled(false);
assert(currentActions.nextRotation() === false && currentStore.getSnapshot().wallpaper === 'data:image/png;base64,pool-a', 'manual advance is a no-op while rotation is off');
reload();
assert(currentStore.getSnapshot().wallpaper === 'data:image/png;base64,pool-a', 'disabling rotation keeps the current background across reloads');
rotation = currentStore.getSnapshot().rotation;
assert(currentActions.removeRotationItem(rotation.items[0].id) && currentStore.getSnapshot().rotation.items.length === 1, 'removing a pool entry shrinks the pool');
assert(!currentActions.removeRotationItem('missing-id') && currentStore.getSnapshot().rotation.items.length === 1, 'removing an unknown entry leaves the pool unchanged');
assert(currentActions.nextRotation() === false, 'a one-item pool cannot advance');

// Pool images share the browser storage budget: a 2 MB image fits as the
// single background but does not fit a second time inside the pool record.
const hugeUrl = `data:image/png;base64,${'x'.repeat(2000000 - 22)}`;
currentActions.setWallpaper(hugeUrl);
assert(currentStore.getSnapshot().wallpaper === hugeUrl, 'a large image can be the single background');
assert(currentActions.addCurrentToRotation() === 'tooLarge', 'adding a large image to the pool reports the storage budget');
assert(currentStore.getSnapshot().rotation.items.length === 1, 'a rejected pool add leaves the pool unchanged');
currentActions.setWallpaper('data:image/png;base64,pool-b');

console.log('\n[26b] Rotation with pooled videos');
currentActions.setRotationEnabled(true);
assert(await currentActions.setVideo(videoFile), 'a video can be saved while rotation is on');
await flushVideo();
const pooledVideoId = currentStore.getSnapshot().video.meta.id;
assert(currentActions.addCurrentToRotation() === true, 'the saved video joins the pool');
assert(currentStore.getSnapshot().rotation.items.some((item) => item.kind === 'video' && item.id === pooledVideoId), 'pool holds the video entry');
assert(!!(await readVideoBlob(pooledVideoId)), 'the pooled video Blob is in IndexedDB');
currentActions.setWallpaper('data:image/png;base64,pool-c');
assert(!!(await readVideoBlob(pooledVideoId)), 'replacing the video with an image keeps the pooled Blob');
assert(currentActions.nextRotation() === true && currentStore.getSnapshot().wallpaper === 'data:image/png;base64,pool-b', 'manual advance moves to the next pool entry');
assert(currentActions.nextRotation() === true, 'manual advance reaches the pooled video');
await flushVideo();
assert(currentVideo()?.muted && !currentVideo().paused && currentStore.getSnapshot().video.meta?.id === pooledVideoId, 'the pooled video plays after rotation');
assert(currentActions.nextRotation() === true && currentStore.getSnapshot().wallpaper === 'data:image/png;base64,pool-b', 'rotating away leaves the video pooled but not current');
assert(currentActions.removeRotationItem(pooledVideoId) === true, 'a pooled video can be removed');
assert((await readVideoBlob(pooledVideoId)) === undefined, 'removing a non-current pool video deletes its Blob');
assert(await currentActions.setVideo(videoFile), 'a second video can be saved');
await flushVideo();
const secondVideoId = currentStore.getSnapshot().video.meta.id;
assert(currentActions.addCurrentToRotation() === true, 'the second video joins the pool');
assert(currentActions.removeRotationItem(secondVideoId) === true, 'the current video can be removed from the pool');
assert(!!(await readVideoBlob(secondVideoId)), 'removing the current video from the pool keeps its Blob');
currentActions.setWallpaper('data:image/png;base64,pool-e');
const originalSetItem2 = windowMock.localStorage.setItem;
windowMock.localStorage.setItem = (key, value) => { if (key === ROTATION_KEY) throw new DOMException('Storage full', 'QuotaExceededError'); return originalSetItem2(key, value); };
assert(currentActions.addCurrentToRotation() === 'saveFailed', 'a failed pool write reports saveFailed');
windowMock.localStorage.setItem = originalSetItem2;
assert(currentActions.addCurrentToRotation() === true, 'retrying the pool add succeeds once storage works');

console.log('\n[26c] Rotation settings UI');
currentActions.setRotationEnabled(false);
currentActions.setWallpaper('data:image/png;base64,ui-a');
setRotationRecord({ version: 1, enabled: false, order: 'sequential', timing: 'refresh', items: [], index: 0, lastSwitch: 0 });
reload(); currentActions.setGlass(true);
let uiRow = mountRow();
const configureExpander = findNode(uiRow, (node) => node.type?.name === 'Expander' && node.props.label === t('row.configure'));
if (configureExpander && !configureExpander.props.open) { configureExpander.props.onClick(); uiRow = mountRow(); }
const drawRotation = () => {
	const wallpaper = findNode(mountRow(), (n) => n.type?.name === 'WallpaperSection');
	const editor = mountComponent(wallpaper.type, () => wallpaper.props)();
	const node = findNode(editor, (n) => n.type?.name === 'RotationSection');
  if (!node) throw new Error('RotationSection is missing from the settings row');
  return mountComponent(node.type, () => ({ ...node.props, rotation: currentStore.getSnapshot().rotation, wallpaper: currentStore.getSnapshot().wallpaper, video: currentStore.getSnapshot().video }))();
};
let rotationTree = drawRotation();
const multiInput = findNode(rotationTree, node => node.type === 'input' && node.props.multiple === true);
assert(multiInput?.props['aria-label'] === t('rotation.addMedia') && multiInput.props.accept.includes('video/mp4')
  && multiInput.props.accept.includes('video/webm'), 'the file picker exposes batch image and video support');
const uploadTile = tree => findNode(
  findNode(tree, node => node.props?.['data-liquid-glass-wallpaper-strip'] === ''),
  node => node.type === officialUI.Button && node.props['aria-label'] === t('rotation.addMedia'),
);
const galleryUpload = uploadTile(rotationTree);
assert(galleryUpload && findNode(galleryUpload, node => node.type === 'span' && node.props.children === t('rotation.addMedia')),
  'an empty gallery shows an upload card labeled for both images and video in the scrolling row');
const pickerHint = findNode(galleryUpload, node => node.props?.children === t('rotation.addMediaHint'));
assert(pickerHint?.props.id && pickerHint.props.id === galleryUpload.props['aria-describedby'],
  'the upload card describes its batch image and single video limits');
assert(!findNode(rotationTree, node => node.type === 'details'), 'an empty pool hides the rotation settings');
const addButton = () => findNode(drawRotation(), node => node.type === officialUI.Button && node.props.children === t('rotation.addCurrent'));
assert(!!addButton(), 'the first saved background can join the pool');
addButton().props.onClick();
assert(currentStore.getSnapshot().rotation.items.length === 1 && !addButton(),
  'a pooled background is not offered as a duplicate');
assert(!findNode(drawRotation(), node => node.type === 'details'), 'a one-item pool hides the rotation settings');
currentActions.setWallpaper('data:image/png;base64,ui-b');
assert(!!addButton(), 'a new current background can join the collection');
addButton().props.onClick();
currentActions.setRotationEnabled(true);
assert(currentStore.getSnapshot().rotation.items.length === 2, 'add-current retains both saved backgrounds');
rotationTree = drawRotation();
assert(!!uploadTile(rotationTree), 'the upload card stays visible alongside existing backgrounds');
const strip = findNode(rotationTree, node => node.props?.['data-liquid-glass-wallpaper-strip'] === '');
assert(strip?.props.style.overflowX === 'auto' && strip.props.style.flexWrap === 'nowrap'
  && strip.props.children.every(tile => tile.props.style.flexShrink === 0), 'thumbnails keep their width in one horizontally scrolling strip');
const columnWidth = `calc((100% - ${2 * Number.parseFloat(strip.props.style.gap)}px) / 3)`;
assert(strip.props.children.every(tile => tile.props.style.width === columnWidth
  && tile.props.style.height === cards[0].props.style.height
  && tile.props.style.boxSizing === 'border-box'), 'gallery cards use a material grid column and share the material card height');
assert(findAll(strip, node => node.type === 'img' && node.props.src === currentStore.getSnapshot().wallpaper).length === 1,
  'the selected gallery image is shown only once');
const selectFirst = findNode(rotationTree, node => node.type === officialUI.Button && node.props['aria-label'] === `${t('rotation.select')} 1`);
selectFirst.props.onClick();
assert(currentStore.getSnapshot().wallpaper === 'data:image/png;base64,ui-a' && currentStore.getSnapshot().rotation.index === 0,
  'clicking a thumbnail selects that wallpaper');
rotationTree = drawRotation();
const nextButton = findNode(rotationTree, node => node.type === officialUI.Button && node.props.children === t('rotation.next'));
const rotationDetails = findNode(rotationTree, node => node.type === 'details');
assert(rotationDetails && nextButton, 'two pool entries expose folded rotation controls');
assert(nextButton?.props.style?.backgroundColor === 'var(--dsw-alias-interactive-bg-hover)',
  'the Next wallpaper button always uses a visible host background');
assert(rotationDetails?.props.children[1]?.props.style.paddingBlockStart === rotationTree.props.style.gap,
  'expanded rotation controls use the same leading space as the surrounding disclosures');
nextButton.props.onClick();
assert(currentStore.getSnapshot().wallpaper === 'data:image/png;base64,ui-b', 'next advances from the selected thumbnail');
rotationTree = drawRotation();
const orderChoice = findNode(rotationTree, node => node.type?.name === 'Choices' && node.props.label === t('rotation.order'));
const orderTree = mountComponent(orderChoice.type, () => orderChoice.props)();
findNode(orderTree, node => node.type === officialUI.Menu).props.onSelect('random');
assert(currentStore.getSnapshot().rotation.order === 'random', 'rotation order UI is wired to the persisted action');
rotationTree = drawRotation();
const timingChoice = findNode(rotationTree, node => node.type?.name === 'Choices' && node.props.label === t('rotation.timing'));
const timingTree = mountComponent(timingChoice.type, () => timingChoice.props)();
findNode(timingTree, node => node.type === officialUI.Menu).props.onSelect('daily');
assert(currentStore.getSnapshot().rotation.timing === 'daily', 'rotation timing UI is wired to the persisted action');
rotationTree = drawRotation();
const removeButtons = findAll(rotationTree, node => node.type === officialUI.Button && node.props['aria-label']?.startsWith(t('rotation.remove')));
assert(removeButtons.length === 2, 'each pool entry has a remove button');
removeButtons[0].props.onClick();
assert(currentStore.getSnapshot().rotation.items.length === 1, 'remove button drops its pool entry');

// Render the actual pool thumbnail component with an IndexedDB-backed Blob.
await currentActions.setVideo(videoFile);
await flushVideo();
currentActions.addCurrentToRotation();
rotationTree = drawRotation();
const thumbnailNode = findNode(rotationTree, (node) => node.type?.name === 'RotationVideoThumbnail');
const drawThumbnail = mountComponent(thumbnailNode.type, () => thumbnailNode.props);
drawThumbnail();
await flushVideo();
const thumbnail = drawThumbnail();
assert(thumbnail.type === 'video' && thumbnail.props.src.startsWith('blob:')
  && (await (await fetch(thumbnail.props.src)).text()) === await videoFile.text()
  && thumbnail.props.muted && thumbnail.props.playsInline && thumbnail.props.preload === 'metadata'
  && thumbnail.props.style.width === '100%' && thumbnail.props.style.height === '100%'
  && thumbnail.props.style.objectFit === 'cover',
  'a pooled video Blob renders a muted inline cover preview');
drawThumbnail.unmount();
assert(revokedVideoURLs.includes(thumbnail.props.src), 'unmounting a pool thumbnail revokes its Blob URL');

// Leave a valid pool entry whose Blob is absent from IndexedDB.
const missingVideoItem = { ...thumbnailNode.props.item, id: 'missing-thumbnail-video' };
setRotationRecord({ ...currentStore.getSnapshot().rotation, items: [missingVideoItem] });
reload();
rotationTree = drawRotation();
const missingThumbnailNode = findNode(rotationTree, (node) => node.type?.name === 'RotationVideoThumbnail');
const drawMissingThumbnail = mountComponent(missingThumbnailNode.type, () => missingThumbnailNode.props);
drawMissingThumbnail();
await flushVideo();
const missingThumbnail = drawMissingThumbnail();
assert(missingThumbnail.type === 'div' && missingThumbnail.props.children === t('rotation.video')
  && missingThumbnail.props.style.width === '100%' && missingThumbnail.props.style.height === '100%',
  'a pooled video with no Blob falls back to the video placeholder');
drawMissingThumbnail.unmount();
effectCleanups.filter(({ label }) => label === 'liquid-glass: cleanup').at(-1).cleanup();


console.log('\n[27] Compact background library and advanced layout');
reload();
currentActions.setGlass(true);
currentActions.setWallpaper('data:image/png;base64,existing-wall');
setRotationRecord({ version: 1, enabled: false, order: 'sequential', timing: 'refresh', items: [], index: 0, lastSwitch: 0 });
reload();
const newImages = ['data:image/png;base64,new-a', 'data:image/png;base64,new-b', 'data:image/png;base64,new-c'];
assert(typeof currentActions.addRotationImages === 'function'
  && currentActions.addRotationImages(newImages) === true, 'multiple selected images can be added with one action');
let gallery = currentStore.getSnapshot().rotation;
assert(gallery.items.length === 4 && gallery.items[0].url === 'data:image/png;base64,existing-wall' && gallery.enabled,
  'the first batch retains the saved background and starts rotation');
const gallerySnapshot = () => JSON.stringify([...storageMap.entries()].sort(([a], [b]) => a.localeCompare(b)));
const beforeExcess = gallerySnapshot();
assert(currentActions.addRotationImages(['data:image/png;base64,extra-a','data:image/png;base64,extra-b','data:image/png;base64,extra-c']) === 'limit'
  && gallerySnapshot() === beforeExcess, 'a batch that exceeds six changes neither the library nor the current background');
assert(currentActions.addRotationImages([newImages[0], 'data:image/png;base64,new-d', 'data:image/png;base64,new-e']) === true
  && currentStore.getSnapshot().rotation.items.length === 6, 'duplicates are ignored when reaching the six-item limit');
const oldGalleryId = gallery.items[0].id;
const replacement = 'data:image/png;base64,replacement';
const beforeReplacement = gallerySnapshot();
windowMock.localStorage.setItem = (key, value) => {
  if (key === WALLPAPER_KEY) throw new DOMException('Storage full','QuotaExceededError');
  return originalSetItem2(key, value);
};
assert(currentActions.replaceRotationImage(oldGalleryId, replacement) === 'saveFailed'
  && gallerySnapshot() === beforeReplacement, 'a failed active-image replacement leaves the old collection and active wallpaper in place');
windowMock.localStorage.setItem = originalSetItem2;
assert(currentActions.replaceRotationImage(oldGalleryId, replacement) === true
  && currentStore.getSnapshot().rotation.items[0].id === oldGalleryId
  && currentStore.getSnapshot().rotation.items[0].url === replacement
  && currentStore.getSnapshot().wallpaper === replacement, 'replacing a pooled image keeps its order and updates it if active');
assert(currentActions.removeRotationItem(currentStore.getSnapshot().rotation.items[5].id) === true, 'an image can be removed to free a gallery slot');
const unpooledWallpaper = 'data:image/png;base64,outside-collection';
currentActions.setWallpaper(unpooledWallpaper);
assert(currentActions.addRotationImages(['data:image/png;base64,fill-last-slot']) === true
  && currentStore.getSnapshot().rotation.items.length === 6
  && currentStore.getSnapshot().wallpaper === unpooledWallpaper, 'a wallpaper outside an existing collection does not consume the final slot');
setRotationRecord({ version: 1, enabled: false, order: 'sequential', timing: 'refresh', items: [], index: 0, lastSwitch: 0 });
reload();
const fullGallery = Array.from({ length: 6 }, (_, i) => `data:image/png;base64,full-gallery-${i}`);
assert(currentActions.addRotationImages(fullGallery) === true
  && currentStore.getSnapshot().rotation.items.every((item, i) => item.url === fullGallery[i])
  && currentStore.getSnapshot().rotation.items.length === 6
  && currentStore.getSnapshot().wallpaper === unpooledWallpaper, 'the first batch can fill all six slots without replacing the current wallpaper');
assert(!uploadTile(drawRotation()), 'a full gallery hides the upload card');
assert(currentActions.removeRotationItem(currentStore.getSnapshot().rotation.items[5].id) === true
  && !!uploadTile(drawRotation()), 'removing a gallery item makes the upload card available again');
assert(!currentActions.exportAppearance && !currentActions.importAppearance && !currentActions.previewAppearanceImport,
  'the appearance backup actions are removed');
let compactRow = mountRow();
const compactExpander = findNode(compactRow, node => node.type?.name === 'Expander' && node.props.label === t('row.configure'));
if (!compactExpander.props.open) compactExpander.props.onClick();
compactRow = mountRow();
const backgroundGroup = findNode(compactRow, node => node.props?.['aria-label'] === t('wallpaper.title') && node.props?.role === 'group');
const galleryEditor = findNode(backgroundGroup, node => node.type?.name === 'WallpaperSection');
const drawGalleryEditor = mountComponent(galleryEditor.type, () => {
  const { wallpaper, video } = currentStore.getSnapshot();
  return { ...galleryEditor.props, url: wallpaper, video };
});
assert(!!findNode(drawGalleryEditor(), node => node.type?.name === 'RotationSection'),
  'the photo library is inside the background editor under its heading');
assert(!drawGalleryEditor().props.children.some(node => node?.type === 'div' && node.props.style?.display === 'flex'),
  'an image gallery without pending edits renders no empty action row below rotation settings');
const galleryStripKey = 'data-liquid-glass-wallpaper-strip';
const galleryLinkRow = drawRotation().props.children.findIndex(node => node?.props?.['data-background-link-row'] === '');
assert(galleryLinkRow >= 0 && drawRotation().props.children[galleryLinkRow - 1]?.props?.[galleryStripKey] === '',
  'the link button is directly below the image strip and before the rotation settings');
const pickedTile = findNode(drawRotation(), node => node.props?.['data-background-tile'] === '');
const cardActions = findNode(pickedTile, node => node.props?.className === 'dsh-background-overlay');
assert(cardActions?.props.children[0]?.props['aria-label'] === t('rotation.replace') + ' 1'
  && cardActions.props.children[1]?.props['aria-label'] === t('rotation.remove') + ' 1'
  && cardActions.props.children[1]?.props.style.color === '#ff6b6b',
  'image cards show replace and red delete inside the centered overlay');
const firstTileId = currentStore.getSnapshot().rotation.items[0].id;
currentActions.selectRotationItem(firstTileId);
assert(!findNode(drawGalleryEditor(), node => node.type === officialUI.Button && node.props.children === t('wallpaper.remove')),
  'the editor does not repeat Remove background as a text button');
const deleteTile = index => findNode(drawRotation(), node => node.type === officialUI.Button && node.props['aria-label'] === t('rotation.remove') + ' ' + index);
const activeWallpaper = currentStore.getSnapshot().wallpaper;
deleteTile(2).props.onClick();
assert(currentStore.getSnapshot().rotation.items.length === 4 && currentStore.getSnapshot().wallpaper === activeWallpaper,
  'deleting a different card frees its slot and keeps the active wallpaper');
const beforeDelete = gallerySnapshot();
windowMock.localStorage.removeItem = key => {
  if (key === WALLPAPER_KEY) throw new DOMException('Storage blocked', 'SecurityError');
  originalRemoveItem(key);
};
deleteTile(1).props.onClick();
windowMock.localStorage.removeItem = originalRemoveItem;
assert(gallerySnapshot() === beforeDelete && currentStore.getSnapshot().wallpaper === activeWallpaper,
  'a failed active-card delete preserves both the gallery and current wallpaper');
deleteTile(1).props.onClick();
assert(currentStore.getSnapshot().wallpaper === null && !currentStore.getSnapshot().rotation.items.some(item => item.id === firstTileId),
  'deleting the active card removes its gallery entry and clears the current background');
drawGalleryEditor.unmount();
const advancedExpander = findAdvanced(compactRow);
const rotationSummary = findNode(drawRotation(), node => node.type === 'summary');
assert(advancedExpander?.props.className && advancedExpander.props.className === rotationSummary?.props.className
  && advancedExpander.props.style.padding === 0, 'advanced settings and background details share the disclosure alignment');
assert([advancedExpander, rotationSummary].every(node => node.props.children[0].type === officialUI.IconChevronRightOutlineRegular
  && node.props.children[0].props.size === 12) && advancedExpander.props.children[1] === t('row.advanced'),
  'expanded and collapsed settings use the same Host chevron and preserve the translated title');
assert(!!findNode(compactRow, node => node.type === officialUI.Button && node.props.children === t('glass.reset')),
  'reset appearance remains a separate button');
if (!advancedExpander.props['aria-expanded']) advancedExpander.props.onClick();
const expandedRow = mountRow();
const advancedPanel = findNode(expandedRow, node => node.props?.id === advancedExpander.props['aria-controls']);
assert(findAdvanced(expandedRow)?.props['aria-expanded'] && advancedPanel?.props.style.paddingInlineStart === '16px',
  'the advanced heading toggles its panel and the controls align with the heading text');
effectCleanups.filter(({ label }) => label === 'liquid-glass: cleanup').at(-1).cleanup();

console.log('\n[27b] Add an image URL to the background gallery');
const beforeLinkGallery = storageMap.get(ROTATION_KEY);
currentActions.setWallpaper(null);
setRotationRecord({ version: 1, enabled: false, order: 'sequential', timing: 'refresh', items: [], index: 0, lastSwitch: 0 });
reload();
const getGallerySpec = () => {
  const wallpaper = findNode(mountRow(), node => node.type?.name === 'WallpaperSection');
  return findNode(mountComponent(wallpaper.type, () => wallpaper.props)(), node => node.type?.name === 'RotationSection');
};
const linkGallerySpec = getGallerySpec();
const drawLinkGallery = mountComponent(linkGallerySpec.type, () => {
  const { rotation, wallpaper, video } = currentStore.getSnapshot();
  return { ...linkGallerySpec.props, rotation, wallpaper, video };
});
const linkToggle = tree => findNode(tree, node => node.type === officialUI.Button && node.props['aria-label'] === t('wallpaper.link'));
const linkForm = tree => findNode(tree, node => node.type === 'form' && node.props['data-background-link-form'] === '');
const capacityRow = tree => findNode(tree, node => node.props?.['data-background-link-row'] === '');
const capacityStatus = tree => findNode(capacityRow(tree), node => node.props?.role === 'status');
const emptyLinkGallery = drawLinkGallery();
assert(capacityRow(emptyLinkGallery)?.props.children[0] === capacityStatus(emptyLinkGallery)
  && capacityRow(emptyLinkGallery)?.props.children[1] === linkToggle(emptyLinkGallery),
  'the count appears before the link action directly under the gallery');
const [addedText, countText, upperLimit, remainingText] = capacityStatus(emptyLinkGallery).props.children;
assert(addedText.trim() === t('rotation.added') && countText.props.children === 0
  && upperLimit === '/6 · ' && remainingText === t('rotation.remaining').replace('{count}', 6),
  'the empty gallery reports zero added, its maximum, and all remaining slots');
assert(countText.props.style.color === 'var(--dsw-alias-label-primary)'
  && capacityStatus(emptyLinkGallery).props.style.color === 'var(--dsw-alias-label-secondary)',
  'the used count and capacity details use separate host text colors');
assert(!!linkToggle(drawLinkGallery()) && !linkForm(drawLinkGallery()), 'the link entry is available with its form initially collapsed');
if (linkToggle(drawLinkGallery())) {
  const firstLink = 'https://example.com/background-one.png';
  const secondLink = 'https://example.com/background-two.png';
  const changeLink = value => findNode(linkForm(drawLinkGallery()), node => node.type === officialUI.Input).props.onChange({ target: { value } });
  const submitLink = () => linkForm(drawLinkGallery()).props.onSubmit({ preventDefault() {} });
  const linkInputValue = () => findNode(linkForm(drawLinkGallery()), node => node.type === officialUI.Input)?.props.value;
  const linkAlert = text => !!findNode(linkForm(drawLinkGallery()), node => node.props?.role === 'alert' && node.props.children === t(text));

  linkToggle(drawLinkGallery()).props.onClick();
  const openLinkForm = linkForm(drawLinkGallery());
  const submitButton = findNode(openLinkForm, node => node.type === officialUI.Button && node.props.type === 'submit');
  assert(!!submitButton, 'the Add button and Enter use the same form submit event');
  const linkField = findNode(openLinkForm, node => node.type === officialUI.Input);
  const inputSlot = findNode(openLinkForm, node => node.props?.children === linkField);
  assert(inputSlot.props.style.gridTemplateColumns === 'minmax(0, 1fr)' && inputSlot.props.style.flex === 1
    && linkField.props.style.width === '100%' && submitButton.props.style.flexShrink === 0,
    'the URL field fills the flexible space without shrinking the Add button');
  changeLink('https://');
  submitLink();
  assert(linkAlert('wallpaper.invalidUrl') && linkInputValue() === 'https://', 'invalid URLs keep the input and show an error without adding an item');
  changeLink(firstLink);
  submitLink();
  finishImage(false);
  assert(linkAlert('wallpaper.badUrl') && linkInputValue() === firstLink && currentStore.getSnapshot().rotation.items.length === 0,
    'an image load error leaves the gallery and input intact');
  windowMock.localStorage.setItem = (key, value) => {
    if (key === WALLPAPER_KEY) throw new DOMException('Storage full', 'QuotaExceededError');
    originalSetItem2(key, value);
  };
  submitLink();
  finishImage();
  windowMock.localStorage.setItem = originalSetItem2;
  assert(linkAlert('rotation.saveFailed') && linkInputValue() === firstLink
    && currentStore.getSnapshot().rotation.items.length === 0 && !currentStore.getSnapshot().wallpaper,
    'a failed initial save keeps the link input and rolls back both gallery and background');
  submitLink();
  finishImage();
  assert(currentStore.getSnapshot().rotation.items[0]?.url === firstLink && currentStore.getSnapshot().wallpaper === firstLink
    && !linkForm(drawLinkGallery()), 'the first loaded URL is added and applied when there is no current background');

  linkToggle(drawLinkGallery()).props.onClick();
  changeLink(firstLink);
  submitLink();
  assert(linkAlert('rotation.duplicate') && linkInputValue() === firstLink && currentStore.getSnapshot().rotation.items.length === 1,
    'duplicate links keep the form open and do not use another slot');
  changeLink(secondLink);
  submitLink();
  finishImage();
  assert(currentStore.getSnapshot().rotation.items.at(-1)?.url === secondLink && currentStore.getSnapshot().wallpaper === firstLink,
    'a later link is appended without applying it');
  findNode(drawLinkGallery(), node => node.type === officialUI.Button && node.props['aria-label'] === `${t('rotation.select')} 2`).props.onClick();
  assert(currentStore.getSnapshot().wallpaper === secondLink, 'a link card can be selected as the current wallpaper');
  assert(currentActions.addRotationImages(Array.from({ length: 4 }, (_, i) => `data:image/png;base64,capacity-${i}`)) === true,
    'uploads and links share one gallery');
  assert(currentActions.addRotationImages(['https://example.com/extra.png'], { source: 'link' }) === 'limit',
    'the shared save action enforces the limit even if a slot fills while a link is loading');
  assert(linkToggle(drawLinkGallery())?.props.disabled && !uploadTile(drawLinkGallery()) && !linkForm(drawLinkGallery()),
    'the link entry stays visible but disabled at capacity and the upload tile is hidden');
  assert(capacityStatus(drawLinkGallery()).props.children.at(-1) === t('rotation.capacityFull'),
    'the capacity status explains why the visible link entry is unavailable');
  const deleteLast = findNode(drawLinkGallery(), node => node.type === officialUI.Button && node.props['aria-label'] === `${t('rotation.remove')} 6`);
  deleteLast.props.onClick();
  assert(linkToggle(drawLinkGallery())?.props.disabled === false && !!uploadTile(drawLinkGallery()), 'removing an item restores both add entry points');
  assert(capacityStatus(drawLinkGallery()).props.children.at(-1) === t('rotation.remaining').replace('{count}', 1),
    'the capacity status immediately reflects the remaining slot after deletion');
}
drawLinkGallery.unmount();
effectCleanups.filter(({ label }) => label === 'liquid-glass: cleanup').at(-1).cleanup();
storageMap.set(ROTATION_KEY, beforeLinkGallery);

console.log('\n[28] Independent glass and native appearance');
reload();
currentActions.setGlass(true);
currentActions.setWallpaper('data:image/png;base64,cHJpdmF0ZQ==');
currentActions.setPreset('frost');
const glassWallpaper = storageMap.get(WALLPAPER_KEY);
assert(currentActions.setGlassSurfaces(false) && liveLayers.size === 1
  && Object.keys(liveLayers.get('dsh-liquid-glass:wallpaper-canvas') ?? {}).join() === '--dsw-alias-bg-base'
  && bodyChildren.some(node => node.style.backgroundImage?.includes(glassWallpaper)),
  'wallpaper-only mode opens the base canvas and leaves native material tokens alone');
reload();
assert(currentStore.getSnapshot().glassSurfaces === false && liveLayers.has('dsh-liquid-glass:wallpaper-canvas'),
  'the separate glass switch persists across restart');
currentActions.setWallpaper(null);
assert(liveLayers.size === 0, 'removing the wallpaper clears the canvas override when glass is off');
currentActions.setWallpaper(glassWallpaper);
assert(liveLayers.has('dsh-liquid-glass:wallpaper-canvas'), 'changing the wallpaper reapplies the wallpaper canvas with glass off');
assert(currentActions.setGlassSurfaces(true) && liveLayers.size === 2 && storageMap.get(WALLPAPER_KEY) === glassWallpaper,
  'turning glass back on reapplies the saved appearance without replacing wallpaper');

currentActions.setFollowSystemTransparency(false);
const failedResetSnapshot = gallerySnapshot();
currentActions.previewBackground({ kind: 'image', url: 'data:image/png;base64,draft' });
assert(currentActions.restoreNativeAppearance().error && failedResetSnapshot === gallerySnapshot(),
  'restoring native is blocked while a background draft is being edited');
currentActions.previewBackground(null);
const originalRemoveItemForReset = windowMock.localStorage.removeItem;
windowMock.localStorage.removeItem = key => {
  if (key === WALLPAPER_KEY) throw new DOMException('Storage denied', 'SecurityError');
  originalRemoveItemForReset(key);
};
const resetFailure = currentActions.restoreNativeAppearance();
windowMock.localStorage.removeItem = originalRemoveItemForReset;
assert(resetFailure.error && JSON.stringify(failedResetSnapshot) === JSON.stringify(gallerySnapshot())
  && !currentStore.getSnapshot().options.followSystemTransparency && currentStore.getSnapshot().on && liveLayers.size === 2,
  'native reset rolls back fully if settings cannot be saved');

const restoreRow = mountComponent(ctxCalls.slotRegister.at(-1).component, () => ({
  t, useStore: select => select(currentStore.getSnapshot()), ...currentActions,
}));
findNode(restoreRow(), node => node.type?.name === 'Expander' && node.props.label === t('row.configure')).props.onClick();
const restoreButton = () => findNode(restoreRow(), node => node.type === officialUI.Button && node.props.children === t('glass.restoreNative'));
const restoreModal = () => findNode(restoreRow(), node => node.type === officialUI.Modal && node.props.title === t('glass.restoreTitle'));
restoreButton().props.onClick();
assert(restoreModal().props.open && currentStore.getSnapshot().on, 'native reset asks for confirmation before changing settings');
restoreModal().props.onClose();
assert(JSON.stringify(failedResetSnapshot) === JSON.stringify(gallerySnapshot()), 'cancelling native reset preserves the current appearance');
restoreButton().props.onClick();
restoreModal().props.footer.find(node => node.props.children === t('glass.restoreConfirm')).props.onClick();
assert(!restoreModal().props.open && !currentStore.getSnapshot().on && liveLayers.size === 0
  && currentStore.getSnapshot().options.followSystemTransparency && !storageMap.has(followKey)
  && storageMap.get(WALLPAPER_KEY) === undefined && !bodyChildren.some(node => node.style.backgroundImage?.includes(glassWallpaper)),
  'confirming native reset removes glass and wallpaper from the host and clears the active selection');
assert(currentStore.getSnapshot().rotation.enabled === false && currentStore.getSnapshot().rotation.items.length > 0,
  'restoring native settings disables rotation without deleting the saved wallpaper library');
restoreRow.unmount();
effectCleanups.filter(({ label }) => label === 'liquid-glass: cleanup').at(-1).cleanup();

console.log('\n[29] Independent wallpaper opacity and glass blur');
reload();
currentActions.setGlass(true);
currentActions.setPreset('regular');
currentActions.setWallpaper('https://example.com/wallpaper.jpg');
currentActions.setOption('autoDim', false);
currentActions.setOption('dim', 40);
const backdropFilter = () => liveLayers.get('dsh-liquid-glass:material')?.['--dsw-menu-backdrop-filter']?.light;
const startingBlur = backdropFilter();
assert(currentStore.getSnapshot().options.wallpaperOpacity === 100,
  'legacy options keep full wallpaper opacity by default');
assert(currentActions.setOption('wallpaperOpacity', 30) && Number(wallpaperLayer().style.opacity) === 0.3
  && dimLayer().style.backgroundColor === 'rgba(0, 0, 0, 0.12)' && backdropFilter() === startingBlur,
  'wallpaper opacity scales wallpaper and its dim layer without changing glass blur');
const beforeGlassFilter = wallpaperLayer().style.filter;
assert(currentActions.setOption('glassBlur', 19) && backdropFilter().startsWith('blur(19px)')
  && Number(wallpaperLayer().style.opacity) === 0.3 && wallpaperLayer().style.filter === beforeGlassFilter,
  'custom glass blur changes the existing material filter without changing wallpaper opacity or detail');
reload();
assert(backdropFilter().startsWith('blur(19px)') && Number(wallpaperLayer().style.opacity) === 0.3,
  'independent opacity and blur values persist after reopening');
currentActions.setPreset('clear');
assert(backdropFilter().startsWith('blur(6px)') && Number(wallpaperLayer().style.opacity) === 0.3,
  'selecting a material preset restores its blur while keeping wallpaper opacity');
await currentActions.setVideo(videoFile);
await flushVideo();
assert(Number(currentVideo().style.opacity) === 0.3, 'the wallpaper opacity also applies to videos');
effectCleanups.filter(({ label }) => label === 'liquid-glass: cleanup').at(-1).cleanup();

console.log('\n[30] Adjustable reading protection and contrast');
reload();
currentActions.setGlass(true);
currentActions.setGlassSurfaces(true);
currentActions.setWallpaper(null);
currentActions.resetAppearance();
await currentActions.setVideo(videoFile);
await flushVideo();
assert(dimLayer().style.backgroundColor === 'rgba(0, 0, 0, 0.35)',
  'the previous 35% reading protection behavior is the default');
currentActions.setOption('readingDim', 60);
currentActions.setOption('vignette', 50);
assert(dimLayer().style.backgroundColor === 'rgba(0, 0, 0, 0.6)' && /radial-gradient.*0.5/.test(dimLayer().style.backgroundImage),
  'the two reading controls adjust the minimum video dim and the wallpaper vignette');
reload();
await flushVideo();
assert(dimLayer().style.backgroundColor === 'rgba(0, 0, 0, 0.6)' && /radial-gradient.*0.5/.test(dimLayer().style.backgroundImage),
  'reading protection strength is saved across reload');
currentActions.setOption('autoDim', false);
assert(dimLayer().style.backgroundColor === 'rgba(0, 0, 0, 0)' && dimLayer().style.backgroundImage === 'none',
  'disabling reading protection removes its wallpaper dim and vignette');
currentActions.setOption('readingDim', 200);
currentActions.setOption('vignette', -1);
assert(currentStore.getSnapshot().options.readingDim === 100 && currentStore.getSnapshot().options.vignette === 0,
  'reading protection strengths are restricted to 0–100%');
currentActions.setOption('autoDim', true);
const firstContrast = currentActions.readContentContrast();
assert(firstContrast === null, 'contrast is unavailable without a readable host text token');
windowMock.getComputedStyle = () => ({ getPropertyValue: () => 'rgb(0, 0, 0)' });
const contentRatio = currentActions.readContentContrast();
assert(contentRatio > 18 && contentRatio < 19, 'the contrast estimate uses WCAG luminance and the worst background bound');
windowMock.getComputedStyle = () => ({ getPropertyValue: () => 'rgba(0, 0, 0, 0.5)' });
assert(currentActions.readContentContrast() === null, 'a translucent text token does not report an opaque contrast estimate');
delete windowMock.getComputedStyle;
effectCleanups.filter(({ label }) => label === 'liquid-glass: cleanup').at(-1).cleanup();

console.log('\n[31] Preset trial, apply, and undo');
reload();
storageMap.delete(PROFILE_KEY);
activeScheme = 'light';
reload();
currentActions.setGlass(true);
currentActions.setGlassSurfaces(true);
currentActions.setPreset('regular');
const beforeTrial = gallerySnapshot();
assert(currentActions.previewPreset('clear') && baseAlpha() === 0.35 && gallerySnapshot() === beforeTrial,
  'a trial updates the rendered preset without writing preferences');
assert(currentActions.cancelPresetPreview() && baseAlpha() === 0.62 && gallerySnapshot() === beforeTrial,
  'cancel restores the saved appearance without touching storage');
currentActions.previewPreset('frost');
const originalWritePreset = windowMock.localStorage.setItem;
windowMock.localStorage.setItem = (key, value) => {
  if (key === OPTIONS_KEY) throw new Error('Quota');
  return originalWritePreset(key, value);
};
assert(!currentActions.applyPresetPreview() && gallerySnapshot() === beforeTrial && baseAlpha() === 0.62,
  'a failed apply rolls back the entire preset and ends the trial');
windowMock.localStorage.setItem = originalWritePreset;
currentActions.previewPreset('clear');
const originalOverridePreset = ctxMock.theme.overrideTokens;
ctxMock.theme.overrideTokens = (...args) => {
  ctxMock.theme.overrideTokens = originalOverridePreset;
  throw new Error('Host rejected the theme update');
};
assert(!currentActions.applyPresetPreview() && gallerySnapshot() === beforeTrial && baseAlpha() === 0.62,
  'a host theme error also rolls back the saved and rendered appearance');
assert(currentActions.previewPreset('frost') && currentActions.applyPresetPreview() && baseAlpha() === 0.78
  && JSON.parse(storageMap.get(OPTIONS_KEY)).preset === 'frost', 'applying the trial persists the appearance');
assert(currentActions.undoPreset() && gallerySnapshot() === beforeTrial && baseAlpha() === 0.62,
  'one-click undo restores the exact settings that preceded apply');
currentActions.setSeparateAppearance(true);
activeScheme = 'dark'; emitThemeChange();
const oldProfilesForTrial = storageMap.get(PROFILE_KEY);
assert(currentActions.previewPreset('clear') && currentActions.applyPresetPreview()
  && JSON.parse(storageMap.get(PROFILE_KEY)).dark.options.preset === 'clear'
  && JSON.parse(storageMap.get(PROFILE_KEY)).light.options.preset === 'regular',
  'applying a preset to a separate scheme leaves the other scheme alone');
assert(currentActions.undoPreset() && storageMap.get(PROFILE_KEY) === oldProfilesForTrial,
  'undo restores the original profile record');
currentActions.previewPreset('frost');
activeScheme = 'light'; emitThemeChange();
assert(!currentStore.getSnapshot().presetUi.trial && baseAlpha() === 0.62,
  'changing scheme cancels a trial instead of applying it to a different scheme');
effectCleanups.filter(({ label }) => label === 'liquid-glass: cleanup').at(-1).cleanup();

console.log('\n[32] Recent wallpapers and composition');
reload();
storageMap.delete(PROFILE_KEY);
activeScheme = 'light';
reload();
currentActions.setGlass(true);
currentActions.setGlassSurfaces(true);
currentActions.resetAppearance();
const recentImage = index => 'https://example.com/recent-' + index + '.jpg';
currentActions.setWallpaper(recentImage(0));
const beforeComposition = gallerySnapshot();
assert(currentActions.previewWallpaperComposition({ panX: 70, panY: 35, zoom: 150 })
  && wallpaperLayer().style.backgroundPosition === '70% 35%' && wallpaperLayer().style.transform === 'scale(1.5)'
  && gallerySnapshot() === beforeComposition, 'position and zoom preview without changing saved settings');
assert(currentActions.cancelWallpaperComposition() && wallpaperLayer().style.backgroundPosition === 'center center'
  && gallerySnapshot() === beforeComposition, 'cancelling discards the composition draft');
assert(currentActions.previewWallpaperComposition({ panX: 80, panY: 40, zoom: 180 })
  && currentActions.saveWallpaperComposition(), 'saving applies the draft composition');
reload();
const waitRecent = async label => {
  for (let i = 0; i < 700; i++) {
    if (label(currentStore.getSnapshot().recentWallpapers)) return true;
    await new Promise(resolve => setImmediate(resolve));
  }
  return false;
};
assert(wallpaperLayer().style.transform === 'scale(1.8)' && wallpaperLayer().style.backgroundPosition === '80% 40%',
  'position and zoom are restored after reopening');
for (let i = 1; i <= 12; i++) currentActions.setWallpaper(recentImage(i));
assert(await waitRecent(items => items?.length === 12 && items[0].url === recentImage(12)) &&
  currentStore.getSnapshot().recentWallpapers.every(item => item.url !== recentImage(0)),
  'the history retains the most recent twelve distinct saved images');
currentActions.setWallpaper(recentImage(13));
currentActions.setOption('position', 'left center');
assert(await waitRecent(items => items?.[0]?.url === recentImage(13)), 'new history entries are visible after persisting');
const oldRecentItem = currentStore.getSnapshot().recentWallpapers.find(item => item.url === recentImage(12));
assert(currentActions.restoreRecentWallpaper(oldRecentItem.id) && storageMap.get(WALLPAPER_KEY) === recentImage(12)
  && wallpaperLayer().style.transform === 'scale(1.8)' && wallpaperLayer().style.backgroundPosition === '80% 40%',
  'restoring a recent wallpaper applies its previously saved composition');
assert(await waitRecent(items => items?.[0]?.id === oldRecentItem.id), 'restoring a recent wallpaper moves it to the front');
assert(await currentActions.removeRecentWallpaper(oldRecentItem.id)
  && currentStore.getSnapshot().recentWallpapers.every(item => item.id !== oldRecentItem.id)
  && storageMap.get(WALLPAPER_KEY) === recentImage(12), 'removing a history entry keeps the active wallpaper');
effectCleanups.filter(({ label }) => label === 'liquid-glass: cleanup').at(-1).cleanup();

console.log('\n[33] Diagnostics and opaque accessibility fallback');
reload();
currentActions.setGlass(true);
currentActions.setGlassSurfaces(true);
currentActions.setWallpaper('https://example.com/private-wallpaper.jpg?token=diagnostic-test-secret');
const report = currentActions.getDiagnostics();
assert(report.schemaVersion === 2 && report.client.platform === 'web' && !report.validation
  && report.hooks.settingsMounted && report.hooks.themeTokensApplied && report.background.kind === 'image',
  'diagnostics report the current client and live hooks, without a hard-coded release or validation date');
assert(!JSON.stringify(report).includes('example.com') && !JSON.stringify(report).includes('diagnostic-test-secret'),
  'diagnostics include status but exclude wallpaper links and credentials');
assert(findNode(renderRow(), node => node.type?.name === 'DiagnosticsPanel'), 'advanced settings include a local diagnostics report');
const legacyTransparencySnapshot = gallerySnapshot();
reducedTransparency.change(true);
const highAccessibility = currentActions.getDiagnostics();
assert(baseAlpha() === 1 && !dimLayer() && material()['--dsw-menu-backdrop-filter'].light === 'none'
  && highAccessibility.accessibility.reducedTransparency && !highAccessibility.background.rendered
  && gallerySnapshot() === legacyTransparencySnapshot, 'reduced transparency hides media and glass while preserving saved preferences');
reducedTransparency.change(false);
assert(wallpaperLayer() && currentActions.getDiagnostics().background.rendered && gallerySnapshot() === legacyTransparencySnapshot,
  'removing the accessibility preference restores the saved background');
effectCleanups.filter(({ label }) => label === 'liquid-glass: cleanup').at(-1).cleanup();

console.log('\n[34] Desktop fullscreen, windowed appearance, and cleanup');
{
  const root = documentMock.documentElement = {
    dataset: { platform: 'darwin' },
    hasAttribute: name => name === 'data-fullscreen' && 'fullscreen' in root.dataset,
  };
  const observers = new Set();
  windowMock.MutationObserver = class {
    constructor(callback) { this.callback = callback; }
    observe(target, config) { this.target = target; this.config = config; observers.add(this); }
    disconnect() { observers.delete(this); }
  };
  let platformReads = 0;
  officialUI.isDarwinDesktop = () => { platformReads++; return root.dataset.platform === 'darwin'; };
  const toggleFullscreen = value => {
    if (value === null) delete root.dataset.fullscreen;
    else root.dataset.fullscreen = value;
    for (const observer of observers) observer.callback();
  };
  const tokens = () => liveLayers.get('dsh-liquid-glass:glass');
  const sidebar = '--dsw-specific-sidebar-fill';
  const cleanup = () => effectCleanups.filter(({ label }) => label === 'liquid-glass: cleanup').at(-1).cleanup();
  publishThemeEvents = true;
  reload();
  const [observer] = observers;
  assert(observers.size === 1 && observer.target === root && !observer.config.subtree
    && observer.config.attributeFilter.join() === 'data-platform,data-fullscreen',
    'only the two Desktop preload attributes are observed on the root');
  assert(platformReads && currentActions.getDiagnostics().client.system === 'macOS' && tokens()[sidebar],
    'windowed macOS uses the Host platform helper and the chosen sidebar transparency');
  const overlay = liveLayers.get('dsh-liquid-glass:material');
  const media = wallpaperLayer();
  const original = tokens();
  const before = ctxCalls.overrideTokens.length;
  const saved = JSON.stringify([...storageMap]);
  toggleFullscreen('true');
  assert(!Object.hasOwn(tokens(), sidebar) && Object.keys(tokens()).length === Object.keys(original).length - 1
    && Object.entries(tokens()).every(([key, value]) => original[key] === value),
    'entering macOS fullscreen yields only the sidebar fill to the native Host');
  toggleFullscreen('');
  assert(ctxCalls.overrideTokens.length === before + 1 && liveLayers.get('dsh-liquid-glass:material') === overlay
    && wallpaperLayer() === media && JSON.stringify([...storageMap]) === saved,
    'duplicate fullscreen notifications do not republish themes, restart wallpaper or change preferences');
  const desktop = currentActions.getDiagnostics().client;
  assert(desktop.platform === 'desktop' && desktop.fullscreen && desktop.system === 'macOS',
    'diagnostics identify fullscreen independently of the web manifest platform');
  const panel = findNode(renderRow(), node => node.type?.name === 'DiagnosticsPanel');
  for (const [lang, label] of [['zh', '桌面端 · macOS · 全屏'], ['en', 'Desktop · macOS · Full screen']]) {
    const readPanel = mountComponent(panel.type, () => ({ ...panel.props, t: key => dictionaries[lang][key] }));
    assert(findNode(readPanel(), node => node.type === 'dd' && node.props.children === label),
      `diagnostics display the active Desktop window in ${lang}`);
    readPanel.unmount();
  }
  currentActions.setAlpha(60);
  activeScheme = 'dark';
  emitThemeChange();
  assert(!Object.hasOwn(tokens(), sidebar) && mountRow().props['data-liquid-glass-settings'] === 'dark',
    'scheme and opacity changes keep the fullscreen sidebar native and use local dark preview styling');
  toggleFullscreen(null);
  assert(tokens()[sidebar].dark === tokens()['--dsw-alias-bg-base'].dark && tokens()[sidebar].dark.endsWith(', 0.4)'),
    'leaving fullscreen restores the latest opacity and tint');
  toggleFullscreen('');
  reload();
  assert(observers.size === 1 && !observers.has(observer) && !Object.hasOwn(tokens(), sidebar),
    'reloading in fullscreen preserves the native sidebar and replaces the old observer');
  currentActions.setGlassSurfaces(false);
  toggleFullscreen(null);
  assert(!tokens() && liveLayers.has('dsh-liquid-glass:wallpaper-canvas'),
    'a fullscreen change while only wallpaper is enabled preserves just the canvas override');
  currentActions.setGlass(false);
  toggleFullscreen('true');
  assert(liveLayers.size === 0, 'fullscreen cannot re-enable disabled effects');
  currentActions.setGlassSurfaces(true);
  currentActions.setGlass(true);
  assert(!Object.hasOwn(tokens(), sidebar), 'enabling the plugin while fullscreen leaves native opacity alone');
  for (const platform of ['win32', 'linux', undefined]) {
    if (platform) root.dataset.platform = platform;
    else delete root.dataset.platform;
    toggleFullscreen('true');
    assert(tokens()[sidebar] && currentActions.getDiagnostics().client.platform === (platform ? 'desktop' : 'web'),
      `${platform ?? 'browser'} retains the selected sidebar material`);
  }
  delete officialUI.isDarwinDesktop;
  root.dataset.platform = 'darwin';
  toggleFullscreen('');
  assert(!Object.hasOwn(tokens(), sidebar), 'older UI packages fall back to the Desktop preload marker');
  const [last] = observers;
  cleanup();
  delete root.dataset.fullscreen;
  last.callback();
  assert(observers.size === 0 && liveLayers.size === 0 && headChildren.length === 0, 'unload disconnects observers and ignores late callbacks');
}

console.log('\n[35] Host script isolation and shell remount');
{
  ctxMock.get = name => name === 'modules' && {
    // During a live update, the loader can expose older records as well.
    activeRecords: () => [
      { exports: {}, isolation: { script: false } },
      { exports: factoryResult, isolation: { script: true, style: true } },
    ],
  };
  const root = { dataset: { platform: 'darwin', fullscreen: '' }, hasAttribute: () => 'fullscreen' in root.dataset };
  const nodes = new Set();
  const listenerTypes = new Set();
  let watch;
  const owner = {
    documentElement: root,
    defaultView: {
      location: windowMock.location,
      matchMedia: mediaQuery,
      MutationObserver: class {
        constructor(callback) { this.callback = callback; }
        observe(target) { if (target === root) watch = this; }
        disconnect() { watch = null; }
      },
      addEventListener: type => listenerTypes.add(type),
      removeEventListener: type => listenerTypes.delete(type),
    },
    addEventListener: type => listenerTypes.add(type),
    removeEventListener: type => listenerTypes.delete(type),
    createElement(tag) {
      const node = makeElement(tag);
      node.remove = () => nodes.delete(node);
      return node;
    },
    body: { contains: node => nodes.has(node), prepend: node => nodes.add(node) },
  };
  const originalCount = ctxCalls.slotRegister.length;
  reload();
  const anchor = ctxCalls.slotRegister.slice(originalCount).find(row => row.meta.name === 'shell.overlay')?.component({});
  assert(anchor?.props.hidden && !visibilityListeners.size && liveLayers.size === 0 && !wallpaperLayer(),
    'isolated boot waits for the official shell overlay without decorating the script document');
  const bind = anchor.props.ref;
  bind({ ownerDocument: owner });
  assert(watch && listenerTypes.has('visibilitychange') && !visibilityListeners.size && !wallpaperLayer()
    && [...nodes].some(node => node.style.backgroundImage) && currentActions.getDiagnostics().client.fullscreen,
    'wallpaper, visibility and native fullscreen follow the rendered document');
  const fill = () => liveLayers.get('dsh-liquid-glass:glass')?.['--dsw-specific-sidebar-fill'];
  assert(!fill(), 'isolated activation yields a fullscreen sidebar from the first paint');
  delete root.dataset.fullscreen;
  watch.callback();
  assert(fill(), 'returning to a window restores the sidebar in the rendered document');
  const isolatedEditor = mountComponent(section.type, () => ({
    t, url: currentStore.getSnapshot().wallpaper, video: currentStore.getSnapshot().video,
    previewBackground: currentActions.previewBackground,
  }));
  const isolatedTree = isolatedEditor();
  isolatedTree.props.ref.current = { ownerDocument: owner };
  findNode(isolatedTree, node => node.props?.['aria-label'] === t('wallpaper.remove')).props.onClick();
  isolatedEditor();
  assert(listenerTypes.has('beforeunload') && listenerTypes.has('keydown') && listenerTypes.has('click')
    && !eventListeners.get('beforeunload')?.size, 'unsaved changes guard the visible settings window');
  isolatedEditor.unmount();
  bind(null);
  assert(!watch && !nodes.size && !listenerTypes.size && !liveLayers.size,
    'unmount removes wallpaper, Host tokens and document listeners');
  bind({ ownerDocument: owner });
  assert(watch && nodes.size && liveLayers.size === 2, 'the replacement overlay reattaches the visible effects');
  effectCleanups.filter(({ label }) => label === 'liquid-glass: cleanup').at(-1).cleanup();
  bind({ ownerDocument: owner });
  assert(!watch && !nodes.size && !listenerTypes.size && !liveLayers.size, 'a late ref after plugin unload cannot resurrect effects');
  delete ctxMock.get;
}

console.log(failures === 0 ? '\n🎉 ALL CHECKS PASSED\n' : `\n💥 ${failures} CHECK(S) FAILED\n`);
process.exit(failures === 0 ? 0 : 1);
