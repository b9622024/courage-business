'use strict';

const dashboardSources={
 preferred:{file:'preferred.xlsx',title:'優惠顧客',metric:'pv',label:'個人點數',tag:'優'},
 non_supervisor:{file:'non-supervisor.xlsx',title:'非督導',metric:'ppv',label:'個人購貨點數',tag:'非'},
 supervisor:{file:'supervisor.xlsx',title:'督導',metric:'tv',label:'總購貨點數',tag:'督'},
 trend:{file:'trend.tsv',title:'下線趨勢',metric:'tv',label:'組織總購貨點數',tag:'勢'},
};
const dashboardNumber=new Intl.NumberFormat('zh-TW',{maximumFractionDigits:1});
const dashboardDate=new Intl.DateTimeFormat('zh-TW',{timeZone:'Asia/Taipei',month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});

const activityMetric={preferred:'pv',non_supervisor:'ppv',supervisor:'tv'};
const leaderboardMetrics={
 preferred_pv:{source:'preferred',metric:'pv',label:'優惠顧客 · PV'},
 non_supervisor_ppv:{source:'non_supervisor',metric:'ppv',label:'非督導 · PPV'},
 supervisor_ppv:{source:'supervisor',metric:'ppv',label:'督導 · PPV'},
 supervisor_tv:{source:'supervisor',metric:'tv',label:'督導 · TV'},
};
const generations=[1,2,3,4,5,6];

function memberActivity(member,period){
 const groups=new Set();
 const flags=new Set();
 for(const [source,report] of Object.entries(member.reports)){
  groups.add(report.gen);
  const value=report.months[period]?.[activityMetric[source]];
  if(Number.isFinite(value))flags.add(value>0);
 }
 return {
  gen:groups.size===1?[...groups][0]:null,
  active:flags.size===1?[...flags][0]:null,
  hasPoints:flags.size>0,
 };
}

function calculateTeamMonths(workbooks,directory){
 const periods=[...new Set(Object.values(workbooks).flatMap(report=>report.months))].sort();
 return Object.fromEntries(periods.flatMap(period=>{
  const members=new Map(directory.map(member=>[member.id,memberActivity(member,period)]));
  if(![...members.values()].some(entry=>entry.hasPoints))return [];
  const groups=Object.fromEntries(generations.map(gen=>[gen,{active:0,valid:0}]));
  let unknown=0;
  for(const {gen,active} of members.values()){
   if(gen===null||active===null){unknown++;continue;}
   groups[gen].valid++;
   if(active)groups[gen].active++;
  }
  const rankings=Object.fromEntries(Object.entries(leaderboardMetrics).map(([key,{source,metric}])=>{
   const byGeneration=Object.fromEntries(generations.map(gen=>[gen,[]]));
   for(const person of workbooks[source]?.result??[]){
    const amount=person.data[period]?.[metric];
    if(Number.isFinite(amount)&&amount>0&&members.get(person.id)?.gen===person.gen){
     byGeneration[person.gen].push({name:person.name||person.id,id:person.id,amount});
    }
   }
   for(const gen of generations){
    byGeneration[gen]=byGeneration[gen].sort((a,b)=>b.amount-a.amount||a.id.localeCompare(b.id)).slice(0,10);
   }
   return [key,byGeneration];
  }));
  return [[period,{groups,unknown,rankings}]];
 }));
}

function sumTeamGroups(month,through){
 return generations.slice(0,through).reduce((sum,gen)=>({
  active:sum.active+month.groups[gen].active,valid:sum.valid+month.groups[gen].valid,
 }),{active:0,valid:0});
}

function showActivityScore(parent,title,{active,valid},prior){
 const card=node('article',null,parent,'metric-card team-score');
 node('h3',title,card,'team-label');
 const rate=valid?dashboardNumber.format(active/valid*100)+'%':'缺資料';
 node('strong',rate,card,'metric-value');
 node('p',active+' / '+valid+' 位有效會員',card,'metric-caption');
 if(valid&&prior?.valid){
  const difference=(active/valid-prior.active/prior.valid)*100;
  const rounded=Math.round(difference*10)/10;
  node('p','較上月 '+(rounded>0?'+':'')+dashboardNumber.format(rounded)+' 個百分點',card,'metric-caption');
 }
}

const appDemoStates=new WeakMap();

function getAppDemoState(){
 let state=appDemoStates.get(account);
 if(!state){
  let snapshot=null;
  try{
   const value=JSON.parse(localStorage.getItem('courage-report-dashboard:'+owner)??'null');
   if(Number.isFinite(value?.syncedAt)&&Object.keys(dashboardSources).every(source=>value.reports?.[source]?.months))snapshot=value;
  }catch{}
  state={snapshot,files:new Map(),failed:[],phase:'idle',saved:true};
  appDemoStates.set(account,state);
 }
 return state;
}

function readAppDashboard(){
 const state=getAppDemoState();
 return state.localSnapshot??state.snapshot;
}

function dashboardDataLabel(snapshot){
 return snapshot?.source==='local'?'本機報表':'模擬資料';
}

async function readLocalDashboard(files,previous){
 if(!files.length||files.length>4)throw Error('請選 1 至 4 份不同類型的報表。');
 const parsed=await Promise.all(files.map(async file=>{
  if(/\.tsv$/i.test(file.name)){
   if(file.size>120000)throw Error('下線趨勢檔案最多 120 KB。');
   return {type:'trend',summary:await parseSyncReport('trend',file)};
  }
  return previewWorkbook(file);
 }));
 if(new Set(parsed.map(report=>report.type)).size!==parsed.length)throw Error('同一類報表請只選一份。');
 if(parsed.some(report=>report.type!=='trend'&&(!report.result.length||report.invalid))){
  throw Error('有報表缺少可用的會員列，或含有格式異常的點數。');
 }
 const workbooks={...previous?.workbooks};
 const reports={...previous?.reports};
 for(const report of parsed){
  if(report.type==='trend')reports.trend=report.summary;
  else{
   workbooks[report.type]=report;
   reports[report.type]=summarizePointReport(report);
  }
 }
 const memberDirectory=buildMemberDirectory(workbooks);
 return {source:'local',syncedAt:Date.now(),reports,workbooks,memberDirectory,
  teamMonths:calculateTeamMonths(workbooks,memberDirectory),notes:previous?.notes??new Map()};
}

