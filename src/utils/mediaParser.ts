export interface AudioTrackInfo {
  id: string;
  index: number;
  label: string;
  language: string;
  langCode: string;
  codec: string;
  channels?: number;
  isDefault?: boolean;
  source: 'native' | 'hls' | 'container' | 'external' | 'channel';
  needsCloudTranscode?: boolean;
  externalFileId?: string;
  externalUrl?: string;
  channelMode?: 'stereo' | 'left' | 'right' | 'mono';
}

export interface SubtitleCue {
  id: string;
  start: number;
  end: number;
  text: string;
}

export interface SubtitleTrackInfo {
  id: string;
  label: string;
  language: string;
  langCode: string;
  format: 'srt' | 'vtt' | 'ass' | 'native' | 'hls' | 'embedded';
  source: 'drive' | 'local' | 'native' | 'hls' | 'embedded' | 'demo';
  fileId?: string;
  cues?: SubtitleCue[];
  nativeIndex?: number;
  hlsIndex?: number;
  codec?: string;
}

export interface ContainerProbeResult {
  container: 'mkv' | 'mp4' | 'ts' | 'unknown';
  videoCodec: string;
  isHevc: boolean;
  audioTracks: AudioTrackInfo[];
  embeddedSubtitles: SubtitleTrackInfo[];
}

const LANG_MAP: Record<string, string> = {
  en: 'English',
  eng: 'English',
  hi: 'Hindi',
  hin: 'Hindi',
  ja: 'Japanese',
  jpn: 'Japanese',
  ta: 'Tamil',
  tam: 'Tamil',
  te: 'Telugu',
  tel: 'Telugu',
  ko: 'Korean',
  kor: 'Korean',
  es: 'Spanish',
  spa: 'Spanish',
  fr: 'French',
  fre: 'French',
  fra: 'French',
  de: 'German',
  ger: 'German',
  deu: 'German',
  ru: 'Russian',
  rus: 'Russian',
  zh: 'Chinese',
  chi: 'Chinese',
  zho: 'Chinese',
  pt: 'Portuguese',
  por: 'Portuguese',
  it: 'Italian',
  ita: 'Italian',
  ar: 'Arabic',
  ara: 'Arabic',
  bn: 'Bengali',
  ben: 'Bengali',
  ml: 'Malayalam',
  mal: 'Malayalam',
  mr: 'Marathi',
  mar: 'Marathi',
  pa: 'Punjabi',
  pan: 'Punjabi',
  gu: 'Gujarati',
  guj: 'Gujarati',
  kn: 'Kannada',
  kan: 'Kannada',
  ur: 'Urdu',
  urd: 'Urdu',
  id: 'Indonesian',
  ind: 'Indonesian',
  th: 'Thai',
  tha: 'Thai',
  vi: 'Vietnamese',
  vie: 'Vietnamese',
  tr: 'Turkish',
  tur: 'Turkish',
  pl: 'Polish',
  pol: 'Polish',
  nl: 'Dutch',
  dut: 'Dutch',
  nld: 'Dutch',
  und: 'Original Audio',
  mul: 'Multi-Language',
};

export function resolveLanguageName(codeOrLabel?: string): string {
  if (!codeOrLabel) return 'Original';
  const clean = codeOrLabel.trim().toLowerCase().split(/[-_]/)[0];
  if (LANG_MAP[clean]) return LANG_MAP[clean];
  if (codeOrLabel.length > 3) {
    return codeOrLabel.charAt(0).toUpperCase() + codeOrLabel.slice(1);
  }
  return codeOrLabel.toUpperCase();
}

