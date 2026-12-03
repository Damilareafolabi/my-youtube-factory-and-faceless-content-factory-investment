import { Clock, Pause, Play, Plus, Rocket, Settings2, Sparkles } from 'lucide-react';
import { useEffect, useState } from 'react';
import { apiFetch, createChannelFromBlueprintApi, fetchAnimationBlueprintsApi } from '../lib/api';
import { AnimationBlueprint, Channel } from '../types';
import { YouTubeLaunchpadPanel } from './YouTubeLaunchpadPanel';

interface Props {
  channels: Channel[];
  onRefresh: () => void;
}

const VOICES = ['Charon', 'Puck', 'Kore', 'Fenrir', 'Zephyr'];

const NICHE_PRESETS = [
  {
    id: 'ai-business',
    label: 'AI & Business Tech',
    niche: 'AI, Business Technology, SaaS, Automation & Cybersecurity',
    target_audience: 'English-speaking professionals, founders, IT teams & decision-makers',
    categoriesText: 'AI automation, SaaS reviews, Cybersecurity, Cloud productivity, Business systems',
    voice_name: 'Charon',
    voice_tone: 'Clear, authoritative B2B technology and strategy analyst',
    visual_style: 'Executive technology visuals, system architecture motion graphics, software workflows',
    primary_color: '#3B82F6',
  },
  {
    id: 'finance-wealth',
    label: 'Wealth Mechanics (Finance)',
    niche: 'Evergreen Finance & Wealth Mechanics: Money Math, Business Case Studies, Income Systems, Saving & Risk',
    target_audience: 'International English-speaking working professionals & entrepreneurs',
    categoriesText: 'Wealth Mechanics & Money Math, Business Case Studies & Economics, Income Systems, Saving & Investing Principles, Risk Management',
    voice_name: 'Kore',
    voice_tone: 'Measured, transparent financial educator (never guarantees returns)',
    visual_style: 'Dark-mode 3D financial mechanics visuals with glowing gold (#F59E0B) and emerald (#10B981) accents',
    primary_color: '#F59E0B',
  },
  {
    id: 'ai-side-hustle-lab',
    label: 'AI Side Hustle Lab',
    niche: 'AI Workflows, Automation Systems & Digital Freelance Skills',
    target_audience: 'Creators, freelancers, solo founders, and automation builders worldwide',
    categoriesText: 'Zero-Cost AI Productivity Workflows, No-Code & API Automation Blueprints, Freelance Systems, Tool Audits, Retention Playbooks',
    voice_name: 'Puck',
    voice_tone: 'Sharp, practical automation builder and workflow architect',
    visual_style: 'Crisp dark-mode automation node maps, SaaS blueprint diagrams, violet (#8B5CF6) and cyan (#25D6CB) highlights',
    primary_color: '#8B5CF6',
  },
  {
    id: 'science-edu',
    label: 'Science & Premium Education',
    niche: 'Science Discoveries, Engineering & Deep Explanations',
    target_audience: 'Lifelong learners, students, and STEM enthusiasts globally',
    categoriesText: 'Physics & space, Modern engineering, Medical breakthroughs, Climate tech',
    voice_name: 'Zephyr',
    voice_tone: 'Curious, calm, documentary science narrator',
    visual_style: 'High-contrast scientific schematics, documentary motion graphics',
    primary_color: '#8B5CF6',
  },
  {
    id: 'african-folktales',
    label: 'African Animation & Folktales',
    niche: 'African Folktales, Animated Stories & Moral Lessons',
    niche_style: 'folktale',
    target_audience: 'Families, youth, and global fans of African cultural storytelling',
    categoriesText: 'West African folktales, Anansi & Tortoise tales, Historical legends, Moral fables',
    voice_name: 'Zephyr',
    voice_tone: 'Warm, expressive traditional African storybook narrator with clear moral lessons',
    visual_style: 'Illustrated animated cartoon storybook scenes, warm African palettes, vibrant characters',
    primary_color: '#F59E0B',
  },
  {
    id: 'cartoon-animation',
    label: 'Cartoon & Animated Lessons',
    niche: 'Original Cartoon Stories, Character Animations & Life Lessons',
    niche_style: 'animation',
    target_audience: 'Kids, families, and visual storytellers worldwide',
    categoriesText: 'Animated fables, Character adventures, Educational cartoons, Moral stories',
    voice_name: 'Puck',
    voice_tone: 'Friendly, vivid animated storyteller',
    visual_style: 'Expressive 2D/3D stylized cartoon illustration panels with kinetic camera motion',
    primary_color: '#795BFA',
  },
  {
    id: 'tutorials-coding',
    label: 'Tutorials & How-To Skills',
    niche: 'Software Walkthroughs, Practical How-To & Career Skills',
    niche_style: 'tutorial',
    target_audience: 'Students, builders, and freelancers mastering digital skills',
    categoriesText: 'Step-by-step workflows, Productivity guides, Creator tools, Career tutorials',
    voice_name: 'Fenrir',
    voice_tone: 'Crisp, structured step-by-step instructor',
    visual_style: 'Clean UI breakdown frames, step indicators, animated callouts',
    primary_color: '#25D6CB',
  },
];