async function readDashboardFixture(source,signal){
 const {file}=dashboardSources[source];
 const response=await fetch('/examples/app-demo/'+file,{credentials:'omit',signal,redirect:'error'});
 if(!response.ok)throw Error('取得失敗');
 const input=new File([await response.blob()],file);
 const workbook=source==='trend'?null:await previewWorkbook(input);
 if(workbook&&(workbook.type!==source||!workbook.result.length||workbook.invalid))throw Error('格式不符');
 const {count,months}=workbook?summarizePointReport(workbook):await parseSyncReport(source,input);
 return {summary:{count,months},workbook};
}

async function syncAppDemo(state){
 if(state.phase==='running')return;
 const syncAccount=account;
 const syncOwner=owner;
 const sources=state.phase==='failed'?state.failed:Object.keys(dashboardSources);
 if(state.phase!=='failed')state.files.clear();
 state.failed=[];
 state.phase='running';
 state.draw();
 const signal=AbortSignal.timeout(12000);
 await Promise.all(sources.map(async source=>{
  try{
   state.files.set(source,await readDashboardFixture(source,signal));
  }catch{
   state.failed.push(source);
  }
  state.draw();
 }));
 if(account!==syncAccount)return;
 if(state.failed.length){
  state.phase='failed';
 }else{
  try{
   const reports=Object.fromEntries([...state.files].map(([source,result])=>[source,result.summary]));
   const workbooks=Object.fromEntries([...state.files].filter(([,result])=>result.workbook).map(([source,result])=>[source,result.workbook]));
   const memberDirectory=buildMemberDirectory(workbooks);
   state.snapshot={syncedAt:Date.now(),reports,teamMonths:calculateTeamMonths(workbooks,memberDirectory),memberDirectory};
   state.phase='complete';
   state.saved=true;
   try{localStorage.setItem('courage-report-dashboard:'+syncOwner,JSON.stringify(state.snapshot));}catch{state.saved=false;}
  }catch{
   state.phase='invalid';
  }finally{
   state.files.clear();
  }
 }
 state.draw();
}

function dashboardPeriods(report,metric){
 if(!report)return [];
 return Object.keys(report.months).filter(month=>Number.isFinite(report.months[month][metric])).sort();
}

function previousDashboardMonth(period){
 const [year,month]=period.split('-').map(Number);
 return month===1?(year-1)+'-12':year+'-'+String(month-1).padStart(2,'0');
}

function reportMonthChange(report,metric,period){
 const value=report.months[period]?.[metric];
 const prior=report.months[previousDashboardMonth(period)]?.[metric];
 return Number.isFinite(value)&&Number.isFinite(prior)?value-prior:null;
}

function showMonthChange(parent,change){
 if(change===null)return;
 const prefix=change>0?'+':'';
 node('small','較上月 '+prefix+dashboardNumber.format(change),parent,change<0?'month-down':'month-change');
}

function showDashboardCards(parent,data,openReport){
 const grid=node('div',null,parent,'dashboard-grid');
 for(const [source,info] of Object.entries(dashboardSources)){
  const report=data?.reports[source];
  if(data?.source==='local'&&!report)continue;
  const card=node(report?'button':'article',null,grid,'metric-card metric-'+source);
  if(report){
   card.type='button';
   card.onclick=()=>openReport(source);
  }
  const heading=node('div',null,card,'metric-heading');
  const icon=node('span',info.tag,heading,'metric-icon');
  icon.setAttribute('aria-hidden','true');
  node('span',info.title,heading);
  const metric=source==='trend'
   ?['tv','pv','gv','ro'].find(field=>dashboardPeriods(report,field).length)??info.metric
   :info.metric;
  const label=metric===info.metric?info.label:reportMetricLabels[metric];
  const latest=dashboardPeriods(report,metric).at(-1);
  node('strong',latest?dashboardNumber.format(report.months[latest][metric]):report?'缺資料':'待同步',card,latest?'metric-value':'metric-empty');
  node('span',latest?label+' · '+latest.replace('-','/'):label,card,'metric-caption');
  if(latest)showMonthChange(card,reportMonthChange(report,metric,latest));
 }
}

function showTrend(parent,data){
 const report=data?.reports.trend;
 const metrics=['tv','pv','gv','ro'].filter(metric=>dashboardPeriods(report,metric).length);
 if(!metrics.length)return;
 const panel=node('section',null,parent,'growth-card');
 const header=node('div',null,panel,'growth-header');
 node('h2','組織走勢',header);
 const label=node('label','走勢點數',header);
 const select=node('select',null,label);
 for(const metric of metrics)node('option',reportMetricLabels[metric],select).value=metric;
 select.value=metrics[0];
 const periodNote=node('p','',header,'metric-caption');
 const chart=node('div',null,panel,'growth-chart');
 function draw(){
  chart.replaceChildren();
  const metric=select.value;
  const periods=dashboardPeriods(report,metric).slice(-6);
  const values=periods.map(period=>report.months[period][metric]);
  const min=Math.min(0,...values);
  const max=Math.max(1,...values);
  periodNote.textContent='最近 '+periods.length+' 個有資料的月份';
  for(const [index,period] of periods.entries()){
   const value=values[index];
   const row=node('div',null,chart,'growth-row');
   node('span',period.replace('-','/'),row);
   const bar=node('meter',null,row);
   bar.min=min;
   bar.max=max;
   bar.value=value;
   bar.setAttribute('aria-label',period+' '+reportMetricLabels[metric]);
   node('strong',dashboardNumber.format(value),row);
  }
 }
 select.onchange=draw;
 draw();
}