export function detectLanguageFromFilename(filename: string): { langCode: string; language: string } {
  const lower = filename.toLowerCase();
  const patterns: Array<{ re: RegExp; code: string; name: string }> = [
    { re: /(?:^|[._\s-[])(hin|hindi)(?:$|[._\s-\]])/i, code: 'hi', name: 'Hindi' },
    { re: /(?:^|[._\s-[])(eng|english|en)(?:$|[._\s-\]])/i, code: 'en', name: 'English' },
    { re: /(?:^|[._\s-[])(jpn|japanese|jap|ja)(?:$|[._\s-\]])/i, code: 'ja', name: 'Japanese' },
    { re: /(?:^|[._\s-[])(tam|tamil|ta)(?:$|[._\s-\]])/i, code: 'ta', name: 'Tamil' },
    { re: /(?:^|[._\s-[])(tel|telugu|te)(?:$|[._\s-\]])/i, code: 'te', name: 'Telugu' },
    { re: /(?:^|[._\s-[])(kor|korean|ko)(?:$|[._\s-\]])/i, code: 'ko', name: 'Korean' },
    { re: /(?:^|[._\s-[])(spa|spanish|es)(?:$|[._\s-\]])/i, code: 'es', name: 'Spanish' },
    { re: /(?:^|[._\s-[])(fre|fra|french|fr)(?:$|[._\s-\]])/i, code: 'fr', name: 'French' },
    { re: /(?:^|[._\s-[])(ger|deu|german|de)(?:$|[._\s-\]])/i, code: 'de', name: 'German' },
    { re: /(?:^|[._\s-[])(rus|russian|ru)(?:$|[._\s-\]])/i, code: 'ru', name: 'Russian' },
    { re: /(?:^|[._\s-[])(ara|arabic|ar)(?:$|[._\s-\]])/i, code: 'ar', name: 'Arabic' },
    { re: /(?:^|[._\s-[])(mal|malayalam|ml)(?:$|[._\s-\]])/i, code: 'ml', name: 'Malayalam' },
    { re: /(?:^|[._\s-[])(ben|bengali|bn)(?:$|[._\s-\]])/i, code: 'bn', name: 'Bengali' },
  ];
  for (const p of patterns) {
    if (p.re.test(lower)) return { langCode: p.code, language: p.name };
  }
  return { langCode: 'en', language: 'English / Default' };
}

function formatCodecName(rawCodec: string): { name: string; needsCloud: boolean } {
  const u = (rawCodec || '').toUpperCase();
  if (u.includes('EAC3') || u.includes('EC-3')) return { name: 'Dolby Digital+ (E-AC-3)', needsCloud: true };
  if (u.includes('AC3') || u.includes('AC-3')) return { name: 'Dolby AC-3', needsCloud: true };
  if (u.includes('DTS')) return { name: 'DTS Surround', needsCloud: true };
  if (u.includes('TRUEHD')) return { name: 'Dolby TrueHD', needsCloud: true };
  if (u.includes('AAC') || u.includes('MP4A')) return { name: 'AAC', needsCloud: false };
  if (u.includes('OPUS')) return { name: 'Opus', needsCloud: false };
  if (u.includes('VORBIS')) return { name: 'Vorbis', needsCloud: false };
  if (u.includes('FLAC')) return { name: 'FLAC', needsCloud: false };
  if (u.includes('MPEG/L3') || u.includes('MP3')) return { name: 'MP3', needsCloud: false };
  if (u.includes('PCM')) return { name: 'PCM', needsCloud: false };
  return { name: rawCodec || 'AAC', needsCloud: false };
}

/**
 * EBML variable-length integer reader for Matroska (.mkv / .webm) header parsing
 */
function readEbmlVint(buf: Uint8Array, offset: number, maskLength = true): { value: number; length: number } | null {
  if (offset >= buf.length) return null;
  const first = buf[offset];
  if (first === 0) return null;
  let len = 1;
  let mask = 0x80;
  while (len <= 8 && (first & mask) === 0) {
    len++;
    mask >>= 1;
  }
  if (len > 8 || offset + len > buf.length) return null;
  let val = maskLength ? (first & (mask - 1)) : first;
  for (let i = 1; i < len; i++) {
    val = val * 256 + buf[offset + i];
  }
  return { value: val, length: len };
}

function readEbmlUint(buf: Uint8Array, offset: number, size: number): number {
  let v = 0;
  const end = Math.min(buf.length, offset + size);
  for (let i = offset; i < end; i++) {
    v = v * 256 + buf[i];
  }
  return v;
}

function readEbmlString(buf: Uint8Array, offset: number, size: number): string {
  const end = Math.min(buf.length, offset + size);
  const slice = buf.subarray(offset, end);
  let actualEnd = slice.length;
  while (actualEnd > 0 && slice[actualEnd - 1] === 0) actualEnd--;
  try {
    return new TextDecoder('utf-8').decode(slice.subarray(0, actualEnd)).trim();
  } catch (_) {
    return '';
  }
}

