'use strict';
const URL_BASE='https://omruemtmpqtxdoxfflhi.supabase.co', KEY="sb_publishable_UnUTiZ-u0K0H8-zrQ5eyoQ_A4rSLYx1";
const $=id=>document.getElementById(id);
let token=null,owner=null,account=null,tab='sync',members=[],points=[],batches=[];
function node(tag,text,parent,cls){const n=document.createElement(tag);if(text!=null)n.textContent=text;if(cls)n.className=cls;if(parent)parent.append(n);return n}
async function req(path,options={}){const headers={apikey:KEY,'Content-Type':'application/json',...options.headers};if(token)headers.Authorization='Bearer '+token;const res=await fetch(URL_BASE+path,{...options,headers,cache:'no-store'});if(!res.ok)throw Error('服務請求失敗（'+res.status+'）');return res.json()}
async function rows(table,query){let out=[];for(let offset=0;offset<100000;offset+=500){const a=await req('/rest/v1/'+table+'?'+query+'&limit=500&offset='+offset);out.push(...a);if(a.length<500)return out}throw Error('資料量超過本版讀取限制')}
function clear(){token=null;owner=null;account=null;tab='sync';$('other-features').open=false;$('account-menu').open=false;members=[];points=[];batches=[];$('view').replaceChildren();$('identity').textContent='';$('app').hidden=true;$('login').hidden=false}
$('form').addEventListener('submit',async e=>{e.preventDefault();const b=e.submitter;b.disabled=true;$('status').textContent='登入中…';try{const r=await req('/auth/v1/token?grant_type=password',{method:'POST',body:JSON.stringify({email:$('email').value,password:$('password').value})});token=r.access_token;owner=r.user.id;const a=await req('/rest/v1/accounts?select=enabled,role,daily_sync_limit,daily_ai_limit&user_id=eq.'+encodeURIComponent(owner));account=a[0];if(!account?.enabled)throw Error('帳號尚未開通');$('password').value='';$('identity').textContent=r.user.email+' / '+(account.role==='owner'?'管理員':'夥伴');await load();$('login').hidden=true;$('app').hidden=false;$('status').textContent='';render()}catch(err){clear();$('status').textContent=err.message}finally{$('password').value='';b.disabled=false}});
$('logout').onclick=async()=>{try{await req('/auth/v1/logout',{method:'POST'}).catch(()=>{})}finally{clear();$('status').textContent='已登出'}};
document.querySelectorAll('[data-tab]').forEach(b=>b.onclick=()=>{
 tab=b.dataset.tab;
 $('other-features').open=false;
 render();
 $('view').focus();
});
async function load(){const filter='owner_id=eq.'+encodeURIComponent(owner);[members,points,batches]=await Promise.all([rows('members','select=member_id,display_name,member_type,generation,rank_label&'+filter+'&order=member_id'),rows('monthly_points','select=member_id,month,source,ppv,tv,generation&'+filter+'&order=month,member_id,source'),rows('import_batches','select=source,status,captured_at&'+filter+'&order=captured_at.desc,id')])}
const names={preferred:'優惠顧客',non_supervisor:'非督導',supervisor:'督導',trend:'下線趨勢'};
function render(){
 const v=$('view'),tools=$('sync-tools');
 v.replaceChildren();
 tools.replaceChildren();
 tools.hidden=tab!=='sync';
 $('sync-home').hidden=tab==='sync';
 document.querySelectorAll('nav [data-tab]').forEach(button=>{
  if(button.dataset.tab===tab)button.setAttribute('aria-current','page');
  else button.removeAttribute('aria-current');
 });
 if(tab==='overview'){node('h2','經營總覽',v);if(members.some(m=>m.member_id.startsWith('DEMO-CB-')))node('p','目前為虛擬測試資料，非真實績效。',v);const grid=node('div',null,v,'cards');for(const [label,count] of [['會員總數',members.length],...Object.keys(names).slice(0,3).map(k=>[names[k],members.filter(m=>m.member_type===k).length])]){const c=node('div',label,grid,'card');node('strong',count,c)}node('p',batches.length?'已取得報表紀錄：'+batches.length:'尚未匯入資料，不顯示虛構績效。',v);node('p','活躍率與58折資格仍待歷史分母及認列規則驗證。',v)}
if(tab==='members'){node('h2','會員查詢',v);const input=node('input',null,v);input.placeholder='搜尋姓名或會員編號';const list=node('div',null,v);function draw(){list.replaceChildren();let q=input.value.toLowerCase();const ms=members.filter(m=>(m.member_id+' '+(m.display_name||'')).toLowerCase().includes(q));if(!ms.length)node('p','沒有符合的會員',list);for(const m of ms.slice(0,200)){node('div',(m.display_name||m.member_id)+' · '+names[m.member_type]+' · 第'+m.generation+'代',list,'item')}if(ms.length>200)node('p','請縮小搜尋範圍（顯示前200筆）',list)}input.oninput=draw;draw()}
if(tab==='ranking'){node('h2','各代個人購貨點數（試算）',v);const months=[...new Set(points.map(p=>p.month))].sort().reverse();if(!months.length){node('p','尚無逐月點數',v);return}const mo=node('select',null,v),gen=node('select',null,v),list=node('div',null,v);for(const m of months){const o=node('option',m,mo);o.value=m}for(let i=1;i<=6;i++){const o=node('option','第'+i+'代',gen);o.value=i}function draw(){list.replaceChildren();const groups=new Map();for(const p of points.filter(p=>p.month===mo.value&&p.generation===Number(gen.value)&&p.ppv!==null)){const a=groups.get(p.member_id)||[];a.push(p);groups.set(p.member_id,a)}const ranked=[...groups].filter(([id,a])=>a.length===1&&Number(a[0].ppv)>0).sort((a,b)=>Number(b[1][0].ppv)-Number(a[1][0].ppv)).slice(0,10);for(const [i,[id,a]] of ranked.entries()){const m=members.find(m=>m.member_id===id);node('div',(i+1)+'. '+(m?.display_name||id)+' · '+a[0].ppv+' VP',list,'item')}if(!ranked.length)node('p','無可排名資料',list);node('p','同月跨報表重複者暫排除；點數口徑仍待驗證。',list)}mo.onchange=gen.onchange=draw;draw()}
if(tab==='sync'){
 const quota=mountBrowserProbeQuota(tools);
 const showReceipt=mountSyncFixtureReceipt(v,quota,tools);
 const records=node('div',null,tools,'item');
 node('h3','正式報表更新紀錄',records);
 for(const [source,label] of Object.entries(names)){
  const batch=batches.find(item=>item.source===source&&item.status==='applied');
  node('div',label+'：'+(batch?new Date(batch.captured_at).toLocaleString('zh-TW'):'尚未同步'),records,'item');
 }
 mountSyncJobs(tools,quota);
 mountSyncExample(tools,quota,showReceipt);
 mountReportPreview(tools);
 mountOrgTrendPreview(tools);
 mountCloudDemo(tools);
}
}

