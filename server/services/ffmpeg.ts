import { execFile } from 'child_process';
import fs from 'fs';
import path from 'path';
import { promisify } from 'util';
import { ROOT_DIR } from '../db.js';
import { renderCreativeSceneArt, renderCreativeThumbnailArt } from './visual-director.js';

const execFileAsync = promisify(execFile);

const FONT_BOLD = '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf';
const FONT_REGULAR = '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf';
const FONT_MONO = '/usr/share/fonts/truetype/jetbrains-mono/JetBrainsMono-Bold.ttf';

const STUDIO_BACKDROPS = [
  path.join(ROOT_DIR, 'src/assets/images/tech_explained_banner_1795084875232.jpg'),
  path.join(ROOT_DIR, 'src/assets/images/factory_studio_backdrop_1795084876231.jpg'),
];

export interface MediaProbeInfo {
  durationSec: number;
  width: number;
  height: number;
  hasVideo: boolean;
  hasAudio: boolean;
  videoCodec: string;
  audioCodec: string;
  fileSizeBytes: number;
}

export async function runFfmpeg(args: string[], timeoutMs = 600000): Promise<{ stdout: string; stderr: string }> {
  return execFileAsync('ffmpeg', args, { timeout: timeoutMs, maxBuffer: 1024 * 1024 * 16 });
}

export async function runFfprobe(args: string[]): Promise<{ stdout: string; stderr: string }> {
  return execFileAsync('ffprobe', args, { timeout: 30000, maxBuffer: 1024 * 1024 * 8 });
}

export async function getMediaInfo(filePath: string): Promise<MediaProbeInfo> {
  if (!fs.existsSync(filePath)) {
    throw new Error(`Media file missing: ${filePath}`);
  }
  const stat = fs.statSync(filePath);
  const { stdout } = await runFfprobe([
    '-v',
    'quiet',
    '-print_format',
    'json',
    '-show_format',
    '-show_streams',
    filePath,
  ]);
  const parsed = JSON.parse(stdout || '{}') as {
    format?: { duration?: string };
    streams?: Array<{
      codec_type?: string;
      codec_name?: string;
      width?: number;
      height?: number;
    }>;
  };
  const vStream = parsed.streams?.find((s) => s.codec_type === 'video');
  const aStream = parsed.streams?.find((s) => s.codec_type === 'audio');
  return {
    durationSec: Number(parsed.format?.duration || 0),
    width: Number(vStream?.width || 0),
    height: Number(vStream?.height || 0),
    hasVideo: Boolean(vStream),
    hasAudio: Boolean(aStream),
    videoCodec: vStream?.codec_name || '',
    audioCodec: aStream?.codec_name || '',
    fileSizeBytes: stat.size,
  };
}

function wrapText(text: string, maxCharsPerLine: number, maxLines = 4): string {
  const words = text.replace(/\s+/g, ' ').trim().split(' ');
  const lines: string[] = [];
  let current = '';
  for (const word of words) {
    if ((current + ' ' + word).trim().length <= maxCharsPerLine) {
      current = (current + ' ' + word).trim();
    } else {
      if (current) lines.push(current);
      current = word;
      if (lines.length >= maxLines - 1) break;
    }
  }
  if (current && lines.length < maxLines) {
    lines.push(current);
  }
  return lines.join('\n');
}

