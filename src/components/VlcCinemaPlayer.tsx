import React, { useEffect, useRef, useState } from 'react';
import type Hls from 'hls.js';
import type mpegts from 'mpegts.js';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  ExternalLink,
  FastForward,
  Languages,
  Lock,
  Maximize,
  Minimize,
  Monitor,
  Pause,
  PictureInPicture2,
  Play,
  Rewind,
  RotateCw,
  SkipBack,
  SkipForward,
  Subtitles,
  Unlock,
  Volume2,
  VolumeX,
  Zap,
} from 'lucide-react';
import {
  AudioChannelMode,
  AudioEqPreset,
  SubtitleColor,
  SubtitleSize,
  TrackControlSheet,
} from './TrackControlSheet';
import {
  buildEpisodeStreamUrl,
  buildExternalAudioStreamUrl,
  fetchDriveSubtitleText,
  StreamDeliveryMode,
} from '../utils/driveApi';
import {
  AudioTrackInfo,
  getDemoSubtitles,
  parseSubtitleText,
  probeContainerTracks,
  resolveLanguageName,
  SubtitleCue,
  SubtitleTrackInfo,
} from '../utils/mediaParser';
import {
  EpisodeItem,
  formatTime,
  ThumbDB,
  WatchHistoryEntry,
} from '../utils/storage';

interface VlcCinemaPlayerProps {
  currentEpisode: EpisodeItem | null;
  hasPrev: boolean;
  hasNext: boolean;
  isWatched: boolean;
  savedHistory?: WatchHistoryEntry;
  onPlayPrev: () => void;
  onPlayNext: () => void;
  onDoneAndNext: () => void;
  onToggleWatched: () => void;
  onSaveProgress: (
    ep: EpisodeItem,
    opts: { watched?: boolean; positionSec?: number; snapshotDataUrl?: string; refreshRail?: boolean }
  ) => void;
  onOpenConnectModal: () => void;
  onOpenExternalVlcModal: () => void;
  onPlayFirstOrResume: () => void;
  totalEpisodesCount: number;
  resumeCandidate: { ep: EpisodeItem; posSec: number } | null;
  showToast: (msg: string) => void;
}

const ASPECT_RATIOS = [
  { cls: 'ratio-fit', label: 'Fit' },
  { cls: 'ratio-fill', label: 'Fill' },
  { cls: 'ratio-stretch', label: '16:9' },
  { cls: 'ratio-cinema', label: '21:9' },
  { cls: 'ratio-classic', label: '4:3' },
];

const PLAYBACK_SPEEDS = [1, 1.25, 1.5, 2, 0.75];
const SLEEP_OPTIONS = [0, 15, 30, 60];