'use strict';
// Local-only XLSX preview. No uploads, no external libraries.
async function previewWorkbook(file){
 if(!/\.xlsx$/i.test(file.name)||file.size>10*1024*1024)throw Error('請選擇 10 MB 以下的 XLSX 報表');
 const buf=await file.arrayBuffer(), b=new Uint8Array(buf), d=new DataView(buf), dec=new TextDecoder();
 const u16=i=>d.getUint16(i,true),u32=i=>d.getUint32(i,true);
 let end=b.length-22;for(;end>=Math.max(0,b.length-65557);end--)if(u32(end)===0x06054b50&&end+22+u16(end+20)===b.length)break;
 if(end<Math.max(0,b.length-65557))throw Error('不是有效的 XLSX');
 const entries=new Map();let at=u32(end+16),count=u16(end+10);
 if(count>2000||u16(end+4)||u16(end+6))throw Error('不支援此壓縮格式');
 for(let i=0;i<count;i++){if(u32(at)!==0x02014b50)throw Error('壓縮檔格式錯誤');const n=u16(at+28),x=u16(at+30),c=u16(at+32);let name=dec.decode(b.slice(at+46,at+46+n));entries.set(name,{method:u16(at+10),flags:u16(at+8),size:u32(at+24),compressed:u32(at+20),offset:u32(at+42)});at+=46+n+x+c}
 async function xml(name,optional=false){const e=entries.get(name);if(!e){if(optional)return null;throw Error('缺少必要工作表')};if(e.size>20*1024*1024||e.flags&1)throw Error('不支援加密或過大的工作表');const o=e.offset;if(u32(o)!==0x04034b50)throw Error('壓縮檔格式錯誤');const s=o+30+u16(o+26)+u16(o+28);if(s+e.compressed>b.length)throw Error('檔案不完整');let bytes=b.slice(s,s+e.compressed);
 if(e.method===8){if(!globalThis.DecompressionStream)throw Error('請更新瀏覽器');const reader=new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();const chunks=[];let len=0;while(true){const r=await reader.read();if(r.done)break;len+=r.value.length;if(len>e.size||len>20*1024*1024){await reader.cancel();throw Error('解壓縮大小異常')}chunks.push(r.value)}bytes=new Uint8Array(len);let pos=0;for(const chunk of chunks){bytes.set(chunk,pos);pos+=chunk.length}}else if(e.method!==0)throw Error('不支援壓縮方式');
 if(bytes.length!==e.size)throw Error('檔案不完整');const text=dec.decode(bytes);if(/<!DOCTYPE|<!ENTITY/i.test(text))throw Error('不支援此 XML');const doc=new DOMParser().parseFromString(text,'application/xml');if(doc.getElementsByTagName('parsererror').length)throw Error('XML 解析失敗');return doc}
 const tags=(n,k)=>Array.from(n.getElementsByTagNameNS('*',k)), str=n=>tags(n,'t').map(t=>t.textContent).join('');
 const shared=await xml('xl/sharedStrings.xml',true), strings=shared?tags(shared,'si').map(str):[];
 const sheet=await xml('xl/worksheets/sheet1.xml');
 const rows=tags(sheet,'row').map(r=>Object.fromEntries(tags(r,'c').map(c=>{const v=tags(c,'v')[0]?.textContent||'',type=c.getAttribute('t');return [(c.getAttribute('r')||'').replace(/\d/g,''),(type==='s'?strings[Number(v)]||'':type==='inlineStr'?str(c):v).trim()]})));
 const hi=rows.findIndex(r=>Object.values(r).includes('直銷商編號')&&Object.values(r).includes('姓名'));if(hi<0)throw Error('找不到 BizWorks 報表表頭');
 const h=rows[hi], hs=Object.values(h), type=hs.some(v=>v.includes('總購貨點數總和'))?'supervisor':hs.some(v=>v.includes('QPV'))?'non_supervisor':hs.some(v=>v.includes('轉介紹點數'))?'preferred':null;
 if(!type)throw Error('無法辨識報表類型');
 const col=k=>Object.keys(h).find(c=>h[c]===k), get=(r,k)=>r[col(k)]||'';
 const columns=Object.entries(h).map(([c,v])=>{const m=v.match(/^(\d{1,2})\/(\d{4})\s+(.+)/);if(!m||Number(m[1])<1||Number(m[1])>12)return null;const kind=m[3];const metric=kind.startsWith('個人購貨點數')?'ppv':kind.startsWith('總購貨點數')?'tv':kind.startsWith('個人點數')?'pv':kind.startsWith('團體點數')?'gv':kind==='QPV'?'qpv':kind==='QDV'?'qdv':null;return metric?{c,month:m[2]+'-'+m[1].padStart(2,'0'),metric}:null}).filter(Boolean);
 const months=[...new Set(columns.map(c=>c.month))].sort();if(!months.length)throw Error('找不到逐月點數');
 const result=[], seen=new Set(), genCounts=Array(6).fill(0);let missing=0, invalid=0;
 for(const r of rows.slice(hi+1)){const gen=get(r,'組織代數')||get(r,'代數'), id=get(r,'直銷商編號');if(!/^[1-6]$/.test(gen)||!id)continue;if(seen.has(id))throw Error('同一報表內有重複會員編號');seen.add(id);genCounts[Number(gen)-1]++;
 const data={};for(const {c,month,metric} of columns){const raw=r[c]||'';const numeric=Number(raw.replace(/,/g,''));const valid=/^[+-]?(?:(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d*)?|\.\d+)$/.test(raw)&&Number.isFinite(numeric);const value=valid?numeric:null;if(!raw)missing++;else if(!valid)invalid++;(data[month]??={})[metric]=value}
 result.push({id,gen:Number(gen),name:get(r,'姓名(當地語言)')||get(r,'姓名（當地語言）')||get(r,'姓名'),rank:get(r,'位階'),data})}
 return {type,months,columns,result,genCounts,missing,invalid}
}
function summarizeReportPreviews(reports){
 const byType=new Map();
 for(const report of reports){
  const group=byType.get(report.type)??[];
  group.push(report);
  byType.set(report.type,group);
 }
 const byMember=new Map();
 const months=new Set();
 for(const [type,group] of byType){
  if(group.length!==1)continue;
  const [report]=group;
  for(const month of report.months)months.add(month);
  for(const {id} of report.result){
   const sources=byMember.get(id)??new Set();
   sources.add(type);
   byMember.set(id,sources);
  }
 }
 return {
  byType,
  months:[...months].sort(),
  uniqueMembers:byMember.size,
  sharedMembers:[...byMember.values()].filter(sources=>sources.size>1).length,
 };
}


