import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs';
import { once } from 'node:events';
import { pathToFileURL } from 'node:url';
import { createServer } from '../server.mjs';
import { createStore } from '../storage.mjs';
import { root, catalog, makeRecord, build } from '../game.mjs';
import { fromTemplate, fromOfficialTemplate, uid, validate } from '../web/model.js';

const game = file => import(pathToFileURL(path.join(root, file)).href);
const { readPluginFolder } = await game('server/plugins/registry.js');
const { installPluginBytes } = await game('server/plugins/install.js');
const { buildContentSet } = await game('server/plugins/contentSet.js');
const versions = catalog.versions.map(v => v.id);
const addable = catalog.operators.filter(t => t.canAdd);
const allPeriods = () => catalog.periods.map(p => p.id);
const readOperatorEntries = dir => {
  const payload = JSON.parse(fs.readFileSync(path.join(dir, 'data/operators.json')));
  return Array.isArray(payload) ? payload : payload.entries;
};

function sample() {
  const a = fromTemplate(addable[0], '0123456789abcd');
  const b = fromTemplate(addable[1], 'abcde123456789');
  a.name = '白昼自选';
  a.tier = 4;
  a.forms.normal.stats.atk += 77;
  a.forms.elite.stats.atk += 99;
  a.forms.normal.grid = [...a.forms.normal.grid, [0, 4]];
  b.name = '晚风自选';
  return { id: 'studio-test', name: '测试自选小队', versions, revision: 0, ops: [a, b], edits: [], bondEdits: [] };
}
function temp(t) {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'operator-studio-test-'));
  t.after(() => fs.rmSync(base, { recursive: true, force: true }));
  const plugins = path.join(base, 'plugins');
  fs.mkdirSync(plugins);
  return { workspace: path.join(base, 'workspace'), plugins, base };
}

 test('六期数据已读入统一干员池，新增模板只来自自选编队', () => {
  assert.equal(versions.length, 6);
  assert.equal(catalog.periods.length, 6);
  assert.equal(catalog.operators.length, 272);
  assert.equal(addable.length, 128);
  for (const period of catalog.periods) {
    assert.ok(Array.isArray(period.bonds) && period.bonds.length);
    assert.ok(Array.isArray(period.defaultOperators) && period.defaultOperators.length);
    assert.ok(Array.isArray(period.ownedPool));
  }
  assert.ok(addable.every(t => t.addKey));
  assert.ok(catalog.operators.some(t => !t.canAdd));
});

test('新增干员只进入自选编队，不生成任何一期的默认商店棋子', () => {
  const mod = sample();
  for (const op of mod.ops) {
    const record = makeRecord(mod, op);
    assert.equal(record.as, 'diy');
    assert.deepEqual(record.chess.bonds, []);
  }
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'operator-studio-new-'));
  try {
    const result = build(mod, path.join(base, mod.id));
    assert.equal(result.results.length, 6);
    const operators = readOperatorEntries(path.join(base, mod.id));
    for (const op of operators) {
      assert.equal(op.as, 'diy');
      assert.equal(op.chess.bonds.length, 0);
    }
    const { plugin } = readPluginFolder(path.join(base, mod.id));
    for (const version of versions) {
      const set = buildContentSet({ registry: { plugin: id => id === mod.id ? plugin : null }, ids: [mod.id], version });
      assert.deepEqual(set.problems, []);
      for (const op of operators) {
        assert.ok(set.data.backups.units[op.charId]);
        assert.ok(set.data.backups.diy.ownedPool.includes(op.charId));
        assert.equal(Object.values(set.data.chess).some(c => c.charId === op.charId && !c.isDiy && c.visible), false);
      }
    }
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});

test('新增干员可在盟约配置中显式加入默认商店并设置阶级与标签', () => {
  const period = catalog.periods[0];
  const bond = period.bonds[0];
  const op = fromTemplate(addable[0], 'fedcba98765432');
  const mod = {
    id: 'diy-shop-test', name: '自选商店测试', versions: [period.id], revision: 1,
    ops: [op], edits: [], bondEdits: [{
      id: uid(), version: period.id, bondId: bond.id,
      operatorBonds: { [op.id]: [bond.id] },
      tiers: { [op.id]: 5 },
      defaultOperators: [op.id], ownedPool: []
    }]
  };
  assert.deepEqual(validate(mod, catalog, true), []);
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'operator-shop-test-'));
  try {
    const result = build(mod, path.join(base, mod.id));
    assert.equal(result.results[0].shop, 1);
    const patch = JSON.parse(fs.readFileSync(path.join(base, mod.id, 'data/patch.json')));
    assert.ok(patch.ops.some(o => o.op === 'add' && o.file === 'chess'));
    const { plugin } = readPluginFolder(path.join(base, mod.id));
    const set = buildContentSet({ registry: { plugin: id => id === mod.id ? plugin : null }, ids: [mod.id], version: period.id });
    assert.deepEqual(set.problems, []);
    const customId = 'char_x_diy_shop_test_' + op.id;
    assert.ok(Object.values(set.data.chess).some(c => c.charId === customId && c.visible && !c.isDiy));
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});