function escapeDrawtextPath(p: string): string {
  return p.replace(/\\/g, '/').replace(/:/g, '\\:').replace(/'/g, "\\'");
}

function hexToFfmpegColor(hex: string, alpha = 1): string {
  const clean = hex.replace('#', '').slice(0, 6);
  const valid = /^[0-9a-fA-F]{6}$/.test(clean) ? clean : '3B82F6';
  return `0x${valid}@${alpha}`;
}

export async function renderMotionGraphicsSceneClip(opts: {
  sceneNumber: number;
  totalScenes: number;
  channelName: string;
  niche?: string;
  nicheStyle?: string;
  headline: string;
  description: string;
  visualPrompt?: string;
  visualLayout?: string;
  visualTheme?: string;
  sceneBadge?: string;
  diagramPoints?: string[];
  durationSec: number;
  width: number;
  height: number;
  primaryColor: string;
  outPath: string;
  tempDir: string;
}): Promise<void> {
  fs.mkdirSync(opts.tempDir, { recursive: true });
  const sceneArtPng = path.join(opts.tempDir, `scene_art_${opts.sceneNumber}.png`);

  renderCreativeSceneArt({
    outPngPath: sceneArtPng,
    width: opts.width,
    height: opts.height,
    channelName: opts.channelName,
    niche: opts.niche || opts.channelName,
    nicheStyle: opts.nicheStyle,
    sceneNumber: opts.sceneNumber,
    totalScenes: opts.totalScenes,
    headline: opts.headline,
    description: opts.description,
    visualPrompt: opts.visualPrompt,
    visualLayout: opts.visualLayout,
    visualTheme: opts.visualTheme,
    sceneBadge: opts.sceneBadge,
    diagramPoints: opts.diagramPoints,
    accentColor: opts.primaryColor,
  });

  await renderImageMotionClip({
    imagePath: sceneArtPng,
    durationSec: opts.durationSec,
    width: opts.width,
    height: opts.height,
    sceneNumber: opts.sceneNumber,
    outPath: opts.outPath,
  });
}

export async function renderImageMotionClip(opts: {
  imagePath: string;
  durationSec: number;
  width: number;
  height: number;
  sceneNumber: number;
  outPath: string;
}): Promise<void> {
  const dur = Math.max(1.5, Number(opts.durationSec.toFixed(2)));
  const fps = 30;
  const totalFrames = Math.max(45, Math.round(dur * fps));
  const variant = opts.sceneNumber % 4;
  let zoomExpr = `min(zoom+0.0008,1.14)`;
  let xExpr = `iw/2-(iw/zoom/2)`;
  let yExpr = `ih/2-(ih/zoom/2)`;

  if (variant === 1) {
    zoomExpr = `if(eq(on,1),1.12,max(1.01,zoom-0.0007))`;
    xExpr = `iw/2-(iw/zoom/2)`;
    yExpr = `ih/2-(ih/zoom/2)`;
  } else if (variant === 2) {
    zoomExpr = `1.08`;
    xExpr = `(iw-iw/zoom)*(on/${totalFrames})`;
    yExpr = `ih/2-(ih/zoom/2)`;
  } else if (variant === 3) {
    zoomExpr = `1.08`;
    xExpr = `(iw-iw/zoom)*(1-on/${totalFrames})`;
    yExpr = `ih/2-(ih/zoom/2)`;
  }

  await runFfmpeg([
    '-y',
    '-loop',
    '1',
    '-i',
    opts.imagePath,
    '-vf',
    `scale=${Math.round(opts.width * 1.18)}:${Math.round(opts.height * 1.18)}:force_original_aspect_ratio=increase,crop=${Math.round(opts.width * 1.18)}:${Math.round(opts.height * 1.18)},zoompan=z='${zoomExpr}':x='${xExpr}':y='${yExpr}':d=${totalFrames}:s=${opts.width}x${opts.height}:fps=${fps}`,
    '-t',
    String(dur),
    '-c:v',
    'libx264',
    '-preset',
    'veryfast',
    '-crf',
    '21',
    '-pix_fmt',
    'yuv420p',
    '-an',
    opts.outPath,
  ]);
}

export async function fitVideoClipToDuration(opts: {
  inputPath: string;
  durationSec: number;
  width: number;
  height: number;
  outPath: string;
}): Promise<void> {
  const dur = Math.max(1.5, Number(opts.durationSec.toFixed(2)));
  await runFfmpeg([
    '-y',
    '-stream_loop',
    '-1',
    '-i',
    opts.inputPath,
    '-t',
    String(dur),
    '-vf',
    `scale=${opts.width}:${opts.height}:force_original_aspect_ratio=increase,crop=${opts.width}:${opts.height},fps=30,format=yuv420p`,
    '-c:v',
    'libx264',
    '-preset',
    'veryfast',
    '-crf',
    '21',
    '-an',
    opts.outPath,
  ]);
}

export async function extractMediaSegmentClip(opts: {
  inputPath: string;
  startSec: number;
  durationSec: number;
  width: number;
  height: number;
  cropMode?: 'center_zoom' | 'cinematic_fit';
  includeAudio?: boolean;
  outPath: string;
}): Promise<void> {
  const start = Math.max(0, Number(opts.startSec.toFixed(2)));
  const dur = Math.max(1.5, Number(opts.durationSec.toFixed(2)));
  const vf =
    opts.cropMode === 'cinematic_fit' && opts.height > opts.width
      ? `scale=${opts.width}:${opts.height}:force_original_aspect_ratio=decrease,pad=${opts.width}:${opts.height}:(ow-iw)/2:(oh-ih)/2:color=0x09090B,fps=30,format=yuv420p`
      : `scale=${opts.width}:${opts.height}:force_original_aspect_ratio=increase,crop=${opts.width}:${opts.height},fps=30,format=yuv420p`;

  const args = [
    '-y',
    '-ss',
    String(start),
    '-i',
    opts.inputPath,
    '-t',
    String(dur),
    '-vf',
    vf,
    '-c:v',
    'libx264',
    '-preset',
    'veryfast',
    '-crf',
    '21',
  ];
  if (opts.includeAudio) {
    args.push('-c:a', 'aac', '-b:a', '160k', '-ar', '48000', '-ac', '2');
  } else {
    args.push('-an');
  }
  args.push('-movflags', '+faststart', opts.outPath);
  await runFfmpeg(args);
}

export async function processAndMixAudio(opts: {
  sceneWavPaths: string[];
  totalDurationSec: number;
  addAmbientBed: boolean;
  outAudioPath: string;
  tempDir: string;
}): Promise<void> {
  fs.mkdirSync(opts.tempDir, { recursive: true });
  const normalizedSceneWavs: string[] = [];

  for (let i = 0; i < opts.sceneWavPaths.length; i++) {
    const src = opts.sceneWavPaths[i];
    const norm = path.join(opts.tempDir, `norm_scene_${i + 1}.wav`);
    await runFfmpeg([
      '-y',
      '-i',
      src,
      '-ar',
      '48000',
      '-ac',
      '2',
      '-af',
      'loudnorm=I=-16:TP=-1.5:LRA=11',
      norm,
    ]);
    normalizedSceneWavs.push(norm);
  }

  const concatListPath = path.join(opts.tempDir, 'audio_concat.txt');
  fs.writeFileSync(
    concatListPath,
    normalizedSceneWavs.map((p) => `file '${p.replace(/'/g, "'\\''")}'`).join('\n')
  );

  const voiceCombinedPath = path.join(opts.tempDir, 'voice_combined.wav');
  await runFfmpeg([
    '-y',
    '-f',
    'concat',
    '-safe',
    '0',
    '-i',
    concatListPath,
    '-c:a',
    'pcm_s16le',
    voiceCombinedPath,
  ]);

  if (!opts.addAmbientBed) {
    await runFfmpeg([
      '-y',
      '-i',
      voiceCombinedPath,
      '-c:a',
      'aac',
      '-b:a',
      '192k',
      opts.outAudioPath,
    ]);
    return;
  }

  const dur = Math.max(2, Number(opts.totalDurationSec.toFixed(2)));
  await runFfmpeg([
    '-y',
    '-i',
    voiceCombinedPath,
    '-f',
    'lavfi',
    '-i',
    `sine=frequency=110:sample_rate=48000:duration=${dur}`,
    '-f',
    'lavfi',
    '-i',
    `sine=frequency=165:sample_rate=48000:duration=${dur}`,
    '-filter_complex',
    `[1:a][2:a]amix=inputs=2:duration=shortest,lowpass=f=320,volume=0.035,afade=t=in:st=0:d=1.5,afade=t=out:st=${Math.max(0, dur - 1.5)}:d=1.5[bed];[0:a][bed]amix=inputs=2:duration=first:dropout_transition=2,alimiter=limit=0.95[mix]`,
    '-map',
    '[mix]',
    '-c:a',
    'aac',
    '-b:a',
    '192k',
    opts.outAudioPath,
  ]);
}

export async function convertAudioToMp3(inputPath: string, outMp3Path: string): Promise<void> {
  fs.mkdirSync(path.dirname(outMp3Path), { recursive: true });
  await runFfmpeg([
    '-y',
    '-i',
    inputPath,
    '-vn',
    '-c:a',
    'libmp3lame',
    '-b:a',
    '192k',
    '-ar',
    '44100',
    outMp3Path,
  ]);
}

function formatSrtTime(sec: number): string {
  const msTotal = Math.max(0, Math.round(sec * 1000));
  const h = Math.floor(msTotal / 3600000);
  const m = Math.floor((msTotal % 3600000) / 60000);
  const s = Math.floor((msTotal % 60000) / 1000);
  const ms = msTotal % 1000;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')},${String(ms).padStart(3, '0')}`;
}

function formatAssTime(sec: number): string {
  const csTotal = Math.max(0, Math.round(sec * 100));
  const h = Math.floor(csTotal / 360000);
  const m = Math.floor((csTotal % 360000) / 6000);
  const s = Math.floor((csTotal % 6000) / 100);
  const cs = csTotal % 100;
  return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${String(cs).padStart(2, '0')}`;
}

export function buildSynchronizedSubtitles(opts: {
  scenes: Array<{ narrationText: string; actualDurationSec: number }>;
  srtPath: string;
  vttPath: string;
  assPath: string;
  width: number;
  height: number;
}): void {
  const isVertical = opts.height > opts.width;
  const srtLines: string[] = [];
  const vttLines: string[] = ['WEBVTT', ''];
  const assEvents: string[] = [];

  let cursor = 0;
  let cueIndex = 1;

  for (const scene of opts.scenes) {
    const dur = Math.max(0.5, scene.actualDurationSec);
    const words = scene.narrationText.replace(/\s+/g, ' ').trim().split(' ').filter(Boolean);
    const wordsPerCue = isVertical ? 6 : 10;
    const chunks: string[] = [];
    for (let i = 0; i < words.length; i += wordsPerCue) {
      chunks.push(words.slice(i, i + wordsPerCue).join(' '));
    }
    if (chunks.length === 0) {
      cursor += dur;
      continue;
    }

    const totalChars = chunks.reduce((acc, c) => acc + c.length, 0) || 1;
    let sceneCursor = cursor;

    for (const chunk of chunks) {
      const chunkDur = (chunk.length / totalChars) * dur;
      const start = sceneCursor;
      const end = Math.min(cursor + dur, sceneCursor + chunkDur);

      srtLines.push(`${cueIndex}`);
      srtLines.push(`${formatSrtTime(start)} --> ${formatSrtTime(end)}`);
      srtLines.push(chunk);
      srtLines.push('');

      vttLines.push(`${formatSrtTime(start).replace(',', '.')} --> ${formatSrtTime(end).replace(',', '.')}`);
      vttLines.push(chunk);
      vttLines.push('');

      assEvents.push(
        `Dialogue: 0,${formatAssTime(start)},${formatAssTime(end)},Default,,0,0,0,,${chunk.replace(/\{|\}/g, '')}`
      );

      cueIndex++;
      sceneCursor = end;
    }

    cursor += dur;
  }

  fs.writeFileSync(opts.srtPath, srtLines.join('\n'), 'utf8');
  fs.writeFileSync(opts.vttPath, vttLines.join('\n'), 'utf8');

  const fontSize = isVertical ? 54 : 42;
  const marginV = isVertical ? 260 : 72;

  const assHeader = `[Script Info]
Title: SimeonJr YouTube Factory Captions
ScriptType: v4.00+
PlayResX: ${opts.width}
PlayResY: ${opts.height}
WrapStyle: 0

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Default,DejaVu Sans,${fontSize},&H00FFFFFF,&H003B82F6,&H0009090B,&H8009090B,-1,0,0,0,100,100,0,0,3,3,1,2,60,60,${marginV},1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
`;

  fs.writeFileSync(opts.assPath, assHeader + assEvents.join('\n') + '\n', 'utf8');
}

export async function assembleFinalVideo(opts: {
  sceneClips: string[];
  masterAudioPath: string;
  assPath: string;
  srtPath: string;
  burnCaptions: boolean;
  outMp4Path: string;
  tempDir: string;
}): Promise<void> {
  fs.mkdirSync(opts.tempDir, { recursive: true });
  const concatList = path.join(opts.tempDir, 'video_concat.txt');
  fs.writeFileSync(
    concatList,
    opts.sceneClips.map((p) => `file '${p.replace(/'/g, "'\\''")}'`).join('\n')
  );

  const rawVideoOnly = path.join(opts.tempDir, 'video_combined_raw.mp4');
  await runFfmpeg([
    '-y',
    '-f',
    'concat',
    '-safe',
    '0',
    '-i',
    concatList,
    '-c',
    'copy',
    rawVideoOnly,
  ]);

  const args = ['-y', '-i', rawVideoOnly, '-i', opts.masterAudioPath, '-i', opts.srtPath];

  if (opts.burnCaptions && fs.existsSync(opts.assPath)) {
    const escapedAss = escapeDrawtextPath(opts.assPath);
    args.push('-vf', `ass='${escapedAss}'`);
    args.push('-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-pix_fmt', 'yuv420p');
  } else {
    args.push('-c:v', 'copy');
  }

  args.push(
    '-map',
    '0:v:0',
    '-map',
    '1:a:0',
    '-map',
    '2:0',
    '-c:a',
    'copy',
    '-c:s',
    'mov_text',
    '-metadata:s:s:0',
    'language=eng',
    '-shortest',
    '-movflags',
    '+faststart',
    opts.outMp4Path
  );

  await runFfmpeg(args, 900000);
}