export const VlcCinemaPlayer: React.FC<VlcCinemaPlayerProps> = ({
  currentEpisode,
  hasPrev,
  hasNext,
  isWatched,
  savedHistory,
  onPlayPrev,
  onPlayNext,
  onDoneAndNext,
  onToggleWatched,
  onSaveProgress,
  onOpenConnectModal,
  onOpenExternalVlcModal,
  onPlayFirstOrResume,
  totalEpisodesCount,
  resumeCandidate,
  showToast,
}) => {
  const shellRef = useRef<HTMLDivElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const thumbVideoRef = useRef<HTMLVideoElement | null>(null);
  const externalAudioRef = useRef<HTMLAudioElement | null>(null);
  const seekWrapRef = useRef<HTMLDivElement | null>(null);

  const hlsRef = useRef<Hls | null>(null);
  const mpegtsRef = useRef<mpegts.Player | null>(null);

  // Web Audio API DSP graph refs (200% VLC Pre-Amp Boost, Channel Splitter & EQ)
  const audioCtxRef = useRef<AudioContext | null>(null);
  const gainNodeRef = useRef<GainNode | null>(null);
  const bassFilterRef = useRef<BiquadFilterNode | null>(null);
  const midFilterRef = useRef<BiquadFilterNode | null>(null);
  const trebleFilterRef = useRef<BiquadFilterNode | null>(null);
  const splitterRef = useRef<ChannelSplitterNode | null>(null);
  const mergerRef = useRef<ChannelMergerNode | null>(null);
  const sourceNodeConnectedRef = useRef<boolean>(false);

  // Playback states
  const [engineMode, setEngineMode] = useState<'native' | 'cloud'>('native');
  const [cloudBadgeReason, setCloudBadgeReason] = useState('Cloud HD Decoder (HEVC/AC-3)');
  const [isPlaying, setIsPlaying] = useState(false);
  const [isBuffering, setIsBuffering] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [bufferedPct, setBufferedPct] = useState(0);
  const [showRemaining, setShowRemaining] = useState(false);
  const [posterUrl, setPosterUrl] = useState('');

  // HUD, Fullscreen, Theater, Lock
  const [hudVisible, setHudVisible] = useState(true);
  const [cloudHudIdle, setCloudHudIdle] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [isTheater, setIsTheater] = useState(false);
  const [isLocked, setIsLocked] = useState(false);
  const [unlockPillVisible, setUnlockPillVisible] = useState(false);

  // Controls state
  const [speedIdx, setSpeedIdx] = useState(0);
  const [ratioIdx, setRatioIdx] = useState(0);
  const [isMuted, setIsMuted] = useState(false);
  const [volume, setVolume] = useState(1);

  // Sleep timer
  const [sleepIdx, setSleepIdx] = useState(0);
  const [sleepRemainingSec, setSleepRemainingSec] = useState(0);

  // Audio tracks & DSP
  const [audioTracks, setAudioTracks] = useState<AudioTrackInfo[]>([]);
  const [activeAudioTrackId, setActiveAudioTrackId] = useState('default_audio');
  const [volumeBoostPct, setVolumeBoostPct] = useState(100);
  const [channelMode, setChannelMode] = useState<AudioChannelMode>('stereo');
  const [eqPreset, setEqPreset] = useState<AudioEqPreset>('flat');

  // Subtitles & Cue rendering
  const [subtitleTracks, setSubtitleTracks] = useState<SubtitleTrackInfo[]>([]);
  const [activeSubtitleId, setActiveSubtitleId] = useState<string>('off');
  const [activeCues, setActiveCues] = useState<SubtitleCue[]>([]);
  const [currentCueText, setCurrentCueText] = useState('');
  const [subtitleDelaySec, setSubtitleDelaySec] = useState(0);
  const [subtitleSize, setSubtitleSize] = useState<SubtitleSize>('md');
  const [subtitleColor, setSubtitleColor] = useState<SubtitleColor>('white');

  // Track & Subtitle Sheet
  const [trackSheetOpen, setTrackSheetOpen] = useState(false);
  const [trackSheetTab, setTrackSheetTab] = useState<'audio' | 'subtitles'>('audio');

  // Non-intrusive codec helper banners & stage errors
  const [codecHelperBanner, setCodecHelperBanner] = useState<{
    visible: boolean;
    message: string;
  }>({ visible: false, message: '' });
  const [stageError, setStageError] = useState<{
    visible: boolean;
    title: string;
    subtitle: string;
  }>({ visible: false, title: '', subtitle: '' });

  // Scrubber & Touch Gesture OSD states
  const [scrubPreview, setScrubPreview] = useState<{
    visible: boolean;
    leftPx: number;
    timeSec: number;
  }>({ visible: false, leftPx: 0, timeSec: 0 });
  const [dtRipple, setDtRipple] = useState<{ side: 'left' | 'right' | null; text: string }>({
    side: null,
    text: '',
  });
  const [volumeMeterPct, setVolumeMeterPct] = useState<number | null>(null);
  const [gestureOsd, setGestureOsd] = useState('');

  // Internal mutable refs for retry stages & timers
  const retryStageRef = useRef<number>(0);
  const pendingResumeRef = useRef<number>(0);
  const lastSavedTimeRef = useRef<number>(-99);
  const lastSnapAtRef = useRef<number>(0);
  const hudTimerRef = useRef<number | null>(null);
  const playSessionRef = useRef<number>(0);
  const isScrubbingRef = useRef<boolean>(false);
  const thumbLoadedIdRef = useRef<string>('');
  const probedIdRef = useRef<string>('');

  // Capture video frame to WebP data URL for stopped-frame thumbnail
  function captureVideoFrame(): string {
    const v = videoRef.current;
    if (!v || !v.videoWidth || !v.videoHeight || v.readyState < 2) return '';
    try {
      const canvas = document.createElement('canvas');
      canvas.width = 280;
      canvas.height = 158;
      const ctx = canvas.getContext('2d');
      if (!ctx) return '';
      ctx.drawImage(v, 0, 0, canvas.width, canvas.height);
      return canvas.toDataURL('image/webp', 0.72);
    } catch (_) {
      return '';
    }
  }

  // Initialize Web Audio API DSP graph ONLY when playing a same-origin proxy stream and user enables boost >100% or stereo splitter
  function ensureWebAudioGraph() {
    const v = videoRef.current;
    if (!v) return;
    // Only attach MediaElementSource on same-origin streams (/api/drive-stream or /drive-stream)
    // Attaching MediaElementSource to a cross-origin Google URL without CORS headers mutes audio in Chrome!
    const currentSrc = v.currentSrc || v.src || '';
    const isSameOrigin =
      currentSrc.startsWith('/') ||
      currentSrc.startsWith('./') ||
      currentSrc.startsWith(window.location.origin);
    if (!isSameOrigin) return;

    try {
      if (!audioCtxRef.current) {
        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        if (!AudioCtx) return;
        audioCtxRef.current = new AudioCtx();
      }
      const ctx = audioCtxRef.current;
      if (ctx.state === 'suspended') {
        ctx.resume().catch(() => {});
      }

      if (!sourceNodeConnectedRef.current) {
        const source = ctx.createMediaElementSource(v);
        const splitter = ctx.createChannelSplitter(2);
        const merger = ctx.createChannelMerger(2);
        const bass = ctx.createBiquadFilter();
        bass.type = 'lowshelf';
        bass.frequency.value = 180;

        const mid = ctx.createBiquadFilter();
        mid.type = 'peaking';
        mid.frequency.value = 1400;
        mid.Q.value = 1.0;

        const treble = ctx.createBiquadFilter();
        treble.type = 'highshelf';
        treble.frequency.value = 4200;

        const gain = ctx.createGain();
        gain.gain.value = volumeBoostPct / 100;

        source.connect(splitter);
        splitter.connect(merger, 0, 0);
        splitter.connect(merger, 1, 1);
        merger.connect(bass);
        bass.connect(mid);
        mid.connect(treble);
        treble.connect(gain);
        gain.connect(ctx.destination);

        splitterRef.current = splitter;
        mergerRef.current = merger;
        bassFilterRef.current = bass;
        midFilterRef.current = mid;
        trebleFilterRef.current = treble;
        gainNodeRef.current = gain;
        sourceNodeConnectedRef.current = true;
      }
    } catch (_) {}
  }

  // Apply volume boost changes
  useEffect(() => {
    if (volumeBoostPct > 100) {
      ensureWebAudioGraph();
    }
    if (gainNodeRef.current && audioCtxRef.current && sourceNodeConnectedRef.current) {
      if (videoRef.current) videoRef.current.volume = 1;
      gainNodeRef.current.gain.setTargetAtTime(
        volumeBoostPct / 100,
        audioCtxRef.current.currentTime,
        0.02
      );
    } else if (videoRef.current) {
      videoRef.current.volume = Math.max(0, Math.min(1, volumeBoostPct / 100));
    }
  }, [volumeBoostPct]);

  // Apply stereo channel mode (Stereo / Left-only / Right-only / Mono)
  useEffect(() => {
    if (channelMode !== 'stereo') {
      ensureWebAudioGraph();
    }
    const splitter = splitterRef.current;
    const merger = mergerRef.current;
    if (!splitter || !merger) return;

    try {
      splitter.disconnect();
      if (channelMode === 'left') {
        splitter.connect(merger, 0, 0);
        splitter.connect(merger, 0, 1);
      } else if (channelMode === 'right') {
        splitter.connect(merger, 1, 0);
        splitter.connect(merger, 1, 1);
      } else if (channelMode === 'mono') {
        splitter.connect(merger, 0, 0);
        splitter.connect(merger, 1, 0);
        splitter.connect(merger, 0, 1);
        splitter.connect(merger, 1, 1);
      } else {
        splitter.connect(merger, 0, 0);
        splitter.connect(merger, 1, 1);
      }
    } catch (_) {}
  }, [channelMode]);

  // Apply EQ preset
  useEffect(() => {
    if (eqPreset !== 'flat') {
      ensureWebAudioGraph();
    }
    const bass = bassFilterRef.current;
    const mid = midFilterRef.current;
    const treble = trebleFilterRef.current;
    if (!bass || !mid || !treble) return;

    if (eqPreset === 'voice') {
      bass.gain.value = -3;
      mid.gain.value = 6.5;
      treble.gain.value = 2;
    } else if (eqPreset === 'bass') {
      bass.gain.value = 7;
      mid.gain.value = -1;
      treble.gain.value = 2;
    } else if (eqPreset === 'treble') {
      bass.gain.value = -1;
      mid.gain.value = 2;
      treble.gain.value = 6.5;
    } else {
      bass.gain.value = 0;
      mid.gain.value = 0;
      treble.gain.value = 0;
    }
  }, [eqPreset]);

  function destroyDemuxers() {
    if (hlsRef.current) {
      try {
        hlsRef.current.destroy();
      } catch (_) {}
      hlsRef.current = null;
    }
    if (mpegtsRef.current) {
      try {
        mpegtsRef.current.unload();
        mpegtsRef.current.detachMediaElement();
        mpegtsRef.current.destroy();
      } catch (_) {}
      mpegtsRef.current = null;
    }
  }

  function showHud(autoHide = true) {
    if (isLocked || !currentEpisode || engineMode === 'cloud') return;
    setHudVisible(true);
    if (hudTimerRef.current) window.clearTimeout(hudTimerRef.current);
    if (autoHide && videoRef.current && !videoRef.current.paused) {
      hudTimerRef.current = window.setTimeout(() => {
        if (!isScrubbingRef.current && !trackSheetOpen) {
          setHudVisible(false);
        }
      }, 3400);
    }
  }

  function switchToCloudTranscode(reason = 'Cloud HD Decoder (HEVC/AC-3)') {
    if (!currentEpisode) return;
    destroyDemuxers();
    setEngineMode('cloud');
    setCloudBadgeReason(reason);
    setIsBuffering(false);
    setIsPlaying(true);
    setStageError({ visible: false, title: '', subtitle: '' });
    setCodecHelperBanner({ visible: false, message: '' });
    if (videoRef.current) {
      try {
        videoRef.current.pause();
        videoRef.current.removeAttribute('src');
        videoRef.current.load();
      } catch (_) {}
    }
    if (externalAudioRef.current) {
      try {
        externalAudioRef.current.pause();
      } catch (_) {}
    }
    onSaveProgress(currentEpisode, {
      positionSec: pendingResumeRef.current || currentTime || 10,
      refreshRail: true,
    });
  }

  // Synchronize available audio tracks from HTML5 video, HLS.js, container binary probe, and Drive external audio files
  function refreshDetectedTracks(
    ep: EpisodeItem,
    containerTracks: AudioTrackInfo[] = [],
    embeddedSubs: SubtitleTrackInfo[] = []
  ) {
    const v = videoRef.current;
    const hls = hlsRef.current;
    const collectedAudio: AudioTrackInfo[] = [];

    // 1. Check HLS.js audioTracks
    if (hls && hls.audioTracks && hls.audioTracks.length > 0) {
      hls.audioTracks.forEach((t, idx) => {
        const langName = resolveLanguageName(t.lang || t.name);
        collectedAudio.push({
          id: `hls_audio_${idx}`,
          index: idx,
          label: `${langName}${t.name && t.name !== langName ? ` — ${t.name}` : ''}`,
          language: langName,
          langCode: t.lang || 'und',
          codec: 'AAC / HLS',
          isDefault: idx === hls.audioTrack,
          source: 'hls',
        });
      });
    }

    // 2. Check native HTMLVideoElement.audioTracks
    const nativeAudioList = (
      v as unknown as {
        audioTracks?: Array<{ id?: string; label?: string; language?: string; enabled?: boolean }>;
      }
    )?.audioTracks;
    if (!collectedAudio.length && nativeAudioList && nativeAudioList.length > 0) {
      for (let i = 0; i < nativeAudioList.length; i++) {
        const nt = nativeAudioList[i];
        const langName = resolveLanguageName(nt.language || nt.label || `Track ${i + 1}`);
        collectedAudio.push({
          id: `native_audio_${i}`,
          index: i,
          label: `${langName}${
            nt.label && nt.label !== langName ? ` (${nt.label})` : ` — Track ${i + 1}`
          }`,
          language: langName,
          langCode: nt.language || 'und',
          codec: 'Native Stream',
          isDefault: Boolean(nt.enabled),
          source: 'native',
        });
      }
    }

    // 3. Merge Container-probed tracks (MKV EBML / MP4 trak)
    if (containerTracks.length > 0) {
      if (collectedAudio.length === 0) {
        collectedAudio.push(...containerTracks);
      } else {
        collectedAudio.forEach((ca, idx) => {
          const ct = containerTracks[idx];
          if (ct) {
            ca.codec = ct.codec;
            ca.needsCloudTranscode = ct.needsCloudTranscode;
            if (ca.language === 'Original' && ct.language !== 'Original') {
              ca.language = ct.language;
              ca.label = ct.label;
            }
          }
        });
      }
    }

    // 4. Add companion external audio files discovered in Google Drive folder
    if (ep.externalAudios && ep.externalAudios.length > 0) {
      ep.externalAudios.forEach((extAud, idx) => {
        collectedAudio.push({
          id: `ext_audio_${extAud.id}`,
          index: 100 + idx,
          label: `${extAud.language} — ${extAud.name}`,
          language: extAud.language,
          langCode: extAud.langCode,
          codec: extAud.ext.toUpperCase(),
          source: 'external',
          externalFileId: extAud.id,
        });
      });
    }

    // 5. Fallback default track if single stream
    if (collectedAudio.length === 0) {
      collectedAudio.push({
        id: 'default_audio',
        index: 0,
        label: ep.hasDualAudioHint
          ? 'Primary Audio Track (Use Stereo Splitter for Lang A/B)'
          : 'Primary Audio Stream (Original)',
        language: 'Original',
        langCode: 'und',
        codec: ep.ext === 'MKV' ? 'Matroska Audio' : 'AAC Stereo',
        isDefault: true,
        source: 'native',
      });
    }

    setAudioTracks(collectedAudio);
    const defaultAud = collectedAudio.find((t) => t.isDefault) || collectedAudio[0];
    if (defaultAud) setActiveAudioTrackId(defaultAud.id);

    // Collect Subtitle Tracks
    const collectedSubs: SubtitleTrackInfo[] = [];

    if (ep.subtitles && ep.subtitles.length > 0) {
      ep.subtitles.forEach((sub) => {
        collectedSubs.push({
          id: `drive_sub_${sub.id}`,
          label: `${sub.language} — ${sub.name}`,
          language: sub.language,
          langCode: sub.langCode,
          format: sub.ext === 'ssa' ? 'ass' : sub.ext,
          source: 'drive',
          fileId: sub.id,
        });
      });
    }

    if (hls && hls.subtitleTracks && hls.subtitleTracks.length > 0) {
      hls.subtitleTracks.forEach((st, idx) => {
        const langName = resolveLanguageName(st.lang || st.name);
        collectedSubs.push({
          id: `hls_sub_${idx}`,
          label: `${langName}${st.name && st.name !== langName ? ` (${st.name})` : ''}`,
          language: langName,
          langCode: st.lang || 'en',
          format: 'hls',
          source: 'hls',
          hlsIndex: idx,
        });
      });
    }

    if (embeddedSubs.length > 0) {
      embeddedSubs.forEach((es) => {
        if (!collectedSubs.some((s) => s.id === es.id)) {
          collectedSubs.push(es);
        }
      });
    }

    if (ep.directDemoUrl) {
      collectedSubs.push(...getDemoSubtitles());
    }

    setSubtitleTracks((prev) => {
      const localUploaded = prev.filter((p) => p.source === 'local');
      return [...localUploaded, ...collectedSubs];
    });

    if (ep.subtitles && ep.subtitles.length > 0) {
      const firstDriveSubId = `drive_sub_${ep.subtitles[0].id}`;
      handleSelectSubtitleTrack(firstDriveSubId, [...collectedSubs]);
    } else if (ep.directDemoUrl) {
      const demoSubs = getDemoSubtitles();
      if (demoSubs.length > 0) {
        setActiveSubtitleId(demoSubs[0].id);
        setActiveCues(demoSubs[0].cues || []);
      }
    }
  }

  // Advances to the next streaming method whenever <video onError> or v.play() NotSupportedError occurs
  function advanceStreamFailover(ep: EpisodeItem) {
    if (!ep || engineMode === 'cloud') return;

    if (retryStageRef.current === 0) {
      retryStageRef.current = 1;
      startEpisodeStream(ep, 'direct_api', '', true);
      return;
    }
    if (retryStageRef.current === 1) {
      retryStageRef.current = 2;
      startEpisodeStream(ep, 'sw_proxy', 'mp4', true);
      return;
    }
    if (retryStageRef.current === 2) {
      retryStageRef.current = 3;
      startEpisodeStream(ep, 'api_proxy', 'webm', true);
      return;
    }
    if (retryStageRef.current === 3) {
      retryStageRef.current = 4;
      startEpisodeStream(ep, 'public_dl', '', true);
      return;
    }

    // Stage 5: Automatic Failover to In-Stage Google Drive Cloud HD Transcode Engine!
    const label = ep.hasHevcOrSurroundHint
      ? 'Cloud HD · HEVC/AC-3 Transcode'
      : `Cloud HD · ${ep.ext} Decoded`;
    switchToCloudTranscode(label);
    showToast(`Auto-switched to Cloud HD Decoder (${ep.ext})`);
  }

  // Start loading episode stream
  function startEpisodeStream(
    ep: EpisodeItem,
    deliveryMode: StreamDeliveryMode = 'auto',
    mimeOverride = '',
    isRetry = false
  ) {
    const v = videoRef.current;
    if (!v) return;

    const session = ++playSessionRef.current;
    destroyDemuxers();
    setEngineMode('native');
    setStageError({ visible: false, title: '', subtitle: '' });
    setCodecHelperBanner({ visible: false, message: '' });
    setIsBuffering(true);

    if (!isRetry) {
      retryStageRef.current = 0;
      probedIdRef.current = '';
      setCurrentTime(0);
      setDuration(ep.durationMs ? ep.durationMs / 1000 : 0);
      setBufferedPct(0);
      setCurrentCueText('');
      setActiveCues([]);
      setActiveSubtitleId('off');
      setSubtitleTracks([]);
      thumbLoadedIdRef.current = '';
      pendingResumeRef.current =
        savedHistory && !savedHistory.watched && savedHistory.positionSec > 2
          ? savedHistory.positionSec
          : 0;
      refreshDetectedTracks(ep);
    }

    const streamUrl = buildEpisodeStreamUrl(ep, deliveryMode, mimeOverride);
    const cleanExt = (ep.ext || 'mp4').toLowerCase();

    // Load cached poster thumbnail asynchronously
    Promise.all([ThumbDB.get(`stop_${ep.id}`), ThumbDB.get(`seed_${ep.id}`)]).then(
      ([stopSnap, seedSnap]) => {
        if (session === playSessionRef.current) {
          setPosterUrl(stopSnap || seedSnap || ep.thumb || '');
        }
      }
    );

    // 1. MPEG-TS / FLV Hardware MSE Demuxer (Lazy-loaded on demand)
    if (cleanExt === 'ts' || cleanExt === 'm2ts' || cleanExt === 'mts' || cleanExt === 'flv') {
      import('mpegts.js')
        .then((mod) => {
          if (session !== playSessionRef.current) return;
          const mpegtsLib = mod.default;
          if (mpegtsLib && mpegtsLib.isSupported()) {
            const player = mpegtsLib.createPlayer(
              { type: cleanExt === 'flv' ? 'flv' : 'mse', isLive: false, url: streamUrl },
              { enableWorker: true, lazyLoadMaxDuration: 180, seekType: 'range' }
            );
            mpegtsRef.current = player;
            player.attachMediaElement(v);
            player.on(mpegtsLib.Events.ERROR, () => {
              if (session !== playSessionRef.current) return;
              switchToCloudTranscode(`Cloud HD · ${ep.ext} Transcode`);
            });
            player.load();
            v.play().catch(() => showHud(false));
            return;
          }
          // Fallback to native HTML5 if MSE unsupported
          v.src = streamUrl;
          v.load();
          v.play().catch(() => showHud(false));
        })
        .catch(() => {
          if (session !== playSessionRef.current) return;
          switchToCloudTranscode(`Cloud HD · ${ep.ext} Transcode`);
        });
      return;
    }

    // 2. HLS (.m3u8) Adaptive Multi-Audio & Subtitle Streamer (Lazy-loaded on demand)
    if (cleanExt === 'm3u8') {
      import('hls.js')
        .then((mod) => {
          if (session !== playSessionRef.current) return;
          const HlsLib = mod.default;
          if (HlsLib && HlsLib.isSupported()) {
            const hls = new HlsLib({
              enableWorker: true,
            });
            hlsRef.current = hls;
            hls.loadSource(streamUrl);
            hls.attachMedia(v);
            hls.on(HlsLib.Events.MANIFEST_PARSED, () => {
              if (session !== playSessionRef.current) return;
              refreshDetectedTracks(ep);
              v.play().catch(() => showHud(false));
            });
            hls.on(HlsLib.Events.AUDIO_TRACKS_UPDATED, () => {
              if (session === playSessionRef.current) refreshDetectedTracks(ep);
            });
            hls.on(HlsLib.Events.SUBTITLE_TRACKS_UPDATED, () => {
              if (session === playSessionRef.current) refreshDetectedTracks(ep);
            });
            hls.on(HlsLib.Events.ERROR, (_evt, data) => {
              if (data.fatal && session === playSessionRef.current) {
                advanceStreamFailover(ep);
              }
            });
            return;
          }
          // Native Safari HLS playback
          v.src = streamUrl;
          v.load();
          v.play().catch(() => showHud(false));
        })
        .catch(() => {
          if (session !== playSessionRef.current) return;
          v.src = streamUrl;
          v.load();
          v.play().catch(() => showHud(false));
        });
      return;
    }

    // 3. Direct / Remuxed HTML5 Video Stream (MP4, MKV, WebM, MOV, AVI)
    v.src = streamUrl;
    v.load();
    const playPromise = v.play();
    if (playPromise !== undefined) {
      playPromise.catch((err: unknown) => {
        if (session !== playSessionRef.current) return;
        const errName = (err as { name?: string })?.name || '';
        if (errName === 'NotSupportedError') {
          advanceStreamFailover(ep);
        } else {
          setIsBuffering(false);
          setIsPlaying(false);
          showHud(false);
        }
      });
    }
  }

  // Trigger playback whenever currentEpisode changes
  useEffect(() => {
    if (!currentEpisode) return;
    startEpisodeStream(currentEpisode, 'auto', '', false);
    return () => {
      destroyDemuxers();
    };
  }, [currentEpisode?.id]);

  // Bulletproof Play / Pause button handler (HUD center button + Deck Play button)
  function handlePlayPauseToggle(e?: React.MouseEvent) {
    if (e) e.stopPropagation();
    if (!currentEpisode) {
      onPlayFirstOrResume();
      return;
    }
    if (engineMode === 'cloud') {
      return;
    }
    const v = videoRef.current;
    if (!v) return;

    // If video has no source or is in an error state, restart/failover stream immediately
    if (v.error || (!v.currentSrc && !v.src) || v.networkState === 3) {
      advanceStreamFailover(currentEpisode);
      return;
    }

    if (v.paused || v.ended) {
      setIsBuffering(true);
      const p = v.play();
      if (p !== undefined) {
        p.then(() => {
          setIsBuffering(false);
          setIsPlaying(true);
          showHud(true);
        }).catch((err: unknown) => {
          setIsBuffering(false);
          const errName = (err as { name?: string })?.name || '';
          if (errName === 'NotSupportedError') {
            advanceStreamFailover(currentEpisode);
          } else {
            // Try reloading via API proxy if direct play failed
            advanceStreamFailover(currentEpisode);
          }
        });
      }
    } else {
      v.pause();
      setIsPlaying(false);
      showHud(false);
    }
  }

  // Handle switching audio track language
  function handleSelectAudioTrack(track: AudioTrackInfo) {
    const v = videoRef.current;
    const hls = hlsRef.current;
    setActiveAudioTrackId(track.id);

    if (externalAudioRef.current && track.source !== 'external') {
      externalAudioRef.current.pause();
      externalAudioRef.current.removeAttribute('src');
      if (v) v.muted = isMuted;
    }

    if (track.source === 'hls' && hls) {
      hls.audioTrack = track.index;
      showToast(`Audio Track: ${track.language}`);
      return;
    }

    if (track.source === 'external' && track.externalFileId && currentEpisode && v) {
      const extUrl = buildExternalAudioStreamUrl(track.externalFileId, track.codec || 'm4a');
      if (externalAudioRef.current) {
        externalAudioRef.current.src = extUrl;
        externalAudioRef.current.currentTime = v.currentTime;
        v.muted = true;
        if (!v.paused) externalAudioRef.current.play().catch(() => {});
        showToast(`Synced External Audio: ${track.language}`);
      }
      return;
    }

    const nativeAudioList = (
      v as unknown as { audioTracks?: Array<{ enabled: boolean }> }
    )?.audioTracks;
    if (nativeAudioList && nativeAudioList.length > 1) {
      for (let i = 0; i < nativeAudioList.length; i++) {
        nativeAudioList[i].enabled = i === track.index;
      }
      if (v && isFinite(v.currentTime)) {
        const cur = v.currentTime;
        try {
          v.currentTime = Math.max(0, cur - 0.05);
        } catch (_) {}
      }
      showToast(`Switched Audio: ${track.label}`);
      return;
    }

    if (track.needsCloudTranscode) {
      setCodecHelperBanner({
        visible: true,
        message: `${track.language} (${track.codec}) uses surround encoding — tap Cloud HD Audio or VLC App if silent`,
      });
      showToast(`Selected ${track.language} (${track.codec})`);
      return;
    }

    if (audioTracks.length > 1 && track.index > 0) {
      setCodecHelperBanner({
        visible: true,
        message: `To decode Track #${track.index + 1} (${track.language}) on this browser, use Stereo Splitter or VLC App`,
      });
    }
    showToast(`Audio: ${track.label}`);
  }

  // Handle switching subtitle track
  async function handleSelectSubtitleTrack(trackId: string, customList?: SubtitleTrackInfo[]) {
    const list = customList || subtitleTracks;
    setActiveSubtitleId(trackId);
    setCurrentCueText('');

    const hls = hlsRef.current;
    if (trackId === 'off') {
      setActiveCues([]);
      if (hls) hls.subtitleTrack = -1;
      showToast('Subtitles Off');
      return;
    }

    const target = list.find((s) => s.id === trackId);
    if (!target) return;

    if (target.source === 'hls' && hls && typeof target.hlsIndex === 'number') {
      hls.subtitleTrack = target.hlsIndex;
      setActiveCues([]);
      showToast(`Subtitles: ${target.label}`);
      return;
    }

    if (target.cues && target.cues.length > 0) {
      setActiveCues(target.cues);
      showToast(`Subtitles: ${target.label}`);
      return;
    }

    if (target.source === 'drive' && target.fileId) {
      try {
        showToast(`Loading ${target.language} subtitles...`);
        const text = await fetchDriveSubtitleText(target.fileId);
        const parsed = parseSubtitleText(text, target.format);
        target.cues = parsed;
        setActiveCues(parsed);
        showToast(`Loaded ${parsed.length} subtitle cues (${target.language})`);
      } catch (_) {
        showToast('Could not load subtitle file from Drive');
      }
      return;
    }

    if (target.source === 'embedded') {
      showToast(
        `Embedded subtitle track (${target.language}) — use External VLC for PGS/ASS bitmap subs`
      );
    }
  }

  async function handleUploadLocalSubtitle(file: File) {
    try {
      const text = await file.text();
      const ext = (file.name.split('.').pop() || 'srt').toLowerCase();
      const format = ext === 'vtt' ? 'vtt' : ext === 'ass' || ext === 'ssa' ? 'ass' : 'srt';
      const cues = parseSubtitleText(text, format);
      if (!cues.length) {
        showToast('No valid subtitle timestamps found in file');
        return;
      }
      const newTrack: SubtitleTrackInfo = {
        id: `local_sub_${Date.now()}`,
        label: `${file.name} (${cues.length} lines)`,
        language: 'Custom File',
        langCode: 'custom',
        format,
        source: 'local',
        cues,
      };
      setSubtitleTracks((prev) => [newTrack, ...prev]);
      setActiveSubtitleId(newTrack.id);
      setActiveCues(cues);
      showToast(`Loaded "${file.name}" (${cues.length} cues)`);
    } catch (_) {
      showToast('Failed to read subtitle file');
    }
  }

  useEffect(() => {
    if (activeSubtitleId === 'off' || activeCues.length === 0) {
      setCurrentCueText('');
      return;
    }
    const adjustedTime = currentTime - subtitleDelaySec;
    const found = activeCues.find((c) => adjustedTime >= c.start && adjustedTime <= c.end);
    setCurrentCueText(found ? found.text : '');
  }, [currentTime, subtitleDelaySec, activeSubtitleId, activeCues]);

  useEffect(() => {
    const mins = SLEEP_OPTIONS[sleepIdx];
    if (!mins) {
      setSleepRemainingSec(0);
      return;
    }
    const endAt = Date.now() + mins * 60000;
    const tick = () => {
      const left = Math.max(0, Math.round((endAt - Date.now()) / 1000));
      setSleepRemainingSec(left);
      if (left <= 0) {
        videoRef.current?.pause();
        if (engineMode === 'cloud') setEngineMode('native');
        setSleepIdx(0);
        showToast('Sleep timer paused playback');
      }
    };
    tick();
    const id = window.setInterval(tick, 1000);
    return () => window.clearInterval(id);
  }, [sleepIdx]);

  useEffect(() => {
    const onFsChange = () => {
      const inFs = Boolean(
        document.fullscreenElement ||
          (document as unknown as { webkitFullscreenElement?: Element }).webkitFullscreenElement
      );
      setIsFullscreen(inFs);
      if (inFs) showHud(true);
    };
    document.addEventListener('fullscreenchange', onFsChange);
    document.addEventListener('webkitfullscreenchange', onFsChange);
    return () => {
      document.removeEventListener('fullscreenchange', onFsChange);
      document.removeEventListener('webkitfullscreenchange', onFsChange);
    };
  }, []);

  // Desktop VLC Keyboard Shortcuts (Space/K = Play/Pause, J/L/Arrows = Seek, M = Mute, F = Fullscreen, C = Subtitles, B = Audio)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!currentEpisode || isLocked) return;
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

      if (e.key === ' ' || e.key === 'k' || e.key === 'K') {
        e.preventDefault();
        handlePlayPauseToggle();
      } else if (e.key === 'ArrowLeft' || e.key === 'j' || e.key === 'J') {
        e.preventDefault();
        seekBy(-10);
      } else if (e.key === 'ArrowRight' || e.key === 'l' || e.key === 'L') {
        e.preventDefault();
        seekBy(10);
      } else if (e.key === 'f' || e.key === 'F') {
        e.preventDefault();
        toggleFullscreen();
      } else if (e.key === 'm' || e.key === 'M') {
        e.preventDefault();
        const v = videoRef.current;
        if (v) {
          v.muted = !v.muted;
          setIsMuted(v.muted);
        }
      } else if (e.key === 'c' || e.key === 'C') {
        e.preventDefault();
        setTrackSheetTab('subtitles');
        setTrackSheetOpen((prev) => !prev);
      } else if (e.key === 'b' || e.key === 'B') {
        e.preventDefault();
        setTrackSheetTab('audio');
        setTrackSheetOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [currentEpisode, isLocked, engineMode]);

  async function toggleFullscreen() {
    const stage = stageRef.current;
    if (!stage) return;
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
        try {
          (screen.orientation as unknown as { unlock?: () => void })?.unlock?.();
        } catch (_) {}
        return;
      }
      if (stage.requestFullscreen) {
        await stage.requestFullscreen({ navigationUI: 'hide' });
        try {
          await (
            screen.orientation as unknown as { lock?: (o: string) => Promise<void> }
          )?.lock?.('landscape');
        } catch (_) {}
      } else {
        setIsTheater((prev) => !prev);
      }
    } catch (_) {
      setIsTheater((prev) => !prev);
    }
  }

  function seekBy(deltaSec: number) {
    const v = videoRef.current;
    if (!v || !isFinite(v.duration)) return;
    const next = Math.max(0, Math.min(v.duration, v.currentTime + deltaSec));
    v.currentTime = next;
    if (externalAudioRef.current && externalAudioRef.current.src) {
      externalAudioRef.current.currentTime = next;
    }
    setCurrentTime(next);
    showHud(true);
  }

  function updateScrubFromClientX(clientX: number, commit: boolean) {
    const v = videoRef.current;
    const wrap = seekWrapRef.current;
    if (!v || !wrap || !isFinite(v.duration) || v.duration <= 0) return;

    const rect = wrap.getBoundingClientRect();
    if (!rect.width) return;
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    const targetSec = ratio * v.duration;

    const halfW = 72;
    const clampedPx = Math.max(
      halfW,
      Math.min(Math.max(halfW, rect.width - halfW), ratio * rect.width)
    );
    setScrubPreview({ visible: true, leftPx: clampedPx, timeSec: targetSec });

    const tv = thumbVideoRef.current;
    if (
      tv &&
      currentEpisode &&
      !isBuffering &&
      v.readyState >= 3 &&
      Number(currentEpisode.size || 0) < 380 * 1024 * 1024
    ) {
      if (thumbLoadedIdRef.current !== currentEpisode.id) {
        thumbLoadedIdRef.current = currentEpisode.id;
        tv.src = v.src;
        tv.load();
      }
      if (tv.readyState >= 1) {
        try {
          tv.currentTime = targetSec;
        } catch (_) {}
      }
    }

    if (commit) {
      v.currentTime = targetSec;
      if (externalAudioRef.current && externalAudioRef.current.src) {
        externalAudioRef.current.currentTime = targetSec;
      }
      setCurrentTime(targetSec);
    }
  }

  // Touch gesture state refs (Volume vertical swipe + Horizontal seek + Double-tap ±10s)
  const touchStateRef = useRef<{
    startX: number;
    startY: number;
    mode: 'seek' | 'volume' | null;
    startVal: number;
    startSeek: number;
    targetSeek: number;
    tapCount: number;
    tapTimer: number | null;
    lastTapSide: 'left' | 'right' | null;
    skipAccum: number;
    lastTouchAt: number;
  }>({
    startX: 0,
    startY: 0,
    mode: null,
    startVal: 1,
    startSeek: 0,
    targetSeek: 0,
    tapCount: 0,
    tapTimer: null,
    lastTapSide: null,
    skipAccum: 0,
    lastTouchAt: 0,
  });

  // Uses Element (not HTMLElement) so <svg>, <path>, <polygon> icons inside <button> are properly recognized!
  function isInteractiveTarget(el: EventTarget | null): boolean {
    if (!(el instanceof Element)) return false;
    return Boolean(
      el.closest('button') ||
        el.closest('input') ||
        el.closest('a') ||
        el.closest('iframe') ||
        el.closest('[data-no-gesture="true"]')
    );
  }

  function handleStageTouchStart(e: React.TouchEvent) {
    if (isLocked || !currentEpisode || engineMode === 'cloud' || e.touches.length !== 1) return;
    if (isInteractiveTarget(e.target)) return;
    const rect = stageRef.current?.getBoundingClientRect();
    if (!rect) return;
    const ts = touchStateRef.current;
    ts.lastTouchAt = Date.now();
    ts.startX = e.touches[0].clientX - rect.left;
    ts.startY = e.touches[0].clientY - rect.top;
    ts.mode = null;
    ts.startSeek = videoRef.current?.currentTime || 0;
    ts.targetSeek = ts.startSeek;
  }

  function handleStageTouchMove(e: React.TouchEvent) {
    if (isLocked || !currentEpisode || engineMode === 'cloud' || e.touches.length !== 1) return;
    if (isInteractiveTarget(e.target)) return;
    const rect = stageRef.current?.getBoundingClientRect();
    const v = videoRef.current;
    if (!rect || !v || !rect.width || !rect.height) return;

    const ts = touchStateRef.current;
    const dx = e.touches[0].clientX - rect.left - ts.startX;
    const dy = ts.startY - (e.touches[0].clientY - rect.top);

    if (!ts.mode) {
      if (Math.abs(dx) < 16 && Math.abs(dy) < 16) return;
      if (Math.abs(dx) > Math.abs(dy) * 1.2) {
        ts.mode = 'seek';
      } else {
        ts.mode = 'volume';
        ts.startVal = volume;
      }
    }

    if (ts.mode === 'volume') {
      v.muted = false;
      setIsMuted(false);
      const nextV = Math.max(0, Math.min(1, ts.startVal + dy / (rect.height * 0.85)));
      v.volume = nextV;
      setVolume(nextV);
      const pct = Math.round(nextV * 100);
      setVolumeBoostPct(pct);
      setVolumeMeterPct(pct);
    } else if (ts.mode === 'seek' && isFinite(v.duration) && v.duration > 0) {
      const offset = Math.round((dx / rect.width) * 120);
      ts.targetSeek = Math.max(0, Math.min(v.duration, ts.startSeek + offset));
      setGestureOsd(`${offset >= 0 ? '+' : ''}${offset}s (${formatTime(ts.targetSeek)})`);
    }
  }

  function handleStageTouchEnd(e: React.TouchEvent) {
    if (isLocked || !currentEpisode || engineMode === 'cloud') return;
    if (isInteractiveTarget(e.target)) return;
    const ts = touchStateRef.current;
    ts.lastTouchAt = Date.now();

    if (ts.mode === 'seek') {
      if (videoRef.current) {
        videoRef.current.currentTime = ts.targetSeek;
        setCurrentTime(ts.targetSeek);
      }
      setGestureOsd('');
      ts.mode = null;
      return;
    }

    if (ts.mode === 'volume') {
      window.setTimeout(() => setVolumeMeterPct(null), 600);
      ts.mode = null;
      return;
    }

    const rect = stageRef.current?.getBoundingClientRect();
    if (!rect) return;
    const side =
      ts.startX < rect.width * 0.35
        ? 'left'
        : ts.startX > rect.width * 0.65
        ? 'right'
        : 'center';

    ts.tapCount++;
    if (ts.tapCount === 1) {
      ts.tapTimer = window.setTimeout(() => {
        setHudVisible((prev) => !prev);
        ts.tapCount = 0;
      }, 220);
    } else {
      if (ts.tapTimer) window.clearTimeout(ts.tapTimer);
      ts.tapCount = 0;
      if (side === 'center') {
        handlePlayPauseToggle();
      } else {
        const delta = side === 'left' ? -10 : 10;
        ts.skipAccum = ts.lastTapSide === side ? ts.skipAccum + delta : delta;
        ts.lastTapSide = side;
        seekBy(delta);
        setDtRipple({
          side,
          text: ts.skipAccum > 0 ? `+${ts.skipAccum}s` : `${ts.skipAccum}s`,
        });
        window.setTimeout(() => {
          setDtRipple({ side: null, text: '' });
          ts.skipAccum = 0;
          ts.lastTapSide = null;
        }, 620);
      }
    }
  }

  const progressPct = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;
  const activeSubObj = subtitleTracks.find((s) => s.id === activeSubtitleId);
  const activeAudObj = audioTracks.find((a) => a.id === activeAudioTrackId);

  const subSizeClass =
    subtitleSize === 'sm'
      ? 'text-xs sm:text-sm'
      : subtitleSize === 'lg'
      ? 'text-base sm:text-xl'
      : subtitleSize === 'xl'
      ? 'text-lg sm:text-2xl'
      : 'text-sm sm:text-base';

  const subColorClass =
    subtitleColor === 'yellow'
      ? 'text-amber-300'
      : subtitleColor === 'cyan'
      ? 'text-sky-300'
      : subtitleColor === 'green'
      ? 'text-emerald-300'
      : 'text-white';

  return (
    <section
      ref={shellRef}
      className={`bg-[#0d121d] border border-white/10 overflow-hidden mb-3.5 shadow-2xl ${
        isTheater ? 'fixed inset-0 z-50 rounded-none m-0 flex flex-col bg-black w-screen h-dvh' : 'rounded-2xl'
      }`}
    >
      {/* VIDEO STAGE */}
      <div
        ref={stageRef}
        onTouchStart={handleStageTouchStart}
        onTouchMove={handleStageTouchMove}
        onTouchEnd={handleStageTouchEnd}
        onClick={(e) => {
          if (Date.now() - touchStateRef.current.lastTouchAt < 500) return;
          if (isInteractiveTarget(e.target)) return;
          if (isLocked) {
            setUnlockPillVisible(true);
            window.setTimeout(() => setUnlockPillVisible(false), 2400);
            return;
          }
          if (engineMode === 'cloud') {
            setCloudHudIdle(false);
            return;
          }
          setHudVisible((prev) => !prev);
        }}
        className={`video-stage-container relative w-full aspect-video bg-black overflow-hidden select-none ${
          ASPECT_RATIOS[ratioIdx].cls
        } ${isTheater ? 'flex-1 min-h-0 aspect-auto' : ''}`}
      >
        {/* Buffering Spinner */}
        {isBuffering && engineMode === 'native' && currentEpisode && (
          <div className="absolute inset-0 z-15 flex items-center justify-center pointer-events-none">
            <div className="w-11 h-11 rounded-full border-4 border-white/20 border-t-[#ff7a00] animate-spin" />
          </div>
        )}

        {/* Companion External Audio Element */}
        <audio ref={externalAudioRef} className="hidden" preload="auto" />

        {/* Native HTML5 Video Element */}
        <video
          ref={videoRef}
          playsInline
          preload="auto"
          poster={posterUrl}
          className="absolute inset-0 w-full h-full bg-black pointer-events-none"
          onLoadedMetadata={() => {
            const v = videoRef.current;
            if (!v || engineMode !== 'native') return;
            if (isFinite(v.duration) && v.duration > 0) setDuration(v.duration);
            if (pendingResumeRef.current > 0 && isFinite(v.duration)) {
              if (pendingResumeRef.current < v.duration - 4) {
                try {
                  v.currentTime = pendingResumeRef.current;
                  showToast(`Resumed at ${formatTime(pendingResumeRef.current)}`);
                } catch (_) {}
              }
              pendingResumeRef.current = 0;
            }
            if (currentEpisode) refreshDetectedTracks(currentEpisode);
          }}
          onCanPlay={() => {
            if (engineMode !== 'native') return;
            setIsBuffering(false);
          }}
          onWaiting={() => {
            if (engineMode === 'native') setIsBuffering(true);
          }}
          onPlaying={() => {
            const v = videoRef.current;
            if (!v || engineMode !== 'native' || !currentEpisode) return;
            setIsBuffering(false);
            setIsPlaying(true);
            setStageError({ visible: false, title: '', subtitle: '' });
            showHud(true);
            if (externalAudioRef.current && externalAudioRef.current.src) {
              externalAudioRef.current.currentTime = v.currentTime;
              externalAudioRef.current.play().catch(() => {});
            }

            // Probe container binary header AFTER playback starts so initial stream never contends for bandwidth
            const ep = currentEpisode;
            const checkSession = playSessionRef.current;
            if (probedIdRef.current !== ep.id && (ep.ext || '').toLowerCase() !== 'm3u8') {
              probedIdRef.current = ep.id;
              const probeUrl = buildEpisodeStreamUrl(ep, 'auto');
              probeContainerTracks(probeUrl).then((probe) => {
                if (checkSession === playSessionRef.current && probe) {
                  refreshDetectedTracks(ep, probe.audioTracks, probe.embeddedSubtitles);
                }
              });
            }

            // Detect HEVC / 10-bit black screen (videoWidth === 0) or silent AC-3/DTS audio track
            window.setTimeout(() => {
              if (checkSession !== playSessionRef.current || !videoRef.current || engineMode !== 'native')
                return;
              const vid = videoRef.current;
              if (vid.readyState >= 2 && vid.videoWidth === 0 && vid.currentTime > 0.3) {
                switchToCloudTranscode('Cloud HD · HEVC / 10-Bit Decoded');
                showToast('HEVC/10-bit video track detected — switched to Cloud HD Decoder');
                return;
              }

              const wkVid = vid as unknown as {
                webkitAudioDecodedByteCount?: number;
                webkitVideoDecodedByteCount?: number;
              };
              if (
                typeof wkVid.webkitAudioDecodedByteCount === 'number' &&
                typeof wkVid.webkitVideoDecodedByteCount === 'number' &&
                wkVid.webkitVideoDecodedByteCount > 24000 &&
                wkVid.webkitAudioDecodedByteCount === 0
              ) {
                setCodecHelperBanner({
                  visible: true,
                  message: 'AC-3 / DTS surround audio detected — tap Cloud HD Audio if silent',
                });
              }
            }, 1400);
          }}
          onPause={() => {
            if (engineMode !== 'native') return;
            setIsPlaying(false);
            externalAudioRef.current?.pause();
            showHud(false);
            if (currentEpisode && videoRef.current && videoRef.current.currentTime > 0.5) {
              onSaveProgress(currentEpisode, {
                positionSec: videoRef.current.currentTime,
                snapshotDataUrl: captureVideoFrame(),
                refreshRail: true,
              });
            }
          }}
          onTimeUpdate={() => {
            const v = videoRef.current;
            if (!v || !currentEpisode || engineMode !== 'native') return;
            if (!isScrubbingRef.current) {
              setCurrentTime(v.currentTime || 0);
              if (isFinite(v.duration) && v.duration > 0) {
                setDuration(v.duration);
                if (v.buffered.length > 0) {
                  const bEnd = v.buffered.end(v.buffered.length - 1);
                  setBufferedPct(Math.min(100, (bEnd / v.duration) * 100));
                }
              }
            }

            if (Math.abs(v.currentTime - lastSavedTimeRef.current) >= 2.5) {
              lastSavedTimeRef.current = v.currentTime;
              const now = Date.now();
              const snap = now - lastSnapAtRef.current >= 9000 ? captureVideoFrame() : undefined;
              if (snap) lastSnapAtRef.current = now;
              onSaveProgress(currentEpisode, {
                positionSec: v.currentTime,
                snapshotDataUrl: snap,
                refreshRail: Boolean(snap),
              });
            }
          }}
          onEnded={() => {
            if (!currentEpisode) return;
            onSaveProgress(currentEpisode, {
              watched: true,
              positionSec: 0,
              snapshotDataUrl: captureVideoFrame(),
              refreshRail: true,
            });
            if (hasNext) onPlayNext();
          }}
          onError={() => {
            if (!currentEpisode || engineMode === 'cloud') return;
            setIsBuffering(false);
            advanceStreamFailover(currentEpisode);
          }}
        />

        {/* Custom VLC Cinema Subtitle Overlay */}
        {currentCueText && engineMode === 'native' && (
          <div
            className={`absolute inset-x-4 z-20 flex justify-center pointer-events-none transition-all duration-150 ${
              hudVisible ? 'bottom-20 sm:bottom-24' : 'bottom-5 sm:bottom-8'
            }`}
          >
            <div
              className={`max-w-[92%] sm:max-w-[80%] px-3.5 py-1.5 rounded-xl bg-black/80 backdrop-blur-xs border border-white/10 text-center font-bold leading-snug whitespace-pre-line shadow-lg ${subSizeClass} ${subColorClass}`}
              style={{ textShadow: '0 2px 4px rgba(0,0,0,0.95)' }}
            >
              {currentCueText}
            </div>
          </div>
        )}

        {/* Double-Tap ±10s Ripple Indicators */}
        {dtRipple.side === 'left' && (
          <div className="absolute inset-y-0 left-0 w-2/5 z-20 flex flex-col items-center justify-center gap-1 bg-radial from-[#ff7a00]/35 to-transparent rounded-r-full pointer-events-none text-white font-extrabold text-sm">
            <Rewind className="w-7 h-7" />
            <span>{dtRipple.text}</span>
          </div>
        )}
        {dtRipple.side === 'right' && (
          <div className="absolute inset-y-0 right-0 w-2/5 z-20 flex flex-col items-center justify-center gap-1 bg-radial from-[#ff7a00]/35 to-transparent rounded-l-full pointer-events-none text-white font-extrabold text-sm">
            <FastForward className="w-7 h-7" />
            <span>{dtRipple.text}</span>
          </div>
        )}

        {/* Vertical Swipe Meter (Volume) */}
        {volumeMeterPct !== null && (
          <div className="absolute right-4 top-1/2 -translate-y-1/2 z-25 w-9 py-2.5 rounded-full bg-[#080c16]/90 border border-white/15 flex flex-col items-center gap-2 pointer-events-none">
            <Volume2 className="w-4 h-4 text-[#ffa040]" />
            <div className="w-1.5 h-20 rounded-full bg-white/20 overflow-hidden flex flex-col justify-end">
              <div className="w-full bg-[#ff7a00] rounded-full" style={{ height: `${volumeMeterPct}%` }} />
            </div>
            <span className="text-[10px] font-bold font-mono text-white">{volumeMeterPct}%</span>
          </div>
        )}

        {/* Gesture Seek OSD */}
        {gestureOsd && (
          <div className="absolute top-1/5 left-1/2 -translate-x-1/2 z-25 px-4 py-1.5 rounded-full bg-[#080c16]/95 border border-[#ff7a00]/60 text-white font-mono text-xs font-bold pointer-events-none">
            {gestureOsd}
          </div>
        )}

        {/* Non-Intrusive AC-3 / DTS Surround Audio Helper Banner */}
        {codecHelperBanner.visible && engineMode === 'native' && (
          <div
            data-no-gesture="true"
            className="absolute top-12 sm:top-14 left-1/2 -translate-x-1/2 z-30 flex items-center gap-2 px-3 py-1.5 rounded-full bg-[#0d121d]/95 border border-[#ff7a00]/70 shadow-xl max-w-[95%]"
          >
            <span className="text-[11px] font-bold text-slate-100 truncate">
              {codecHelperBanner.message}
            </span>
            <button
              type="button"
              onClick={() => switchToCloudTranscode('Cloud HD · Full AC-3/DTS Audio')}
              className="px-2.5 py-1 rounded-full bg-[#ff7a00] hover:bg-[#e65100] text-white text-[11px] font-bold shrink-0"
            >
              Cloud HD Audio
            </button>
            <button
              type="button"
              onClick={onOpenExternalVlcModal}
              className="px-2 py-1 rounded-full bg-white/10 hover:bg-white/20 text-white text-[11px] font-semibold shrink-0"
            >
              VLC
            </button>
            <button
              type="button"
              onClick={() => setCodecHelperBanner({ visible: false, message: '' })}
              className="text-slate-400 hover:text-white px-1 text-xs font-bold"
            >
              ✕
            </button>
          </div>
        )}

        {/* IN-STAGE CLOUD HD TRANSCODE ENGINE (Plays HEVC, 10-Bit, AC-3, DTS, MKV, AVI directly!) */}
        {engineMode === 'cloud' && currentEpisode && (
          <div
            data-no-gesture="true"
            onMouseMove={() => setCloudHudIdle(false)}
            onTouchStart={() => setCloudHudIdle(false)}
            className="absolute inset-0 z-25 flex flex-col bg-black"
          >
            <div
              className={`flex items-center justify-between gap-2 px-3 py-2 bg-gradient-to-b from-black/90 via-black/60 to-transparent transition-opacity duration-200 ${
                cloudHudIdle ? 'opacity-0 pointer-events-none' : 'opacity-100'
              }`}
            >
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#ff7a00]/20 border border-[#ff7a00]/60 text-[#ffa040] text-[11px] font-extrabold truncate max-w-[46%]">
                <Zap className="w-3 h-3 shrink-0" />
                <span className="truncate">{cloudBadgeReason}</span>
              </span>

              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  disabled={!hasPrev}
                  onClick={onPlayPrev}
                  className="h-7 px-2.5 rounded-lg bg-slate-900/85 border border-white/15 text-white text-[11px] font-bold disabled:opacity-40"
                >
                  Prev
                </button>
                <button
                  type="button"
                  disabled={!hasNext}
                  onClick={onPlayNext}
                  className="h-7 px-2.5 rounded-lg bg-slate-900/85 border border-white/15 text-white text-[11px] font-bold disabled:opacity-40"
                >
                  Next
                </button>
                <button
                  type="button"
                  onClick={() => startEpisodeStream(currentEpisode, 'auto', '', false)}
                  className="h-7 px-2.5 rounded-lg bg-slate-900/85 hover:bg-slate-800 border border-white/15 text-white text-[11px] font-bold"
                >
                  Try Native
                </button>
                <button
                  type="button"
                  onClick={onOpenExternalVlcModal}
                  className="h-7 px-2.5 rounded-lg bg-[#ff7a00]/25 border border-[#ff7a00]/60 text-[#ffa040] text-[11px] font-bold"
                >
                  VLC App
                </button>
                <button
                  type="button"
                  onClick={toggleFullscreen}
                  className="w-7 h-7 rounded-lg bg-[#ff7a00] text-white flex items-center justify-center"
                  title="Fullscreen"
                >
                  {isFullscreen ? <Minimize className="w-3.5 h-3.5" /> : <Maximize className="w-3.5 h-3.5" />}
                </button>
              </div>
            </div>

            <iframe
              src={`https://drive.google.com/file/d/${encodeURIComponent(currentEpisode.id)}/preview`}
              allow="autoplay; fullscreen; picture-in-picture; encrypted-media"
              allowFullScreen
              className="w-full flex-1 border-0 bg-black"
              title={currentEpisode.displayTitle}
            />
          </div>
        )}

        {/* Screen Lock Overlay */}
        {isLocked && (
          <div className="absolute inset-0 z-40">
            {unlockPillVisible && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setIsLocked(false);
                  setUnlockPillVisible(false);
                  showHud(true);
                  showToast('Screen Unlocked');
                }}
                className="absolute top-4 left-4 min-h-[40px] px-4 rounded-full bg-[#0d121d]/95 border-2 border-[#ff7a00] text-white text-xs font-bold flex items-center gap-2 shadow-xl"
              >
                <Unlock className="w-4 h-4 text-[#ff7a00]" />
                <span>Tap to Unlock</span>
              </button>
            )}
          </div>
        )}

        {/* Stage Error Fallback Overlay */}
        {stageError.visible && (
          <div
            data-no-gesture="true"
            className="absolute inset-0 z-35 flex flex-col items-center justify-center text-center p-4 bg-[#06080e]/95"
          >
            <AlertTriangle className="w-8 h-8 text-[#ff7a00] mb-2" />
            <p className="text-sm font-bold text-white mb-1">{stageError.title}</p>
            <p className="text-xs text-slate-400 max-w-xs mb-3 leading-relaxed">
              {stageError.subtitle}
            </p>
            <div className="flex flex-wrap items-center justify-center gap-2">
              <button
                type="button"
                onClick={() => switchToCloudTranscode('Cloud HD Decoder (All Formats)')}
                className="px-3.5 py-2 rounded-xl bg-[#ff7a00] text-white text-xs font-bold"
              >
                Play via Cloud HD
              </button>
              <button
                type="button"
                onClick={() => {
                  if (currentEpisode) startEpisodeStream(currentEpisode, 'auto', '', false);
                }}
                className="px-3.5 py-2 rounded-xl bg-[#141c2c] border border-white/15 text-white text-xs font-semibold"
              >
                Retry Native
              </button>
              <button
                type="button"
                onClick={onOpenExternalVlcModal}
                className="px-3.5 py-2 rounded-xl bg-[#141c2c] border border-white/15 text-white text-xs font-semibold"
              >
                Open in VLC App
              </button>
            </div>
          </div>
        )}

        {/* CUSTOM VLC HUD (Works in Normal, Theater & Fullscreen!) */}
        {currentEpisode && engineMode === 'native' && !isLocked && (
          <div
            className={`absolute inset-0 z-25 flex flex-col justify-between bg-gradient-to-b from-black/85 via-transparent to-black/90 p-2.5 sm:p-3.5 transition-opacity duration-200 ${
              hudVisible ? 'opacity-100 pointer-events-auto' : 'opacity-0 pointer-events-none'
            }`}
          >
            {/* HUD Top Bar */}
            <div className="flex items-center justify-between gap-2" data-no-gesture="true">
              <div className="min-w-0 flex-1">
                <div className="text-xs sm:text-sm font-bold text-white truncate drop-shadow">
                  {currentEpisode.seasonKey} · {currentEpisode.displayTitle}
                  {currentEpisode.qualityBadge ? ` · ${currentEpisode.qualityBadge}` : ''}
                </div>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setTrackSheetTab('audio');
                    setTrackSheetOpen(true);
                  }}
                  className="h-8 px-2.5 rounded-lg bg-slate-900/80 hover:bg-[#ff7a00]/80 border border-white/15 text-white text-[11px] font-bold flex items-center gap-1.5 transition-colors"
                  title="Audio Track Language & Boost"
                >
                  <Languages className="w-3.5 h-3.5 text-[#ffa040]" />
                  <span className="hidden xs:inline">{activeAudObj?.language || 'Audio'}</span>
                  {audioTracks.length > 1 && (
                    <span className="text-[10px] font-mono text-[#ffa040]">
                      ({audioTracks.length})
                    </span>
                  )}
                </button>

                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setTrackSheetTab('subtitles');
                    setTrackSheetOpen(true);
                  }}
                  className={`h-8 px-2.5 rounded-lg border text-[11px] font-bold flex items-center gap-1.5 transition-colors ${
                    activeSubtitleId !== 'off'
                      ? 'bg-[#ff7a00]/25 border-[#ff7a00] text-[#ffa040]'
                      : 'bg-slate-900/80 border-white/15 text-white hover:bg-white/15'
                  }`}
                  title="Subtitles / Closed Captions"
                >
                  <Subtitles className="w-3.5 h-3.5" />
                  <span className="hidden xs:inline">
                    {activeSubObj ? activeSubObj.language : 'CC'}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setIsLocked(true);
                    setUnlockPillVisible(true);
                    window.setTimeout(() => setUnlockPillVisible(false), 2200);
                    showToast('Screen Locked');
                  }}
                  className="w-8 h-8 rounded-lg bg-slate-900/80 hover:bg-white/15 border border-white/10 text-white flex items-center justify-center"
                  title="Lock Screen"
                >
                  <Lock className="w-3.5 h-3.5" />
                </button>

                <button
                  type="button"
                  onClick={async (e) => {
                    e.stopPropagation();
                    try {
                      if (document.pictureInPictureElement) {
                        await document.exitPictureInPicture();
                      } else if (videoRef.current?.requestPictureInPicture) {
                        await videoRef.current.requestPictureInPicture();
                      }
                    } catch (_) {
                      showToast('Picture-in-Picture unavailable');
                    }
                  }}
                  className="w-8 h-8 rounded-lg bg-slate-900/80 hover:bg-white/15 border border-white/10 text-white flex items-center justify-center"
                  title="Picture-in-Picture"
                >
                  <PictureInPicture2 className="w-3.5 h-3.5" />
                </button>

                <button
                  type="button"
                  onClick={async (e) => {
                    e.stopPropagation();
                    try {
                      if (!document.fullscreenElement) await toggleFullscreen();
                      const orient = screen.orientation as unknown as {
                        type?: string;
                        lock?: (mode: string) => Promise<void>;
                      };
                      if (orient?.lock) {
                        const next = orient.type?.startsWith('landscape')
                          ? 'portrait'
                          : 'landscape';
                        await orient.lock(next);
                      }
                    } catch (_) {
                      showToast('Rotate device to switch orientation');
                    }
                  }}
                  className="w-8 h-8 rounded-lg bg-slate-900/80 hover:bg-white/15 border border-white/10 text-white flex items-center justify-center"
                  title="Rotate Orientation"
                >
                  <RotateCw className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            {/* HUD Center Transport Controls */}
            <div
              className="flex items-center justify-center gap-3 sm:gap-5 my-auto"
              data-no-gesture="true"
            >
              <button
                type="button"
                disabled={!hasPrev}
                onClick={(e) => {
                  e.stopPropagation();
                  onPlayPrev();
                }}
                className="w-10 h-10 sm:w-11 sm:h-11 rounded-full bg-slate-950/75 border border-white/20 text-white flex items-center justify-center active:scale-90 transition-transform disabled:opacity-35"
                aria-label="Previous Episode"
              >
                <SkipBack className="w-4 h-4 sm:w-5 sm:h-5 pointer-events-none" />
              </button>

              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  seekBy(-10);
                }}
                className="w-10 h-10 sm:w-11 sm:h-11 rounded-full bg-slate-950/75 border border-white/20 text-white flex items-center justify-center active:scale-90 transition-transform"
                aria-label="Rewind 10 seconds"
              >
                <Rewind className="w-4 h-4 sm:w-5 sm:h-5 pointer-events-none" />
              </button>

              <button
                type="button"
                onClick={handlePlayPauseToggle}
                className="w-14 h-14 sm:w-16 sm:h-16 rounded-full bg-gradient-to-br from-[#ff961f] to-[#ff5e00] text-white flex items-center justify-center shadow-lg shadow-[#ff7a00]/50 active:scale-90 transition-transform cursor-pointer"
                aria-label="Play or Pause"
              >
                {isPlaying ? (
                  <Pause className="w-6 h-6 sm:w-7 sm:h-7 fill-current pointer-events-none" />
                ) : (
                  <Play className="w-6 h-6 sm:w-7 sm:h-7 fill-current ml-0.5 pointer-events-none" />
                )}
              </button>

              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  seekBy(10);
                }}
                className="w-10 h-10 sm:w-11 sm:h-11 rounded-full bg-slate-950/75 border border-white/20 text-white flex items-center justify-center active:scale-90 transition-transform"
                aria-label="Forward 10 seconds"
              >
                <FastForward className="w-4 h-4 sm:w-5 sm:h-5 pointer-events-none" />
              </button>

              <button
                type="button"
                disabled={!hasNext}
                onClick={(e) => {
                  e.stopPropagation();
                  onPlayNext();
                }}
                className="w-10 h-10 sm:w-11 sm:h-11 rounded-full bg-slate-950/75 border border-white/20 text-white flex items-center justify-center active:scale-90 transition-transform disabled:opacity-35"
                aria-label="Next Episode"
              >
                <SkipForward className="w-4 h-4 sm:w-5 sm:h-5 pointer-events-none" />
              </button>
            </div>

            {/* HUD Bottom Scrubber & Tool Row */}
            <div className="flex flex-col gap-1 relative" data-no-gesture="true">
              {scrubPreview.visible && (
                <div
                  style={{ left: `${scrubPreview.leftPx}px` }}
                  className="absolute bottom-12 -translate-x-1/2 w-32 sm:w-36 rounded-xl overflow-hidden bg-[#090d16] border-2 border-[#ff7a00] shadow-2xl pointer-events-none z-30"
                >
                  <div className="relative w-full aspect-video bg-black">
                    {posterUrl && (
                      <img
                        src={posterUrl}
                        alt=""
                        referrerPolicy="no-referrer"
                        className="absolute inset-0 w-full h-full object-cover"
                      />
                    )}
                    <video
                      ref={thumbVideoRef}
                      muted
                      playsInline
                      preload="none"
                      className="absolute inset-0 w-full h-full object-cover"
                    />
                  </div>
                  <div className="text-center font-mono text-[11px] font-extrabold py-0.5 bg-[#0b101b] text-white">
                    {formatTime(scrubPreview.timeSec)}
                  </div>
                </div>
              )}

              {/* Interactive Timeline Scrubber */}
              <div
                ref={seekWrapRef}
                onPointerDown={(e) => {
                  e.stopPropagation();
                  isScrubbingRef.current = true;
                  try {
                    seekWrapRef.current?.setPointerCapture(e.pointerId);
                  } catch (_) {}
                  updateScrubFromClientX(e.clientX, false);
                }}
                onPointerMove={(e) => {
                  if (isScrubbingRef.current) {
                    e.stopPropagation();
                    updateScrubFromClientX(e.clientX, false);
                  } else if (e.pointerType === 'mouse' && duration > 0) {
                    updateScrubFromClientX(e.clientX, false);
                  }
                }}
                onPointerUp={(e) => {
                  if (!isScrubbingRef.current) return;
                  e.stopPropagation();
                  updateScrubFromClientX(e.clientX, true);
                  isScrubbingRef.current = false;
                  setScrubPreview((prev) => ({ ...prev, visible: false }));
                  showHud(true);
                }}
                onPointerCancel={() => {
                  isScrubbingRef.current = false;
                  setScrubPreview((prev) => ({ ...prev, visible: false }));
                }}
                onPointerLeave={() => {
                  if (!isScrubbingRef.current) {
                    setScrubPreview((prev) => ({ ...prev, visible: false }));
                  }
                }}
                className="relative h-6 flex items-center cursor-pointer touch-none"
              >
                <div className="relative w-full h-1.5 rounded-full bg-white/25 overflow-hidden">
                  <div
                    className="absolute inset-y-0 left-0 bg-white/40"
                    style={{ width: `${bufferedPct}%` }}
                  />
                  <div
                    className="absolute inset-y-0 left-0 bg-gradient-to-r from-[#ff7a00] to-[#ffb347]"
                    style={{ width: `${progressPct}%` }}
                  />
                </div>
                <div
                  style={{ left: `${progressPct}%` }}
                  className="absolute top-1/2 -translate-x-1/2 -translate-y-1/2 w-4 h-4 rounded-full bg-white border-[3px] border-[#ff7a00] shadow-md pointer-events-none"
                />
              </div>

              {/* Bottom Meta & Quick Pill Controls */}
              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setShowRemaining(!showRemaining);
                  }}
                  className="font-mono text-[11px] sm:text-xs font-bold text-slate-100 hover:text-[#ffa040] whitespace-nowrap shrink-0"
                  title="Tap to toggle remaining time"
                >
                  {formatTime(currentTime)} /{' '}
                  {showRemaining && duration > 0
                    ? `-${formatTime(Math.max(0, duration - currentTime))}`
                    : formatTime(duration)}
                </button>

                <div className="flex items-center gap-1 sm:gap-1.5 overflow-x-auto no-scrollbar">
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      switchToCloudTranscode('Cloud HD Decoder (All Formats)');
                      showToast('Switched to Cloud HD Universal Decoder');
                    }}
                    className="h-7 px-2 rounded-lg bg-slate-900/85 hover:bg-[#ff7a00]/30 border border-white/15 text-white text-[10.5px] font-bold whitespace-nowrap shrink-0"
                    title="Switch to Cloud HD Decoder for HEVC / AC-3"
                  >
                    Cloud HD
                  </button>

                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      const nextIdx = (speedIdx + 1) % PLAYBACK_SPEEDS.length;
                      setSpeedIdx(nextIdx);
                      if (videoRef.current)
                        videoRef.current.playbackRate = PLAYBACK_SPEEDS[nextIdx];
                      showToast(`Speed: ${PLAYBACK_SPEEDS[nextIdx]}x`);
                    }}
                    className="h-7 px-2 rounded-lg bg-slate-900/85 border border-white/15 text-white text-[10.5px] font-bold font-mono whitespace-nowrap shrink-0"
                  >
                    {PLAYBACK_SPEEDS[speedIdx]}x
                  </button>

                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      const nextIdx = (ratioIdx + 1) % ASPECT_RATIOS.length;
                      setRatioIdx(nextIdx);
                      showToast(`Aspect: ${ASPECT_RATIOS[nextIdx].label}`);
                    }}
                    className="h-7 px-2 rounded-lg bg-slate-900/85 border border-white/15 text-white text-[10.5px] font-bold whitespace-nowrap shrink-0"
                  >
                    {ASPECT_RATIOS[ratioIdx].label}
                  </button>

                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      const v = videoRef.current;
                      if (!v) return;
                      v.muted = !v.muted;
                      setIsMuted(v.muted);
                    }}
                    className="w-7 h-7 rounded-lg bg-slate-900/85 border border-white/15 text-white flex items-center justify-center shrink-0"
                    title="Mute / Unmute"
                  >
                    {isMuted || volume === 0 ? (
                      <VolumeX className="w-3.5 h-3.5 text-red-400 pointer-events-none" />
                    ) : (
                      <Volume2 className="w-3.5 h-3.5 pointer-events-none" />
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      toggleFullscreen();
                    }}
                    className="w-7 h-7 rounded-lg bg-[#ff7a00] hover:bg-[#e65100] text-white flex items-center justify-center shrink-0"
                    title="Fullscreen"
                  >
                    {isFullscreen || isTheater ? (
                      <Minimize className="w-3.5 h-3.5 pointer-events-none" />
                    ) : (
                      <Maximize className="w-3.5 h-3.5 pointer-events-none" />
                    )}
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* IN-STAGE AUDIO & SUBTITLES CONTROL DRAWER */}
        <TrackControlSheet
          open={trackSheetOpen}
          activeTab={trackSheetTab}
          onTabChange={setTrackSheetTab}
          onClose={() => setTrackSheetOpen(false)}
          audioTracks={audioTracks}
          activeAudioTrackId={activeAudioTrackId}
          onSelectAudioTrack={handleSelectAudioTrack}
          volumeBoostPct={volumeBoostPct}
          onChangeVolumeBoost={setVolumeBoostPct}
          channelMode={channelMode}
          onChangeChannelMode={(mode) => {
            setChannelMode(mode);
            showToast(`Audio Channel: ${mode.toUpperCase()}`);
          }}
          eqPreset={eqPreset}
          onChangeEqPreset={(eq) => {
            setEqPreset(eq);
            showToast(`EQ Profile: ${eq.toUpperCase()}`);
          }}
          subtitleTracks={subtitleTracks}
          activeSubtitleId={activeSubtitleId}
          onSelectSubtitleTrack={handleSelectSubtitleTrack}
          onUploadLocalSubtitle={handleUploadLocalSubtitle}
          subtitleDelaySec={subtitleDelaySec}
          onChangeSubtitleDelay={setSubtitleDelaySec}
          subtitleSize={subtitleSize}
          onChangeSubtitleSize={setSubtitleSize}
          subtitleColor={subtitleColor}
          onChangeSubtitleColor={setSubtitleColor}
          onSwitchToCloudHd={() => switchToCloudTranscode('Cloud HD · Full AC-3/DTS Audio')}
          onOpenExternalVlc={onOpenExternalVlcModal}
        />

        {/* EMPTY STAGE WHEN NO VIDEO IS ACTIVE */}
        {!currentEpisode && (
          <div className="absolute inset-0 z-30 flex flex-col items-center justify-center text-center p-4 bg-radial from-[#162036] to-[#06080e]">
            <svg width="52" height="52" viewBox="0 0 64 64" fill="none" className="mb-2.5">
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
                fill="#fff"
              />
              <path
                d="M22.5 33.2C28.8 34.6 35.2 34.6 41.5 33.2L43.7 40.5C36 42.1 28 42.1 20.3 40.5L22.5 33.2Z"
                fill="#fff"
              />
            </svg>
            <h2 className="font-extrabold text-base text-white mb-1">
              {totalEpisodesCount > 0
                ? resumeCandidate
                  ? `${resumeCandidate.ep.seasonKey} · ${resumeCandidate.ep.displayTitle}`
                  : 'Library Ready to Play'
                : 'Connect Google Drive to Stream'}
            </h2>
            <p className="text-xs text-slate-400 max-w-sm mb-3.5 leading-relaxed">
              {totalEpisodesCount > 0
                ? resumeCandidate
                  ? `Resume ${resumeCandidate.ep.showName} at ${formatTime(resumeCandidate.posSec)}`
                  : `${totalEpisodesCount} episodes synced with multi-track audio & subtitle engine.`
                : 'Sign in with your Google account for private folders, paste a public Drive link, or try the multi-audio & subtitles demo stream.'}
            </p>
            <div className="flex flex-wrap items-center justify-center gap-2">
              {totalEpisodesCount > 0 ? (
                <button
                  type="button"
                  onClick={onPlayFirstOrResume}
                  className="min-h-[40px] px-4 rounded-xl bg-gradient-to-r from-[#ff961f] to-[#e65100] text-white font-bold text-xs flex items-center gap-2 shadow-lg shadow-[#ff7a00]/30 cursor-pointer"
                >
                  <Play className="w-4 h-4 fill-current pointer-events-none" />
                  <span>{resumeCandidate ? 'Resume Watching' : 'Play First Episode'}</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={onOpenConnectModal}
                  className="min-h-[40px] px-4 rounded-xl bg-gradient-to-r from-[#ff961f] to-[#e65100] text-white font-bold text-xs flex items-center gap-2 shadow-lg shadow-[#ff7a00]/30 cursor-pointer"
                >
                  <span>Connect Google Drive</span>
                </button>
              )}
            </div>
          </div>
        )}
      </div>

      {/* VLC DECK BELOW STAGE */}
      <div className="p-3 bg-[#0f1523] border-t border-white/10 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="min-w-0 flex-1 basis-52">
            <div className="text-sm font-bold text-white leading-snug truncate">
              {currentEpisode
                ? `${currentEpisode.showName} — ${currentEpisode.seasonLabel} · ${currentEpisode.displayTitle}`
                : 'No video selected'}
            </div>
            <div className="text-[11.5px] text-slate-400 mt-0.5 truncate">
              {currentEpisode
                ? `${currentEpisode.rawName}.${currentEpisode.ext.toLowerCase()}${
                    currentEpisode.qualityBadge ? ` · ${currentEpisode.qualityBadge}` : ''
                  } · Folder ${currentEpisode.folderName}`
                : 'Multi-track audio language switcher · SRT/ASS/VTT subtitles · 200% VLC boost · Cloud HD decoder'}
            </div>
          </div>

          <div className="flex items-center gap-1.5 w-full sm:w-auto">
            {currentEpisode && engineMode === 'native' && (
              <button
                type="button"
                onClick={handlePlayPauseToggle}
                className="flex-1 sm:flex-initial min-h-[36px] px-3.5 rounded-xl bg-gradient-to-r from-[#ff961f] to-[#e65100] text-xs font-bold text-white flex items-center justify-center gap-1.5 shadow-md shadow-[#ff7a00]/25"
              >
                {isPlaying ? (
                  <>
                    <Pause className="w-3.5 h-3.5 fill-current pointer-events-none" />
                    <span>Pause</span>
                  </>
                ) : (
                  <>
                    <Play className="w-3.5 h-3.5 fill-current pointer-events-none" />
                    <span>Play</span>
                  </>
                )}
              </button>
            )}

            <button
              type="button"
              disabled={!hasPrev}
              onClick={onPlayPrev}
              className="flex-1 sm:flex-initial min-h-[36px] px-3 rounded-xl bg-[#141c2c] hover:bg-[#1c263b] border border-white/10 text-xs font-semibold text-white disabled:opacity-40 flex items-center justify-center gap-1"
            >
              <SkipBack className="w-3.5 h-3.5 pointer-events-none" />
              <span>Prev</span>
            </button>
            <button
              type="button"
              disabled={!hasNext}
              onClick={onDoneAndNext}
              className="flex-1 sm:flex-initial min-h-[36px] px-3 rounded-xl bg-[#141c2c] hover:bg-[#1c263b] border border-white/10 text-xs font-semibold text-white disabled:opacity-40 flex items-center justify-center gap-1"
            >
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 pointer-events-none" />
              <span>Done &amp; Next</span>
            </button>
            <button
              type="button"
              disabled={!hasNext}
              onClick={onPlayNext}
              className="flex-1 sm:flex-initial min-h-[36px] px-3.5 rounded-xl bg-[#141c2c] hover:bg-[#1c263b] border border-white/15 text-xs font-bold text-white disabled:opacity-40 flex items-center justify-center gap-1"
            >
              <span>Next</span>
              <SkipForward className="w-3.5 h-3.5 pointer-events-none" />
            </button>
          </div>
        </div>

        {/* Horizontal VLC Chip Bar */}
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
          <button
            type="button"
            disabled={!currentEpisode}
            onClick={() => {
              setTrackSheetTab('audio');
              setTrackSheetOpen(true);
            }}
            className="min-h-[35px] px-3 rounded-xl bg-[#141c2c] hover:bg-[#1c263b] border border-white/10 text-xs font-semibold text-slate-100 flex items-center gap-1.5 whitespace-nowrap shrink-0 disabled:opacity-40"
          >
            <Languages className="w-3.5 h-3.5 text-[#ff7a00]" />
            <span>
              Audio: {activeAudObj ? activeAudObj.language : 'Original'}
              {volumeBoostPct !== 100 ? ` (${volumeBoostPct}%)` : ''}
            </span>
          </button>

          <button
            type="button"
            disabled={!currentEpisode}
            onClick={() => {
              setTrackSheetTab('subtitles');
              setTrackSheetOpen(true);
            }}
            className={`min-h-[35px] px-3 rounded-xl border text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 disabled:opacity-40 ${
              activeSubtitleId !== 'off'
                ? 'bg-[#ff7a00]/15 border-[#ff7a00]/60 text-[#ffa040]'
                : 'bg-[#141c2c] hover:bg-[#1c263b] border-white/10 text-slate-100'
            }`}
          >
            <Subtitles className="w-3.5 h-3.5" />
            <span>
              Subtitles: {activeSubObj ? activeSubObj.language : 'Off'}
              {subtitleDelaySec !== 0
                ? ` (${subtitleDelaySec > 0 ? '+' : ''}${subtitleDelaySec}s)`
                : ''}
            </span>
          </button>

          <button
            type="button"
            disabled={!currentEpisode}
            onClick={() => {
              if (!currentEpisode) return;
              if (engineMode === 'cloud') {
                startEpisodeStream(currentEpisode, 'auto', '', false);
                showToast('Switched to Native VLC Hardware Engine');
              } else {
                switchToCloudTranscode('Cloud HD Decoder (All Formats)');
                showToast('Switched to Cloud HD Universal Decoder');
              }
            }}
            className={`min-h-[35px] px-3 rounded-xl border text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 disabled:opacity-40 ${
              engineMode === 'cloud'
                ? 'bg-[#ff7a00]/15 border-[#ff7a00]/60 text-[#ffa040]'
                : 'bg-[#141c2c] hover:bg-[#1c263b] border-white/10 text-slate-100'
            }`}
          >
            <Zap className="w-3.5 h-3.5 text-[#ff7a00]" />
            <span>Decoder: {engineMode === 'cloud' ? 'Cloud HD' : 'Native HD'}</span>
          </button>

          <button
            type="button"
            onClick={toggleFullscreen}
            className="min-h-[35px] px-3 rounded-xl bg-[#141c2c] hover:bg-[#1c263b] border border-white/10 text-xs font-semibold text-slate-100 flex items-center gap-1.5 whitespace-nowrap shrink-0"
          >
            <Maximize className="w-3.5 h-3.5" />
            <span>Fullscreen</span>
          </button>

          <button
            type="button"
            disabled={!currentEpisode}
            onClick={onToggleWatched}
            className={`min-h-[35px] px-3 rounded-xl border text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 disabled:opacity-40 ${
              isWatched
                ? 'bg-emerald-500/15 border-emerald-500/50 text-emerald-400'
                : 'bg-[#141c2c] hover:bg-[#1c263b] border-white/10 text-slate-100'
            }`}
          >
            <CheckCircle2 className="w-3.5 h-3.5" />
            <span>{isWatched ? 'Watched' : 'Mark Watched'}</span>
          </button>

          <button
            type="button"
            onClick={() => setSleepIdx((sleepIdx + 1) % SLEEP_OPTIONS.length)}
            className={`min-h-[35px] px-3 rounded-xl border text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 ${
              sleepIdx > 0
                ? 'bg-[#ff7a00]/15 border-[#ff7a00]/60 text-[#ffa040]'
                : 'bg-[#141c2c] hover:bg-[#1c263b] border-white/10 text-slate-100'
            }`}
          >
            <Clock className="w-3.5 h-3.5" />
            <span>Sleep: {sleepIdx > 0 ? formatTime(sleepRemainingSec) : 'Off'}</span>
          </button>

          <button
            type="button"
            onClick={() => setIsTheater(!isTheater)}
            className={`min-h-[35px] px-3 rounded-xl border text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 ${
              isTheater
                ? 'bg-[#ff7a00]/15 border-[#ff7a00]/60 text-[#ffa040]'
                : 'bg-[#141c2c] hover:bg-[#1c263b] border-white/10 text-slate-100'
            }`}
          >
            <Monitor className="w-3.5 h-3.5" />
            <span>Theater</span>
          </button>

          <button
            type="button"
            disabled={!currentEpisode}
            onClick={onOpenExternalVlcModal}
            className="min-h-[35px] px-3 rounded-xl bg-[#141c2c] hover:bg-[#1c263b] border border-white/10 text-xs font-semibold text-slate-100 flex items-center gap-1.5 whitespace-nowrap shrink-0 disabled:opacity-40"
          >
            <ExternalLink className="w-3.5 h-3.5 text-[#ff7a00]" />
            <span>Open in VLC</span>
          </button>
        </div>
      </div>
    </section>
  );
};
