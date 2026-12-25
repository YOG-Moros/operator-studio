import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { fields, forms, validate, customId, periodState } from './web/model.js';

export const here = path.dirname(fileURLToPath(import.meta.url));
export const root = path.resolve(process.env.SP_GAME_DIR || path.join(here, '..', 'Stronghold-Protocol'));
if (!fs.existsSync(path.join(root, 'server/studio/templates/operator.js'))) {
  throw Error('找不到游戏。请设置 SP_GAME_DIR 指向 Stronghold-Protocol 文件夹。');
}
const load = rel => import(pathToFileURL(path.join(root, rel)).href);
const { getVersionData } = await load('server/data.js');
const { cultivateMul, CULTIVATE_DEFAULT } = await load('shared/potential.js');
const { VERSIONS, LOBBY_DEFAULT_VERSION } = await load('shared/versions.js');
const { officialKitKey, officialKit } = await load('server/sim/content/index.js');
const { createPlugin, templateById } = await load('server/studio/templates/index.js');
const { operatorRecord } = await load('server/studio/templates/operator.js');
const { packPlugin, zipPlugin } = await load('server/plugins/pack.js');
const { buildContentSet } = await load('server/plugins/contentSet.js');
const { diyRecord, checkDiyPick } = await load('shared/diy.js');
const { statusKey } = await load('shared/standIn.js');
const { expandRecords } = await load('shared/plugins/records.js');
const { GameData } = await load('server/match/gamedata.js');
const { APP_VERSION } = await load('shared/constants.js');
export { zipPlugin };

const assets = JSON.parse(fs.readFileSync(path.join(root, 'data/assets.json'), 'utf8'));
const data = new Map(VERSIONS.map(v => [v.id, getVersionData(v.id)]));
const versions = VERSIONS.map(({ id, label }) => ({ id, label, boost: cultivateMul(data.get(id).effects, CULTIVATE_DEFAULT) }))
  .sort((a,b) => b.id.slice(0,4).localeCompare(a.id.slice(0,4)) || a.label.indexOf('上') - b.label.indexOf('上'));
const records = new Map(), byPeriod = new Map(), branches = new Map(), templates = [], periods = [];
const clone = value => value == null ? value : JSON.parse(JSON.stringify(value));
const slots = d => Object.entries(d.backups.diy.slots).flatMap(([id,s]) => [d.chess[id], d.chess[s.goldenId]]);
const visible = c => c.visible && !c.isGolden && !c.isDiy && !c.isHidden;
const byChar = new Map();
const statsOf = c => ({ stats: Object.fromEntries(Object.keys(fields).map(k => [k, c.stats?.[k]])), grid: clone(c.rangeGrid) });
const skillView = (s, active = false) => ({ skillId: s.skillId, index:s.index, name: s.name, description: s.desc, icon: assets.skills[s.iconId] || assets.skills[assets.skillsById[s.skillId]],
  cost: s.spCost, init: s.initSp, duration: s.duration, active, spCost: s.spCost, initSp: s.initSp, bb: clone(s.bb || {}) });
const talentView = t => ({ index: t.index, name: t.name, description: t.desc, bb: clone(t.bb || {}) });
const skillsOf = c => (c.skills || []).map(s => skillView(s, s.skillId === c.skill?.skillId));
const formView = c => ({ ...statsOf(c), skills: skillsOf(c), talents: (c.talents || []).map(talentView) });
const byElite = entries => entries.sort((a,b) => (a[1].status?.level ?? 0) - (b[1].status?.level ?? 0)
  || (a[1].status?.skillLevel ?? 0) - (b[1].status?.skillLevel ?? 0)
  || (a[1].status?.equipLevel ?? 0) - (b[1].status?.equipLevel ?? 0));