const localPointLabels={ppv:'個人購貨點數 PPV',pv:'個人點數 PV',tv:'總購貨點數 TV',gv:'團體點數 GV',qpv:'QPV',qdv:'QDV'};
const localPointOrder={preferred:['pv','ppv','tv','gv','qpv','qdv'],non_supervisor:['ppv','pv','qpv','qdv','tv','gv'],supervisor:['tv','ppv','pv','gv','qpv','qdv']};

function localPointSlice(report,month,metric,generation){
 const rows=report.result
  .filter(member=>!generation||member.gen===generation)
  .map(member=>({...member,points:member.data[month]?.[metric]??null}));
 const known=rows.filter(member=>member.points!==null);
 const total=known.reduce((sum,member)=>sum+member.points,0);
 known.sort((a,b)=>b.points-a.points||a.id.localeCompare(b.id));
 return {
  total:known.length&&Number.isFinite(total)?total:null,
  memberCount:rows.length,
  missingCount:rows.length-known.length,
  sorted:known,
 };
}

function mountLocalPointView(parent,reports){
 if(!reports.size)return;
 const panel=node('div',null,parent,'item');
 node('h3','本機點數查閱',panel);
 const bar=node('div',null,panel,'bar');
 function select(label){
  const wrapper=node('label',label,bar);
  return node('select',null,wrapper);
 }
 const kind=select('報表');
 const month=select('月份');
 const generation=select('代數');
 const metric=select('點數欄位');
 for(const source of reports.keys())node('option',names[source],kind).value=source;
 node('option','全部代數',generation).value='';
 for(let i=1;i<=6;i++)node('option','第 '+i+' 代',generation).value=String(i);
 const summary=node('p','',panel);
 summary.setAttribute('role','status');
 const detail=node('details',null,panel);
 node('summary','查看點數明細',detail);
 const searchLabel=node('label','搜尋姓名或編號',detail);
 const search=node('input',null,searchLabel);
 search.type='search';
 const list=node('div',null,detail);
 const number=new Intl.NumberFormat('zh-TW',{maximumFractionDigits:4});
 let slice;
 function drawRows(){
  list.replaceChildren();
  const query=search.value.trim().toLowerCase();
  const matches=slice.sorted.filter(member=>[member.name,member.id].some(value=>value.toLowerCase().includes(query)));
  for(const member of matches.slice(0,50)){
   node('div',(member.name||member.id)+' · '+member.id+' · 第 '+member.gen+' 代 · '+number.format(member.points),list,'item');
  }
  if(!matches.length)node('p','沒有可顯示的有效點數。',list);
  if(matches.length>50)node('p','顯示前 50 筆，可用姓名或編號縮小範圍。',list);
 }
 function draw(){
  const report=reports.get(kind.value);
  slice=localPointSlice(report,month.value,metric.value,Number(generation.value));
  const total=slice.total===null?'無可加總的點數':localPointLabels[metric.value]+' 合計 '+number.format(slice.total);
  summary.textContent=total+'。'+slice.memberCount+' 筆會員，其中 '+slice.missingCount+' 筆缺少有效點數。';
  search.value='';
  drawRows();
 }
 function chooseMetrics(){
  const report=reports.get(kind.value);
  const previous=metric.value;
  const available=new Set(report.columns.filter(column=>column.month===month.value).map(column=>column.metric));
  const options=localPointOrder[kind.value].filter(name=>available.has(name));
  metric.replaceChildren();
  for(const name of options)node('option',localPointLabels[name],metric).value=name;
  metric.value=options.includes(previous)?previous:options[0];
  draw();
 }
 function chooseSource(){
  const previous=month.value;
  const periods=reports.get(kind.value).months;
  month.replaceChildren();
  for(const period of [...periods].reverse())node('option',period,month).value=period;
  month.value=periods.includes(previous)?previous:periods.at(-1);
  metric.value='';
  chooseMetrics();
 }
 kind.onchange=chooseSource;
 month.onchange=chooseMetrics;
 generation.onchange=metric.onchange=draw;
 search.oninput=drawRows;
 kind.value=reports.keys().next().value;
 chooseSource();
}

function mountReportPreview(v){
 const box=node('div',null,v,'item');
 node('h2','Excel 本機解析預覽',box);
 node('p','選擇你有權處理的優惠顧客、非督導或督導 XLSX，各一份。檔案與查閱結果只在目前頁面處理。',box);
 const input=node('input',null,box);
 input.type='file';
 input.accept='.xlsx';
 input.multiple=true;
 input.setAttribute('aria-label','選擇 BizWorks 點數報表');
 const status=node('p','',box);
 status.setAttribute('role','status');
 const clearPreview=node('button','清除本機報表',box);
 clearPreview.disabled=true;
 const output=node('div',null,box);
 let run=0;
 clearPreview.onclick=()=>{
  run++;
  input.value='';
  output.replaceChildren();
  status.textContent='已清除本機報表。';
  clearPreview.disabled=true;
 };
 input.onchange=async()=>{
  const id=++run;
  output.replaceChildren();
  const files=Array.from(input.files);
  input.value='';
  status.textContent='';
  clearPreview.disabled=!files.length;
  if(!files.length)return;
  if(files.length>3){
   status.textContent='最多選擇三份報表。';
   return;
  }
  status.textContent='解析中…';
  const results=await Promise.allSettled(files.map(previewWorkbook));
  if(id!==run||!box.isConnected)return;
  const reports=results.flatMap(item=>item.status==='fulfilled'?[item.value]:[]);
  const summary=summarizeReportPreviews(reports);
  const {byType,months,uniqueMembers,sharedMembers}=summary;
  const rejected=results.length-reports.length;
  const conflicting=[...byType.values()].filter(group=>group.length>1).length;
  const uniqueReports=byType.size-conflicting;
  status.textContent='已辨識 '+reports.length+' / '+results.length+' 份，'+uniqueReports+' 份納入核對。';
  if(rejected){
   results.forEach((item,index)=>{
    if(item.status==='rejected')node('p','第 '+(index+1)+' 份無法預覽：'+item.reason.message,output);
   });
  }
  for(const [type,group] of byType){
   node('h3',names[type],output);
   if(group.length>1){
    node('p','選了 '+group.length+' 份同類報表。請保留一份後重新選檔，這些檔案暫不列入統計。',output);
    continue;
   }
   const [report]=group;
   node('p',report.result.length+' 筆會員，共 '+report.months.length+' 個月（'+report.months[0]+' 至 '+report.months.at(-1)+'）。',output);
   node('p','第一至六代人數：'+report.genCounts.join(' / ')+'。',output);
   node('p','點數缺值 '+report.missing+' 格，格式異常 '+report.invalid+' 格。',output);
   const metrics={preferred:'個人點數 PV（不直接當 PPV）',supervisor:'TV / PV / GV / PPV',non_supervisor:'PV / PPV / QPV / QDV'};
   node('p','點數欄位：'+metrics[type],output);
   const present=new Set(report.months);
   const absent=months.filter(month=>!present.has(month));
   if(absent.length)node('p','其他報表有以下月份，此表沒有：'+absent.join('、')+'。',output);
   if(!report.result.length)node('p','這份報表沒有可預覽的第一至六代會員。',output);
  }
  if(uniqueReports){
   node('p','合計不重複會員：'+uniqueMembers+'。',output);
   if(sharedMembers)node('p','有 '+sharedMembers+' 個會員編號出現在不同報表，正式匯入前須確認。',output);
   mountLocalPointView(output,new Map([...byType].filter(([,group])=>group.length===1).map(([type,[report]])=>[type,report])));
  }
 };
}