function parseMatroskaTracks(buf: Uint8Array): ContainerProbeResult {
  const audioTracks: AudioTrackInfo[] = [];
  const embeddedSubtitles: SubtitleTrackInfo[] = [];
  let videoCodec = 'H.264';
  let isHevc = false;

  // Locate Matroska Tracks segment ID: 0x16 0x54 0xAE 0x6B
  let tracksOffset = -1;
  for (let i = 0; i < buf.length - 8; i++) {
    if (buf[i] === 0x16 && buf[i + 1] === 0x54 && buf[i + 2] === 0xAE && buf[i + 3] === 0x6B) {
      tracksOffset = i + 4;
      break;
    }
  }

  if (tracksOffset === -1) {
    return { container: 'mkv', videoCodec, isHevc, audioTracks, embeddedSubtitles };
  }

  const tracksSizeVint = readEbmlVint(buf, tracksOffset, true);
  if (!tracksSizeVint) {
    return { container: 'mkv', videoCodec, isHevc, audioTracks, embeddedSubtitles };
  }

  let cursor = tracksOffset + tracksSizeVint.length;
  const tracksEnd = Math.min(buf.length, cursor + tracksSizeVint.value);
  let audioIndex = 0;
  let subIndex = 0;

  while (cursor < tracksEnd - 2) {
    const idVint = readEbmlVint(buf, cursor, false);
    if (!idVint) break;
    cursor += idVint.length;
    const sizeVint = readEbmlVint(buf, cursor, true);
    if (!sizeVint) break;
    cursor += sizeVint.length;
    const entryEnd = Math.min(tracksEnd, cursor + sizeVint.value);

    // TrackEntry (0xAE)
    if (idVint.value === 0xAE) {
      let trackNum = 0;
      let trackType = 0;
      let flagDefault = true;
      let name = '';
      let lang = 'und';
      let codecId = '';
      let channels = 2;

      let p = cursor;
      while (p < entryEnd - 1) {
        const subId = readEbmlVint(buf, p, false);
        if (!subId) break;
        p += subId.length;
        const subSize = readEbmlVint(buf, p, true);
        if (!subSize) break;
        p += subSize.length;
        const subEnd = Math.min(entryEnd, p + subSize.value);

        switch (subId.value) {
          case 0xD7: // TrackNumber
            trackNum = readEbmlUint(buf, p, subSize.value);
            break;
          case 0x83: // TrackType (1=video, 2=audio, 17=subtitle)
            trackType = readEbmlUint(buf, p, subSize.value);
            break;
          case 0x88: // FlagDefault
            flagDefault = readEbmlUint(buf, p, subSize.value) !== 0;
            break;
          case 0x536E: // Name
            name = readEbmlString(buf, p, subSize.value);
            break;
          case 0x22B59C: // Language
          case 0x22B59D: // LanguageBCP47
            {
              const l = readEbmlString(buf, p, subSize.value);
              if (l) lang = l;
            }
            break;
          case 0x86: // CodecID
            codecId = readEbmlString(buf, p, subSize.value);
            break;
          case 0xE1: // Audio settings master
            {
              let ap = p;
              while (ap < subEnd - 1) {
                const aId = readEbmlVint(buf, ap, false);
                if (!aId) break;
                ap += aId.length;
                const aSize = readEbmlVint(buf, ap, true);
                if (!aSize) break;
                ap += aSize.length;
                if (aId.value === 0x9F) {
                  channels = readEbmlUint(buf, ap, aSize.value) || 2;
                }
                ap += aSize.value;
              }
            }
            break;
        }
        p = subEnd;
      }

      if (trackType === 1) {
        if (codecId.includes('HEVC') || codecId.includes('H265')) {
          videoCodec = 'HEVC (H.265)';
          isHevc = true;
        } else if (codecId.includes('AV1')) {
          videoCodec = 'AV1';
        } else if (codecId.includes('VP9')) {
          videoCodec = 'VP9';
        } else if (codecId.includes('AVC')) {
          videoCodec = 'H.264 (AVC)';
        }
      } else if (trackType === 2) {
        const languageName = resolveLanguageName(lang !== 'und' ? lang : name);
        const { name: prettyCodec, needsCloud } = formatCodecName(codecId);
        const chStr = channels >= 6 ? '5.1' : channels === 1 ? 'Mono' : '2.0';
        const displayLabel = name
          ? `${languageName} — ${name} (${prettyCodec} ${chStr})`
          : `${languageName} (${prettyCodec} ${chStr})`;
        audioTracks.push({
          id: `mkv_audio_${trackNum || audioIndex}`,
          index: audioIndex++,
          label: displayLabel,
          language: languageName,
          langCode: lang,
          codec: prettyCodec,
          channels,
          isDefault: flagDefault,
          source: 'container',
          needsCloudTranscode: needsCloud,
        });
      } else if (trackType === 17) {
        const languageName = resolveLanguageName(lang !== 'und' ? lang : name);
        const displayLabel = name ? `${languageName} (${name})` : `${languageName} (${codecId.replace('S_TEXT/', '')})`;
        embeddedSubtitles.push({
          id: `mkv_sub_${trackNum || subIndex}`,
          label: displayLabel,
          language: languageName,
          langCode: lang,
          format: 'embedded',
          source: 'embedded',
          codec: codecId,
          nativeIndex: subIndex++,
        });
      }
    }

    cursor = entryEnd;
  }

  return { container: 'mkv', videoCodec, isHevc, audioTracks, embeddedSubtitles };
}

