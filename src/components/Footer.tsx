import React from 'react';
import { Page } from '../types';
import { useTranslation } from '../contexts/LanguageContext';
import { Recycle, ShieldCheck, HardDrive, Radio } from 'lucide-react';

interface FooterProps {
  onNavigate: (page: Page) => void;
}

export const Footer: React.FC<FooterProps> = ({ onNavigate }) => {
  const { t } = useTranslation();

  return (
    <footer className="bg-white border-t border-slate-200 mt-auto">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10">
        <div className="grid grid-cols-1 md:grid-cols-4 gap-8">
          <div className="md:col-span-2 space-y-3">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-lg bg-emerald-600 flex items-center justify-center text-white">
                <Recycle className="w-5 h-5" />
              </div>
              <span className="font-bold text-slate-900 text-base">
                {t('appName')}
              </span>
            </div>
            <p className="text-sm text-slate-600 max-w-md leading-relaxed">
              {t('homeDesc')}
            </p>
            <div className="flex flex-wrap items-center gap-3 pt-1 text-xs text-slate-500">
              <span className="inline-flex items-center gap-1.5 text-slate-700 font-medium">
                <HardDrive className="w-3.5 h-3.5 text-emerald-600" />
                SQLite Persistent Database
              </span>
              <span className="text-slate-300">·</span>
              <span className="inline-flex items-center gap-1.5 text-slate-700 font-medium">
                <Radio className="w-3.5 h-3.5 text-blue-600" />
                IoT Sensor &amp; SSE Realtime
              </span>
              <span className="text-slate-300">·</span>
              <span className="inline-flex items-center gap-1.5 text-slate-700 font-medium">
                <ShieldCheck className="w-3.5 h-3.5 text-teal-600" />
                English · ಕನ್ನಡ · हिन्दी
              </span>
            </div>
          </div>

          <div>
            <h4 className="text-xs font-semibold text-slate-900 uppercase tracking-wider mb-3">
              Modules
            </h4>
            <ul className="space-y-2 text-sm text-slate-600">
              <li>
                <button onClick={() => onNavigate('home')} className="hover:text-emerald-700 transition-colors text-left cursor-pointer">
                  {t('navHome')}
                </button>
              </li>
              <li>
                <button onClick={() => onNavigate('classifier')} className="hover:text-emerald-700 transition-colors text-left cursor-pointer">
                  {t('navClassifier')}
                </button>
              </li>
              <li>
                <button onClick={() => onNavigate('monitor')} className="hover:text-emerald-700 transition-colors text-left cursor-pointer">
                  {t('navMonitor')}
                </button>
              </li>
              <li>
                <button onClick={() => onNavigate('notifications')} className="hover:text-emerald-700 transition-colors text-left cursor-pointer">
                  {t('navNotifications')}
                </button>
              </li>
              <li>
                <button onClick={() => onNavigate('dashboard')} className="hover:text-emerald-700 transition-colors text-left cursor-pointer">
                  {t('navDashboard')}
                </button>
              </li>
              <li>
                <button onClick={() => onNavigate('education')} className="hover:text-emerald-700 transition-colors text-left cursor-pointer">
                  {t('navEducation')}
                </button>
              </li>
            </ul>
          </div>

          <div>
            <h4 className="text-xs font-semibold text-slate-900 uppercase tracking-wider mb-3">
              Operational Portals
            </h4>
            <ul className="space-y-2 text-sm text-slate-600">
              <li>
                <button onClick={() => onNavigate('auth')} className="hover:text-emerald-700 transition-colors text-left cursor-pointer">
                  {t('navLogin')}
                </button>
              </li>
              <li>
                <button onClick={() => onNavigate('citizen')} className="hover:text-emerald-700 transition-colors text-left cursor-pointer">
                  {t('navCitizen')}
                </button>
              </li>
              <li>
                <button onClick={() => onNavigate('collector')} className="hover:text-emerald-700 transition-colors text-left cursor-pointer">
                  {t('navCollector')}
                </button>
              </li>
              <li>
                <button onClick={() => onNavigate('admin')} className="hover:text-emerald-700 transition-colors text-left cursor-pointer">
                  {t('navAdmin')}
                </button>
              </li>
            </ul>
          </div>
        </div>

        <div className="mt-8 pt-6 border-t border-slate-100 flex flex-col sm:flex-row items-center justify-between text-xs text-slate-500 gap-3">
          <p>© {new Date().getFullYear()} SmartWaste AI. AI Waste Classification, Smart Bin Telemetry &amp; Collection Management.</p>
          <p className="text-slate-400">
            Segregate at source • Verify collection • Audit every cycle
          </p>
        </div>
      </div>
    </footer>
  );
};
