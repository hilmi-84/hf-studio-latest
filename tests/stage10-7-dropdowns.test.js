import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { createEventBus } from '../apps/web/public/js/core/eventBus.js';
import {
  computeFloatingPosition,
  initDropdowns,
  initCustomSelects,
  syncCustomSelect,
} from '../apps/web/public/js/components/dropdown.js';
import {
  TestHttpClient,
  bootstrapAdminClient,
  withIsolatedServer,
} from './helpers/testServer.js';

async function provisionStandardUser(adminClient, baseUrl, { username, email, displayName, password }) {
  await adminClient.getHtml('/admin/users/create');
  const createRes = await adminClient.postForm('/admin/users/create', {
    username,
    email,
    displayName,
    role: 'user',
    temporaryPassword: `Init-${password}`,
  });
  assert.equal(createRes.status, 201);

  const client = new TestHttpClient(baseUrl);
  await client.refreshCsrf('/login');
  const loginRes = await client.postForm('/login', {
    identifier: username,
    password: `Init-${password}`,
  });
  assert.equal(loginRes.status, 302);
  await client.getHtml('/files/settings');
  const pwRes = await client.postForm('/files/settings/password', {
    currentPassword: `Init-${password}`,
    newPassword: password,
    confirmPassword: password,
  });
  assert.equal(pwRes.status, 200);
  return client;
}