function indexRecord(ref) {
  const {version, charId:char, normal:c, elite, sourceType} = ref;
  const key = version + ':' + (sourceType==='shop' ? '' : 'diy:') + char;
  const art = assets.chars[char] || {};
  const entry = { key, version, char, name:c.name, en:c.appellation, tier:c.tier || c.rarity, rarity:c.rarity,
    profession:c.profession, sub:c.subProfessionId, position:c.position, sourceType, generic:!ref.kit,
    avatar:art.avatar, portrait:art.portrait || art.avatar, promoted:art.portraitE2 || art.portrait || art.avatar,
    forms:{ normal:formView(c), elite:formView(elite) }, skills:{ normal:skillsOf(c), elite:skillsOf(elite) } };
  branches.set(entry.sub,{job:c.profession,id:entry.sub,name:c.subProfessionName || entry.sub,position:c.position});
  records.set(key,ref);
  byPeriod.get(version).set(char,ref);
  templates.push(entry);
  if (!byChar.has(char)) byChar.set(char,[]);
  byChar.get(char).push(entry);
}
for (const { id:version } of versions) {
  const d = data.get(version), {units,diy} = d.backups;
  byPeriod.set(version,new Map());
  const shop = Object.values(d.chess).filter(c=>!c.isGolden&&!c.isDiy);
  const tags = {}, tiers = {};
  // Retired slots may have the same charId as a visible pair. Always display the live pair.
  for (const c of shop.sort((a,b)=>Number(visible(b))-Number(visible(a)))) {
    const charId=c.charId, elite=d.chess[c.goldenId];
    if (!charId || !elite) throw Error('缺少棋子形态 ' + c.chessId);
    if (byPeriod.get(version).has(charId)) continue;
    const kit=officialKitKey(c,d);
    if (!kit || !officialKit(kit)) throw Error('缺少技能 '+c.name);
    indexRecord({version,charId,d,normal:c,elite,sourceType:'shop',kit});
    tags[charId]=c.bonds;
    tiers[charId]=c.tier;
  }
  for (const [charId,unit] of Object.entries(units)) {
    const entries=byElite(Object.entries(unit.forms));
    const normal=entries.find(([,f])=>!f.status.equipLevel) || entries[0], elite=entries.at(-1);
    const view=([,f])=>({...unit,...f,skill:f.skills[0]});
    indexRecord({version,charId,d,normal:view(normal),elite:view(elite),normalKey:normal[0],eliteKey:elite[0],
      sourceType:'diy',kit:officialKit(charId)?charId:null});
    if (diy.operators[charId]) tags[charId]=diy.operators[charId].bonds;
  }
  const bonds=Object.entries(d.bonds).map(([id,b])=>({id,name:b.name,desc:b.desc,bb:clone(b.bb||{}),
    thresholds:b.thresholds,icon:assets.bonds[id]}));
  periods.push({id:version,bonds,tags,tiers,defaultOperators:shop.filter(visible).map(c=>c.charId),
    ownedPool:diy.ownedPool,prototypes:diy.prototypes,shopCandidates:Object.keys(tiers)});
}
const operators=[...byChar.values()].map(rows=>{
  const primary=rows.find(t=>t.sourceType==='shop'&&t.version===LOBBY_DEFAULT_VERSION)
    || rows.find(t=>t.sourceType==='shop') || rows[0];
  const add=rows.find(t=>t.sourceType==='diy');
  const {version,...entry}=primary;
  return {...entry,periods:rows.map(t=>t.version),addKey:add?.key,canAdd:!!add};
});
export const catalog={app:APP_VERSION,versions,defaultVersion:LOBBY_DEFAULT_VERSION,templates,operators,periods,
  branches:[...branches.values()],bonds:periods.flatMap(p=>p.bonds),icons:assets.prof.icon};
export class InputError extends Error {
  constructor(message, status = 400) { super(message); this.status = status; }
}
export function assertValid(mod, publishing = false) {
  const errors = validate(mod, catalog, publishing);
  if (errors.length) throw new InputError(errors.join('\n'));
}

