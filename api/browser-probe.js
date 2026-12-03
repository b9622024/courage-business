const SUPABASE = 'https://omruemtmpqtxdoxfflhi.supabase.co';
const PUBLISHABLE_KEY = "sb_publishable_UnUTiZ-u0K0H8-zrQ5eyoQ_A4rSLYx1";
const SESSIONS = 'https://api.browserbase.com/v1/sessions';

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

function checkChromium(connectUrl) {
  const target = new URL(connectUrl);
  if (target.origin !== 'wss://connect.browserbase.com' || target.username || target.password) {
    throw new Error('invalid_connection_url');
  }
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(target);
    let settled = false;
    const timer = setTimeout(() => finish(false), 4500);
    function finish(ok) {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      socket.close();
      if (ok) resolve();
      else reject(new Error('browser_connection_failed'));
    }
    socket.addEventListener('open', () => {
      socket.send(JSON.stringify({ id: 1, method: 'Target.getTargets' }));
    }, { once: true });
    socket.addEventListener('error', () => finish(false), { once: true });
    socket.addEventListener('close', () => finish(false), { once: true });
    socket.addEventListener('message', ({ data }) => {
      try {
        const reply = JSON.parse(data);
        if (reply.id !== 1) return;
        const pages = reply.result?.targetInfos.filter(target => target.type === 'page');
        finish(pages?.length === 1 && pages[0].url === 'about:blank');
      } catch {
        finish(false);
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
  try {
    const session = await browserRequest('', 'POST', {
      projectId,
      timeout: 60,
      browserSettings: { recordSession: false, logSession: false, solveCaptchas: false },
    });
    if (typeof session.id !== 'string' || !session.id) throw new Error('missing_session_id');
    path = '/' + encodeURIComponent(session.id);
    result.created = true;
    await checkChromium(session.connectUrl);
    result.connected = true;
  } catch {
    // Return only fixed result codes. Provider errors can contain credentials.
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
  const passed = result.created && result.connected && result.closed;
  return send(passed ? 200 : 502, { code: passed ? 'probe_passed' : 'probe_incomplete', ...result });
};
