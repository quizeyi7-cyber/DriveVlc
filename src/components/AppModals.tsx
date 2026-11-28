import React, { useEffect, useState } from 'react';
import {
  ClipboardPaste,
  Clock,
  Copy,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  Folder,
  FolderUp,
  LogOut,
  Play,
  Search,
  Smartphone,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import {
  buildDirectDriveApiUrl,
  driveFetchChildren,
  DriveFileItem,
  isDriveFolder,
  resolveFolderTargetId,
} from '../utils/driveApi';
import {
  AppConfig,
  AuthState,
  EpisodeItem,
  extractFolderId,
  formatTime,
  hasValidToken,
  PREFILLED_CLIENT_ID,
  ThumbDB,
  timeAgo,
  WatchHistoryEntry,
} from '../utils/storage';

interface SettingsModalProps {
  open: boolean;
  onClose: () => void;
  config: AppConfig;
  auth: AuthState;
  onGoogleSignIn: (clientId: string) => Promise<void>;
  onGoogleSignOut: () => Promise<void>;
  onSaveAndScan: (newConfig: AppConfig) => Promise<void>;
  onLoadDemoLibrary: () => void;
  showToast: (msg: string) => void;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
  open,
  onClose,
  config,
  auth,
  onGoogleSignIn,
  onGoogleSignOut,
  onSaveAndScan,
  onLoadDemoLibrary,
  showToast,
}) => {
  const [clientId, setClientId] = useState(config.clientId || PREFILLED_CLIENT_ID);
  const [folderInput, setFolderInput] = useState(config.rootFolderId || '');
  const [apiKey, setApiKey] = useState(config.apiKey || '');
  const [showKey, setShowKey] = useState(false);

  const [browserStack, setBrowserStack] = useState<Array<{ id: string; title: string }>>([]);
  const [folders, setFolders] = useState<DriveFileItem[]>([]);
  const [loadingFolders, setLoadingFolders] = useState(false);
  const [folderErr, setFolderErr] = useState('');

  const loggedIn = hasValidToken();

  useEffect(() => {
    if (open) {
      setClientId(config.clientId || PREFILLED_CLIENT_ID);
      setFolderInput(config.rootFolderId || '');
      setApiKey(config.apiKey || '');
      if (hasValidToken()) {
        browseFolder('root', 'My Drive', []);
      }
    }
  }, [open, config]);

  async function browseFolder(
    folderId: string,
    folderTitle: string,
    baseStack: Array<{ id: string; title: string }> = browserStack
  ) {
    if (!hasValidToken()) return;
    const nextStack =
      !baseStack.length || baseStack[baseStack.length - 1].id !== folderId
        ? [...baseStack, { id: folderId, title: folderTitle }]
        : baseStack;
    setBrowserStack(nextStack);
    setLoadingFolders(true);
    setFolderErr('');
    try {
      const children = await driveFetchChildren(folderId);
      setFolders(children.filter(isDriveFolder));
    } catch (err: unknown) {
      setFolderErr(err instanceof Error ? err.message : 'Unable to load folders');
    } finally {
      setLoadingFolders(false);
    }
  }

  if (!open) return null;

  const currentBrowse = browserStack[browserStack.length - 1];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-3"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-lg max-h-[90dvh] overflow-y-auto rounded-2xl bg-[#0d121d] border border-white/15 p-4 sm:p-5 shadow-2xl space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="text-base font-bold flex items-center gap-2 text-white">
            <Folder className="w-5 h-5 text-[#ff7a00]" />
            <span>Connect Google Drive</span>
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="w-9 h-9 rounded-xl bg-white/5 hover:bg-white/10 flex items-center justify-center text-slate-300"
            aria-label="Close settings"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Step 1: Google OAuth */}
        <div className="rounded-xl bg-[#141c2c] border border-white/10 p-3.5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-bold text-white">1. Google Account Login</span>
            <span
              className={`text-[11px] font-semibold ${
                loggedIn ? 'text-emerald-400' : apiKey ? 'text-sky-400' : 'text-slate-400'
              }`}
            >
              {loggedIn
                ? auth.userEmail
                  ? `Signed in: ${auth.userEmail}`
                  : 'Drive Access Active'
                : apiKey
                ? 'Using Public API Key'
                : 'Not signed in'}
            </span>
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-slate-400 mb-1">
              Google OAuth Web Client ID
            </label>
            <input
              type="text"
              value={clientId}
              onChange={(e) => setClientId(e.target.value)}
              placeholder="xxxxx.apps.googleusercontent.com"
              className="w-full h-10 px-3 rounded-xl bg-[#090d16] border border-white/10 text-xs text-white focus:border-[#ff7a00] focus:outline-none"
            />
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => onGoogleSignIn(clientId)}
              className="flex-1 min-h-[42px] px-3 rounded-xl bg-white hover:bg-slate-100 text-slate-900 font-bold text-xs flex items-center justify-center gap-2 transition-transform active:scale-[0.98]"
            >
              <svg width="16" height="16" viewBox="0 0 24 24">
                <path
                  fill="#4285F4"
                  d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17z"
                />
                <path
                  fill="#34A853"
                  d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24z"
                />
                <path
                  fill="#FBBC05"
                  d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14z"
                />
                <path
                  fill="#EA4335"
                  d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96z"
                />
              </svg>
              <span>Sign in &amp; Grant Drive Access</span>
            </button>

            {loggedIn && (
              <button
                type="button"
                onClick={onGoogleSignOut}
                className="min-h-[42px] px-3 rounded-xl bg-red-500/15 hover:bg-red-500/25 border border-red-500/30 text-red-300 font-semibold text-xs flex items-center gap-1.5"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>Sign Out</span>
              </button>
            )}
          </div>
        </div>

        {/* Interactive Folder Browser when signed in */}
        {loggedIn && (
          <div className="rounded-xl bg-[#141c2c] border border-white/10 p-3 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-sky-400 truncate">
                {browserStack.map((x) => x.title).join(' / ') || 'My Drive'}
              </span>
              <div className="flex items-center gap-1.5 shrink-0">
                {browserStack.length > 1 && (
                  <button
                    type="button"
                    onClick={() => {
                      const next = browserStack.slice(0, -1);
                      const target = next[next.length - 1];
                      browseFolder(target.id, target.title, next.slice(0, -1));
                    }}
                    className="px-2.5 py-1 rounded-lg bg-[#0d121d] border border-white/10 text-xs font-semibold text-slate-200 flex items-center gap-1"
                  >
                    <FolderUp className="w-3.5 h-3.5" />
                    <span>Up</span>
                  </button>
                )}
                {currentBrowse && currentBrowse.id !== 'root' && (
                  <button
                    type="button"
                    onClick={() => {
                      setFolderInput(currentBrowse.id);
                      showToast(`Selected "${currentBrowse.title}"`);
                    }}
                    className="px-2.5 py-1 rounded-lg bg-[#ff7a00] text-white text-xs font-bold"
                  >
                    Use Folder
                  </button>
                )}
              </div>
            </div>

            <div className="max-h-44 overflow-y-auto space-y-1.5 pr-1">
              {loadingFolders ? (
                <div className="text-xs text-slate-400 py-2">Loading Drive folders...</div>
              ) : folderErr ? (
                <div className="text-xs text-red-400 py-2">{folderErr}</div>
              ) : folders.length === 0 ? (
                <div className="text-xs text-slate-400 py-2">No subfolders in this folder.</div>
              ) : (
                folders.map((f) => {
                  const targetId = resolveFolderTargetId(f);
                  return (
                    <div
                      key={f.id}
                      className="flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg bg-[#0d121d] border border-white/10"
                    >
                      <button
                        type="button"
                        onClick={() => browseFolder(targetId, f.name)}
                        className="flex items-center gap-2 text-xs font-semibold text-slate-200 hover:text-white truncate flex-1 text-left"
                      >
                        <Folder className="w-4 h-4 text-[#ff7a00] shrink-0" />
                        <span className="truncate">{f.name}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setFolderInput(targetId);
                          showToast(`Selected "${f.name}"`);
                        }}
                        className="px-2.5 py-1 rounded-lg bg-[#141c2c] hover:bg-[#ff7a00] text-xs font-semibold text-slate-200 hover:text-white border border-white/10 transition-colors shrink-0"
                      >
                        Select
                      </button>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        )}

        {/* Step 2: Folder / Video Link */}
        <div>
          <label className="block text-xs font-semibold text-slate-300 mb-1.5">
            2. Target Drive Folder Link, Video File Link, or ID
          </label>
          <div className="flex gap-2">
            <input
              type="text"
              value={folderInput}
              onChange={(e) => setFolderInput(e.target.value)}
              placeholder="https://drive.google.com/drive/folders/... or file link"
              className="flex-1 h-10 px-3 rounded-xl bg-[#141c2c] border border-white/10 text-xs text-white focus:border-[#ff7a00] focus:outline-none"
            />
            <button
              type="button"
              onClick={async () => {
                try {
                  const text = await navigator.clipboard.readText();
                  if (text) {
                    setFolderInput(text.trim());
                    showToast('Pasted link from clipboard');
                  }
                } catch (_) {
                  showToast('Paste manually into the input field');
                }
              }}
              className="w-10 h-10 rounded-xl bg-[#141c2c] hover:bg-[#1c263b] border border-white/10 flex items-center justify-center text-slate-200 shrink-0"
              title="Paste Link"
            >
              <ClipboardPaste className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Step 3: Public API Key */}
        <div>
          <label className="block text-xs font-semibold text-slate-300 mb-1.5">
            3. Public API Key (Optional — Never Expires for Public Anyone-with-link Folders)
          </label>
          <div className="flex gap-2">
            <input
              type={showKey ? 'text' : 'password'}
              value={apiKey}
              onChange={(e) => setApiKey(e.target.value)}
              placeholder="AIzaSy... (for public shared Drive folders)"
              autoComplete="off"
              className="flex-1 h-10 px-3 rounded-xl bg-[#141c2c] border border-white/10 text-xs text-white focus:border-[#ff7a00] focus:outline-none"
            />
            <button
              type="button"
              onClick={() => setShowKey(!showKey)}
              className="w-10 h-10 rounded-xl bg-[#141c2c] hover:bg-[#1c263b] border border-white/10 flex items-center justify-center text-slate-200 shrink-0"
              title="Show/Hide Key"
            >
              {showKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
            </button>
          </div>
        </div>

        <div className="pt-1 space-y-2">
          <button
            type="button"
            onClick={() => {
              const rootFolderId = extractFolderId(folderInput);
              if (!rootFolderId) {
                showToast('Select or paste a Google Drive folder or file link');
                return;
              }
              onSaveAndScan({
                clientId: clientId.trim() || PREFILLED_CLIENT_ID,
                apiKey: apiKey.trim(),
                rootFolderId,
              });
            }}
            className="w-full min-h-[44px] rounded-xl bg-gradient-to-r from-[#ff961f] via-[#ff6a00] to-[#e65100] text-white font-bold text-xs shadow-lg shadow-[#ff7a00]/25 hover:brightness-110 transition-all"
          >
            Save &amp; Scan Episodes
          </button>

          <button
            type="button"
            onClick={() => {
              onLoadDemoLibrary();
              onClose();
            }}
            className="w-full min-h-[40px] rounded-xl bg-[#141c2c] hover:bg-[#1c263b] border border-white/10 text-slate-200 font-semibold text-xs flex items-center justify-center gap-2"
          >
            <Sparkles className="w-3.5 h-3.5 text-[#ff7a00]" />
            <span>Load Multi-Track Audio &amp; Subtitles Demo Stream</span>
          </button>
        </div>
      </div>
    </div>
  );
};

interface HistoryModalProps {
  open: boolean;
  onClose: () => void;
  historyMap: Record<string, WatchHistoryEntry>;
  onSelectEpisodeById: (epId: string) => void;
  onDeleteHistoryItem: (epId: string) => void;
  onClearAllHistory: () => void;
}

export const HistoryModal: React.FC<HistoryModalProps> = ({
  open,
  onClose,
  historyMap,
  onSelectEpisodeById,
  onDeleteHistoryItem,
  onClearAllHistory,
}) => {
  const [query, setQuery] = useState('');
  const [resolvedThumbs, setResolvedThumbs] = useState<Record<string, string>>({});

  const entries = (Object.values(historyMap) as WatchHistoryEntry[]).sort((a, b) => b.updatedAt - a.updatedAt);

  useEffect(() => {
    if (!open) return;
    let active = true;
    async function loadThumbs() {
      const map: Record<string, string> = {};
      for (const item of entries) {
        const t =
          (await ThumbDB.get(`stop_${item.id}`)) ||
          (await ThumbDB.get(`seed_${item.id}`)) ||
          item.thumb ||
          '';
        if (t) map[item.id] = t;
      }
      if (active) setResolvedThumbs(map);
    }
    loadThumbs();
    return () => {
      active = false;
    };
  }, [open, historyMap]);

  if (!open) return null;

  const q = query.trim().toLowerCase();
  const filtered = q
    ? entries.filter((x) =>
        `${x.showName} ${x.seasonKey} ${x.displayTitle} ${x.rawName}`.toLowerCase().includes(q)
      )
    : entries;

  const startToday = new Date();
  startToday.setHours(0, 0, 0, 0);
  const startYesterday = new Date(startToday.getTime() - 86400000);

  const groups: Record<'Today' | 'Yesterday' | 'Earlier', WatchHistoryEntry[]> = {
    Today: [],
    Yesterday: [],
    Earlier: [],
  };

  for (const item of filtered) {
    if (item.updatedAt >= startToday.getTime()) groups.Today.push(item);
    else if (item.updatedAt >= startYesterday.getTime()) groups.Yesterday.push(item);
    else groups.Earlier.push(item);
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-3"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-lg max-h-[88dvh] flex flex-col rounded-2xl bg-[#0d121d] border border-white/15 p-4 shadow-2xl">
        <div className="flex items-center justify-between mb-3">
          <h3 className="text-base font-bold flex items-center gap-2 text-white">
            <Clock className="w-5 h-5 text-[#ff7a00]" />
            <span>Watch History</span>
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="w-9 h-9 rounded-xl bg-white/5 hover:bg-white/10 flex items-center justify-center text-slate-300"
            aria-label="Close history"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="relative mb-3">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search watch history..."
            className="w-full h-10 pl-9 pr-3 rounded-xl bg-[#141c2c] border border-white/10 text-xs text-white focus:border-[#ff7a00] focus:outline-none"
          />
        </div>

        <div className="flex-1 overflow-y-auto space-y-3 pr-1">
          {filtered.length === 0 ? (
            <p className="text-xs text-slate-400 py-6 text-center">No watch history found.</p>
          ) : (
            (['Today', 'Yesterday', 'Earlier'] as const).map((groupLabel) => {
              const rows = groups[groupLabel];
              if (!rows.length) return null;
              return (
                <div key={groupLabel} className="space-y-2">
                  <div className="text-[11px] font-extrabold text-[#ffa040] uppercase tracking-wider">
                    {groupLabel}
                  </div>
                  {rows.map((item) => {
                    const thumb = resolvedThumbs[item.id] || item.thumb;
                    const pct = item.watched
                      ? 100
                      : item.durationSec > 0
                      ? Math.min(96, Math.round((item.positionSec / item.durationSec) * 100))
                      : 10;
                    const stopTxt = item.watched
                      ? 'Completed'
                      : `${formatTime(item.positionSec)}${
                          item.durationSec ? ` / ${formatTime(item.durationSec)}` : ''
                        }`;
                    return (
                      <div
                        key={item.id}
                        onClick={() => {
                          onClose();
                          onSelectEpisodeById(item.id);
                        }}
                        className="flex items-start gap-2.5 p-2 rounded-xl bg-[#141c2c] border border-white/10 hover:border-[#ff7a00]/50 cursor-pointer transition-colors"
                      >
                        <div className="relative w-28 sm:w-32 aspect-video rounded-lg overflow-hidden bg-[#090d16] shrink-0">
                          {thumb ? (
                            <img
                              src={thumb}
                              alt=""
                              referrerPolicy="no-referrer"
                              className="w-full h-full object-cover"
                            />
                          ) : (
                            <div className="w-full h-full flex items-center justify-center text-[#ff7a00]/40">
                              <Play className="w-5 h-5" />
                            </div>
                          )}
                          <span className="absolute bottom-1.5 right-1.5 bg-black/90 text-white text-[10px] font-bold px-1.5 py-0.5 rounded font-mono">
                            {stopTxt}
                          </span>
                          <div className="absolute inset-x-0 bottom-0 h-1 bg-white/25">
                            <div className="h-full bg-[#ff3b30]" style={{ width: `${pct}%` }} />
                          </div>
                        </div>

                        <div className="flex-1 min-w-0">
                          <div className="text-xs font-bold text-white truncate">
                            {item.seasonKey} · {item.displayTitle}
                          </div>
                          <div className="text-[11px] text-slate-400 mt-0.5 truncate">{item.showName}</div>
                          <div className="text-[10.5px] text-slate-400 mt-0.5 truncate">
                            {item.rawName} · {timeAgo(item.updatedAt)}
                          </div>
                        </div>

                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onDeleteHistoryItem(item.id);
                          }}
                          className="w-8 h-8 rounded-lg bg-white/5 hover:bg-red-500/20 text-slate-400 hover:text-red-300 flex items-center justify-center shrink-0"
                          title="Remove from history"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    );
                  })}
                </div>
              );
            })
          )}
        </div>

        {entries.length > 0 && (
          <button
            type="button"
            onClick={onClearAllHistory}
            className="w-full min-h-[40px] mt-3 rounded-xl bg-red-500/15 hover:bg-red-500/25 border border-red-500/30 text-red-300 font-bold text-xs"
          >
            Clear All Watch History
          </button>
        )}
      </div>
    </div>
  );
};

