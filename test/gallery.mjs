// Run with node test/gallery.mjs [baseline-git-ref]
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';

function gallery(html) {
  let created = 0;
  class Element {
    children = [];
    moves = 0;
    dataset = {};
    style = {};
    classList = { toggle() {} };
    setAttribute() {}
    append(...nodes) { this.children.push(...nodes); }
    replaceChildren() { this.children = []; }
    get firstElementChild() { return this.children[0] ?? null; }
    get nextElementSibling() { return this.parent.children[this.index + 1] ?? null; }
    remove() {
      const list = this.parent.children;
      list.splice(this.index, 1);
      this.parent = null;
      for (let j = this.index; j < list.length; j++) list[j].index = j;
    }
    insertBefore(node, cursor) {
      if (node.parent) { this.moves++; node.remove(); }
      node.parent = this;
      const pos = cursor ? cursor.index : this.children.length;
      this.children.splice(pos, 0, node);
      for (let j = pos; j < this.children.length; j++) this.children[j].index = j;
    }
    querySelector(name) {
      if (name === '.dot') return this;
      if (this.className === name.slice(1)) return this;
      for (const child of this.children) {
        const match = child.querySelector?.(name);
        if (match) return match;
      }
    }
  }
  const elements = {};
  const document = {
    getElementById: id => elements[id] ??= new Element(),
    createElement() { created++; return new Element(); },
    querySelectorAll: () => elements.grid.children.map(c => c.querySelector('.when')),
  };
  const script = html.split('<script>')[1].split('// ---------- capture by link')[0];
  const api = Function('document', 'fetch', script + '\nreturn { state, render, load, ago }')(document, () => api.fetch());
  return Object.assign(api, { elements, count: () => created });
}

const source = readFileSync('public/index.html', 'utf8');
const rows = n => Array.from({ length: n }, (_, j) => ({
  key: String(j), tweetId: String(j), user: 'test', status: 'done',
  at: new Date(1700000000000 + j).toISOString(), shot: j + '.png', url: 'https://example.invalid/' + j,
}));
const app = gallery(source);
const [a, b, c] = rows(3);
const draw = items => {
  app.state.items = structuredClone(items);
  app.render();
  return app.elements.grid.children;
};
const other = { ...a, user: 'other' };
draw([other, b, c]);
app.state.filter = 'test';
draw([other, b, c]);
assert.equal(app.elements.grid.moves, 0, 'filtering must leave surviving cards mounted');
app.state.filter = null;
draw([other, b, c]);
assert.equal(app.elements.grid.moves, 0, 'prepending must leave surviving cards mounted');
for (const field of ['user', 'at', 'url', 'tweetId']) {
  const before = draw([a])[0];
  const value = field === 'at' ? '2025-01-01T00:00:00Z' : 'different';
  assert.notEqual(draw([{ ...a, [field]: value }])[0], before);
}
const label = draw([a])[0].querySelector('.when');
label.textContent = 'stale';
draw([a]);
assert.equal(label.textContent, 'Bookmarked ' + new Date(a.at).toLocaleDateString(undefined, {
  day: 'numeric', month: 'short', year: 'numeric',
}));
assert.equal(app.ago('invalid'), 'Invalid Date');
const original = [...draw([a, b, c])];
const changed = draw([c, { ...a, shot: 'new.png' }, b]);
assert.deepEqual(changed.map(el => el.querySelector('.shot').dataset.key), ['2', '0', '1']);
assert.equal(changed[0], original[2]);
assert.notEqual(changed[1], original[0]);
assert.equal(changed[1].querySelector('.shot').children[0].src, '/shots/new.png');
assert.equal(changed[2], original[1]);
app.state.filter = 'test';
assert.equal(draw([a, { ...b, user: 'other' }]).length, 1);
assert.equal(draw([{ ...b, user: 'other' }]).length, 1);
assert.equal(app.state.filter, null);
const failed = { ...a, status: 'failed', shot: null };
const retry = draw([failed])[0].querySelector('.placeholder').children[0];
retry.disabled = true;
assert.ok(!draw([failed, b])[0].querySelector('.placeholder').children[0].disabled);
assert.equal(draw([]).length, 0);
let resolve;
app.fetch = () => new Promise(r => { resolve = r; });
const slow = app.load();
assert.equal(app.elements.grid.children.length, 0);
resolve({ ok: true, json: async () => [a] });
await slow;
assert.equal(app.state.online, true);
app.fetch = async () => { throw Error('offline'); };
await app.load();
assert.equal(app.state.online, false);
assert.equal(app.elements.grid.children.length, 1);
console.log('Gallery regressions passed');

if (process.argv[2]) {
  const base = execFileSync('git', ['show', process.argv[2] + ':public/index.html'], { encoding: 'utf8' });
  for (const n of [100, 10000]) {
    for (const [version, html] of [['base', base], ['fixed', source]]) {
      const g = gallery(html);
      g.state.items = rows(n);
      g.render();
      const times = [];
      let created;
      for (let j = 0; j < 5; j++) {
        g.state.items = structuredClone(g.state.items);
        g.state.items[0].shot = 'changed' + j + '.png';
        const before = g.count();
        const start = performance.now();
        g.render();
        times.push(performance.now() - start);
        created = g.count() - before;
        assert.equal(g.elements.grid.children.length, n);
      }
      console.log(version, n, times.sort((x, y) => x - y)[2].toFixed(2), 'ms median', created, 'elements');
    }
  }
}