function mountAppDashboard(parent,openReport){
 const state=getAppDemoState();
 const hero=node('section',null,parent,'dashboard-hero');
 const top=node('div',null,hero,'hero-top');
 node('span','同步中心',top,'hero-context');
 const badge=node('span','模擬資料',top,'data-badge');
 node('h1','四份報表，一次更新',hero);
 const when=node('p','',hero,'hero-note');
 const action=node('button',null,hero,'main-sync');
 action.type='button';
 const actionLabel=node('span','一鍵同步',action);
 const arrow=node('span','→',action,'sync-arrow');
 arrow.setAttribute('aria-hidden','true');
 const status=node('p','',hero,'dash-status');
 status.setAttribute('role','status');
 const local=node('details',null,hero);
 node('summary','查看本機報表',local);
 const fileLabel=node('label','選擇點數 XLSX 或下線趨勢 TSV',local);
 const input=node('input',null,fileLabel);
 input.type='file';
 input.accept='.xlsx,.tsv';
 input.multiple=true;
 const localStatus=node('p','可分次加入報表。同類報表會以新檔更新，資料只留在此分頁。',local,'hero-note');
 localStatus.setAttribute('role','status');
 const clear=node('button','結束本機查看',local);
 clear.type='button';
 let importRun=0;
 input.onchange=async()=>{
  const files=Array.from(input.files);
  input.value='';
  if(!files.length)return;
  const attempt=++importRun;
  localStatus.textContent='正在讀取本機報表…';
  try{
   const incoming=await readLocalDashboard(files,state.localSnapshot);
   if(attempt!==importRun||!hero.isConnected)return;
   state.localSnapshot=incoming;
   localStatus.textContent='已更新 '+files.length+' 份報表。';
   state.draw();
  }catch(error){
   if(attempt===importRun&&hero.isConnected)localStatus.textContent=error.message;
  }
 };
 clear.onclick=()=>{
  importRun++;
  state.localSnapshot=null;
  localStatus.textContent='已結束本機查看。';
  state.draw();
 };
 const content=node('div',null,parent,'dashboard-content');
 let renderedSnapshot;
 state.draw=()=>{
  if(!hero.isConnected)return;
  const {phase,files,failed,saved}=state;
  const snapshot=state.localSnapshot??state.snapshot;
  const isLocal=snapshot?.source==='local';
  action.hidden=status.hidden=isLocal;
  clear.hidden=!isLocal;
  badge.textContent=dashboardDataLabel(snapshot);
  if(isLocal){
   local.open=true;
   if(renderedSnapshot===undefined)localStatus.textContent='可繼續加入或更新報表。';
  }
  action.disabled=phase==='running';
  actionLabel.textContent=phase==='running'?'同步中…':phase==='failed'?'重試失敗報表':'一鍵同步';
  if(phase==='running')status.textContent='已讀取 '+files.size+' / 4 份模擬報表…';
  if(phase==='failed'){
   const missing=Object.keys(dashboardSources).filter(source=>failed.includes(source)).map(source=>dashboardSources[source].title);
   const kept=snapshot?'，仍顯示上次同步結果':'';
   status.textContent='已讀取 '+files.size+' / 4 份。'+missing.join('、')+'未能更新'+kept+'。';
  }
  if(phase==='invalid')status.textContent='無法整理這次的報表，請再試一次。';
  if(phase==='complete'){
   status.textContent='已更新 4 份模擬報表。點選下方報表可查看月度明細。'+(saved?'':'此裝置無法保存，重新登入後需再同步。');
  }
  if(renderedSnapshot===snapshot)return;
  renderedSnapshot=snapshot;
  when.textContent=isLocal?'已載入：'+Object.keys(dashboardSources).filter(source=>snapshot.reports[source]).map(source=>dashboardSources[source].title).join('、'):snapshot?'上次同步 '+dashboardDate.format(snapshot.syncedAt)+'（台北時間）':'按下同步即可預覽四份報表。';
  content.replaceChildren();
  const area=node('section',null,content,'dashboard-overview');
  node('h2','報表總覽',area);
  if(snapshot?.memberDirectory?.length)content.insertBefore(mountDecisionDashboard(content,snapshot),area);
  showDashboardCards(area,snapshot,openReport);
  showTrend(content,snapshot);
 };
 state.draw();
 action.onclick=()=>syncAppDemo(state);
}

const reportMetricLabels={
 pv:'個人點數 PV',ppv:'個人購貨點數 PPV',tv:'總購貨點數 TV',
 gv:'團體點數 GV',qpv:'QPV',qdv:'QDV',ro:'RO',
};

function reportMonthRows(report,metric,includeMissing=false){
 const periods=includeMissing?Object.keys(report.months).filter(period=>Object.hasOwn(report.months[period],metric)).sort():dashboardPeriods(report,metric);
 if(!periods.length)return [];
 return Object.keys(report.months).sort().reverse()
  .filter(period=>period>=periods[0]&&period<=periods.at(-1))
  .map(period=>{
   const value=report.months[period]?.[metric];
   return {period,value,change:reportMonthChange(report,metric,period)};
  });
}

function mountDashboardReports(parent,selected){
 const data=readAppDashboard();
 node('h1','報表',parent,'app-page-title');
 if(!data){
  node('p','請先到首頁按「一鍵同步」，取得模擬報表。',parent,'empty-reports');
  return;
 }
 const controls=node('div',null,parent,'report-switch');
 controls.setAttribute('aria-label','報表分類');
 const detail=node('section',null,parent,'growth-card report-readout');
 const sources=Object.entries(dashboardSources).filter(([source])=>data.reports[source]);
 let current=data.reports[selected]?selected:sources[0][0];
 const buttons=[];
 let showAllMonths=false;
 function draw(){
  detail.replaceChildren();
  for(const [source,button] of buttons)button.setAttribute('aria-pressed',String(source===current));
  const info=dashboardSources[current],report=data.reports[current];
  node('h2',info.title,detail);
  node('p',dashboardDataLabel(data)+' · 比較同一點數欄位的月度表現',detail,'metric-caption');
  const metrics=Object.keys(reportMetricLabels).filter(key=>dashboardPeriods(report,key).length);
  const label=node('label','點數欄位',detail);
  const select=node('select',null,label);
  select.setAttribute('aria-label','點數欄位');
  for(const key of metrics)node('option',reportMetricLabels[key],select).value=key;
  select.value=metrics.includes(info.metric)?info.metric:metrics[0]??'';
  select.disabled=!metrics.length;
  const list=node('div',null,detail,'month-results');
  list.id='report-month-results';
  const history=node('button','',detail);
  history.type='button';
  history.setAttribute('aria-controls',list.id);
  function drawMonthRows(){
   list.replaceChildren();
   const rows=reportMonthRows(report,select.value);
   history.hidden=rows.length<=6;
   history.textContent=showAllMonths?'收合至最近 6 個月':'查看全部 '+rows.length+' 個月';
   history.setAttribute('aria-expanded',String(showAllMonths&&!history.hidden));
   if(!rows.length)node('p','這份報表沒有可查閱的點數。',list);
   for(const {period,value,change} of (showAllMonths?rows:rows.slice(0,6))){
    const row=node('div',null,list,'month-row');
    node('span',period.replace('-','/'),row);
    const numbers=node('div',null,row,'report-month-numbers');
    node('strong',Number.isFinite(value)?dashboardNumber.format(value):'缺值',numbers);
    showMonthChange(numbers,change);
   }
  }
  history.onclick=()=>{
   showAllMonths=!showAllMonths;
   drawMonthRows();
  };
  select.onchange=drawMonthRows;
  drawMonthRows();
 }
 for(const [source,info] of sources){
  const button=node('button',info.title,controls);
  button.type='button';
  button.onclick=()=>{if(current!==source){current=source;showAllMonths=false;draw();}};
  buttons.push([source,button]);
 }
 draw();
}