function options(mod, o) {
  const { d, normal } = records.get(o.source);
  return { id: mod.id, name: mod.name, data: d, target: { kind: 'operator', key: normal.charId },
    options: { operatorName: o.name.trim(), tier: o.tier, rarity: o.rarity, profession: o.profession,
      subProfessionId: o.sub, position: o.position, bonds: [] } };
}


// The template only supplies ability and appearance. Admission to a period is handled below.
export function makeRecord(mod,o) {
  const ref=records.get(o.source), base=ref.normal, elite=ref.elite;
  const r=operatorRecord(options(mod,o));
  r.as='diy';
  // Keep empty chess metadata so records.js does not assign its fallback bond.
  // The DIY branch still skips shop chess when `as` is `diy`.
  r.chess={tier:o.tier,bonds:[]};
  r.charId=customId(mod,o);
  r.kit=ref.kit ? {ref:ref.kit} : 'generic';
  r.subProfessionName=branches.get(o.sub)?.name || o.sub;
  r.art.assets={avatar:base.assets.avatar,avatarGolden:elite.assets.avatarGolden || elite.assets.avatar,
    portrait:base.assets.portrait,portraitGolden:elite.assets.portraitGolden || elite.assets.portrait,spine:base.assets.spine};
  r.canHitFly=base.canHitFly;
  if (base.projectile) r.projectile=base.projectile;
  if (typeof base.targetPriority==='string') r.targetPriority=base.targetPriority;
  for (const which of Object.keys(forms)) {
    const src=ref[which], form=r.forms[which], desired=o.forms[which];
    form.stats={...src.stats,...desired.stats};
    form.rangeGrid=desired.grid;
    form.attackKind=src.attackKind;
    form.dmgType=src.dmgType;
    form.trait=clone(src.trait);
    form.skills=src.skills.map((s,i)=>{
      const skill=clone(s);
      delete skill.isDefault;
      if (!ref.kit) skill.skillId='skx_'+mod.id.replaceAll('-','_')+'_'+o.id+'_'+i;
      skill.default=s.skillId===src.skill.skillId;
      return skill;
    });
    form.talents=clone(src.talents||[]);
    if (src.placeOnRanged && o.position==='MELEE') form.placeOnRanged=true;
  }
  r.skills=r.forms.normal.skills;
  return r;
}
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const getAt=(o,path)=>path.reduce((a,k)=>a?.[k],o);
const namedId=(mod,prefix,suffix)=>prefix+'_x_'+mod.id.replaceAll('-','_')+'_'+suffix;

// Keep DIY variants in backups.tokens. Their default sources may legitimately be empty
// when only one non-default skill operates the summon. Retain bySkill for getDiyToken.
function addSummons(mod,o,ref,charId,d,version,units,backupTokens,officialTokens) {
  const tokenIds=[...new Set([ref.normal,ref.elite].flatMap(f=>f.tokens || []))];
  if (!tokenIds.length) return;
  const patches={};
  for (const slot of slots(d)) {
    const status=statusKey(slot.status);
    if (patches[status]) continue;
    const base=slot.isGolden ? ref.elite : ref.normal;
    const src=ref.d.backups.units[ref.charId]?.forms[status] || base;
    // A summon may have been removed from an older season's data table. Keep the
    // operator usable in that version and omit only the unavailable summon reference.
    const keys=(base.tokens || []).filter(id=>d.backups.tokens[id] || d.tokens[id]);
    const f=patches[status]={tokens:keys,displayTokens:base.displayTokens || keys};
    for (const id of keys) {
      const token=d.backups.tokens[id] || d.tokens[id] || ref.d.backups.tokens[id] || ref.d.tokens[id];
      const targetRef=byPeriod.get(version)?.get(ref.charId);
      const owner=targetRef?.normal?.chessId && token?.variants?.[targetRef.normal.chessId]
        ? targetRef.normal.chessId : src.chessId || ref.charId+'@'+statusKey(src.status);
      const variant=token?.variants?.[owner] || token?.variants?.[base.chessId || ref.charId+'@'+statusKey(base.status)] || Object.values(token?.variants || {})[0];
      if (!variant) throw new InputError(o.name+' · 召唤物缺少对应形态 '+id);
      const newOwner=charId+'@'+status;
      const copy=clone(variant);
      if(!Array.isArray(copy.sources)||!copy.sources.length) {
        copy.sources=[...new Set(Object.values(copy.bySkill||{}).flatMap(x=>Array.isArray(x?.sources)?x.sources:[]))];
        if(!copy.sources.length) copy.sources=['skill'];
      }
      if (d.backups.tokens[id]) {
        const target=backupTokens[id] ??= {variants:{}};
        target.variants[newOwner]=copy;
      } else {
        const target=officialTokens[id] ??= {variants:{}};
        target.variants[newOwner]=copy;
      }
    }
  }
  units[charId]={forms:patches};
}

