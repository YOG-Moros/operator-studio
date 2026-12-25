import { h } from '/vendor/preact.module.js';
import { useEffect, useRef, useState } from '/vendor/hooks.module.js';
import htm from '/vendor/htm.module.js';
import { jobs, fields, forms } from './model.js';

export const html = htm.bind(h);
const strokes = {
  plus: 'M12 5v14M5 12h14', search: 'M18 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0M16 15l5 6',
  settings: 'M3 7h4m4 0h10M3 17h10m4 0h4M7 4h4v6H7zM13 14h4v6h-4z',
  download: 'M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5', install: 'M3 7l9-4 9 4-9 4zM3 7v10l9 4 9-4V7M12 11v10M8 5l9 4',
  check: 'M4 12l5 5L20 6', save: 'M4 3h13l4 4v14H4zM8 3v6h8V3M8 21v-8h9v8',
  trash: 'M3 6h18M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7m4-7v7',
  reset: 'M4 10a8 8 0 1 1 2 8M4 4v6h6', close: 'M5 5l14 14M5 19 19 5',
  copy: 'M8 8h12v13H8zM4 16H3V3h12v1', folder: 'M3 5h7l2 2h9v13H3z',
  book: 'M12 6Q7 3 2 5v14q5-2 10 1 5-3 10-1V5q-5-2-10 1v14',
  users: 'M16 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0M4 21v-2a8 6 0 0 1 16 0v2',
  arrow: 'M4 12h16m-6-6 6 6-6 6', back: 'M20 12H4m6-6-6 6 6 6', edit: 'M4 16l12-12 4 4-12 12H4zM13 7l4 4',
  help: 'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M9 9a3 3 0 1 1 4 3q-1 0-1 2m0 3v.1',
  grid: 'M3 3h7v7H3zm11 0h7v7h-7zM3 14h7v7H3zm11 0h7v7h-7z',
  list: 'M3 5h18M3 12h18M3 19h18'
};
export const icon = name => html`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true"><path d=${strokes[name]}/></svg>`;
export const picture = (url, cls = '', alt = '') => url ? html`<img loading="lazy" class=${cls} src=${url} alt=${alt} onError=${e => e.currentTarget.hidden = true} />` : null;
export const tag = n => html`<b class=${'tier t' + n}>${['','I','II','III','IV','V','VI'][n]}</b>`;
export const option = (id, label) => html`<option key=${id} value=${id}>${label}</option>`;
export const selected = cond => cond ? 'active' : '';
export const branch = (cat, op) => cat.branches.find(b => b.id === op.sub)?.name;
export function bondIcons(cat, op, names = false) {
  return op.bonds.map(id => {
    const b = cat.bonds.find(x => x.id === id);
    return b && html`<span key=${id} title=${b.name}>${picture(b.icon)}${names ? b.name : ''}</span>`;
  });
}
export function Modal({ title, close, children }) {
  const ref = useRef();
  useEffect(() => { const dialog = ref.current; dialog.showModal(); return () => dialog.close(); }, []);
  return html`<dialog ref=${ref} onCancel=${e=>{e.preventDefault(); close?.();}} aria-label=${title}>
    <div class="dialog-top"><h2>${title}</h2>${close && html`<button class="tool" aria-label="关闭" onClick=${close}>${icon('close')}</button>`}</div>
    <div class="dialog-body">${children}</div></dialog>`;
}

export function Card({ cat, tmpl, op, current, pick, conflict }) {
  const skill = tmpl.skills.normal.find(s=>s.active);
  return html`<button class=${'card t' + op.tier + ' ' + selected(current)} onClick=${pick} aria-label=${op.name} aria-pressed=${current}>
    <span class="card-art"><span class="fallback">${op.name.slice(0,1)}</span>${picture(tmpl.portrait,'portrait')}
      <span class="card-top"><span class="job">${picture(cat.icons[op.profession.toLowerCase()])}</span></span>
      <span class="skill-icon" title=${skill?.name}>${picture(skill?.icon)}</span>
      <span class="stars">${'★'.repeat(op.rarity)}</span>
      ${conflict && html`<span class="warning" title="与部分目标版本不兼容">!</span>`}
    </span>
    <span class="card-label"><strong>${op.name}</strong></span>
    <span class="card-stats"><small>${jobs[op.profession]} · ${tmpl.sourceLabel || ''}</small><small>ATK <b>${op.forms.normal.stats.atk}</b></small></span>
  </button>`;
}

function Grid({ grid, change, mini = false }) {
  const cells = [];
  for (let r = 4; r >= -4; r--) for (let c = -3; c <= 5; c++) {
    const hit = grid.some(([y,x]) => y === r && x === c);
    const cls = (hit ? 'hit ' : '') + (!c && !r ? 'origin' : '');
    const toggle = () => change(hit ? grid.filter(([y,x])=>y!==r || x!==c) : [...grid,[r,c]]);
    cells.push(mini ? html`<i class=${cls}/>` :
      html`<button type="button" class=${cls} aria-pressed=${hit} aria-label=${'范围 ' + r + ',' + c} disabled=${!change} onClick=${toggle} />`);
  }
  return html`<div class=${mini ? 'mini-grid' : 'range-grid'}>${cells}</div>`;
}

