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
  if (upstreamType && (upstreamType.startsWith('video/') || upstreamType.startsWith('audio/')) && !upstreamType.includes('matroska')) {
    return upstreamType;
  }
  return 'video/mp4';
}

export async function onRequest(context) {
  const { request, params } = context;
  const fileId = params.fileId;

  if (request.method === 'OPTIONS') {
    return new Response(null, {
      status: 204,
      headers: {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS',
        'Access-Control-Allow-Headers': 'Range, If-Range, Content-Type, Authorization',
        'Access-Control-Expose-Headers': 'Content-Length, Content-Range, Accept-Ranges, Content-Type, ETag',
      },
    });
  }

  const url = new URL(request.url);
  const token = url.searchParams.get('token') || '';
  const apiKey = url.searchParams.get('key') || '';
  const ext = url.searchParams.get('ext') || '';
  const mimeOverride = url.searchParams.get('mime') || '';

  const baseHeaders = new Headers();
  const range = request.headers.get('Range');
  const ifRange = request.headers.get('If-Range');
  const referer = request.headers.get('Referer');
  const origin = request.headers.get('Origin');
  const userAgent = request.headers.get('User-Agent');

  if (range) baseHeaders.set('Range', range);
  if (ifRange) baseHeaders.set('If-Range', ifRange);
  if (referer) baseHeaders.set('Referer', referer);
  if (origin) baseHeaders.set('Origin', origin);
  if (userAgent) baseHeaders.set('User-Agent', userAgent);

  const candidates = [];
  if (token) {
    const h = new Headers(baseHeaders);
    h.set('Authorization', `Bearer ${token}`);
    candidates.push({
      url: `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?alt=media&supportsAllDrives=true&acknowledgeAbuse=true`,
      headers: h,
    });
  }
  if (apiKey) {
    candidates.push({
      url: `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?alt=media&supportsAllDrives=true&acknowledgeAbuse=true&key=${encodeURIComponent(apiKey)}`,
      headers: new Headers(baseHeaders),
    });
  }
  candidates.push({
    url: `https://drive.usercontent.google.com/download?id=${encodeURIComponent(fileId)}&export=download&confirm=t`,
    headers: new Headers(baseHeaders),
  });

  let upstreamRes = null;
  let lastErr = null;

  for (const candidate of candidates) {
    try {
      const res = await fetch(candidate.url, {
        method: request.method === 'HEAD' ? 'HEAD' : 'GET',
        headers: candidate.headers,
        redirect: 'follow',
      });
      const ct = (res.headers.get('Content-Type') || '').toLowerCase();
      if ((res.ok || res.status === 206) && !ct.includes('text/html')) {
        upstreamRes = res;
        break;
      }
      if (!upstreamRes) upstreamRes = res;
    } catch (err) {
      lastErr = err;
    }
  }

  if (!upstreamRes) {
    return new Response(`Upstream error: ${lastErr?.message || 'Failed to connect'}`, { status: 502 });
  }

  const outHeaders = new Headers();
  ['Content-Length', 'Content-Range', 'Accept-Ranges', 'ETag', 'Last-Modified'].forEach((h) => {
    const v = upstreamRes.headers.get(h);
    if (v) outHeaders.set(h, v);
  });

  outHeaders.set('Content-Type', resolveVideoMime(upstreamRes.headers.get('Content-Type'), ext, mimeOverride));
  if (!outHeaders.has('Accept-Ranges')) outHeaders.set('Accept-Ranges', 'bytes');
  outHeaders.set('Access-Control-Allow-Origin', '*');
  outHeaders.set('Access-Control-Expose-Headers', 'Content-Length, Content-Range, Accept-Ranges, Content-Type, ETag');
  outHeaders.set('Cache-Control', 'no-store');

  return new Response(upstreamRes.body, {
    status: upstreamRes.status,
    statusText: upstreamRes.statusText,
    headers: outHeaders,
  });
}
