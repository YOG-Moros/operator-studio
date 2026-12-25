import { render } from '/vendor/preact.module.js';
import { useState, useEffect, useRef } from '/vendor/hooks.module.js';
import { fromTemplate, fromOfficialTemplate, uid, defaultId, jobs, validate, validId } from './model.js';
import { html, option, icon, selected, Modal, Card, Details } from './ui.js';

const mount = document.getElementById('app');
async function api(route, data) {
  const res = await fetch('/api/' + route, data === undefined ? {} :
    {method:'POST', headers:{'Content-Type':'application/json','X-Operator-Studio':'1'}, body:JSON.stringify(data)});
  if (!res.ok) throw Error((await res.json()).error);
  if (route === 'zip') {
    const url = URL.createObjectURL(await res.blob());
    const a = document.createElement('a');
    a.href = url;
    a.download = data.id + '-1.0.' + data.revision + '.zip';
    a.click();
    setTimeout(()=>URL.revokeObjectURL(url),60000);
    return {};
  }
  return res.json();
}
const newMod = cat => ({ id:defaultId(), name:'我的干员组', ops:[], edits:[], bondEdits:[], versions:cat.versions.map(v=>v.id), revision:0, install:{status:'none'} });
const actions = { check:'版本校验', install:'安装到游戏', uninstall:'撤下 Mod', zip:'导出 ZIP' };
function BondEditor({ cat, mod, change, back }) {
  const [version, setVersion] = useState(mod.versions[0] || cat.defaultVersion);
  const period = cat.periods.find(p => p.id === version) || cat.periods[0];
  const [bondId, setBondId] = useState(period?.bonds?.[0]?.id);
  const [query, setQuery] = useState('');
  const bond = period?.bonds?.find(b => b.id === bondId) || period?.bonds?.[0];
  const stored = (mod.bondEdits || []).find(x => x.version === version && x.bondId === bond?.id);
  const current = {
    id: stored?.id || uid(), version, bondId: bond?.id,
    fields: { name: bond?.name || '', desc: bond?.desc || '', ...(stored?.fields || {}), bb: { ...(bond?.bb || {}), ...(stored?.fields?.bb || {}) } },
    operatorBonds: { ...(period?.tags || {}), ...(stored?.operatorBonds || {}) },
    tiers: { ...(period?.tiers || {}), ...(stored?.tiers || {}) },
    defaultOperators: stored?.defaultOperators ? [...stored.defaultOperators] : [...(period?.defaultOperators || [])],
    ownedPool: stored?.ownedPool ? [...stored.ownedPool] : [...(period?.ownedPool || [])]
  };
  const update = patch => change({bondEdits:[...(mod.bondEdits || []).filter(x=>!(x.version===version&&x.bondId===bond?.id)), {...current,...patch}]});
  const toggleList = (key, charId) => { const set = new Set(current[key] || []); set.has(charId) ? set.delete(charId) : set.add(charId); update({[key]:[...set]}); };
  const toggleBond = charId => { const map = {...(current.operatorBonds || {})}; const list = new Set(map[charId] || []); list.has(bond.id) ? list.delete(bond.id) : list.add(bond.id); map[charId] = [...list]; update({operatorBonds:map}); };
  const ids = new Set([...(Object.keys(period?.tags || {})), ...(period?.shopCandidates || []), ...(period?.ownedPool || [])]);
  const byTemplate = (catalog, key) => catalog.templates.find(t=>t.key===key) || catalog.operators.find(t=>t.key===key || t.addKey===key);
  const official = (cat.operators || []).filter(o => ids.has(o.char));
  const custom = (mod.ops || []).map(op => ({...op, custom:true, char:op.id, en:byTemplate(cat,op.source)?.en || '', tier:current.tiers?.[op.id] || op.tier}));
  const all = [...official, ...custom];
  const pool = all.filter(o => (o.name || '').includes(query) || o.en?.toLowerCase().includes(query.toLowerCase())).slice(0,180);
  const shopAllowed = o => o.custom || period?.shopCandidates?.includes(o.char);
  const poolAllowed = o => o.custom || period?.ownedPool?.includes(o.char);
  const tierOptions = [1,2,3,4,5,6];
  return html`<section class="bond-editor">
    <div class="bond-head"><div><h2>盟约配置</h2><p class="hint">盟约标签、盟约效果、该期默认干员和自选编队在这里按期管理。干员本体数据保持独立。</p></div><button onClick=${back}>返回干员池</button>
      <div class="bond-selects"><label>策划期<select value=${version} onChange=${e=>{setVersion(e.currentTarget.value);const p=cat.periods.find(x=>x.id===e.currentTarget.value);setBondId(p?.bonds?.[0]?.id);}}>${mod.versions.map(id=>option(id,cat.versions.find(v=>v.id===id)?.label || id))}</select></label>
      <label>盟约<select value=${bond?.id} onChange=${e=>setBondId(e.currentTarget.value)}>${period?.bonds?.map(b=>option(b.id,b.name))}</select></label></div></div>
    <div class="bond-fields"><label>盟约标签<input value=${current.fields?.name || bond?.name || ''} onInput=${e=>update({fields:{...(current.fields||{}),name:e.currentTarget.value}})}/></label>
      <label class="wide">盟约效果<textarea rows="3" value=${current.fields?.desc || bond?.desc || ''} onInput=${e=>update({fields:{...(current.fields||{}),desc:e.currentTarget.value}})}/></label>
      <div class="blackboard-fields"><b>盟约黑板参数</b>${Object.entries(bond?.bb || {}).map(([key,value])=>html`<label>${key}<input type="number" step="any" value=${current.fields?.bb?.[key] ?? value} onInput=${e=>update({fields:{...(current.fields||{}),bb:{...(current.fields?.bb||{}),[key]:Number(e.currentTarget.value)}}})}/></label>`)}</div></div>
    <div class="bond-filter"><input class="search" placeholder="搜索干员" value=${query} onInput=${e=>setQuery(e.currentTarget.value)}/><span class="hint">列表中的默认干员和自选编队会覆盖本期原始列表。新增干员默认只在自选编队中，勾选默认商店后才会生成商店棋子。</span></div>
    <div class="bond-columns"><div><h3>该期默认商店 <small>${(current.defaultOperators || []).length} · 覆盖本期列表</small></h3><div class="bond-roster">${pool.filter(shopAllowed).map(o=>html`<div class="bond-row"><button class=${selected((current.defaultOperators || []).includes(o.char))} onClick=${()=>toggleList('defaultOperators',o.char)}>${o.name}${o.custom && html`<small>· 自制</small>`}</button>${o.custom && html`<select aria-label=${o.name+'商店阶级'} value=${current.tiers?.[o.char] || o.tier} onChange=${e=>update({tiers:{...(current.tiers||{}),[o.char]:Number(e.currentTarget.value)}})}>${tierOptions.map(n=>option(n,'阶级 '+n))}</select>`}</div>`)}</div></div>
      <div><h3>自选编队 <small>${(current.ownedPool || []).length + custom.length} · 覆盖本期列表</small></h3><div class="bond-roster">${pool.filter(poolAllowed).map(o=>html`<button class=${selected(o.custom || (current.ownedPool || []).includes(o.char))} disabled=${o.custom} title=${o.custom?'新增干员默认加入自选编队':''} onClick=${()=>!o.custom&&toggleList('ownedPool',o.char)}>${o.name}${o.custom && html`<small>· 自制</small>`}</button>`)}</div></div>
      <div><h3>盟约标签 <small>当前盟约</small></h3><div class="bond-roster">${pool.map(o=>html`<button class=${selected((current.operatorBonds?.[o.char] || []).includes(bond?.id))} onClick=${()=>toggleBond(o.char)}>${o.name}${o.custom && html`<small>· 自制</small>`}</button>`)}</div></div></div>
  </section>`;
}
function Settings({ cat, initial, creating, submit, close, uninstall }) {
  const [config, set] = useState(initial);
  const patch = obj => set({...config,...obj});
  const selectedVersions = config.versions;
  const all = cat.versions.map(v=>v.id);
  return html`<${Modal} title=${creating?'新建 Mod':'Mod 设置'} close=${close}>
    <div class="config">
      <label>Mod 名称<input maxlength="48" value=${config.name} onInput=${e=>patch({name:e.currentTarget.value})}/></label>
      <label>Mod ID<input disabled=${!!initial.revision} value=${config.id} onInput=${e=>patch({id:e.currentTarget.value})}/></label>
      <small>${initial.revision ? '保存后 ID 固定，游戏以此识别同一个 Mod。' : '2–32 位小写字母、数字或短横线，开头不能为短横线。'}</small>
      <div class="row"><h3>目标版本</h3><button onClick=${()=>patch({versions:all})}>选择全部</button></div>
      <div class="target-checks">${cat.versions.map(v=>html`<label><input type="checkbox" checked=${selectedVersions.includes(v.id)}
        onChange=${e=>patch({versions:e.currentTarget.checked?[...selectedVersions,v.id]:selectedVersions.filter(k=>k!==v.id)})} />${v.label}</label>`)}</div>
      <p class="hint">新增干员会在勾选版本中共用一套数据。官方修改默认作用于所有勾选版本，盟约配置按期单独保存。</p>
      <div class="actions">${!creating && initial.install.status==='installed' && html`<button class="danger" onClick=${uninstall}>撤下已安装版</button>`}
        <button class="primary" disabled=${!validId(config.id)||!config.name.trim()||!selectedVersions.length} onClick=${()=>submit(config)}>${creating?'创建 Mod':'应用设置'}</button></div>
    </div>
  <//>`;
}

