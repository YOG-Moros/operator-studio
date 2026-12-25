export const jobs = {
  PIONEER: '先锋', WARRIOR: '近卫', TANK: '重装', SNIPER: '狙击',
  CASTER: '术师', MEDIC: '医疗', SUPPORT: '辅助', SPECIAL: '特种'
};

export const fields = {
  maxHp: ['生命上限', 1], atk: ['攻击力', 0], def: ['防御力', 0],
  res: ['法术抗性', 0], blockCnt: ['阻挡数', 0], cost: ['部署费用', 0],
  bat: ['攻击间隔 (秒)', 0.01, 0.01], aspd: ['攻击速度', 1], respawnTime: ['再部署 (秒)', 0, 0.1],
  spRecovery: ['技力回复 / 秒', 0, 0.01], hpRecoveryPerSec: ['生命回复 / 秒', 0, 0.01], tauntLevel: ['嘲讽等级', -100]
};

export const forms = { normal: '普通', elite: '精锐' };
export const validId = id => typeof id === 'string' && /^[a-z0-9][a-z0-9-]{1,31}$/.test(id)
  && !/^(con|aux|prn|nul|com\d|lpt\d)$/.test(id);
export const defaultId = () => 'op-' + crypto.randomUUID().slice(0, 8);
export const uid = () => crypto.randomUUID().replaceAll('-', '').slice(0, 14);

export const customId = (mod,op) => 'char_x_'+mod.id.replaceAll('-','_')+'_'+op.id;
export function fromTemplate(t,id=uid()) {
  return {id,source:t.addKey || t.key,char:t.char,name:t.name+'·改',tier:t.tier,rarity:t.rarity,
    profession:t.profession,sub:t.sub,position:t.position,forms:structuredClone(t.forms)};
}
export function fromOfficialTemplate(t,id=uid()) {
  // Official edits must compare against the shared pool entry for the target
  // source.  Aggregated operators also carry addKey, which is reserved for
  // creating a DIY operator and can point at a different period record.
  return {...fromTemplate({...t,addKey:undefined},id),name:t.name,official:true};
}