export async function generateThumbnails(opts: {
  title: string;
  channelName: string;
  niche?: string;
  nicheStyle?: string;
  primaryColor: string;
  backdropImagePath?: string;
  isVertical: boolean;
  outPngPath: string;
  outJpgPath: string;
  tempDir: string;
}): Promise<void> {
  fs.mkdirSync(opts.tempDir, { recursive: true });
  const width = opts.isVertical ? 1080 : 1280;
  const height = opts.isVertical ? 1920 : 720;

  if (opts.backdropImagePath && fs.existsSync(opts.backdropImagePath)) {
    const kickerFile = path.join(opts.tempDir, 'thumb_kicker.txt');
    const titleFile = path.join(opts.tempDir, 'thumb_title.txt');
    fs.writeFileSync(kickerFile, opts.channelName.toUpperCase());
    fs.writeFileSync(titleFile, wrapText(opts.title, opts.isVertical ? 16 : 22, 3));

    const accent = hexToFfmpegColor(opts.primaryColor || '#3B82F6', 1.0);
    const padX = opts.isVertical ? 84 : 88;
    const titleFontSize = opts.isVertical ? 78 : 74;

    await runFfmpeg([
      '-y',
      '-i',
      opts.backdropImagePath,
      '-filter_complex',
      `[0:v]scale=${width}:${height}:force_original_aspect_ratio=increase,crop=${width}:${height},eq=brightness=-0.04:contrast=1.16:saturation=1.18[bg];` +
        `[bg]drawbox=x=0:y=${opts.isVertical ? 540 : 140}:w=iw:h=${opts.isVertical ? 680 : 440}:color=0x0B1026@0.48:t=fill,` +
        `drawbox=x=0:y=0:w=16:h=ih:color=${accent}:t=fill,` +
        `drawbox=x=${padX}:y=${opts.isVertical ? 600 : 168}:w=110:h=8:color=${accent}:t=fill,` +
        `drawtext=fontfile='${FONT_MONO}':textfile='${escapeDrawtextPath(kickerFile)}':x=${padX}:y=${opts.isVertical ? 640 : 204}:fontsize=28:fontcolor=0x93C5FD,` +
        `drawtext=fontfile='${FONT_BOLD}':textfile='${escapeDrawtextPath(titleFile)}':x=${padX}:y=${opts.isVertical ? 710 : 268}:fontsize=${titleFontSize}:fontcolor=0xFFFFFF:line_spacing=18:shadowcolor=0x000000@0.85:shadowx=3:shadowy=4[outv]`,
      '-map',
      '[outv]',
      '-frames:v',
      '1',
      opts.outPngPath,
    ]);
  } else {
    renderCreativeThumbnailArt({
      outPngPath: opts.outPngPath,
      width,
      height,
      title: opts.title,
      channelName: opts.channelName,
      niche: opts.niche || opts.channelName,
      nicheStyle: opts.nicheStyle,
    });
  }

  await runFfmpeg(['-y', '-i', opts.outPngPath, '-q:v', '2', opts.outJpgPath]);
}