function createSyntheticDomEnv() {
  const prevDoc = globalThis.document;
  const prevWin = globalThis.window;
  const prevEvent = globalThis.Event;
  const docListeners = new Map();
  const winListeners = new Map();

  function addToMap(map, type, fn, capture = false) {
    if (!map.has(type)) map.set(type, []);
    map.get(type).push({ fn, capture: Boolean(capture) });
  }

  function removeFromMap(map, type, fn, capture = false) {
    if (!map.has(type)) return;
    map.set(
      type,
      map.get(type).filter((entry) => entry.fn !== fn || entry.capture !== Boolean(capture)),
    );
  }

  function makeClassList(el) {
    const set = new Set();
    return {
      _set: set,
      add(...names) {
        for (const n of names) {
          if (n) set.add(n);
        }
        el._className = Array.from(set).join(' ');
      },
      remove(...names) {
        for (const n of names) set.delete(n);
        el._className = Array.from(set).join(' ');
      },
      toggle(name, force) {
        const next = force !== undefined ? Boolean(force) : !set.has(name);
        if (next) set.add(name);
        else set.delete(name);
        el._className = Array.from(set).join(' ');
        return next;
      },
      contains(name) {
        return set.has(name);
      },
    };
  }

  function createEl(tag, initialClass = '') {
    const listeners = new Map();
    const attrs = new Map();
    const children = [];
    const el = {
      tagName: tag.toUpperCase(),
      id: '',
      type: tag === 'button' ? 'button' : '',
      name: '',
      value: '',
      disabled: false,
      hidden: false,
      tabIndex: 0,
      textContent: '',
      form: null,
      parentNode: null,
      dataset: {},
      style: {},
      children,
      options: [],
      _rect: { left: 100, top: 80, right: 260, bottom: 112, width: 160, height: 32 },
      _clicked: 0,
      _eventsDispatched: [],
      _className: '',
      classList: null,
      get className() {
        return this._className;
      },
      set className(val) {
        const next = String(val || '');
        this._className = next;
        if (this.classList?._set) {
          this.classList._set.clear();
          for (const cls of next.split(/\s+/).filter(Boolean)) {
            this.classList._set.add(cls);
          }
        }
      },
      getAttribute(k) {
        if (k === 'id') return this.id || null;
        if (k === 'for') return attrs.get('for') ?? null;
        return attrs.get(k) ?? null;
      },
      setAttribute(k, v) {
        if (k === 'id') this.id = String(v);
        if (k === 'class') {
          this.classList._set.clear();
          for (const cls of String(v).split(/\s+/).filter(Boolean)) {
            this.classList._set.add(cls);
          }
          this.className = Array.from(this.classList._set).join(' ');
          return;
        }
        attrs.set(k, String(v));
      },
      removeAttribute(k) {
        attrs.delete(k);
      },
      getBoundingClientRect() {
        return { ...this._rect };
      },
      appendChild(child) {
        if (child.parentNode && child.parentNode !== this) {
          const prevIdx = child.parentNode.children.indexOf(child);
          if (prevIdx >= 0) child.parentNode.children.splice(prevIdx, 1);
        }
        child.parentNode = this;
        children.push(child);
        if (this.tagName === 'SELECT' && child.tagName === 'OPTION') {
          this.options.push(child);
        }
        return child;
      },
      insertBefore(newChild, refChild) {
        if (newChild.parentNode) {
          const prevIdx = newChild.parentNode.children.indexOf(newChild);
          if (prevIdx >= 0) newChild.parentNode.children.splice(prevIdx, 1);
        }
        const idx = children.indexOf(refChild);
        newChild.parentNode = this;
        if (idx >= 0) children.splice(idx, 0, newChild);
        else children.push(newChild);
        return newChild;
      },
      removeChild(child) {
        const idx = children.indexOf(child);
        if (idx >= 0) children.splice(idx, 1);
        child.parentNode = null;
        return child;
      },
      replaceChildren(...items) {
        children.length = 0;
        for (const item of items) this.appendChild(item);
      },
      contains(node) {
        if (node === this) return true;
        return children.some((child) => child.contains(node));
      },
      addEventListener(type, fn, opts) {
        const capture = typeof opts === 'boolean' ? opts : Boolean(opts?.capture);
        addToMap(listeners, type, fn, capture);
      },
      removeEventListener(type, fn, opts) {
        const capture = typeof opts === 'boolean' ? opts : Boolean(opts?.capture);
        removeFromMap(listeners, type, fn, capture);
      },
      _listenerCount(type) {
        return (listeners.get(type) || []).length;
      },
      dispatchEvent(ev) {
        const event = {
          target: this,
          currentTarget: this,
          detail: ev.detail ?? 1,
          key: ev.key || '',
          bubbles: Boolean(ev.bubbles),
          defaultPrevented: false,
          propagationStopped: false,
          preventDefault() {
            this.defaultPrevented = true;
          },
          stopPropagation() {
            this.propagationStopped = true;
          },
          ...ev,
        };
        this._eventsDispatched.push(event.type);
        const invoke = (target) => {
          event.currentTarget = target;
          const map = target === globalThis.document ? docListeners : (listenersFor(target));
          for (const entry of [...(map.get(event.type) || [])]) {
            entry.fn(event);
          }
        };
        const listenersFor = (node) => node._listeners;
        if (event.type === 'pointerdown' && this !== globalThis.document) {
          for (const entry of [...(docListeners.get('pointerdown') || [])]) {
            if (entry.capture) entry.fn(event);
          }
        }
        let cur = this;
        while (cur) {
          invoke(cur);
          if (event.propagationStopped) break;
          cur = cur.parentNode;
        }
        return event;
      },
      click() {
        this._clicked += 1;
        return this.dispatchEvent({ type: 'click', detail: 1 });
      },
      focus() {
        globalThis.document.activeElement = this;
        this.dispatchEvent({ type: 'focus', bubbles: false });
      },
      scrollIntoView() {},
      closest(sel) {
        let cur = this;
        while (cur) {
          if (matchesSimpleSelector(cur, sel)) return cur;
          cur = cur.parentNode;
        }
        return null;
      },
      querySelector(sel) {
        return this.querySelectorAll(sel)[0] || null;
      },
      querySelectorAll(sel) {
        const out = [];
        const walk = (node) => {
          for (const child of node.children) {
            if (matchesSimpleSelector(child, sel)) out.push(child);
            walk(child);
          }
        };
        walk(this);
        return out;
      },
      _listeners: listeners,
    };
    el.classList = makeClassList(el);
    if (initialClass) {
      el.classList.add(...initialClass.split(/\s+/).filter(Boolean));
    }
    return el;
  }

  function matchesSingleSelector(el, sel) {
    const s = sel.trim();
    if (!s) return false;
    let rest = s;
    const tagMatch = rest.match(/^([a-zA-Z0-9-]+)/);
    if (tagMatch) {
      if (el.tagName.toLowerCase() !== tagMatch[1].toLowerCase()) return false;
      rest = rest.slice(tagMatch[1].length);
    }
    for (const cls of rest.matchAll(/\.([a-zA-Z0-9_-]+)/g)) {
      if (!el.classList.contains(cls[1])) return false;
    }
    for (const attr of rest.matchAll(/\[([^\]=]+)(?:="([^"]*)")?\]/g)) {
      const name = attr[1];
      const expected = attr[2];
      let actual = null;
      if (name === 'data-component') actual = el.dataset.component ?? el.getAttribute('data-component');
      else if (name === 'data-menu-trigger') actual = el.dataset.menuTrigger ?? el.getAttribute('data-menu-trigger');
      else if (name === 'data-dropdown-menu') actual = el.dataset.dropdownMenu ?? el.getAttribute('data-dropdown-menu');
      else actual = el.getAttribute(name);
      if (expected !== undefined) {
        if (actual !== expected) return false;
      } else if (actual === null) {
        return false;
      }
    }
    return true;
  }

  function matchesSimpleSelector(el, sel) {
    return sel.split(',').some((part) => matchesSingleSelector(el, part));
  }

  const body = createEl('body');
  globalThis.Event = class SyntheticEvent {
    constructor(type, opts = {}) {
      this.type = type;
      this.bubbles = Boolean(opts.bubbles);
    }
  };
  globalThis.window = {
    innerWidth: 1280,
    innerHeight: 720,
    addEventListener(type, fn, opts) {
      addToMap(winListeners, type, fn, typeof opts === 'boolean' ? opts : Boolean(opts?.capture));
    },
    removeEventListener(type, fn, opts) {
      removeFromMap(winListeners, type, fn, typeof opts === 'boolean' ? opts : Boolean(opts?.capture));
    },
  };
  globalThis.document = {
    body,
    activeElement: body,
    createElement: (tag) => createEl(tag),
    createElementNS: (_ns, tag) => createEl(tag),
    querySelector: (sel) => body.querySelector(sel),
    querySelectorAll: (sel) => body.querySelectorAll(sel),
    addEventListener(type, fn, opts) {
      addToMap(docListeners, type, fn, typeof opts === 'boolean' ? opts : Boolean(opts?.capture));
    },
    removeEventListener(type, fn, opts) {
      removeFromMap(docListeners, type, fn, typeof opts === 'boolean' ? opts : Boolean(opts?.capture));
    },
    _dispatchPointerDownOutside(target) {
      const ev = { target, preventDefault() {}, stopPropagation() {} };
      for (const entry of [...(docListeners.get('pointerdown') || [])]) {
        entry.fn(ev);
      }
    },
    _docListenerCount(type) {
      return (docListeners.get(type) || []).length;
    },
  };

  return {
    body,
    createEl,
    restore() {
      globalThis.document = prevDoc;
      globalThis.window = prevWin;
      globalThis.Event = prevEvent;
    },
  };
}