// Draft assignments use a stable local id so renaming an unsaved Mod cannot orphan them.
export function periodState(mod,p) {
  const state={defaultOperators:[...p.defaultOperators],ownedPool:[...p.ownedPool,...mod.ops.map(o=>o.id)],
    operatorBonds:{...p.tags},tiers:{...p.tiers},effects:{}};
  for (const o of mod.ops) state.tiers[o.id]=o.tier;
  for (const b of mod.bondEdits||[]) if (b.version===p.id) {
    if(b.bondId) state.effects[b.bondId]=b.fields||{};
    for(const key of ['defaultOperators','ownedPool']) {
      if(Array.isArray(b[key])) {
        state[key]=[...b[key]];
        if(key==='ownedPool')for(const o of mod.ops)if(!state[key].includes(o.id))state[key].push(o.id);
      }
      const list=new Set(state[key]);
      for(const [id,on] of Object.entries(b.members?.[key]||{})) on ? list.add(id) : list.delete(id);
      state[key]=[...list];
    }
    Object.assign(state.operatorBonds,b.operatorBonds);
    Object.assign(state.tiers,b.tiers);
  }
  return state;
}
export function withoutOperator(mod,id) {
  const clean=obj=>Object.fromEntries(Object.entries(obj||{}).filter(([key])=>key!==id));
  return {...mod,ops:mod.ops.filter(o=>o.id!==id),bondEdits:(mod.bondEdits||[]).map(b=>({...b,
    operatorBonds:clean(b.operatorBonds),tiers:clean(b.tiers),
    members:Object.fromEntries(Object.entries(b.members||{}).map(([key,m])=>[key,clean(m)])),
    defaultOperators:b.defaultOperators?.filter(k=>k!==id),ownedPool:b.ownedPool?.filter(k=>k!==id)}))};
}
const invalidText = (s, n) => typeof s !== 'string' || !s.trim() || s.length > n || /[\u0000-\u001f<>]/.test(s);
export function validate(mod, catalog, publishing = false) {
  const errors = [];
  const fail = message => errors.push(message);
  const inRange = n => Number.isInteger(n) && n >= 1 && n <= 6;
  if (!validId(mod?.id)) return ['Mod ID 需要 2–32 位小写字母、数字或短横线，首位需为字母或数字。'];
  if (invalidText(mod.name, 48)) fail('请填写 Mod 名称，最长 48 个字符。');
  const versions = mod.versions;
  if (!Array.isArray(versions) || !versions.length || versions.some(id => !catalog.versions.some(v => v.id === id))
      || new Set(versions).size !== versions.length) return ['请至少选择一个有效版本。'];
  if (!Array.isArray(mod.ops) || mod.ops.length > 128) return ['单个 Mod 最多支持 128 名新增干员。'];
  const edits = Array.isArray(mod.edits) ? mod.edits : [];
  if (edits.length > catalog.operators.length) return ['单个 Mod 每名已有干员只需修改一次。'];
  const bondEdits = Array.isArray(mod.bondEdits) ? mod.bondEdits : [];
  if (bondEdits.length > 256) return ['单个 Mod 最多支持 256 项盟约期数配置。'];
  if (publishing && !mod.ops.length && !edits.length && !bondEdits.length) fail('请先添加自制干员、官方干员修改项或盟约配置。');
  const seen = new Set();

  const templates=new Map(catalog.templates.map(t=>[t.key,t]));
  const edited=new Set(), finite=v=>Number.isFinite(v)&&Math.abs(v)<=1e9;
  for (const o of [...mod.ops,...edits]) {
    if (!o || !/^[a-f0-9]{14}$/.test(o.id) || seen.has(o.id)) return ['干员编号缺失或重复。'];
    seen.add(o.id);
    if (invalidText(o.name,24)) return ['请填写干员名称，最长 24 个字符。'];
    const t=templates.get(o.source), official=edits.includes(o);
    if (!t || (official && t.char!==o.char) || (!official && t.sourceType!=='diy')) return ['新增干员必须来自物资调配处的自选编队模板。'];
    const bad=msg=>fail(o.name+' · '+msg);
    if(official) {
      if(edited.has(o.char)) bad('已有共享修改，请直接编辑原记录。');
      edited.add(o.char);
    }
    if(!inRange(o.rarity)||!inRange(o.tier))bad('请检查星级和阶级。');
    if(!catalog.branches.some(b=>b.job===o.profession&&b.id===o.sub) || !['MELEE','RANGED'].includes(o.position))bad('请检查职业、分支与部署位置。');
    for (const [key, label] of Object.entries(forms)) {
      const f = o.forms?.[key];
      for (const [k, [title, min, step]] of Object.entries(fields)) {
        const n = f?.stats?.[k];
        if (!Number.isFinite(n) || n < min || n > 1e9 || (!step && !Number.isInteger(n))) bad(label + '的' + title + '需为 ≥ ' + min + ' 的' + (step ? '数值' : '整数') + '。');
      }
      const grid = f?.grid;
      if (!Array.isArray(grid) || !grid.length || grid.length > 81 || grid.some(p =>
          !Array.isArray(p) || p.length !== 2 || !p.every(Number.isInteger) || Math.abs(p[0]) > 4 || p[1] < -3 || p[1] > 5)
          || new Set(grid.map(String)).size !== grid.length) bad('请检查' + label + '攻击范围，至少选中一格。');

      if (!official) continue;
      for (const kind of ['skills','talents']) {
        const list=f?.[kind]||[], base=t.forms[key][kind];
        if(!Array.isArray(list)||list.length!==base.length){bad(label+'技能或天赋与模板不一致。');continue;}
        for (const [i,s] of list.entries()) {
          if(!s || s.skillId!==base[i].skillId){bad('技能模板不一致。');continue;}
          if(kind==='skills')for(const k of ['spCost','initSp','duration']) {
            if(!finite(s[k]) || (s[k]<0 && !(k==='duration' && s[k]===-1))) bad(s.name+' 的技能数值无效。');
          }
          for(const [k,v] of Object.entries(base[i].bb||{}))if(typeof v==='number'&&!finite(s.bb?.[k]))bad(s.name+' 的参数 '+k+' 无效。');
        }
      }
    }
  }
  const custom=mod.ops.map(o=>o.id);
  const assignments=new Set();
  for(const b of bondEdits) {
    if(!b||!/^[a-f0-9]{14}$/.test(b.id)||seen.has(b.id))return ['盟约配置编号缺失或重复。'];
    seen.add(b.id);
    const p=catalog.periods.find(x=>x.id===b.version);
    const bond=p?.bonds.find(x=>x.id===b.bondId);
    if(!p || (b.bondId && !bond))return ['盟约或期数无效。'];
    const key=p.id+':'+(b.bondId||'');
    if(assignments.has(key))fail('同一期的盟约配置重复。');
    assignments.add(key);
    for(const [k,value] of Object.entries(b.fields||{})){
      if(!bond || !['name','desc','bb','thresholds'].includes(k))return ['盟约字段无效。'];
      if(k==='name'&&invalidText(value,48))fail('请填写盟约名称。');
      if(k==='desc'&&(typeof value!=='string'||value.length>5000))fail('盟约说明最长 5000 字。');
      if(k==='bb' && (!value || typeof value!=='object'||Object.entries(value).some(([name,n])=>!Object.hasOwn(bond.bb,name)||!finite(n))))fail('盟约效果参数无效。');
      if(k==='thresholds'&&(!Array.isArray(value)||value.length!==bond.thresholds.length||value.some((n,i)=>!Number.isInteger(n)||n<1||n>100||(i&&n<=value[i-1]))))fail('盟约激活人数须为递增正整数。');
    }
    const ids=[...Object.keys(p.tags),...custom];
    for(const [id,list] of Object.entries(b.operatorBonds||{}))if(!ids.includes(id)||!Array.isArray(list)||new Set(list).size!==list.length||list.some(k=>!p.bonds.some(x=>x.id===k)))fail('请检查该期干员和盟约标签。');
    for(const [id,n] of Object.entries(b.tiers||{}))if(!custom.includes(id)||!inRange(n))fail('商店阶级须为 1 到 6。');
    for(const [key,allowed] of [['defaultOperators',p.shopCandidates],['ownedPool',p.ownedPool]]){
      const ok=id=>allowed.includes(id)||custom.includes(id);
      if(b[key]!==undefined&&(!Array.isArray(b[key])||b[key].some(id=>!ok(id))))fail('该期干员列表无效。');
      for(const [id,on] of Object.entries(b.members?.[key]||{}))if(!ok(id)||typeof on!=='boolean')fail('该期干员关联无效。');
    }
  }
  if (publishing && !errors.length) for(const p of catalog.periods.filter(p=>versions.includes(p.id))) {
    const state=periodState(mod,p);
    for(const o of mod.ops) if(state.defaultOperators.includes(o.id)&&!state.operatorBonds[o.id]?.length)
      fail(o.name+' · 加入默认商店前，请在'+catalog.versions.find(v=>v.id===p.id).label+'设置盟约标签。');
  }
  return errors;
}