const val = e => e.currentTarget.value;
function Stats({ op, tmpl, edit, boost }) {
  const [preview, setPreview] = useState(false);
  const shown = (key, n) => {
    const ratio = boost?.[key === 'maxHp' ? 'hp' : key];
    return preview && ratio && n != null ? Math.round(n * ratio).toLocaleString('zh-CN') : n;
  };
  const update = (f,k,v) => edit({ forms: { ...op.forms, [f]: { ...op.forms[f], stats: { ...op.forms[f].stats, [k]: v } } } });
  return html`<div class="stats">
    <div class="stat-row stat-title"><label class="boost" title="预览默认练度下的生命、攻击、防御。取消勾选以编辑基础值。"><input type="checkbox" checked=${preview} onChange=${e=>setPreview(e.currentTarget.checked)}/>练度预览</label><b>普通</b><b>精锐</b><span/></div>
    ${Object.entries(fields).map(([k, [label,min,step]])=>{
      const changed = Object.keys(forms).some(f => tmpl.forms[f].stats[k] !== op.forms[f].stats[k]);
      return html`<div class="stat-row" key=${k}><span>${label}</span>
        ${Object.keys(forms).map(f=>{
          const base = tmpl.forms[f].stats[k], v = op.forms[f].stats[k];
          return edit && !preview ? html`<input aria-label=${forms[f] + label} type="number" value=${v ?? ''} step=${step || 1} min=${min} max="1000000000"
            class=${base !== v ? 'modified' : ''} title=${'模板值 ' + base}
            onInput=${e=>update(f,k,val(e) === '' ? null : Number(val(e)))} />` : html`<strong>${shown(k,v)}</strong>`;
        })}
        ${edit && !preview && changed && html`<button class="restore" title="恢复这一行的模板值" onClick=${()=>edit({ forms: Object.fromEntries(Object.keys(forms).map(f=>[f,{ ...op.forms[f], stats:{...op.forms[f].stats,[k]:tmpl.forms[f].stats[k]} }])) })}>${icon('reset')}</button>`}
      </div>`;
    })}
  </div>`;
}

function Identity({ cat, op, edit, versions }) {
  const select = (label, key, choices, change = next => edit({ [key]: next })) => html`<label>${label}<select aria-label=${label} disabled=${!edit} value=${op[key]} onChange=${e=>change(val(e))}>${choices.map(([k,text])=>option(k,text))}</select></label>`;
  const range = [1,2,3,4,5,6];
  return html`<div class="identity">
    <div class="details-grid">
      ${select('职业','profession', Object.entries(jobs), job=>{
        const b = cat.branches.find(b=>b.job===job);
        edit({profession:job, sub:b.id, position:b.position});
      })}
      ${select('分支','sub',cat.branches.filter(b=>b.job===op.profession).map(b=>[b.id,b.name]))}
      ${select('部署位置','position',[['MELEE','近战位'],['RANGED','远程位']])}
      ${select('稀有度','rarity',range.map(n=>[n,n+' 星']),v=>edit({rarity:Number(v)}))}
    </div>
    <p class="hint">职业与分支属于共享干员数据。盟约标签和盟约效果请在“盟约配置”业务中按期编辑。</p>
  </div>`;
}

function SkillEditor({ op, tmpl, edit, form }) {
  const source = tmpl.skills?.[form] || [];
  const list = op.forms?.[form]?.skills || source;
  const update = (index, patch) => edit({ forms: { ...op.forms, [form]: { ...op.forms[form], skills: list.map((s, i) => i === index ? { ...s, ...patch } : s) } } });
  const updateBb = (index, key, value) => update(index, { bb: { ...(list[index]?.bb || {}), [key]: value } });
  return html`<div class="skills">${list.map((s, i) => html`<article key=${s.skillId || i}>${picture(s.icon)}<div class="skill-body"><h3>${s.name || source[i]?.name || '技能 '+(i+1)} ${s.active && html`<small>默认</small>`}</h3>
    ${edit && op.official ? html`<div class="skill-inputs"><label>初始技力<input type="number" min="0" value=${s.initSp ?? s.init ?? 0} onInput=${e=>update(i,{initSp:Number(e.currentTarget.value),init:Number(e.currentTarget.value)})}/></label>
      <label>消耗技力<input type="number" min="0" value=${s.spCost ?? s.cost ?? 0} onInput=${e=>update(i,{spCost:Number(e.currentTarget.value),cost:Number(e.currentTarget.value)})}/></label>
      <label>持续时间<input type="number" min="0" step="0.1" value=${s.duration ?? 0} onInput=${e=>update(i,{duration:Number(e.currentTarget.value)})}/></label></div>` :
      html`<small>初始 ${s.initSp ?? s.init ?? 0}　消耗 ${s.spCost ?? s.cost ?? 0} ${s.duration>0?'　持续 '+s.duration+' 秒':''}</small>`}
    ${edit && op.official && Object.keys(s.bb || {}).length ? html`<div class="blackboard"><b>技能参数</b>${Object.entries(s.bb).map(([k,v])=>html`<label>${k}<input type="number" step="any" value=${v} onInput=${e=>updateBb(i,k,Number(e.currentTarget.value))}/></label>`)}</div>` : null}
    <p>${s.description || source[i]?.description || ''}</p></div></article>`)}
    <p class="hint">${op.official ? '可修改已有技能的技力、持续时间和数字参数。技能行为和技能图标仍沿用游戏原有实现。' : '技能与外观沿用模板，在游戏调配页中选择出战技能。'}</p></div>`;
}