function buildMemberDirectory(workbooks){
 const members=new Map();
 for(const [source,report] of Object.entries(workbooks)){
  for(const {id,name,rank,gen,data} of report.result){
   const member=members.get(id)??{id,name:name||id,reports:{}};
   if(member.name===id&&name)member.name=name;
   member.reports[source]={rank,gen,months:data};
   members.set(id,member);
  }
 }
 return [...members.values()].sort((a,b)=>a.name.localeCompare(b.name,'zh-TW')||a.id.localeCompare(b.id));
}

function mountTeamMemberDetails(parent,directory,customize){
 const panel=node('section',null,parent,'growth-card team-panel');
 node('h2','會員點數明細',panel);
 const details=node('div',null,panel);
 if(!directory){
  node('p','回首頁同步一次，即可查看會員的逐月點數。',details);
  return null;
 }
 if(!directory.length){
  node('p','這批報表沒有可查詢的會員。',details);
  return null;
 }
 const label=node('label','搜尋會員',panel);
 const search=node('input',null,label);
 search.type='search';
 search.placeholder='姓名或會員編號';
 const results=node('div',null,panel);
 panel.append(details);
 const members=new Map(directory.map(member=>[member.id,member]));

 function openMember(id,preferredSource,preferredMetric){
  const member=members.get(id);
  if(!member)return;
  details.replaceChildren();
  const title=node('h3',member.name,details);
  title.tabIndex=-1;
  node('p','會員編號 '+member.id,details,'metric-caption');
  customize?.(details,member);
  const sourceLabel=node('label','報表來源',details);
  const sourceSelect=node('select',null,sourceLabel);
  for(const key of Object.keys(member.reports)){
   node('option',dashboardSources[key].title,sourceSelect).value=key;
  }
  if(member.reports[preferredSource])sourceSelect.value=preferredSource;
  const content=node('div',null,details);
  function drawSource(){
   content.replaceChildren();
   const source=sourceSelect.value;
   const report=member.reports[source];
   node('p',['第 '+report.gen+' 代',report.rank].filter(Boolean).join(' · '),content,'metric-caption');
   const metricLabel=node('label','點數欄位',content);
   const metricSelect=node('select',null,metricLabel);
   const fields=new Set(Object.values(report.months).flatMap(month=>Object.keys(month)));
   const metrics=Object.keys(reportMetricLabels).filter(key=>fields.has(key));
   for(const key of metrics)node('option',reportMetricLabels[key],metricSelect).value=key;
   const initial=preferredMetric??dashboardSources[source].metric;
   if(metrics.includes(initial))metricSelect.value=initial;
   const list=node('div',null,content,'month-results');
   function drawMonths(){
    list.replaceChildren();
    const rows=reportMonthRows(report,metricSelect.value,true);
    if(!rows.length)node('p','沒有逐月點數紀錄。',list);
    for(const {period,value,change} of rows){
     const row=node('div',null,list,'month-row');
     node('span',period.replace('-','/'),row);
     const numbers=node('div',null,row,'report-month-numbers');
     node('strong',Number.isFinite(value)?dashboardNumber.format(value):'缺值',numbers);
     showMonthChange(numbers,change);
    }
   }
   metricSelect.onchange=drawMonths;
   drawMonths();
  }
  sourceSelect.onchange=()=>{preferredMetric=undefined;drawSource();};
  drawSource();
  title.focus();
 }

 search.oninput=()=>{
  results.replaceChildren();
  const query=search.value.trim().toLocaleLowerCase();
  if(!query)return;
  const matches=directory.filter(({id,name})=>name.toLocaleLowerCase().includes(query)||id.toLocaleLowerCase().includes(query));
  if(!matches.length)node('p','沒有符合的會員。',results);
  for(const {id,name} of matches.slice(0,10)){
   const button=node('button',name+' · '+id,results);
   button.type='button';
   button.onclick=()=>openMember(id);
  }
  if(matches.length>10)node('p','顯示前 10 筆。可輸入更多姓名或編號縮小範圍。',results,'metric-caption');
 };
 return openMember;
}

function compareMemberActivity(directory,period,generation){
 const result={activated:[],inactive:[],unknown:[]};
 for(const member of directory){
  const current=memberActivity(member,period);
  if(current.gen===null||(generation!==null&&current.gen!==generation))continue;
  const prior=memberActivity(member,previousDashboardMonth(period));
  if(current.active===null||prior.active===null)result.unknown.push(member);
  else if(!prior.active&&current.active)result.activated.push(member);
  else if(prior.active&&!current.active)result.inactive.push(member);
 }
 return result;
}

function followUpKey(accountId,period,memberId){
 return 'courage-follow-up:'+JSON.stringify([accountId,period,memberId]);
}

