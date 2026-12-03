# TUBAMINTAI — $0 Zero-Risk Autonomous AI YouTube Video Factory

A modular, production-ready AI YouTube Video Factory and Growth Co-Pilot supporting **3 pre-seeded Brand Channels** (`Wealth Mechanics`, `TECH EXPLAINED`, `AI SIDE HUSTLE LAB`) plus **any custom niche** entered by multi-tenant SaaS creators.

## $0 Zero-Risk Architecture
- **AI Brain ($0/mo):** Google Gemini Free Tier (`GEMINI_FREE_MODEL`, Structured JSON Output + rate-limit fallback).
- **Voice & Video Rendering ($0.00/video):** Free Neural TTS + local `FFmpeg` Ken Burns motion, burned-in captions, and audio mixing (clean adapter interfaces in `src/services/mediaAdapters.ts` to optionally enable ElevenLabs, Veo, or Runway later).
- **Database ($0/mo):** Local persistent SQLite (`data/factory.db`) with `DATABASE_URL` abstraction ready for PostgreSQL/Supabase.
- **YouTube Studio Launchpad:** Generates `800x800` Profile PNG, `2048x1152` Channel Banner PNG (1235×338 safe zone), `150x150` transparent Watermark PNG, 5 clean `@Handle` suggestions, SEO descriptions, upload defaults (`madeForKids: false`), and an interactive Studio checklist.
- **YouTube Analytics & Self-Optimizing AI Loop:** Syncs `youtubeAnalytics.reports.query` (`7d`, `28d`, `90d`), activates a 5-day Cold-Start Discovery Strategy when `< 50` views, includes **Ask Studio AI Advisor**, and feeds winning/retired angles back into Gemini.
- **SaaS Billing & Admin Bypass:** Webhook endpoints for Paystack (NGN), LemonSqueezy (USD), and Stripe (USD), plus `users.is_admin` bypass so owner channels run without credit deductions.

## Quick Start (VS Code / Local)
```bash
npm install
cp .env.example .env
# Add GEMINI_API_KEY (and optional YOUTUBE_CLIENT_ID / YOUTUBE_CLIENT_SECRET) to .env
npm run dev
```
- Full Studio SPA: `http://localhost:3000/`
- Lightweight Autopilot Ops Console: `http://localhost:3000/dashboard.html`
- Health Check (SQLite + FFmpeg + Gemini): `http://localhost:3000/api/health`
- Brand Account OAuth2 Connect: `http://localhost:3000/auth/youtube`

## Production Build & Docker
```bash
npm run build
npm start
```
Or run with Docker:
```bash
docker build -t tubamintai-factory .
docker run -p 3000:3000 --env-file .env tubamintai-factory
```