// Compare against the displayed template first. A name change must never replace another
// season's training values, tier, default skill, module bonuses or other untouched fields.
function editOfficial(e,ref,write) {
  const template=templates.find(t=>t.key===e.source);
  const patch=(file,id,prefix,base)=> (path,value)=>write(file,id,[...prefix,...path],value,getAt(base,path));
  function identity(set) {
    for (const [key,k] of Object.entries({name:'name',profession:'profession',sub:'subProfessionId',position:'position',rarity:'rarity'})) {
      if (e[key]!==template[key]) set([k],key==='name'?e.name.trim():e[key]);
    }
    if(e.sub!==template.sub) set(['subProfessionName'],branches.get(e.sub).name);
  }
  function form(which,base,set) {
    const desired=e.forms[which], initial=template.forms[which];
    for (const k of Object.keys(fields)) if (desired.stats[k]!==initial.stats[k]) {
      set(['stats',k],desired.stats[k]);
      if (base.statsBase?.[k]!==undefined) set(['statsBase',k],base.statsBase[k]+desired.stats[k]-base.stats[k]);
    }
    if (!same(desired.grid,initial.grid)) set(['rangeGrid'],desired.grid);
    for (const collection of ['skills','talents']) {
      for (const [i,entry] of (desired[collection] || []).entries()) {
        const prev=initial[collection][i];
        if(!prev) continue;
        const isSkill=collection==='skills';
        const match=t=>isSkill ? t.skillId===prev.skillId : t.index===prev.index && t.name===prev.name;
        const idx=base[collection]?.findIndex(match);
        if(!(idx>=0)) continue;
        const update=(keys,value)=>{
          if (value===undefined || same(value,getAt(prev,keys))) return;
          set([collection,idx,...keys],value);
          if(isSkill && base.skill && match(base.skill)) set(['skill',...keys],value);
          if(!isSkill) {
            const bi=base.talentsBase?.findIndex(match);
            if(bi>=0)set(['talentsBase',bi,...keys],value);
          }
        };
        if(isSkill) for(const k of ['spCost','duration','initSp']) update([k],entry[k]);
        for(const k of Object.keys(prev.bb))update(['bb',k],entry.bb?.[k]);
      }
    }
  }
  if (ref.sourceType==='shop') {
    for(const base of Object.values(ref.d.chess).filter(c=>c.charId===ref.charId&&!c.isDiy)){
      const set=patch('chess',base.chessId,[],base);
      identity(set);
      form(base.isGolden?'elite':'normal',base,set);
    }
  } else {
    const unit=ref.d.backups.units[ref.charId], prefix=['units',ref.charId];
    identity(patch('backups',undefined,prefix,unit));
    const meta=ref.d.backups.diy.operators[ref.charId];
    if(meta)identity(patch('backups',undefined,['diy','operators',ref.charId],meta));
    for (const [key,base] of Object.entries(unit.forms)) {
      form(base.status.equipLevel>0?'elite':'normal',base,patch('backups',undefined,[...prefix,'forms',key],base));
    }
  }
}