function readFollowUp(key,notes){
 if(notes)return notes.get(key)??{done:false,note:''};
 try{
  const value=JSON.parse(localStorage.getItem(key)??'null');
  return {done:value?.done===true,note:typeof value?.note==='string'?value.note:'',pinned:value?.pinned===true};
 }catch{
  return {done:false,note:''};
 }
}

function writeFollowUp(key,entry,notes){
 if(notes){
  if(entry.done||entry.note||entry.pinned)notes.set(key,entry);
  else notes.delete(key);
 }else if(entry.done||entry.note||entry.pinned)localStorage.setItem(key,JSON.stringify(entry));
 else localStorage.removeItem(key);
}

function mountTeamActivityChanges(parent,directory,openMember,notes){
 const panel=node('section',null,parent,'growth-card team-panel');
 node('h2','會員活躍變化',panel);
 if(!directory){
  node('p','回首頁同步一次，即可比較個別會員的活躍變化。',panel);
  return ()=>{};
 }
 const totals=node('p','',panel);
 const label=node('label','查看名單',panel);
 const filter=node('select',null,label);
 for(const [key,title] of [['inactive','上月活躍，本月無正點數'],['activated','本月轉為正點數'],['unknown','兩個月資料不足或有衝突']]){
  node('option',title,filter).value=key;
 }
 const followLabel=node('label','追蹤狀態',panel);
 const followFilter=node('select',null,followLabel);
 for(const [value,title] of [['all','全部'],['pending','待追蹤'],['done','已追蹤']])node('option',title,followFilter).value=value;
 const progress=node('p','',panel,'metric-caption');
 const feedback=node('p','',panel,'metric-caption');
 feedback.setAttribute('role','status');
 const entries=node('ul',null,panel,'team-ranking');
 const accountId=owner;
 let current;
 let currentPeriod;
 function showList(focusMember){
  entries.replaceChildren();
  const members=current?.[filter.value]??[];
  const canTrack=Boolean(current)&&filter.value==='inactive';
  followLabel.hidden=progress.hidden=!canTrack;
  followFilter.disabled=!canTrack;
  const byMember=canTrack?members.map(member=>{
   const key=followUpKey(accountId,currentPeriod,member.id);
   return {member,key,entry:readFollowUp(key,notes)};
  }):members.map(member=>({member}));
  const done=byMember.filter(row=>row.entry?.done).length;
  progress.textContent=canTrack?(members.length-done)+' 位待追蹤 · '+done+' 位已追蹤。'+(notes?'備註暫存在此分頁。':'進度與備註儲存在此裝置。'):'';
  const visible=byMember.filter(({entry})=>!canTrack||followFilter.value==='all'||(followFilter.value==='done')===entry.done);
  if(!visible.length)node('li','沒有符合這個條件的會員。',entries,'empty-rank');
  let focusTarget;
  for(const {member,key,entry} of visible){
   const item=node('li',null,entries);
   const button=node('button',member.name,item);
   button.type='button';
   button.onclick=()=>openMember(member.id);
   if(!canTrack)continue;
   const disclosure=node('details',null,item,'team-details');
   const summary=node('summary',entry.done?'已追蹤 · 編輯紀錄':'待追蹤 · 記錄進度',disclosure);
   const form=node('form',null,disclosure);
   const statusLabel=node('label','狀態',form);
   const status=node('select',null,statusLabel);
   node('option','待追蹤',status).value='pending';
   node('option','已追蹤',status).value='done';
   status.value=entry.done?'done':'pending';
   const noteLabel=node('label','追蹤備註',form);
   const note=node('textarea',null,noteLabel);
   note.rows=2;
   note.maxLength=240;
   note.value=entry.note;
   const save=node('button','儲存追蹤紀錄',form);
   save.type='submit';
   if(member.id===focusMember)focusTarget=summary;
   form.onsubmit=event=>{
    event.preventDefault();
    try{
     const updated={done:status.value==='done',note:note.value.trim().slice(0,240)};
     writeFollowUp(key,{...readFollowUp(key,notes),...updated},notes);
    }catch{
     feedback.textContent='此裝置無法儲存追蹤紀錄。';
     return;
    }
    feedback.textContent='已儲存 '+member.name+' 的追蹤紀錄。';
    showList(member.id);
   };
  }
  if(focusMember)(focusTarget??followFilter).focus();
 }

 filter.onchange=followFilter.onchange=()=>{feedback.textContent='';showList();};
 return (period,generation,hasPrior)=>{
  feedback.textContent='';
  currentPeriod=period;
  filter.disabled=!hasPrior;
  current=hasPrior?compareMemberActivity(directory,period,generation):null;
  totals.textContent=hasPrior
   ?'第 '+generation+' 代：'+current.inactive.length+' 位本月無正點數、'+current.activated.length+' 位本月轉為正點數、'+current.unknown.length+' 位無法比較。'
   :'上個月沒有可比較的團隊資料。';
  entries.hidden=!hasPrior;
  showList();
 };
}

function rankPointContributors(directory,period,source,metric){
 const entries=directory.flatMap(member=>{
  const value=member.reports[source]?.months[period]?.[metric];
  return Number.isFinite(value)&&value>0?[{member,value,change:reportMonthChange(member.reports[source],metric,period)}]:[];
 });
 const total=entries.reduce((sum,entry)=>sum+entry.value,0);
 return entries.sort((a,b)=>b.value-a.value||a.member.id.localeCompare(b.member.id))
  .map(entry=>({...entry,share:entry.value/total*100}));
}

const goalMonthCounts=[1,2,3];

function filterDashboardGeneration(directory,period,generation){
 if(generation==='all')return directory;
 return directory.filter(member=>memberActivity(member,period).gen===Number(generation));
}

function rankPointDeclines(directory,period,source,metric){
 return rankPointContributors(directory,period,source,metric)
  .filter(entry=>entry.change<0)
  .sort((a,b)=>a.change-b.change||b.value-a.value);
}

function goalPointTotals(directory,period,metric,count){
 const periods=[period];
 while(periods.length<count)periods.push(previousDashboardMonth(periods.at(-1)));
 const entries=[];
 let missing=0;
 for(const member of directory){
  const report=member.reports.non_supervisor;
  if(!report)continue;
  const values=periods.map(month=>report.months[month]?.[metric]);
  if(!values.every(Number.isFinite)){
   missing++;
   continue;
  }
  entries.push({member,value:values.reduce((total,value)=>total+value,0)});
 }
 return {entries,missing,periods};
}

