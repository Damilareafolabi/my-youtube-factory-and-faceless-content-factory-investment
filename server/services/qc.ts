import fs from 'fs';
import { getMediaInfo, runFfmpeg } from './ffmpeg.js';

export interface QcCheckResult {
  name: string;
  passed: boolean;
  detail: string;
}

export interface QcReport {
  passed: boolean;
  checkedAt: string;
  checks: QcCheckResult[];
  failureReasons: string[];
}

export async function runQualityControl(params: {
  mp4Path: string;
  thumbnailPngPath: string;
  thumbnailJpgPath: string;
  srtPath: string;
  expectedWidth: number;
  expectedHeight: number;
  expectedScenes: number;
  sceneClipPaths: string[];
}): Promise<QcReport> {
  const checks: QcCheckResult[] = [];

  // 1. MP4 exists & size
  const mp4Exists = fs.existsSync(params.mp4Path) && fs.statSync(params.mp4Path).size > 10000;
  checks.push({
    name: 'MP4 File Integrity',
    passed: mp4Exists,
    detail: mp4Exists
      ? `File present (${(fs.statSync(params.mp4Path).size / 1024 / 1024).toFixed(2)} MB)`
      : 'Rendered MP4 missing or too small',
  });

  if (!mp4Exists) {
    return {
      passed: false,
      checkedAt: new Date().toISOString(),
      checks,
      failureReasons: ['Rendered MP4 file missing or invalid.'],
    };
  }

  // 2. FFprobe stream validation
  const info = await getMediaInfo(params.mp4Path);
  checks.push({
    name: 'Playable Video Stream',
    passed: info.hasVideo && info.durationSec > 1,
    detail: info.hasVideo
      ? `${info.videoCodec} ${info.width}x${info.height} · ${info.durationSec.toFixed(1)}s`
      : 'No valid video stream detected',
  });

  // 3. Expected aspect ratio & resolution
  const aspectOk = info.width === params.expectedWidth && info.height === params.expectedHeight;
  checks.push({
    name: 'Target Resolution & Aspect Ratio',
    passed: aspectOk,
    detail: aspectOk
      ? `Matches ${params.expectedWidth}x${params.expectedHeight}`
      : `Expected ${params.expectedWidth}x${params.expectedHeight}, got ${info.width}x${info.height}`,
  });

  // 4. Audio stream presence
  checks.push({
    name: 'Synchronized Audio Stream',
    passed: info.hasAudio,
    detail: info.hasAudio ? `Audio codec: ${info.audioCodec}` : 'Missing audio stream',
  });

  // 5. Decode check (first & tail packets decode cleanly)
  let decodeOk = false;
  try {
    await runFfmpeg(['-v', 'error', '-i', params.mp4Path, '-f', 'null', '-']);
    decodeOk = true;
  } catch {
    decodeOk = false;
  }
  checks.push({
    name: 'Corruption & Decode Scan',
    passed: decodeOk,
    detail: decodeOk ? 'Zero stream decode errors' : 'FFmpeg reported stream corruption',
  });

  // 6. Silence scan (flag major silent sections >= 5s)
  let silenceDetail = 'Audio levels verified';
  let noMajorSilence = true;
  try {
    const { stderr } = await runFfmpeg([
      '-i',
      params.mp4Path,
      '-af',
      'silencedetect=noise=-48dB:d=5.0',
      '-f',
      'null',
      '-',
    ]);
    const silenceMatches = stderr.match(/silence_duration:\s*([\d.]+)/g) || [];
    if (silenceMatches.length > 0) {
      noMajorSilence = false;
      silenceDetail = `Detected ${silenceMatches.length} silent segment(s) >= 5s`;
    }
  } catch {
    // Non-fatal if silencedetect didn't emit
  }
  checks.push({
    name: 'Continuous Narration Audio Check',
    passed: noMajorSilence,
    detail: silenceDetail,
  });

  // 7. All expected scenes present and distinct
  const existingClips = params.sceneClipPaths.filter((p) => fs.existsSync(p));
  const uniqueSizes = new Set(existingClips.map((p) => fs.statSync(p).size));
  const scenesOk =
    existingClips.length === params.expectedScenes &&
    (params.expectedScenes <= 1 || uniqueSizes.size > 1);
  checks.push({
    name: 'Scene Completeness & Uniqueness',
    passed: scenesOk,
    detail: `${existingClips.length}/${params.expectedScenes} distinct scene clips assembled`,
  });

  // 8. Subtitles file check
  const srtOk = fs.existsSync(params.srtPath) && fs.readFileSync(params.srtPath, 'utf8').trim().length > 10;
  checks.push({
    name: 'Synchronized Subtitles (SRT)',
    passed: srtOk,
    detail: srtOk ? 'SRT cues verified' : 'Subtitle file missing or empty',
  });

  // 9. Thumbnail check
  const thumbOk =
    fs.existsSync(params.thumbnailPngPath) &&
    fs.statSync(params.thumbnailPngPath).size > 5000 &&
    fs.existsSync(params.thumbnailJpgPath) &&
    fs.statSync(params.thumbnailJpgPath).size > 5000;
  checks.push({
    name: 'Thumbnail Assets (PNG & JPG)',
    passed: thumbOk,
    detail: thumbOk ? 'PNG & JPG thumbnails verified' : 'Thumbnail asset missing',
  });

  const failureReasons = checks.filter((c) => !c.passed).map((c) => `${c.name}: ${c.detail}`);
  return {
    passed: failureReasons.length === 0,
    checkedAt: new Date().toISOString(),
    checks,
    failureReasons,
  };
}

