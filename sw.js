const CACHE_NAME = 'drivevlc-cinema-v12';
const AUTH_CACHE = 'drivevlc-auth-store-v5';
const AUTH_KEY = './__drivevlc_creds__';

let memCreds = { token: '', expiresAt: 0, apiKey: '' };

async function saveCreds(creds) {
  memCreds = {
    token: creds.token || '',
    expiresAt: Number(creds.expiresAt || 0),
    apiKey: creds.apiKey || ''
  };
  try {
    const cache = await caches.open(AUTH_CACHE);
    await cache.put(
      AUTH_KEY,
      new Response(JSON.stringify(memCreds), {
        headers: { 'Content-Type': 'application/json' }
      })
    );
  } catch (_) {}
}

async function getCreds(searchParams) {
  const urlToken = searchParams ? (searchParams.get('token') || '') : '';
  const urlKey = searchParams ? (searchParams.get('key') || '') : '';
  if (urlToken) {
    memCreds.token = urlToken;
    memCreds.expiresAt = Math.max(memCreds.expiresAt, Date.now() + 300000);
  }
  if (urlKey) {
    memCreds.apiKey = urlKey;
  }
  if ((memCreds.token && memCreds.expiresAt > Date.now() + 5000) || memCreds.apiKey) {
    return memCreds;
  }
  try {
    const cache = await caches.open(AUTH_CACHE);
    const res = await cache.match(AUTH_KEY);
    if (res) {
      const data = await res.json();
      memCreds = {
        token: urlToken || data.token || '',
        expiresAt: urlToken ? Date.now() + 300000 : Number(data.expiresAt || 0),
        apiKey: urlKey || data.apiKey || ''
      };
    }
  } catch (_) {}
  return memCreds;
}

