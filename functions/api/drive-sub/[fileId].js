export async function onRequest(context) {
  const { request, params } = context;
  const fileId = params.fileId;
  const url = new URL(request.url);
  const token = url.searchParams.get('token') || '';
  const apiKey = url.searchParams.get('key') || '';

  const baseHeaders = new Headers();
  const referer = request.headers.get('Referer');
  const origin = request.headers.get('Origin');
  if (referer) baseHeaders.set('Referer', referer);
  if (origin) baseHeaders.set('Origin', origin);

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

  for (const candidate of candidates) {
    try {
      const res = await fetch(candidate.url, {
        headers: candidate.headers,
        redirect: 'follow',
      });
      if (res.ok) {
        const text = await res.text();
        return new Response(text, {
          status: 200,
          headers: {
            'Content-Type': 'text/plain; charset=utf-8',
            'Access-Control-Allow-Origin': '*',
            'Cache-Control': 'public, max-age=300',
          },
        });
      }
    } catch (_) {}
  }

  return new Response('Failed to fetch subtitle track from Google Drive', {
    status: 404,
    headers: { 'Access-Control-Allow-Origin': '*' },
  });
}