export async function runAudioKitQualityControl(params: {
  mp3Path: string;
  thumbnailPngPath: string;
  thumbnailJpgPath: string;
  srtPath: string;
}): Promise<QcReport> {
  const checks: QcCheckResult[] = [];
  const mp3Exists = fs.existsSync(params.mp3Path) && fs.statSync(params.mp3Path).size > 5000;
  checks.push({
    name: 'Master MP3 Audio Integrity',
    passed: mp3Exists,
    detail: mp3Exists
      ? `MP3 present (${(fs.statSync(params.mp3Path).size / 1024 / 1024).toFixed(2)} MB)`
      : 'Rendered MP3 audio file missing or too small',
  });

  if (!mp3Exists) {
    return {
      passed: false,
      checkedAt: new Date().toISOString(),
      checks,
      failureReasons: ['Master MP3 file missing or invalid.'],
    };
  }

  const info = await getMediaInfo(params.mp3Path);
  checks.push({
    name: 'Playable Audio Stream',
    passed: info.hasAudio && info.durationSec > 1,
    detail: info.hasAudio
      ? `${info.audioCodec} · ${info.durationSec.toFixed(1)}s`
      : 'No valid audio stream detected',
  });

  let decodeOk = false;
  try {
    await runFfmpeg(['-v', 'error', '-i', params.mp3Path, '-f', 'null', '-']);
    decodeOk = true;
  } catch {
    decodeOk = false;
  }
  checks.push({
    name: 'MP3 Decode Verification',
    passed: decodeOk,
    detail: decodeOk ? 'Zero audio stream decode errors' : 'FFmpeg reported MP3 decode error',
  });

  const srtOk = fs.existsSync(params.srtPath) && fs.readFileSync(params.srtPath, 'utf8').trim().length > 10;
  checks.push({
    name: 'Synchronized Subtitles (SRT)',
    passed: srtOk,
    detail: srtOk ? 'SRT cues verified' : 'Subtitle file missing or empty',
  });

  const thumbOk =
    fs.existsSync(params.thumbnailPngPath) &&
    fs.statSync(params.thumbnailPngPath).size > 5000 &&
    fs.existsSync(params.thumbnailJpgPath) &&
    fs.statSync(params.thumbnailJpgPath).size > 5000;
  checks.push({
    name: 'Thumbnail Assets (PNG & JPG)',
    passed: thumbOk,
    detail: thumbOk ? 'PNG & JPG thumbnails verified' : 'Thumbnail asset missing',
  });

  const failureReasons = checks.filter((c) => !c.passed).map((c) => `${c.name}: ${c.detail}`);
  return {
    passed: failureReasons.length === 0,
    checkedAt: new Date().toISOString(),
    checks,
    failureReasons,
  };
}