const trendFields = new Map([
 ['月份','month'], ['PV','pv'], ['GV','gv'], ['TV','tv'], ['RO','ro'],
]);
const trendLabels = {pv:'個人點數 PV',gv:'團體點數 GV',tv:'總購貨點數 TV',ro:'RO'};
const trendExample = [
 '月份\tPV\tGV\tTV\tRO',
 '2026-09\t120\t300\t420\t15',
 '2026-10\t135\t320\t455\t',
 '2026-11\t150\t350\t500\t20',
].join('\n');

function parseOrgTrend(text){
 const lines = text.replace(/\r\n?/g,'\n').replace(/^\uFEFF/,'').split('\n').filter(line=>line.trim());
 if(lines.length<2)throw Error('請貼上表頭與至少一個月的數字。');
 if(lines.length>25)throw Error('一次最多預覽 24 個月。');
 const fields=lines[0].split('\t').map(label=>trendFields.get(label.trim().toUpperCase()));
 const metrics=fields.filter(field=>field&&field!=='month');
 if(!fields.includes('month')||!metrics.length||fields.includes(undefined)||new Set(fields).size!==fields.length){
  throw Error('請使用「月份」及至少一個 PV、GV、TV、RO 欄位，每個欄位只放一次。');
 }
 const seen=new Set();
 const rows=lines.slice(1).map((line,index)=>{
  const row=index+2;
  const cells=line.split('\t').map(value=>value.trim());
  if(cells.length!==fields.length)throw Error('第 '+row+' 列欄數和表頭不同，請保留空白儲存格。');
  const [year,month]=cells[fields.indexOf('month')].match(/^(\d{4})[-/](\d{1,2})$/)?.slice(1)??[];
  if(!year||Number(month)<1||Number(month)>12)throw Error('第 '+row+' 列月份請使用 YYYY-MM。');
  const period=year+'-'+month.padStart(2,'0');
  if(seen.has(period))throw Error('月份 '+period+' 重複，請每個月只保留一列。');
  seen.add(period);
  const values=Object.fromEntries(metrics.map(metric=>{
   const raw=cells[fields.indexOf(metric)];
   if(!raw)return [metric,null];
   const value=Number(raw.replace(/,/g,''));
   if(!/^[+-]?(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d+)?$/.test(raw)||!Number.isFinite(value)){
    throw Error('第 '+row+' 列 '+metric.toUpperCase()+' 請填數字或留白。');
   }
   return [metric,value];
  }));
  if(metrics.every(metric=>values[metric]===null))throw Error('第 '+row+' 列至少要有一個數值。');
  return {period,values};
 });
 rows.sort((a,b)=>b.period.localeCompare(a.period));
 return {metrics,rows};
}

function mountOrgTrendPreview(v){
 const box=node('div',null,v,'item');
 node('h2','我的組織成長',box);
 node('p','把月份和組織彙總數字貼到下方。資料只在這一頁預覽。',box);
 const label=node('label','下線趨勢月度數字',box);
 label.htmlFor='org-trend-input';
 const input=node('textarea',null,box,'trend-input');
 input.id=label.htmlFor;
 input.rows=5;
 input.maxLength=12000;
 input.spellcheck=false;
 input.placeholder='月份    PV    GV    TV    RO';
 input.setAttribute('aria-describedby','org-trend-help');
 const help=node('p','從試算表複製含表頭的儲存格，或先載入虛擬範例查看格式。',box);
 help.id='org-trend-help';
 const bar=node('div',null,box,'bar');
 const preview=node('button','預覽趨勢',bar);
 const sample=node('button','載入虛擬範例',bar);
 const clear=node('button','清除',bar);
 const status=node('p',null,box);
 status.setAttribute('role','status');
 const output=node('div',null,box);
 const number=new Intl.NumberFormat('zh-TW',{maximumFractionDigits:4});
 let showingExample=false;
 function renderTrend(){
  output.replaceChildren();
  try{
   const {metrics,rows}=parseOrgTrend(input.value);
   status.textContent=(showingExample?'虛擬範例，共 ':'共 ')+rows.length+' 個月。空白表示缺值。';
   for(const {period,values} of rows){
    node('h3',period,output);
    const grid=node('div',null,output,'cards');
    for(const metric of metrics){
     const card=node('div',trendLabels[metric],grid,'card');
     node('strong',values[metric]===null?'缺值':number.format(values[metric]),card);
    }
   }
  }catch(error){
   status.textContent=error.message;
  }
 }
 input.oninput=()=>{
  showingExample=false;
  output.replaceChildren();
  status.textContent='';
 };
 preview.onclick=renderTrend;
 sample.onclick=()=>{
  input.value=trendExample;
  showingExample=true;
  renderTrend();
 };
 clear.onclick=()=>{
  input.value='';
  input.oninput();
  input.focus();
 };
}


const syncExampleFiles = {
 preferred:'preferred.xlsx',
 non_supervisor:'non-supervisor.xlsx',
 supervisor:'supervisor.xlsx',
 trend:'trend.tsv',
};