function readAscii(buf: Uint8Array, offset: number, len: number): string {
  let s = '';
  for (let i = 0; i < len && offset + i < buf.length; i++) {
    s += String.fromCharCode(buf[offset + i]);
  }
  return s;
}

function readUint32BE(buf: Uint8Array, offset: number): number {
  if (offset + 4 > buf.length) return 0;
  return (
    ((buf[offset] << 24) >>> 0) +
    (buf[offset + 1] << 16) +
    (buf[offset + 2] << 8) +
    buf[offset + 3]
  );
}

function parseMp4Tracks(buf: Uint8Array): ContainerProbeResult {
  const audioTracks: AudioTrackInfo[] = [];
  const embeddedSubtitles: SubtitleTrackInfo[] = [];
  let videoCodec = 'H.264';
  let isHevc = false;
  let audioIndex = 0;
  let subIndex = 0;

  function scanBoxes(start: number, end: number) {
    let pos = start;
    while (pos + 8 <= end) {
      let size = readUint32BE(buf, pos);
      const type = readAscii(buf, pos + 4, 4);
      let headerSize = 8;
      if (size === 1 && pos + 16 <= end) {
        size = readUint32BE(buf, pos + 12);
        headerSize = 16;
      } else if (size === 0) {
        size = end - pos;
      }
      if (size < headerSize || pos + size > end) break;

      if (type === 'moov') {
        scanBoxes(pos + headerSize, pos + size);
      } else if (type === 'trak') {
        parseTrakBox(pos + headerSize, pos + size);
      }
      pos += size;
    }
  }

  function parseTrakBox(start: number, end: number) {
    let handlerType = '';
    let langCode = 'und';
    let codecFourCC = '';
    let trackName = '';

    function walkTrak(s: number, e: number) {
      let p = s;
      while (p + 8 <= e) {
        const sz = readUint32BE(buf, p);
        const tp = readAscii(buf, p + 4, 4);
        if (sz < 8 || p + sz > e) break;

        if (tp === 'mdia' || tp === 'minf' || tp === 'stbl' || tp === 'udta') {
          walkTrak(p + 8, p + sz);
        } else if (tp === 'mdhd') {
          const version = buf[p + 8];
          const langOffset = version === 1 ? p + 8 + 24 : p + 8 + 12;
          if (langOffset + 2 <= p + sz) {
            const packed = (buf[langOffset] << 8) | buf[langOffset + 1];
            const c1 = ((packed >> 10) & 0x1F) + 0x60;
            const c2 = ((packed >> 5) & 0x1F) + 0x60;
            const c3 = (packed & 0x1F) + 0x60;
            if (c1 >= 97 && c2 >= 97 && c3 >= 97) {
              langCode = String.fromCharCode(c1, c2, c3);
            }
          }
        } else if (tp === 'hdlr') {
          if (p + 16 + 4 <= p + sz) {
            handlerType = readAscii(buf, p + 16, 4);
          }
          if (p + 32 < p + sz) {
            trackName = readEbmlString(buf, p + 32, p + sz - (p + 32));
          }
        } else if (tp === 'stsd') {
          if (p + 16 + 8 <= p + sz) {
            codecFourCC = readAscii(buf, p + 16 + 4, 4).trim();
          }
        } else if (tp === 'name') {
          trackName = readEbmlString(buf, p + 8, sz - 8);
        }
        p += sz;
      }
    }

    walkTrak(start, end);

    if (handlerType === 'vide') {
      if (codecFourCC === 'hvc1' || codecFourCC === 'hev1') {
        videoCodec = 'HEVC (H.265)';
        isHevc = true;
      } else if (codecFourCC === 'av01') {
        videoCodec = 'AV1';
      }
    } else if (handlerType === 'soun') {
      const languageName = resolveLanguageName(langCode !== 'und' ? langCode : trackName);
      const { name: prettyCodec, needsCloud } = formatCodecName(codecFourCC);
      const label = trackName && trackName.length < 35
        ? `${languageName} — ${trackName} (${prettyCodec})`
        : `${languageName} (${prettyCodec})`;
      audioTracks.push({
        id: `mp4_audio_${audioIndex}`,
        index: audioIndex++,
        label,
        language: languageName,
        langCode,
        codec: prettyCodec,
        isDefault: audioIndex === 1,
        source: 'container',
        needsCloudTranscode: needsCloud,
      });
    } else if (handlerType === 'sbtl' || handlerType === 'text' || handlerType === 'subp') {
      const languageName = resolveLanguageName(langCode !== 'und' ? langCode : trackName);
      embeddedSubtitles.push({
        id: `mp4_sub_${subIndex}`,
        label: `${languageName} (${codecFourCC || 'Subtitles'})`,
        language: languageName,
        langCode,
        format: 'embedded',
        source: 'embedded',
        codec: codecFourCC,
        nativeIndex: subIndex++,
      });
    }
  }

  scanBoxes(0, buf.length);
  return { container: 'mp4', videoCodec, isHevc, audioTracks, embeddedSubtitles };
}

