'use strict';

function parseReportXml(text){
 if(/<!DOCTYPE|<!ENTITY/i.test(text))throw Error('不支援此 XML');
 const parser=typeof DOMParser==='function'
  ? new DOMParser()
  : new (require('@xmldom/xmldom').DOMParser)({onError:()=>{throw Error('XML 解析失敗');}});
 const doc=parser.parseFromString(text,'application/xml');
 if(doc.getElementsByTagName('parsererror').length)throw Error('XML 解析失敗');
 return doc;
}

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
 if(bytes.length!==e.size)throw Error('檔案不完整');return parseReportXml(dec.decode(bytes))}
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
const trendFields = new Map([
 ['月份','month'], ['PV','pv'], ['GV','gv'], ['TV','tv'], ['RO','ro'],
]);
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

function summarizePointReport(report){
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

async function parseSyncReport(source,file){
 if(source==='trend'){
  const {rows}=parseOrgTrend(await file.text());
  const months=Object.fromEntries(rows.map(({period,values})=>[period,values]));
  return {count:rows.length,months,invalid:0};
 }
 const report=await previewWorkbook(file);
 if(report.type!==source||!report.result.length)throw Error('報表類型或內容不符');
 return {...summarizePointReport(report),invalid:report.invalid};
}

if(typeof module==='object'&&module.exports){
 module.exports={previewWorkbook,parseOrgTrend,parseSyncReport};
}
