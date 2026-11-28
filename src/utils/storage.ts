import { detectLanguageFromFilename } from './mediaParser';

export interface CompanionSubtitleFile {
  id: string;
  name: string;
  ext: 'srt' | 'vtt' | 'ass' | 'ssa';
  language: string;
  langCode: string;
}

export interface CompanionAudioFile {
  id: string;
  name: string;
  ext: string;
  language: string;
  langCode: string;
}

export interface EpisodeItem {
  id: string;
  showId: string;
  showName: string;
  size?: string | number;
  thumb: string;
  durationMs: number;
  seasonNum: number;
  seasonKey: string;
  seasonLabel: string;
  epNum: number;
  partNum: number;
  archiveOrder: number;
  displayTitle: string;
  rawName: string;
  seedRatio: number;
  ext: string;
  qualityBadge: string;
  hasHevcOrSurroundHint: boolean;
  hasDualAudioHint?: boolean;
  folderName: string;
  directDemoUrl?: string;
  subtitles?: CompanionSubtitleFile[];
  externalAudios?: CompanionAudioFile[];
}

export interface ShowLibrary {
  id: string;
  name: string;
  episodes: EpisodeItem[];
}

export interface WatchHistoryEntry {
  id: string;
  showId: string;
  showName: string;
  seasonKey: string;
  seasonLabel: string;
  displayTitle: string;
  rawName: string;
  thumb: string;
  durationSec: number;
  watched: boolean;
  positionSec: number;
  updatedAt: number;
  preferredAudioLang?: string;
  preferredSubLang?: string;
}

export interface AppConfig {
  clientId: string;
  apiKey: string;
  rootFolderId: string;
}

export interface AuthState {
  accessToken?: string;
  expiresAt?: number;
  userEmail?: string;
}

export const STORE = {
  cfg: 'drivevlc_cfg_v7',
  lib: 'drivevlc_lib_v7',
  hist: 'drivevlc_hist_v7',
  auth: 'drivevlc_auth_v7',
};

export const PREFILLED_CLIENT_ID = '879049815552-6ujanrdhu03os09vncpas22oot0iuvke.apps.googleusercontent.com';

export const VIDEO_EXT_RE = /\.(mp4|mkv|webm|mov|avi|m4v|ts|m2ts|mts|flv|wmv|3gp|ogv|mpg|mpeg|vob|divx|m3u8)$/i;
export const SUBTITLE_EXT_RE = /\.(srt|vtt|ass|ssa)$/i;
export const AUDIO_EXT_RE = /\.(mka|aac|mp3|ac3|eac3|ogg|opus|flac|wav|m4a)$/i;

function safeGetItem(key: string): string | null {
  try {
    return typeof localStorage !== 'undefined' ? localStorage.getItem(key) : null;
  } catch (_) {
    return null;
  }
}

function safeSetItem(key: string, val: string): void {
  try {
    if (typeof localStorage !== 'undefined') localStorage.setItem(key, val);
  } catch (_) {}
}

export function safeRemoveItem(key: string): void {
  try {
    if (typeof localStorage !== 'undefined') localStorage.removeItem(key);
  } catch (_) {}
}