// A shop pair for a custom unit is opt-in per season. Use the game's own economy and expansion.
function shopPair(mod,o,ref,record,d,tier,bonds,emit,officialTokens) {
  const entry={...record,as:'chess',chess:{tier,bonds}};
  const input={config:{economy:d.config.economy},chess:{},bonds:Object.fromEntries(bonds.map(id=>[id,{members:[],visibleMembers:[]}]))};
  const result=expandRecords(input,[clone(entry)],{pluginId:mod.id});
  if(result.problems.length)throw new InputError(o.name+' · '+result.problems[0].message);
  const pair=Object.values(result.data.chess);
  const ids=[...new Set([ref.normal,ref.elite].flatMap(f=>f.tokens||[]))];
  for(const c of pair) {
    const src=c.isGolden?ref.elite:ref.normal;
    const map=id=>id;
    c.tokens=src.tokens.map(map);
    for(const s of [c.skill,...c.skills])if(s.overrideTokenKey)s.overrideTokenKey=map(s.overrideTokenKey);
    for(const t of [...c.talents,...(c.talentsBase||[])])if(t.tokenKey)t.tokenKey=map(t.tokenKey);
    for(const id of src.tokens){
      const orig=d.tokens[id];
      if(!orig) throw new InputError(o.name+' · 含召唤物的干员无法加入该期默认商店：游戏没有可用的商店召唤物记录 '+id);
      const variant=clone(orig.variants[src.chessId||ref.charId+'@'+statusKey(src.status)] || Object.values(orig.variants||{})[0]);
      if(!variant) throw new InputError(o.name+' · 召唤物缺少对应形态 '+id);
      if(!Array.isArray(variant.sources)||!variant.sources.length) {
        variant.sources=[...new Set(Object.values(variant.bySkill||{}).flatMap(x=>Array.isArray(x?.sources)?x.sources:[]))];
        if(!variant.sources.length) variant.sources=['skill'];
      }
      const token=officialTokens[id]??={variants:{}};
      token.variants[c.chessId]=variant;
    }
  }
  for(const value of pair) emit({op:'add',file:'chess',id:value.chessId,value});
  return pair[0].baseId;
}

