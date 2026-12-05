import React, { useState, useEffect } from 'react';
import { Page, UserRole } from '../types';
import { useAuth } from '../contexts/AuthContext';
import { useTranslation } from '../contexts/LanguageContext';
import { validateIndianPhoneNumber } from '../utils/phoneValidation';
import {
  Phone,
  ShieldCheck,
  KeyRound,
  AlertCircle,
  CheckCircle2,
  ArrowRight,
  User,
  Truck,
  Shield,
  Lock,
  Mail,
} from 'lucide-react';

interface AuthPageProps {
  onNavigate: (page: Page) => void;
}

export const AuthPage: React.FC<AuthPageProps> = ({ onNavigate }) => {
  const { setAuthenticatedSession } = useAuth();
  const { t, language } = useTranslation();

  const [needsBootstrap, setNeedsBootstrap] = useState<boolean>(false);
  const [checkingBootstrap, setCheckingBootstrap] = useState<boolean>(true);

  const [mode, setMode] = useState<'login' | 'register' | 'bootstrap'>('login');
  const [phoneNumber, setPhoneNumber] = useState<string>('');
  const [email, setEmail] = useState<string>('');
  const [fullName, setFullName] = useState<string>('');
  const [password, setPassword] = useState<string>('');
  const [confirmPassword, setConfirmPassword] = useState<string>('');
  const [assignedZone, setAssignedZone] = useState<string>('Zone A');

  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    fetch('/api/auth/bootstrap-status')
      .then((res) => res.json())
      .then((data) => {
        if (!active) return;
        const needed = Boolean(data?.needsBootstrap);
        setNeedsBootstrap(needed);
        if (needed) {
          setMode('bootstrap');
        }
      })
      .catch(() => {
        // non-blocking
      })
      .finally(() => {
        if (active) setCheckingBootstrap(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const redirectForRole = (userRole: UserRole) => {
    if (userRole === 'admin') onNavigate('admin');
    else if (userRole === 'collector') onNavigate('collector');
    else onNavigate('citizen');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    const phoneCheck = validateIndianPhoneNumber(phoneNumber);
    if (!phoneCheck.isValid) {
      setErrorMsg(phoneCheck.error || 'Please enter a valid +91 mobile number.');
      return;
    }

    if (!password || password.length < 8) {
      setErrorMsg('Password must be at least 8 characters long.');
      return;
    }

    if (mode !== 'login') {
      if (fullName.trim().length < 2) {
        setErrorMsg('Please enter your full name.');
        return;
      }
      if (password !== confirmPassword) {
        setErrorMsg('Passwords do not match.');
        return;
      }
    }

    setIsSubmitting(true);
    try {
      const endpoint =
        mode === 'bootstrap'
          ? '/api/auth/bootstrap-admin'
          : mode === 'register'
            ? '/api/auth/register'
            : '/api/auth/login';

      const payload =
        mode === 'login'
          ? {
              phoneNumber: phoneCheck.formattedNumber,
              password,
            }
          : mode === 'bootstrap'
            ? {
                phoneNumber: phoneCheck.formattedNumber,
                fullName: fullName.trim(),
                email: email.trim() || undefined,
                password,
              }
            : {
                phoneNumber: phoneCheck.formattedNumber,
                fullName: fullName.trim(),
                email: email.trim() || undefined,
                password,
                role: 'citizen',
                assignedZone: assignedZone.trim() || 'General',
                languagePref: language,
              };

      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify(payload),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setErrorMsg(data.error || `Authentication failed (HTTP ${res.status}).`);
        return;
      }

      setAuthenticatedSession(data.user, data.token);
      redirectForRole(data.user.role);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Network error communicating with authentication server.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-10 space-y-8">
      <div className="text-center space-y-2 max-w-2xl mx-auto">
        <div className="inline-flex items-center gap-2 px-3 py-1 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-semibold">
          <ShieldCheck className="w-4 h-4 text-emerald-600" />
          <span>{t('authTabLogin')} &amp; {t('authTabRegister')}</span>
        </div>
        <h1 className="text-3xl font-extrabold text-slate-900 tracking-tight">
          {t('authTitle')}
        </h1>
        <p className="text-sm text-slate-600">
          {t('authSubtitle')}
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-5 gap-6 items-start">
        <div className="lg:col-span-3 bg-white rounded-3xl border border-slate-200 p-6 sm:p-8 shadow-xs space-y-6">
          <div className={`grid ${needsBootstrap ? 'grid-cols-3' : 'grid-cols-2'} p-1 bg-slate-100 rounded-xl`}>
            {needsBootstrap && (
              <button
                type="button"
                id="auth-tab-bootstrap"
                onClick={() => {
                  setMode('bootstrap');
                  setErrorMsg(null);
                }}
                className={`py-2 text-xs sm:text-sm font-semibold rounded-lg transition-colors cursor-pointer ${
                  mode === 'bootstrap' ? 'bg-white text-emerald-800 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Initial Admin Setup
              </button>
            )}
            <button
              type="button"
              id="auth-tab-login"
              onClick={() => {
                setMode('login');
                setErrorMsg(null);
              }}
              className={`py-2 text-xs sm:text-sm font-semibold rounded-lg transition-colors cursor-pointer ${
                mode === 'login' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {t('authTabLogin')}
            </button>
            <button
              type="button"
              id="auth-tab-register"
              onClick={() => {
                setMode('register');
                setErrorMsg(null);
              }}
              className={`py-2 text-xs sm:text-sm font-semibold rounded-lg transition-colors cursor-pointer ${
                mode === 'register' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {t('authTabRegister')}
            </button>
          </div>

          {mode === 'bootstrap' && needsBootstrap && (
            <div className="p-4 rounded-2xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-950 space-y-1">
              <div className="font-bold flex items-center gap-1.5 text-emerald-800">
                <Shield className="w-4 h-4" />
                <span>First-Run Administrator Setup</span>
              </div>
              <p className="text-emerald-800 leading-relaxed">
                No administrator exists in the database yet. Create the initial system administrator account below. Once created, public admin registration is permanently locked.
              </p>
            </div>
          )}

          {errorMsg && (
            <div className="p-3.5 rounded-2xl bg-rose-50 border border-rose-200 text-rose-800 text-xs flex items-start gap-2.5">
              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            {mode !== 'login' && (
              <>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1.5">
                    {t('authNameLabel')}
                  </label>
                  <div className="relative">
                    <User className="w-4 h-4 text-slate-400 absolute left-3.5 top-3" />
                    <input
                      type="text"
                      id="auth-name-input"
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      placeholder={t('authNamePlaceholder')}
                      className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-slate-300 text-sm focus:ring-2 focus:ring-emerald-500"
                      required
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1.5">
                    Email Address (Optional)
                  </label>
                  <div className="relative">
                    <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-3" />
                    <input
                      type="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="name@organization.org"
                      className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-slate-300 text-sm focus:ring-2 focus:ring-emerald-500"
                    />
                  </div>
                </div>

                {mode === 'register' && (
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1.5">
                      {t('authZoneLabel')}
                    </label>
                    <input
                      type="text"
                      value={assignedZone}
                      onChange={(e) => setAssignedZone(e.target.value)}
                      placeholder="e.g. Zone A, North Sector, Main Block"
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm focus:ring-2 focus:ring-emerald-500"
                    />
                    <p className="text-[11px] text-slate-500 mt-1.5">
                      Public registration creates a Citizen reporting account. Collectors must apply through the dedicated Collector Onboarding portal.
                    </p>
                  </div>
                )}
              </>
            )}

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1.5">
                {t('authPhoneLabel')}
              </label>
              <div className="relative">
                <Phone className="w-4 h-4 text-slate-400 absolute left-3.5 top-3" />
                <input
                  type="tel"
                  id="auth-phone-input"
                  value={phoneNumber}
                  onChange={(e) => setPhoneNumber(e.target.value)}
                  placeholder={t('authPhonePlaceholder')}
                  className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-slate-300 font-mono text-sm font-semibold focus:ring-2 focus:ring-emerald-500"
                  required
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1.5">
                {t('authPasswordLabel')}
              </label>
              <div className="relative">
                <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-3" />
                <input
                  type="password"
                  id="auth-password-input"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={t('authPasswordPlaceholder')}
                  minLength={8}
                  className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-slate-300 text-sm focus:ring-2 focus:ring-emerald-500"
                  required
                />
              </div>
            </div>

            {mode !== 'login' && (
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">
                  Confirm Password
                </label>
                <div className="relative">
                  <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-3" />
                  <input
                    type="password"
                    id="auth-confirm-password-input"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Re-enter password"
                    minLength={8}
                    className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-slate-300 text-sm focus:ring-2 focus:ring-emerald-500"
                    required
                  />
                </div>
              </div>
            )}

            <button
              type="submit"
              id="btn-auth-submit"
              disabled={isSubmitting || checkingBootstrap}
              className="w-full py-3 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-sm shadow-xs transition-colors flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
            >
              <KeyRound className="w-4 h-4" />
              <span>
                {isSubmitting
                  ? t('loadingText')
                  : mode === 'bootstrap'
                    ? 'Initialize Administrator Account'
                    : mode === 'register'
                      ? t('authRegisterBtn')
                      : t('authSignInBtn')}
              </span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </form>
        </div>

        <div className="lg:col-span-2 bg-slate-50 rounded-3xl border border-slate-200 p-6 space-y-4">
          <div className="space-y-1.5">
            <h2 className="text-sm font-bold text-slate-900">
              Role-Based Access Control
            </h2>
            <p className="text-xs text-slate-600 leading-relaxed">
              Accounts are authenticated against hashed credentials (`scrypt` + per-user random salt) stored in SQLite with HttpOnly cookies.
            </p>
          </div>

          <div className="space-y-3 text-xs">
            <div className="p-3.5 rounded-2xl bg-white border border-slate-200 space-y-1">
              <div className="font-bold text-slate-900 flex items-center gap-1.5">
                <Shield className="w-3.5 h-3.5 text-emerald-600" />
                <span>Administrator</span>
              </div>
              <p className="text-slate-600 leading-snug">
                Registers smart bins, configures IoT sensor links, dispatches workers, audits history, and exports monthly PDF reports.
              </p>
            </div>

            <div className="p-3.5 rounded-2xl bg-white border border-slate-200 space-y-2">
              <div className="font-bold text-slate-900 flex items-center gap-1.5">
                <Truck className="w-3.5 h-3.5 text-blue-600" />
                <span>Collection Worker</span>
              </div>
              <p className="text-slate-600 leading-snug">
                Receives assigned citizen complaints and smart bin tasks, uploads before/after proof photos, and records completion.
              </p>
              <button
                type="button"
                id="auth-goto-collector-portal"
                onClick={() => onNavigate('collector-auth')}
                className="w-full py-2 px-3 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Truck className="w-3.5 h-3.5" />
                <span>Open Collector Login &amp; Onboarding</span>
              </button>
            </div>

            <div className="p-3.5 rounded-2xl bg-white border border-slate-200 space-y-1">
              <div className="font-bold text-slate-900 flex items-center gap-1.5">
                <CheckCircle2 className="w-3.5 h-3.5 text-teal-600" />
                <span>Citizen</span>
              </div>
              <p className="text-slate-600 leading-snug">
                Classifies waste with Gemini AI, finds matching active bins, and submits GPS-tagged collection complaints.
              </p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