test('Stage 10.7 Account Dropdown (Integration): role-gated menu, CSRF POST logout, and global script wiring', async () => {
  await withIsolatedServer(async ({ baseUrl }) => {
    const admin = await bootstrapAdminClient(baseUrl);
    const stdUser = await provisionStandardUser(admin, baseUrl, {
      username: 'maya107',
      email: 'maya107@hf-fig.local',
      displayName: 'Maya Designer',
      password: 'MayaPassword123!',
    });

    // 1. Admin workspace shows Account Dropdown with Account Settings, Admin Console, and CSRF POST Log Out
    const adminFiles = await admin.getHtml('/files/recent');
    assert.equal(adminFiles.res.status, 200);
    const adminCsp = adminFiles.res.headers.get('content-security-policy') || '';
    assert.match(adminCsp, /script-src 'self'/);
    assert.match(adminCsp, /style-src 'self'/);
    assert.match(adminFiles.text, /data-dropdown-id="account-menu"/);
    assert.match(adminFiles.text, /aria-controls="dropdown-menu-account-menu"/);
    assert.match(adminFiles.text, /href="\/files\/settings"/);
    assert.match(adminFiles.text, /href="\/admin"/);
    assert.match(adminFiles.text, /class="menu-item-form" method="POST" action="\/logout"/);
    assert.match(adminFiles.text, /dropdownBootstrap\.js/);
    assert.doesNotMatch(adminFiles.text, /class="ws-sidebar-footer"/);
    assert.doesNotMatch(adminFiles.text, /class="ws-user-card"/);

    // 2. Standard user sees Account Dropdown + Account Settings + Log Out, NEVER Admin Console
    const userFiles = await stdUser.getHtml('/files/recent');
    assert.equal(userFiles.res.status, 200);
    assert.match(userFiles.text, /data-dropdown-id="account-menu"/);
    assert.match(userFiles.text, /Maya Designer/);
    assert.match(userFiles.text, /@maya107/);
    assert.match(userFiles.text, /href="\/files\/settings"/);
    assert.match(userFiles.text, /action="\/logout"/);
    assert.doesNotMatch(userFiles.text, /Admin Console/);
    assert.doesNotMatch(userFiles.text, /href="\/admin"/);

    // 3. Server-side RBAC still blocks standard user on /admin
    const userAdminRes = await stdUser.request('/admin');
    assert.equal(userAdminRes.status, 403);

    // 4. Logout enforces POST + CSRF (GET /logout rejected with 405, missing CSRF rejected with 403)
    const getLogout = await stdUser.request('/logout');
    assert.equal(getLogout.status, 405);

    const noCsrfLogout = await stdUser.request('/logout', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: '',
    });
    assert.equal(noCsrfLogout.status, 403);

    // Ensure standard user owns 1 project so /admin/users/:id renders delete-policy & reassign selects too
    const stdProj = await stdUser.apiJson('/api/projects', {
      method: 'POST',
      json: { title: 'Maya Test Project', template: 'blank' },
    });
    assert.equal(stdProj.res.status, 201);

    // 5. Valid CSRF POST /logout terminates session
    const validLogout = await stdUser.postForm('/logout', {});
    assert.equal(validLogout.status, 302);
    const afterLogout = await stdUser.request('/files');
    assert.equal(afterLogout.status, 302);
    assert.match(afterLogout.headers.get('location') || '', /\/login/);

    // 6. GET /files/new removed (404); active workspace & admin backing <select> controls remain intact
    const newFile = await admin.getHtml('/files/new');
    assert.equal(newFile.res.status, 404);

    const allFiles = await admin.getHtml('/files');
    assert.equal(allFiles.res.status, 200);
    assert.match(allFiles.text, /data-dropdown-id="workspace-sort"/);
    assert.match(allFiles.text, /id="create-folder-parent"/);
    assert.match(allFiles.text, /id="move-project-folder"/);

    const adminUsers = await admin.getHtml('/admin/users');
    assert.equal(adminUsers.res.status, 200);
    assert.match(adminUsers.text, /dropdownBootstrap\.js/);
    assert.match(adminUsers.text, /name="role"/);
    assert.match(adminUsers.text, /name="status"/);

    const adminCreate = await admin.getHtml('/admin/users/create');
    assert.equal(adminCreate.res.status, 200);
    assert.match(adminCreate.text, /id="create-role"/);

    const mayaLinkMatch = adminUsers.text.match(/href="\/admin\/users\/([^"]+)"/);
    assert.ok(mayaLinkMatch, 'Expected user detail link in /admin/users HTML');
    const mayaIdMatch = [...adminUsers.text.matchAll(/<tr[^>]*>[\s\S]*?<\/tr>/g)]
      .find((m) => m[0].includes('maya107'))?.[0]
      ?.match(/href="\/admin\/users\/([^"]+)"/);
    assert.ok(mayaIdMatch, 'Expected maya107 detail link in /admin/users table');
    const adminDetail = await admin.getHtml(`/admin/users/${mayaIdMatch[1]}`);
    assert.equal(adminDetail.res.status, 200);
    assert.match(adminDetail.text, /id="detail-role"/);
    assert.match(adminDetail.text, /id="detail-status"/);
    assert.match(adminDetail.text, /id="delete-policy"/);
    assert.match(adminDetail.text, /id="delete-reassign-user"/);

    const { data: projRes } = await admin.apiJson('/api/projects', {
      method: 'POST',
      json: { title: 'Stage 10.7 Editor Check', template: 'blank' },
    });
    const editor = await admin.getHtml(projRes.project.editorUrl);
    assert.equal(editor.res.status, 200);
    assert.match(editor.text, /id="prop-select-font-family"/);
    assert.match(editor.text, /id="prop-select-font-weight"/);
    assert.match(editor.text, /id="prop-select-text-transform"/);
    assert.match(editor.text, /data-dropdown-id="main-menu"/);
    assert.match(editor.text, /data-dropdown-id="zoom-menu"/);

    // 7. Static dropdown assets served cleanly with HTTP 200
    for (const assetPath of [
      '/static/js/components/dropdown.js',
      '/static/js/core/dropdownBootstrap.js',
      '/static/css/components/dropdowns.css',
    ]) {
      const assetRes = await admin.request(assetPath);
      assert.equal(assetRes.status, 200, `${assetPath} should return 200`);
    }
  });
});