interface ExternalVlcModalProps {
  open: boolean;
  onClose: () => void;
  episode: EpisodeItem | null;
  showToast: (msg: string) => void;
}

export const ExternalVlcModal: React.FC<ExternalVlcModalProps> = ({
  open,
  onClose,
  episode,
  showToast,
}) => {
  if (!open || !episode) return null;

  const directUrl = episode.directDemoUrl || buildDirectDriveApiUrl(episode.id);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-3"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-md rounded-2xl bg-[#0d121d] border border-white/15 p-4 sm:p-5 shadow-2xl space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="text-base font-bold flex items-center gap-2 text-white">
            <ExternalLink className="w-5 h-5 text-[#ff7a00]" />
            <span>Open in External VLC</span>
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="w-9 h-9 rounded-xl bg-white/5 hover:bg-white/10 flex items-center justify-center text-slate-300"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <p className="text-xs text-slate-300 leading-relaxed">
          Stream <strong className="text-white">{episode.rawName}.{episode.ext.toLowerCase()}</strong> directly inside the native VLC Media Player app with full multi-track MKV hardware decoding (HEVC 10-bit, Dolby AC-3, E-AC-3, DTS, and embedded ASS/PGS subtitles).
        </p>

        <div className="space-y-2">
          <button
            type="button"
            onClick={() => {
              if (/Android/i.test(navigator.userAgent)) {
                const cleanHostPath = directUrl.replace(/^https?:\/\//, '');
                window.location.href = `intent://${cleanHostPath}#Intent;scheme=https;action=android.intent.action.VIEW;package=org.videolan.vlc;type=video/*;S.title=${encodeURIComponent(
                  episode.rawName
                )};end`;
              } else {
                window.location.href = `vlc://${directUrl}`;
              }
            }}
            className="w-full min-h-[44px] rounded-xl bg-gradient-to-r from-[#ff961f] to-[#e65100] text-white font-bold text-xs flex items-center justify-center gap-2 shadow-lg shadow-[#ff7a00]/25"
          >
            <Smartphone className="w-4 h-4" />
            <span>Launch VLC App (Direct Stream)</span>
          </button>

          {!episode.directDemoUrl && (
            <a
              href={`https://drive.google.com/file/d/${encodeURIComponent(episode.id)}/view`}
              target="_blank"
              rel="noopener noreferrer"
              className="w-full min-h-[42px] rounded-xl bg-[#141c2c] hover:bg-[#1c263b] border border-white/10 text-slate-200 font-semibold text-xs flex items-center justify-center gap-2"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              <span>Open in Google Drive App → Open With VLC</span>
            </a>
          )}

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => {
                const m3u = `#EXTM3U\n#EXTINF:-1,${episode.rawName}\n${directUrl}\n`;
                const a = document.createElement('a');
                a.href = URL.createObjectURL(new Blob([m3u], { type: 'audio/x-mpegurl' }));
                a.download = `${episode.rawName}.m3u`;
                a.click();
                showToast('Saved .M3U playlist — open with VLC');
              }}
              className="min-h-[40px] rounded-xl bg-[#141c2c] hover:bg-[#1c263b] border border-white/10 text-slate-200 font-semibold text-xs flex items-center justify-center gap-1.5"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Download .M3U</span>
            </button>

            <button
              type="button"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(directUrl);
                  showToast('Authenticated Stream URL copied');
                } catch (_) {
                  showToast('Clipboard unavailable');
                }
              }}
              className="min-h-[40px] rounded-xl bg-[#141c2c] hover:bg-[#1c263b] border border-white/10 text-slate-200 font-semibold text-xs flex items-center justify-center gap-1.5"
            >
              <Copy className="w-3.5 h-3.5" />
              <span>Copy Stream URL</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

interface InstallModalProps {
  open: boolean;
  onClose: () => void;
}

export const InstallModal: React.FC<InstallModalProps> = ({ open, onClose }) => {
  if (!open) return null;
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-3"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-md rounded-2xl bg-[#0d121d] border border-white/15 p-4 sm:p-5 shadow-2xl space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-base font-bold text-white">Install DriveVLC App</h3>
          <button
            type="button"
            onClick={onClose}
            className="w-9 h-9 rounded-xl bg-white/5 hover:bg-white/10 flex items-center justify-center text-slate-300"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <ul className="text-xs text-slate-200 space-y-2.5 leading-relaxed list-disc pl-4">
          <li>
            <strong>Android Chrome / Edge:</strong> Tap browser menu (<strong>⋮</strong>) →{' '}
            <strong>Add to Home screen</strong> → <strong>Install</strong>.
          </li>
          <li>
            <strong>iPhone / iPad Safari:</strong> Tap <strong>Share</strong> →{' '}
            <strong>Add to Home Screen</strong>.
          </li>
          <li>
            <strong>Desktop Chrome / Edge:</strong> Click the install icon in the address bar for a standalone cinema window.
          </li>
        </ul>
      </div>
    </div>
  );
};
