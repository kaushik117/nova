// Minimal offline runtime for nova-prototype.html: {{holes}}, <sc-if>, <sc-for>, events and state.
// The page is re-rendered into a detached tree and patched into place, so focus and scroll survive.
(() => {
  class DCLogic {
    constructor(props) { this.props = props || {}; this.state = {}; }
    setState(patch) {
      const next = typeof patch === 'function' ? patch(this.state) : patch;
      this.state = { ...this.state, ...next };
      schedule();
    }
    forceUpdate() { schedule(); }
  }
  window.DCLogic = DCLogic;
  let logic, tpl, root, queued = false;
  const schedule = () => { if (!queued) { queued = true; queueMicrotask(() => { queued = false; render(); }); } };
  const BOOL = new Set(['disabled', 'readonly', 'checked']);
  const get = (scope, path) => {
    path = path.trim();
    if (path === 'true') return true;
    if (path === 'false') return false;
    return path.split('.').reduce((v, k) => (v == null ? undefined : v[k]), scope);
  };
  const whole = (s) => { const m = /^\s*{{([^{}]+)}}\s*$/.exec(s); return m && m[1]; };
  const fill = (s, scope) => s.replace(/{{([^{}]+)}}/g, (_, p) => { const v = get(scope, p); return v == null || v === false ? '' : String(v); });
  const kids = (from, scope, into, ns) => { for (const n of (from.content || from).childNodes) build(n, scope, into, ns); };
  function build(n, scope, into, ns) {
    if (n.nodeType === 3) { into.append(document.createTextNode(fill(n.data, scope))); return; }
    if (n.nodeType !== 1) return;
    const tag = n.getAttribute('data-dc') || n.localName;
    if (tag === 'sc-if') { if (get(scope, whole(n.getAttribute('value')) || '')) kids(n, scope, into, ns); return; }
    if (tag === 'sc-for') {
      const as = n.getAttribute('as');
      (get(scope, whole(n.getAttribute('list')) || '') || []).forEach((item, i) => kids(n, Object.assign(Object.create(scope), { [as]: item, $index: i }), into, ns));
      return;
    }
    const space = tag === 'svg' ? 'http://www.w3.org/2000/svg' : ns;
    const el = space ? document.createElementNS(space, tag) : document.createElement(tag);
    el._on = {};
    for (const { name, value } of n.attributes) {
      const path = whole(value);
      const v = path ? get(scope, path) : fill(value, scope);
      if (/^on[a-z]/.test(name)) { if (typeof v === 'function') el._on[name === 'onchange' ? 'input' : name.slice(2)] = v; continue; }
      if (name === 'value' && /^(input|textarea|select)$/.test(tag)) { el._value = v == null ? '' : String(v); continue; }
      if (BOOL.has(name)) { if (v) el.setAttribute(name, ''); continue; }
      if (v === undefined || v === null) continue;
      el.setAttribute(name, String(v));
    }
    kids(n, scope, el, space);
    into.append(el);
  }
  const listen = (el) => {
    for (const type of Object.keys(el._on || {})) {
      el._bound ||= new Set();
      if (el._bound.has(type)) continue;
      el._bound.add(type);
      el.addEventListener(type, (e) => el._on[type] && el._on[type](e));
    }
  };
  const settle = (el) => { if (el._value !== undefined && el.value !== el._value) el.value = el._value; };
  const wire = (el) => { if (el.nodeType !== 1) return; listen(el); el.childNodes.forEach(wire); settle(el); };
  function patch(old, next) {
    if (old.nodeType === 3) { if (old.data !== next.data) old.data = next.data; return; }
    for (const a of [...old.attributes]) if (!next.hasAttribute(a.name)) old.removeAttribute(a.name);
    for (const a of next.attributes) if (old.getAttribute(a.name) !== a.value) old.setAttribute(a.name, a.value);
    old._on = next._on; old._value = next._value;
    children(old, next); listen(old); settle(old);
  }
  function children(old, next) {
    const want = [...next.childNodes];
    want.forEach((w, i) => {
      const cur = old.childNodes[i];
      if (!cur) { old.append(w); wire(w); }
      else if (cur.nodeType === w.nodeType && cur.nodeName === w.nodeName && cur.id === w.id) patch(cur, w);
      else { cur.replaceWith(w); wire(w); }
    });
    while (old.childNodes.length > want.length) old.lastChild.remove();
  }
  function render() {
    const frame = document.createElement('div');
    kids(tpl, logic.renderVals(), frame, null);
    children(root, frame);
  }
  document.addEventListener('DOMContentLoaded', async () => {
    const raw = document.getElementById('dc-source').textContent;
    const box = document.createElement('template');
    box.innerHTML = raw;
    const helmet = box.content.querySelector('helmet');
    document.head.append(...helmet.childNodes);
    helmet.remove();
    tpl = box.content;
    document.querySelector('x-dc')?.remove();
    root = document.createElement('div');
    document.body.prepend(root);
    const code = document.querySelector('script[data-dc-script]').textContent;
    const Component = new Function('DCLogic', code + '\nreturn Component;')(DCLogic);
    logic = new Component({});
    render();
  });
})();