function findNearPointGoal(entries,target){
 return entries.flatMap(({member,value})=>{
  const gap=target-value;
  return value>0&&gap>0&&gap<=target/5?[{member,value,gap}]:[];
 }).sort((a,b)=>a.gap-b.gap||a.member.id.localeCompare(b.member.id));
}

const goalPointFields=['ppv','qpv','qdv'];

function readDashboardGoal(key){
 try{
  const saved=JSON.parse(localStorage.getItem(key)??'null');
  if(saved?.target>0&&Number.isFinite(saved.target)&&goalPointFields.includes(saved.field)){
   return {...saved,months:goalMonthCounts.includes(saved.months)?saved.months:1};
  }
 }catch{}
 return null;
}

function mountDecisionDashboard(parent,data){
 const panel=node('section',null,parent,'growth-card team-panel');
 node('h2','本月經營重點',panel);
 node('p',dashboardDataLabel(data),panel,'metric-caption');
 const periods=Object.keys(data.teamMonths??{}).sort().reverse();
 if(!periods.length){
  node('p','這批資料沒有可比較的會員點數。',panel);
  return panel;
 }
 const monthLabel=node('label','查看月份',panel);
 const month=node('select',null,monthLabel);
 for(const period of periods)node('option',period.replace('-','/'),month).value=period;
 const generationLabel=node('label','查看代數',panel);
 const generation=node('select',null,generationLabel);
 node('option','全部代數',generation).value='all';
 for(const gen of generations)node('option','第 '+gen+' 代',generation).value=String(gen);
 function selectedMembers(){
  return filterDashboardGeneration(data.memberDirectory,month.value,generation.value);
 }

 const follow=node('section',null,panel);
 const followTitle=node('h3','值得跟進',follow);
 followTitle.tabIndex=-1;
 const reasonLabel=node('label','跟進原因',follow);
 const reason=node('select',null,reasonLabel);
 node('option','上月有正點數，本月沒有',reason).value='inactive';
 node('option','本月仍有正點數，但下滑',reason).value='decline';
 node('option','我加入的跟進名單',reason).value='pinned';
 const followNotice=node('p','',follow,'metric-caption');
 followNotice.setAttribute('role','status');
 const followList=node('div',null,follow);
 let showCompleted=false;
 const contributions=node('section',null,panel);
 node('h3','點數貢獻排行',contributions);
 const metricLabel=node('label','報表與點數',contributions);
 const metric=node('select',null,metricLabel);
 const metricOptions=Object.entries(leaderboardMetrics).filter(([,info])=>data.reports[info.source]);
 for(const [key,info] of metricOptions)node('option',info.label,metric).value=key;
 metric.value=data.reports.non_supervisor?'non_supervisor_ppv':metricOptions[0][0];
 if(data.source==='local'){
  const {source,metric:field}=leaderboardMetrics[metric.value];
  const latestWithPoints=periods.find(period=>data.memberDirectory.some(member=>member.reports[source]?.months[period]?.[field]>0));
  if(latestWithPoints)month.value=latestWithPoints;
 }
 const rankingLabel=node('label','排行方式',contributions);
 const rankingMode=node('select',null,rankingLabel);
 node('option','當月點數最高',rankingMode).value='total';
 node('option','較上月增加最多',rankingMode).value='growth';
 const ranking=node('div',null,contributions);
 const goals=node('section',null,panel);
 node('h3','接近門檻的會員',goals);
 node('p','以非督導報表最近 1 至 3 個月的點數試算，列出差距在門檻 20% 以內的人。缺任何一個月的點數就不列入。這項試算無法判定正式資格。',goals,'metric-caption');
 const detail=node('div',null,panel);
 detail.hidden=true;
 let openDetails;
 function memberFollowKey(member){
  return followUpKey(owner,month.value,member.id);
 }
 function mountPin(details,member){
  const key=memberFollowKey(member);
  const action=node('button','',details);
  action.type='button';
  const status=node('p','',details,'metric-caption');
  status.setAttribute('role','status');
  function draw(){
   const pinned=readFollowUp(key,data.notes).pinned===true;
   action.textContent=pinned?'從跟進名單移除':'加入本月跟進名單';
   action.setAttribute('aria-pressed',String(pinned));
  }
  action.onclick=()=>{
   const entry=readFollowUp(key,data.notes);
   const pinned=!entry.pinned;
   try{
    writeFollowUp(key,{...entry,pinned},data.notes);
   }catch{
    status.textContent='無法更新跟進名單，請再試一次。';
    return;
   }
   status.textContent=pinned?'已加入。可在首頁「值得跟進」查看。':'已從手動加入的名單移除。';
   if(reason.value==='pinned')drawFollow();
   draw();
  };
  draw();
 }
 function showMember(member,source,pointsMetric){
  if(!openDetails)openDetails=mountTeamMemberDetails(detail,data.memberDirectory,mountPin);
  detail.hidden=false;
  openDetails(member.id,source,pointsMetric);
 }
 function writeRows(parent,items,describe,source,pointsMetric,empty,decorate){
  if(!items.length){node('p',empty,parent,'metric-caption');return;}
  const list=node('ol',null,parent,'team-ranking');
  for(const item of items){
   const row=node('li',null,list,'month-row');
   const button=node('button',item.member.name,row,'rank-member');
   button.type='button';
   button.onclick=()=>showMember(item.member,source,pointsMetric);
   node('span',describe(item),row);
   decorate?.(row,item.member);
  }
  return list;
 }
 function drawFollow(){
  followList.replaceChildren();
  const decline=reason.value==='decline';
  const pinned=reason.value==='pinned';
  if(!pinned&&!decline&&!data.teamMonths[previousDashboardMonth(month.value)]){
   node('p','缺少上月資料，暫無可比較的跟進名單。',followList,'metric-caption');
   return;
  }
  const {source,metric:field}=leaderboardMetrics[metric.value];
  const directory=selectedMembers();
  const list=decline?rankPointDeclines(directory,month.value,source,field)
   :pinned?directory.filter(member=>readFollowUp(memberFollowKey(member),data.notes).pinned).map(member=>({member}))
   :compareMemberActivity(directory,month.value,null).inactive.map(member=>({member}));
  const pending=[],completed=[];
  for(const entry of list){
   const group=readFollowUp(memberFollowKey(entry.member),data.notes).done?completed:pending;
   group.push(entry);
  }
  node('p',pending.length+' 位待跟進，'+completed.length+' 位已追蹤。',followList,'metric-caption');
  if(decline)node('p',leaderboardMetrics[metric.value].label+' · 依下滑點數排序。點數欄位可在下方貢獻排行切換。',followList,'metric-caption');
  if(data.notes)node('p','本機 Excel 的追蹤狀態與備註暫存在此分頁。',followList,'metric-caption');
  const toggle=node('button',showCompleted?'查看待跟進':'查看已追蹤',followList);
  toggle.type='button';
  toggle.onclick=()=>{
   showCompleted=!showCompleted;
   drawFollow();
   followTitle.focus();
  };
  const selected=showCompleted?completed:pending;
  function renderFollowRows(destination,items){
   return writeRows(destination,items,({member,value,change})=>decline
    ?'少 '+dashboardNumber.format(-change)+' 點 · 本月 '+dashboardNumber.format(value)+' 點'
    :memberActivity(member,month.value).gen===null?'代數待確認':'第 '+memberActivity(member,month.value).gen+' 代',
    decline?source:undefined,decline?field:undefined,
    showCompleted?'這個月份還沒有已追蹤的會員。':pinned?'可從貢獻排行或試算名單點姓名，再加入跟進。':'這個月份沒有符合條件的待跟進會員。',(row,member)=>{
     const action=node('button',showCompleted?'改回待跟進':'標記已追蹤',row);
     action.type='button';
     action.setAttribute('aria-label',member.name+'：'+action.textContent);
     action.onclick=()=>{
      const key=memberFollowKey(member);
      const entry=readFollowUp(key,data.notes);
      try{
       writeFollowUp(key,{...entry,done:!showCompleted},data.notes);
      }catch{
       followNotice.textContent='無法儲存追蹤狀態，請再試一次。';
       return;
      }
      followNotice.textContent=member.name+(showCompleted?'已改回待跟進。':'已標記為已追蹤。');
      drawFollow();
      followTitle.focus();
     };
    });
  }
  renderFollowRows(followList,selected.slice(0,5));
  if(selected.length>5){
   const more=node('details',null,followList);
   node('summary','查看其餘 '+(selected.length-5)+' 位',more);
   renderFollowRows(more,selected.slice(5)).start=6;
  }
 }
 function drawContributors(){
  ranking.replaceChildren();
  const {source,metric:field}=leaderboardMetrics[metric.value];
  const contributors=rankPointContributors(selectedMembers(),month.value,source,field);
  const growth=rankingMode.value==='growth';
  const sorted=growth?contributors.filter(entry=>entry.change>0).sort((a,b)=>b.change-a.change||b.value-a.value):contributors;
  node('p',growth?'以同一報表、同一欄位比較連續兩個月。上月缺值的會員不列入。':'占比以所選代數在當月同一報表的正點數合計計算。',ranking,'metric-caption');
  writeRows(ranking,sorted.slice(0,5),({value,share,change})=>{
   const total=dashboardNumber.format(value)+' 點';
   if(growth)return '增加 '+dashboardNumber.format(change)+' 點 · 當月 '+total;
   return total+' · '+dashboardNumber.format(share)+'%';
  },source,field,growth?'這個月份沒有可確認的正點數成長。':'這個月份沒有正點數。');
 }
 function mountGoal(title,id){
  const key='courage-point-goal:'+JSON.stringify([owner,id]);
  const box=node('details',null,goals,'team-details');
  node('summary',title,box);
  const inputLabel=node('label','自訂門檻點數',box);
  const input=node('input',null,inputLabel);
  input.type='number';
  input.min='0';
  input.step='any';
  const fieldLabel=node('label','用哪種點數試算',box);
  const field=node('select',null,fieldLabel);
  for(const metric of goalPointFields)node('option',reportMetricLabels[metric],field).value=metric;
  const saved=readDashboardGoal(key);
  field.value=saved?.field??'ppv';
  if(saved)input.value=String(saved.target);
  const spanLabel=node('label','累計月份',box);
  const span=node('select',null,spanLabel);
  for(const count of goalMonthCounts)node('option',count===1?'選定月份':'含選定月份，近 '+count+' 個月',span).value=String(count);
  span.value=String(saved?.months??1);
  const example=node('button','帶入示範門檻',box);
  example.type='button';
  const save=node('button','儲存試算門檻',box);
  save.type='button';
  const clear=node('button','清除已存門檻',box);
  clear.type='button';
  clear.hidden=!saved;
  const goalNotice=node('p','',box,'metric-caption');
  goalNotice.setAttribute('role','status');
  const list=node('div',null,box);
  save.onclick=()=>{
   const target=input.valueAsNumber;
   if(!Number.isFinite(target)||target<=0)return;
   try{
    localStorage.setItem(key,JSON.stringify({target,field:field.value,months:Number(span.value)}));
    goalNotice.textContent='門檻已儲存在此裝置。';
    clear.hidden=false;
   }catch{
    goalNotice.textContent='此裝置無法儲存門檻。';
   }
  };
  clear.onclick=()=>{
   try{
    localStorage.removeItem(key);
    input.value='';
    field.value='ppv';
    span.value='1';
    clear.hidden=true;
    goalNotice.textContent='已清除儲存的門檻。';
    drawGoal();
   }catch{
    goalNotice.textContent='此裝置無法清除門檻。';
   }
  };
  example.onclick=()=>{
   const {entries}=goalPointTotals(selectedMembers(),month.value,field.value,Number(span.value));
   const best=entries.reduce((max,{value})=>Math.max(max,value),0);
   if(!best)return;
   input.value=String(Number((best*1.1).toPrecision(9)));
   drawGoal();
  };
  function drawGoal(){
   const {entries,missing,periods:window}=goalPointTotals(selectedMembers(),month.value,field.value,Number(span.value));
   example.disabled=!entries.some(({value})=>value>0);
   list.replaceChildren();
   const target=input.valueAsNumber;
   save.disabled=!Number.isFinite(target)||target<=0;
   if(save.disabled){
    node('p','請輸入大於 0 的門檻點數。',list,'metric-caption');
    return;
   }
   const range=window.length===1?window[0]:window.at(-1)+' 至 '+window[0];
   node('p',range+' · '+entries.length+' 位資料完整，'+missing+' 位資料不足。',list,'metric-caption');
   const candidates=findNearPointGoal(entries,target);
   writeRows(list,candidates,({value,gap})=>dashboardNumber.format(value)+' 點，差 '+dashboardNumber.format(gap)+' 點',
    'non_supervisor',field.value,'這個月份沒有符合試算條件的會員。');
  }
  input.oninput=field.onchange=span.onchange=()=>{goalNotice.textContent='';drawGoal();};
  drawGoal();
  return drawGoal;
 }
 const updateSupervisor=mountGoal('接近督導門檻試算','supervisor');
 const updateDiscount=mountGoal('接近 58 折門檻試算','discount');
 month.onchange=generation.onchange=()=>{
  detail.hidden=true;
  showCompleted=false;
  followNotice.textContent='';
  drawFollow();
  drawContributors();
  updateSupervisor();
  updateDiscount();
 };
 reason.onchange=()=>{showCompleted=false;followNotice.textContent='';drawFollow();};
 metric.onchange=()=>{followNotice.textContent='';drawFollow();drawContributors();};
 rankingMode.onchange=drawContributors;
 drawFollow();
 drawContributors();
 return panel;
}

