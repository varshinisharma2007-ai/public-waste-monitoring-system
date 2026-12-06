import React, { useState } from 'react';
import { Page, ApprovalStatus } from '../types';
import { useAuth } from '../contexts/AuthContext';
import { useTranslation } from '../contexts/LanguageContext';
import { validateIndianPhoneNumber } from '../utils/phoneValidation';
import {
  Truck,
  Phone,
  Lock,
  User,
  Mail,
  MapPin,
  KeyRound,
  ArrowRight,
  AlertCircle,
  CheckCircle2,
  ShieldCheck,
  ArrowLeft,
  Clock,
  XCircle,
} from 'lucide-react';

interface CollectorAuthPageProps {
  onNavigate: (page: Page) => void;
}

interface ApplicationStatusInfo {
  id?: string;
  applicantName?: string;
  appliedZone?: string;
  status: ApprovalStatus;
  rejectionReason?: string | null;
  reviewedByAdminName?: string | null;
  decisionAt?: number | null;
  createdAt?: number;
}

export const CollectorAuthPage: React.FC<CollectorAuthPageProps> = ({ onNavigate }) => {
  const { setAuthenticatedSession } = useAuth();
  const { language, t } = useTranslation();

  const [mode, setMode] = useState<'login' | 'apply' | 'status'>('login');
  const [phoneNumber, setPhoneNumber] = useState('');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [assignedZone, setAssignedZone] = useState('Zone A');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [pendingNotice, setPendingNotice] = useState<string | null>(null);
  const [statusResult, setStatusResult] = useState<ApplicationStatusInfo | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setPendingNotice(null);
    setStatusResult(null);

    const phoneCheck = validateIndianPhoneNumber(phoneNumber);
    if (!phoneCheck.isValid) {
      setErrorMsg(phoneCheck.error || 'Please enter a valid +91 mobile number.');
      return;
    }

    if (!password) {
      setErrorMsg('Please enter your password.');
      return;
    }

    if (mode === 'apply') {
      if (password.length < 8) {
        setErrorMsg('Password must be at least 8 characters long.');
        return;
      }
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
        mode === 'login'
          ? '/api/auth/login'
          : mode === 'apply'
            ? '/api/auth/collector-register'
            : '/api/auth/collector-application-status';
      const payload =
        mode === 'login'
          ? {
              phoneNumber: phoneCheck.formattedNumber,
              password,
              portalRole: 'collector',
            }
          : mode === 'apply'
            ? {
                phoneNumber: phoneCheck.formattedNumber,
                fullName: fullName.trim(),
                email: email.trim() || undefined,
                assignedZone: assignedZone.trim() || 'General',
                password,
                languagePref: language,
              }
            : {
                phoneNumber: phoneCheck.formattedNumber,
                password,
              };

      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify(payload),
      });
      const rawText = await res.text();
      let data: {
        error?: string;
        code?: string;
        message?: string;
        applicationStatus?: ApprovalStatus;
        appliedZone?: string;
        rejectionReason?: string | null;
        decisionAt?: number | null;
        application?: ApplicationStatusInfo;
        user?: { role?: string } & Record<string, unknown>;
        token?: string;
      } = {};
      if (rawText) {
        try {
          data = JSON.parse(rawText);
        } catch {
          data = {};
        }
      }

      if (!res.ok) {
        if (data.applicationStatus === 'pending' || data.applicationStatus === 'rejected') {
          setStatusResult({
            status: data.applicationStatus,
            appliedZone: data.appliedZone,
            rejectionReason: data.rejectionReason || null,
            decisionAt: data.decisionAt || null,
          });
        }
        if (data.error) {
          setErrorMsg(data.error);
        } else if (res.status === 403) {
          setErrorMsg(
            'Access denied: ensure this account has the Collector role, is approved by an administrator, and is active.'
          );
        } else {
          setErrorMsg(`Authentication failed (HTTP ${res.status}).`);
        }
        return;
      }

      if (mode === 'status') {
        if (data.application) {
          setStatusResult(data.application);
        }
        return;
      }

      if (mode === 'apply') {
        setPendingNotice(
          data.message ||
            'Your collector registration application was submitted. An administrator must approve and activate your account before you can sign in.'
        );
        setPassword('');
        setConfirmPassword('');
        return;
      }

      if (!data.user || data.user.role !== 'collector') {
        setErrorMsg('Access denied: only approved Collector accounts can access the Collector Dashboard.');
        return;
      }

      setAuthenticatedSession(data.user as unknown as Parameters<typeof setAuthenticatedSession>[0], data.token);
      onNavigate('collector');
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Network error connecting to server.';
      setErrorMsg(message);
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-10 space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-200 pb-5">
        <div className="space-y-1">
          <div className="inline-flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-emerald-700">
            <Truck className="w-4 h-4" />
            <span>Field Operations Portal</span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900 tracking-tight">
            Collector Login &amp; Onboarding
          </h1>
          <p className="text-sm text-slate-600">
            Dedicated access for municipal waste collectors. Approved collectors are routed straight to their dispatch workspace.
          </p>
        </div>

        <button
          type="button"
          onClick={() => onNavigate('auth')}
          className="px-3.5 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-bold text-slate-700 inline-flex items-center gap-1.5 self-start cursor-pointer"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>Citizen &amp; Admin Sign In</span>
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-7 bg-white rounded-3xl border border-slate-200 p-6 sm:p-8 space-y-6">
          <div className="grid grid-cols-3 p-1 bg-slate-100 rounded-xl">
            <button
              type="button"
              id="collector-auth-tab-login"
              onClick={() => {
                setMode('login');
                setErrorMsg(null);
                setPendingNotice(null);
                setStatusResult(null);
              }}
              className={`py-2 text-xs sm:text-sm font-semibold rounded-lg transition-colors cursor-pointer ${
                mode === 'login' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Collector Sign In
            </button>
            <button
              type="button"
              id="collector-auth-tab-apply"
              onClick={() => {
                setMode('apply');
                setErrorMsg(null);
                setPendingNotice(null);
                setStatusResult(null);
              }}
              className={`py-2 text-xs sm:text-sm font-semibold rounded-lg transition-colors cursor-pointer ${
                mode === 'apply' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Apply as Collector
            </button>
            <button
              type="button"
              id="collector-auth-tab-status"
              onClick={() => {
                setMode('status');
                setErrorMsg(null);
                setPendingNotice(null);
                setStatusResult(null);
              }}
              className={`py-2 text-xs sm:text-sm font-semibold rounded-lg transition-colors cursor-pointer ${
                mode === 'status' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Application Status
            </button>
          </div>

          {errorMsg && (
            <div className="p-3.5 rounded-2xl bg-rose-50 border border-rose-200 text-rose-800 text-xs flex items-start gap-2.5">
              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}

          {statusResult && (
            <div
              className={`p-4 rounded-2xl border text-xs space-y-2 ${
                statusResult.status === 'approved'
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                  : statusResult.status === 'rejected'
                    ? 'bg-rose-50 border-rose-200 text-rose-900'
                    : 'bg-amber-50 border-amber-200 text-amber-900'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-bold flex items-center gap-1.5">
                  {statusResult.status === 'approved' ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                  ) : statusResult.status === 'rejected' ? (
                    <XCircle className="w-4 h-4 text-rose-600" />
                  ) : (
                    <Clock className="w-4 h-4 text-amber-600" />
                  )}
                  <span>
                    Application Status:{' '}
                    {statusResult.status === 'approved'
                      ? 'Approved'
                      : statusResult.status === 'rejected'
                        ? 'Rejected'
                        : 'Pending Admin Review'}
                  </span>
                </span>
                {statusResult.appliedZone && (
                  <span className="font-mono text-[11px] font-semibold">
                    Zone: {statusResult.appliedZone}
                  </span>
                )}
              </div>

              {statusResult.status === 'approved' && (
                <p>
                  Your collector account is approved and active. Switch to Collector Sign In to access your dashboard.
                </p>
              )}

              {statusResult.status === 'pending' && (
                <p>
                  Your application is currently awaiting administrator review. You will be able to sign in once approved.
                </p>
              )}

              {statusResult.status === 'rejected' && (
                <div className="space-y-1">
                  <p>
                    <span className="font-bold">Decision Note: </span>
                    <span>
                      {statusResult.rejectionReason || 'Declined after administrator review.'}
                    </span>
                  </p>
                  {statusResult.decisionAt && (
                    <p className="font-mono text-[11px] opacity-80">
                      Reviewed: {new Date(statusResult.decisionAt).toLocaleString()}
                      {statusResult.reviewedByAdminName
                        ? ` · By ${statusResult.reviewedByAdminName}`
                        : ''}
                    </p>
                  )}
                </div>
              )}
            </div>
          )}

          {pendingNotice && (
            <div className="p-4 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs flex items-start gap-2.5">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <div className="font-bold">Application Submitted — Pending Admin Approval</div>
                <p className="leading-relaxed">{pendingNotice}</p>
              </div>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            {mode === 'apply' && (
              <>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1.5">
                    {t('authNameLabel')} *
                  </label>
                  <div className="relative">
                    <User className="w-4 h-4 text-slate-400 absolute left-3.5 top-3" />
                    <input
                      type="text"
                      id="collector-name-input"
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      placeholder="Enter collector full name"
                      className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-slate-300 text-sm focus:ring-2 focus:ring-emerald-500"
                      required
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1.5">
                      Assigned Sector / Zone *
                    </label>
                    <div className="relative">
                      <MapPin className="w-4 h-4 text-slate-400 absolute left-3.5 top-3" />
                      <input
                        type="text"
                        id="collector-zone-input"
                        value={assignedZone}
                        onChange={(e) => setAssignedZone(e.target.value)}
                        placeholder="e.g. Zone A, Ward 12"
                        className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-slate-300 text-sm focus:ring-2 focus:ring-emerald-500"
                        required
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1.5">
                      Email (Optional)
                    </label>
                    <div className="relative">
                      <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-3" />
                      <input
                        type="email"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="collector@municipality.gov"
                        className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-slate-300 text-sm focus:ring-2 focus:ring-emerald-500"
                      />
                    </div>
                  </div>
                </div>
              </>
            )}

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1.5">
                {t('authPhoneLabel')} *
              </label>
              <div className="relative">
                <Phone className="w-4 h-4 text-slate-400 absolute left-3.5 top-3" />
                <input
                  type="tel"
                  id="collector-phone-input"
                  value={phoneNumber}
                  onChange={(e) => setPhoneNumber(e.target.value)}
                  placeholder="+91 98765 43210"
                  className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-slate-300 font-mono text-sm font-semibold focus:ring-2 focus:ring-emerald-500"
                  required
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1.5">
                {t('authPasswordLabel')} *
              </label>
              <div className="relative">
                <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-3" />
                <input
                  type="password"
                  id="collector-password-input"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={mode === 'apply' ? 'Minimum 8 characters' : 'Enter your password'}
                  minLength={mode === 'apply' ? 8 : 1}
                  className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-slate-300 text-sm focus:ring-2 focus:ring-emerald-500"
                  required
                />
              </div>
            </div>

            {mode === 'apply' && (
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">
                  Confirm Password *
                </label>
                <div className="relative">
                  <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-3" />
                  <input
                    type="password"
                    id="collector-confirm-password-input"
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
              id="btn-collector-auth-submit"
              disabled={isSubmitting}
              className="w-full py-3 px-4 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-bold text-sm transition-colors flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
            >
              <KeyRound className="w-4 h-4" />
              <span>
                {isSubmitting
                  ? t('loadingText')
                  : mode === 'apply'
                    ? 'Submit Collector Application'
                    : mode === 'status'
                      ? 'Check Application Status'
                      : 'Sign In to Collector Dashboard'}
              </span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </form>
        </div>

        <div className="lg:col-span-5 bg-slate-50 rounded-3xl border border-slate-200 p-6 space-y-4">
          <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
            <ShieldCheck className="w-4 h-4 text-emerald-600" />
            <span>Collector Onboarding &amp; Access Rules</span>
          </div>

          <div className="space-y-3 text-xs text-slate-600 leading-relaxed">
            <div className="p-3.5 rounded-2xl bg-white border border-slate-200 space-y-1">
              <div className="font-bold text-slate-900">1. Admin Approval Required</div>
              <p>
                New collector applications stay in pending verification status until approved and activated by an administrator inside the Users &amp; Collectors console.
              </p>
            </div>
            <div className="p-3.5 rounded-2xl bg-white border border-slate-200 space-y-1">
              <div className="font-bold text-slate-900">2. Direct Task Notifications</div>
              <p>
                Once signed in, assigned citizen garbage complaints and bin pickup dispatches stream in real time into your Collector Notification Center.
              </p>
            </div>
            <div className="p-3.5 rounded-2xl bg-white border border-slate-200 space-y-1">
              <div className="font-bold text-slate-900">3. Verified Field Completion</div>
              <p>
                Complaints transition cleanly from Pending Acceptance → Accepted → In Progress → Completed with required before/after photographic evidence.
              </p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