/**
 * Fetches the first 256KB of a media stream to inspect embedded MKV / MP4 tracks,
 * audio languages, codecs (AAC / AC-3 / E-AC-3 / DTS / HEVC), and subtitle streams.
 */
export async function probeContainerTracks(streamUrl: string): Promise<ContainerProbeResult | null> {
  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 5000);
    const res = await fetch(streamUrl, {
      headers: { Range: 'bytes=0-262143' },
      signal: controller.signal,
    });
    clearTimeout(timeout);
    if (!res.ok && res.status !== 206) return null;

    const ab = await res.arrayBuffer();
    const buf = new Uint8Array(ab);
    if (buf.length < 16) return null;

    // Check EBML magic header: 0x1A 0x45 0xDF 0xA3 (MKV / WebM)
    if (buf[0] === 0x1A && buf[1] === 0x45 && buf[2] === 0xDF && buf[3] === 0xA3) {
      return parseMatroskaTracks(buf);
    }

    // Check ISO-BMFF ftyp / moov header (MP4 / M4V / MOV)
    const boxType = readAscii(buf, 4, 4);
    if (boxType === 'ftyp' || boxType === 'moov' || boxType === 'wide' || boxType === 'free') {
      return parseMp4Tracks(buf);
    }

    return null;
  } catch (_) {
    return null;
  }
}

/**
 * Parses timestamp strings like "00:01:23,450", "01:23.450", or ASS "0:01:23.45" into seconds
 */
function parseTimestampToSec(raw: string): number {
  const clean = raw.trim().replace(',', '.');
  const parts = clean.split(':');
  if (parts.length === 3) {
    return Number(parts[0]) * 3600 + Number(parts[1]) * 60 + Number(parts[2]);
  }
  if (parts.length === 2) {
    return Number(parts[0]) * 60 + Number(parts[1]);
  }
  return Number(clean) || 0;
}

/**
 * Universal Subtitle Parser supporting .SRT, .VTT, .ASS, and .SSA formats
 */
