const SUPABASE = 'https://omruemtmpqtxdoxfflhi.supabase.co';
const PUBLISHABLE_KEY = "sb_publishable_UnUTiZ-u0K0H8-zrQ5eyoQ_A4rSLYx1";
const SESSIONS = 'https://api.browserbase.com/v1/sessions';

const { parseSyncReport } = require('../report-parser');
const APP_ORIGIN = 'https://courage-business.vercel.app';
const FIXTURE_PAGE = '/examples/sync/fixture.html';
const fixtures = {
  preferred: ['preferred.xlsx', 'eefd9d2ff31a2af32a89d747b86b099b4714774ce75dcaca1fcf2c314a489701'],
  non_supervisor: ['non-supervisor.xlsx', '66141eb1dcd8432282027b6149d02e923f363d34b0833968143f74be38ff96da'],
  supervisor: ['supervisor.xlsx', '55c308c9c013369099c3f4864fbc253636337cf898dee29ed7520b540fe42f98'],
  trend: ['trend.tsv', 'f20c451c44141e885025cae8eb64c042cc94bd515878d1049585bf9f04078d47'],
};
const { createHash } = require('node:crypto');
const { performance } = require('node:perf_hooks');

const CONNECT_ORIGIN = 'wss://connect.browserbase.com';

function resolveBrowserConnection(session, apiKey) {
  try {
    const target = new URL(session.connectUrl);
    if (target.origin === CONNECT_ORIGIN && !target.username && !target.password && !target.hash) {
      return target;
    }
  } catch {
    // Some session responses may lack a usable connection URL.
  }

  // Use Browserbase's documented connection URL for the same, newly created session.
  const target = new URL(CONNECT_ORIGIN);
  target.searchParams.set('sessionId', session.id);
  target.searchParams.set('apiKey', apiKey);
  return target;
}

function connectFixtureBrowser(target,onEvent){
  const socket = new WebSocket(target);
  let sequence = 0;
  let pending;
  let opened = false;
  let closed = false;
  let openSocket;
  let rejectSocket;
  const ready = new Promise((resolve,reject)=>{
    openSocket=resolve;
    rejectSocket=reject;
  });
  const timer = setTimeout(()=>stop(opened?'cloud_fixture_timeout':'browser_connection_timeout'),15000);

  function stop(code){
    if(closed)return;
    closed=true;
    clearTimeout(timer);
    const error=new Error(code);
    if(!opened)rejectSocket(error);
    if(pending){
      pending.reject(error);
      pending=undefined;
    }
    socket.close();
  }

  socket.addEventListener('open',()=>{
    opened=true;
    openSocket();
  },{once:true});
  socket.addEventListener('close',()=>stop(opened?'cloud_fixture_failed':'browser_connection_failed'),{once:true});
  socket.addEventListener('error',()=>stop(opened?'cloud_fixture_failed':'browser_connection_failed'),{once:true});
  socket.addEventListener('message',({data})=>{
    try{
      const reply=JSON.parse(data);
      if(reply.method)onEvent?.(reply);
      if(!pending||reply.id!==pending.id)return;
      const {resolve,reject}=pending;
      pending=undefined;
      if(reply.error)reject(new Error('cloud_fixture_failed'));
      else resolve(reply.result);
    }catch{
      stop('cloud_fixture_failed');
    }
  });

  async function send(method,params,sessionId){
    await ready;
    if(closed)throw new Error('cloud_fixture_failed');
    return new Promise((resolve,reject)=>{
      const id=++sequence;
      pending={id,resolve,reject};
      try{
        socket.send(JSON.stringify({id,method,params,sessionId}));
      }catch{
        stop('cloud_fixture_failed');
      }
    });
  }
  return {send,close:()=>stop('cloud_fixture_failed')};
}

const MYHERBALIFE_LOGIN = 'https://www.myherbalife.com/zh-TW/';