function summarizeFixturePoints(report){
 const months=Object.fromEntries(report.months.map(month=>[month,{}]));
 for(const member of report.result){
  for(const [month,points] of Object.entries(member.data)){
   for(const [metric,value] of Object.entries(points)){
    const old=months[month][metric]??null;
    months[month][metric]=value===null?old:(old??0)+value;
   }
  }
 }
 return {count:report.result.length,months};
}

async function saveSyncFixtureSummary(reports){
 const summary=Object.fromEntries(reports.map(report=>[report.source,report.summary]));
 return req('/rest/v1/rpc/save_sync_fixture_receipt',{
  method:'POST',body:JSON.stringify({p_summary:summary}),
 });
}

function mountSyncFixtureReceipt(v,quota,tools){
 const panel=node('section',null,v,'sync-hero');
 panel.setAttribute('aria-labelledby','sync-title');
 const title=node('h1','報表同步',panel);
 title.id='sync-title';
 if(account?.role!=='owner'){
  node('p','同步由管理員執行。',panel);
  return;
 }
 node('p','一鍵取得四份報表。現階段使用虛擬資料驗收。',panel,'sync-intro');
 const sync=quota?node('button','一鍵同步',panel,'primary-sync'):null;
 const hint=node('p','',panel,'sync-hint');
 hint.setAttribute('aria-live','polite');
 const status=node('p','',panel,'sync-status');
 const toolsPanel=node('div',null,tools,'item');
 node('h3','虛擬報表匯入驗收',toolsPanel);
 const actions=node('div',null,toolsPanel,'bar');
 const save=node('button','試跑並匯入虛擬報表',actions);
 const refresh=node('button','重新讀取驗收紀錄',actions);
 const check=node('button','查詢同步結果',panel,'secondary-sync');
 check.hidden=true;
 status.setAttribute('role','status');
 const reports=node('section',null,v,'report-section');
 reports.setAttribute('aria-labelledby','report-title');
 const reportTitle=node('h2','四份報表',reports);
 reportTitle.id='report-title';
 const stamp=node('p','尚無虛擬同步紀錄',reports,'report-stamp');
 const output=node('div',null,reports);
 let busy=false;
 let hasReceipt=false;
 const date=new Intl.DateTimeFormat('zh-TW',{
  timeZone:'Asia/Taipei',dateStyle:'medium',timeStyle:'short',
 });
 const number=new Intl.NumberFormat('zh-TW',{maximumFractionDigits:4});
 const labels={pv:'PV',ppv:'PPV',gv:'GV',tv:'TV',qpv:'QPV',qdv:'QDV',ro:'RO'};
 function draw(receipt){
  if(!panel.isConnected||(!receipt&&hasReceipt))return;
  output.replaceChildren();
  const cards=node('div',null,output,'report-grid');
  const highlights={preferred:'pv',non_supervisor:'ppv',supervisor:'tv',trend:'tv'};
  for(const source of Object.keys(syncExampleFiles)){
   const card=node('article',null,cards,'report-card');
   node('h3',names[source],card);
   const report=receipt?.summary[source];
   if(!report){
    node('p','待同步',card,'report-stamp');
    continue;
   }
   const month=Object.keys(report.months).sort().at(-1);
   const metric=highlights[source];
   const value=report.months[month][metric];
   node('strong',value==null?'缺值':number.format(value),card,'report-value');
   node('p',month+' · '+labels[metric],card,'report-stamp');
  }
  if(!receipt)return;
  hasReceipt=true;
  stamp.textContent='最近驗收紀錄：'+date.format(new Date(receipt.savedAt))+'（台北時間）';
  const detail=node('details',null,output,'report-detail');
  node('summary','查看月度明細',detail);
  for(const source of Object.keys(syncExampleFiles)){
   const report=receipt.summary[source];
   node('h3',names[source]+' · '+report.count+(source==='trend'?' 個月':' 筆虛擬會員'),detail);
   for(const month of Object.keys(report.months).sort().reverse()){
    const metrics=Object.entries(report.months[month]).map(([metric,value])=>
     labels[metric]+' '+(value===null?'缺值':number.format(value))
    );
    node('div',month+' · '+metrics.join(' / '),detail,'item');
   }
  }
 }
 draw(null);
 async function run(message,job){
  if(busy)return;
  busy=true;
  save.disabled=refresh.disabled=check.disabled=true;
  status.textContent=message;
  try{
   const result=await job();
   if(panel.isConnected)status.textContent=result;
  }catch{
   if(panel.isConnected)status.textContent='無法完成驗收，請稍後再試。';
  }finally{
   busy=false;
   save.disabled=refresh.disabled=check.disabled=false;
  }
 }
 refresh.onclick=()=>run('正在讀取驗收紀錄…',async()=>{
  const receipt=await req('/rest/v1/rpc/read_sync_fixture_receipt',{method:'POST',body:'{}'});
  draw(receipt);
  if(receipt)check.hidden=true;
  return '';
 });
 check.onclick=()=>run('正在查詢同步結果…',async()=>{
  const receipt=await req('/rest/v1/rpc/read_sync_fixture_receipt',{method:'POST',body:'{}'});
  draw(receipt);
  check.hidden=Boolean(receipt);
  return receipt?'已讀取驗收紀錄。':'目前沒有驗收紀錄，可以稍後再查。';
 });
 save.onclick=()=>run('正在取得並解析四份虛擬報表…',async()=>{
  const signal=AbortSignal.timeout(10000);
  const reports=await Promise.all(Object.keys(syncExampleFiles).map(source=>readSyncExample(source,signal)));
  const failed=reports.filter(report=>report.stage!=='成功');
  if(failed.length)return '未儲存。'+failed.map(report=>names[report.source]+' '+report.stage).join('、')+'。';
  if(!panel.isConnected)return '';
  const receipt=await saveSyncFixtureSummary(reports);
  draw(receipt);
  return receipt.inserted?'四份虛擬報表的摘要已儲存。':'相同版本已儲存，已載入原驗收紀錄。';
 });
 if(sync)quota.bind(sync,()=>run('正在同步四份報表…',async()=>{
  check.hidden=true;
  let result;
  try{
   const response=await fetch('/api/browser-probe',{
    method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},
    cache:'no-store',signal:AbortSignal.timeout(65000),body:JSON.stringify({mode:'cloud_sync'}),
   });
   result=await response.json();
  }catch{
   check.hidden=false;
   return '同步連線中斷，請先查詢同步結果。';
  }
  if(result.code==='sync_saved'&&result.saved===true){
   draw(result.receipt);
   return result.receipt.inserted?'一鍵同步完成，四份虛擬報表摘要已儲存。':'一鍵同步完成，已載入同版本的驗收紀錄。';
  }
  const messages={
   login_required:'登入已失效，請重新登入。',
   owner_required:'此功能限已開通的管理員。',
   daily_limit_reached:'今天的雲端測試額度已用完。',
   browserbase_not_configured:'正式環境缺少 Browserbase 設定。',
   sync_save_unverified:'已取得四份報表，儲存結果待確認。',
   session_close_unverified:'工作階段關閉尚未確認，這次未進入儲存。',
   browser_connection_timeout:'等待 Chromium 連線逾時。',
   browser_connection_failed:'Chromium 連線失敗。',
   cloud_fixture_page_unverified:'雲端瀏覽器未能開啟虛擬測試頁。',
  };
  if(result.code==='sync_save_unverified')check.hidden=false;
  if(messages[result.code]||messages[result.diagnostic])return messages[result.code]||messages[result.diagnostic];
  if(Array.isArray(result.received)){
   const missing=Object.keys(syncExampleFiles).filter(source=>!result.received.includes(source));
   if(missing.length)return '這次未儲存。尚未取得：'+missing.map(source=>names[source]).join('、')+'。';
  }
  return '無法完成一鍵同步。';
 }),hint);
 refresh.onclick();
 return draw;
}