export function sanitizeStoredLibrary(raw: unknown): ShowLibrary[] {
  if (!Array.isArray(raw)) return [];
  const shows: ShowLibrary[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const s = item as Partial<ShowLibrary>;
    if (!Array.isArray(s.episodes)) continue;
    const showId = String(s.id || `show_${shows.length}`);
    const showName = String(s.name || 'Media Library');
    const episodes: EpisodeItem[] = [];
    for (const epRaw of s.episodes) {
      if (!epRaw || typeof epRaw !== 'object') continue;
      const e = epRaw as Partial<EpisodeItem>;
      if (!e.id) continue;
      episodes.push({
        id: String(e.id),
        showId: String(e.showId || showId),
        showName: String(e.showName || showName),
        size: e.size,
        thumb: typeof e.thumb === 'string' ? e.thumb : '',
        durationMs: Number(e.durationMs || 0) || 0,
        seasonNum: Number.isFinite(Number(e.seasonNum)) ? Number(e.seasonNum) : 999,
        seasonKey: String(e.seasonKey || 'Extras'),
        seasonLabel: String(e.seasonLabel || 'Specials & Extras'),
        epNum: Number.isFinite(Number(e.epNum)) ? Number(e.epNum) : 999999,
        partNum: Number(e.partNum || 0) || 0,
        archiveOrder: Number.isFinite(Number(e.archiveOrder)) ? Number(e.archiveOrder) : 999999,
        displayTitle: String(e.displayTitle || e.rawName || 'Episode'),
        rawName: String(e.rawName || e.displayTitle || 'Video'),
        seedRatio: Number(e.seedRatio || 0.3) || 0.3,
        ext: String(e.ext || 'MP4').toUpperCase(),
        qualityBadge: typeof e.qualityBadge === 'string' ? e.qualityBadge : '',
        hasHevcOrSurroundHint: Boolean(e.hasHevcOrSurroundHint),
        hasDualAudioHint: Boolean(e.hasDualAudioHint),
        folderName: String(e.folderName || showName),
        directDemoUrl: typeof e.directDemoUrl === 'string' ? e.directDemoUrl : undefined,
        subtitles: Array.isArray(e.subtitles) ? e.subtitles : undefined,
        externalAudios: Array.isArray(e.externalAudios) ? e.externalAudios : undefined,
      });
    }
    if (episodes.length > 0) {
      shows.push({ id: showId, name: showName, episodes });
    }
  }
  return shows;
}

// Migrate previous storage versions (v4, v5, v6) to v7 automatically
export function migratePreviousStorage(): void {
  const prefixes: Record<keyof typeof STORE, string> = {
    cfg: 'drivevlc_cfg_v',
    lib: 'drivevlc_lib_v',
    hist: 'drivevlc_hist_v',
    auth: 'drivevlc_auth_v',
  };
  for (const [key, prefix] of Object.entries(prefixes) as Array<[keyof typeof STORE, string]>) {
    if (safeGetItem(STORE[key])) continue;
    for (const oldVer of ['6', '5', '4']) {
      const val = safeGetItem(prefix + oldVer);
      if (val) {
        safeSetItem(STORE[key], val);
        break;
      }
    }
  }
  try {
    const cur = JSON.parse(safeGetItem(STORE.cfg) || '{}') || {};
    if (!cur.clientId || !String(cur.clientId).trim()) {
      cur.clientId = PREFILLED_CLIENT_ID;
      safeSetItem(STORE.cfg, JSON.stringify(cur));
    }
  } catch (_) {
    safeSetItem(
      STORE.cfg,
      JSON.stringify({ clientId: PREFILLED_CLIENT_ID, apiKey: '', rootFolderId: '' })
    );
  }
}

export function getConfig(): AppConfig {
  let s: Partial<AppConfig> = {};
  try {
    const parsed = JSON.parse(safeGetItem(STORE.cfg) || '{}');
    if (parsed && typeof parsed === 'object') s = parsed;
  } catch (_) {}
  return {
    clientId: s.clientId && String(s.clientId).trim() ? String(s.clientId).trim() : PREFILLED_CLIENT_ID,
    apiKey: s.apiKey && String(s.apiKey).trim() ? String(s.apiKey).trim() : '',
    rootFolderId: s.rootFolderId && String(s.rootFolderId).trim() ? String(s.rootFolderId).trim() : '',
  };
}

export function saveConfig(cfg: AppConfig): void {
  safeSetItem(STORE.cfg, JSON.stringify(cfg));
}