test('Stage 10.7 Viewport Positioning: clamps edges, flips upward when space below is tight, honors maxHeight', () => {
  const normal = computeFloatingPosition({
    anchorRect: { left: 100, right: 260, top: 80, bottom: 112, width: 160, height: 32 },
    overlaySize: { width: 220, height: 180 },
    viewport: { width: 1280, height: 720 },
  });
  assert.equal(normal.left, 100);
  assert.equal(normal.top, 118);
  assert.equal(normal.placement, 'bottom-start');

  const rightClamped = computeFloatingPosition({
    anchorRect: { left: 1180, right: 1260, top: 80, bottom: 112, width: 80, height: 32 },
    overlaySize: { width: 240, height: 160 },
    viewport: { width: 1280, height: 720 },
    align: 'start',
  });
  assert.equal(rightClamped.left, 1032);

  const flippedUp = computeFloatingPosition({
    anchorRect: { left: 20, right: 220, top: 640, bottom: 676, width: 200, height: 36 },
    overlaySize: { width: 220, height: 220 },
    viewport: { width: 1280, height: 720 },
  });
  assert.equal(flippedUp.placement, 'top-start');
  assert.ok(flippedUp.top < 640);

  const tallClamped = computeFloatingPosition({
    anchorRect: { left: 20, right: 220, top: 100, bottom: 132, width: 200, height: 32 },
    overlaySize: { width: 200, height: 900 },
    viewport: { width: 1280, height: 420 },
    maxAllowedHeight: 280,
  });
  assert.ok(tallClamped.maxHeight <= 280);
  assert.ok(tallClamped.top + Math.min(tallClamped.maxHeight, 900) <= 412);
});