function App({cat, initial}) {
  const [mods, setMods] = useState(initial);
  const [mod,setMod] = useState(()=>initial[0] || newMod(cat));
  const [library,setLibrary] = useState(!mod.ops.length);
  const [focus,setFocus] = useState(mod.ops[0]?.id);
  const [chosen,setChosen] = useState(null);
  const [entryMode,setEntryMode] = useState('edit');
  const [business,setBusiness] = useState('operators');
  const [mineTab,setMineTab] = useState('ops');
  const [official,setOfficial] = useState(false);
  const [tab,setTab] = useState(0), [form,setForm] = useState('normal');
  const [dirty,setDirty] = useState(false), [show,setShow] = useState(false);
  const [dialog,setDialog] = useState(null), [busy,setBusy] = useState('');
  const [toast,setToast] = useState(''), [query,setQuery] = useState('');
  const [job,setJob] = useState('');
  const [page,setPage] = useState(1), [pageSize,setPageSize] = useState(24);
  const [compact,setCompact] = useState(false);
  const grid = useRef();
  const op = official ? (mod.edits || []).find(o=>o.id===focus) : mod.ops.find(o=>o.id===focus);
  const byKey = key => cat.templates.find(t=>t.key===key) || (cat.operators || []).find(t=>t.key===key || t.addKey===key);
  const issues = validate(mod,cat,true);
  const sourceItems = library ? (cat.operators || []).filter(t=>entryMode==='edit' || t.canAdd).sort((a,b)=>a.name.localeCompare(b.name,'zh')) : (mineTab==='edits' ? (mod.edits || []) : mod.ops);
  const matches = sourceItems.filter(o=>{
    const t = library ? o : byKey(o.source);
    const text = [o.name,t.name,t.en,t.char,jobs[o.profession],...(o.bonds || []).map(id=>cat.bonds.find(b=>b.id===id)?.name)].join(' ').toLowerCase();
    return (!job||job===o.profession) && text.includes(query.trim().toLowerCase());
  });
  const pageCount = Math.max(1, Math.ceil(matches.length / pageSize));
  const pageItems = matches.slice((page - 1) * pageSize, page * pageSize);
  const template = library ? matches.find(t=>t.key===chosen) || matches[0] : op && byKey(op.source);
  const previewTemplate = library && entryMode==='add' && template ? byKey(template.addKey || template.key) : template;
  const item = library ? template : op;
  const unsaved = dirty || !mod.revision;
  const status = mod.install.status;
  const installed = status==='installed';
  const clearFilters = () => {setJob('');setQuery('');setPage(1);if(grid.current)grid.current.scrollTop=0;};
  const close = () => setDialog(null);
  const error = message => setDialog({title:'操作未完成',message});
  const ask = (title,message,ok,run) => setDialog({title,message,ok,run});
  const switchView = lib => {setLibrary(lib);if(lib)setOfficial(false);clearFilters();setTab(0);setForm('normal');setShow(false);};
  const change = patch => {setMod(m=>({...m,...patch})); setDirty(true);};
  const edit = patch => change(official
    ? {edits:(mod.edits || []).map(o=>o.id===focus ? {...o,...patch} : o)}
    : {ops:mod.ops.map(o=>o.id===focus ? {...o,...patch} : o)});
  const save = async (project = mod) => {
    const invalid = validate(project,cat);
    if (invalid.length) throw Error(invalid[0]);
    const saved = await api('save',project);
    setMod(saved);
    setMods(list=>[saved,...list.filter(m=>m.id!==saved.id)]);
    setDirty(false);
    return saved;
  };
  async function persist(project = mod, fresh = false) {
    setBusy('正在保存');
    try {
      const m = await save(project);
      if (fresh) {setFocus(null);switchView(true);}
      close();setToast('已保存到本机 · '+m.name);
    } catch(e) {error(e.message);} finally {setBusy('');}
  }
  const selectMod = next => {
    setMod(next); setDirty(false); setOfficial(false); setMineTab('ops'); setFocus(next.ops[0]?.id);switchView(!(next.ops?.length || next.edits?.length));
  };
  const switchWhenReady = run => dirty ? ask('有未保存的改动','继续操作会丢弃当前 Mod 未保存的修改。','放弃修改',run) : run();
  function create(duplicate = false) {
    const o = duplicate ? {...structuredClone(op),id:uid(),name:op.name.slice(0,21)+'·副本'} : fromTemplate(template,uid());
    change({ops:[...mod.ops,o]});setFocus(o.id);switchView(false);setShow(true);
    setTab(0);
  }
  function editOfficial() {
    const e = fromOfficialTemplate(template,uid());
    change({edits:[...(mod.edits || []),e]}); setMineTab('edits'); setOfficial(true); setFocus(e.id); switchView(false); setMineTab('edits'); setOfficial(true); setShow(true);
  }
  function remove() {
    ask(official?'删除官方修改项':'删除自制干员','确定从「'+mod.name+'」中移除「'+op.name+'」？原始游戏数据不会改变。已安装版需要重新安装。','确认删除',async()=>{
      const ops = official ? mod.ops : mod.ops.filter(o=>o.id!==focus);
      const edits = official ? (mod.edits || []).filter(o=>o.id!==focus) : (mod.edits || []);
      try {
        await save({...mod,ops,edits});
        setFocus(official ? edits[0]?.id : ops[0]?.id);clearFilters();setShow(false);setToast('已删除并保存草稿');
      } catch(e){error(e.message);}
    });
  }
  async function publish(action) {
    if(action!=='uninstall' && issues.length) {error(issues.slice(0,8).join('\n'));return;}
    close();
    setBusy(action==='uninstall'?'正在撤下安装版':'正在校验 '+mod.versions.length+' 个版本…');
    try {
      const current = unsaved && action!=='uninstall' ? await save() : mod;
      const result = await api(action,{id:current.id,revision:current.revision});
      if (result.install) {
        setMod(m=>({...m,install:result.install}));
        setMods(list=>list.map(m=>m.id===current.id?{...m,install:result.install}:m));
      }
      if (action==='zip') setToast('校验通过，已生成 ZIP 安装包');
      else if(action==='uninstall') setToast('已撤下游戏中的 Mod，保留了草稿和安装备份。');
      else setDialog({title:action==='install'?'已安装到游戏':'版本校验通过', results:result.results, message:
        action==='install'?'刷新游戏大厅，点击右上角「原版 / 插件」，勾选「'+current.name+'」即可。关闭勾选可恢复原版，已开始的对局不变。':
        '游戏已确认每个目标版本均能加载普通卡、精锐卡和技能引用。'});
    } catch(e) {error(e.message);} finally{setBusy('');}
  }
  useEffect(()=>{
    if (!toast) return;
    const task = setTimeout(()=>setToast(''),3500);
    return ()=>clearTimeout(task);
  },[toast]);
  useEffect(()=>{ if (page > pageCount) setPage(pageCount); },[page,pageCount]);
  useEffect(()=>{
    const before = e=>{if(dirty){e.preventDefault();e.returnValue=true;}};
    const key = e=>{
      if (e.key==='Escape' && !dialog) setShow(false);
      if ((e.ctrlKey||e.metaKey) && e.key.toLowerCase()==='s') {e.preventDefault();if(!dialog&&!busy&&unsaved)persist();}
    };
    window.addEventListener('beforeunload',before);
    window.addEventListener('keydown',key);
    return ()=>{window.removeEventListener('beforeunload',before);window.removeEventListener('keydown',key);};
  });
  const warning = !library && op && issues.find(s=>s.startsWith(op.name+' · '));
  const versionName = id => cat.versions.find(v=>v.id===id)?.label;
  return html`<main class=${show?'show-panel':''}>
    <header>
      <div class="brand"><svg viewBox="0 0 42 42" fill="currentColor"><path d="M1 4h16l5 8H11l10 17 11-19h-7l-4-6h20L21 39zM15 15h12l-6 10z"/></svg>
        <div><h1>干员工作台</h1><small>OPERATOR STUDIO</small></div></div>
      <div class="workspace">
        ${icon('folder')}
        <select aria-label="当前 Mod" value=${mod.id} onChange=${e=>{const next=mods.find(m=>m.id===e.currentTarget.value);e.currentTarget.value=mod.id;if(next)switchWhenReady(()=>selectMod(next));}}>
          ${option(mod.id,mod.name)}${mods.filter(m=>m.id!==mod.id).map(m=>option(m.id,m.name))}
        </select>
        <button class="tool" title="Mod 设置" aria-label="Mod 设置" onClick=${()=>setDialog({settings:mod})}>${icon('settings')}</button>
        <button class="tool" title="新建 Mod" aria-label="新建 Mod" onClick=${()=>switchWhenReady(()=>setDialog({settings:newMod(cat),creating:true}))}>${icon('plus')}</button>
      </div>
      <div class="publish">
        <button title="校验版本" disabled=${!mod.ops.length && !(mod.edits||[]).length && !(mod.bondEdits||[]).length} onClick=${()=>publish('check')}>${icon('check')}校验</button>
        <button disabled=${!mod.ops.length && !(mod.edits||[]).length && !(mod.bondEdits||[]).length} onClick=${()=>publish('zip')}>${icon('download')}导出 ZIP</button>
        <button class="primary" disabled=${(!mod.ops.length && !(mod.edits||[]).length && !(mod.bondEdits||[]).length)||status==='external'} onClick=${()=>publish('install')}>${icon('install')}${installed?'更新安装':'安装到游戏'}</button>
      </div>
    </header>
    <div class="workspace-info">
      <button class="plain" onClick=${()=>setDialog({settings:mod})}><i class="dot"/>目标版本 <b>${mod.versions.length===cat.versions.length?'全部 '+cat.versions.length+' 个版本':mod.versions.length===1?versionName(mod.versions[0]):mod.versions.length+' 个版本'}</b> ${icon('edit')}</button>
      <span class="muted">${mod.id}</span>
      <span class=${status==='external'?'amber':''}>${installed?'已安装 v1.0.'+mod.install.revision:status==='external'?'安装目录有外部改动，禁止覆盖':'未安装'}</span>
      <span class="spacer"/>
      ${dirty ? html`<button class="plain amber" onClick=${()=>persist()}>${icon('save')}保存改动</button>` : html`<small>${mod.revision?'草稿 v1.0.'+mod.revision:'本地草稿'}</small>`}
      <button class="plain" onClick=${()=>setDialog({title:'如何使用',message:'1. 在 Mod 设置中指定名称与适用版本。\n2. 进入模板库，选择干员并新建。数值支持分别编辑普通与精锐两种形态。\n3. 按 Ctrl + S 保存草稿，可继续添加更多干员。\n4. 安装时自动保存并逐版本校验。进入游戏大厅，点右上角「原版 / 插件」勾选本 Mod。\n5. 修改后请更新安装并重新应用。撤下已安装版可在 Mod 设置中操作。'})}>${icon('help')}使用说明</button>
    </div>
    <div class=${'body '+(business==='bonds'?'bond-mode':'')}>
      ${business==='bonds' && html`<${BondEditor} cat=${cat} mod=${mod} change=${change} back=${()=>setBusiness('operators')}/>`}
      <div class=${business==='bonds'?'hidden-business':''}>
      <section class="roster">
        <div class="bar">
          <nav><button class=${selected(business==='operators' && library && entryMode==='edit')} onClick=${()=>{setBusiness('operators');setEntryMode('edit');switchView(true);}}>${icon('edit')}编辑已有干员</button>
            <button class=${selected(business==='operators' && library && entryMode==='add')} onClick=${()=>{setBusiness('operators');setEntryMode('add');switchView(true);}}>${icon('plus')}增加干员</button>
            <button class=${selected(business==='operators' && !library && mineTab==='ops')} onClick=${()=>{setBusiness('operators');switchView(false);setMineTab('ops');setOfficial(false);}}>${icon('users')}我的新增 <em>${mod.ops.length}</em></button>
            <button class=${selected(business==='operators' && !library && mineTab==='edits')} onClick=${()=>{setBusiness('operators');switchView(false);setMineTab('edits');setOfficial(true);}}>${icon('edit')}官方修改 <em>${(mod.edits||[]).length}</em></button>
            <button class=${selected(business==='bonds')} onClick=${()=>setBusiness('bonds')}>盟约配置 <em>${(mod.bondEdits||[]).length}</em></button></nav>
          ${library ? html`<div class="pool-note">统一干员池 · ${entryMode==='add'?'仅显示可作为自选编队模板的干员':'不区分盟约、阶级和来源期数'}</div>` :
            html`<button class="add" onClick=${()=>switchView(true)}>${icon('plus')}添加干员</button>`}
        </div>
        <div class="filters">
          <label class="search">${icon('search')}<input type="search" placeholder="搜索干员、职业或名称" value=${query} onInput=${e=>{setQuery(e.currentTarget.value);setPage(1)}}/></label>
          <select aria-label="职业筛选" value=${job} onChange=${e=>{setJob(e.currentTarget.value);setPage(1)}}>${option('','全部职业')}${Object.entries(jobs).map(([id,name])=>option(id,name))}</select>
        </div>
        <div class="meta">
          <span><b>${matches.length}</b> / ${sourceItems.length} 名${library?'官方干员':mineTab==='edits'?'官方修改项':'自制干员'}</span>
          ${library && html`<span class="pool-note">${entryMode==='add'?'自选编队来源':'六期统一池'}</span>`}
          <span class="spacer"/>
          <button class=${'tool '+selected(!compact)} aria-label="卡片视图" onClick=${()=>setCompact(false)}>${icon('grid')}</button>
          <button class=${'tool '+selected(compact)} aria-label="列表视图" onClick=${()=>setCompact(true)}>${icon('list')}</button>
        </div>
        <div class=${'cards '+(compact?'compact':'')} ref=${grid}>
          ${pageItems.map(o=>{
            const t = library ? (entryMode==='add' ? byKey(o.addKey || o.key) : o) : byKey(o.source);
            return html`<${Card} key=${o.key||o.id} cat=${cat} tmpl=${t} op=${o} conflict=${false} current=${o===item}
              pick=${()=>{if(library){setChosen(o.key);setOfficial(false);}else{setFocus(o.id);setOfficial(mineTab==='edits');}setShow(true);}}/>`;
          })}
          ${!matches.length && html`<div class="empty"><h2>${!library&&((mineTab==='ops'&&!mod.ops.length)||(mineTab==='edits'&&!(mod.edits||[]).length))?'还没有记录':'没有符合条件的干员'}</h2>
            <button onClick=${()=>{if(!library&&((mineTab==='ops'&&!mod.ops.length)||(mineTab==='edits'&&!(mod.edits||[]).length)))switchView(true);else {clearFilters();}}}>${!library?'前往官方库':'清除筛选'}${icon('arrow')}</button></div>`}
        </div>
        ${matches.length > 0 && html`<div class="pagination"><button disabled=${page<=1} onClick=${()=>setPage(page-1)}>上一页</button><span>第 <b>${page}</b> / ${pageCount} 页 · 共 ${matches.length} 名</span><select aria-label="每页数量" value=${pageSize} onChange=${e=>{setPageSize(Number(e.currentTarget.value));setPage(1)}}>${[12,24,48].map(n=>option(n,n+' / 页'))}</select><button disabled=${page>=pageCount} onClick=${()=>setPage(page+1)}>下一页</button></div>`}
      </section>
      ${item && previewTemplate ? html`<${Details} cat=${cat} op=${item} tmpl=${previewTemplate} edit=${library?null:edit} official=${official} allowEditOfficial=${entryMode==='edit'} tab=${tab} setTab=${setTab} form=${form} setForm=${setForm}
        versions=${mod.versions} problem=${warning} create=${()=>create()} editOfficial=${editOfficial} duplicate=${()=>create(true)} remove=${remove} save=${()=>persist()} dirty=${unsaved} back=${()=>setShow(false)}/>` :
        html`<aside class="detail waiting"><div class="empty">${icon('users')}选择干员查看详情</div></aside>`}
      </div>
    </div>
    ${busy ? html`<${Modal} title=${busy}><div class="progress"></div><//>` :
      dialog?.settings ? html`<${Settings} initial=${dialog.settings} creating=${dialog.creating} cat=${cat}
      close=${close} submit=${config=>persist(config,dialog.creating)}
      uninstall=${()=>ask('撤下已安装版','游戏将不再列出当前 Mod。工作台会保留草稿和原安装包的备份。','确认撤下',()=>publish('uninstall'))}/>` :
      dialog && html`<${Modal} title=${dialog.title} close=${close}>
        <p class="message">${dialog.message}</p>
        ${dialog.results && html`<div class="result">${dialog.results.map(r=>html`<span>${icon('check')}${r.label} · ${r.count} 名</span>`)}</div>`}
        <div class="actions"><button onClick=${close}>${dialog.run?'取消':'知道了'}</button>${dialog.run && html`<button class="danger" onClick=${()=>{close();dialog.run();}}>${dialog.ok}</button>`}</div>
      <//>`}
    ${toast && html`<div role="status" class="toast">${icon('check')}${toast}</div>`}
  </main>`;
}

try {
  const [cat,initial] = await Promise.all([api('catalog'),api('mods')]);
  mount.replaceChildren();
  render(html`<${App} cat=${cat} initial=${initial}/>`,mount);
} catch(e) {mount.textContent = '打开工作台失败。' + e.message; console.error(e);}
