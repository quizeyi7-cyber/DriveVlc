import {
  AUDIO_EXT_RE,
  attachCompanionFilesToEpisodes,
  buildCompanionAudio,
  buildCompanionSub,
  CompanionAudioFile,
  CompanionSubtitleFile,
  EpisodeItem,
  extractFolderId,
  getAuth,
  getConfig,
  hasValidToken,
  parseEpisodeMeta,
  PREFILLED_CLIENT_ID,
  saveConfig,
  setAuthData,
  ShowLibrary,
  SUBTITLE_EXT_RE,
  upgradeThumbUrl,
  VIDEO_EXT_RE,
} from './storage';

export interface DriveFileItem {
  id: string;
  name: string;
  mimeType: string;
  size?: string | number;
  thumbnailLink?: string;
  videoMediaMetadata?: {
    width?: number;
    height?: number;
    durationMillis?: string | number;
  };
  shortcutDetails?: {
    targetId?: string;
    targetMimeType?: string;
  };
}

declare global {
  interface Window {
    google?: {
      accounts?: {
        oauth2?: {
          initTokenClient: (config: {
            client_id: string;
            scope: string;
            hint?: string;
            callback: (resp: { access_token?: string; expires_in?: number; error?: string }) => void;
            error_callback?: (err: { type?: string; message?: string }) => void;
          }) => {
            requestAccessToken: (options: { prompt?: string }) => void;
          };
          revoke: (token: string, done: () => void) => void;
        };
      };
    };
  }
}

export function isDriveFolder(item: DriveFileItem): boolean {
  return (
    item.mimeType === 'application/vnd.google-apps.folder' ||
    (item.mimeType === 'application/vnd.google-apps.shortcut' &&
      item.shortcutDetails?.targetMimeType === 'application/vnd.google-apps.folder')
  );
}

export function resolveFolderTargetId(item: DriveFileItem): string {
  return item.mimeType === 'application/vnd.google-apps.shortcut'
    ? item.shortcutDetails?.targetId || item.id
    : item.id;
}

export function isVideoFile(item: DriveFileItem): boolean {
  return (
    !isDriveFolder(item) &&
    ((item.mimeType || '').startsWith('video/') || VIDEO_EXT_RE.test(item.name || ''))
  );
}

export function isSubtitleFile(item: DriveFileItem): boolean {
  return !isDriveFolder(item) && SUBTITLE_EXT_RE.test(item.name || '');
}

export function isExternalAudioFile(item: DriveFileItem): boolean {
  return !isDriveFolder(item) && AUDIO_EXT_RE.test(item.name || '');
}

export async function fetchUserEmail(token: string): Promise<string> {
  try {
    const res = await fetch('https://www.googleapis.com/drive/v3/about?fields=user(emailAddress)', {
      headers: { Authorization: `Bearer ${token}` },
    });
    const data = await res.json();
    return data?.user?.emailAddress || '';
  } catch (_) {
    return '';
  }
}

/**
 * Requests a Google OAuth 2.0 access token with a safety timeout so silent refreshes
 * or blocked popups never hang the player indefinitely.
 */
export function requestGoogleDriveToken(
  promptMode: '' | 'consent' | 'select_account' = 'consent',
  silent = false,
  customClientId?: string
): Promise<string> {
  return new Promise((resolve, reject) => {
    const cfg = getConfig();
    const auth = getAuth();
    const clientId = (customClientId || cfg.clientId || PREFILLED_CLIENT_ID).trim();
    if (!clientId) {
      return reject(new Error('Enter your Google OAuth Web Client ID first'));
    }
    if (!window.google?.accounts?.oauth2) {
      return reject(new Error('Google Sign-In library is still loading — retry in 1 second'));
    }

    let settled = false;
    const timeoutMs = silent ? 4500 : 60000;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      reject(new Error(silent ? 'Silent token refresh timed out' : 'Google Sign-In timed out'));
    }, timeoutMs);

    try {
      const tc = window.google.accounts.oauth2.initTokenClient({
        client_id: clientId,
        scope: 'https://www.googleapis.com/auth/drive.readonly',
        hint: auth.userEmail || undefined,
        callback: async (resp) => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);

          if (resp.error || !resp.access_token) {
            return reject(new Error(resp.error || 'Access denied'));
          }

          saveConfig({ ...getConfig(), clientId });
          const email = auth.userEmail || (await fetchUserEmail(resp.access_token));
          await setAuthData(resp.access_token, Number(resp.expires_in || 3500), email);
          resolve(resp.access_token);
        },
        error_callback: (err) => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          reject(new Error(err?.message || 'Sign-in popup closed or blocked'));
        },
      });
      tc.requestAccessToken({ prompt: promptMode });
    } catch (err: unknown) {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        reject(err instanceof Error ? err : new Error('OAuth initialization error'));
      }
    }
  });
}

