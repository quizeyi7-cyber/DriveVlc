import React, { useEffect, useMemo, useState } from 'react';
import {
  Clock,
  Download,
  Folder,
  Headphones,
  Play,
  RefreshCw,
  Search,
  Settings,
  Subtitles,
  X,
} from 'lucide-react';
import {
  ExternalVlcModal,
  HistoryModal,
  InstallModal,
  SettingsModal,
} from './components/AppModals';
import { VlcCinemaPlayer } from './components/VlcCinemaPlayer';
import {
  requestGoogleDriveToken,
  scanGoogleDriveLibrary,
} from './utils/driveApi';
import {
  AppConfig,
  AuthState,
  EpisodeItem,
  formatBytes,
  formatTime,
  getAuth,
  getConfig,
  getDemoShowcaseLibrary,
  getHistoryMap,
  hasValidToken,
  migratePreviousStorage,
  safeRemoveItem,
  sanitizeStoredLibrary,
  saveConfig,
  saveHistoryMap,
  setAuthData,
  ShowLibrary,
  STORE,
  syncCredsToSW,
  ThumbDB,
  timeAgo,
  WatchHistoryEntry,
} from './utils/storage';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

export default function App() {
  // Run storage migration once on boot
  useEffect(() => {
    migratePreviousStorage();
  }, []);

  const [config, setConfig] = useState<AppConfig>(() => {
    migratePreviousStorage();
    return getConfig();
  });
  const [auth, setAuth] = useState<AuthState>(() => getAuth());
  const [libraryData, setLibraryData] = useState<ShowLibrary[]>(() => {
    try {
      const cached = localStorage.getItem(STORE.lib);
      if (cached) {
        return sanitizeStoredLibrary(JSON.parse(cached));
      }
    } catch (_) {}
    return [];
  });
  const [historyMap, setHistoryMap] = useState<Record<string, WatchHistoryEntry>>(() =>
    getHistoryMap()
  );

  // Navigation & filter states
  const [activeShowIdx, setActiveShowIdx] = useState(0);
  const [groupMode, setGroupMode] = useState<'season' | 'folder'>('season');
  const [statusFilter, setStatusFilter] = useState<'all' | 'unwatched' | 'progress' | 'watched'>('all');
  const [activeGroupKey, setActiveGroupKey] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [visibleLimit, setVisibleLimit] = useState(60);

  // Active playback & sync status
  const [currentEpisode, setCurrentEpisode] = useState<EpisodeItem | null>(null);
  const [syncStatus, setSyncStatus] = useState('Ready');
  const [isSyncing, setIsSyncing] = useState(false);
  const [toastMsg, setToastMsg] = useState('');

  // Modals
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [vlcModalOpen, setVlcModalOpen] = useState(false);
  const [installModalOpen, setInstallModalOpen] = useState(false);

  // PWA install prompt
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [showInstallBanner, setShowInstallBanner] = useState(() => {
    if (typeof window === 'undefined') return false;
    try {
      const isStandalone =
        Boolean(window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) ||
        (window.navigator as unknown as { standalone?: boolean }).standalone === true;
      const hidden = typeof sessionStorage !== 'undefined' && Boolean(sessionStorage.getItem('hide_install_banner'));
      return !isStandalone && !hidden;
    } catch (_) {
      return false;
    }
  });

  // Cached thumbnails for Continue Watching rail & Episode cards
  const [thumbCache, setThumbCache] = useState<Record<string, string>>({});

  function showToast(msg: string) {
    setToastMsg(msg);
  }

  useEffect(() => {
    if (!toastMsg) return;
    const t = window.setTimeout(() => setToastMsg(''), 2800);
    return () => window.clearTimeout(t);
  }, [toastMsg]);

  // Register Service Worker & sync credentials
  useEffect(() => {
    if ('caches' in window) {
      caches
        .keys()
        .then((keys) => {
          keys.forEach((k) => {
            if (k !== 'drivevlc-auth-store-v5') {
              caches.delete(k).catch(() => {});
            }
          });
        })
        .catch(() => {});
    }

    let onControllerChange: (() => void) | null = null;
    if ('serviceWorker' in navigator && window.location.protocol.startsWith('http')) {
      navigator.serviceWorker
        .register('./sw.js')
        .then((reg) => {
          try {
            reg.update();
            if (reg.waiting) {
              reg.waiting.postMessage({ type: 'SKIP_WAITING' });
            }
          } catch (_) {}
          return navigator.serviceWorker.ready;
        })
        .then(() => {
          syncCredsToSW();
        })
        .catch(() => {});

      onControllerChange = () => {
        syncCredsToSW();
      };
      navigator.serviceWorker.addEventListener('controllerchange', onControllerChange);
    }

    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };
    const onInstalled = () => {
      setShowInstallBanner(false);
      showToast('DriveVLC installed to Home Screen');
    };
    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    window.addEventListener('appinstalled', onInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', onBeforeInstall);
      window.removeEventListener('appinstalled', onInstalled);
      if (onControllerChange && 'serviceWorker' in navigator) {
        navigator.serviceWorker.removeEventListener('controllerchange', onControllerChange);
      }
    };
  }, []);

  // Load initial library status
  useEffect(() => {
    const total = libraryData.reduce((acc, s) => acc + s.episodes.length, 0);
    if (total > 0) {
      setSyncStatus(`${total} episodes ready`);
    } else if (!hasValidToken() && !config.apiKey) {
      setSyncStatus('Tap Connect to link Drive');
    } else if (config.rootFolderId) {
      handleSyncDrive(true, config);
    }
  }, []);

  // Refresh thumbnail cache for history items
  useEffect(() => {
    let active = true;
    async function loadHistoryThumbs() {
      const entries = (Object.values(historyMap) as WatchHistoryEntry[])
        .sort((a, b) => b.updatedAt - a.updatedAt)
        .slice(0, 14);
      const next: Record<string, string> = {};
      for (const item of entries) {
        const snap =
          (await ThumbDB.get(`stop_${item.id}`)) ||
          (await ThumbDB.get(`seed_${item.id}`)) ||
          item.thumb ||
          '';
        if (snap) next[item.id] = snap;
      }
      if (active) setThumbCache((prev) => ({ ...prev, ...next }));
    }
    loadHistoryThumbs();
    return () => {
      active = false;
    };
  }, [historyMap]);

  const totalEpisodesCount = useMemo(
    () => libraryData.reduce((acc, s) => acc + s.episodes.length, 0),
    [libraryData]
  );

  function findEpisodeById(epId: string): EpisodeItem | null {
    for (const s of libraryData) {
      const found = s.episodes.find((e) => e.id === epId);
      if (found) return found;
    }
    return null;
  }

  const continueWatchingList = useMemo(() => {
    return (Object.values(historyMap) as WatchHistoryEntry[])
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .slice(0, 12);
  }, [historyMap]);

  const resumeCandidate = useMemo(() => {
    if (!continueWatchingList.length) return null;
    const latest = continueWatchingList[0];
    const ep = findEpisodeById(latest.id);
    if (!ep) return null;
    return { ep, posSec: latest.positionSec || 0 };
  }, [continueWatchingList, libraryData]);

  // Active show & groups
  const activeShow = libraryData[activeShowIdx] || libraryData[0] || null;

  const groupedList = useMemo(() => {
    if (!activeShow) return [];
    const map = new Map<string, { key: string; label: string; items: EpisodeItem[] }>();
    for (const ep of activeShow.episodes) {
      const key = groupMode === 'season' ? ep.seasonKey : ep.folderName;
      const label = groupMode === 'season' ? ep.seasonLabel : `Folder ${ep.folderName}`;
      if (!map.has(key)) map.set(key, { key, label, items: [] });
      map.get(key)!.items.push(ep);
    }
    const arr = Array.from(map.values());
    if (groupMode === 'folder') {
      arr.sort((a, b) => a.key.localeCompare(b.key, undefined, { numeric: true }));
    }
    return arr;
  }, [activeShow, groupMode]);

  useEffect(() => {
    if (!groupedList.length) {
      setActiveGroupKey('');
      return;
    }
    if (!activeGroupKey || !groupedList.some((g) => g.key === activeGroupKey)) {
      setActiveGroupKey(groupedList[0].key);
    }
  }, [groupedList, activeGroupKey]);

  const filteredEpisodes = useMemo(() => {
    if (!activeShow) return [];
    const q = searchQuery.trim().toLowerCase();
    return activeShow.episodes.filter((ep) => {
      const key = groupMode === 'season' ? ep.seasonKey : ep.folderName;
      if (!q && key !== activeGroupKey) return false;
      const h = historyMap[ep.id];
      if (statusFilter === 'watched' && !h?.watched) return false;
      if (statusFilter === 'unwatched' && (h?.watched || (h?.positionSec || 0) > 5)) return false;
      if (statusFilter === 'progress' && (h?.watched || !((h?.positionSec || 0) > 5))) return false;
      if (q) {
        return (
          ep.rawName.toLowerCase().includes(q) ||
          ep.displayTitle.toLowerCase().includes(q) ||
          ep.seasonLabel.toLowerCase().includes(q) ||
          ep.folderName.toLowerCase().includes(q) ||
          (ep.ext || '').toLowerCase().includes(q) ||
          (ep.qualityBadge || '').toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [activeShow, groupMode, activeGroupKey, statusFilter, searchQuery, historyMap]);

  // Current episode siblings for Prev / Next
  const { hasPrev, hasNext, prevEp, nextEp } = useMemo(() => {
    if (!currentEpisode) return { hasPrev: false, hasNext: false, prevEp: null, nextEp: null };
    const show = libraryData.find((s) => s.id === currentEpisode.showId);
    if (!show) return { hasPrev: false, hasNext: false, prevEp: null, nextEp: null };
    const idx = show.episodes.findIndex((e) => e.id === currentEpisode.id);
    return {
      hasPrev: idx > 0,
      hasNext: idx >= 0 && idx < show.episodes.length - 1,
      prevEp: idx > 0 ? show.episodes[idx - 1] : null,
      nextEp: idx >= 0 && idx < show.episodes.length - 1 ? show.episodes[idx + 1] : null,
    };
  }, [currentEpisode, libraryData]);

  function handleSelectEpisode(ep: EpisodeItem) {
    // Sync active show and season tab to the chosen episode
    const sIdx = libraryData.findIndex((s) => s.id === ep.showId);
    if (sIdx !== -1 && sIdx !== activeShowIdx) {
      setActiveShowIdx(sIdx);
    }
    const targetGroup = groupMode === 'season' ? ep.seasonKey : ep.folderName;
    if (targetGroup !== activeGroupKey) {
      setActiveGroupKey(targetGroup);
    }
    setCurrentEpisode(ep);
  }

  function handleSaveProgress(
    ep: EpisodeItem,
    opts: {
      watched?: boolean;
      positionSec?: number;
      snapshotDataUrl?: string;
      refreshRail?: boolean;
    }
  ) {
    if (opts.snapshotDataUrl) {
      ThumbDB.set(`stop_${ep.id}`, opts.snapshotDataUrl);
      setThumbCache((prev) => ({ ...prev, [ep.id]: opts.snapshotDataUrl! }));
    }

    setHistoryMap((prev) => {
      const existing = prev[ep.id] || { positionSec: 0, watched: false, durationSec: 0 };
      const finalPos =
        opts.positionSec !== undefined && isFinite(opts.positionSec)
          ? Math.max(0, opts.positionSec)
          : existing.positionSec || 0;
      const durSec = ep.durationMs ? ep.durationMs / 1000 : existing.durationSec || 0;
      const autoDone = durSec > 0 && finalPos >= durSec * 0.92;

      const updated: Record<string, WatchHistoryEntry> = {
        ...prev,
        [ep.id]: {
          id: ep.id,
          showId: ep.showId,
          showName: ep.showName,
          seasonKey: ep.seasonKey,
          seasonLabel: ep.seasonLabel,
          displayTitle: ep.displayTitle,
          rawName: ep.rawName,
          thumb: ep.thumb || existing.thumb || '',
          durationSec: durSec,
          watched: opts.watched !== undefined ? opts.watched : existing.watched || autoDone,
          positionSec: finalPos,
          updatedAt: Date.now(),
        },
      };
      saveHistoryMap(updated);
      return updated;
    });
  }

  async function handleGoogleSignIn(clientId: string) {
    try {
      await requestGoogleDriveToken('consent', false, clientId);
      setAuth(getAuth());
      setConfig(getConfig());
      showToast('Google Drive access active');
    } catch (err: unknown) {
      showToast(err instanceof Error ? err.message : 'Google Sign-In failed');
    }
  }

  async function handleGoogleSignOut() {
    const a = getAuth();
    if (a.accessToken && window.google?.accounts?.oauth2) {
      try {
        window.google.accounts.oauth2.revoke(a.accessToken, () => {});
      } catch (_) {}
    }
    safeRemoveItem(STORE.auth);
    await syncCredsToSW();
    setAuth({});
    showToast('Signed out of Google Drive');
  }

  async function handleSyncDrive(force = true, customCfg?: AppConfig) {
    const activeCfg = customCfg || config;
    if (!hasValidToken() && !activeCfg.apiKey) {
      setSyncStatus('Tap Connect to link Drive');
      if (force) setSettingsOpen(true);
      return;
    }
    if (!activeCfg.rootFolderId) {
      setSyncStatus('Select a Drive folder');
      if (force) setSettingsOpen(true);
      return;
    }

    setIsSyncing(true);
    try {
      const shows = await scanGoogleDriveLibrary(activeCfg.rootFolderId, (msg) => {
        setSyncStatus(msg);
      });
      setLibraryData(shows);
      try {
        localStorage.setItem(STORE.lib, JSON.stringify(shows));
      } catch (_) {}

      const total = shows.reduce((sum, s) => sum + s.episodes.length, 0);
      const subCount = shows.reduce(
        (sum, s) => sum + s.episodes.filter((e) => (e.subtitles?.length || 0) > 0).length,
        0
      );
      setSyncStatus(
        total
          ? `${total} episodes synced${subCount ? ` · ${subCount} with Subtitles` : ''}`
          : '0 episodes found'
      );
      showToast(
        total
          ? `Synced ${total} episodes${subCount ? ` (${subCount} with Drive subtitles)` : ''}`
          : '0 videos found — check folder link or permissions'
      );
      setActiveShowIdx(0);
      setActiveGroupKey('');
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Drive sync failed';
      setSyncStatus(msg);
      showToast(msg);
    } finally {
      setIsSyncing(false);
    }
  }

  function handleLoadDemoLibrary() {
    const demo = getDemoShowcaseLibrary();
    setLibraryData(demo);
    setActiveShowIdx(0);
    setActiveGroupKey('S01');
    setSyncStatus('2 demo multi-track episodes ready');
    setCurrentEpisode(demo[0].episodes[0]);
    showToast('Loaded Multi-Track Audio & Subtitles Demo Stream');
  }

  const loggedIn = hasValidToken();
  const isConnected = loggedIn || Boolean(config.apiKey);
  const needsReauth = !loggedIn && !config.apiKey && Boolean(config.clientId && auth.userEmail);

  return (
    <div className="min-h-dvh pb-14 bg-[radial-gradient(circle_at_86%_-4%,#17233d_0%,#06080e_48%)] text-[#f8fafc]">
      {/* Sticky Top Header */}
      <header className="sticky top-0 z-40 flex items-center justify-between gap-2 px-3 py-2 bg-[#06080e]/92 backdrop-blur-md border-b border-white/10">
        <div className="flex items-center gap-2.5 min-w-0 flex-1">
          <div
            className="w-9 h-9 rounded-xl shrink-0 bg-gradient-to-br from-[#1d263b] to-[#0d121d] border border-[#ff7a00]/45 flex items-center justify-center shadow-md shadow-[#ff7a00]/25"
            aria-hidden="true"
          >
            <svg width="22" height="22" viewBox="0 0 64 64" fill="none">
              <path
                d="M16 45H48L52.5 52.5C53.2 53.8 52.2 55 50.8 55H13.2C11.8 55 10.8 53.8 11.5 52.5L16 45Z"
                fill="#D84315"
              />
              <path
                d="M29.8 9.5C30.8 7.8 33.2 7.8 34.2 9.5L45.5 46.5C36.8 48.6 27.2 48.6 18.5 46.5L29.8 9.5Z"
                fill="#FF7A00"
              />
              <path
                d="M26.8 19.5C30.2 20.4 33.8 20.4 37.2 19.5L39.4 26.8C34.5 27.9 29.5 27.9 24.6 26.8L26.8 19.5Z"
                fill="#F8FAFC"
              />
              <path
                d="M22.5 33.2C28.8 34.6 35.2 34.6 41.5 33.2L43.7 40.5C36 42.1 28 42.1 20.3 40.5L22.5 33.2Z"
                fill="#F8FAFC"
              />
            </svg>
          </div>
          <div className="min-w-0">
            <div className="font-extrabold text-[15px] tracking-tight leading-tight truncate text-white">
              DriveVLC
            </div>
            <div className="text-[11px] text-slate-400 font-medium truncate">{syncStatus}</div>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => setSettingsOpen(true)}
            className={`min-h-[38px] px-3 rounded-xl border text-xs font-semibold flex items-center gap-1.5 transition-colors ${
              isConnected
                ? 'bg-emerald-500/15 border-emerald-500/45 text-emerald-300'
                : 'bg-[#141c2c] hover:bg-[#1c263b] border-white/10 text-white'
            }`}
            title="Google Drive Account"
          >
            <span
              className={`w-2 h-2 rounded-full ${
                isConnected ? 'bg-emerald-400 shadow-xs shadow-emerald-400' : 'bg-[#ff7a00]'
              }`}
            />
            <span>
              {loggedIn
                ? auth.userEmail
                  ? auth.userEmail.split('@')[0].slice(0, 10)
                  : 'Linked'
                : config.apiKey
                ? 'API Key'
                : 'Connect'}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setHistoryOpen(true)}
            className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-[#141c2c] hover:bg-[#1c263b] border border-white/10 flex items-center justify-center text-slate-200"
            title="Watch History"
            aria-label="Watch History"
          >
            <Clock className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={() => handleSyncDrive(true)}
            className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-[#141c2c] hover:bg-[#1c263b] border border-white/10 flex items-center justify-center text-slate-200"
            title="Sync Google Drive"
            aria-label="Sync Google Drive"
          >
            <RefreshCw className={`w-4 h-4 ${isSyncing ? 'animate-spin text-[#ff7a00]' : ''}`} />
          </button>

          <button
            type="button"
            onClick={() => setSettingsOpen(true)}
            className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-[#141c2c] hover:bg-[#1c263b] border border-white/10 flex items-center justify-center text-slate-200"
            title="Settings"
            aria-label="Settings"
          >
            <Settings className="w-4 h-4" />
          </button>
        </div>
      </header>

      <main className="max-w-[1140px] mx-auto px-3 pt-2.5">
        {/* Dismissible PWA Install Banner */}
        {showInstallBanner && (
          <section className="flex items-center justify-between gap-2.5 rounded-2xl px-3.5 py-2.5 mb-2.5 bg-gradient-to-r from-sky-500/15 to-[#111827] border border-sky-400/35">
            <div className="min-w-0 flex-1">
              <div className="text-xs font-bold text-white">Install DriveVLC Cinema App</div>
              <div className="text-[11px] text-slate-400">
                Add to Home Screen for standalone fullscreen cinema playback
              </div>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={async () => {
                  if (deferredPrompt) {
                    await deferredPrompt.prompt();
                    await deferredPrompt.userChoice;
                    setDeferredPrompt(null);
                    setShowInstallBanner(false);
                  } else {
                    setInstallModalOpen(true);
                  }
                }}
                className="min-h-[34px] px-3 rounded-xl bg-gradient-to-r from-[#ff961f] to-[#e65100] text-white font-bold text-xs flex items-center gap-1.5"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Install</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  try {
                    sessionStorage.setItem('hide_install_banner', '1');
                  } catch (_) {}
                  setShowInstallBanner(false);
                }}
                className="w-8 h-8 rounded-xl bg-white/5 hover:bg-white/10 flex items-center justify-center text-slate-300"
                aria-label="Dismiss install banner"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </section>
        )}

        {/* 1-Tap Session Refresh Banner */}
        {needsReauth && (
          <section className="flex items-center justify-between gap-2.5 rounded-2xl px-3.5 py-2.5 mb-2.5 bg-gradient-to-r from-[#ff7a00]/20 to-[#151b2a] border border-[#ff7a00]/50">
            <div className="min-w-0 flex-1">
              <div className="text-xs font-bold text-[#ffa040]">Google Drive Session Expired</div>
              <div className="text-[11px] text-slate-400">
                Tap once to refresh access and resume streaming private videos
              </div>
            </div>
            <button
              type="button"
              onClick={async () => {
                try {
                  await requestGoogleDriveToken('', false);
                  setAuth(getAuth());
                  showToast('Drive session restored');
                } catch (_) {
                  handleGoogleSignIn(config.clientId);
                }
              }}
              className="min-h-[34px] px-3 rounded-xl bg-gradient-to-r from-[#ff961f] to-[#e65100] text-white font-bold text-xs shrink-0"
            >
              Resume Access
            </button>
          </section>
        )}

        {/* UNIVERSAL VLC + CLOUD HD CINEMA PLAYER */}
        <VlcCinemaPlayer
          currentEpisode={currentEpisode}
          hasPrev={hasPrev}
          hasNext={hasNext}
          isWatched={Boolean(currentEpisode && historyMap[currentEpisode.id]?.watched)}
          savedHistory={currentEpisode ? historyMap[currentEpisode.id] : undefined}
          onPlayPrev={() => {
            if (prevEp) handleSelectEpisode(prevEp);
          }}
          onPlayNext={() => {
            if (nextEp) handleSelectEpisode(nextEp);
          }}
          onDoneAndNext={() => {
            if (!currentEpisode) return;
            handleSaveProgress(currentEpisode, { watched: true, positionSec: 0, refreshRail: true });
            if (nextEp) handleSelectEpisode(nextEp);
          }}
          onToggleWatched={() => {
            if (!currentEpisode) return;
            const cur = Boolean(historyMap[currentEpisode.id]?.watched);
            handleSaveProgress(currentEpisode, { watched: !cur });
          }}
          onSaveProgress={handleSaveProgress}
          onOpenConnectModal={() => setSettingsOpen(true)}
          onOpenExternalVlcModal={() => setVlcModalOpen(true)}
          onPlayFirstOrResume={() => {
            if (resumeCandidate) {
              handleSelectEpisode(resumeCandidate.ep);
            } else if (libraryData[0]?.episodes[0]) {
              handleSelectEpisode(libraryData[0].episodes[0]);
            }
          }}
          totalEpisodesCount={totalEpisodesCount}
          resumeCandidate={resumeCandidate}
          showToast={showToast}
        />

        {/* YOUTUBE-STYLE CONTINUE WATCHING & HISTORY RAIL */}
        {continueWatchingList.length > 0 && (
          <section className="mb-3.5">
            <div className="flex items-center justify-between mb-2 px-0.5">
              <div className="text-sm font-extrabold flex items-center gap-1.5 text-white">
                <Clock className="w-4 h-4 text-[#ff7a00]" />
                <span>Continue Watching &amp; History</span>
              </div>
              <button
                type="button"
                onClick={() => setHistoryOpen(true)}
                className="min-h-[32px] px-2.5 rounded-xl bg-[#141c2c] hover:bg-[#1c263b] border border-white/10 text-xs font-semibold text-slate-200"
              >
                View All
              </button>
            </div>

            <div className="flex gap-2.5 overflow-x-auto no-scrollbar pb-1">
              {continueWatchingList.map((item) => {
                const thumb = thumbCache[item.id] || item.thumb;
                const pct = item.watched
                  ? 100
                  : item.durationSec > 0
                  ? Math.min(96, Math.round((item.positionSec / item.durationSec) * 100))
                  : 10;
                const timeLabel = item.watched
                  ? 'Watched'
                  : item.positionSec >= 1
                  ? `Resume ${formatTime(item.positionSec)}`
                  : 'Started';

                return (
                  <article
                    key={item.id}
                    onClick={() => {
                      const ep = findEpisodeById(item.id);
                      if (ep) handleSelectEpisode(ep);
                      else showToast('Episode not in current Drive folder');
                    }}
                    className="flex-[0_0_212px] bg-[#0d121d] border border-white/10 hover:border-[#ff7a00]/50 rounded-xl overflow-hidden cursor-pointer active:scale-[0.98] transition-all"
                  >
                    <div className="relative w-full aspect-video bg-[#0a0f1c] overflow-hidden">
                      {thumb ? (
                        <img
                          src={thumb}
                          alt=""
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <div className="w-full h-full flex items-center justify-center text-[#ff7a00]/40">
                          <Play className="w-6 h-6" />
                        </div>
                      )}
                      <span className="absolute bottom-1.5 right-1.5 bg-[#06080e]/90 text-white font-mono text-[10px] font-extrabold px-1.5 py-0.5 rounded">
                        {timeLabel}
                      </span>
                      <div className="absolute inset-x-0 bottom-0 h-1 bg-white/25">
                        <div className="h-full bg-[#ff3b30]" style={{ width: `${pct}%` }} />
                      </div>
                    </div>
                    <div className="p-2">
                      <div className="text-xs font-bold text-white truncate">
                        {item.seasonKey} · {item.displayTitle}
                      </div>
                      <div className="text-[11px] text-slate-400 mt-0.5 truncate">
                        {item.showName} · {timeAgo(item.updatedAt)}
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          </section>
        )}

        {/* SHOW, SEARCH & SEASON EXPLORER */}
        <section className="space-y-2.5 mb-3">
          {/* Show Tabs */}
          {libraryData.length > 0 && (
            <div className="flex gap-2 overflow-x-auto no-scrollbar">
              {libraryData.map((s, idx) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => {
                    setActiveShowIdx(idx);
                    setActiveGroupKey('');
                  }}
                  className={`min-h-[38px] px-3.5 rounded-xl text-xs font-bold whitespace-nowrap flex items-center gap-1.5 transition-all ${
                    idx === activeShowIdx
                      ? 'bg-gradient-to-r from-[#ff9100] to-[#ff6200] text-white shadow-md shadow-[#ff7a00]/25'
                      : 'bg-[#0d121d] border border-white/10 text-slate-400 hover:text-white'
                  }`}
                >
                  <span>{s.name}</span>
                  <span className="opacity-80 font-semibold">({s.episodes.length})</span>
                </button>
              ))}
            </div>
          )}

          {/* Search & Group Mode Bar */}
          <div className="flex flex-wrap gap-2">
            <div className="relative flex-1 min-w-[180px]">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setVisibleLimit(60);
                }}
                placeholder="Search episode (e.g. EP08, S02, mkv, Dual Audio)..."
                className="w-full min-h-[38px] pl-9 pr-8 rounded-xl bg-[#0d121d] border border-white/10 text-xs text-white focus:border-[#ff7a00] focus:outline-none"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="absolute right-1.5 top-1/2 -translate-y-1/2 w-7 h-7 rounded-lg bg-[#141c2c] text-slate-400 hover:text-white flex items-center justify-center"
                  aria-label="Clear search"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            <button
              type="button"
              onClick={() => {
                setGroupMode((prev) => (prev === 'season' ? 'folder' : 'season'));
                setActiveGroupKey('');
              }}
              className="min-h-[38px] px-3 rounded-xl bg-[#141c2c] hover:bg-[#1c263b] border border-white/10 text-xs font-semibold text-white flex items-center gap-1.5 whitespace-nowrap"
            >
              <Folder className="w-3.5 h-3.5 text-[#ff7a00]" />
              <span>{groupMode === 'season' ? 'By Season' : 'By Folder'}</span>
            </button>
          </div>

          {/* Status Filter Chips */}
          <div className="flex gap-1.5 overflow-x-auto no-scrollbar">
            {(
              [
                { id: 'all', label: 'All' },
                { id: 'unwatched', label: 'Unwatched' },
                { id: 'progress', label: 'In Progress' },
                { id: 'watched', label: 'Watched' },
              ] as const
            ).map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => {
                  setStatusFilter(f.id);
                  setVisibleLimit(60);
                }}
                className={`min-h-[32px] px-3 rounded-full text-xs font-semibold whitespace-nowrap border transition-colors ${
                  statusFilter === f.id
                    ? 'bg-[#ff7a00]/15 border-[#ff7a00]/60 text-[#ffa040]'
                    : 'bg-[#0d121d] border-white/10 text-slate-400 hover:text-white'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>

          {/* Season / Folder Strip */}
          {groupedList.length > 0 && (
            <div className="flex gap-1.5 overflow-x-auto no-scrollbar">
              {groupedList.map((g) => {
                const watchedCount = g.items.filter((e) => historyMap[e.id]?.watched).length;
                const active = g.key === activeGroupKey;
                return (
                  <button
                    key={g.key}
                    type="button"
                    onClick={() => {
                      setActiveGroupKey(g.key);
                      setVisibleLimit(60);
                    }}
                    className={`min-h-[35px] px-3 rounded-xl text-xs font-semibold whitespace-nowrap border transition-colors shrink-0 ${
                      active
                        ? 'bg-sky-500/15 border-sky-400 text-sky-300'
                        : 'bg-[#0d121d] border-white/10 text-slate-400 hover:text-white'
                    }`}
                  >
                    {g.label} ({watchedCount}/{g.items.length})
                  </button>
                );
              })}
            </div>
          )}
        </section>

        {/* EPISODE CARDS GRID */}
        <section className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2.5">
          {filteredEpisodes.length === 0 ? (
            <div className="col-span-full text-center py-8 px-4 bg-[#0d121d] border border-white/10 rounded-2xl text-slate-400 text-xs space-y-3">
              <p>
                {libraryData.length === 0
                  ? 'No Google Drive folder synced yet. Connect your Drive folder or load the Multi-Track Demo Stream.'
                  : 'No matching episodes in this view.'}
              </p>
              {libraryData.length === 0 && (
                <div className="flex flex-wrap items-center justify-center gap-2">
                  <button
                    type="button"
                    onClick={() => setSettingsOpen(true)}
                    className="px-3.5 py-2 rounded-xl bg-[#ff7a00] text-white font-bold text-xs"
                  >
                    Connect Google Drive
                  </button>
                  <button
                    type="button"
                    onClick={handleLoadDemoLibrary}
                    className="px-3.5 py-2 rounded-xl bg-[#141c2c] border border-white/15 text-slate-200 font-semibold text-xs"
                  >
                    Try Multi-Audio &amp; Subtitles Demo
                  </button>
                </div>
              )}
            </div>
          ) : (
            filteredEpisodes.slice(0, visibleLimit).map((ep) => {
              const h = historyMap[ep.id];
              const isPlaying = currentEpisode?.id === ep.id;
              const durSec = ep.durationMs ? ep.durationMs / 1000 : h?.durationSec || 0;
              let pct = 0;
              if (h?.watched) pct = 100;
              else if (h?.positionSec && durSec) {
                pct = Math.min(96, Math.round((h.positionSec / durSec) * 100));
              }

              const thumbUrl = thumbCache[ep.id] || ep.thumb;
              const subCount = ep.subtitles?.length || 0;
              const audCount = ep.externalAudios?.length || 0;

              return (
                <article
                  key={ep.id}
                  onClick={() => handleSelectEpisode(ep)}
                  className={`bg-[#0d121d] border rounded-2xl overflow-hidden cursor-pointer flex flex-col active:scale-[0.985] transition-all ${
                    isPlaying
                      ? 'border-[#ff7a00] ring-1 ring-[#ff7a00]'
                      : 'border-white/10 hover:border-white/25'
                  } ${h?.watched ? 'opacity-85' : ''}`}
                >
                  <div className="relative w-full aspect-video bg-gradient-to-br from-[#161f33] to-[#0a0f1c] overflow-hidden">
                    <div className="absolute inset-0 flex items-center justify-center text-[#ff7a00]/35">
                      <Play className="w-7 h-7 fill-current" />
                    </div>
                    {thumbUrl && (
                      <img
                        src={thumbUrl}
                        alt={ep.displayTitle}
                        loading="lazy"
                        referrerPolicy="no-referrer"
                        className="relative z-1 w-full h-full object-cover"
                        onError={(e) => {
                          (e.currentTarget as HTMLImageElement).style.display = 'none';
                        }}
                      />
                    )}

                    {ep.qualityBadge && (
                      <span className="absolute top-1.5 left-1.5 z-2 text-[10px] font-extrabold px-1.5 py-0.5 rounded bg-[#06080e]/85 text-[#ffa040] border border-[#ff7a00]/35">
                        {ep.qualityBadge}
                      </span>
                    )}

                    <span
                      className={`absolute top-1.5 right-1.5 z-2 text-[10px] font-extrabold px-1.5 py-0.5 rounded ${
                        isPlaying
                          ? 'bg-[#ff7a00] text-white'
                          : h?.watched
                          ? 'bg-emerald-500/90 text-emerald-950'
                          : 'bg-[#06080e]/85 text-sky-400'
                      }`}
                    >
                      {isPlaying ? 'PLAYING' : h?.watched ? 'WATCHED' : ep.ext}
                    </span>

                    {/* Companion Subtitles & External Audio indicator */}
                    {(subCount > 0 || audCount > 0 || ep.hasDualAudioHint) && (
                      <div className="absolute bottom-1.5 left-1.5 z-2 flex items-center gap-1">
                        {subCount > 0 && (
                          <span className="bg-[#06080e]/85 text-emerald-300 text-[9.5px] font-bold px-1.5 py-0.5 rounded flex items-center gap-0.5">
                            <Subtitles className="w-2.5 h-2.5" />
                            <span>CC ({subCount})</span>
                          </span>
                        )}
                        {(audCount > 0 || ep.hasDualAudioHint) && (
                          <span className="bg-[#06080e]/85 text-amber-300 text-[9.5px] font-bold px-1.5 py-0.5 rounded flex items-center gap-0.5">
                            <Headphones className="w-2.5 h-2.5" />
                            <span>Multi</span>
                          </span>
                        )}
                      </div>
                    )}

                    {durSec > 0 && (
                      <span className="absolute bottom-1.5 right-1.5 z-2 font-mono text-[10px] font-bold px-1.5 py-0.5 rounded bg-[#06080e]/85 text-white">
                        {formatTime(durSec)}
                      </span>
                    )}

                    {pct > 0 && (
                      <div className="absolute inset-x-0 bottom-0 z-2 h-1 bg-white/20">
                        <div className="h-full bg-[#ff3b30]" style={{ width: `${pct}%` }} />
                      </div>
                    )}
                  </div>

                  <div className="p-2.5 flex flex-col gap-0.5">
                    <div className="text-xs sm:text-[13px] font-bold text-white leading-tight truncate">
                      {ep.seasonKey} · {ep.displayTitle}
                    </div>
                    <div className="text-[11px] text-slate-400 truncate">{ep.rawName}</div>
                    <div className="flex items-center justify-between text-[10.5px] text-slate-400 mt-1">
                      <span className="truncate">{ep.folderName}</span>
                      <span className="font-mono shrink-0">{formatBytes(ep.size)}</span>
                    </div>
                  </div>
                </article>
              );
            })
          )}
        </section>

        {filteredEpisodes.length > visibleLimit && (
          <div className="text-center mt-4">
            <button
              type="button"
              onClick={() => setVisibleLimit((prev) => prev + 60)}
              className="min-h-[38px] px-4 rounded-xl bg-[#141c2c] hover:bg-[#1c263b] border border-white/10 text-xs font-semibold text-white"
            >
              Load More Episodes ({filteredEpisodes.length - visibleLimit} remaining)
            </button>
          </div>
        )}
      </main>

      {/* Floating Toast Notification */}
      {toastMsg && (
        <div className="fixed bottom-5 left-1/2 -translate-x-1/2 z-50 px-4 py-2 rounded-full bg-[#0d121d]/95 border border-[#ff7a00]/50 text-white text-xs font-bold shadow-2xl max-w-[92vw] text-center">
          {toastMsg}
        </div>
      )}

      {/* MODALS */}
      <SettingsModal
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        config={config}
        auth={auth}
        onGoogleSignIn={handleGoogleSignIn}
        onGoogleSignOut={handleGoogleSignOut}
        onSaveAndScan={async (newCfg) => {
          saveConfig(newCfg);
          setConfig(newCfg);
          await syncCredsToSW();
          setSettingsOpen(false);
          await handleSyncDrive(true, newCfg);
        }}
        onLoadDemoLibrary={handleLoadDemoLibrary}
        showToast={showToast}
      />

      <HistoryModal
        open={historyOpen}
        onClose={() => setHistoryOpen(false)}
        historyMap={historyMap}
        onSelectEpisodeById={(epId) => {
          const ep = findEpisodeById(epId);
          if (ep) handleSelectEpisode(ep);
          else showToast('Episode not found in current library');
        }}
        onDeleteHistoryItem={(epId) => {
          setHistoryMap((prev) => {
            const next = { ...prev };
            delete next[epId];
            saveHistoryMap(next);
            return next;
          });
          ThumbDB.del(`stop_${epId}`);
        }}
        onClearAllHistory={() => {
          safeRemoveItem(STORE.hist);
          setHistoryMap({});
          setHistoryOpen(false);
          showToast('Watch history cleared');
        }}
      />

      <ExternalVlcModal
        open={vlcModalOpen}
        onClose={() => setVlcModalOpen(false)}
        episode={currentEpisode}
        showToast={showToast}
      />

      <InstallModal open={installModalOpen} onClose={() => setInstallModalOpen(false)} />
    </div>
  );
}
