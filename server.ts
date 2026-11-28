import express from 'express';
import path from 'path';
import { Readable } from 'stream';
import { createServer as createViteServer } from 'vite';

const PORT = 3000;

function resolveVideoMime(upstreamType: string | null, ext?: string, mimeOverride?: string): string {
  if (mimeOverride === 'mp4') return 'video/mp4';
  if (mimeOverride === 'webm') return 'video/webm';
  if (mimeOverride === 'mkv') return 'video/webm';
  if (mimeOverride === 'ts') return 'video/mp2t';
  if (mimeOverride === 'flv') return 'video/x-flv';
  if (mimeOverride === 'avi') return 'video/mp4';
  if (mimeOverride === 'mov') return 'video/mp4';
  if (mimeOverride === 'raw') return 'application/octet-stream';

  const cleanExt = (ext || '').toLowerCase();
  if (cleanExt === 'mkv') return 'video/webm';
  if (cleanExt === 'webm') return 'video/webm';
  if (cleanExt === 'mp4' || cleanExt === 'm4v' || cleanExt === 'mov' || cleanExt === '3gp') return 'video/mp4';
  if (cleanExt === 'ts' || cleanExt === 'm2ts' || cleanExt === 'mts') return 'video/mp2t';
  if (cleanExt === 'flv') return 'video/x-flv';
  if (cleanExt === 'avi' || cleanExt === 'divx') return 'video/mp4';
  if (cleanExt === 'ogv' || cleanExt === 'ogg') return 'video/ogg';
  if (upstreamType && upstreamType.startsWith('video/') && !upstreamType.includes('matroska')) {
    return upstreamType;
  }
  return 'video/mp4';
}

async function fetchDriveUpstream(
  fileId: string,
  method: string,
  token: string,
  apiKey: string,
  rangeHeader?: string,
  ifRangeHeader?: string,
  refererHeader?: string,
  originHeader?: string
): Promise<Response | null> {
  const baseHeaders: Record<string, string> = {
    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/126.0.0.0 Safari/537.36'
  };
  if (rangeHeader) baseHeaders['Range'] = rangeHeader;
  if (ifRangeHeader) baseHeaders['If-Range'] = ifRangeHeader;
  if (refererHeader) baseHeaders['Referer'] = refererHeader;
  if (originHeader) baseHeaders['Origin'] = originHeader;

  const candidates: Array<{ url: string; headers: Record<string, string> }> = [];

  if (token) {
    candidates.push({
      url: `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?alt=media&supportsAllDrives=true&acknowledgeAbuse=true`,
      headers: { ...baseHeaders, Authorization: `Bearer ${token}` }
    });
  }

  if (apiKey) {
    candidates.push({
      url: `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?alt=media&supportsAllDrives=true&acknowledgeAbuse=true&key=${encodeURIComponent(apiKey)}`,
      headers: { ...baseHeaders }
    });
  }

  // Public Google Drive direct usercontent stream fallback (bypasses API key quota for public files)
  candidates.push({
    url: `https://drive.usercontent.google.com/download?id=${encodeURIComponent(fileId)}&export=download&confirm=t`,
    headers: { ...baseHeaders }
  });

  let fallbackRes: Response | null = null;

  for (const candidate of candidates) {
    try {
      const res = await fetch(candidate.url, {
        method: method === 'HEAD' ? 'HEAD' : 'GET',
        headers: candidate.headers,
        redirect: 'follow'
      });
      const ct = (res.headers.get('content-type') || '').toLowerCase();
      if ((res.ok || res.status === 206) && !ct.includes('text/html')) {
        return res;
      }
      if (!fallbackRes) fallbackRes = res;
    } catch (_) {
      // Continue to next candidate
    }
  }

  return fallbackRes;
}

