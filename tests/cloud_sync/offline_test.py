"""Offline synthetic browser smoke test; never contacts BizWorks."""
import io, json, tempfile, base64, shutil
from openpyxl import Workbook, load_workbook
from playwright.sync_api import sync_playwright
KINDS={'preferred':120,'non_supervisor':350,'supervisor':500}
html='''<meta charset="utf-8"><form><select id="kind"><option>preferred</option><option>non_supervisor</option><option>supervisor</option></select><select id="gen"><option>1</option><option>6</option></select><input id="month" type="month"><input id="local" type="checkbox"><button type="button">下載虛擬報表</button></form><table id="trend"><tr><th>月份</th><th>TV</th><th>RO</th></tr><tr><td>2026-11</td><td>500</td><td>12</td></tr></table>'''
files={}
for kind,points in KINDS.items():
 w=Workbook(); w.active.append(['ID','姓名','代數','點數']); w.active.append(['DEMO-'+kind,'虛擬會員',1,points]); buf=io.BytesIO(); w.save(buf); files[kind]=base64.b64encode(buf.getvalue()).decode()
with sync_playwright() as p, tempfile.TemporaryDirectory() as tmp:
 exe=shutil.which('chromium'); browser=p.chromium.launch(**({'executable_path':exe} if exe else {})); ctx=browser.new_context(accept_downloads=True,offline=True); page=ctx.new_page(); page.set_content(html)
 page.evaluate('''files=>{document.querySelector('button').onclick=()=>{if(gen.value!=='6'||month.value!=='2026-11'||!local.checked)return;const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([Uint8Array.from(atob(files[kind.value]),c=>c.charCodeAt(0))]));a.download=kind.value+'.xlsx';a.click()}}''',files)
 result={}
 for kind,points in KINDS.items():
  page.locator('#kind').select_option(kind);page.locator('#gen').select_option('6');page.locator('#month').fill('2026-11');page.locator('#local').check()
  with page.expect_download(timeout=5000) as ev:page.get_by_role('button').click()
  path=f'{tmp}/{kind}.xlsx';ev.value.save_as(path);w=load_workbook(path,read_only=True);row=list(w.active.values)[1];w.close();assert row==('DEMO-'+kind,'虛擬會員',1,points);result[kind]=points
 trend=page.locator('#trend tr').nth(1).locator('td').all_text_contents();assert trend==['2026-11','500','12'];result['trend']=trend
 fresh=browser.new_context(offline=True);assert fresh.cookies()==[];result['fresh_context_empty_cookies']=True;fresh.close();ctx.close();browser.close()
 print(json.dumps(result,ensure_ascii=False))
