/**
 * $0 Zero-Risk Media Adapter Layer
 * -------------------------------------------------------------
 * Defaults strictly to $0.00/video execution (free neural TTS + local FFmpeg
 * Ken Burns + burned-in captions + BGM mixing). Paid APIs (ElevenLabs, Veo,
 * Runway) are clean optional adapter interfaces gated by environment flags.
 */

export type TtsProviderId = 'zero_cost_neural_tts' | 'elevenlabs_pro';
export type VideoEngineId = 'zero_cost_ffmpeg_ken_burns' | 'veo_pro' | 'runway_pro';

export interface TtsSynthesisRequest {
  text: string;
  voiceName: string;
  language?: string;
  speed?: number;
  outputPath: string;
}

export interface TtsSynthesisResult {
  provider: TtsProviderId;
  outputPath: string;
  costUsd: number;
}

export interface TtsAdapter {
  readonly id: TtsProviderId;
  readonly isZeroCost: boolean;
  isConfigured(): boolean;
  describe(): string;
}

export interface VideoRenderAdapter {
  readonly id: VideoEngineId;
  readonly isZeroCost: boolean;
  isConfigured(): boolean;
  describe(): string;
}

export const ZeroCostNeuralTtsAdapter: TtsAdapter = {
  id: 'zero_cost_neural_tts',
  isZeroCost: true,
  isConfigured: () => true,
  describe: () => 'Free Neural TTS / Gemini Free Tier Audio ($0.00/video)',
};

export const ElevenLabsProAdapter: TtsAdapter = {
  id: 'elevenlabs_pro',
  isZeroCost: false,
  isConfigured: () =>
    process.env.TTS_PROVIDER === 'elevenlabs' && Boolean(process.env.ELEVENLABS_API_KEY?.trim()),
  describe: () => 'ElevenLabs Pro Adapter (Optional paid upgrade via ELEVENLABS_API_KEY)',
};

export const ZeroCostFfmpegAdapter: VideoRenderAdapter = {
  id: 'zero_cost_ffmpeg_ken_burns',
  isZeroCost: true,
  isConfigured: () => true,
  describe: () => 'Local FFmpeg Ken Burns Motion + Burned Captions + BGM Mix ($0.00/video)',
};

export const VeoProAdapter: VideoRenderAdapter = {
  id: 'veo_pro',
  isZeroCost: false,
  isConfigured: () =>
    process.env.VIDEO_AI_PROVIDER === 'veo' && Boolean(process.env.GEMINI_PAID_API_KEY?.trim()),
  describe: () => 'Google Veo Pro Adapter (Optional paid upgrade via VIDEO_AI_PROVIDER=veo)',
};

export const RunwayProAdapter: VideoRenderAdapter = {
  id: 'runway_pro',
  isZeroCost: false,
  isConfigured: () =>
    process.env.VIDEO_AI_PROVIDER === 'runway' && Boolean(process.env.RUNWAY_API_KEY?.trim()),
  describe: () => 'Runway Gen Pro Adapter (Optional paid upgrade via RUNWAY_API_KEY)',
};

export function getActiveMediaStackSummary() {
  const activeTts = ElevenLabsProAdapter.isConfigured()
    ? ElevenLabsProAdapter
    : ZeroCostNeuralTtsAdapter;

  const activeVideo = VeoProAdapter.isConfigured()
    ? VeoProAdapter
    : RunwayProAdapter.isConfigured()
      ? RunwayProAdapter
      : ZeroCostFfmpegAdapter;

  return {
    zeroCostMode: activeTts.isZeroCost && activeVideo.isZeroCost,
    estimatedCostPerVideoUsd: activeTts.isZeroCost && activeVideo.isZeroCost ? 0 : 0.25,
    tts: {
      id: activeTts.id,
      isZeroCost: activeTts.isZeroCost,
      description: activeTts.describe(),
    },
    videoEngine: {
      id: activeVideo.id,
      isZeroCost: activeVideo.isZeroCost,
      description: activeVideo.describe(),
    },
    optionalProAdapters: {
      elevenlabsConfigured: ElevenLabsProAdapter.isConfigured(),
      veoConfigured: VeoProAdapter.isConfigured(),
      runwayConfigured: RunwayProAdapter.isConfigured(),
    },
  };
}