function periodPatches(mod,period,entries) {
  const version=period.id, d=data.get(version), refs=byPeriod.get(version), ops=[];
  const emit=op=>ops.push({...op,version});
  const write=(file,id,path,value,original)=>{
    if (value===undefined || original===undefined || same(value,original)) return;
    emit({op:'set',file,...(id?{id}:{}),path,value:clone(value)});
  };
  const changes=new Set();
  for (const e of mod.edits||[]) {
    if((e.version&&e.version!==version)||!refs.has(e.char)) continue;
    const before=ops.length;
    editOfficial(e,refs.get(e.char),write);
    if(ops.length>before)changes.add(e.char);
  }
  const state=periodState(mod,period);
  const {defaultOperators,ownedPool,operatorBonds,tiers,effects}=state;
  const units={}, tokens={}, officialTokens={}, meta={}, additions=[];
  const removePick=id=>emit({op:'remove',file:'backups',path:['diy','ownedPool'],match:id});
  for (const [index,o] of mod.ops.entries()) {
    const entry=entries[index], id=entry.charId, ref=records.get(o.source);
    const bonds=operatorBonds[o.id]||[];
    meta[id]={bonds};
    if(!ownedPool.includes(o.id)) removePick(id);
    addSummons(mod,o,ref,id,d,version,units,tokens,officialTokens);
    if(defaultOperators.includes(o.id)) {
      const chessId=shopPair(mod,o,ref,entry,d,tiers[o.id],bonds,emit,officialTokens);
      additions.push({chessId,bonds});
    }
  }
  for(const id of period.ownedPool) if(!ownedPool.includes(id)) removePick(id);
  for(const [charId,bonds] of Object.entries(operatorBonds)) {
    if(same(bonds,period.tags[charId]))continue;
    if(d.backups.diy.operators[charId])meta[charId]={bonds};
  }
  if(Object.keys(units).length)emit({op:'merge',file:'backups',path:['units'],value:units});
  if(Object.keys(tokens).length)emit({op:'merge',file:'backups',path:['tokens'],value:tokens});
  for(const [id,value] of Object.entries(officialTokens))emit({op:'merge',file:'tokens',id,path:[],value});
  if(Object.keys(meta).length)emit({op:'merge',file:'backups',path:['diy','operators'],value:meta});
  const changedPairs=[];
  for(const charId of period.shopCandidates) {
    const ref=refs.get(charId), on=defaultOperators.includes(charId), was=visible(ref.normal);
    const tags=operatorBonds[charId] ?? ref.normal.bonds;
    if(on===was && same(tags,ref.normal.bonds)) continue;
    for (const c of [ref.normal,ref.elite]) {
      if (on!==was) {
        write('chess',c.chessId,['visible'],on,c.visible);
        write('chess',c.chessId,['isHidden'],!on,c.isHidden);
      }
      write('chess',c.chessId,['bonds'],tags,c.bonds);
    }
    changedPairs.push({chessId:ref.normal.chessId,bonds:tags,visible:on,was:ref.normal.bonds});
  }
  for(const [id,b] of Object.entries(d.bonds)) {
    const fields=effects[id]||{}, effect=d.effects[b.effectId];
    const set=(key,value)=>write('bonds',id,[key],value,b[key]);
    set('name',fields.name);
    set('desc',fields.desc);
    if(fields.desc!==undefined && fields.desc!==b.desc)set('descRaw',fields.desc);
    if(fields.thresholds && !same(fields.thresholds,b.thresholds)) {
      set('thresholds',fields.thresholds);
      set('activeCount',fields.thresholds[0]);
      if(same(b.phaseCounts,b.thresholds))set('phaseCounts',fields.thresholds);
      for(const k of ['displayThresholds','phaseCounts'])if(same(effect?.[k],b.thresholds))
        write('effects',b.effectId,[k],fields.thresholds,effect[k]);
    }
    for(const [k,n] of Object.entries(fields.bb||{})){
      if(n===b.bb[k])continue;
      write('bonds',id,['bb',k],n,b.bb[k]);
      for(const [i,buff] of (effect?.buffs||[]).entries())if(buff.bb?.[k]===b.bb[k])
        write('effects',b.effectId,['buffs',i,'bb',k],n,buff.bb[k]);
    }
    for(const key of ['members','visibleMembers']) {
      const members=new Set(b[key]);
      for(const pair of changedPairs) {
        if(!pair.bonds.includes(id)&&!pair.was.includes(id))continue;
        if(pair.bonds.includes(id)&&(key==='members'||pair.visible))members.add(pair.chessId);
        else members.delete(pair.chessId);
      }
      for(const pair of additions)if(pair.bonds.includes(id))members.add(pair.chessId);
      set(key,[...members]);
    }
  }
  return {ops,state,edits:changes.size};
}