self.addEventListener('message', (event) => {
  if (!event.data) return;
  if (event.data.type === 'SET_CREDS') {
    event.waitUntil(
      saveCreds(event.data).then(() => {
        if (event.ports && event.ports[0]) {
          event.ports[0].postMessage({ ok: true });
        }
      })
    );
  } else if (event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

function resolveVideoMime(upstreamType, ext, mimeOverride) {
  if (mimeOverride === 'mp4') return 'video/mp4';
  if (mimeOverride === 'webm') return 'video/webm';
  if (mimeOverride === 'mkv') return 'video/webm';
  if (mimeOverride === 'ts') return 'video/mp2t';
  if (mimeOverride === 'flv') return 'video/x-flv';
  if (mimeOverride === 'avi') return 'video/mp4';
  if (mimeOverride === 'mov') return 'video/mp4';
  if (mimeOverride === 'raw') return 'application/octet-stream';

  const cleanExt = (ext || '').toLowerCase();
  if (cleanExt === 'mkv' || cleanExt === 'webm') return 'video/webm';
  if (cleanExt === 'mp4' || cleanExt === 'm4v' || cleanExt === 'mov' || cleanExt === '3gp') return 'video/mp4';
  if (cleanExt === 'ts' || cleanExt === 'm2ts' || cleanExt === 'mts') return 'video/mp2t';
  if (cleanExt === 'flv') return 'video/x-flv';
  if (cleanExt === 'avi' || cleanExt === 'divx') return 'video/mp4';
  if (cleanExt === 'ogv' || cleanExt === 'ogg') return 'video/ogg';
  if (cleanExt === 'm4a' || cleanExt === 'aac') return 'audio/mp4';
  if (cleanExt === 'mp3') return 'audio/mpeg';
  if (cleanExt === 'opus' || cleanExt === 'mka') return 'audio/webm';
  if (cleanExt === 'flac') return 'audio/flac';
  if (cleanExt === 'wav') return 'audio/wav';
  if (upstreamType && (upstreamType.startsWith('video/') || upstreamType.startsWith('audio/')) && !upstreamType.includes('matroska')) {
    return upstreamType;
  }
  return 'video/mp4';
}

async function handleDriveStream(request, fileId, searchParams) {
  if (request.method === 'OPTIONS') {
    return new Response(null, {
      status: 204,
      headers: {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS',
        'Access-Control-Allow-Headers': 'Range, If-Range, Content-Type, Authorization',
        'Access-Control-Expose-Headers': 'Content-Length, Content-Range, Accept-Ranges, Content-Type, ETag'
      }
    });
  }

  const creds = await getCreds(searchParams);
  const hasToken = Boolean(creds.token && creds.expiresAt > Date.now() + 5000);
  const range = request.headers.get('Range');
  const ifRange = request.headers.get('If-Range');

  const baseHeaders = new Headers();
  if (range) baseHeaders.set('Range', range);
  if (ifRange) baseHeaders.set('If-Range', ifRange);

  const candidates = [];
  if (hasToken) {
    const h = new Headers(baseHeaders);
    h.set('Authorization', `Bearer ${creds.token}`);
    candidates.push({
      url: `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?alt=media&supportsAllDrives=true&acknowledgeAbuse=true`,
      headers: h
    });
  }
  if (creds.apiKey) {
    candidates.push({
      url: `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?alt=media&supportsAllDrives=true&acknowledgeAbuse=true&key=${encodeURIComponent(creds.apiKey)}`,
      headers: new Headers(baseHeaders)
    });
  }
  candidates.push({
    url: `https://drive.usercontent.google.com/download?id=${encodeURIComponent(fileId)}&export=download&confirm=t`,
    headers: new Headers(baseHeaders)
  });

  let upstreamRes = null;
  let lastError = null;

  for (const candidate of candidates) {
    try {
      const res = await fetch(candidate.url, {
        method: request.method === 'HEAD' ? 'HEAD' : 'GET',
        headers: candidate.headers,
        mode: 'cors',
        credentials: 'omit',
        redirect: 'follow',
        cache: 'no-store'
      });
      const ct = (res.headers.get('Content-Type') || '').toLowerCase();
      if ((res.ok || res.status === 206) && !ct.includes('text/html')) {
        upstreamRes = res;
        break;
      }
      if (!upstreamRes) upstreamRes = res;
    } catch (err) {
      lastError = err;
    }
  }

  if (!upstreamRes) {
    return new Response(`Network error: ${lastError?.message || 'Failed to fetch Drive stream'}`, { status: 502 });
  }

  if (!upstreamRes.ok && upstreamRes.status !== 206) {
    return new Response(upstreamRes.body, {
      status: upstreamRes.status,
      statusText: upstreamRes.statusText,
      headers: {
        'Access-Control-Allow-Origin': '*',
        'Cache-Control': 'no-store'
      }
    });
  }

  const outHeaders = new Headers();
  ['Content-Length', 'Content-Range', 'Accept-Ranges', 'ETag', 'Last-Modified'].forEach((h) => {
    const val = upstreamRes.headers.get(h);
    if (val) outHeaders.set(h, val);
  });

  const mime = resolveVideoMime(
    upstreamRes.headers.get('Content-Type'),
    searchParams.get('ext'),
    searchParams.get('mime')
  );
  outHeaders.set('Content-Type', mime);
  if (!outHeaders.has('Accept-Ranges')) outHeaders.set('Accept-Ranges', 'bytes');
  outHeaders.set('Access-Control-Allow-Origin', '*');
  outHeaders.set('Access-Control-Expose-Headers', 'Content-Length, Content-Range, Accept-Ranges, Content-Type, ETag');
  outHeaders.set('Cache-Control', 'no-store');

  return new Response(upstreamRes.body, {
    status: upstreamRes.status,
    statusText: upstreamRes.statusText,
    headers: outHeaders
  });
}

async function handleDriveSub(fileId, searchParams) {
  const creds = await getCreds(searchParams);
  const hasToken = Boolean(creds.token && creds.expiresAt > Date.now() + 5000);

  const candidates = [];
  if (hasToken) {
    candidates.push({
      url: `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?alt=media&supportsAllDrives=true&acknowledgeAbuse=true`,
      headers: { Authorization: `Bearer ${creds.token}` }
    });
  }
  if (creds.apiKey) {
    candidates.push({
      url: `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?alt=media&supportsAllDrives=true&acknowledgeAbuse=true&key=${encodeURIComponent(creds.apiKey)}`,
      headers: {}
    });
  }
  candidates.push({
    url: `https://drive.usercontent.google.com/download?id=${encodeURIComponent(fileId)}&export=download&confirm=t`,
    headers: {}
  });

  for (const candidate of candidates) {
    try {
      const res = await fetch(candidate.url, {
        headers: candidate.headers,
        mode: 'cors',
        credentials: 'omit',
        redirect: 'follow'
      });
      if (res.ok) {
        const text = await res.text();
        return new Response(text, {
          status: 200,
          headers: {
            'Content-Type': 'text/plain; charset=utf-8',
            'Access-Control-Allow-Origin': '*',
            'Cache-Control': 'public, max-age=300'
          }
        });
      }
    } catch (_) {}
  }

  return new Response('Subtitle file unavailable', {
    status: 404,
    headers: { 'Access-Control-Allow-Origin': '*' }
  });
}

async function renderVlcConePng(size) {
  const canvas = new OffscreenCanvas(size, size);
  const ctx = canvas.getContext('2d');
  const s = size / 512;

  ctx.fillStyle = '#070a12';
  ctx.beginPath();
  ctx.roundRect(0, 0, size, size, 114 * s);
  ctx.fill();

  const glow = ctx.createRadialGradient(256 * s, 275 * s, 16 * s, 256 * s, 275 * s, 235 * s);
  glow.addColorStop(0, 'rgba(255, 122, 0, 0.38)');
  glow.addColorStop(1, 'rgba(255, 122, 0, 0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, size, size);

  const baseGrad = ctx.createLinearGradient(104 * s, 350 * s, 408 * s, 434 * s);
  baseGrad.addColorStop(0, '#ff9f1c');
  baseGrad.addColorStop(1, '#c93b00');
  ctx.fillStyle = baseGrad;
  ctx.beginPath();
  ctx.moveTo(132 * s, 354 * s);
  ctx.lineTo(380 * s, 354 * s);
  ctx.lineTo(414 * s, 412 * s);
  ctx.quadraticCurveTo(420 * s, 428 * s, 398 * s, 428 * s);
  ctx.lineTo(114 * s, 428 * s);
  ctx.quadraticCurveTo(92 * s, 428 * s, 98 * s, 412 * s);
  ctx.closePath();
  ctx.fill();

  const coneGrad = ctx.createLinearGradient(170 * s, 80 * s, 340 * s, 370 * s);
  coneGrad.addColorStop(0, '#ffbe55');
  coneGrad.addColorStop(0.5, '#ff7300');
  coneGrad.addColorStop(1, '#c93b00');
  ctx.fillStyle = coneGrad;
  ctx.beginPath();
  ctx.moveTo(240 * s, 86 * s);
  ctx.quadraticCurveTo(256 * s, 72 * s, 272 * s, 86 * s);
  ctx.lineTo(356 * s, 366 * s);
  ctx.quadraticCurveTo(256 * s, 384 * s, 156 * s, 366 * s);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = '#f8fafc';
  ctx.beginPath();
  ctx.moveTo(222 * s, 148 * s);
  ctx.quadraticCurveTo(256 * s, 156 * s, 290 * s, 148 * s);
  ctx.lineTo(306 * s, 202 * s);
  ctx.quadraticCurveTo(256 * s, 212 * s, 206 * s, 202 * s);
  ctx.closePath();
  ctx.fill();

  ctx.beginPath();
  ctx.moveTo(190 * s, 254 * s);
  ctx.quadraticCurveTo(256 * s, 266 * s, 322 * s, 254 * s);
  ctx.lineTo(338 * s, 308 * s);
  ctx.quadraticCurveTo(256 * s, 322 * s, 174 * s, 308 * s);
  ctx.closePath();
  ctx.fill();

  const blob = await canvas.convertToBlob({ type: 'image/png' });
  return new Response(blob, {
    headers: {
      'Content-Type': 'image/png',
      'Cache-Control': 'public, max-age=31536000'
    }
  });
}

self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== AUTH_CACHE).map((k) => caches.delete(k)))
    ).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);

  const streamMatch = url.pathname.match(/\/drive-stream\/([^/?#]+)$/);
  if (streamMatch && url.origin === self.location.origin) {
    event.respondWith(handleDriveStream(event.request, streamMatch[1], url.searchParams));
    return;
  }

  const subMatch = url.pathname.match(/\/drive-sub\/([^/?#]+)$/);
  if (subMatch && url.origin === self.location.origin) {
    event.respondWith(handleDriveSub(subMatch[1], url.searchParams));
    return;
  }

  if (event.request.method !== 'GET') return;

  const iconMatch = url.pathname.match(/icon-(192|512)\.png$/);
  if (iconMatch && typeof OffscreenCanvas !== 'undefined') {
    event.respondWith(renderVlcConePng(Number(iconMatch[1])));
    return;
  }
});