async function startServer() {
  const app = express();

  // CORS preflight for media and subtitle streams
  app.options('/api/drive-stream/:fileId', (_req, res) => {
    res.set({
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS',
      'Access-Control-Allow-Headers': 'Range, If-Range, Content-Type, Authorization',
      'Access-Control-Expose-Headers': 'Content-Length, Content-Range, Accept-Ranges, Content-Type, ETag'
    });
    res.sendStatus(204);
  });

  // High-performance Google Drive Byte-Range Streaming & MIME Remapping Proxy
  app.all('/api/drive-stream/:fileId', async (req, res) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.sendStatus(405);
      return;
    }

    const { fileId } = req.params;
    const token =
      (typeof req.query.token === 'string' ? req.query.token : '') ||
      (req.headers.authorization?.startsWith('Bearer ') ? req.headers.authorization.slice(7) : '');
    const apiKey = typeof req.query.key === 'string' ? req.query.key : '';
    const ext = typeof req.query.ext === 'string' ? req.query.ext : 'mp4';
    const mimeOverride = typeof req.query.mime === 'string' ? req.query.mime : '';
    const rangeHeader = req.headers.range;
    const ifRangeHeader = req.headers['if-range'];

    const upstreamRes = await fetchDriveUpstream(
      fileId,
      req.method,
      token,
      apiKey,
      rangeHeader,
      typeof ifRangeHeader === 'string' ? ifRangeHeader : undefined,
      typeof req.headers.referer === 'string' ? req.headers.referer : undefined,
      typeof req.headers.origin === 'string' ? req.headers.origin : undefined
    );

    if (!upstreamRes) {
      res.status(502).send('Failed to connect to Google Drive upstream');
      return;
    }

    if (!upstreamRes.ok && upstreamRes.status !== 206) {
      res.status(upstreamRes.status).send(`Drive upstream returned HTTP ${upstreamRes.status}`);
      return;
    }

    const mime = resolveVideoMime(upstreamRes.headers.get('content-type'), ext, mimeOverride);
    res.status(upstreamRes.status);
    res.setHeader('Content-Type', mime);
    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Expose-Headers', 'Content-Length, Content-Range, Accept-Ranges, Content-Type, ETag');
    res.setHeader('Cache-Control', 'no-store');

    for (const h of ['content-length', 'content-range', 'etag', 'last-modified']) {
      const val = upstreamRes.headers.get(h);
      if (val) res.setHeader(h, val);
    }

    if (req.method === 'HEAD' || !upstreamRes.body) {
      res.end();
      return;
    }

    const nodeStream = Readable.fromWeb(upstreamRes.body as unknown as import('stream/web').ReadableStream);
    req.on('close', () => {
      nodeStream.destroy();
    });
    nodeStream.on('error', () => {
      if (!res.headersSent) res.sendStatus(502);
      else res.end();
    });
    nodeStream.pipe(res);
  });

  // Sidecar Subtitle File Proxy (.srt, .vtt, .ass, .ssa) from Google Drive
  app.get('/api/drive-sub/:fileId', async (req, res) => {
    const { fileId } = req.params;
    const token =
      (typeof req.query.token === 'string' ? req.query.token : '') ||
      (req.headers.authorization?.startsWith('Bearer ') ? req.headers.authorization.slice(7) : '');
    const apiKey = typeof req.query.key === 'string' ? req.query.key : '';

    const upstreamRes = await fetchDriveUpstream(
      fileId,
      'GET',
      token,
      apiKey,
      undefined,
      undefined,
      typeof req.headers.referer === 'string' ? req.headers.referer : undefined,
      typeof req.headers.origin === 'string' ? req.headers.origin : undefined
    );
    if (!upstreamRes || (!upstreamRes.ok && upstreamRes.status !== 206)) {
      res.status(upstreamRes?.status || 502).send('Unable to load subtitle file from Google Drive');
      return;
    }

    const text = await upstreamRes.text();
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.send(text);
  });

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`DriveVLC Cinema Server running on http://localhost:${PORT}`);
  });
}

startServer();