async function parseSyncExample(source,blob){
 try{
  if(source==='trend'){
   const {rows}=parseOrgTrend(await blob.text());
   const months=Object.fromEntries(rows.map(({period,values})=>[period,values]));
   return {source,stage:'成功',count:rows.length,first:rows.at(-1).period,last:rows[0].period,summary:{count:rows.length,months}};
  }
  const report=await previewWorkbook(new File([blob],syncExampleFiles[source]));
  if(report.type!==source||!report.result.length)throw Error('報表類型或內容不符');
  return {source,stage:'成功',count:report.result.length,first:report.months[0],last:report.months.at(-1),summary:summarizeFixturePoints(report)};
 }catch{
  return {source,stage:'解析失敗'};
 }
}

async function readSyncExample(source,signal){
 try{
  const response=await fetch('/examples/sync/'+syncExampleFiles[source],{signal,credentials:'omit',redirect:'error'});
  if(response.ok)return parseSyncExample(source,await response.blob());
 }catch{
  // A failed download should leave the other reports available.
 }
 return {source,stage:'取得失敗'};
}


function mountBrowserProbeQuota(v){
 if(account?.role!=='owner')return null;
 const panel=node('div',null,v,'item');
 node('h3','雲端測試額度',panel);
 const status=node('p','正在查詢額度…',panel);
 status.setAttribute('role','status');
 const refreshButton=node('button','更新額度',panel);
 const buttons=[];
 let available=null, running=false, request=0, resetLabel='';
 const formatted=new Intl.DateTimeFormat('zh-TW',{
  timeZone:'Asia/Taipei',month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hourCycle:'h23',
 });
 function updateButtons(){
  for(const {button,hint} of buttons){
   button.disabled=running||available===false;
   if(hint)hint.textContent=available===false?'今日測試額度已用完。'+resetLabel+'（台北時間）重設。':'';
  }
 }
 async function refresh(){
  const current=++request;
  refreshButton.disabled=true;
  try{
   const result=await req('/rest/v1/rpc/browser_probe_quota',{method:'POST',body:'{}'});
   if(current!==request||!panel.isConnected)return;
   const reset=new Date(result.resetsAt);
   if(typeof result.available!=='boolean'||Number.isNaN(reset.valueOf()))throw Error('invalid quota');
   available=result.available;
   resetLabel=formatted.format(reset);
   status.textContent=(available?'今日可再測 1 次。':'今日已用完。')+' 台北時間 '+resetLabel+' 重設。';
  }catch{
   if(current!==request||!panel.isConnected)return;
   available=null;
   status.textContent='暫時無法查詢額度，啟動時仍會由伺服器核對。';
  }finally{
   if(current===request){
    updateButtons();
    refreshButton.disabled=false;
   }
  }
 }
 refreshButton.onclick=refresh;
 refresh();
 return {
  bind(button,action,hint){
   buttons.push({button,hint});
   updateButtons();
   button.onclick=async()=>{
    if(running||available===false)return;
    running=true;
    updateButtons();
    try{
     await action();
    }finally{
     if(panel.isConnected)await refresh();
     running=false;
     updateButtons();
    }
   };
  },
 };
}

function cloudTestHistory(ownerId){
 const key='courage-cloud-test-summary:'+ownerId;
 let latest=[];
 try{
  const saved=JSON.parse(localStorage.getItem(key)??'[]');
  if(Array.isArray(saved))latest=saved.filter(entry=>
   entry&&Number.isFinite(entry.at)&&entry.at>0&&entry.at<=Date.now()&&
   Number.isFinite(entry.elapsedMs)&&entry.elapsedMs>=0&&entry.elapsedMs<=60000&&
   Number.isInteger(entry.successCount)&&entry.successCount>=0&&entry.successCount<=4&&
   typeof entry.closed==='boolean'
  ).slice(0,5);
 }catch{
  // Storage may be unavailable in private browsing.
 }
 return {
  get entries(){return latest;},
  add(result,successCount){
   if(!Number.isFinite(result.elapsedMs)||result.elapsedMs<0||result.elapsedMs>60000)return;
   latest=[{at:Date.now(),elapsedMs:result.elapsedMs,successCount,closed:result.closed===true},...latest].slice(0,5);
   try{localStorage.setItem(key,JSON.stringify(latest))}catch{}
  },
 };
}

function showSyncExampleResults(output,results,onRetry){
 output.replaceChildren();
 for(const {source,stage,count,first,last,localCheck} of results){
  const line=node('div',null,output,'item');
  node('strong',names[source]+'：'+stage,line);
  if(stage==='成功'){
   const unit=source==='trend'?' 個月':' 筆虛擬會員';
   node('div',count+unit+' · '+(first===last?first:first+' 至 '+last),line);
  }
  if(localCheck)node('p','本機補驗：'+localCheck.stage,line);
  if(stage!=='成功'&&localCheck?.stage!=='成功'){
   const button=node('button','本機補驗'+names[source],line);
   button.onclick=()=>onRetry(source);
  }
 }
 return results.filter(result=>result.stage==='成功').length+' / '+results.length+' 份已取得並解析。';
}