export async function driveApiGet(url: string): Promise<any> {
  const auth = getAuth();
  const cfg = getConfig();
  const headers: Record<string, string> = {};
  let finalUrl = url;

  if (hasValidToken() && auth.accessToken) {
    headers['Authorization'] = `Bearer ${auth.accessToken}`;
  } else if (cfg.apiKey) {
    finalUrl += (url.includes('?') ? '&' : '?') + `key=${encodeURIComponent(cfg.apiKey)}`;
  } else {
    throw new Error('Tap Connect to sign in with Google or add an API Key');
  }

  for (let i = 0; i <= 2; i++) {
    const res = await fetch(finalUrl, { headers });
    const data = await res.json();
    if (!data.error) return data;
    if (res.status === 401 && hasValidToken()) {
      await setAuthData('', 0);
      throw new Error('Session expired — tap Resume Access');
    }
    if (res.status === 403 || res.status === 429) {
      await new Promise((r) => setTimeout(r, 500 * (i + 1)));
      continue;
    }
    throw new Error(data.error.message || 'Drive API request failed');
  }
  throw new Error('Drive API rate limit — try again shortly');
}

export async function driveFetchChildren(folderId: string): Promise<DriveFileItem[]> {
  let all: DriveFileItem[] = [];
  let pageToken = '';
  const q = encodeURIComponent(`'${folderId}' in parents and trashed = false`);
  const fields = encodeURIComponent(
    'nextPageToken, files(id, name, mimeType, size, thumbnailLink, videoMediaMetadata, shortcutDetails)'
  );
  do {
    const url = `https://www.googleapis.com/drive/v3/files?q=${q}&orderBy=name_natural&pageSize=1000&supportsAllDrives=true&includeItemsFromAllDrives=true&fields=${fields}${
      pageToken ? `&pageToken=${pageToken}` : ''
    }`;
    const data = await driveApiGet(url);
    all = all.concat(data.files || []);
    pageToken = data.nextPageToken || '';
  } while (pageToken);
  return all;
}

export async function driveGetItemMeta(itemId: string): Promise<DriveFileItem> {
  try {
    return await driveApiGet(
      `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(
        itemId
      )}?fields=id,name,mimeType,size,thumbnailLink,videoMediaMetadata,shortcutDetails&supportsAllDrives=true`
    );
  } catch (_) {
    return { id: itemId, name: 'Media Library', mimeType: 'application/vnd.google-apps.folder' };
  }
}

export function sortEpisodes(list: EpisodeItem[]): void {
  list.sort(
    (a, b) =>
      a.seasonNum - b.seasonNum ||
      a.epNum - b.epNum ||
      a.partNum - b.partNum ||
      a.archiveOrder - b.archiveOrder
  );
}