test('Stage 10.7 Menu Dropdown Controller: open/close, outside pointerdown, keyboard nav, mutual exclusivity, idempotency, destroy', () => {
  const env = createSyntheticDomEnv();
  const bus = createEventBus();
  try {
    function buildMenu(id, { includeDisabled = false } = {}) {
      const root = env.createEl('div', 'menu-anchor');
      root.dataset.component = 'dropdown';
      root.dataset.dropdownId = id;
      const trigger = env.createEl('button', 'trigger');
      trigger.dataset.menuTrigger = id;
      trigger.setAttribute('aria-expanded', 'false');
      const menu = env.createEl('div', 'dropdown-menu');
      menu.dataset.dropdownMenu = id;
      menu.hidden = true;
      const item1 = env.createEl('button', 'menu-item');
      item1.setAttribute('role', 'menuitem');
      item1.dataset.menuAction = `${id}-one`;
      item1.textContent = 'One';
      const itemDisabled = env.createEl('button', 'menu-item');
      itemDisabled.setAttribute('role', 'menuitem');
      itemDisabled.disabled = true;
      itemDisabled.textContent = 'Disabled';
      const item2 = env.createEl('a', 'menu-item');
      item2.setAttribute('role', 'menuitem');
      item2.setAttribute('href', '/files/settings');
      item2.textContent = 'Settings';
      menu.appendChild(item1);
      if (includeDisabled) menu.appendChild(itemDisabled);
      menu.appendChild(item2);
      root.appendChild(trigger);
      root.appendChild(menu);
      env.body.appendChild(root);
      return { root, trigger, menu, item1, itemDisabled, item2 };
    }

    const a = buildMenu('alpha', { includeDisabled: true });
    const b = buildMenu('beta');
    const outside = env.createEl('div');
    env.body.appendChild(outside);

    const actions = [];
    const api1 = initDropdowns({ bus, onAction: (act) => actions.push(`first:${act}`) });
    // Re-init must NOT duplicate listeners and should safely update onAction
    const api2 = initDropdowns({ bus, onAction: (act) => actions.push(`second:${act}`) });
    assert.equal(a.trigger._listenerCount('click'), 1);

    // Click opens, second click closes
    a.trigger.click();
    assert.equal(a.menu.hidden, false);
    assert.equal(a.trigger.getAttribute('aria-expanded'), 'true');
    a.trigger.click();
    assert.equal(a.menu.hidden, true);
    assert.equal(a.trigger.getAttribute('aria-expanded'), 'false');

    // Keyboard open focuses first item, ArrowDown skips disabled item, Home/End work
    a.trigger.dispatchEvent({ type: 'keydown', key: 'ArrowDown' });
    assert.equal(a.menu.hidden, false);
    assert.equal(globalThis.document.activeElement, a.item1);
    a.menu.dispatchEvent({ type: 'keydown', key: 'ArrowDown' });
    assert.equal(globalThis.document.activeElement, a.item2);
    a.menu.dispatchEvent({ type: 'keydown', key: 'Home' });
    assert.equal(globalThis.document.activeElement, a.item1);
    a.menu.dispatchEvent({ type: 'keydown', key: 'End' });
    assert.equal(globalThis.document.activeElement, a.item2);

    // Escape closes, restores focus, and stops propagation
    const escEv = a.menu.dispatchEvent({ type: 'keydown', key: 'Escape' });
    assert.equal(a.menu.hidden, true);
    assert.equal(globalThis.document.activeElement, a.trigger);
    assert.equal(escEv.propagationStopped, true);

    // Mutual exclusivity: opening B closes A
    a.trigger.click();
    b.trigger.click();
    assert.equal(a.menu.hidden, true);
    assert.equal(b.menu.hidden, false);

    // Outside pointerdown closes B
    globalThis.document._dispatchPointerDownOutside(outside);
    assert.equal(b.menu.hidden, true);

    // Updated onAction invoked once (no double fire)
    a.trigger.click();
    a.item1.click();
    assert.deepEqual(actions, ['second:alpha-one']);

    // overlay:close-all closes open dropdown
    a.trigger.click();
    bus.emit('overlay:close-all');
    assert.equal(a.menu.hidden, true);

    api1.destroy();
    api2.destroy();
    assert.equal(globalThis.document._docListenerCount('pointerdown'), 0);
  } finally {
    env.restore();
  }
});