function mountSyncExample(v,quota,showReceipt){
 const panel=node('div',null,v,'item');
 node('h2','虛擬報表流程測試',panel);
 node('p','取得三份虛擬 Excel 與一份虛擬下線趨勢，解析後顯示結果。',panel);
 const local=node('button','試跑四份虛擬報表',panel);
 const isOwner=Boolean(quota);
 const cloud=node('button','用雲端瀏覽器試跑',panel);
 cloud.hidden=!isOwner;
 if(isOwner)node('p','雲端試跑只開一個空白 Chromium，並與空白連線測試共用每日一次額度。',panel);
 const feedback=node('p','',panel);
 feedback.setAttribute('role','status');
 const output=node('div',null,panel);
 const saveCloud=node('button','儲存這次雲端試跑摘要',panel);
 saveCloud.hidden=true;
 const sources=Object.keys(syncExampleFiles);
 const history=isOwner?cloudTestHistory(owner):null;
 const historyOutput=isOwner?node('div',null,panel):null;
 let currentResults=[];
 let isCloudResult=false;
 let running=false;
 function renderHistory(){
  if(!historyOutput)return;
  historyOutput.replaceChildren();
  if(!history.entries.length)return;
  const section=node('details',null,historyOutput);
  node('summary','本裝置最近的雲端試跑',section);
  const dateFormat=new Intl.DateTimeFormat('zh-TW',{
   timeZone:'Asia/Taipei',month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hourCycle:'h23',
  });
  for(const entry of history.entries){
   node('p',dateFormat.format(entry.at)+' · '+entry.successCount+' / 4 份 · '+(entry.elapsedMs/1000).toFixed(1)+' 秒 · '+(entry.closed?'已關閉':'關閉未確認'),section);
  }
 }
 renderHistory();
 function drawResults(){
  return showSyncExampleResults(output,currentResults,async source=>{
   await runExample(async()=>{
    const result=await readSyncExample(source,AbortSignal.timeout(10000));
    const index=currentResults.findIndex(item=>item.source===source);
    if(isCloudResult)currentResults[index].localCheck=result;
    else currentResults[index]=result;
    const summary=drawResults();
    return isCloudResult?'雲端結果保留。'+names[source]+'本機補驗：'+result.stage+'。':summary;
   },'正在本機補驗…',false);
  });
 }
 async function runExample(work,waiting,clear=true){
  if(running)return;
  running=true;
  local.disabled=true;
  feedback.textContent=waiting;
  if(clear){
   currentResults=[];
   output.replaceChildren();
   saveCloud.hidden=true;
  }
  try{
   const message=await work();
   if(panel.isConnected)feedback.textContent=message;
  }catch{
   if(panel.isConnected)feedback.textContent='這次試跑未完成。';
  }finally{
   local.disabled=false;
   running=false;
  }
 }
 local.onclick=()=>runExample(async()=>{
  isCloudResult=false;
  const signal=AbortSignal.timeout(10000);
  currentResults=await Promise.all(sources.map(source=>readSyncExample(source,signal)));
  return drawResults();
 },'正在取得並解析虛擬報表…');
 if(isOwner)quota.bind(cloud,()=>runExample(async()=>{
  isCloudResult=true;
  const response=await fetch('/api/browser-probe',{
   method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},
   cache:'no-store',body:JSON.stringify({mode:'cloud_fixtures'}),
  });
  const result=await response.json();
  const messages={
   login_required:'登入已失效，請重新登入。',
   owner_required:'此功能限已開通的管理員。',
   daily_limit_reached:'今天的雲端測試額度已用完。',
   browserbase_not_configured:'正式環境缺少 Browserbase 設定。',
   session_create_failed:'無法建立雲端瀏覽器。',
   browser_connection_url_invalid:'雲端瀏覽器的連線地址無法使用。',
   browser_connection_timeout:'等待 Chromium 連線逾時。',
   browser_connection_failed:'Chromium 連線失敗。',
   cloud_fixture_timeout:'等待雲端讀取虛擬檔案逾時。',
   cloud_fixture_page_unverified:'雲端瀏覽器未能確認已開啟本網站的虛擬測試頁。',
   cloud_fixture_failed:'雲端瀏覽器無法讀取虛擬檔案。',
   cloud_fixtures_incomplete:'部分檔案未取得或未通過完整性檢查。',
   session_close_unverified:'尚未確認工作階段關閉。',
  };
  if(!result.created)return messages[result.code]||messages[result.diagnostic]||'暫時無法開始雲端試跑。';
  currentResults=await Promise.all(sources.map(async source=>{
   const data=result.fixtures?.[source];
   if(typeof data!=='string')return {source,stage:'取得未確認'};
   const bytes=Uint8Array.from(atob(data),character=>character.charCodeAt(0));
   return parseSyncExample(source,new Blob([bytes]));
  }));
  const passed=currentResults.filter(item=>item.stage==='成功').length;
  history.add(result,passed);
  renderHistory();
  saveCloud.hidden=!(result.closed===true&&result.diagnostic==='cloud_fixtures_verified'&&passed===sources.length);
  const summary=drawResults();
  const elapsed=Number.isFinite(result.elapsedMs)?' 從請求建立到本次檢查結束約 '+(result.elapsedMs/1000).toFixed(1)+' 秒。':'';
  const closed=result.closed?'工作階段已確認關閉。':'工作階段關閉未確認。';
  return summary+' '+(messages[result.diagnostic]||'')+closed+elapsed;
 },'正在啟動雲端瀏覽器並取得虛擬報表…'));
 saveCloud.onclick=()=>{
  if(saveCloud.hidden||running)return;
  return runExample(async()=>{
   saveCloud.disabled=true;
   try{
    const receipt=await saveSyncFixtureSummary(currentResults);
    if(panel.isConnected){
     showReceipt?.(receipt);
     saveCloud.hidden=true;
    }
    return receipt.inserted?'已儲存四份雲端試跑摘要。':'相同版本已有驗收紀錄，已載入原摘要。';
   }catch{
    return '儲存失敗，這次雲端試跑結果已保留。可直接再按儲存。';
   }finally{
    saveCloud.disabled=false;
   }
  },'正在儲存虛擬報表摘要…',false);
 };
}

function mountCloudDemo(v){
 if(account?.role!=='owner')return;
 const panel=node('div',null,v,'item');node('h2','跨裝置雲端測試',panel);node('p','只建立五筆固定虛擬會員，不會上傳你選取的 Excel。',panel);
 const add=node('button','建立雲端測試資料',panel),remove=node('button','清除測試資料',panel);
 async function run(clearDemo){if(!confirm(clearDemo?'確認清除五筆虛擬會員及其測試紀錄？':'確認建立五筆虛擬會員供跨裝置驗收？'))return;add.disabled=remove.disabled=true;
 try{await req('/rest/v1/rpc/demo_data',{method:'POST',body:JSON.stringify({p_remove:clearDemo})});await load();$('status').textContent=clearDemo?'測試資料已清除':'雲端測試資料已建立，請以手機登入同一帳號。';render()}catch(e){$('status').textContent=e.message}finally{add.disabled=remove.disabled=false}}
 add.onclick=()=>run(false);remove.onclick=()=>run(true);
}