async function collectVideosAndSubtitlesRecursively(
  folderId: string,
  folderName: string,
  showId: string,
  showName: string,
  depth = 0,
  inheritedSubs: CompanionSubtitleFile[] = [],
  inheritedAudios: CompanionAudioFile[] = []
): Promise<EpisodeItem[]> {
  if (depth > 4) return [];
  const children = await driveFetchChildren(folderId);

  const localSubs: CompanionSubtitleFile[] = [
    ...inheritedSubs,
    ...children.filter(isSubtitleFile).map((s) => buildCompanionSub({ id: resolveFolderTargetId(s), name: s.name })),
  ];

  const localAudios: CompanionAudioFile[] = [
    ...inheritedAudios,
    ...children.filter(isExternalAudioFile).map((a) => buildCompanionAudio({ id: resolveFolderTargetId(a), name: a.name })),
  ];

  const subFolders = children.filter((f) => isDriveFolder(f) && !f.name.startsWith('_'));

  // Check if there is a dedicated "Subs" or "Subtitles" or "Audio" subfolder and pull its files first
  const dedicatedSubFolders = subFolders.filter((f) => /^(subs?|subtitles?|captions?|ost|audio|tracks?)$/i.test(f.name.trim()));
  for (const sf of dedicatedSubFolders) {
    try {
      const sfChildren = await driveFetchChildren(resolveFolderTargetId(sf));
      for (const s of sfChildren.filter(isSubtitleFile)) {
        localSubs.push(buildCompanionSub({ id: resolveFolderTargetId(s), name: s.name }));
      }
      for (const a of sfChildren.filter(isExternalAudioFile)) {
        localAudios.push(buildCompanionAudio({ id: resolveFolderTargetId(a), name: a.name }));
      }
    } catch (_) {}
  }

  const directVideos: EpisodeItem[] = children.filter(isVideoFile).map((v) => ({
    id: resolveFolderTargetId(v),
    showId,
    showName,
    size: v.size,
    thumb: upgradeThumbUrl(v.thumbnailLink || ''),
    durationMs: Number(v.videoMediaMetadata?.durationMillis || 0),
    ...parseEpisodeMeta(v.name, folderName, v.videoMediaMetadata),
  }));

  attachCompanionFilesToEpisodes(directVideos, localSubs, localAudios);

  const regularSubFolders = subFolders.filter((f) => !/^(subs?|subtitles?|captions?)$/i.test(f.name.trim()));
  if (!regularSubFolders.length) return directVideos;

  const nested = await Promise.all(
    regularSubFolders.map((sub) =>
      collectVideosAndSubtitlesRecursively(
        resolveFolderTargetId(sub),
        sub.name,
        showId,
        showName,
        depth + 1,
        localSubs,
        localAudios
      )
    )
  );
  return directVideos.concat(nested.flat());
}

export async function scanGoogleDriveLibrary(
  rootFolderInput: string,
  onProgress?: (status: string) => void
): Promise<ShowLibrary[]> {
  const rootId = extractFolderId(rootFolderInput);
  if (!rootId) throw new Error('Select or paste a valid Google Drive folder or video link');

  onProgress?.('Scanning Drive...');
  const rootMeta = await driveGetItemMeta(rootId);
  const rootName = rootMeta.name || 'Media Library';
  const shows: ShowLibrary[] = [];

  if (isVideoFile(rootMeta)) {
    const singleEp: EpisodeItem = {
      id: resolveFolderTargetId(rootMeta),
      showId: rootId,
      showName: 'Direct Video',
      size: rootMeta.size,
      thumb: upgradeThumbUrl(rootMeta.thumbnailLink || ''),
      durationMs: Number(rootMeta.videoMediaMetadata?.durationMillis || 0),
      ...parseEpisodeMeta(rootName, 'Direct Video', rootMeta.videoMediaMetadata),
    };
    shows.push({ id: rootId, name: 'Direct Video', episodes: [singleEp] });
    return shows;
  }

  const rootChildren = await driveFetchChildren(rootId);
  const directRootVideos = rootChildren.filter(isVideoFile);
  const rootSubs = rootChildren
    .filter(isSubtitleFile)
    .map((s) => buildCompanionSub({ id: resolveFolderTargetId(s), name: s.name }));
  const rootAudios = rootChildren
    .filter(isExternalAudioFile)
    .map((a) => buildCompanionAudio({ id: resolveFolderTargetId(a), name: a.name }));
  const topFolders = rootChildren.filter((f) => isDriveFolder(f) && !f.name.startsWith('_'));

  if (topFolders.length > 0) {
    const firstProbe = await driveFetchChildren(resolveFolderTargetId(topFolders[0]));
    const firstHasSubfolders = firstProbe.some(
      (f) => isDriveFolder(f) && !f.name.startsWith('_') && !/^(subs?|subtitles?)$/i.test(f.name.trim())
    );

    if (firstHasSubfolders) {
      for (const showFolder of topFolders) {
        onProgress?.(`Indexing ${showFolder.name}...`);
        const targetId = resolveFolderTargetId(showFolder);
        const eps = await collectVideosAndSubtitlesRecursively(
          targetId,
          showFolder.name,
          targetId,
          showFolder.name,
          0,
          rootSubs,
          rootAudios
        );
        if (eps.length) {
          sortEpisodes(eps);
          shows.push({ id: targetId, name: showFolder.name, episodes: eps });
        }
      }
      if (directRootVideos.length > 0) {
        const eps: EpisodeItem[] = directRootVideos.map((v) => ({
          id: resolveFolderTargetId(v),
          showId: rootId,
          showName: rootName,
          size: v.size,
          thumb: upgradeThumbUrl(v.thumbnailLink || ''),
          durationMs: Number(v.videoMediaMetadata?.durationMillis || 0),
          ...parseEpisodeMeta(v.name, rootName, v.videoMediaMetadata),
        }));
        attachCompanionFilesToEpisodes(eps, rootSubs, rootAudios);
        sortEpisodes(eps);
        shows.unshift({ id: rootId, name: rootName, episodes: eps });
      }
    } else {
      onProgress?.(`Indexing ${rootName}...`);
      const eps = await collectVideosAndSubtitlesRecursively(rootId, rootName, rootId, rootName, 0);
      if (eps.length) {
        sortEpisodes(eps);
        shows.push({ id: rootId, name: rootName, episodes: eps });
      }
    }
  } else if (directRootVideos.length > 0) {
    const eps: EpisodeItem[] = directRootVideos.map((v) => ({
      id: resolveFolderTargetId(v),
      showId: rootId,
      showName: rootName,
      size: v.size,
      thumb: upgradeThumbUrl(v.thumbnailLink || ''),
      durationMs: Number(v.videoMediaMetadata?.durationMillis || 0),
      ...parseEpisodeMeta(v.name, rootName, v.videoMediaMetadata),
    }));
    attachCompanionFilesToEpisodes(eps, rootSubs, rootAudios);
    sortEpisodes(eps);
    shows.push({ id: rootId, name: rootName, episodes: eps });
  }

  return shows;
}