test('共享干员修改默认跨所有目标版本，官方和自选来源都能写入能力补丁', () => {
  const official = catalog.operators.find(t => t.sourceType === 'shop' && t.periods.length === 6);
  const diyOnly = catalog.operators.find(t => t.sourceType !== 'shop' && t.canAdd && t.periods.length === 6);
  assert.ok(official && diyOnly);
  const edit = fromOfficialTemplate(official, 'fedcba98765432');
  edit.forms.normal.stats.atk += 77;
  edit.forms.normal.skills[0].spCost += 1;
  const diyEdit = fromOfficialTemplate(diyOnly, '0123fedcba9876');
  diyEdit.forms.normal.stats.atk += 9;
  const mod = { id: 'official-edit-test', name: '官方编辑测试', versions, revision: 1, ops: [], edits: [edit, diyEdit], bondEdits: [] };
  assert.equal(edit.version, undefined);
  assert.deepEqual(validate(mod, catalog, true), []);
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'operator-edit-test-'));
  try {
    const result = build(mod, path.join(base, mod.id));
    assert.equal(result.results.length, versions.length);
    assert.ok(result.results.every(x => x.edits >= 1));
    const patch = JSON.parse(fs.readFileSync(path.join(base, mod.id, 'data/patch.json')));
    assert.ok(patch.ops.some(o => o.file === 'chess' && o.path.join('.') === 'stats.atk'));
    assert.ok(patch.ops.some(o => o.file === 'backups' && o.path.includes(diyOnly.char)));
    assert.ok(patch.ops.every(o => o.version));
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});

test('盟约配置独立于干员业务，可修改标签、效果、默认干员和自选编队', () => {
  const period = catalog.periods[0];
  const bond = period.bonds[0];
  const edit = {
    id: uid(), version: period.id, bondId: bond.id,
    fields: { name: bond.name + '·改', desc: (bond.desc || '') + '·测试' },
    defaultOperators: period.defaultOperators.slice(0, -1),
    ownedPool: period.ownedPool.slice(1)
  };
  const mod = { id: 'bond-edit-test', name: '盟约编辑测试', versions: [period.id], revision: 1, ops: [], edits: [], bondEdits: [edit] };
  assert.deepEqual(validate(mod, catalog, true), []);
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'operator-bond-test-'));
  try {
    build(mod, path.join(base, mod.id));
    const patch = JSON.parse(fs.readFileSync(path.join(base, mod.id, 'data/patch.json')));
    assert.ok(patch.ops.some(o => o.file === 'bonds' && o.id === bond.id && o.path[0] === 'name'));
    assert.ok(patch.ops.some(o => o.file === 'chess' && o.path[0] === 'visible'));
    assert.ok(patch.ops.some(o => o.file === 'backups' && o.path.join('.') === 'diy.ownedPool'));
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});

test('非法版本、重复编号、非法范围和数值会在发布前被拒绝', () => {
  const invalid = mutate => {
    const mod = sample();
    mutate(mod);
    assert.ok(validate(mod, catalog, true).length);
  };
  invalid(m => m.versions = []);
  invalid(m => m.id = '../escape');
  invalid(m => m.ops[1].id = m.ops[0].id);
  invalid(m => m.ops[0].forms.elite.stats.maxHp = 0);
  invalid(m => m.ops[0].forms.normal.grid = [[4, -4]]);
  invalid(m => m.ops[0].forms.normal.grid = []);
  invalid(m => m.ops[0].forms.normal.stats.atk = Infinity);
});

test('保存、重读、编辑和并发冲突保护', t => {
  const opts = temp(t);
  const store = createStore(opts);
  const saved = store.save(sample());
  assert.equal(saved.revision, 1);
  const next = createStore(opts).list()[0];
  assert.deepEqual(next, saved);
  next.ops[0].name = '已编辑自选';
  next.ops.pop();
  const updated = store.save(next);
  assert.equal(updated.ops.length, 1);
  assert.equal(store.list()[0].ops[0].name, '已编辑自选');
  assert.throws(() => store.save(saved), e => e.status === 409);
  assert.throws(() => store.publish(saved.id, 1, 'install'), e => e.status === 409);
  assert.deepEqual(fs.readdirSync(opts.plugins), []);
});

