# GitHub Copilot Instructions — TUBAMINTAI Autonomous AI YouTube Video Factory

## Architecture & $0 Zero-Risk Money Plan
- **AI Engine (`/src/services/aiEngine.ts`, `/server/services/gemini.ts`)**: Always default to Gemini Free Tier (`GEMINI_FREE_MODEL || 'gemini-4-hydrogen'` with `gemini-3.1-flash-lite` fallback) and Structured JSON Output (`responseSchema`). Never replace with expensive paid models by default.
- **$0 Media Rendering (`/src/services/mediaAdapters.ts`, `/server/services/ffmpeg.ts`)**: Keep free Neural TTS + local FFmpeg Ken Burns motion, burned-in captions, and BGM mixing as the `$0.00/video` default. Paid providers (`ElevenLabs`, `Veo`, `Runway`) must remain isolated behind optional adapter interfaces.
- **Database (`/src/db/index.ts`, `/server/db.ts`)**: Default to local SQLite (`data/factory.db`). Always use parameterized SQL queries (`?`). Keep `DATABASE_URL` abstractions clean for future PostgreSQL/Supabase migration.
- **No Mock Analytics**: Never invent or randomize YouTube Analytics metrics (views, watchTimeHours, CTR, subscribers). When `< 50` views or disconnected, fall back strictly to `coldStartMode: true`.

## YMYL & YouTube Policy Safety Rules
- **Finance / Wealth Mechanics**: Never recommend specific stocks, tickers, or crypto tokens to buy or sell, and never promise guaranteed returns. Frame everything as timeless USD ($) financial education.
- **Self-Optimizing AI Loop**: `buildChannelOptimizationContext(channel)` injects `brand_bible_json` and `analytics_strategy_json` into topic research and script generation. Preserve this hook when adding new prompt builders.

## Folder Conventions
- `/src/db` — SQLite/Postgres repository & OAuth token persistence (`is_admin` bypass supported)
- `/src/services` — Modular AI Engine, YouTube OAuth/Uploader, Media Adapters, Cross-Platform Promotion
- `/src/workers` — 7-to-1 refill worker & due upload dispatcher with exponential backoff
- `/src/routes` — Standalone `/auth/youtube`, `/api/autopilot/*`, and Paystack/LemonSqueezy/Stripe webhooks
- `/server` — Core Express API, FFmpeg pipeline, Launchpad SVG-to-PNG generator (`@resvg/resvg-js`), and YouTube Analytics Co-Pilot
- `/public/dashboard.html` — Lightweight standalone ops console (NEVER create `/public/index.html`, which would overwrite Vite's React SPA `dist/index.html`).