function mountSyncJobs(v,quota){
 const panel=node('div',null,v,'item');
 node('h2','雲端同步任務中心',panel);
 node('p','用虛擬任務測試四份報表的結果和重試。這裡只更新模擬紀錄。',panel);
 const g=node('select',null,panel),m=node('select',null,panel);
 g.setAttribute('aria-label','組織代數');
 m.setAttribute('aria-label','報表月份');
 for(const i of [1,3,6]){const o=node('option','第一至'+i+'代',g);o.value=i}
 for(const i of [1,3,6,12,24]){const o=node('option','最近'+i+'個月',m);o.value=i}
 g.value='6';
 m.value='12';
 node('p','中文姓名：包含；下線趨勢：仍以官方可見月份為限。',panel);
 const isOwner=account?.role==='owner';
 const label=node('label','模擬結果',panel);
 label.htmlFor='sync-simulation-scenario';
 const scenario=node('select',null,label);
 scenario.id=label.htmlFor;
 node('option','四份報表皆成功',scenario).value='';
 for(const [source,name] of Object.entries(names))node('option','模擬'+name+'失敗',scenario).value=source;
 label.hidden=!isOwner;
 const go=node('button','建立模擬同步任務',panel);
 const refresh=node('button','重新整理紀錄',panel);
 const feedback=node('p','',panel);
 feedback.setAttribute('role','status');
 const out=node('div',null,panel);
 go.hidden=!isOwner;
 let pending=false;
 let read=0;
 const statuses={queued:'等待中',running:'處理中',pending:'等待中',succeeded:'成功',failed:'失敗',cancelled:'已取消',simulated:'已建立模擬紀錄'};
 async function show(){
  const current=++read;
  const data=await req('/rest/v1/sync_jobs?select=id,mode,status,requested_at,generations,months,sync_job_reports(source,status,retry_count)&order=requested_at.desc&limit=10');
  if(current!==read||!panel.isConnected)return;
  out.replaceChildren();
  if(!data.length)node('p','尚無同步任務',out);
  for(const job of data){
   const simulated=job.mode==='simulation';
   const reports=job.sync_job_reports||[];
   const completed=reports.filter(report=>['simulated','succeeded'].includes(report.status)).length;
   const failed=reports.filter(report=>report.status==='failed').length;
   node('h3',(simulated?'模擬任務':'正式任務')+' · '+new Date(job.requested_at).toLocaleString('zh-TW'),out);
   node('p','第一至'+job.generations+'代 / '+job.months+'個月 / '+(simulated&&failed&&completed?'部分成功':statuses[job.status]||job.status),out);
   if(reports.length)node('p',completed+' 份成功，'+failed+' 份失敗。',out);
   for(const report of reports){
    const line=node('div',null,out,'item');
    const state=report.status==='simulated'&&report.retry_count?'重試成功':statuses[report.status]||report.status;
    node('div',names[report.source]+'：'+state,line);
    if(simulated&&report.status==='failed'&&isOwner){
     const retry=node('button','重試'+names[report.source],line);
     retry.onclick=async()=>runAction(retry,async()=>{
      const changed=await req('/rest/v1/rpc/retry_simulated_report',{
       method:'POST',body:JSON.stringify({p_job_id:job.id,p_source:report.source}),
      });
      return changed?names[report.source]+'模擬重試成功。':'這份報表目前無需重試，已更新紀錄。';
     });
    }
   }
  }
 }
 async function refreshJobs(){
  try{await show()}catch(error){if(panel.isConnected)feedback.textContent='讀取紀錄失敗：'+error.message}
 }
 async function runAction(button,action){
  if(pending)return;
  pending=true;
  button.disabled=true;
  feedback.textContent='處理中…';
  try{
   const message=await action();
   feedback.textContent=message;
   await refreshJobs();
  }catch(error){
   feedback.textContent='操作失敗：'+error.message+(button===go?'（建立任務請間隔 15 秒）':'');
  }finally{
   pending=false;
   button.disabled=false;
  }
 }
 go.onclick=async()=>runAction(go,async()=>{
  const body={p_generations:Number(g.value),p_months:Number(m.value)};
  const failedSource=scenario.value;
  if(failedSource)body.p_failed_source=failedSource;
  await req('/rest/v1/rpc/'+(failedSource?'simulate_sync_failure':'simulate_sync'),{method:'POST',body:JSON.stringify(body)});
  return '已建立模擬任務。';
 });
 if(account?.role==='owner'){
  node('h3','雲端瀏覽器測試',v);
  node('p','測試會開啟並關閉一個空白瀏覽器。每天可執行一次，以台北時間計算。',v);
  const probe=node('button','測試雲端瀏覽器',v);
  const report=node('p','',v);
  report.setAttribute('role','status');
  quota.bind(probe,async()=>{
   report.textContent='正在驗證空白瀏覽器連線與關閉狀態…';
   try{
    const response=await fetch('/api/browser-probe',{
     method:'POST',headers:{Authorization:'Bearer '+token},cache:'no-store',
    });
    const result=await response.json();
    const messages={
     login_required:'登入已失效，請重新登入。',
     owner_required:'此功能限已開通的管理員。',
     browserbase_not_configured:'正式環境缺少 Browserbase 設定。',
     daily_limit_reached:'今天的測試額度已用完。',
     probe_passed:'空白瀏覽器已建立、成功連線並確認關閉。',
    };
    report.textContent=messages[result.code]||'測試尚未通過，請查看部署狀態。';
    if(result.code==='probe_incomplete'){
     const details={
      session_create_failed:'雲端工作階段建立失敗。',
      browser_connection_url_invalid:'Browserbase 回傳的連線地址無法使用。',
      browser_connection_timeout:'等待 Chromium 連線逾時。',
      browser_connection_failed:'Chromium 連線失敗。',
      blank_tab_timeout:'已連到 Chromium，等待空白分頁驗證逾時。',
      blank_tab_unverified:'已連到 Chromium，空白分頁驗證未通過。',
      session_close_unverified:'空白分頁驗證通過，尚未確認工作階段關閉。',
     };
     report.textContent='建立 '+(result.created?'成功':'未確認')+'、連線 '+(result.connected?'成功':'未確認')+'、關閉 '+(result.closed?'已確認':'未確認')+'。'+(details[result.diagnostic]||'');
    }
   }catch{
    report.textContent='目前無法取得測試結果。';
   }
  });
 }
 refresh.onclick=refreshJobs;refreshJobs();
}