export function getAuth(): AuthState {
  try {
    const parsed = JSON.parse(safeGetItem(STORE.auth) || '{}');
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch (_) {
    return {};
  }
}

export function hasValidToken(): boolean {
  const a = getAuth();
  return Boolean(a.accessToken && a.expiresAt && a.expiresAt > Date.now() + 15000);
}

export async function syncCredsToSW(): Promise<boolean> {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return false;
  const a = getAuth();
  const c = getConfig();
  const valid = hasValidToken();
  const payload = {
    type: 'SET_CREDS',
    token: valid ? a.accessToken : '',
    expiresAt: valid ? a.expiresAt : 0,
    apiKey: c.apiKey || '',
  };

  return new Promise((resolve) => {
    const sendTo = (worker: ServiceWorker | null | undefined) => {
      if (!worker) return resolve(false);
      const ch = new MessageChannel();
      const t = setTimeout(() => resolve(true), 450);
      ch.port1.onmessage = () => {
        clearTimeout(t);
        resolve(true);
      };
      try {
        worker.postMessage(payload, [ch.port2]);
      } catch (_) {
        clearTimeout(t);
        resolve(false);
      }
    };

    if (navigator.serviceWorker.controller) {
      sendTo(navigator.serviceWorker.controller);
    } else {
      navigator.serviceWorker.ready
        .then((reg) => sendTo(reg.active))
        .catch(() => resolve(false));
    }
  });
}

export async function setAuthData(token: string, expiresInSec = 3500, userEmail: string | null = null): Promise<void> {
  const prev = getAuth();
  const email = userEmail !== null ? userEmail : prev.userEmail || '';
  const expiresAt = token ? Date.now() + expiresInSec * 1000 : 0;
  const data: AuthState = token ? { accessToken: token, expiresAt, userEmail: email } : { userEmail: email };
  safeSetItem(STORE.auth, JSON.stringify(data));
  await syncCredsToSW();
}

export function getHistoryMap(): Record<string, WatchHistoryEntry> {
  try {
    const parsed = JSON.parse(safeGetItem(STORE.hist) || '{}');
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const clean: Record<string, WatchHistoryEntry> = {};
    for (const [k, v] of Object.entries(parsed)) {
      if (!v || typeof v !== 'object') continue;
      const entry = v as Partial<WatchHistoryEntry>;
      clean[k] = {
        id: String(entry.id || k),
        showId: String(entry.showId || ''),
        showName: String(entry.showName || 'Media Library'),
        seasonKey: String(entry.seasonKey || 'Extras'),
        seasonLabel: String(entry.seasonLabel || 'Specials & Extras'),
        displayTitle: String(entry.displayTitle || entry.rawName || 'Episode'),
        rawName: String(entry.rawName || entry.displayTitle || 'Video'),
        thumb: typeof entry.thumb === 'string' ? entry.thumb : '',
        durationSec: Number(entry.durationSec || 0) || 0,
        watched: Boolean(entry.watched),
        positionSec: Number(entry.positionSec || 0) || 0,
        updatedAt: Number(entry.updatedAt || Date.now()) || Date.now(),
        preferredAudioLang: entry.preferredAudioLang,
        preferredSubLang: entry.preferredSubLang,
      };
    }
    return clean;
  } catch (_) {
    return {};
  }
}

export function saveHistoryMap(map: Record<string, WatchHistoryEntry>): void {
  safeSetItem(STORE.hist, JSON.stringify(map));
}

// IndexedDB Thumbnail Store compatible with DriveVLC_MediaDB
export const ThumbDB = (() => {
  let dbPromise: Promise<IDBDatabase | null> | null = null;
  const mem = new Map<string, string>();

  function open(): Promise<IDBDatabase | null> {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise((resolve) => {
      if (typeof window === 'undefined' || !window.indexedDB) return resolve(null);
      const req = indexedDB.open('DriveVLC_MediaDB', 1);
      req.onupgradeneeded = () => {
        if (!req.result.objectStoreNames.contains('thumbs')) {
          req.result.createObjectStore('thumbs');
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    });
    return dbPromise;
  }

  async function get(key: string): Promise<string> {
    if (mem.has(key)) return mem.get(key) || '';
    const db = await open();
    if (!db) return '';
    return new Promise((resolve) => {
      try {
        const req = db.transaction('thumbs', 'readonly').objectStore('thumbs').get(key);
        req.onsuccess = () => {
          const val = (req.result as string) || '';
          if (val) mem.set(key, val);
          resolve(val);
        };
        req.onerror = () => resolve('');
      } catch (_) {
        resolve('');
      }
    });
  }

  async function set(key: string, dataUrl: string): Promise<void> {
    if (!dataUrl) return;
    mem.set(key, dataUrl);
    const db = await open();
    if (!db) return;
    try {
      db.transaction('thumbs', 'readwrite').objectStore('thumbs').put(dataUrl, key);
    } catch (_) {}
  }

  async function del(key: string): Promise<void> {
    mem.delete(key);
    const db = await open();
    if (!db) return;
    try {
      db.transaction('thumbs', 'readwrite').objectStore('thumbs').delete(key);
    } catch (_) {}
  }

  return { get, set, del };
})();

export function extractFolderId(input: string): string {
  const val = (input || '').trim();
  if (!val) return '';
  const folderMatch = val.match(/\/folders\/([a-zA-Z0-9_-]+)/);
  if (folderMatch) return folderMatch[1];
  const fileMatch = val.match(/\/file\/d\/([a-zA-Z0-9_-]+)/);
  if (fileMatch) return fileMatch[1];
  const queryMatch = val.match(/[?&]id=([a-zA-Z0-9_-]+)/);
  if (queryMatch) return queryMatch[1];
  return val.replace(/[/?#].*$/, '');
}

export function formatBytes(bytes?: string | number): string {
  if (!bytes) return '';
  const mb = Number(bytes) / (1024 * 1024);
  if (!isFinite(mb) || mb <= 0) return '';
  return mb >= 1024 ? `${(mb / 1024).toFixed(2)} GB` : `${Math.round(mb)} MB`;
}

export function formatTime(sec: number): string {
  if (!isFinite(sec) || sec < 0) return '0:00';
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = Math.floor(sec % 60);
  return h > 0
    ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
    : `${m}:${String(s).padStart(2, '0')}`;
}

export function timeAgo(ts: number): string {
  const diff = Math.max(1, Math.floor((Date.now() - ts) / 1000));
  if (diff < 60) return 'Just now';
  if (diff < 3600) return `${Math.floor(diff / 60)}m ago`;
  if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`;
  return `${Math.floor(diff / 86400)}d ago`;
}

export function filenameSeedRatio(name: string): number {
  let h = 2166136261;
  for (let i = 0; i < name.length; i++) {
    h ^= name.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return 0.14 + ((h >>> 0) % 701) / 1000;
}

export function upgradeThumbUrl(url?: string): string {
  return url ? url.replace(/=s\d+/, '=s640') : '';
}

export function parseEpisodeMeta(
  filename: string,
  folderName: string,
  videoMeta?: { height?: number; durationMillis?: string | number } | null
) {
  const clean = filename.replace(/\.[^/.]+$/, '');
  const ext = (filename.includes('.') ? filename.split('.').pop() || 'MP4' : 'MP4').toUpperCase();
  const idxMatch = clean.match(/^(\d{1,6})[._\s-]/);
  const archiveOrder = idxMatch ? parseInt(idxMatch[1], 10) : 999999;

  const sMatch =
    clean.match(/(?:^|[_\s.[(-])(?:S|Season\s*)(\d{1,2})(?=[_\s.E)\]-]|$)/i) ||
    clean.match(/(?:^|[_\s.[(-])(\d{1,2})x\d{1,3}(?=[_\s.)\]-]|$)/i) ||
    (folderName || '').match(/(?:^|[_\s.[(-])(?:S|Season\s*)(\d{1,2})(?=[_\s.)\]-]|$)/i);
  const seasonNum = sMatch ? parseInt(sMatch[1], 10) : null;

  let epNum: number | null = null;
  let partNum: number | null = null;
  const epMatch =
    clean.match(/S\d{1,2}[_\s.-]*(?:EP?|Episode)?[_\s.-]*\(?(\d{1,4}(?:\.\d+)?)\)?/i) ||
    clean.match(/\b\d{1,2}x(\d{1,4}(?:\.\d+)?)\b/i) ||
    clean.match(/(?:^|[_\s.[(-])(?:EP|Ep\.?|Episode|E|#)\s*(\d{1,4}(?:\.\d+)?)(?=[_\s.)\]-]|$)/i) ||
    clean.match(/\s-\s*(\d{1,4})(?=[_\s.[\]()-]|$)/);

  if (epMatch) {
    const raw = epMatch[1];
    if (raw.includes('.')) {
      const p = raw.split('.');
      epNum = parseInt(p[0], 10);
      partNum = parseInt(p[1], 10);
    } else {
      epNum = parseInt(raw, 10);
    }
  }

  const height = Number(videoMeta?.height || 0);
  let qualityBadge = '';
  if (height >= 2000 || /\b(2160p|4K|UHD)\b/i.test(clean)) qualityBadge = '4K';
  else if (height >= 1000 || /\b1080p\b/i.test(clean)) qualityBadge = '1080p';
  else if (height >= 700 || /\b720p\b/i.test(clean)) qualityBadge = '720p';
  else if (/\b480p\b/i.test(clean)) qualityBadge = '480p';

  const hasHevcOrSurroundHint = /\b(HEVC|x265|H\.?265|10bit|10-bit|HDR|DV|Dolby|AC-?3|EAC-?3|DDP?5\.1|DTS|TrueHD)\b/i.test(clean);
  const hasDualAudioHint = /\b(Dual[\s._-]*Audio|Multi[\s._-]*Audio|Hindi[\s._+-]*Eng|Hin[\s._+-]*Eng|Jap[\s._+-]*Eng)\b/i.test(clean);

  if (hasHevcOrSurroundHint && !qualityBadge) qualityBadge = 'HEVC';
  else if (/\b(HEVC|x265|H\.?265)\b/i.test(clean) && qualityBadge) qualityBadge += ' · HEVC';

  if (hasDualAudioHint) {
    qualityBadge = qualityBadge ? `${qualityBadge} · Dual Audio` : 'Dual Audio';
  }

  return {
    seasonNum: seasonNum ?? 999,
    seasonKey: seasonNum !== null ? `S${String(seasonNum).padStart(2, '0')}` : 'Extras',
    seasonLabel: seasonNum !== null ? `Season ${String(seasonNum).padStart(2, '0')}` : 'Specials & Extras',
    epNum: epNum ?? archiveOrder,
    partNum: partNum ?? 0,
    archiveOrder,
    displayTitle:
      epNum !== null
        ? `Episode ${String(epNum).padStart(2, '0')}${partNum !== null ? ` · Part ${partNum}` : ''}`
        : clean,
    rawName: clean,
    seedRatio: filenameSeedRatio(filename),
    ext,
    qualityBadge,
    hasHevcOrSurroundHint,
    hasDualAudioHint,
    folderName,
  };
}

/**
 * Matches companion subtitle files (.srt, .vtt, .ass, .ssa) and external audio files
 * in a folder to their corresponding video episodes.
 */
export function attachCompanionFilesToEpisodes(
  episodes: EpisodeItem[],
  subFiles: CompanionSubtitleFile[],
  audioFiles: CompanionAudioFile[]
): void {
  if (!subFiles.length && !audioFiles.length) return;

  for (const ep of episodes) {
    const rawLower = ep.rawName.toLowerCase();
    const epCodeRe =
      ep.epNum < 99999
        ? new RegExp(`(?:s0*${ep.seasonNum}[._\\s-]*e0*${ep.epNum}\\b|\\bep?0*${ep.epNum}\\b)`, 'i')
        : null;

    const matchedSubs = subFiles.filter((sub) => {
      const subStem = sub.name.replace(/\.[^/.]+$/, '').toLowerCase();
      if (subStem.startsWith(rawLower) || rawLower.startsWith(subStem)) return true;
      if (epCodeRe && epCodeRe.test(subStem)) return true;
      if (episodes.length === 1) return true;
      return false;
    });

    const matchedAudios = audioFiles.filter((aud) => {
      const audStem = aud.name.replace(/\.[^/.]+$/, '').toLowerCase();
      if (audStem.startsWith(rawLower) || rawLower.startsWith(audStem)) return true;
      if (epCodeRe && epCodeRe.test(audStem)) return true;
      if (episodes.length === 1) return true;
      return false;
    });

    if (matchedSubs.length) ep.subtitles = matchedSubs;
    if (matchedAudios.length) ep.externalAudios = matchedAudios;
  }
}

export function buildCompanionSub(file: { id: string; name: string }): CompanionSubtitleFile {
  const ext = ((file.name.split('.').pop() || 'srt').toLowerCase()) as 'srt' | 'vtt' | 'ass' | 'ssa';
  const { langCode, language } = detectLanguageFromFilename(file.name);
  return {
    id: file.id,
    name: file.name,
    ext,
    language,
    langCode,
  };
}

export function buildCompanionAudio(file: { id: string; name: string }): CompanionAudioFile {
  const ext = (file.name.split('.').pop() || 'mka').toLowerCase();
  const { langCode, language } = detectLanguageFromFilename(file.name);
  return {
    id: file.id,
    name: file.name,
    ext,
    language,
    langCode,
  };
}

/**
 * Built-in Demo Cinema Stream Showcase (Multi-Track Audio + Subtitles)
 * Allows testing multi-track audio language switching, subtitles, 200% boost, and gestures immediately.
 */
export function getDemoShowcaseLibrary(): ShowLibrary[] {
  return [
    {
      id: 'demo_cinema_showcase',
      name: 'Cinema Showcase (Multi-Audio & Subtitles Demo)',
      episodes: [
        {
          id: 'demo_tears_of_steel_hls',
          showId: 'demo_cinema_showcase',
          showName: 'Cinema Showcase',
          size: 385 * 1024 * 1024,
          thumb: '',
          durationMs: 734000,
          seasonNum: 1,
          seasonKey: 'S01',
          seasonLabel: 'Season 01',
          epNum: 1,
          partNum: 0,
          archiveOrder: 1,
          displayTitle: 'Episode 01 · Multi-Track Audio & CC Demo',
          rawName: 'S01E01.Tears.of.Steel.1080p.Dual.Audio.MultiSub.HLS',
          seedRatio: 0.35,
          ext: 'M3U8',
          qualityBadge: '1080p · Multi-Audio',
          hasHevcOrSurroundHint: false,
          hasDualAudioHint: true,
          folderName: 'Season 01',
          directDemoUrl: 'https://test-streams.mux.dev/x36xhzz/x36xhzz.m3u8',
        },
        {
          id: 'demo_sintel_multilang_hls',
          showId: 'demo_cinema_showcase',
          showName: 'Cinema Showcase',
          size: 420 * 1024 * 1024,
          thumb: '',
          durationMs: 888000,
          seasonNum: 1,
          seasonKey: 'S01',
          seasonLabel: 'Season 01',
          epNum: 2,
          partNum: 0,
          archiveOrder: 2,
          displayTitle: 'Episode 02 · Sintel Surround & Multi-Lang Subtitles',
          rawName: 'S01E02.Sintel.1080p.MultiLanguage.Audio.Tracks.HLS',
          seedRatio: 0.42,
          ext: 'M3U8',
          qualityBadge: '1080p · Multi-Lang',
          hasHevcOrSurroundHint: false,
          hasDualAudioHint: true,
          folderName: 'Season 01',
          directDemoUrl: 'https://bitdash-a.akamaihd.net/content/sintel/hls/playlist.m3u8',
        },
      ],
    },
  ];
}