export function parseSubtitleText(rawText: string, formatHint = 'srt'): SubtitleCue[] {
  if (!rawText) return [];
  const text = rawText.replace(/\r\n/g, '\n').replace(/\r/g, '\n').trim();
  const isAss = formatHint === 'ass' || formatHint === 'ssa' || text.includes('[Events]') || text.includes('Dialogue:');

  const cues: SubtitleCue[] = [];

  if (isAss) {
    const lines = text.split('\n');
    let idx = 0;
    for (const line of lines) {
      if (!line.startsWith('Dialogue:')) continue;
      // Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
      const parts = line.slice(9).split(',');
      if (parts.length < 10) continue;
      const start = parseTimestampToSec(parts[1]);
      const end = parseTimestampToSec(parts[2]);
      const rawContent = parts.slice(9).join(',');
      const cleanText = rawContent
        .replace(/\{[^}]*\}/g, '') // Strip ASS override tags like {\pos(x,y)}
        .replace(/\\N/g, '\n')
        .replace(/\\n/g, '\n')
        .replace(/\\h/g, ' ')
        .trim();
      if (cleanText && end > start) {
        cues.push({ id: `ass_${idx++}`, start, end, text: cleanText });
      }
    }
    return cues.sort((a, b) => a.start - b.start);
  }

  // Parse SRT or WebVTT blocks
  const blocks = text.split(/\n{2,}/);
  let idx = 0;
  for (const block of blocks) {
    const lines = block.split('\n').map((l) => l.trim()).filter(Boolean);
    if (!lines.length || lines[0].startsWith('WEBVTT') || lines[0].startsWith('NOTE')) continue;

    const arrowLineIdx = lines.findIndex((l) => l.includes('-->'));
    if (arrowLineIdx === -1) continue;

    const timeLine = lines[arrowLineIdx];
    const match = timeLine.match(/([\d:,]+(?:\.\d+)?)\s*-->\s*([\d:,]+(?:\.\d+)?)/);
    if (!match) continue;

    const start = parseTimestampToSec(match[1]);
    const end = parseTimestampToSec(match[2]);
    const cueText = lines
      .slice(arrowLineIdx + 1)
      .join('\n')
      .replace(/<[^>]+>/g, '') // strip basic HTML/VTT styling tags for clean rendering
      .replace(/\{[^}]*\}/g, '')
      .trim();

    if (cueText && end > start) {
      cues.push({ id: `cue_${idx++}`, start, end, text: cueText });
    }
  }

  return cues.sort((a, b) => a.start - b.start);
}

/**
 * Generates sample multi-language subtitle cues for the built-in Demo Cinema Stream
 */
export function getDemoSubtitles(): SubtitleTrackInfo[] {
  const enCues: SubtitleCue[] = [
    { id: 'en_1', start: 0.5, end: 5.5, text: 'DriveVLC Cinema Player — Hardware Accelerated Stream' },
    { id: 'en_2', start: 6.0, end: 12.0, text: 'Multi-track audio language switching & custom SRT/ASS subtitles active.' },
    { id: 'en_3', start: 12.5, end: 19.0, text: 'Double-tap left or right to seek ±10s, or swipe vertically to adjust volume.' },
    { id: 'en_4', start: 19.5, end: 28.0, text: 'Use the Audio & CC buttons in the player HUD to change language or boost volume up to 200%.' },
  ];
  const hiCues: SubtitleCue[] = [
    { id: 'hi_1', start: 0.5, end: 5.5, text: 'DriveVLC सिनेमा प्लेयर — हाई-डेफिनिशन स्ट्रीम में आपका स्वागत है' },
    { id: 'hi_2', start: 6.0, end: 12.0, text: 'मल्टी-ट्रैक ऑडियो भाषा बदलने और सबटाइटल (SRT/ASS) की सुविधा सक्रिय है।' },
    { id: 'hi_3', start: 12.5, end: 19.0, text: '±10 सेकंड आगे/पीछे जाने के लिए डबल-टैप करें या आवाज़ के लिए ऊपर/नीचे स्वाइप करें।' },
    { id: 'hi_4', start: 19.5, end: 28.0, text: 'भाषा बदलने या आवाज़ 200% तक बढ़ाने के लिए प्लेयर के Audio और CC बटन दबाएं।' },
  ];
  const jaCues: SubtitleCue[] = [
    { id: 'ja_1', start: 0.5, end: 5.5, text: 'DriveVLC シネマプレーヤー — ハードウェアアクセラレーション再生' },
    { id: 'ja_2', start: 6.0, end: 12.0, text: 'マルチ音声トラック切り替えとカスタム字幕（SRT / ASS / VTT）に対応しています。' },
    { id: 'ja_3', start: 12.5, end: 19.0, text: '左右ダブルタップで10秒スキップ、上下スワイプで音量を調整できます。' },
  ];

  return [
    { id: 'demo_en', label: 'English (Full Subtitles)', language: 'English', langCode: 'en', format: 'vtt', source: 'demo', cues: enCues },
    { id: 'demo_hi', label: 'Hindi • हिन्दी (Subtitles)', language: 'Hindi', langCode: 'hi', format: 'vtt', source: 'demo', cues: hiCues },
    { id: 'demo_ja', label: 'Japanese • 日本語 (Subtitles)', language: 'Japanese', langCode: 'ja', format: 'vtt', source: 'demo', cues: jaCues },
  ];
}
