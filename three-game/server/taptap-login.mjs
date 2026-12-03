import { createHmac } from 'node:crypto';
import { createServer } from 'node:http';

const {
  TAPTAP_MINIAPP_ID, TAPTAP_MINIAPP_SECRET, TAPTAP_SESSION_SIGNING_KEY, TAPTAP_H5_ORIGINS, TAPTAP_H5_ORIGIN,
} = process.env;
if (!TAPTAP_MINIAPP_ID || !TAPTAP_MINIAPP_SECRET || Buffer.byteLength(TAPTAP_SESSION_SIGNING_KEY ?? '') < 32) {
  throw new Error('Configure TAPTAP_MINIAPP_ID, TAPTAP_MINIAPP_SECRET, and TAPTAP_SESSION_SIGNING_KEY (at least 32 bytes).');
}

const configuredOrigins = TAPTAP_H5_ORIGINS ?? TAPTAP_H5_ORIGIN ?? '';
const allowedOrigins = new Set(configuredOrigins.split(',').map((origin) => origin.trim()).filter(Boolean));
for (const origin of allowedOrigins) {
  if (!origin.startsWith('https://') || origin.includes('*') || !URL.canParse(origin) || new URL(origin).origin !== origin) {
    throw new Error('TAPTAP_H5_ORIGINS must contain only exact HTTPS origins without paths or wildcards.');
  }
}

const tapEndpoint = 'https://cloud-miniapp.tapapis.cn/auth/v1/jscode2session';
const loginPath = '/api/taptap/login';
const invalidCode = 1040029;
const tooFrequent = 1045011;
const encode = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
const jwtHeader = encode({ alg: 'HS256', typ: 'JWT' });

function issueSession(openid) {
  const exp = Math.floor(Date.now() / 1000) + 3600;
  const claims = encode({ iss: 'duckops-taptap', aud: TAPTAP_MINIAPP_ID, sub: openid, exp });
  const message = `${jwtHeader}.${claims}`;
  const signature = createHmac('sha256', TAPTAP_SESSION_SIGNING_KEY).update(message).digest('base64url');
  return { token: `${message}.${signature}`, expiresAt: exp * 1000 };
}

function respond(res, status, data) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(data));
}

async function readCode(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    size += chunk.length;
    if (size > 4096) return null;
    chunks.push(chunk);
  }
  try {
    const { code } = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    return typeof code === 'string' && code.length <= 2048 && code.trim() === code ? code : null;
  } catch {
    return null;
  }
}

async function handleLogin(req, res) {
  if ((req.url === '/' || req.url === '/healthz') && (req.method === 'GET' || req.method === 'HEAD')) {
    res.writeHead(204, { 'Cache-Control': 'no-store' });
    res.end();
    return;
  }
  if (req.url !== loginPath) return respond(res, 404, {});
  res.setHeader('Vary', 'Origin');
  const origin = req.headers.origin;
  if (!allowedOrigins.has(origin)) return respond(res, 403, {});
  res.setHeader('Access-Control-Allow-Origin', origin);
  if (req.method === 'OPTIONS') {
    res.writeHead(204, {
      'Access-Control-Allow-Methods': 'POST',
      'Access-Control-Allow-Headers': 'Content-Type',
      'Cache-Control': 'no-store',
    });
    res.end();
    return;
  }
  if (req.method !== 'POST') return respond(res, 405, {});
  if (req.headers['content-type']?.split(';')[0] !== 'application/json') return respond(res, 415, {});
  const code = await readCode(req);
  if (!code) return respond(res, 400, {});

  const requestUrl = new URL(tapEndpoint);
  requestUrl.search = new URLSearchParams({
    appid: TAPTAP_MINIAPP_ID,
    secret: TAPTAP_MINIAPP_SECRET,
    js_code: code,
    grant_type: 'authorization_code',
  });
  try {
    const response = await fetch(requestUrl, { redirect: 'error', signal: AbortSignal.timeout(8000) });
    if (response.status === 429) return respond(res, 429, {});
    const result = await response.json();
    // Translate the documented codes and the code2Session example alias at the provider boundary.
    const providerCode = Number(result.errcode);
    if (providerCode === invalidCode || providerCode === 40029) return respond(res, 401, { errcode: invalidCode });
    if (providerCode === tooFrequent) return respond(res, 429, { errcode: tooFrequent });
    if (response.ok && !result.errcode && typeof result.openid === 'string' && result.openid &&
      typeof result.session_key === 'string' && result.session_key) {
      return respond(res, 200, issueSession(result.openid));
    }
  } catch {
    // Do not log the provider URL or response, which can contain credentials.
  }
  respond(res, 502, {});
}

createServer((req, res) => {
  handleLogin(req, res).catch(() => {
    if (!res.headersSent) respond(res, 500, {});
    else res.end();
  });
}).listen(Number(process.env.PORT ?? process.env.LEANCLOUD_APP_PORT ?? 8787), '0.0.0.0');