export function Details({ cat, tmpl, op, edit, official = false, allowEditOfficial = true, tab, setTab, form, setForm, versions, problem, create, editOfficial, remove, duplicate, save, dirty, back }) {
  const setGrid = grid => edit({ forms: { ...op.forms, [form]: { ...op.forms[form], grid } } });
  const mode = html`<div class="toggle">${Object.entries(forms).map(([f,n])=>html`<button class=${selected(f===form)} onClick=${()=>setForm(f)}>${n}</button>`)}</div>`;
  return html`<aside class="detail">
    <div class="hero">
      <div class="hero-img">${picture(form==='elite'?tmpl.promoted:tmpl.portrait)}</div>
      <div class="hero-main">
        <div class="hero-kicker"><span class="stars">${'★'.repeat(op.rarity)}</span><small>${edit ? '源自 '+tmpl.name : '共享干员池'}</small></div>
        ${edit ? html`<label class="rename"><input aria-label="干员名称" maxlength="24" value=${op.name} onInput=${e=>edit({name:val(e)})}/>${icon('edit')}</label>` : html`<h2>${op.name}</h2>`}
        <div class="profession">${picture(cat.icons[op.profession.toLowerCase()])}${jobs[op.profession]} · ${branch(cat,op)} · ${op.position==='MELEE'?'近战':'远程'}</div>
        <small class="shared-note">共享干员数据</small>
      </div>
      <button class="mini" title="查看攻击范围" onClick=${()=>setTab(2)}><${Grid} grid=${op.forms[form].grid} mini=${true}/></button>
      <button class="back tool" aria-label="返回卡片库" onClick=${back}>${icon('back')}</button>
    </div>
    <nav class="detail-tabs">${['属性数值','职业','攻击范围','技能'].map((name,i)=>html`<button class=${selected(tab===i)} onClick=${()=>setTab(i)}>${name}</button>`)}</nav>
    ${problem && html`<div class="problem">${problem}</div>`}
    <div class="detail-content" key=${(op.id || tmpl.key) + tab}>
      ${tab===0 && html`<${Stats} op=${op} tmpl=${tmpl} edit=${edit} boost=${cat.versions.find(v=>v.id===versions[0])?.boost}/>`}
      ${tab===1 && html`<${Identity} cat=${cat} op=${op} edit=${edit} versions=${versions}/>`}
      ${tab===2 && html`<div class="grid-panel">
        <div class="row">${mode}<small>面向右侧 →</small></div>
        <${Grid} grid=${op.forms[form].grid} change=${edit && setGrid}/>
        <p class="hint">三角标记为部署格，绿色为攻击范围。${edit ? '点击格子切换选中状态。' : ''}</p>
        ${edit && html`<div class="row"><button onClick=${()=>setGrid(tmpl.forms[form].grid)}>${icon('reset')}恢复模板</button>
          <button onClick=${()=>setGrid(op.forms[form==='normal'?'elite':'normal'].grid)}>沿用${form==='normal'?'精锐':'普通'}范围</button></div>`}
      </div>`}
      ${tab===3 && html`<${SkillEditor} op=${op} tmpl=${tmpl} edit=${edit} form=${form}/>`}
    </div>
    <footer>${edit ? html`<button class="danger tool" title="删除记录" aria-label="删除记录" onClick=${remove}>${icon('trash')}</button>
      <button onClick=${duplicate}>${icon('copy')}复制</button><button class="primary grow" disabled=${!dirty} onClick=${save}>${icon(dirty?'save':'check')}${dirty?'保存草稿':'草稿已保存'}</button>` :
      html`<button class="primary grow" onClick=${create}>${icon('plus')}加入自选编队干员池</button>${allowEditOfficial && html`<button onClick=${editOfficial}>${icon('edit')}编辑共享干员</button>`}`}
    </footer>
  </aside>`;
}