function mountDashboardTeam(parent){
 const data=readAppDashboard();
 const periods=Object.keys(data?.teamMonths??{}).sort().reverse();
 node('h1','團隊',parent,'app-page-title');
 if(!periods.length){
  node('p',data?.source==='local'?'請在首頁加入會員點數 Excel，即可查看團隊活躍和排名。':'請在首頁按一次「一鍵同步」，再查看團隊活躍和排名。',parent,'empty-reports');
  return;
 }
 const filters=node('div',null,parent,'team-filters');
 const periodLabel=node('label','報表月份',filters);
 const month=node('select',null,periodLabel);
 month.setAttribute('aria-label','報表月份');
 for(const period of periods)node('option',period.replace('-','/'),month).value=period;
 const activity=node('section',null,parent,'growth-card team-panel');
 const ranking=node('section',null,parent,'growth-card team-panel');
 const metricLabel=node('label','排名點數',filters);
 const metric=node('select',null,metricLabel);
 metric.setAttribute('aria-label','排名點數');
 const metricOptions=Object.entries(leaderboardMetrics).filter(([,info])=>data.reports[info.source]);
 for(const [key,info] of metricOptions)node('option',info.label,metric).value=key;
 metric.value=data.reports.non_supervisor?'non_supervisor_ppv':metricOptions[0][0];
 const groupLabel=node('label','代數',filters);
 const generation=node('select',null,groupLabel);
 generation.setAttribute('aria-label','代數');
 for(const gen of generations)node('option','第 '+gen+' 代',generation).value=String(gen);
 const rankTitle=node('h2','各代 Top 10',ranking);
 const rankCopy=node('p','',ranking,'metric-caption');
 const ranks=node('ol',null,ranking,'team-ranking');
 const changePanel=node('div',null,parent);
 const openMember=mountTeamMemberDetails(parent,data.memberDirectory);
 const drawChanges=mountTeamActivityChanges(changePanel,data.memberDirectory,openMember,data.notes);
 function drawRanking(){
  const report=data.teamMonths[month.value];
  const rows=report.rankings[metric.value][generation.value];
  rankTitle.textContent='第 '+generation.value+' 代 Top 10';
  rankCopy.textContent=leaderboardMetrics[metric.value].label+' · 依正點數排序';
  ranks.replaceChildren();
  if(!rows.length){
   node('li','這個月份和代數沒有正點數紀錄。',ranks,'empty-rank');
   return;
  }
  for(const [index,person] of rows.entries()){
   const li=node('li',null,ranks,'team-rank');
   node('span',String(index+1),li,'rank-position');
   if(openMember){
    const button=node('button',person.name,li,'rank-member');
    button.type='button';
    button.setAttribute('aria-label','查看 '+person.name+' 的點數明細');
    button.onclick=()=>{
     const {source,metric:pointsMetric}=leaderboardMetrics[metric.value];
     openMember(person.id,source,pointsMetric);
    };
   }else{
    node('span',person.name,li,'rank-member');
   }
   node('strong',dashboardNumber.format(person.amount),li);
  }
 }
 function draw(){
  const report=data.teamMonths[month.value];
  const prior=data.teamMonths[previousDashboardMonth(month.value)];
  activity.replaceChildren();
  node('h2','團隊活躍率',activity);
  node('p',dashboardDataLabel(data)+' · 以當月點數大於 0 判定活躍。',activity,'metric-caption');
  const totals=node('div',null,activity,'team-scores');
  for(const limit of [3,6])showActivityScore(totals,limit+' 代內',sumTeamGroups(report,limit),prior&&sumTeamGroups(prior,limit));
  const detail=node('details',null,activity,'team-details');
  node('summary','查看各代活躍率與口徑',detail);
  const byGeneration=node('div',null,detail,'team-scores');
  for(const gen of generations)showActivityScore(byGeneration,'第 '+gen+' 代',report.groups[gen],prior?.groups[gen]);
  node('p','本次試算使用優惠顧客 PV、非督導 PPV、督導 TV。分母含有效零點會員，同一會員只算一次。',detail,'metric-caption');
  node('p',report.unknown+' 位因點數缺漏、代數不一致或活躍判定衝突，未納入計算。',detail,'metric-caption');

  drawRanking();
  drawChanges(month.value,Number(generation.value),Boolean(prior));
 }
 month.onchange=generation.onchange=draw;
 metric.onchange=drawRanking;
 draw();
}