// A patch identical across all targets needs no version filter (vanilla 0.4.2).
function combine(groups) {
  const strings=groups.map(group=>JSON.stringify(group.ops.map(({version,...op})=>op)));
  return strings.every(s=>s===strings[0]) ? JSON.parse(strings[0]) : groups.flatMap(group=>group.ops);
}
function compile(mod,entries) {
  return mod.versions.map(version=>periodPatches(mod,periods.find(p=>p.id===version),entries));
}
export function patchOperations(mod) {
  return combine(compile(mod,mod.ops.map(o=>makeRecord(mod,o))));
}
const writeFile=(file,value)=>fs.writeFileSync(file,JSON.stringify(value)+'\n',{flag:'wx'});
export function build(mod,dir) {
  assertValid(mod,true);
  const seed=mod.ops[0]||mod.edits?.[0]||{...operators[0],source:operators[0].key};
  const {manifest}=createPlugin(templateById('operator'),options(mod,seed));
  const entries=mod.ops.map(o=>makeRecord(mod,o)), groups=compile(mod,entries);
  const patches=combine(groups);
  if(!entries.length&&!patches.length)throw new InputError('所选期数没有实际改动。请修改数据或调整目标期数。');
  const scoped=patches.some(o=>o.version);
  if(scoped&&!fs.readFileSync(path.join(root,'server/plugins/contentSet.js'),'utf8').includes('op.version === version'))
    throw new InputError('游戏尚未支持按期加载补丁。请在工作台目录运行 node compatibility.mjs --apply 后重启。');
  manifest.versions=mod.versions;
  manifest.version='1.0.'+mod.revision;
  delete manifest.operators;
  manifest.data=[];
  manifest.permissions=[];
  fs.mkdirSync(path.join(dir,'data'),{recursive:true});
  if (entries.length) {
    manifest.data.push('data/operators.json');
    manifest.permissions.push('data.add');
    writeFile(path.join(dir,'data/operators.json'),{records:1,entries});
  }
  if (patches.length) {
    manifest.data.push('data/patch.json');
    manifest.permissions.push('data.patch');
    writeFile(path.join(dir,'data/patch.json'),{patch:1,ops:patches});
  }
  writeFile(path.join(dir,'plugin.json'),manifest);
  const packed = packPlugin(dir);
  const issues = [...packed.build.issues, ...(packed.check?.issues || [])];
  if (!packed.check?.plugin || issues.length) throw new InputError('游戏打包检查未通过\n' +
    issues.map(e => [e.code, e.text || e.message || e.params?.detail].join(' ')).join('\n'));
  const plugin = packed.check.plugin;
  const registry = { plugin: id => id === mod.id ? plugin : null };
  const results = [], errors = [];
  for (const version of mod.versions) {
    const label = versions.find(v => v.id === version).label;
    const result = buildContentSet({ registry, ids: [mod.id], version, checkDataOnly: true });
    if (result.problems?.length) {
      for (const p of result.problems.slice(0, 3)) errors.push([label, p.code, p.path, p.message || p.text].join(' '));
      continue;
    }
    const playable=new GameData(result.data,Object.keys(result.data.config.modes)[0]);
    const group=groups[mod.versions.indexOf(version)], state=group.state;
    const raw=result.data;
    for(const [i,entry] of entries.entries()) {
      const id=entry.charId,local=mod.ops[i].id;
      const inShop=state.defaultOperators.includes(local), inDiy=state.ownedPool.includes(local);
      const live=playable.visibleChess.some(key=>raw.chess[key].charId===id);
      if(live!==inShop||(!inShop&&Object.values(raw.chess).some(c=>c.charId===id))
        ||raw.backups.diy.ownedPool.includes(id)!==inDiy||!same(raw.backups.diy.operators[id].bonds,state.operatorBonds[local]||[]))
        errors.push(label+' · '+entry.name+' 关联校验失败。');
      if(inDiy)for(const slot of Object.keys(raw.backups.diy.slots)){
        const pick={charId:id,skillIndex:entry.forms.normal.skills.find(s=>s.default).index};
        if(!checkDiyPick(slot,pick,raw).ok || [false,true].some(elite=>{
          const rec=diyRecord(slot,pick,{elite,data:raw});
          return !rec||rec.stats.atk!==entry.forms[elite?'elite':'normal'].stats.atk;
        })){errors.push(label+' · '+entry.name+' 无法正确装入自选编队。');break;}
      }
    }
    for(const op of group.ops)if(op.op==='set' && !same(getAt(raw[op.file],op.id?[op.id,...op.path]:op.path),op.value)){
      errors.push(label+' · '+op.file+'.'+op.path.join('.')+' 校验失败。');break;
    }
    results.push({version,label,count:entries.length,edits:group.edits,
      diy:mod.ops.filter(o=>state.ownedPool.includes(o.id)).length,shop:mod.ops.filter(o=>state.defaultOperators.includes(o.id)).length,
      bonds:(mod.bondEdits||[]).filter(b=>b.version===version).length,scoped});
  }
  if(errors.length)throw new InputError(errors.join('\n'));
  return {results,plugin};
}
