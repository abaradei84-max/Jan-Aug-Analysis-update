const FILTERS = [
  ['month','Month'],['zone','Zone'],['state','State'],['name','Customer Name'],['line','Line Name'],['item','Item Name'],['returns','Sales Return Value']
];
const MONTHS={january:1,february:2,march:3,april:4,may:5,june:6,july:7,august:8,september:9,october:10,november:11,december:12,jan:1,feb:2,mar:3,apr:4,jun:6,jul:7,aug:8,sep:9,sept:9,oct:10,nov:11,dec:12};
const MONTH_LABELS=['','Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
let rawData=[];
let selections=Object.fromEntries(FILTERS.map(([k])=>[k,new Set()]));
let filterSearches=Object.fromEntries(FILTERS.map(([k])=>[k,'']));
let globalQuery='';
let searchTimer=null;

const $=id=>document.getElementById(id);
const fmt=n=>Number.isFinite(n)?n.toLocaleString(undefined,{maximumFractionDigits:0}):'—';
const pct=n=>Number.isFinite(n)?`${n>=0?'+':''}${n.toFixed(1)}%`:'—';
const num=v=>{const x=parseFloat(String(v??'').replace(/,/g,'').replace(/[^0-9.-]/g,''));return Number.isFinite(x)?x:0};
const norm=s=>String(s??'').trim().toLowerCase().replace(/[_-]+/g,' ').replace(/\s+/g,' ');

function canonicalLine(value){
  const raw=String(value??'').trim().replace(/\s+/g,' ');
  const key=norm(raw);
  if(key==='nno promoted'||key==='non promoted')return 'Non-Promoted';
  if(key==='gl')return 'GL';
  return raw||'Unknown';
}
function rowValue(row,aliases){const keys=Object.keys(row);const target=keys.find(k=>aliases.includes(norm(k)));return target?row[target]:''}
function monthNumber(v){const s=norm(v);if(MONTHS[s])return MONTHS[s];const n=parseInt(s,10);return Number.isFinite(n)?n:null}
function normalizeRow(r){
  const year=parseInt(rowValue(r,['year','sales year']),10);
  const month=monthNumber(rowValue(r,['month','month no','month number']));
  const net=num(rowValue(r,['net amount (invoiced)','net amount','sales value','net sales','sales','sales amount','amount']));
  const gross=num(rowValue(r,['sold amount (invoiced)','gross sales','sold amount','gross amount']));
  const returned=Math.abs(num(rowValue(r,['returned amount (invoiced)','sales return value','return value','returns','sales returns','return amount'])));
  const netQty=num(rowValue(r,['net qty (invoiced)','net qty','net quantity','net quantity (invoiced)']));
  return {
    year,month,
    zone:String(rowValue(r,['zone name','zone','sales zone','region'])||'Unknown').trim(),
    state:String(rowValue(r,['state','sales state','province'])||'Unknown').trim(),
    name:String(rowValue(r,['name','customer name','customer','client name'])||'Unknown').trim(),
    line:canonicalLine(rowValue(r,['line name','line','product line'])),
    item:String(rowValue(r,['item name','item','product name','sku name'])||'Unknown').trim(),
    sales:net,grossSales:gross||Math.max(net,0),returns:returned,netQty
  };
}
function escapeHtml(s){return String(s).replace(/[&<>\"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','\"':'&quot;'}[c]||c))}
function returnFilterValue(v){return Number(v).toFixed(2)}
function valueForFilter(r,key){if(key==='month')return MONTH_LABELS[r.month]||String(r.month);if(key==='returns')return returnFilterValue(r.returns);return String(r[key])}
function displayFilterValue(key,value){return key==='returns'?Number(value).toLocaleString(undefined,{maximumFractionDigits:2}):value}
function matchesGlobalSearch(r){if(!globalQuery)return true;const hay=[r.name,r.item,r.state,r.zone,r.line,MONTH_LABELS[r.month]].join(' ').toLowerCase();return hay.includes(globalQuery)}
function passes(r,excludeKey=null){return matchesGlobalSearch(r)&&FILTERS.every(([k])=>k===excludeKey||selections[k].size===0||selections[k].has(valueForFilter(r,k)))}
function filtered(){return rawData.filter(r=>passes(r))}

function initFilters(){
  $('filters').innerHTML='';
  FILTERS.forEach(([key,label])=>{
    const box=document.createElement('div');box.className='filter-box';
    box.innerHTML=`<label>${label}</label><input class="filter-search" id="fs-${key}" type="search" placeholder="Search ${label.toLowerCase()}…" autocomplete="off"><div id="f-${key}" class="filter-options" role="group" aria-label="${label}"></div><div class="filter-actions"><button class="filter-mini-btn primary" data-action="select" type="button">Select visible</button><button class="filter-mini-btn" data-action="clear" type="button">Clear</button></div>`;
    $('filters').appendChild(box);
    box.querySelector('input').addEventListener('input',e=>{filterSearches[key]=norm(e.target.value);renderFilterOptions(key)});
    box.querySelector('[data-action="select"]').addEventListener('click',()=>{const visible=[...box.querySelectorAll('.filter-check')].map(el=>el.dataset.value);selections[key]=new Set([...selections[key],...visible]);updateAll()});
    box.querySelector('[data-action="clear"]').addEventListener('click',()=>{selections[key]=new Set();updateAll()});
  });
}
function availableValues(key){
  const vals=[...new Set(rawData.filter(r=>passes(r,key)).map(r=>valueForFilter(r,key)))];
  if(key==='month')vals.sort((a,b)=>MONTH_LABELS.indexOf(a)-MONTH_LABELS.indexOf(b));
  else vals.sort((a,b)=>key==='returns'?Number(a)-Number(b):a.localeCompare(b));
  return vals;
}
function renderFilterOptions(key){
  const list=$(`f-${key}`);if(!list)return;
  const keep=selections[key];const q=filterSearches[key];let vals=availableValues(key);
  if(q)vals=vals.filter(v=>norm(v).includes(q));
  const totalOptions=vals.length;
  if(vals.length>120) vals=vals.slice(0,120);
  const lineYearCounts=new Map();
  if(key==='line') for(const r of rawData){if(!passes(r,key))continue; const v=r.line; if(!lineYearCounts.has(v))lineYearCounts.set(v,[0,0]); lineYearCounts.get(v)[r.year===2026?1:0]++;}
  list.innerHTML=(totalOptions>120?`<div class="filter-empty">Showing first 120 of ${totalOptions.toLocaleString()} options. Search to narrow results.</div>`:'')+(vals.length?vals.map((v,i)=>{const id=`fc-${key}-${i}`;return `<label class="filter-check ${keep.has(v)?'is-selected':''}" for="${id}" data-value="${escapeHtml(v)}"><input id="${id}" type="checkbox" ${keep.has(v)?'checked':''}><span class="check-box" aria-hidden="true"></span><span class="check-text">${escapeHtml(displayFilterValue(key,v))}${key==='line'&&lineYearCounts.has(v)?' (25: '+lineYearCounts.get(v)[0].toLocaleString()+' | 26: '+lineYearCounts.get(v)[1].toLocaleString()+')':''}</span></label>`}).join('') :'<div class="filter-empty">No matching options</div>');
  list.querySelectorAll('.filter-check input').forEach(input=>input.addEventListener('change',e=>{const row=e.currentTarget.closest('.filter-check');const value=row.dataset.value;if(key==='line' && e.currentTarget.checked){const others=FILTERS.filter(([k])=>k!==key&&selections[k].size).map(([,label])=>label);if(others.length){selections=Object.fromEntries(FILTERS.map(([k])=>[k,new Set()]));$('globalSearch').value='';globalQuery='';}}if(e.currentTarget.checked)selections[key].add(value);else selections[key].delete(value);updateAll()}));
}
function refreshFilterOptions(){FILTERS.forEach(([key])=>renderFilterOptions(key))}
function renderSelectionsUI(){
  const chips=[];let count=0;
  FILTERS.forEach(([key,label])=>{selections[key].forEach(value=>{count++;chips.push(`<span class="filter-chip"><strong>${escapeHtml(label)}:</strong> ${escapeHtml(displayFilterValue(key,value))} <button type="button" data-filter="${key}" data-value="${escapeHtml(value)}" aria-label="Remove">×</button></span>`)})});
  $('selectionCount').textContent=`${count} selected`;$('selectedChips').innerHTML=chips.join('');
  $('selectedChips').querySelectorAll('button').forEach(btn=>btn.addEventListener('click',()=>{selections[btn.dataset.filter].delete(btn.dataset.value);updateAll()}));
}

function sum(arr,key){return arr.reduce((a,r)=>a+(r[key]||0),0)}
function groupSum(data,key,metric='sales',year=null){const m=new Map();data.filter(r=>year===null||r.year===year).forEach(r=>m.set(r[key],(m.get(r[key])||0)+r[metric]));return m}
function plot(id,data,layout={}){Plotly.react(id,data,{paper_bgcolor:'rgba(0,0,0,0)',plot_bgcolor:'rgba(0,0,0,0)',font:{color:'#b7c3df',family:'Inter'},margin:{l:48,r:18,t:20,b:48},legend:{orientation:'h',y:1.12},xaxis:{gridcolor:'rgba(255,255,255,.06)',zerolinecolor:'rgba(255,255,255,.08)'},yaxis:{gridcolor:'rgba(255,255,255,.06)',zerolinecolor:'rgba(255,255,255,.08)'},...layout},{responsive:true,displaylogo:false})}
function customerStats(data){const m=new Map();data.forEach(r=>{const k=`${r.state}|||${r.name}|||${r.zone}`;if(!m.has(k))m.set(k,{state:r.state,name:r.name,zone:r.zone,y25:0,y26:0,ret26:0,gross26:0});const x=m.get(k);if(r.year===2025)x.y25+=r.sales;if(r.year===2026){x.y26+=r.sales;x.ret26+=r.returns;x.gross26+=r.grossSales}});return [...m.values()].map(x=>({...x,growth:x.y25>0?((x.y26-x.y25)/x.y25)*100:null,returnRate:x.gross26>0?(x.ret26/x.gross26)*100:null}))}
function updateKPIs(data){
  const y25=data.filter(r=>r.year===2025),y26=data.filter(r=>r.year===2026);
  const s25=sum(y25,'sales'),s26=sum(y26,'sales'),ret=sum(y26,'returns'),gross=sum(y26,'grossSales');
  const q25=sum(y25,'netQty'),q26=sum(y26,'netQty');
  $('kpi2025').textContent=fmt(s25);$('kpi2026').textContent=fmt(s26);$('kpiGrowth').textContent=s25>0?pct((s26-s25)/s25*100):'—';
  $('kpiReturns').textContent=fmt(ret);$('kpiReturnRate').textContent=gross>0?`${(ret/gross*100).toFixed(2)}%`:'—';$('kpi10k').textContent=fmt(customerStats(data).filter(x=>x.y26>=10000).length);
  $('kpiQty2025').textContent=fmt(q25);$('kpiQty2026').textContent=fmt(q26);$('kpiQtyGrowth').textContent=q25!==0?pct((q26-q25)/Math.abs(q25)*100):'—';
}
function updateCharts(data){
  const months=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov'];
  const monthly=(year,metric)=>Array.from({length:11},(_,i)=>data.filter(r=>r.year===year&&r.month===i+1).reduce((a,r)=>a+(r[metric]||0),0));
  plot('monthlyChart',[{x:months,y:monthly(2025,'sales'),type:'scatter',mode:'lines+markers',name:'2025',line:{width:3}},{x:months,y:monthly(2026,'sales'),type:'scatter',mode:'lines+markers',name:'2026',line:{width:3}}]);
  const zone26=[...groupSum(data,'zone','sales',2026)].sort((a,b)=>b[1]-a[1]);plot('zoneChart',[{x:zone26.map(x=>x[0]),y:zone26.map(x=>x[1]),type:'bar'}],{showlegend:false});
  const state26=[...groupSum(data,'state','sales',2026)].sort((a,b)=>b[1]-a[1]).slice(0,20);plot('stateChart',[{x:state26.map(x=>x[1]),y:state26.map(x=>x[0]),type:'bar',orientation:'h'}],{showlegend:false,margin:{l:90,r:18,t:20,b:45}});
  const item26=[...groupSum(data,'item','sales',2026)].sort((a,b)=>b[1]-a[1]).slice(0,15);plot('itemChart',[{x:item26.map(x=>x[1]),y:item26.map(x=>x[0]),type:'bar',orientation:'h'}],{showlegend:false,margin:{l:125,r:18,t:20,b:45}});
  const zones=[...new Set(data.map(r=>r.zone))];const rr=zones.map(z=>{const d=data.filter(r=>r.zone===z&&r.year===2026);const g=sum(d,'grossSales');return [z,g?sum(d,'returns')/g*100:0]}).sort((a,b)=>b[1]-a[1]);plot('returnZoneChart',[{x:rr.map(x=>x[0]),y:rr.map(x=>x[1]),type:'bar'}],{showlegend:false,yaxis:{ticksuffix:'%',gridcolor:'rgba(255,255,255,.06)'}});

  plot('monthlyQtyChart',[{x:months,y:monthly(2025,'netQty'),type:'scatter',mode:'lines+markers',name:'2025 Net Qty',line:{width:3}},{x:months,y:monthly(2026,'netQty'),type:'scatter',mode:'lines+markers',name:'2026 Net Qty',line:{width:3}}]);
  const qtyZone=[...groupSum(data,'zone','netQty',2026)].sort((a,b)=>b[1]-a[1]);plot('qtyZoneChart',[{x:qtyZone.map(x=>x[0]),y:qtyZone.map(x=>x[1]),type:'bar'}],{showlegend:false});
  const qtyState=[...groupSum(data,'state','netQty',2026)].sort((a,b)=>b[1]-a[1]).slice(0,20);plot('qtyStateChart',[{x:qtyState.map(x=>x[1]),y:qtyState.map(x=>x[0]),type:'bar',orientation:'h'}],{showlegend:false,margin:{l:90,r:18,t:20,b:45}});
  const qtyItem=[...groupSum(data,'item','netQty',2026)].sort((a,b)=>b[1]-a[1]).slice(0,15);plot('qtyItemChart',[{x:qtyItem.map(x=>x[1]),y:qtyItem.map(x=>x[0]),type:'bar',orientation:'h'}],{showlegend:false,margin:{l:125,r:18,t:20,b:45}});
}
function stateOptions(stats){const states=[...new Set(stats.map(x=>x.state))].sort();['growthState','declineState'].forEach(id=>{const old=$(id).value;$(id).innerHTML=['All States',...states].map(s=>`<option value="${escapeHtml(s)}">${escapeHtml(s)}</option>`).join('');if([...$(id).options].some(o=>o.value===old))$(id).value=old})}
function renderGrowthTables(stats){stateOptions(stats);const render=(id,state,kind)=>{let arr=stats.filter(x=>state==='All States'||x.state===state).filter(x=>x.growth!==null);if(kind==='growth')arr=arr.filter(x=>x.growth>=10).sort((a,b)=>b.growth-a.growth).slice(0,10);else arr=arr.filter(x=>x.growth<=-10).sort((a,b)=>a.growth-b.growth).slice(0,10);$(id).innerHTML=arr.length?arr.map((x,i)=>`<tr><td>${i+1}</td><td>${escapeHtml(x.name)}</td><td>${fmt(x.y25)}</td><td>${fmt(x.y26)}</td><td class="${kind==='growth'?'pos':'neg'}">${pct(x.growth)}</td></tr>`).join(''):`<tr><td colspan="5">No matching customers</td></tr>`};render('growthTable',$('growthState').value,'growth');render('declineTable',$('declineState').value,'decline')}
function render10k(stats){const arr=stats.filter(x=>x.y26>=10000).sort((a,b)=>b.y26-a.y26);$('tenKCount').textContent=`${arr.length} customers`;$('tenKTable').innerHTML=arr.length?arr.map((x,i)=>`<tr><td>${i+1}</td><td>${escapeHtml(x.name)}</td><td>${escapeHtml(x.state)}</td><td>${escapeHtml(x.zone)}</td><td>${fmt(x.y25)}</td><td>${fmt(x.y26)}</td><td class="${(x.growth??0)>=0?'pos':'neg'}">${pct(x.growth)}</td><td>${fmt(x.ret26)}</td><td>${x.returnRate!==null?x.returnRate.toFixed(2)+'%':'—'}</td></tr>`).join(''):`<tr><td colspan="9">No customers at or above 10,000</td></tr>`}
function updateAll(){if(!rawData.length){renderSelectionsUI();return}refreshFilterOptions();renderSelectionsUI();const data=filtered();updateKPIs(data);updateCharts(data);const stats=customerStats(data);renderGrowthTables(stats);render10k(stats);const n25=data.filter(r=>r.year===2025).length, n26=data.length-n25;
  const status=$('dataStatus');
  status.textContent=`2025: ${n25.toLocaleString()} rows | 2026: ${n26.toLocaleString()} rows`;
  status.title=`${data.length.toLocaleString()} of ${rawData.length.toLocaleString()} rows after filters`;
  if(n26===0&&selections.line.size){const n=rawData.filter(r=>r.year===2026&&selections.line.has(r.line)).length;if(n>0) status.textContent+=' | Line alone matches '+n.toLocaleString()+' 2026 rows: another active filter excludes them';}
  if(n26===0 && rawData.some(r=>r.year===2026)){
    const active=FILTERS.filter(([k])=>selections[k].size>0).map(([,label])=>label);
    const zoneOnly=rawData.filter(r=>r.year===2026 && (!selections.zone.size || selections.zone.has(r.zone)));
    status.title=`2026 missing after filters. With Zone filter alone: ${zoneOnly.length.toLocaleString()} 2026 records. Active filters: ${active.join(', ')||'none'}. Click Reset Filters, then select Zone only.`;
    status.textContent+=` | Zone-only 2026: ${zoneOnly.length.toLocaleString()} (reset other filters)`;
  }$('emptyState').classList.add('hidden')}
function resetSelectionState(){selections=Object.fromEntries(FILTERS.map(([k])=>[k,new Set()]));filterSearches=Object.fromEntries(FILTERS.map(([k])=>[k,'']));globalQuery='';$('globalSearch').value='';FILTERS.forEach(([k])=>{const el=$(`fs-${k}`);if(el)el.value=''})}
function loadRows(rows,source){rawData=rows.map(normalizeRow).filter(r=>[2025,2026].includes(r.year)&&r.month>=1&&r.month<=11);resetSelectionState();const y25=rawData.filter(r=>r.year===2025).length,y26=rawData.length-y25;if(!rawData.length){$('dataStatus').textContent='No valid Jan–Nov 2025/2026 rows';renderSelectionsUI();return}if(!y25||!y26){$('dataStatus').textContent=`WARNING: ${source} contains 2025: ${y25.toLocaleString()} / 2026: ${y26.toLocaleString()} records. Load a 2025 workbook as well to enable year-over-year comparison.`; }updateAll(); if(!y25||!y26){$('dataStatus').textContent=`${y25?'2025':'2026'} data loaded. Add the other year's workbook to enable year-over-year comparisons.`;}}
function findDataSheet(workbook){for(const sheetName of workbook.SheetNames){const ws=workbook.Sheets[sheetName];const preview=XLSX.utils.sheet_to_json(ws,{header:1,defval:'',range:0,raw:false}).slice(0,6);for(let i=0;i<preview.length;i++){const h=preview[i].map(norm);if(h.includes('year')&&h.includes('name')&&h.includes('state')&&h.includes('item name')&&h.includes('net amount (invoiced)'))return {ws,sheetName,headerRow:i}}}return null}
async function rowsFromExcel(file){const buffer=await file.arrayBuffer();const wb=XLSX.read(buffer,{type:'array',cellDates:false});const found=findDataSheet(wb);if(!found)throw new Error(`Could not find sales sheet in ${file.name}`);return XLSX.utils.sheet_to_json(found.ws,{range:found.headerRow,defval:'',raw:true})}

$('globalSearch').addEventListener('input',e=>{clearTimeout(searchTimer);globalQuery=norm(e.target.value);searchTimer=setTimeout(updateAll,220)});
$('clearSearch').addEventListener('click',()=>{$('globalSearch').value='';globalQuery='';updateAll()});
$('toggleFilters').addEventListener('click',()=>{const wrap=$('filtersWrap');wrap.classList.toggle('collapsed');$('toggleFilters').textContent=wrap.classList.contains('collapsed')?'☷ Show Filters & Multi-select':'☷ Filters & Multi-select'});
$('clearSelections').addEventListener('click',()=>{selections=Object.fromEntries(FILTERS.map(([k])=>[k,new Set()]));updateAll()});
$('excelFiles').addEventListener('change',async e=>{const files=[...e.target.files];if(!files.length)return;try{$('dataStatus').textContent='Reading Excel files…';const groups=await Promise.all(files.map(rowsFromExcel));loadRows(groups.flat(),`${files.length} Excel file${files.length>1?'s':''}`)}catch(err){console.error(err);$('dataStatus').textContent=err.message||'Excel load failed'}});
$('csvFile').addEventListener('change',e=>{const f=e.target.files[0];if(!f)return;Papa.parse(f,{header:true,skipEmptyLines:true,worker:true,complete:r=>{if(r.errors?.length)console.warn('CSV parse warnings',r.errors.slice(0,5));loadRows(r.data,f.name)},error:err=>{$('dataStatus').textContent=err.message||'CSV load failed'}})});
$('resetFilters').addEventListener('click',()=>{resetSelectionState();updateAll()});
$('growthState').addEventListener('change',()=>renderGrowthTables(customerStats(filtered())));
$('declineState').addEventListener('change',()=>renderGrowthTables(customerStats(filtered())));

initFilters();
renderSelectionsUI();