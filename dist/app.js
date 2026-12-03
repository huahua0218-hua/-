const $ = selector => document.querySelector(selector);
const key = 'clinical-skills-workspace-v1';
const labels = {catalog:'教具目錄', loans:'借用紀錄', courses:'教學安排', videos:'教學影片', manage:'中心管理'};
const officialVideos = {
  7: ['氣道處理模型功能示範', 'Laerdal Medical', 'https://www.laerdal.com/distributors/products/skills-proficiency/airway-management-trainers/laerdal-airway-management-trainer/'],
  13: ['成人半身 CPR 模型示範', 'PRESTAN', 'https://prestan.com/products/cpr-training-manikins/professional-adult-manikin/'],
  27: ['Little Baby QCPR 功能示範', 'Laerdal Medical', 'https://www.laerdal.com/us/information/meet-the-qcpr-babies/'],
  35: ['REALITi 360 模擬監護儀示範', 'iSimulate Education', 'https://www.youtube.com/watch?v=fCvlkGwWIOg']
};
const categories = [...new Set(inventory.map(item => item.category))];
const date = () => new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Taipei'}).format(new Date());
const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const initial = () => ({items:structuredClone(inventory), loans:[], courses:[]});
const read = () => JSON.parse(localStorage.getItem(key) || 'null') || initial();
let state = initial();
let startupError = '';
try { state = read(); } catch { startupError = '無法讀取瀏覽器中的紀錄，請確認此瀏覽器允許本機儲存。'; }
let page = Object.hasOwn(labels,location.hash.slice(1)) ? location.hash.slice(1) : 'videos';
let category = '', query = '', stockFilter = '', recordFilter = '';
let submitAction, noticeTimer;

function itemName(id) { return state.items.find(item => item.id === id)?.name || '教具 #' + id; }
function videoUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password ? url.href : '';
  } catch { return ''; }
}
function itemVideo(item) {
  const [title, source, url] = item.video ?? officialVideos[item.id] ?? [];
  const href = videoUrl(url);
  return href ? {title, source, href} : null;
}
function videoLink(item, label = '觀看影片') {
  const video = itemVideo(item);
  return video ? '<a class="secondary video-link" href="'+esc(video.href)+'" target="_blank" rel="noopener noreferrer" aria-label="'+esc(label+'：'+item.name+'（新分頁）')+'">'+label+'</a>' : '';
}
function status(loan) {
  if (loan.status === 'out') return loan.end < date() ? '逾期' : '借出中';
  return {pending:'待審核', approved:'待領取', returned:'已歸還', rejected:'未核准', cancelled:'已取消'}[loan.status];
}
function stockNow(item, model = state) {
  return Math.max(0, item.stock - model.loans.filter(loan => loan.item === item.id &&
    (loan.status === 'out' || (loan.status === 'approved' && loan.start <= date() && loan.end >= date())))
    .reduce((sum, loan) => sum + loan.qty, 0));
}
// Events mark inclusive reservation dates. Checked-out units stay committed until returned.
function maxReserved(loans, item, start = '', end = '9999-12-31', exclude = '') {
  const events = [];
  for (const loan of loans) {
    if (loan.item !== item || loan.id === exclude || !['approved','out'].includes(loan.status)) continue;
    const from = loan.status === 'out' ? (loan.picked || loan.start) : loan.start;
    const until = loan.status === 'out' ? (loan.end >= date() ? loan.end : '9999-12-31') : loan.end;
    if (from > end || until < start) continue;
    events.push([from < start ? start : from, loan.qty, 0], [until > end ? end : until, -loan.qty, 1]);
  }
  events.sort((a,b) => a[0].localeCompare(b[0]) || a[2]-b[2]);
  let active = 0, peak = 0;
  for (const event of events) {
    active += event[1];
    peak = Math.max(peak, active);
  }
  return peak;
}

