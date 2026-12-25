import fs from 'node:fs';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { here, root, assertValid, InputError, build, zipPlugin } from './game.mjs';
import { validId } from './web/model.js';

const json = file => JSON.parse(fs.readFileSync(file, 'utf8'));
const conflict = message => { throw new InputError(message, 409); };
function fileWrite(file, data) {
  const temp = file + '.' + randomUUID() + '.tmp';
  fs.writeFileSync(temp, JSON.stringify(data, null, 2) + '\n', { flag: 'wx' });
  try { fs.renameSync(temp, file); } finally { if (fs.existsSync(temp)) fs.unlinkSync(temp); }
}

function regularDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
  const st = fs.lstatSync(dir);
  if (!st.isDirectory() || st.isSymbolicLink()) conflict('请使用真实目录，不能写入链接。');
}

// Recognize only the three files generated here. A changed file or an extra file belongs to the user.
function fingerprint(dir) {
  try {
    const dataFiles = fs.readdirSync(path.join(dir, 'data')).filter(f => ['operators.json', 'patch.json'].includes(f)).sort();
    if (!dataFiles.length) return null;
    for (const [rel, names] of [['', ['data','plugin.json','plugin.lock.json']], ['data', dataFiles]]) {
      const at = path.join(dir, rel);
      if (!fs.lstatSync(at).isDirectory() || fs.readdirSync(at).sort().join('|') !== names.join('|')) return null;
    }
    const hash = createHash('sha256');
    for (const rel of ['plugin.json', 'plugin.lock.json', ...dataFiles.map(f => 'data/' + f)]) {
      const file = path.join(dir, rel), st = fs.lstatSync(file);
      if (!st.isFile() || st.size > 8 * 1024 * 1024) return null;
      hash.update(fs.readFileSync(file));
    }
    return hash.digest('hex');
  } catch { return null; }
}

export function createStore({ workspace = path.join(here, 'workspace'), plugins = path.join(root, 'plugins') } = {}) {
  const drafts = path.join(workspace, 'drafts'), receipts = path.join(workspace, 'installed');
  regularDir(workspace);
  regularDir(drafts);
  regularDir(receipts);

  function locations(id) {
    if (!validId(id)) throw new InputError('Mod ID 无效。');
    return { draft: path.join(drafts, id + '.json'), receipt: path.join(receipts, id + '.json'), target: path.join(plugins, id) };
  }
  function state(id) {
    const { receipt, target } = locations(id);
    if (!fs.lstatSync(target, { throwIfNoEntry: false })) return { status: 'none' };
    const signed = fs.existsSync(receipt) && json(receipt);
    if (!signed?.digest || signed.digest !== fingerprint(target)) return { status: 'external' };
    return { status: 'installed', revision: signed.revision };
  }
  function read(id) {
    const { draft } = locations(id);
    if (!fs.existsSync(draft)) throw new InputError('找不到该 Mod。', 404);
    const mod = json(draft);
    if (mod.id !== id) conflict('草稿编号不一致，请检查工作区。');
    return mod;
  }
  function list() {
    return fs.readdirSync(drafts).filter(f => f.endsWith('.json') && validId(f.slice(0,-5)))
      .map(f => read(f.slice(0,-5))).sort((a,b) => b.updated - a.updated)
      .map(mod => ({ ...mod, install: state(mod.id) }));
  }
  function save(input) {
    assertValid(input);
    const { id, name, versions, ops, edits, bondEdits, revision } = input;
    const { draft } = locations(id);
    const current = fs.existsSync(draft) ? read(id) : null;
    if ((current?.revision ?? 0) !== revision) conflict('该 Mod 已在其他窗口修改或 ID 已使用，请先刷新。');
    if (!current && state(id).status === 'external') conflict('游戏已有同名插件，请换一个 Mod ID。');
    const mod = { id, name: name.trim(), versions, ops, edits: edits || [], bondEdits: bondEdits || [], revision: revision + 1, updated: Date.now() };
    fileWrite(draft, mod);
    return { ...mod, install: state(id) };
  }
  function publish(id, revision, action) {
    const mod = read(id);
    if (mod.revision !== revision) conflict('当前草稿不是最新版本，请刷新后再操作。');
    const { receipt, target } = locations(id);
    const installing = action === 'install', removing = action === 'uninstall';
    if (installing || removing) {
      regularDir(plugins);
      if (state(id).status === 'external') conflict('该目录由其他程序创建或修改，未覆盖任何文件。');
    }
    const archive = () => {
      const store = path.join(plugins, '_operator-studio-backups');
      regularDir(store);
      const archived = path.join(store, id + '-' + Date.now() + '-' + randomUUID().slice(0, 8));
      fs.renameSync(target, archived);
      return archived;
    };
    if (removing) {
      if (state(id).status !== 'installed') conflict('当前没有可撤下的安装版本。');
      archive();
      fs.unlinkSync(receipt);
      return { install: state(id) };
    }
    const stage = fs.mkdtempSync(path.join(installing ? plugins : workspace, '_build-'));
    const dir = path.join(stage, id);
    try {
      const { results } = build(mod, dir);
      if (action === 'zip') return zipPlugin(dir);
      if (installing) {
        const digest = fingerprint(dir);
        if (!digest) throw new InputError('安装包文件不完整。');
        const previous = state(id);
        if (previous.status === 'external') conflict('插件已被外部修改，已停止安装。');
        const backup = previous.status === 'installed' ? archive() : null;
        try {
          fs.renameSync(dir, target);
          fileWrite(receipt, { revision, digest });
        } catch (error) {
          if (!fs.existsSync(dir)) fs.renameSync(target, dir);
          if (backup) fs.renameSync(backup, target);
          throw error;
        }
      }
      return { results, install: state(id) };
    } finally {
      fs.rmSync(stage, { recursive: true, force: true });
    }
  }
  return { list, save, publish };
}