export async function splitWavIntoSceneSegments(opts: {
  combinedWavPath: string;
  sceneWordCounts: number[];
  outWavPaths: string[];
}): Promise<number[]> {
  if (opts.outWavPaths.length === 1) {
    fs.copyFileSync(opts.combinedWavPath, opts.outWavPaths[0]);
    const info = await getMediaInfo(opts.outWavPaths[0]);
    return [Math.max(2.0, info.durationSec)];
  }

  const info = await getMediaInfo(opts.combinedWavPath);
  const totalDur = Math.max(2.0, info.durationSec);
  const totalWords = opts.sceneWordCounts.reduce((a, b) => a + Math.max(1, b), 0) || 1;

  // Detect natural pauses between scenes
  const silences: number[] = [];
  try {
    const { stderr } = await runFfmpeg([
      '-i',
      opts.combinedWavPath,
      '-af',
      'silencedetect=noise=-40dB:d=0.32',
      '-f',
      'null',
      '-',
    ]);
    const lines = stderr.split('\n');
    for (const line of lines) {
      const m = line.match(/silence_end:\s*([\d.]+)\s*\|\s*silence_duration:\s*([\d.]+)/);
      if (m) {
        const end = Number(m[1]);
        const dur = Number(m[2]);
        silences.push(Math.max(0, end - dur / 2));
      }
    }
  } catch {
    // fallback to proportional boundaries
  }

  const cutPoints: number[] = [0];
  let accumWords = 0;
  for (let i = 0; i < opts.sceneWordCounts.length - 1; i++) {
    accumWords += Math.max(1, opts.sceneWordCounts[i]);
    const target = (accumWords / totalWords) * totalDur;
    const prev = cutPoints[cutPoints.length - 1];
    // Snap to closest detected silence within +/- 3.5s of proportional target
    let best = target;
    let bestDist = 3.5;
    for (const s of silences) {
      if (s > prev + 1.2 && s < totalDur - 1.2) {
        const d = Math.abs(s - target);
        if (d < bestDist) {
          bestDist = d;
          best = s;
        }
      }
    }
    cutPoints.push(Math.max(prev + 1.0, Math.min(totalDur - 1.0, best)));
  }
  cutPoints.push(totalDur);

  const durations: number[] = [];
  for (let i = 0; i < opts.outWavPaths.length; i++) {
    const start = cutPoints[i];
    const end = cutPoints[i + 1];
    const segDur = Math.max(1.5, end - start);
    await runFfmpeg([
      '-y',
      '-i',
      opts.combinedWavPath,
      '-ss',
      start.toFixed(3),
      '-t',
      segDur.toFixed(3),
      '-c:a',
      'pcm_s16le',
      opts.outWavPaths[i],
    ]);
    durations.push(segDur);
  }
  return durations;
}