export function buildDirectDriveApiUrl(fileId: string): string {
  const auth = getAuth();
  const cfg = getConfig();
  const base = `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(
    fileId
  )}?alt=media&supportsAllDrives=true&acknowledgeAbuse=true`;
  if (hasValidToken() && auth.accessToken) {
    return `${base}&access_token=${encodeURIComponent(auth.accessToken)}`;
  }
  if (cfg.apiKey) {
    return `${base}&key=${encodeURIComponent(cfg.apiKey)}`;
  }
  return `https://drive.usercontent.google.com/download?id=${encodeURIComponent(fileId)}&export=download&confirm=t`;
}

export type StreamDeliveryMode = 'auto' | 'sw_proxy' | 'direct_api' | 'api_proxy' | 'public_dl';

export function buildEpisodeStreamUrl(
  ep: EpisodeItem,
  mode: StreamDeliveryMode = 'auto',
  mimeOverride = ''
): string {
  if (ep.directDemoUrl) return ep.directDemoUrl;

  const ext = (ep.ext || 'mp4').toLowerCase();
  const auth = getAuth();
  const cfg = getConfig();
  const tokenParam = hasValidToken() && auth.accessToken ? `&token=${encodeURIComponent(auth.accessToken)}` : '';
  const keyParam = cfg.apiKey ? `&key=${encodeURIComponent(cfg.apiKey)}` : '';
  const mimeParam = mimeOverride ? `&mime=${encodeURIComponent(mimeOverride)}` : '';
  const hasSw = typeof navigator !== 'undefined' && Boolean(navigator.serviceWorker?.controller);

  if (mode === 'auto') {
    // For MKV/AVI/TS/FLV, use Service Worker in-browser MIME remapping if active
    if (ext === 'mkv' || ext === 'avi' || ext === 'divx' || ext === 'ts' || ext === 'm2ts' || ext === 'mts' || ext === 'flv') {
      if (hasSw) {
        return `/drive-stream/${encodeURIComponent(ep.id)}?ext=${encodeURIComponent(ext)}${mimeParam}${tokenParam}${keyParam}`;
      }
      return `/api/drive-stream/${encodeURIComponent(ep.id)}?ext=${encodeURIComponent(ext)}${mimeParam}${tokenParam}${keyParam}`;
    }
    // For standard MP4/WebM/MOV/M4V, stream directly from Google Drive CDN with the browser's IP & Referer
    if (hasValidToken() || cfg.apiKey) {
      return buildDirectDriveApiUrl(ep.id);
    }
    if (hasSw) {
      return `/drive-stream/${encodeURIComponent(ep.id)}?ext=${encodeURIComponent(ext)}${mimeParam}${tokenParam}${keyParam}`;
    }
    return `/api/drive-stream/${encodeURIComponent(ep.id)}?ext=${encodeURIComponent(ext)}${mimeParam}${tokenParam}${keyParam}`;
  }

  if (mode === 'sw_proxy') {
    if (hasSw) {
      return `/drive-stream/${encodeURIComponent(ep.id)}?ext=${encodeURIComponent(ext)}${mimeParam}${tokenParam}${keyParam}`;
    }
    return `/api/drive-stream/${encodeURIComponent(ep.id)}?ext=${encodeURIComponent(ext)}${mimeParam}${tokenParam}${keyParam}`;
  }
  if (mode === 'api_proxy') {
    return `/api/drive-stream/${encodeURIComponent(ep.id)}?ext=${encodeURIComponent(ext)}${mimeParam}${tokenParam}${keyParam}`;
  }
  if (mode === 'public_dl') {
    return `https://drive.usercontent.google.com/download?id=${encodeURIComponent(ep.id)}&export=download&confirm=t`;
  }
  return buildDirectDriveApiUrl(ep.id);
}