async function checkMyHerbalifeLogin(target,state){
  let mainFrame;
  let tabSession;
  let status;
  function observe(event){
    const {params,method,sessionId}=event;
    if(method==='Network.responseReceived'&&sessionId===tabSession&&params.type==='Document'&&params.frameId===mainFrame){
      status=params.response.status;
    }
  }
  const cdp=connectFixtureBrowser(target,observe);
  try{
    await cdp.send('Browser.setDownloadBehavior',{behavior:'deny'});
    const {targetId}=await cdp.send('Target.createTarget',{url:'about:blank'});
    const {sessionId}=await cdp.send('Target.attachToTarget',{targetId,flatten:true});
    if(typeof sessionId!=='string'||!sessionId)return 'myherbalife_connection_failed';
    tabSession=sessionId;
    state.connected=true;
    const {frameTree}=await cdp.send('Page.getFrameTree',{},sessionId);
    mainFrame=frameTree.frame.id;
    await cdp.send('Network.enable',{},sessionId);
    const navigation=await cdp.send('Page.navigate',{url:MYHERBALIFE_LOGIN},sessionId);
    if(status===403)return 'myherbalife_forbidden';
    if(navigation.errorText||navigation.isDownload)return 'myherbalife_connection_failed';

    for(let attempt=0;attempt<12;attempt++){
      if(status===403)return 'myherbalife_forbidden';
      if(status>=400)return 'myherbalife_connection_failed';
      const reply=await cdp.send('Runtime.evaluate',{
        expression:`(() => {
          const host=location.hostname.toLowerCase();
          if (location.protocol !== 'https:' || (host !== 'myherbalife.com' && !host.endsWith('.myherbalife.com'))) return false;
          return Array.from(document.querySelectorAll('input[type="password"]')).some(field =>
            field.getClientRects().length > 0 && getComputedStyle(field).visibility === 'visible');
        })()`,
        returnByValue:true,
      },sessionId).catch(error=>{
        if(error.message!=='cloud_fixture_failed')throw error;
        return null;
      });
      if(status===403)return 'myherbalife_forbidden';
      if(status>=200&&status<300&&reply?.result?.value===true)return 'myherbalife_login_visible';
      if(attempt<11)await new Promise(resolve=>setTimeout(resolve,350));
    }
    return 'myherbalife_connection_failed';
  }catch{
    return status===403?'myherbalife_forbidden':'myherbalife_connection_failed';
  }finally{
    cdp.close();
  }
}

