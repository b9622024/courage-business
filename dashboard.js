'use strict';

const dashboardSources={
 preferred:{file:'preferred.xlsx',title:'優惠顧客',metric:'pv',label:'個人點數',tag:'優'},
 non_supervisor:{file:'non-supervisor.xlsx',title:'非督導',metric:'ppv',label:'個人購貨點數',tag:'非'},
 supervisor:{file:'supervisor.xlsx',title:'督導',metric:'tv',label:'總購貨點數',tag:'督'},
 trend:{file:'trend.tsv',title:'下線趨勢',metric:'tv',label:'組織總購貨點數',tag:'勢'},
};
const dashboardNumber=new Intl.NumberFormat('zh-TW',{maximumFractionDigits:1});
const dashboardDate=new Intl.DateTimeFormat('zh-TW',{timeZone:'Asia/Taipei',month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});

function readAppDemo(){
 try{
  const value=JSON.parse(localStorage.getItem('courage-report-dashboard:'+owner)??'null');
  if(!Number.isFinite(value?.syncedAt)||!Object.keys(dashboardSources).every(source=>value.reports?.[source]?.months))return null;
  return value;
 }catch{
  return null;
 }
}

async function simulateAppSync(){
 const signal=AbortSignal.timeout(12000);
 const results=await Promise.allSettled(Object.entries(dashboardSources).map(async ([source,{file}])=>{
  const response=await fetch('/examples/app-demo/'+file,{credentials:'omit',signal,redirect:'error'});
  if(!response.ok)throw Error('取得失敗');
  const summary=await parseSyncReport(source,new File([await response.blob()],file));
  const {count,months,invalid}=summary;
  if(invalid)throw Error('格式不符');
  return [source,{count,months}];
 }));
 const failed=Object.values(dashboardSources).filter((_,index)=>results[index].status==='rejected');
 if(failed.length)throw Error('這次未更新：'+failed.map(report=>report.title).join('、')+'未能取得或解析。');
 return {syncedAt:Date.now(),reports:Object.fromEntries(results.map(result=>result.value))};
}

function dashboardPeriods(report,metric){
 if(!report)return [];
 return Object.keys(report.months).filter(month=>Number.isFinite(report.months[month][metric])).sort();
}

function showDashboardCards(parent,data,openReport){
 const grid=node('div',null,parent,'dashboard-grid');
 for(const [source,info] of Object.entries(dashboardSources)){
  const report=data?.reports[source];
  const card=node(report?'button':'article',null,grid,'metric-card metric-'+source);
  if(report){
   card.type='button';
   card.onclick=()=>openReport(source);
  }
  const heading=node('div',null,card,'metric-heading');
  const icon=node('span',info.tag,heading,'metric-icon');
  icon.setAttribute('aria-hidden','true');
  node('span',info.title,heading);
  const periods=dashboardPeriods(report,info.metric);
  const latest=periods.at(-1);
  node('strong',latest?dashboardNumber.format(report.months[latest][info.metric]):'待同步',card,latest?'metric-value':'metric-empty');
  node('span',latest?info.label+' · '+latest.replace('-','/'):info.label,card,'metric-caption');
 }
}

function showTrend(parent,data){
 const report=data?.reports.trend;
 const periods=dashboardPeriods(report,'tv').slice(-6);
 if(!periods.length)return;
 const panel=node('section',null,parent,'growth-card');
 const header=node('div',null,panel,'growth-header');
 node('h2','組織走勢',header);
 node('p','近 '+periods.length+' 個月 · 總購貨點數 TV',header);
 const max=Math.max(1,...periods.map(period=>report.months[period].tv));
 const chart=node('div',null,panel,'growth-chart');
 for(const period of periods){
  const value=report.months[period].tv;
  const row=node('div',null,chart,'growth-row');
  node('span',period.slice(5)+' 月',row);
  const bar=node('meter',null,row);
  bar.min=0;
  bar.max=max;
  bar.value=value;
  bar.setAttribute('aria-label',period+' 總購貨點數');
  node('strong',dashboardNumber.format(value),row);
 }
}

function mountAppDashboard(parent,openReport){
 const viewOwner=owner;
 let data=readAppDemo();
 const hero=node('section',null,parent,'dashboard-hero');
 const top=node('div',null,hero,'hero-top');
 node('span','同步中心',top,'hero-context');
 node('span','模擬資料',top,'data-badge');
 node('h1','四份報表，一次更新',hero);
 const when=node('p','',hero,'hero-note');
 const action=node('button',null,hero,'main-sync');
 action.type='button';
 node('span','一鍵同步',action);
 const arrow=node('span','→',action,'sync-arrow');
 arrow.setAttribute('aria-hidden','true');
 const status=node('p','',hero,'dash-status');
 status.setAttribute('role','status');
 const content=node('div',null,parent,'dashboard-content');
 function draw(){
  when.textContent=data?'上次同步 '+dashboardDate.format(data.syncedAt)+'（台北時間）':'按下同步即可預覽四份報表。';
  content.replaceChildren();
  const area=node('section',null,content,'dashboard-overview');
  node('h2','報表總覽',area);
  showDashboardCards(area,data,openReport);
  showTrend(content,data);
 }
 draw();
 action.onclick=async()=>{
  if(action.disabled)return;
  action.disabled=true;
  status.textContent='正在同步四份報表…';
  try{
   const next=await simulateAppSync();
   if(owner!==viewOwner)return;
   data=next;
   try{localStorage.setItem('courage-report-dashboard:'+viewOwner,JSON.stringify(next));}catch{}
   if(!hero.isConnected)return;
   draw();
   status.textContent='已更新 4 份模擬報表。';
  }catch(error){
   if(hero.isConnected)status.textContent=error.message;
  }finally{
   action.disabled=false;
  }
 };
}

function mountDashboardReports(parent,selected){
 const data=readAppDemo();
 node('h1','報表',parent,'app-page-title');
 if(!data){
  node('p','請先到首頁按「一鍵同步」，取得模擬報表。',parent,'empty-reports');
  return;
 }
 const controls=node('div',null,parent,'report-switch');
 controls.setAttribute('aria-label','報表分類');
 const detail=node('section',null,parent,'growth-card report-readout');
 let current=dashboardSources[selected]?selected:'preferred';
 const buttons=[];
 function draw(){
  detail.replaceChildren();
  for(const [source,button] of buttons)button.setAttribute('aria-pressed',String(source===current));
  const info=dashboardSources[current],report=data.reports[current];
  node('h2',info.title,detail);
  node('p',info.label+' · 模擬資料',detail,'metric-caption');
  const list=node('div',null,detail,'month-results');
  for(const period of dashboardPeriods(report,info.metric).reverse()){
   const row=node('div',null,list,'month-row');
   node('span',period.replace('-','/'),row);
   node('strong',dashboardNumber.format(report.months[period][info.metric]),row);
  }
 }
 for(const [source,info] of Object.entries(dashboardSources)){
  const button=node('button',info.title,controls);
  button.type='button';
  button.onclick=()=>{current=source;draw();};
  buttons.push([source,button]);
 }
 draw();
}