export function buildExternalAudioStreamUrl(audioFileId: string, ext = 'm4a'): string {
  const auth = getAuth();
  const cfg = getConfig();
  const cleanExt = (ext || 'm4a').toLowerCase();
  const hasSw = typeof navigator !== 'undefined' && Boolean(navigator.serviceWorker?.controller);
  const tokenParam = hasValidToken() && auth.accessToken ? `&token=${encodeURIComponent(auth.accessToken)}` : '';
  const keyParam = cfg.apiKey ? `&key=${encodeURIComponent(cfg.apiKey)}` : '';

  if (cleanExt === 'mka' || cleanExt === 'opus' || cleanExt === 'flac') {
    if (hasSw) {
      return `/drive-stream/${encodeURIComponent(audioFileId)}?ext=${encodeURIComponent(cleanExt)}${tokenParam}${keyParam}`;
    }
    return `/api/drive-stream/${encodeURIComponent(audioFileId)}?ext=${encodeURIComponent(cleanExt)}${tokenParam}${keyParam}`;
  }
  if (hasValidToken() || cfg.apiKey) {
    return buildDirectDriveApiUrl(audioFileId);
  }
  return `/api/drive-stream/${encodeURIComponent(audioFileId)}?ext=${encodeURIComponent(cleanExt)}${tokenParam}${keyParam}`;
}

export function buildSubtitleStreamUrl(subFileId: string): string {
  const auth = getAuth();
  const cfg = getConfig();
  const params = new URLSearchParams();
  if (hasValidToken() && auth.accessToken) params.set('token', auth.accessToken);
  if (cfg.apiKey) params.set('key', cfg.apiKey);
  const qs = params.toString();
  const hasSw = typeof navigator !== 'undefined' && Boolean(navigator.serviceWorker?.controller);
  if (hasSw) {
    return `/drive-sub/${encodeURIComponent(subFileId)}${qs ? `?${qs}` : ''}`;
  }
  return `/api/drive-sub/${encodeURIComponent(subFileId)}${qs ? `?${qs}` : ''}`;
}

/**
 * Downloads subtitle text directly from Google Drive API v3 (works 100% client-side on Cloudflare Pages)
 * with automatic fallback to Service Worker / Edge Function proxy.
 */
export async function fetchDriveSubtitleText(subFileId: string): Promise<string> {
  const auth = getAuth();
  const cfg = getConfig();
  const base = `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(
    subFileId
  )}?alt=media&supportsAllDrives=true&acknowledgeAbuse=true`;

  // 1. Direct browser CORS request with OAuth Bearer token
  if (hasValidToken() && auth.accessToken) {
    try {
      const res = await fetch(base, {
        headers: { Authorization: `Bearer ${auth.accessToken}` },
      });
      if (res.ok) return await res.text();
    } catch (_) {}
  }

  // 2. Direct browser CORS request with Google Drive API key
  if (cfg.apiKey) {
    try {
      const res = await fetch(`${base}&key=${encodeURIComponent(cfg.apiKey)}`);
      if (res.ok) return await res.text();
    } catch (_) {}
  }

  // 3. Fallback to Service Worker / Cloudflare Pages Function / Express proxy
  const proxyRes = await fetch(buildSubtitleStreamUrl(subFileId));
  if (proxyRes.ok) {
    const ct = (proxyRes.headers.get('Content-Type') || '').toLowerCase();
    if (!ct.includes('text/html')) {
      return await proxyRes.text();
    }
  }

  throw new Error('Could not load subtitle file from Google Drive');
}