export function ChannelsView({ channels, onRefresh }: Props) {
  const [showCreate, setShowCreate] = useState(false);
  const [editing, setEditing] = useState<Channel | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [blueprints, setBlueprints] = useState<AnimationBlueprint[]>([]);
  const [launchingBpId, setLaunchingBpId] = useState<string | null>(null);
  const [bpNotice, setBpNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [launchpadChannel, setLaunchpadChannel] = useState<Channel | null>(null);

  useEffect(() => {
    fetchAnimationBlueprintsApi()
      .then((res) => setBlueprints(res.blueprints || []))
      .catch(() => {});
  }, []);

  async function handleLaunchAnimationBlueprint(bp: AnimationBlueprint) {
    setLaunchingBpId(bp.id);
    setBpNotice(null);
    try {
      const res = await createChannelFromBlueprintApi({
        blueprintId: bp.id,
        productionMode: 'hybrid',
      });
      setBpNotice({
        type: 'ok',
        text: `Launched "${res.channel.name}" (${bp.nicheStyle}) with 3 ready episode ideas & peak schedule (${bp.bestPostingTimeLocal}). Head to Download Centre or Planner to produce today!`,
      });
      onRefresh();
    } catch (err) {
      setBpNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to launch animation channel.',
      });
    } finally {
      setLaunchingBpId(null);
    }
  }

  const [form, setForm] = useState({
    name: '',
    niche: '',
    niche_style: 'documentary',
    region: 'Global',
    description: '',
    target_audience: 'International English-speaking professionals and learners',
    language: 'English',
    categoriesText: '',
    voice_name: 'Charon',
    voice_tone: 'Clear, natural, authoritative documentary host',
    visual_style: 'Professional documentary visuals, software demonstrations and motion graphics',
    long_per_week: 3,
    shorts_per_week: 7,
    long_duration_min: 300,
    long_duration_max: 600,
    short_duration_min: 30,
    short_duration_max: 60,
    production_frequency: 'daily' as 'daily' | 'weekly' | 'monthly',
    preferred_time: '08:00',
    production_mode: 'economy' as 'economy' | 'hybrid' | 'veo',
    auto_schedule_enabled: false,
    primary_color: '#3B82F6',
  });

  function applyPreset(presetId: string) {
    const preset = NICHE_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    setForm((prev) => ({
      ...prev,
      niche: preset.niche,
      niche_style: (preset as { niche_style?: string }).niche_style || 'documentary',
      target_audience: preset.target_audience,
      categoriesText: preset.categoriesText,
      voice_name: preset.voice_name,
      voice_tone: preset.voice_tone,
      visual_style: preset.visual_style,
      primary_color: preset.primary_color,
    }));
  }

  function openCreate() {
    setEditing(null);
    setSaveError(null);
    setForm({
      name: '',
      niche: '',
      niche_style: 'documentary',
      region: 'Global',
      description: '',
      target_audience: 'International English-speaking professionals and learners',
      language: 'English',
      categoriesText: 'AI tools, Workflows, Tutorials',
      voice_name: 'Charon',
      voice_tone: 'Clear, natural, authoritative documentary host',
      visual_style: 'Professional documentary visuals, demonstrations and motion graphics',
      long_per_week: 3,
      shorts_per_week: 7,
      long_duration_min: 300,
      long_duration_max: 600,
      short_duration_min: 30,
      short_duration_max: 60,
      production_frequency: 'daily',
      preferred_time: '08:00',
      production_mode: 'economy',
      auto_schedule_enabled: false,
      primary_color: '#3B82F6',
    });
    setShowCreate(true);
  }

  function openEdit(ch: Channel) {
    setEditing(ch);
    setSaveError(null);
    const cats = JSON.parse(ch.categories_json || '[]') as string[];
    setForm({
      name: ch.name,
      niche: ch.niche,
      niche_style: ch.niche_style || 'documentary',
      region: ch.region || 'Global',
      description: ch.description,
      target_audience: ch.target_audience,
      language: ch.language,
      categoriesText: cats.join(', '),
      voice_name: ch.voice_name,
      voice_tone: ch.voice_tone,
      visual_style: ch.visual_style,
      long_per_week: ch.long_per_week,
      shorts_per_week: ch.shorts_per_week,
      long_duration_min: ch.long_duration_min,
      long_duration_max: ch.long_duration_max,
      short_duration_min: ch.short_duration_min,
      short_duration_max: ch.short_duration_max,
      production_frequency: ch.production_frequency,
      preferred_time: ch.preferred_time,
      production_mode: ch.production_mode,
      auto_schedule_enabled: ch.auto_schedule_enabled === 1,
      primary_color: ch.primary_color,
    });
    setShowCreate(true);
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setSaveError(null);
    try {
      const categories = form.categoriesText
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      const payload = { ...form, categories };
      if (editing) {
        await apiFetch(`/api/channels/${editing.id}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        });
      } else {
        await apiFetch('/api/channels', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
      }
      setShowCreate(false);
      onRefresh();
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : 'Unable to save channel.');
    } finally {
      setSaving(false);
    }
  }

  async function toggleStatus(ch: Channel) {
    const next = ch.status === 'active' ? 'paused' : 'active';
    await apiFetch(`/api/channels/${ch.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ status: next }),
    });
    onRefresh();
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-white/10 pb-6">
        <div>
          <h1 className="font-display text-2xl font-bold text-white">Channel Manager</h1>
          <p className="mt-1 text-sm text-zinc-400">
            TUBAMINTAI universal multi-niche channel architecture. Keep distinct audiences separate — run AI & Business, Finance, Science, Tutorials, Cartoon Animations, or Cultural Folktales independently.
          </p>
        </div>
        <button
          onClick={openCreate}
          className="inline-flex shrink-0 items-center gap-2 whitespace-nowrap rounded-lg bg-[#3B82F6] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#2563EB]"
        >
          <Plus className="h-4 w-4" />
          New Virtual Channel
        </button>
      </div>

      {/* Fast-Growing Animation Channel Blueprints */}
      {blueprints.length > 0 && (
        <div className="space-y-4 rounded-xl border border-white/10 bg-[#111115] p-5">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-3">
            <div>
              <div className="flex items-center gap-2">
                <Sparkles className="h-4 w-4 text-[#FFB86C]" />
                <h2 className="font-display text-base font-bold text-white">
                  Fast-Growing Faceless Animation Niches — Ready to Launch Today
                </h2>
              </div>
              <p className="mt-1 text-xs text-zinc-400">
                Every blueprint uses vibrant illustrated storyboards, vector explainers, Gemini AI scene art, and expressive storytelling voices (zero black backgrounds).
              </p>
            </div>
          </div>

          {bpNotice && (
            <div
              className={`rounded-lg border px-4 py-3 text-xs ${
                bpNotice.type === 'ok'
                  ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-200'
                  : 'border-red-500/30 bg-red-500/10 text-red-200'
              }`}
            >
              {bpNotice.text}
            </div>
          )}

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
            {blueprints.map((bp) => (
              <div
                key={bp.id}
                className="flex flex-col justify-between space-y-3 rounded-xl border border-white/10 bg-[#09090B] p-4"
              >
                <div className="space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <span
                      className="inline-block h-2.5 w-8 rounded-full"
                      style={{ backgroundColor: bp.primaryColor }}
                    />
                    <span className="font-mono text-[10px] font-semibold text-[#25D6CB]">
                      {bp.nicheStyle.toUpperCase()}
                    </span>
                  </div>
                  <h3 className="font-display text-sm font-bold text-white">{bp.name}</h3>
                  <p className="text-[11px] font-medium text-[#FFB86C]">{bp.growthRating}</p>
                  <p className="text-xs leading-relaxed text-zinc-300">{bp.whyItGrowsFast}</p>
                  <p className="text-[11px] text-zinc-400">
                    <strong className="text-zinc-200">Visual Style:</strong> {bp.visualRenderingApproach}
                  </p>
                  <p className="flex items-center gap-1.5 font-mono text-[11px] text-[#93C5FD]">
                    <Clock className="h-3 w-3 shrink-0" />
                    {bp.bestPostingTimeLocal}
                  </p>
                  <div className="space-y-1 border-t border-white/10 pt-2">
                    <p className="font-mono text-[10px] text-zinc-500">SAMPLE EPISODE IDEAS:</p>
                    {bp.sampleTitles.slice(0, 2).map((t, i) => (
                      <p key={i} className="truncate text-[11px] text-zinc-300">
                        · {t}
                      </p>
                    ))}
                  </div>
                </div>

                <button
                  type="button"
                  disabled={launchingBpId === bp.id}
                  onClick={() => handleLaunchAnimationBlueprint(bp)}
                  className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-[#795BFA] px-3 py-2 text-xs font-semibold text-white hover:bg-[#6A4AE8] disabled:opacity-50"
                >
                  <Plus className="h-3.5 w-3.5" />
                  {launchingBpId === bp.id ? 'Launching Channel...' : 'Launch Animation Channel'}
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {showCreate && (
        <form
          onSubmit={handleSave}
          className="space-y-5 rounded-xl border border-white/15 bg-[#111115] p-6"
        >
          <div className="flex items-center justify-between border-b border-white/10 pb-3">
            <h2 className="font-display text-base font-semibold text-white">
              {editing ? `Edit Channel — ${editing.name}` : 'Create Virtual Content Channel'}
            </h2>
            <button
              type="button"
              onClick={() => setShowCreate(false)}
              className="text-xs text-zinc-400 hover:text-white"
            >
              Cancel
            </button>
          </div>

          {!editing && (
            <div className="space-y-2 rounded-lg border border-white/10 bg-[#09090B] p-4">
              <p className="text-xs font-medium text-zinc-300">
                Quick-Fill Universal Niche Blueprint (Optional)
              </p>
              <div className="flex flex-wrap gap-2">
                {NICHE_PRESETS.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => applyPreset(preset.id)}
                    className="rounded-lg border border-white/10 bg-[#111115] px-3 py-1.5 text-xs font-medium text-zinc-200 hover:border-[#3B82F6] hover:text-white"
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div>
              <label className="block text-xs font-medium text-zinc-300">Channel Name</label>
              <input
                required
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                placeholder="e.g. African Folktales & Lessons"
                className="mt-1.5 w-full rounded-lg border border-white/10 bg-[#09090B] px-3 py-2 text-sm text-white outline-none focus:border-[#3B82F6]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-zinc-300">Primary Niche</label>
              <input
                required
                value={form.niche}
                onChange={(e) => setForm({ ...form, niche: e.target.value })}
                placeholder="e.g. Animated Storytelling & Cultural Heritage"
                className="mt-1.5 w-full rounded-lg border border-white/10 bg-[#09090B] px-3 py-2 text-sm text-white outline-none focus:border-[#3B82F6]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-zinc-300">Content Style</label>
              <select
                value={form.niche_style}
                onChange={(e) => setForm({ ...form, niche_style: e.target.value })}
                className="mt-1.5 w-full rounded-lg border border-white/10 bg-[#09090B] px-3 py-2 text-sm text-white outline-none focus:border-[#3B82F6]"
              >
                <option value="documentary">Documentary & Research</option>
                <option value="animation">Cartoon & Animation</option>
                <option value="folktale">Folktales & Moral Stories</option>
                <option value="tutorial">Tutorials & Educational</option>
                <option value="storytelling">Narrative Storytelling</option>
                <option value="custom">Custom Niche Style</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-zinc-300">Target Region</label>
              <select
                value={form.region}
                onChange={(e) => setForm({ ...form, region: e.target.value })}
                className="mt-1.5 w-full rounded-lg border border-white/10 bg-[#09090B] px-3 py-2 text-sm text-white outline-none focus:border-[#3B82F6]"
              >
                <option value="Global">Global</option>
                <option value="Africa">Africa</option>
                <option value="North America">North America</option>
                <option value="Europe">Europe</option>
                <option value="Asia-Pacific">Asia-Pacific</option>
                <option value="Latin America">Latin America</option>
              </select>
            </div>
            <div className="md:col-span-2">
              <label className="block text-xs font-medium text-zinc-300">Positioning & Description</label>
              <textarea
                rows={2}
                value={form.description}
                onChange={(e) => setForm({ ...form, description: e.target.value })}
                className="mt-1.5 w-full rounded-lg border border-white/10 bg-[#09090B] px-3 py-2 text-sm text-white outline-none focus:border-[#3B82F6]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-zinc-300">Target Audience</label>
              <input
                value={form.target_audience}
                onChange={(e) => setForm({ ...form, target_audience: e.target.value })}
                className="mt-1.5 w-full rounded-lg border border-white/10 bg-[#09090B] px-3 py-2 text-sm text-white outline-none focus:border-[#3B82F6]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-zinc-300">
                Categories (comma-separated)
              </label>
              <input
                value={form.categoriesText}
                onChange={(e) => setForm({ ...form, categoriesText: e.target.value })}
                className="mt-1.5 w-full rounded-lg border border-white/10 bg-[#09090B] px-3 py-2 text-sm text-white outline-none focus:border-[#3B82F6]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-zinc-300">Visual Style Directive</label>
              <input
                value={form.visual_style}
                onChange={(e) => setForm({ ...form, visual_style: e.target.value })}
                className="mt-1.5 w-full rounded-lg border border-white/10 bg-[#09090B] px-3 py-2 text-sm text-white outline-none focus:border-[#3B82F6]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-zinc-300">Narration Tone</label>
              <input
                value={form.voice_tone}
                onChange={(e) => setForm({ ...form, voice_tone: e.target.value })}
                className="mt-1.5 w-full rounded-lg border border-white/10 bg-[#09090B] px-3 py-2 text-sm text-white outline-none focus:border-[#3B82F6]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-zinc-300">AI Narration Voice</label>
              <select
                value={form.voice_name}
                onChange={(e) => setForm({ ...form, voice_name: e.target.value })}
                className="mt-1.5 w-full rounded-lg border border-white/10 bg-[#09090B] px-3 py-2 text-sm text-white outline-none focus:border-[#3B82F6]"
              >
                {VOICES.map((v) => (
                  <option key={v} value={v}>
                    {v}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-zinc-300">Default Production Mode</label>
              <select
                value={form.production_mode}
                onChange={(e) =>
                  setForm({ ...form, production_mode: e.target.value as 'economy' | 'hybrid' | 'veo' })
                }
                className="mt-1.5 w-full rounded-lg border border-white/10 bg-[#09090B] px-3 py-2 text-sm text-white outline-none focus:border-[#3B82F6]"
              >
                <option value="economy">Economy (Narration + Motion Graphics)</option>
                <option value="hybrid">Hybrid (Stock / AI Images + Motion)</option>
                <option value="veo">Studio Veo (Google Omni/Veo AI Clips)</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-zinc-300">Production Cadence</label>
              <select
                value={form.production_frequency}
                onChange={(e) =>
                  setForm({
                    ...form,
                    production_frequency: e.target.value as 'daily' | 'weekly' | 'monthly',
                  })
                }
                className="mt-1.5 w-full rounded-lg border border-white/10 bg-[#09090B] px-3 py-2 text-sm text-white outline-none focus:border-[#3B82F6]"
              >
                <option value="daily">Daily Autopilot</option>
                <option value="weekly">Weekly Batch</option>
                <option value="monthly">Monthly Series</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-zinc-300">Preferred Production Time (24h)</label>
              <input
                type="time"
                value={form.preferred_time}
                onChange={(e) => setForm({ ...form, preferred_time: e.target.value })}
                className="mt-1.5 w-full rounded-lg border border-white/10 bg-[#09090B] px-3 py-2 font-mono text-sm text-white outline-none focus:border-[#3B82F6]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-zinc-300">Long Videos / Week</label>
              <input
                type="number"
                min={0}
                max={14}
                value={form.long_per_week}
                onChange={(e) => setForm({ ...form, long_per_week: Number(e.target.value) })}
                className="mt-1.5 w-full rounded-lg border border-white/10 bg-[#09090B] px-3 py-2 font-mono text-sm text-white outline-none focus:border-[#3B82F6]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-zinc-300">Shorts / Week</label>
              <input
                type="number"
                min={0}
                max={21}
                value={form.shorts_per_week}
                onChange={(e) => setForm({ ...form, shorts_per_week: Number(e.target.value) })}
                className="mt-1.5 w-full rounded-lg border border-white/10 bg-[#09090B] px-3 py-2 font-mono text-sm text-white outline-none focus:border-[#3B82F6]"
              />
            </div>
            <div className="flex items-center gap-3 md:col-span-2">
              <input
                id="auto-sched"
                type="checkbox"
                checked={form.auto_schedule_enabled}
                onChange={(e) => setForm({ ...form, auto_schedule_enabled: e.target.checked })}
                className="h-4 w-4 accent-[#3B82F6]"
              />
              <label htmlFor="auto-sched" className="text-xs font-medium text-zinc-200">
                Enable Daily / Scheduled Autonomous Discovery & Production
              </label>
            </div>
          </div>

          {saveError && (
            <div className="rounded-lg border border-red-500/30 bg-red-500/10 px-4 py-2.5 text-xs text-red-200">
              {saveError}
            </div>
          )}

          <div className="flex justify-end gap-3 pt-2">
            <button
              type="button"
              onClick={() => setShowCreate(false)}
              className="rounded-lg border border-white/10 px-4 py-2 text-xs font-medium text-zinc-300 hover:bg-white/5"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="rounded-lg bg-[#3B82F6] px-5 py-2 text-xs font-semibold text-white hover:bg-[#2563EB] disabled:opacity-50"
            >
              {saving ? 'Saving...' : editing ? 'Save Channel Changes' : 'Create Channel'}
            </button>
          </div>
        </form>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {channels.map((ch) => {
          const cats = JSON.parse(ch.categories_json || '[]') as string[];
          return (
            <div
              key={ch.id}
              className="overflow-hidden rounded-xl border border-white/10 bg-[#111115]"
            >
              <div className="relative h-36 w-full bg-[#09090B]">
                <img
                  src={ch.banner_url}
                  alt={`${ch.name} banner`}
                  referrerPolicy="no-referrer"
                  className="h-full w-full object-cover opacity-75"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-[#111115] via-[#111115]/40 to-transparent" />
                <div className="absolute bottom-3 left-5 flex items-center gap-3">
                  <img
                    src={ch.logo_url}
                    alt={`${ch.name} logo`}
                    referrerPolicy="no-referrer"
                    className="h-12 w-12 rounded-lg border border-white/20 object-cover"
                  />
                  <div>
                    <h2 className="font-display text-lg font-bold text-white">{ch.name}</h2>
                    <p className="text-xs text-zinc-300">{ch.niche}</p>
                  </div>
                </div>
              </div>

              <div className="space-y-4 p-5">
                <p className="text-sm leading-relaxed text-zinc-300">{ch.description}</p>

                <div className="grid grid-cols-2 gap-3 border-y border-white/10 py-3 font-mono text-xs tabular-nums sm:grid-cols-4">
                  <div>
                    <p className="text-zinc-500">Status</p>
                    <p
                      className={`mt-0.5 font-semibold ${
                        ch.status === 'active' ? 'text-emerald-400' : 'text-amber-400'
                      }`}
                    >
                      {ch.status === 'active' ? 'ACTIVE' : 'STANDBY'}
                    </p>
                  </div>
                  <div>
                    <p className="text-zinc-500">Cadence</p>
                    <p className="mt-0.5 uppercase text-white">{ch.production_frequency}</p>
                  </div>
                  <div>
                    <p className="text-zinc-500">Weekly Mix</p>
                    <p className="mt-0.5 text-white">
                      {ch.long_per_week}L · {ch.shorts_per_week}S
                    </p>
                  </div>
                  <div>
                    <p className="text-zinc-500">Voice</p>
                    <p className="mt-0.5 text-white">{ch.voice_name}</p>
                  </div>
                </div>

                <div className="space-y-1 text-xs text-zinc-400">
                  <p>
                    <span className="font-medium text-zinc-300">Audience:</span>{' '}
                    {ch.target_audience}
                  </p>
                  <p>
                    <span className="font-medium text-zinc-300">Categories:</span>{' '}
                    {cats.join(' · ')}
                  </p>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <span className="font-mono text-xs text-zinc-400">
                    Mode: {ch.production_mode} · Auto-Schedule:{' '}
                    {ch.auto_schedule_enabled ? `ON (${ch.preferred_time})` : 'Manual'}
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => toggleStatus(ch)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 px-3 py-1.5 text-xs font-medium text-zinc-200 hover:bg-white/5"
                    >
                      {ch.status === 'active' ? (
                        <>
                          <Pause className="h-3.5 w-3.5" />
                          Set Standby
                        </>
                      ) : (
                        <>
                          <Play className="h-3.5 w-3.5" />
                          Activate
                        </>
                      )}
                    </button>
                    <button
                      onClick={() =>
                        setLaunchpadChannel((prev) => (prev?.id === ch.id ? null : ch))
                      }
                      className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium ${
                        launchpadChannel?.id === ch.id
                          ? 'border-[#25D6CB] bg-[#25D6CB]/10 text-[#25D6CB]'
                          : 'border-white/10 text-zinc-200 hover:bg-white/5'
                      }`}
                    >
                      <Rocket className="h-3.5 w-3.5" />
                      Launchpad Kit
                    </button>
                    <button
                      onClick={() => openEdit(ch)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 px-3 py-1.5 text-xs font-medium text-zinc-200 hover:bg-white/5"
                    >
                      <Settings2 className="h-3.5 w-3.5" />
                      Configure
                    </button>
                  </div>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {launchpadChannel && (
        <YouTubeLaunchpadPanel
          channel={launchpadChannel}
          onClose={() => setLaunchpadChannel(null)}
        />
      )}
    </div>
  );
}