async function change(update) {
  const commit = () => {
    const next = read();
    update(next);
    localStorage.setItem(key, JSON.stringify(next));
    state = next;
    render();
  };
  if (navigator.locks) await navigator.locks.request(key, commit);
  else commit();
}
function notify(text) {
  clearTimeout(noticeTimer);
  $('#notice').textContent = text;
  noticeTimer = setTimeout(() => $('#notice').textContent = '', 5500);
}
function button(label, action, id = '', style = 'secondary') {
  return '<button type="button" class="'+style+'" data-action="'+action+'" data-id="'+esc(id)+'">'+label+'</button>';
}
function badge(text, style = '') { return '<span class="badge '+style+'">'+esc(text)+'</span>'; }
function heading(title, detail, action = '') {
  return '<section class="hero"><div><h1>'+title+'</h1><p>'+detail+'</p></div>'+action+'</section>';
}
function stats(entries) {
  return '<div class="stats">'+entries.map(([label,number])=>'<div class="stat"><strong>'+number+'</strong><span>'+label+'</span></div>').join('')+'</div>';
}
function table(columns, rows, empty) {
  if (!rows.length) return '<p class="empty">'+empty+'</p>';
  return '<div class="table-wrap"><table><thead><tr>'+columns.map(col=>'<th scope="col">'+col+'</th>').join('')+
    '</tr></thead><tbody>'+rows.map(row=>'<tr>'+row.map(cell=>'<td>'+cell+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>';
}
function options(values, current) {
  return values.map(([value,label])=>'<option value="'+esc(value)+'" '+(String(value)===String(current)?'selected':'')+'>'+esc(label)+'</option>').join('');
}
function catalogCards() {
  const list = state.items.filter(item => (!category || item.category === category) &&
    (!stockFilter || (stockFilter === 'available' ? stockNow(item)>0 : stockNow(item)<=0)) &&
    [item.name,item.brand,item.model,String(item.id).padStart(3,'0')].some(value=>value.toLowerCase().includes(query.trim().toLowerCase())));
  $('#matches').textContent = list.length+' 項教具';
  $('#catalog-grid').innerHTML = list.length ? list.map(item=>{
    const remaining = stockNow(item);
    const picture = item.image ? '<img src="'+esc(item.image)+'" alt="" loading="lazy">' : '<span>無教具照片</span>';
    return '<article class="card"><div class="photo">'+picture+'</div><div class="card-body"><small>編號 '+String(item.id).padStart(3,'0')+
      ' · '+esc(item.category)+'</small><h3>'+esc(item.name)+'</h3><small>'+esc([item.brand,item.model].filter(Boolean).join(' · ') || '廠牌及型號未登錄')+
      '</small><div class="card-foot">'+badge('今日可用 '+remaining+'／'+item.stock+' '+item.unit,remaining>0?'':'warn')+
      '<div class="row-actions">'+videoLink(item)+(item.stock > 0 ? button('申請借用','request',item.id) : '')+'</div></div></div></article>';
  }).join('') : '<p class="empty">找不到符合條件的教具。</p>';
}
function renderCatalog() {
  $('#view').innerHTML = heading('教具目錄','查詢可用數量，選擇教具並送出借用申請。',button('查看借用紀錄','go','loans','primary'))+
    stats([['教具品項',state.items.length],['今日可用件數',state.items.reduce((sum,item)=>sum+stockNow(item),0)],['借出及逾期筆數',state.loans.filter(l=>l.status==='out').length]])+
    '<div class="section-head"><h2>教具清單</h2><small id="matches" aria-live="polite"></small></div>'+
    '<div class="toolbar"><label>搜尋教具<input id="search" type="search" placeholder="名稱、編號、廠牌或型號" value="'+esc(query)+'"></label>'+
    '<label>今日庫存<select id="stock-filter">'+options([['','全部狀態'],['available','今日有庫存'],['unavailable','今日無庫存']],stockFilter)+'</select></label></div>'+
    '<div class="tabs" aria-label="教具分類">'+['',...categories].map(value=>'<button class="tab" type="button" aria-pressed="'+(value===category)+'" data-action="category" data-id="'+esc(value)+'">'+(value||'全部分類')+'</button>').join('')+
    '</div><div id="catalog-grid" class="grid"></div>';
  catalogCards();
}
function loanTable(admin = false) {
  const records = state.loans.slice().reverse().filter(loan=>!recordFilter || status(loan)===recordFilter);
  const rows = records.map(loan=>{
    const label = status(loan);
    let actions = [];
    if (admin && loan.status==='pending') actions = [button('核准','approve',loan.id),button('退回','reject',loan.id,'secondary danger')];
    if (admin && loan.status==='approved' && date() <= loan.end && date() >= loan.start) actions.push(button('登記領取','pickup',loan.id));
    if (admin && loan.status==='out') actions = [button('登記歸還','return',loan.id)];
    if (['pending','approved'].includes(loan.status)) actions.push(button('取消申請','cancel',loan.id));
    return [
      '<strong>'+esc(itemName(loan.item))+'</strong><small>'+loan.qty+' 件 · '+esc(loan.id)+'</small>',
      esc(loan.borrower)+'<small>'+esc(loan.unit)+'</small>',
      esc(loan.start)+'<br>'+esc(loan.end),
      esc(loan.purpose)+'<small>'+esc(loan.feedback || '')+'</small>',
      badge(label,label==='逾期'?'late':label==='待審核'?'warn':loan.status==='returned'?'neutral':'')+
        (loan.returned ? '<small>'+esc(loan.returned)+' 歸還</small>' : ''),
      '<div class="row-actions">'+actions.join('')+'</div>'
    ];
  });
  return '<div class="toolbar"><label>借用狀態<select id="record-filter">'+options(['','待審核','待領取','借出中','逾期','已歸還','未核准','已取消'].map(s=>[s,s||'全部狀態']),recordFilter)+'</select></label></div>'+
    table(['教具','申請人','借用／應還日期','用途／備註','狀態','操作'],rows,'目前沒有符合條件的借用紀錄。');
}
function renderLoans() {
  $('#view').innerHTML = heading('借用紀錄','查看審核、領取與歸還進度。',button('瀏覽教具','go','catalog','primary'))+
    '<section class="panel"><h2>申請紀錄</h2>'+loanTable()+'</section>';
}
function renderCourses() {
  const rows = state.courses.slice().sort((a,b)=>a.day.localeCompare(b.day)).map(course=>{
    const linked = state.loans.filter(loan=>loan.course===course.id && !['rejected','cancelled'].includes(loan.status));
    return ['<strong>'+esc(course.title)+'</strong><small>'+esc(course.notes)+'</small>',esc(course.day)+'<small>'+esc(course.time)+'</small>',
      esc(course.teacher)+'<small>'+esc(course.room)+'</small>',
      linked.map(loan=>esc(itemName(loan.item))+' × '+loan.qty+' '+badge(status(loan),'neutral')).join('<br>')||'尚未申請',
      '<div class="row-actions">'+button('申請教具','course-request',course.id)+button('編輯','course',course.id)+'</div>'];
  });
  $('#view').innerHTML = heading('教學安排','建立技能課程，依教學日期申請所需教具。',button('新增課程','course','','primary'))+
    '<section class="panel"><h2>課程清單</h2>'+table(['課程','日期／時間','講師／場地','教具申請','操作'],rows,'目前沒有課程。')+'</section>';
}
function renderVideos() {
  const cards = state.items.filter(itemVideo).map(item=>{
    const video = itemVideo(item);
    return '<article class="card">'+(item.image?'<div class="photo"><img src="'+esc(item.image)+'" alt="" loading="lazy"></div>':'')+
      '<div class="card-body"><small>'+esc(item.category)+'</small><h3>'+esc(video.title)+'</h3><p>'+esc(item.name)+'</p>'+
      '<small>'+esc(video.source)+'</small><div class="card-foot">'+videoLink(item)+'</div></div></article>';
  });
  $('#view').innerHTML = heading('教具教學影片','查看模型功能與操作示範。影片會在來源網站的新分頁開啟。')+
    '<section class="panel"><div class="section-head"><h2>影片清單</h2><small>'+cards.length+' 部</small></div>'+
    (cards.length?'<div class="grid video-grid">'+cards.join('')+'</div>':'<p class="empty">目前尚未登錄教學影片。</p>')+'</section>';
}
function renderManage() {
  $('#view').innerHTML = heading('中心管理','核准申請、登記領取歸還，並維護教具庫存。',button('新增教具','item','','primary'))+
    stats([['待審核',state.loans.filter(l=>l.status==='pending').length],['待領取',state.loans.filter(l=>l.status==='approved').length],['已逾期',state.loans.filter(l=>status(l)==='逾期').length]])+
    '<section class="panel"><div class="section-head"><h2>借還管理</h2>'+button('匯出借用 CSV','export')+'</div>'+loanTable(true)+'</section>'+
    '<section class="panel"><h2>庫存維護</h2>'+table(['編號','教具','分類','總庫存','今日可用','操作'],state.items.map(item=>[
      String(item.id).padStart(3,'0'),'<strong>'+esc(item.name)+'</strong><small>'+esc([item.brand,item.model].filter(Boolean).join(' · '))+'</small>',
      esc(item.category),item.stock+' '+esc(item.unit),stockNow(item)+' '+esc(item.unit),
      '<div class="row-actions">'+button('編輯','item',item.id)+button(itemVideo(item)?'編輯影片':'新增影片','video',item.id)+'</div>'
    ]),'目前沒有教具。')+'</section>';
}
function render() {
  $('#breadcrumb').textContent = labels[page];
  $('#today').textContent = date().replaceAll('-','／');
  document.querySelectorAll('[data-page]').forEach(node=>node.dataset.page===page ? node.setAttribute('aria-current','page') : node.removeAttribute('aria-current'));
  ({catalog:renderCatalog,loans:renderLoans,courses:renderCourses,videos:renderVideos,manage:renderManage})[page]();
}
function go(next) {
  if (page===next) return;
  location.hash = next;
}
function field(label, id, value='', opts={}) {
  const attrs = (opts.required===false?'':' required')+(opts.min!==undefined?' min="'+esc(opts.min)+'"':'')+
    (opts.max!==undefined?' max="'+esc(opts.max)+'"':'');
  let input = '<input id="field-'+id+'" name="'+id+'" type="'+(opts.type||'text')+'" value="'+esc(value)+'"'+attrs+' maxlength="'+(opts.type==='url'?2048:120)+'">';
  if (opts.values) input = '<select id="field-'+id+'" name="'+id+'"'+attrs+'>'+options(opts.values,value)+'</select>';
  if (opts.area) input = '<textarea id="field-'+id+'" name="'+id+'" maxlength="400"'+attrs+'>'+esc(value)+'</textarea>';
  return '<label class="'+(opts.wide?'wide':'')+'">'+label+input+'</label>';
}
function openForm(title, fields, action, save='儲存') {
  $('#dialog-title').textContent = title;
  $('#fields').innerHTML = fields;
  $('#form-error').textContent = '';
  $('#save').textContent = save;
  submitAction = action;
  $('#editor').showModal();
}
function need(value, message) { if (!value) throw new Error(message); return value; }
function newId(prefix) {
  const bytes = crypto.getRandomValues(new Uint8Array(6));
  return prefix + '-' + [...bytes].map(n=>n.toString(16).padStart(2,'0')).join('').toUpperCase();
}
function request(id, courseId = '') {
  const course = state.courses.find(c=>c.id===courseId);
  const first = course && course.day > date() ? course.day : date();
  const choices = state.items.filter(item=>item.stock>0);
  if (!choices.length) return notify('目前沒有可供申請的教具。');
  openForm('申請借用',field('教具','item',id||choices[0].id,{wide:true,values:choices.map(i=>[i.id,i.name+'（總庫存 '+i.stock+' '+i.unit+'）'])})+
    field('申請人','borrower',course?.teacher)+field('單位／班級','unit','',{required:false})+
    field('借用日期','start',first,{type:'date',min:date()})+field('應還日期','end',first,{type:'date',min:date()})+
    field('數量','qty',1,{type:'number',min:1})+field('用途','purpose',course?.title,{wide:true,area:true}),async data=>{
      await change(model=>{
        const item = model.items.find(i=>i.id===Number(data.item));
        const qty = Number(data.qty);
        if (!item || !Number.isInteger(qty) || qty < 1 || qty > item.stock) throw Error('請輸入庫存範圍內的整數數量。');
        if (data.start < date() || data.end < data.start) throw Error('請確認借用起訖日期。');
        if (maxReserved(model.loans,item.id,data.start,data.end)+qty>item.stock) throw Error('該期間的可用教具不足，請調整日期或數量。');
        model.loans.push({...data, borrower:need(data.borrower,'請填寫申請人。'), purpose:need(data.purpose,'請填寫用途。'),
          item:item.id,qty,course:courseId,id:newId('L'),status:'pending'});
      });
      return '已送出申請，等待中心審核。';
    },'送出申請');
}
function editCourse(id) {
  const course = state.courses.find(c=>c.id===id)||{};
  openForm(id?'編輯課程':'新增課程',
    field('課程名稱','title',course.title,{wide:true})+field('講師','teacher',course.teacher)+field('場地','room',course.room,{required:false})+
    field('上課日期','day',course.day||date(),{type:'date'})+field('上課時間','time',course.time,{type:'time',required:false})+
    field('教學備註','notes',course.notes,{wide:true,area:true,required:false}),async data=>{
      await change(model=>{
        need(data.title,'請填寫課程名稱。');
        need(data.teacher,'請填寫講師。');
        const existing = model.courses.find(c=>c.id===id);
        if (existing && data.day!==existing.day && model.loans.some(l=>l.course===id && ['pending','approved','out'].includes(l.status))) {
          throw Error('這門課有處理中的教具申請。請先處理申請再更改課程日期。');
        }
        if (existing) Object.assign(existing,data);
        else model.courses.push({...data,id:newId('C')});
      });
      return '課程已儲存。';
    });
}
function editItem(id) {
  const item = state.items.find(i=>i.id===id)||{};
  openForm(id?'編輯教具':'新增教具',
    field('教具名稱','name',item.name,{wide:true})+
    field('分類','category',item.category||categories[0],{values:categories.map(c=>[c,c])})+field('廠牌','brand',item.brand,{required:false})+
    field('型號','model',item.model,{required:false})+field('單位','unit',item.unit||'具')+
    field('總庫存','stock',item.stock??0,{type:'number',min:0,max:99999}),async data=>{
      await change(model=>{
        need(data.name,'請填寫教具名稱。');
        need(data.unit,'請填寫庫存單位。');
        const stock = Number(data.stock);
        const out = model.loans.filter(l=>l.item===id && l.status==='out').reduce((sum,l)=>sum+l.qty,0);
        if (!Number.isInteger(stock) || stock < Math.max(out,maxReserved(model.loans,id,date()))) throw Error('總庫存不得低於目前借出或已核准的需求量。');
        const existing = model.items.find(i=>i.id===id);
        if (existing) Object.assign(existing,data,{stock});
        else model.items.push({...data,stock,id:Math.max(0,...model.items.map(i=>i.id))+1});
      });
      return '教具已儲存。';
    });
}
function editVideo(id) {
  const item = state.items.find(entry=>entry.id===id);
  if (!item) return;
  const video = itemVideo(item);
  openForm('教學影片', '<p class="wide"><strong>'+esc(item.name)+'</strong><br>清空網址即可移除影片。</p>'+
    field('影片名稱','title',video?.title,{wide:true,required:false})+
    field('影片來源','source',video?.source,{wide:true,required:false})+
    field('影片網址（HTTPS）','url',video?.href,{wide:true,type:'url',required:false}),async data=>{
      const href = videoUrl(data.url);
      if (data.url && !href) throw Error('請填寫有效的 HTTPS 影片網址。');
      await change(model=>{
        const existing = model.items.find(entry=>entry.id===id);
        if (!existing) throw Error('找不到該教具。');
        existing.video = href ? [need(data.title,'請填寫影片名稱。'),data.source || new URL(href).hostname,href] : [];
      });
      return href ? '教學影片已儲存。' : '教學影片已移除。';
    });
}
const transitions = {
  approve:['核准申請',['pending'],'approved'],
  reject:['退回申請',['pending'],'rejected'],
  pickup:['登記領取',['approved'],'out'],
  return:['登記歸還',['out'],'returned'],
  cancel:['取消申請',['pending','approved'],'cancelled']
};
function transition(action,id) {
  const [title,from,to] = transitions[action];
  const loan = state.loans.find(l=>l.id===id);
  if (!loan) return;
  openForm(title,'<p class="wide"><strong>'+esc(itemName(loan.item))+'</strong><br>'+esc(loan.borrower)+' · '+loan.qty+' 件</p>'+
    (['reject','return'].includes(action)?field(action==='reject'?'退回原因':'歸還備註','feedback','',{wide:true,area:true,required:action==='reject'}):''),async data=>{
      await change(model=>{
        const current = model.loans.find(l=>l.id===id);
        if (!current || !from.includes(current.status)) throw Error('這筆申請的狀態已更新，請重新開啟。');
        const item = model.items.find(i=>i.id===current.item);
        if (action==='approve' && (current.end<date() || maxReserved(model.loans,item.id,current.start,current.end,id)+current.qty>item.stock)) throw Error('已過應還日期或該期間庫存不足。');
        if (action==='pickup') {
          const out = model.loans.filter(l=>l.item===item.id && l.status==='out').reduce((sum,l)=>sum+l.qty,0);
          if (date()<current.start || date()>current.end || out+current.qty>item.stock) throw Error('目前未到領取期間或實際庫存不足。');
          current.picked = date();
        }
        if (action==='return') current.returned = date();
        if (action==='reject') need(data.feedback,'請填寫退回原因。');
        if (data.feedback) current.feedback = data.feedback;
        current.status = to;
      });
      return '已'+title+'。';
    },'確認');
}
function exportLoans() {
  const rows = [['申請編號','教具','數量','申請人','單位','用途','借用日期','應還日期','狀態','實際領取','實際歸還','備註'],
    ...state.loans.map(l=>[l.id,itemName(l.item),l.qty,l.borrower,l.unit,l.purpose,l.start,l.end,status(l),l.picked,l.returned,l.feedback])];
  const csv = rows.map(row=>row.map(cell=>{
    let value = String(cell??'');
    if (/^[\s]*[=+\-@]/.test(value)) value="'"+value;
    return '"'+value.replaceAll('"','""')+'"';
  }).join(',')).join('\r\n');
  const url = URL.createObjectURL(new Blob(['\ufeff',csv],{type:'text/csv;charset=utf-8'}));
  const link = document.createElement('a');
  link.href=url;
  link.download='教具借用紀錄-'+date()+'.csv';
  link.click();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
  notify('已匯出借用紀錄。');
}
document.addEventListener('click',event=>{
  const el=event.target.closest('button[data-action],button[data-page]');
  if (!el) return;
  const {action,id,page:destination}=el.dataset;
  if(destination) return go(destination);
  if(Object.hasOwn(transitions,action)) return transition(action,id);
  if(action==='category') {
    category=id;
    document.querySelectorAll('.tab').forEach(tab=>tab.setAttribute('aria-pressed',String(tab.dataset.id===id)));
    return catalogCards();
  }
  const actions = {go:()=>go(id),close:()=>$('#editor').close(),request:()=>request(Number(id)),
    'course-request':()=>request(0,id),course:()=>editCourse(id),item:()=>editItem(Number(id)),video:()=>editVideo(Number(id)),export:exportLoans};
  actions[action]?.();
});
document.addEventListener('input',event=>{
  if(event.target.id==='search') {query=event.target.value;catalogCards();}
});
document.addEventListener('change',event=>{
  if(event.target.id==='stock-filter'){stockFilter=event.target.value;catalogCards();}
  if(event.target.id==='record-filter'){recordFilter=event.target.value;render();}
  if(event.target.id==='field-start'){
    const end=$('#field-end');
    end.min=event.target.value;
    if(end.value<end.min)end.value=end.min;
  }
});
$('#form').addEventListener('submit',async event=>{
  event.preventDefault();
  $('#save').disabled=true;
  $('#form-error').textContent='';
  try {
    const data=Object.fromEntries([...new FormData(event.currentTarget)].map(([k,v])=>[k,v.trim()]));
    const message=await submitAction(data);
    $('#editor').close();
    notify(message);
  } catch(error) {
    $('#form-error').textContent=error.message || '無法儲存，請確認瀏覽器的儲存設定。';
  } finally {
    $('#save').disabled=false;
  }
});
window.addEventListener('hashchange',()=>{
  page=Object.hasOwn(labels,location.hash.slice(1))?location.hash.slice(1):'videos';
  recordFilter='';
  render();
});
window.addEventListener('storage',event=>{
  if(event.key===key || event.key===null) {
    try {state=read();render();} catch {notify('瀏覽器紀錄無法讀取。');}
  }
});
render();
if(startupError) notify(startupError);