async function fetchCloudFixtures(target,state){
  const cdp=connectFixtureBrowser(target);
  try{
    const {targetId}=await cdp.send('Target.createTarget',{url:'about:blank'});
    const {sessionId}=await cdp.send('Target.attachToTarget',{targetId,flatten:true});
    if(typeof sessionId!=='string'||!sessionId)throw new Error('cloud_fixture_failed');
    state.connected=true;
    const nav=await cdp.send('Page.navigate',{url:APP_ORIGIN+FIXTURE_PAGE},sessionId);
    if(nav.errorText)throw new Error('cloud_fixture_failed');

    const origin=JSON.stringify(APP_ORIGIN), page=JSON.stringify(FIXTURE_PAGE);
    let onFixturePage=false;
    for(let attempt=0;attempt<8;attempt++){
      const reply=await cdp.send('Runtime.evaluate',{
        expression:'location.origin === '+origin+' && location.pathname === '+page,
        returnByValue:true,
      },sessionId).catch(error=>{
        if(error.message!=='cloud_fixture_failed')throw error;
        return null;
      });
      if(reply?.result?.value===true){
        onFixturePage=true;
        break;
      }
      await new Promise(resolve=>setTimeout(resolve,350));
    }
    if(!onFixturePage)throw new Error('cloud_fixture_page_unverified');

    const paths=JSON.stringify(Object.fromEntries(Object.entries(fixtures).map(([source,[name]])=>[source,'/examples/sync/'+name])));
    const expression=`(async () => {
      if (location.origin !== ${origin} || location.pathname !== ${page}) return null;
      const paths = ${paths};
      return Object.fromEntries(await Promise.all(Object.entries(paths).map(async ([source, path]) => {
        try {
          const reply = await fetch(path, {
            credentials: 'omit', redirect: 'error', signal: AbortSignal.timeout(4500)
          });
          if (!reply.ok) return [source, null];
          const bytes = new Uint8Array(await reply.arrayBuffer());
          if (!bytes.length || bytes.length > 8192) return [source, null];
          return [source, btoa(String.fromCharCode(...bytes))];
        } catch {
          return [source, null];
        }
      })));
    })()`;
    const reply=await cdp.send('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true},sessionId);
    const values=reply.result?.value;
    if(!values||reply.exceptionDetails)throw new Error('cloud_fixture_failed');

    return Object.fromEntries(Object.entries(fixtures).flatMap(([source,[,hash]])=>{
      const data=values[source];
      if(typeof data!=='string'||data.length>11000||!/^[A-Za-z0-9+/]+={0,2}$/.test(data))return [];
      const digest=createHash('sha256').update(Buffer.from(data,'base64')).digest('hex');
      return digest===hash?[[source,data]]:[];
    }));
  }finally{
    cdp.close();
  }
}

async function browserRequest(path, method, body) {
  const response = await fetch(SESSIONS + path, {
    method,
    redirect: 'error',
    signal: AbortSignal.timeout(4500),
    headers: {
      'Content-Type': 'application/json',
      'X-BB-API-Key': process.env.BROWSERBASE_API_KEY,
    },
    body: body && JSON.stringify(body),
  });
  if (!response.ok) throw new Error('browserbase_request_failed');
  return response.json();
}

async function checkChromium(target) {
  return new Promise(resolve => {
    const socket = new WebSocket(target);
    let opened = false;
    let settled = false;
    let targetId;
    const timer = setTimeout(() => finish(opened ? 'blank_tab_timeout' : 'browser_connection_timeout'), 9000);

    function finish(code) {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      socket.close();
      resolve(code);
    }

    socket.addEventListener('open', () => {
      opened = true;
      try {
        socket.send(JSON.stringify({ id: 1, method: 'Target.createTarget', params: { url: 'about:blank' } }));
      } catch {
        finish('browser_connection_failed');
      }
    }, { once: true });
    function disconnected() {
      finish(opened ? 'blank_tab_unverified' : 'browser_connection_failed');
    }
    socket.addEventListener('error', disconnected, { once: true });
    socket.addEventListener('close', disconnected, { once: true });
    socket.addEventListener('message', ({ data }) => {
      try {
        const reply = JSON.parse(data);
        if (reply.id === 1) {
          targetId = reply.result?.targetId;
          if (typeof targetId !== 'string' || !targetId) return finish('blank_tab_unverified');
          socket.send(JSON.stringify({ id: 2, method: 'Target.getTargetInfo', params: { targetId } }));
        }
        if (reply.id === 2) {
          const info = reply.result?.targetInfo;
          finish(info?.targetId === targetId && info?.type === 'page' && info.url === 'about:blank'
            ? 'blank_tab_verified' : 'blank_tab_unverified');
        }
      } catch {
        finish('blank_tab_unverified');
      }
    });
  });
}

module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  const send = (status, body) => res.status(status).json(body);
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return send(405, { code: 'method_not_allowed' });
  }
  const auth = req.headers.authorization;
  if (!/^Bearer [\w.-]+$/.test(auth ?? '')) return send(401, { code: 'login_required' });

  const mode = req.body?.mode ?? 'blank';
  if (!['blank', 'cloud_fixtures', 'cloud_sync', 'myherbalife_login'].includes(mode)) {
    return send(400, { code: 'invalid_probe_mode' });
  }

  const headers = { apikey: PUBLISHABLE_KEY, Authorization: auth, 'Content-Type': 'application/json' };
  let quota;
  try {
    const options = { headers, redirect: 'error', signal: AbortSignal.timeout(4500) };
    const userResponse = await fetch(SUPABASE + '/auth/v1/user', options);
    if ([401, 403].includes(userResponse.status)) return send(401, { code: 'login_required' });
    if (!userResponse.ok) return send(503, { code: 'auth_unavailable' });
    const { id } = await userResponse.json();
    if (typeof id !== 'string' || !id) return send(503, { code: 'auth_unavailable' });

    const accountResponse = await fetch(
      SUPABASE + '/rest/v1/accounts?select=enabled,role&user_id=eq.' + encodeURIComponent(id),
      { ...options, signal: AbortSignal.timeout(4500) },
    );
    if (!accountResponse.ok) return send(503, { code: 'auth_unavailable' });
    const [account] = await accountResponse.json();
    if (account?.enabled !== true || account.role !== 'owner') {
      return send(403, { code: 'owner_required' });
    }

    const configured = {
      apiKey: Boolean(process.env.BROWSERBASE_API_KEY?.trim()),
      projectId: Boolean(process.env.BROWSERBASE_PROJECT_ID?.trim()),
    };
    if (!configured.apiKey || !configured.projectId) {
      return send(503, { code: 'browserbase_not_configured', configured });
    }
    quota = await fetch(SUPABASE + '/rest/v1/rpc/claim_browser_probe', {
      ...options,
      signal: AbortSignal.timeout(4500),
      method: 'POST',
      body: '{}',
    });
    if (quota.status === 403) return send(403, { code: 'owner_required' });
    if (!quota.ok) return send(503, { code: 'quota_unavailable' });
    const claimed = await quota.json();
    if (claimed === false) return send(429, { code: 'daily_limit_reached' });
    if (claimed !== true) return send(503, { code: 'quota_unavailable' });
  } catch {
    return send(503, { code: 'verification_unavailable' });
  }

  const result = { created: false, connected: false, closed: false };
  const projectId = process.env.BROWSERBASE_PROJECT_ID;
  let path;
  let diagnostic = 'session_create_failed';
  const started = performance.now();
  let acquired = {};
  const safeDiagnostics = new Set([
    'browser_connection_url_invalid', 'browser_connection_timeout', 'browser_connection_failed',
    'cloud_fixture_failed', 'cloud_fixture_timeout', 'cloud_fixture_page_unverified',
  ]);
  try {
    const session = await browserRequest('', 'POST', {
      projectId,
      timeout: 60,
      browserSettings: { recordSession: false, logSession: false, solveCaptchas: false },
    });
    if (typeof session.id !== 'string' || !session.id) throw new Error('missing_session_id');
    path = '/' + encodeURIComponent(session.id);
    result.created = true;
    const connection = resolveBrowserConnection(session, process.env.BROWSERBASE_API_KEY);
    if (mode === 'myherbalife_login') {
      diagnostic = await checkMyHerbalifeLogin(connection, result);
    } else if (mode !== 'blank') {
      acquired = await fetchCloudFixtures(connection, result);
      diagnostic = Object.keys(acquired).length === Object.keys(fixtures).length
        ? 'cloud_fixtures_verified' : 'cloud_fixtures_incomplete';
    } else {
      diagnostic = await checkChromium(connection);
      result.connected = diagnostic === 'blank_tab_verified';
    }
  } catch (error) {
    if (result.created) diagnostic = safeDiagnostics.has(error.message) ? error.message : 'cloud_fixture_failed';
  } finally {
    if (path) {
      try {
        await browserRequest(path, 'POST', { projectId, status: 'REQUEST_RELEASE' });
      } catch {
        // Disconnecting Chromium may already have ended the session.
      }
      try {
        for (let attempt = 0; attempt < 3; attempt++) {
          const session = await browserRequest(path, 'GET');
          if (['COMPLETED', 'TIMED_OUT', 'ERROR'].includes(session.status)) {
            result.closed = true;
            break;
          }
          if (attempt < 2) await new Promise(resolve => setTimeout(resolve, 350));
        }
      } catch {
        // If cleanup cannot be verified here, the provider timeout still applies.
      }
    }
  }
  if(mode==='myherbalife_login'){
    const observed=diagnostic==='myherbalife_login_visible'||diagnostic==='myherbalife_forbidden';
    return send(observed?200:502,{
      ...result,code:observed?diagnostic:'myherbalife_connection_failed',
    });
  }
  if (result.connected && !result.closed) diagnostic = 'session_close_unverified';
  const filesVerified = mode === 'blank' || Object.keys(acquired).length === Object.keys(fixtures).length;
  const passed = result.created && result.connected && result.closed && filesVerified;
  const elapsedMs = result.created ? Math.round(performance.now() - started) : null;
  if (mode === 'cloud_sync') {
    const received = Object.keys(acquired);
    const summary = { ...result, diagnostic, elapsedMs, received, saved: false };
    if (!passed) return send(502, { ...summary, code: 'sync_incomplete' });
    const results = await Promise.allSettled(received.map(async source => {
      const file = new File([Buffer.from(acquired[source], 'base64')], fixtures[source][0]);
      const { count, months, invalid } = await parseSyncReport(source, file);
      if (invalid) throw new Error('invalid_report_points');
      return [source, { count, months }];
    }));
    const parseFailed = received.filter((_, index) => results[index].status === 'rejected');
    if (parseFailed.length) {
      return send(422, { ...summary, code: 'sync_parse_failed', parseFailed });
    }
    const parsedSummary = Object.fromEntries(results.map(entry => entry.value));
    try {
      const response = await fetch(SUPABASE + '/rest/v1/rpc/save_sync_fixture_receipt', {
        method: 'POST', headers, redirect: 'error', signal: AbortSignal.timeout(4500),
        body: JSON.stringify({ p_summary: parsedSummary }),
      });
      if (!response.ok) throw new Error('fixture_receipt_unverified');
      const receipt = await response.json();
      if (typeof receipt?.inserted !== 'boolean' || typeof receipt.savedAt !== 'string' || !receipt.summary) {
        throw new Error('fixture_receipt_unverified');
      }
      return send(200, { ...summary, code: 'sync_saved', saved: true, receipt });
    } catch {
      return send(503, { ...summary, code: 'sync_save_unverified' });
    }
  }
  return send(passed ? 200 : 502, {
    code: passed ? 'probe_passed' : 'probe_incomplete', ...result, diagnostic, elapsedMs,
    ...(mode === 'cloud_fixtures' ? { fixtures: acquired } : {}),
  });
};
