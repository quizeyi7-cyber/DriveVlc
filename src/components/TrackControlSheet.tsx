import React, { useRef } from 'react';
import {
  Check,
  Clock,
  ExternalLink,
  Headphones,
  Languages,
  Sliders,
  Subtitles,
  Upload,
  Volume2,
  X,
  Zap,
} from 'lucide-react';
import { AudioTrackInfo, SubtitleTrackInfo } from '../utils/mediaParser';

export type AudioChannelMode = 'stereo' | 'left' | 'right' | 'mono';
export type AudioEqPreset = 'flat' | 'voice' | 'bass' | 'treble';
export type SubtitleSize = 'sm' | 'md' | 'lg' | 'xl';
export type SubtitleColor = 'white' | 'yellow' | 'cyan' | 'green';

interface TrackControlSheetProps {
  open: boolean;
  activeTab: 'audio' | 'subtitles';
  onTabChange: (tab: 'audio' | 'subtitles') => void;
  onClose: () => void;

  // Audio tracks & DSP
  audioTracks: AudioTrackInfo[];
  activeAudioTrackId: string;
  onSelectAudioTrack: (track: AudioTrackInfo) => void;
  volumeBoostPct: number; // 0 to 200
  onChangeVolumeBoost: (pct: number) => void;
  channelMode: AudioChannelMode;
  onChangeChannelMode: (mode: AudioChannelMode) => void;
  eqPreset: AudioEqPreset;
  onChangeEqPreset: (preset: AudioEqPreset) => void;

  // Subtitles & styling
  subtitleTracks: SubtitleTrackInfo[];
  activeSubtitleId: string; // 'off' or track.id
  onSelectSubtitleTrack: (trackId: string) => void;
  onUploadLocalSubtitle: (file: File) => void;
  subtitleDelaySec: number;
  onChangeSubtitleDelay: (delaySec: number) => void;
  subtitleSize: SubtitleSize;
  onChangeSubtitleSize: (size: SubtitleSize) => void;
  subtitleColor: SubtitleColor;
  onChangeSubtitleColor: (color: SubtitleColor) => void;

  // Fallback helpers
  onSwitchToCloudHd: () => void;
  onOpenExternalVlc: () => void;
}