test('Stage 10.7 Custom Select Controller: backing <select>, keyboard nav, change event, sync states, mutual exclusivity, destroy', () => {
  const env = createSyntheticDomEnv();
  const bus = createEventBus();
  try {
    const form = env.createEl('form');
    const select = env.createEl('select', 'dark-select');
    select.id = 'test-font';
    select.name = 'fontFamily';
    select.setAttribute('aria-label', 'Font family');
    for (const [val, label, opts] of [
      ['__mixed__', 'Mixed', { disabled: true, hidden: true }],
      ['Inter', 'Inter', {}],
      ['DisabledFont', 'Disabled Font', { disabled: true }],
      ['Georgia', 'Georgia', {}],
    ]) {
      const opt = env.createEl('option');
      opt.value = val;
      opt.textContent = label;
      opt.disabled = Boolean(opts.disabled);
      opt.hidden = Boolean(opts.hidden);
      select.appendChild(opt);
    }
    select.value = 'Inter';
    form.appendChild(select);
    env.body.appendChild(form);

    // Also add a menu dropdown to verify cross-type mutual exclusivity
    const ddRoot = env.createEl('div', 'menu-anchor');
    ddRoot.dataset.component = 'dropdown';
    ddRoot.dataset.dropdownId = 'dd-cross';
    const ddTrig = env.createEl('button');
    ddTrig.dataset.menuTrigger = 'dd-cross';
    const ddMenu = env.createEl('div');
    ddMenu.dataset.dropdownMenu = 'dd-cross';
    ddMenu.hidden = true;
    ddRoot.appendChild(ddTrig);
    ddRoot.appendChild(ddMenu);
    env.body.appendChild(ddRoot);

    const ddApi = initDropdowns({ bus });
    const selectApi = initCustomSelects({ bus });

    // Backing <select> remains inside the form with hf-select-native
    assert.equal(select.classList.contains('hf-select-native'), true);
    const wrapper = select.parentNode;
    assert.equal(wrapper.dataset.component, 'custom-select');
    assert.equal(wrapper.parentNode, form);
    const trigger = wrapper.querySelector('.hf-select-trigger');
    const listbox = wrapper.querySelector('.hf-select-listbox');
    assert.ok(trigger && listbox);
    assert.equal(trigger.getAttribute('role'), 'combobox');
    assert.equal(trigger.getAttribute('aria-expanded'), 'false');
    assert.equal(listbox.getAttribute('role'), 'listbox');
    assert.equal(trigger.querySelector('.hf-select-value').textContent, 'Inter');

    // Cross-type mutual exclusivity: opening select closes open menu dropdown
    ddTrig.click();
    assert.equal(ddMenu.hidden, false);
    trigger.click();
    assert.equal(ddMenu.hidden, true);
    assert.equal(listbox.hidden, false);
    assert.equal(trigger.getAttribute('aria-expanded'), 'true');

    // ArrowDown skips disabled option and Enter updates backing <select> + fires change
    let changeCount = 0;
    select.addEventListener('change', () => {
      changeCount += 1;
    });
    trigger.dispatchEvent({ type: 'keydown', key: 'ArrowDown' });
    trigger.dispatchEvent({ type: 'keydown', key: 'Enter' });
    assert.equal(select.value, 'Georgia');
    assert.equal(changeCount, 1);
    assert.equal(listbox.hidden, true);
    assert.equal(trigger.querySelector('.hf-select-value').textContent, 'Georgia');
    assert.equal(globalThis.document.activeElement, trigger);

    // Escape stops propagation so parent modal stays open
    trigger.click();
    const escEv = trigger.dispatchEvent({ type: 'keydown', key: 'Escape' });
    assert.equal(listbox.hidden, true);
    assert.equal(escEv.propagationStopped, true);

    // syncCustomSelect reflects mixed, disabled, and incompatible states
    select.classList.add('is-mixed');
    syncCustomSelect(select);
    assert.equal(wrapper.classList.contains('is-mixed'), true);
    assert.equal(trigger.querySelector('.hf-select-value').textContent, 'Mixed');

    select.classList.remove('is-mixed');
    select.classList.add('is-incompatible');
    select.disabled = true;
    syncCustomSelect(select);
    assert.equal(trigger.disabled, true);
    assert.equal(trigger.querySelector('.hf-select-value').textContent, '—');

    // destroy restores backing select directly inside form
    ddApi.destroy();
    selectApi.destroy();
    assert.equal(select.parentNode, form);
    assert.equal(select.classList.contains('hf-select-native'), false);
    assert.equal(globalThis.document._docListenerCount('pointerdown'), 0);
  } finally {
    env.restore();
  }
});

test('Stage 10.7 Security & Token Hygiene: zero inline styles/handlers in dropdown views and reduced-motion CSS', async () => {
  const dropdownEjs = await readFile(path.resolve('apps/web/views/components/dropdown.ejs'), 'utf8');
  const sidebarEjs = await readFile(path.resolve('apps/web/views/partials/workspace-sidebar.ejs'), 'utf8');
  const dropdownCss = await readFile(path.resolve('apps/web/public/css/components/dropdowns.css'), 'utf8');

  for (const [name, src] of [
    ['dropdown.ejs', dropdownEjs],
    ['workspace-sidebar.ejs', sidebarEjs],
  ]) {
    assert.doesNotMatch(src, /\sstyle\s*=/i, `${name} must not contain inline style attributes`);
    assert.doesNotMatch(src, /\son[a-z]+\s*=/i, `${name} must not contain inline event handlers`);
  }
  assert.match(dropdownCss, /var\(--hf-fig-bg-menu\)/);
  assert.match(dropdownCss, /var\(--hf-fig-z-dropdown\)/);
  assert.match(dropdownCss, /prefers-reduced-motion:\s*reduce/);
});