test('ZIP 回装后六期都能加载自选编队数据，且不进入默认商店', t => {
  const opts = temp(t);
  const store = createStore(opts);
  const saved = store.save(sample());
  const zip = store.publish(saved.id, saved.revision, 'zip');
  assert.ok(zip.files.includes('plugin.lock.json'));
  const { dir } = installPluginBytes(zip.body, { pluginsDir: opts.plugins, expectedId: saved.id });
  const { plugin, problems, warnings } = readPluginFolder(dir);
  assert.deepEqual(problems, []);
  assert.deepEqual(warnings, []);
  assert.equal(plugin.status, 'loaded');
  const registry = { plugin: id => id === saved.id ? plugin : null };
    const operators = readOperatorEntries(dir);
  for (const version of versions) {
    const set = buildContentSet({ registry, ids: [saved.id], version });
    assert.deepEqual(set.problems, []);
    for (const op of operators) {
      assert.ok(set.data.backups.units[op.charId]);
      assert.ok(set.data.backups.diy.ownedPool.includes(op.charId));
      assert.equal(Object.values(set.data.chess).some(c => c.charId === op.charId && !c.isDiy && c.visible), false);
    }
  }
});

test('安装、更新和撤下保留旧包，拒绝覆盖外部编辑', t => {
  const opts = temp(t);
  const store = createStore(opts);
  const initial = store.save({ ...sample(), versions: [catalog.defaultVersion] });
  const id = initial.id;
  const installed = () => readOperatorEntries(path.join(opts.plugins, id));
  store.publish(id, 1, 'install');
  assert.equal(installed().length, 2);
  const changed = store.save({ ...initial, ops: initial.ops.slice(0, 1) });
  assert.equal(changed.install.revision, 1);
  store.publish(id, 2, 'install');
  assert.equal(installed().length, 1);
  store.publish(id, 2, 'uninstall');
  assert.equal(fs.existsSync(path.join(opts.plugins, id)), false);
  assert.equal(fs.readdirSync(path.join(opts.plugins, '_operator-studio-backups')).length, 2);
  store.publish(id, 2, 'install');
  const userFile = path.join(opts.plugins, id, 'user.txt');
  fs.writeFileSync(userFile, 'keep');
  assert.throws(() => store.publish(id, 2, 'install'), e => e.status === 409);
  assert.throws(() => store.publish(id, 2, 'uninstall'), e => e.status === 409);
  assert.equal(fs.readFileSync(userFile, 'utf8'), 'keep');
});

test('HTTP 只公开工作台接口并拒绝跨站请求', async t => {
  const server = createServer(temp(t));
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => server.close(resolve)));
  const base = 'http://127.0.0.1:' + server.address().port;
  const get = route => fetch(base + route);
  assert.equal((await get('/')).status, 200);
  const catalogResponse = await get('/api/catalog');
  assert.equal(catalogResponse.status, 200);
  const served = await catalogResponse.json();
  assert.equal(served.operators.length, 272);
  assert.equal(served.periods.length, 6);
  for (const route of ['/server.mjs', '/plugins/.studio-key', '/workspace/drafts/test.json', '/data/chess.json'])
    assert.equal((await get(route)).status, 404);
  const send = (origin, mod) => fetch(base + '/api/save', { method: 'POST', body: JSON.stringify(mod),
    headers: { 'Content-Type': 'application/json', 'X-Operator-Studio': '1', origin } });
  assert.equal((await send('http://example.invalid', sample())).status, 403);
  assert.equal((await send(base, { ...sample(), id: '../../plugin' })).status, 400);
  assert.equal((await send(base, sample())).status, 200);
  assert.equal((await (await get('/api/mods')).json()).length, 1);
});

 test('按来源版本分批打包完整模板库', { skip: process.env.STUDIO_FULL_TEST !== '1' }, t => {
  const { base } = temp(t);
  let sequence = 0;
  for (const version of versions) {
    const group = catalog.templates.filter(t => t.version === version && t.sourceType === 'diy');
    for (let i = 0; i < group.length; i += 70) {
      const id = 'batch-' + (++sequence);
      const ops = group.slice(i, i + 70).map((template, index) => fromTemplate(template, String(index).padStart(14, 'a')));
      const result = build({ id, ops, name: '模板校验', revision: 1, versions: [version], edits: [], bondEdits: [] }, path.join(base, id));
      assert.equal(result.results[0].count, ops.length);
    }
  }
});
