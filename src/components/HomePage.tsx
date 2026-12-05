import React from 'react';
import { Page } from '../types';
import {
  Sparkles,
  Trash2,
  BarChart3,
  BookOpen,
  ArrowRight,
  CheckCircle2,
  AlertTriangle,
  Cpu,
  Camera,
  Recycle,
  Bell,
  Database,
  Layers,
  Leaf,
  ShieldCheck,
  TrendingUp,
  MapPin,
  KeyRound,
  Truck,
} from 'lucide-react';
import { useTranslation } from '../contexts/LanguageContext';
import { useAuth } from '../contexts/AuthContext';

interface HomePageProps {
  onNavigate: (page: Page) => void;
}

export const HomePage: React.FC<HomePageProps> = ({ onNavigate }) => {
  const { t } = useTranslation();
  const { user } = useAuth();
  const reportTarget: Page = user ? 'citizen' : 'auth';

  const workflowSteps = [
    {
      num: '01',
      title: 'AI Classification',
      subtitle: 'Gemini Vision Sorting',
      desc: 'Classify waste images into Plastic, Paper, Metal, Glass, Organic/Wet Waste, or Other and match registered active bins.',
      icon: Camera,
      target: 'classifier' as Page,
    },
    {
      num: '02',
      title: 'Bin Telemetry',
      subtitle: 'IoT & Manual Readings',
      desc: 'Track real bin fill levels from authenticated ultrasonic sensors (x-sensor-api-key) or verified worker field inspections.',
      icon: Trash2,
      target: 'monitor' as Page,
    },
    {
      num: '03',
      title: 'Threshold Alerts',
      subtitle: 'Deduplicated Notifications',
      desc: 'Trigger real backend notifications at 80–99% High Fill, 100% Critical Full, and stale/offline sensor heartbeats.',
      icon: Bell,
      target: 'notifications' as Page,
    },
    {
      num: '04',
      title: 'Worker Dispatch',
      subtitle: 'Photo Verification Loop',
      desc: 'Administrators assign workers who accept tasks, capture before/after photos, and record verified remaining capacity.',
      icon: Truck,
      target: (user?.role === 'collector' ? 'collector' : 'admin') as Page,
    },
    {
      num: '05',
      title: 'Audit & PDF Export',
      subtitle: 'Persistent Database',
      desc: 'Commit every reading, collection cycle, and clearance event to SQLite with per-user read tracking and monthly PDF reporting.',
      icon: Database,
      target: 'dashboard' as Page,
    },
  ];

  const keyFeatures = [
    {
      title: 'Gemini AI Waste Classifier',
      desc: 'Identifies waste materials server-side via @google/genai, logs history in SQLite, and guides disposal to the matching registered bin.',
      icon: Sparkles,
      color: 'text-emerald-600 bg-emerald-50 border-emerald-100',
      page: 'classifier' as Page,
      action: 'Open Classifier',
    },
    {
      title: 'IoT & Field Bin Monitor',
      desc: 'Supports live ultrasonic sensor HTTP ingestion, manual worker verification, and clearly labeled optical visual fill estimation.',
      icon: Cpu,
      color: 'text-blue-600 bg-blue-50 border-blue-100',
      page: 'monitor' as Page,
      action: 'Open Bin Monitor',
    },
    {
      title: 'Real-Time Notification Center',
      desc: 'Server-Sent Events stream capacity alerts, sensor offline notices, and collection completions with per-user read status.',
      icon: Bell,
      color: 'text-rose-600 bg-rose-50 border-rose-100',
      page: 'notifications' as Page,
      action: 'Open Notifications',
    },
    {
      title: 'Worker Photo Verification',
      desc: 'Collection workers record acceptance, start time, before/after images, and actual remaining bin capacity before closing tasks.',
      icon: Truck,
      color: 'text-teal-600 bg-teal-50 border-teal-100',
      page: 'collector' as Page,
      action: 'Worker Portal',
    },
    {
      title: 'Admin Fleet & PDF Reports',
      desc: 'Register bins, manage workers, dispatch collections, audit operational logs, and export database-driven monthly PDF reports.',
      icon: ShieldCheck,
      color: 'text-indigo-600 bg-indigo-50 border-indigo-100',
      page: 'admin' as Page,
      action: 'Admin Console',
    },
    {
      title: 'Operational Analytics',
      desc: 'Live database dashboards tracking active fleet fill, waste stream distribution, alert load, and completed cleanups.',
      icon: BarChart3,
      color: 'text-amber-600 bg-amber-50 border-amber-100',
      page: 'dashboard' as Page,
      action: 'View Analytics',
    },
  ];

  return (
    <div className="space-y-16 pb-16">
      <section className="relative overflow-hidden bg-gradient-to-b from-emerald-50/70 via-slate-50 to-white pt-12 sm:pt-16 pb-12 border-b border-slate-200">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="max-w-3xl mx-auto text-center space-y-6">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-lg bg-emerald-50 text-emerald-800 text-xs font-semibold border border-emerald-200">
              <Leaf className="w-3.5 h-3.5 text-emerald-600" />
              <span>{t('homeBadge')}</span>
            </div>

            <div className="space-y-3">
              <h1 className="text-4xl sm:text-5xl lg:text-6xl font-extrabold tracking-tight text-slate-900">
                {t('homeTitle')}
              </h1>
              <p className="text-xl sm:text-2xl font-semibold text-slate-700 tracking-tight">
                {t('homeTagline')}
              </p>
            </div>

            <p className="text-base sm:text-lg text-slate-600 leading-relaxed max-w-2xl mx-auto">
              {t('homeDesc')}
            </p>

            <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
              <button
                id="btn-home-classify"
                onClick={() => onNavigate('classifier')}
                className="px-6 py-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-sm shadow-sm transition-all flex items-center gap-2 cursor-pointer"
              >
                <Sparkles className="w-4 h-4" />
                <span>{t('homeCtaClassify')}</span>
              </button>

              <button
                id="btn-home-check-bin"
                onClick={() => onNavigate('monitor')}
                className="px-6 py-3 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-semibold text-sm shadow-sm transition-all flex items-center gap-2 cursor-pointer"
              >
                <Trash2 className="w-4 h-4" />
                <span>{t('homeCtaBin')}</span>
              </button>

              <button
                id="btn-home-report"
                onClick={() => onNavigate(reportTarget)}
                className="px-6 py-3 rounded-xl bg-white hover:bg-slate-50 text-slate-800 border border-slate-300 font-semibold text-sm shadow-xs transition-all flex items-center gap-2 cursor-pointer"
              >
                <MapPin className="w-4 h-4 text-emerald-600" />
                <span>{t('homeCtaReport')}</span>
              </button>

              <button
                id="btn-home-dashboard"
                onClick={() => onNavigate('dashboard')}
                className="px-6 py-3 rounded-xl bg-white hover:bg-slate-50 text-slate-800 border border-slate-300 font-semibold text-sm shadow-xs transition-all flex items-center gap-2 cursor-pointer"
              >
                <BarChart3 className="w-4 h-4 text-blue-600" />
                <span>{t('homeCtaDashboard')}</span>
              </button>

              {!user && (
                <button
                  id="btn-home-login"
                  onClick={() => onNavigate('auth')}
                  className="px-5 py-3 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-300 font-semibold text-sm shadow-xs transition-all flex items-center gap-2 cursor-pointer"
                >
                  <KeyRound className="w-4 h-4 text-emerald-600" />
                  <span>{t('homeCtaLogin')}</span>
                </button>
              )}
            </div>

            <div className="pt-4 flex flex-wrap items-center justify-center gap-5 text-xs font-medium text-slate-500">
              <span className="flex items-center gap-1.5">
                <CheckCircle2 className="w-4 h-4 text-emerald-600" /> SQLite Persistent Backend
              </span>
              <span className="flex items-center gap-1.5">
                <CheckCircle2 className="w-4 h-4 text-emerald-600" /> Role-Based Operations
              </span>
              <span className="flex items-center gap-1.5">
                <CheckCircle2 className="w-4 h-4 text-emerald-600" /> SSE Live Alerts &amp; Audit Trail
              </span>
            </div>
          </div>
        </div>
      </section>

      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-8 items-stretch">
          <div className="bg-white rounded-2xl border border-slate-200 p-7 sm:p-8 shadow-xs flex flex-col justify-between">
            <div className="space-y-4">
              <div className="inline-flex items-center gap-2 px-3 py-1 rounded-lg bg-rose-50 text-rose-700 text-xs font-bold border border-rose-200">
                <AlertTriangle className="w-3.5 h-3.5 text-rose-600" />
                <span>Operational Challenges</span>
              </div>
              <h2 className="text-2xl font-bold text-slate-900 tracking-tight">
                {t('homeProblemTitle')}
              </h2>
              <p className="text-slate-600 text-sm sm:text-base leading-relaxed">
                Unverified pickup schedules, unmonitored bin fill levels, and mis-segregation at disposal points cause bin overflows and stream contamination.
              </p>

              <div className="space-y-2.5 pt-2">
                <div className="flex items-start gap-3 text-xs sm:text-sm text-slate-700">
                  <div className="w-5 h-5 rounded-full bg-rose-100 text-rose-700 flex items-center justify-center shrink-0 mt-0.5 font-bold">1</div>
                  <p><strong>Mis-Segregation at Source:</strong> Wet organic scraps thrown into dry paper or plastic bins spoil recoverable material streams.</p>
                </div>
                <div className="flex items-start gap-3 text-xs sm:text-sm text-slate-700">
                  <div className="w-5 h-5 rounded-full bg-rose-100 text-rose-700 flex items-center justify-center shrink-0 mt-0.5 font-bold">2</div>
                  <p><strong>Overflowing Bins Without Alerts:</strong> Bins hit 100% capacity unnoticed when telemetry and alert thresholds are disconnected from dispatch.</p>
                </div>
                <div className="flex items-start gap-3 text-xs sm:text-sm text-slate-700">
                  <div className="w-5 h-5 rounded-full bg-rose-100 text-rose-700 flex items-center justify-center shrink-0 mt-0.5 font-bold">3</div>
                  <p><strong>Unverified Pickups:</strong> Without before/after photos and measured post-collection capacity, clearance accountability breaks down.</p>
                </div>
              </div>
            </div>

            <div className="mt-6 pt-4 border-t border-slate-100 flex items-center gap-2 text-xs text-rose-600 font-semibold">
              <TrendingUp className="w-4 h-4" />
              <span>Real capacity tracking and photo-verified worker closure prevent recurring overflows</span>
            </div>
          </div>

          <div className="bg-white rounded-2xl border border-slate-200 p-7 sm:p-8 shadow-xs flex flex-col justify-between">
            <div className="space-y-4">
              <div className="inline-flex items-center gap-2 px-3 py-1 rounded-lg bg-emerald-50 text-emerald-800 text-xs font-bold border border-emerald-200">
                <Recycle className="w-3.5 h-3.5 text-emerald-600" />
                <span>Integrated Architecture</span>
              </div>
              <h2 className="text-2xl font-bold text-slate-900 tracking-tight">
                {t('homeSolutionTitle')}
              </h2>
              <p className="text-slate-600 text-sm sm:text-base leading-relaxed">
                SmartWaste AI unifies Gemini AI sorting, authenticated bin capacity telemetry, backend alert thresholds, and verified worker collection into one database-backed workflow.
              </p>

              <div className="space-y-2.5 pt-2">
                <div className="flex items-start gap-3 text-xs sm:text-sm text-slate-700">
                  <div className="w-5 h-5 rounded-full bg-emerald-100 text-emerald-800 flex items-center justify-center shrink-0 mt-0.5 font-bold">✓</div>
                  <p><strong>Registered Smart Bin Inventory:</strong> Administrators register physical bins, link optional ultrasonic sensor IDs, and assign zones and workers.</p>
                </div>
                <div className="flex items-start gap-3 text-xs sm:text-sm text-slate-700">
                  <div className="w-5 h-5 rounded-full bg-emerald-100 text-emerald-800 flex items-center justify-center shrink-0 mt-0.5 font-bold">✓</div>
                  <p><strong>Honest Telemetry Sourcing:</strong> Every reading specifies whether capacity came from an IoT sensor, manual inspection, or AI visual estimate.</p>
                </div>
                <div className="flex items-start gap-3 text-xs sm:text-sm text-slate-700">
                  <div className="w-5 h-5 rounded-full bg-emerald-100 text-emerald-800 flex items-center justify-center shrink-0 mt-0.5 font-bold">✓</div>
                  <p><strong>Closed-Loop Verification:</strong> Worker completion requires before/after images and actual remaining fill %, closing alerts and writing immutable history.</p>
                </div>
              </div>
            </div>

            <div className="mt-6 pt-4 border-t border-slate-100 flex items-center gap-2 text-xs text-emerald-700 font-semibold">
              <ShieldCheck className="w-4 h-4" />
              <span>Scrypt-hashed sessions, role-based access control, and full audit logging</span>
            </div>
          </div>
        </div>
      </section>

      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="bg-slate-900 text-white rounded-3xl p-8 sm:p-12 shadow-md">
          <div className="max-w-3xl mb-10">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-lg bg-emerald-950 text-emerald-400 text-xs font-semibold border border-emerald-800 mb-3">
              <Layers className="w-3.5 h-3.5" />
              <span>Operational Architecture</span>
            </div>
            <h2 className="text-3xl font-extrabold tracking-tight text-white">
              {t('homeWorkflowTitle')}
            </h2>
            <p className="text-slate-400 text-sm sm:text-base mt-2">
              Classification → Registered Bin → Capacity Monitoring → Alert → Assignment → Verified Collection → Closure
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-5 gap-4">
            {workflowSteps.map((step) => {
              const StepIcon = step.icon;
              return (
                <button
                  key={step.num}
                  type="button"
                  onClick={() => onNavigate(step.target)}
                  className="flex flex-col text-left bg-slate-800/80 border border-slate-700/80 rounded-2xl p-5 hover:border-emerald-500 hover:bg-slate-800 transition-all cursor-pointer group focus:outline-none focus:ring-2 focus:ring-emerald-500"
                >
                  <div className="flex items-center justify-between mb-3 w-full">
                    <span className="text-xs font-bold font-mono px-2 py-0.5 rounded bg-slate-700 text-emerald-400 group-hover:bg-emerald-500 group-hover:text-slate-950 transition-colors">
                      {step.num}
                    </span>
                  </div>

                  <div className="w-10 h-10 rounded-xl bg-slate-700/60 flex items-center justify-center text-emerald-400 mb-3">
                    <StepIcon className="w-5 h-5" />
                  </div>

                  <h3 className="font-bold text-white text-base tracking-tight mb-1 group-hover:text-emerald-300">
                    {step.title}
                  </h3>
                  <p className="text-xs font-semibold text-emerald-400 mb-2">
                    {step.subtitle}
                  </p>
                  <p className="text-xs text-slate-400 leading-relaxed mt-auto">
                    {step.desc}
                  </p>

                  <div className="mt-3 pt-2 border-t border-slate-700/50 w-full flex items-center justify-between text-[11px] text-emerald-400/80 font-medium">
                    <span>Open Module</span>
                    <span>→</span>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </section>

      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="text-center max-w-2xl mx-auto mb-10 space-y-2">
          <span className="text-xs font-bold uppercase tracking-wider text-emerald-700">
            System Capabilities
          </span>
          <h2 className="text-3xl font-extrabold tracking-tight text-slate-900">
            {t('homeFeaturesTitle')}
          </h2>
          <p className="text-slate-600 text-sm sm:text-base">
            Every view reads directly from live SQLite persistence and real-time Server-Sent Events.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {keyFeatures.map((feat) => {
            const Icon = feat.icon;
            return (
              <div
                key={feat.title}
                className="bg-white rounded-2xl border border-slate-200 p-6 shadow-xs hover:shadow-sm hover:border-slate-300 transition-all flex flex-col justify-between"
              >
                <div>
                  <div className={`w-12 h-12 rounded-xl flex items-center justify-center mb-4 border ${feat.color}`}>
                    <Icon className="w-6 h-6" />
                  </div>
                  <h3 className="text-lg font-bold text-slate-900 tracking-tight mb-2">
                    {feat.title}
                  </h3>
                  <p className="text-sm text-slate-600 leading-relaxed">
                    {feat.desc}
                  </p>
                </div>

                <div className="mt-6 pt-4 border-t border-slate-100 flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-500">
                    {feat.action}
                  </span>
                  <button
                    onClick={() => onNavigate(feat.page)}
                    className="p-1.5 rounded-lg text-emerald-600 hover:bg-emerald-50 transition-colors cursor-pointer"
                    aria-label={`Navigate to ${feat.title}`}
                  >
                    <ArrowRight className="w-4 h-4" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="bg-emerald-50 border border-emerald-200 rounded-3xl p-8 sm:p-10">
          <div className="flex flex-col lg:flex-row items-center justify-between gap-6">
            <div className="space-y-2 text-center lg:text-left">
              <h3 className="text-2xl font-bold text-slate-900 tracking-tight">
                Start Operating SmartWaste AI
              </h3>
              <p className="text-sm text-slate-600 max-w-xl">
                Classify waste with Gemini AI, inspect registered smart bins, or sign in to manage fleet operations and worker dispatches.
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-3">
              <button
                onClick={() => onNavigate('classifier')}
                className="px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-sm shadow-xs transition-colors flex items-center gap-2 cursor-pointer"
              >
                <Sparkles className="w-4 h-4" />
                <span>{t('navClassifier')}</span>
              </button>
              <button
                onClick={() => onNavigate('monitor')}
                className="px-5 py-2.5 rounded-xl bg-white hover:bg-slate-50 text-slate-800 border border-slate-300 font-semibold text-sm shadow-xs transition-colors flex items-center gap-2 cursor-pointer"
              >
                <Trash2 className="w-4 h-4 text-blue-600" />
                <span>{t('navMonitor')}</span>
              </button>
              <button
                onClick={() => onNavigate('education')}
                className="px-5 py-2.5 rounded-xl bg-white hover:bg-slate-50 text-slate-800 border border-slate-300 font-semibold text-sm shadow-xs transition-colors flex items-center gap-2 cursor-pointer"
              >
                <BookOpen className="w-4 h-4 text-teal-600" />
                <span>{t('navEducation')}</span>
              </button>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
};