export const TrackControlSheet: React.FC<TrackControlSheetProps> = ({
  open,
  activeTab,
  onTabChange,
  onClose,
  audioTracks,
  activeAudioTrackId,
  onSelectAudioTrack,
  volumeBoostPct,
  onChangeVolumeBoost,
  channelMode,
  onChangeChannelMode,
  eqPreset,
  onChangeEqPreset,
  subtitleTracks,
  activeSubtitleId,
  onSelectSubtitleTrack,
  onUploadLocalSubtitle,
  subtitleDelaySec,
  onChangeSubtitleDelay,
  subtitleSize,
  onChangeSubtitleSize,
  subtitleColor,
  onChangeSubtitleColor,
  onSwitchToCloudHd,
  onOpenExternalVlc,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  if (!open) return null;

  return (
    <div
      className="absolute inset-0 z-35 flex items-end sm:items-center justify-center bg-black/75 backdrop-blur-sm p-2 sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="w-full max-w-lg max-h-[88%] flex flex-col rounded-2xl bg-[#0d121d]/98 border border-white/15 shadow-2xl overflow-hidden text-slate-100"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header with Segmented Tabs */}
        <div className="flex items-center justify-between gap-2 px-3.5 py-2.5 border-b border-white/10 bg-[#131a29]">
          <div className="flex items-center gap-1.5 bg-[#090d16] p-1 rounded-xl border border-white/10">
            <button
              type="button"
              onClick={() => onTabChange('audio')}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-colors whitespace-nowrap ${
                activeTab === 'audio'
                  ? 'bg-[#ff7a00] text-white shadow-sm'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              <Languages className="w-3.5 h-3.5" />
              <span>Audio &amp; Language ({audioTracks.length})</span>
            </button>
            <button
              type="button"
              onClick={() => onTabChange('subtitles')}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-colors whitespace-nowrap ${
                activeTab === 'subtitles'
                  ? 'bg-[#ff7a00] text-white shadow-sm'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              <Subtitles className="w-3.5 h-3.5" />
              <span>Subtitles / CC ({subtitleTracks.length})</span>
            </button>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-lg bg-white/5 hover:bg-white/10 flex items-center justify-center text-slate-300 transition-colors shrink-0"
            aria-label="Close track menu"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body Content */}
        <div className="flex-1 overflow-y-auto p-3.5 space-y-4 text-xs">
          {activeTab === 'audio' ? (
            <>
              {/* Audio Track Language List */}
              <div>
                <div className="flex items-center justify-between mb-2">
                  <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider flex items-center gap-1.5">
                    <Headphones className="w-3.5 h-3.5 text-[#ff7a00]" />
                    Available Audio Tracks
                  </span>
                  <span className="text-[11px] text-slate-400">
                    {audioTracks.length > 1 ? 'Multi-Audio Detected' : 'Single Stream'}
                  </span>
                </div>

                <div className="space-y-1.5">
                  {audioTracks.map((track) => {
                    const isSelected = track.id === activeAudioTrackId;
                    return (
                      <button
                        key={track.id}
                        type="button"
                        onClick={() => onSelectAudioTrack(track)}
                        className={`w-full flex items-center justify-between gap-3 px-3 py-2.5 rounded-xl border text-left transition-all ${
                          isSelected
                            ? 'bg-[#ff7a00]/15 border-[#ff7a00] text-white'
                            : 'bg-[#141c2c] border-white/10 text-slate-200 hover:border-white/25'
                        }`}
                      >
                        <div className="min-w-0 flex-1">
                          <div className="font-bold text-xs truncate flex items-center gap-2">
                            <span>{track.label}</span>
                            {track.needsCloudTranscode && (
                              <span className="text-[10px] font-semibold text-amber-300">
                                · Surround Codec
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] text-slate-400 mt-0.5">
                            Language: {track.language} · Codec: {track.codec}
                            {track.source === 'external' ? ' · External Drive Audio' : ''}
                          </div>
                        </div>
                        <div
                          className={`w-5 h-5 rounded-full flex items-center justify-center shrink-0 ${
                            isSelected ? 'bg-[#ff7a00] text-white' : 'border border-white/20'
                          }`}
                        >
                          {isSelected && <Check className="w-3.5 h-3.5" />}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Dual-Audio Stereo Channel Selector */}
              <div className="bg-[#141c2c] border border-white/10 rounded-xl p-3">
                <div className="text-[11px] font-bold text-slate-300 mb-2 flex items-center justify-between">
                  <span className="flex items-center gap-1.5">
                    <Sliders className="w-3.5 h-3.5 text-sky-400" />
                    Stereo Channel / Dual-Audio Splitter
                  </span>
                  <span className="text-[10px] text-slate-400">For Left/Right language rips</span>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                  {(
                    [
                      { id: 'stereo', label: 'Stereo (Both)' },
                      { id: 'left', label: 'Left Only (Lang A)' },
                      { id: 'right', label: 'Right Only (Lang B)' },
                      { id: 'mono', label: 'Mono Mix' },
                    ] as const
                  ).map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => onChangeChannelMode(m.id)}
                      className={`px-2.5 py-2 rounded-lg text-[11px] font-semibold border transition-colors whitespace-nowrap ${
                        channelMode === m.id
                          ? 'bg-sky-500/20 border-sky-400 text-sky-300'
                          : 'bg-[#0d121d] border-white/10 text-slate-300 hover:border-white/20'
                      }`}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* VLC 200% Volume Boost & EQ */}
              <div className="bg-[#141c2c] border border-white/10 rounded-xl p-3 space-y-3">
                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <span className="text-[11px] font-bold text-slate-300 flex items-center gap-1.5">
                      <Volume2 className="w-3.5 h-3.5 text-[#ff7a00]" />
                      VLC Audio Pre-Amp Boost
                    </span>
                    <span
                      className={`font-mono text-xs font-bold ${
                        volumeBoostPct > 100 ? 'text-[#ffa040]' : 'text-slate-200'
                      }`}
                    >
                      {volumeBoostPct}% {volumeBoostPct > 100 ? '(Boosted)' : ''}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={200}
                    step={5}
                    value={volumeBoostPct}
                    onChange={(e) => onChangeVolumeBoost(Number(e.target.value))}
                    className="w-full accent-[#ff7a00] cursor-pointer h-1.5 bg-white/20 rounded-lg"
                  />
                  <div className="flex justify-between text-[10px] text-slate-400 mt-1 font-mono">
                    <button type="button" onClick={() => onChangeVolumeBoost(50)} className="hover:text-white">
                      50%
                    </button>
                    <button type="button" onClick={() => onChangeVolumeBoost(100)} className="hover:text-white">
                      100% (Normal)
                    </button>
                    <button type="button" onClick={() => onChangeVolumeBoost(150)} className="hover:text-white">
                      150%
                    </button>
                    <button type="button" onClick={() => onChangeVolumeBoost(200)} className="hover:text-white">
                      200% (Max VLC)
                    </button>
                  </div>
                </div>

                <div>
                  <div className="text-[11px] font-bold text-slate-300 mb-1.5">Audio Equalizer Profile</div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                    {(
                      [
                        { id: 'flat', label: 'Flat (Original)' },
                        { id: 'voice', label: 'Voice Boost' },
                        { id: 'bass', label: 'Cinema Bass' },
                        { id: 'treble', label: 'Clear Treble' },
                      ] as const
                    ).map((eq) => (
                      <button
                        key={eq.id}
                        type="button"
                        onClick={() => onChangeEqPreset(eq.id)}
                        className={`px-2.5 py-1.5 rounded-lg text-[11px] font-semibold border transition-colors whitespace-nowrap ${
                          eqPreset === eq.id
                            ? 'bg-[#ff7a00]/20 border-[#ff7a00] text-[#ffa040]'
                            : 'bg-[#0d121d] border-white/10 text-slate-300 hover:border-white/20'
                        }`}
                      >
                        {eq.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Surround / Multi-Track Hardware Helpers */}
              <div className="bg-[#090d16] border border-white/10 rounded-xl p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                <div className="text-[11px] text-slate-400 leading-relaxed">
                  MKV with <strong className="text-slate-200">Dolby AC-3 / DTS</strong> or secondary embedded track silent in browser?
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onSwitchToCloudHd();
                    }}
                    className="px-2.5 py-1.5 rounded-lg bg-[#ff7a00] hover:bg-[#e65100] text-white font-bold text-[11px] flex items-center gap-1 whitespace-nowrap"
                  >
                    <Zap className="w-3 h-3" />
                    <span>Cloud HD Audio</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenExternalVlc();
                    }}
                    className="px-2.5 py-1.5 rounded-lg bg-[#141c2c] hover:bg-[#1c263b] border border-white/15 text-slate-200 font-semibold text-[11px] flex items-center gap-1 whitespace-nowrap"
                  >
                    <ExternalLink className="w-3 h-3" />
                    <span>VLC App</span>
                  </button>
                </div>
              </div>
            </>
          ) : (
            <>
              {/* Subtitle Track Selector + Local File Upload */}
              <div>
                <div className="flex items-center justify-between gap-2 mb-2">
                  <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider flex items-center gap-1.5">
                    <Subtitles className="w-3.5 h-3.5 text-[#ff7a00]" />
                    Subtitle Tracks (.SRT / .VTT / .ASS)
                  </span>
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="px-2.5 py-1.5 rounded-lg bg-[#ff7a00]/20 hover:bg-[#ff7a00]/30 border border-[#ff7a00]/50 text-[#ffa040] font-bold text-[11px] flex items-center gap-1.5 transition-colors whitespace-nowrap"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    <span>Load .SRT / .ASS / .VTT</span>
                  </button>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".srt,.vtt,.ass,.ssa,text/vtt,text/plain"
                    className="hidden"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      if (file) {
                        onUploadLocalSubtitle(file);
                        e.target.value = '';
                      }
                    }}
                  />
                </div>

                <div className="space-y-1.5">
                  <button
                    type="button"
                    onClick={() => onSelectSubtitleTrack('off')}
                    className={`w-full flex items-center justify-between px-3 py-2.5 rounded-xl border text-left transition-all ${
                      activeSubtitleId === 'off'
                        ? 'bg-[#ff7a00]/15 border-[#ff7a00] text-white'
                        : 'bg-[#141c2c] border-white/10 text-slate-300 hover:border-white/25'
                    }`}
                  >
                    <span className="font-bold text-xs">Subtitles Off (Disabled)</span>
                    <div
                      className={`w-5 h-5 rounded-full flex items-center justify-center ${
                        activeSubtitleId === 'off' ? 'bg-[#ff7a00] text-white' : 'border border-white/20'
                      }`}
                    >
                      {activeSubtitleId === 'off' && <Check className="w-3.5 h-3.5" />}
                    </div>
                  </button>

                  {subtitleTracks.map((sub) => {
                    const isSelected = activeSubtitleId === sub.id;
                    return (
                      <button
                        key={sub.id}
                        type="button"
                        onClick={() => onSelectSubtitleTrack(sub.id)}
                        className={`w-full flex items-center justify-between gap-3 px-3 py-2.5 rounded-xl border text-left transition-all ${
                          isSelected
                            ? 'bg-[#ff7a00]/15 border-[#ff7a00] text-white'
                            : 'bg-[#141c2c] border-white/10 text-slate-200 hover:border-white/25'
                        }`}
                      >
                        <div className="min-w-0 flex-1">
                          <div className="font-bold text-xs truncate">{sub.label}</div>
                          <div className="text-[11px] text-slate-400 mt-0.5">
                            Language: {sub.language} · Format: {sub.format.toUpperCase()} · Source:{' '}
                            {sub.source === 'drive'
                              ? 'Google Drive Folder'
                              : sub.source === 'local'
                              ? 'Uploaded File'
                              : sub.source === 'hls'
                              ? 'HLS Stream'
                              : sub.source === 'demo'
                              ? 'Built-in Demo'
                              : 'Embedded Track'}
                          </div>
                        </div>
                        <div
                          className={`w-5 h-5 rounded-full flex items-center justify-center shrink-0 ${
                            isSelected ? 'bg-[#ff7a00] text-white' : 'border border-white/20'
                          }`}
                        >
                          {isSelected && <Check className="w-3.5 h-3.5" />}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* VLC Subtitle Sync Delay (-10s to +10s) */}
              <div className="bg-[#141c2c] border border-white/10 rounded-xl p-3">
                <div className="flex items-center justify-between mb-2">
                  <span className="text-[11px] font-bold text-slate-300 flex items-center gap-1.5">
                    <Clock className="w-3.5 h-3.5 text-sky-400" />
                    Subtitle Sync Timing Offset
                  </span>
                  <span className="font-mono text-xs font-bold text-sky-300">
                    {subtitleDelaySec > 0 ? `+${subtitleDelaySec.toFixed(2)}s` : `${subtitleDelaySec.toFixed(2)}s`}
                  </span>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => onChangeSubtitleDelay(Math.max(-15, subtitleDelaySec - 0.5))}
                    className="flex-1 py-1.5 rounded-lg bg-[#0d121d] hover:bg-white/10 border border-white/10 font-mono text-xs font-bold"
                  >
                    -0.5s
                  </button>
                  <button
                    type="button"
                    onClick={() => onChangeSubtitleDelay(Math.max(-15, subtitleDelaySec - 0.25))}
                    className="flex-1 py-1.5 rounded-lg bg-[#0d121d] hover:bg-white/10 border border-white/10 font-mono text-xs font-bold"
                  >
                    -0.25s
                  </button>
                  <button
                    type="button"
                    onClick={() => onChangeSubtitleDelay(0)}
                    className="px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/15 font-mono text-xs font-bold text-white"
                  >
                    Reset 0s
                  </button>
                  <button
                    type="button"
                    onClick={() => onChangeSubtitleDelay(Math.min(15, subtitleDelaySec + 0.25))}
                    className="flex-1 py-1.5 rounded-lg bg-[#0d121d] hover:bg-white/10 border border-white/10 font-mono text-xs font-bold"
                  >
                    +0.25s
                  </button>
                  <button
                    type="button"
                    onClick={() => onChangeSubtitleDelay(Math.min(15, subtitleDelaySec + 0.5))}
                    className="flex-1 py-1.5 rounded-lg bg-[#0d121d] hover:bg-white/10 border border-white/10 font-mono text-xs font-bold"
                  >
                    +0.5s
                  </button>
                </div>
              </div>

              {/* Subtitle Appearance (Font Size & Color) */}
              <div className="bg-[#141c2c] border border-white/10 rounded-xl p-3 grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <div className="text-[11px] font-bold text-slate-300 mb-1.5">Text Size</div>
                  <div className="grid grid-cols-4 gap-1">
                    {(
                      [
                        { id: 'sm', label: 'S' },
                        { id: 'md', label: 'M' },
                        { id: 'lg', label: 'L' },
                        { id: 'xl', label: 'XL' },
                      ] as const
                    ).map((sz) => (
                      <button
                        key={sz.id}
                        type="button"
                        onClick={() => onChangeSubtitleSize(sz.id)}
                        className={`py-1.5 rounded-lg font-bold text-xs border transition-colors ${
                          subtitleSize === sz.id
                            ? 'bg-[#ff7a00]/20 border-[#ff7a00] text-[#ffa040]'
                            : 'bg-[#0d121d] border-white/10 text-slate-300'
                        }`}
                      >
                        {sz.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <div className="text-[11px] font-bold text-slate-300 mb-1.5">Caption Color</div>
                  <div className="grid grid-cols-4 gap-1">
                    {(
                      [
                        { id: 'white', label: 'White', dot: 'bg-white' },
                        { id: 'yellow', label: 'Yellow', dot: 'bg-amber-300' },
                        { id: 'cyan', label: 'Cyan', dot: 'bg-sky-300' },
                        { id: 'green', label: 'Green', dot: 'bg-emerald-300' },
                      ] as const
                    ).map((col) => (
                      <button
                        key={col.id}
                        type="button"
                        onClick={() => onChangeSubtitleColor(col.id)}
                        className={`py-1.5 px-1.5 rounded-lg font-semibold text-[11px] border flex items-center justify-center gap-1 transition-colors ${
                          subtitleColor === col.id
                            ? 'bg-white/15 border-white text-white'
                            : 'bg-[#0d121d] border-white/10 text-slate-300'
                        }`}
                      >
                        <span className={`w-2.5 h-2.5 rounded-full ${col.dot}`} />
                        <span>{col.label}</span>
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
