import React, { useState, useEffect, useRef, useCallback } from 'react';
import { Page, LanguageCode, OperationalNotification } from '../types';
import { useLanguageAwareAuth } from '../hooks/useLanguageAwareAuth';
import { useTranslation } from '../contexts/LanguageContext';
import { useAuth } from '../contexts/AuthContext';
import {
  Recycle,
  Menu,
  X,
  Globe,
  LogOut,
  UserCheck,
  Truck,
  Shield,
  KeyRound,
  Bell,
  ShieldAlert,
  AlertTriangle,
  Info,
  CheckCircle2,
  ArrowRight,
  CheckCheck,
} from 'lucide-react';

interface NavbarProps {
  currentPage: Page;
  onNavigate: (page: Page) => void;
  onOpenBin?: (binId: string) => void;
  onOpenComplaint?: (complaintId: string) => void;
}

export const Navbar: React.FC<NavbarProps> = ({
  currentPage,
  onNavigate,
  onOpenBin,
  onOpenComplaint,
}) => {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [bellDropdownOpen, setBellDropdownOpen] = useState(false);
  const [recentNotifications, setRecentNotifications] = useState<OperationalNotification[]>([]);
  const bellContainerRef = useRef<HTMLDivElement>(null);

  const { language, t } = useTranslation();
  const { user, logout, unreadNotifCount, authFetch, realtimeTick, refreshNotifCount } = useAuth();
  const { changeLanguage } = useLanguageAwareAuth();

  const loadRecentNotifications = useCallback(async () => {
    if (!user) {
      setRecentNotifications([]);
      return;
    }
    try {
      const res = await authFetch('/api/notifications');
      if (res.ok) {
        const data = await res.json();
        setRecentNotifications(Array.isArray(data.notifications) ? data.notifications.slice(0, 6) : []);
      }
    } catch {
      // non-blocking
    }
  }, [user, authFetch]);

  useEffect(() => {
    if (bellDropdownOpen) {
      loadRecentNotifications();
    }
  }, [bellDropdownOpen, realtimeTick, loadRecentNotifications]);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (bellContainerRef.current && !bellContainerRef.current.contains(e.target as Node)) {
        setBellDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const portalItem: { id: Page; label: string } =
    user?.role === 'admin'
      ? { id: 'admin', label: t('navAdmin') }
      : user?.role === 'collector'
        ? { id: 'collector', label: t('navCollector') }
        : { id: 'citizen', label: t('navCitizen') };

  const navItems: { id: Page; label: string }[] = [
    { id: 'home', label: t('navHome') },
    { id: 'classifier', label: t('navClassifier') },
    { id: 'monitor', label: t('navMonitor') },
    { id: 'notifications', label: t('navNotifications') },
    { id: 'dashboard', label: t('navDashboard') },
    { id: 'education', label: t('navEducation') },
    portalItem,
  ];

  const handleNavClick = (page: Page) => {
    setBellDropdownOpen(false);
    onNavigate(page);
    setMobileMenuOpen(false);
  };

  const handleLogout = async () => {
    setBellDropdownOpen(false);
    await logout();
    onNavigate('home');
    setMobileMenuOpen(false);
  };

  const handleMarkOneRead = async (n: OperationalNotification) => {
    if (!n.is_read) {
      await authFetch(`/api/notifications/${encodeURIComponent(n.id)}/read`, { method: 'PATCH' });
      refreshNotifCount();
    }
    setBellDropdownOpen(false);
    setMobileMenuOpen(false);
    if (n.complaint_id && onOpenComplaint) {
      onOpenComplaint(n.complaint_id);
    } else if (n.bin_id && onOpenBin) {
      onOpenBin(n.bin_id);
    } else {
      onNavigate('notifications');
    }
  };

  const handleMarkAllRead = async () => {
    await authFetch('/api/notifications/read-all', { method: 'POST' });
    refreshNotifCount();
    loadRecentNotifications();
  };

  const getPriorityIcon = (n: OperationalNotification) => {
    if (n.priority === 'Critical') return <ShieldAlert className="w-4 h-4 text-rose-600 shrink-0" />;
    if (n.priority === 'High' || n.priority === 'Warning') {
      return <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />;
    }
    if (n.notification_type === 'BIN_CLEARED' || n.notification_type === 'COLLECTION_COMPLETED') {
      return <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />;
    }
    return <Info className="w-4 h-4 text-blue-600 shrink-0" />;
  };

  return (
    <header className="sticky top-0 z-50 bg-white/95 backdrop-blur-sm border-b border-slate-200">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="flex items-center justify-between gap-3 h-16">
          <button
            id="nav-logo-btn"
            type="button"
            onClick={() => handleNavClick('home')}
            className="flex items-center gap-2.5 text-left whitespace-nowrap shrink-0 cursor-pointer focus:outline-none"
          >
            <div className="w-9 h-9 rounded-xl bg-emerald-600 flex items-center justify-center text-white shadow-xs">
              <Recycle className="w-5 h-5 stroke-[2.2]" />
            </div>
            <span className="font-bold text-lg tracking-tight text-slate-900 whitespace-nowrap">
              {t('appName')}
            </span>
          </button>

          <nav
            className="hidden lg:flex items-center gap-3.5 xl:gap-5 text-sm font-medium"
            aria-label="Main Navigation"
          >
            {navItems.map((item) => {
              const isActive = currentPage === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  id={`nav-link-${item.id}`}
                  onClick={() => handleNavClick(item.id)}
                  className={`whitespace-nowrap shrink-0 py-1.5 border-b-2 transition-colors cursor-pointer flex items-center gap-1.5 ${
                    isActive
                      ? 'border-emerald-600 text-emerald-700 font-semibold'
                      : 'border-transparent text-slate-600 hover:text-slate-900 hover:border-slate-300'
                  }`}
                >
                  <span>{item.label}</span>
                  {item.id === 'notifications' && unreadNotifCount > 0 && (
                    <span className="px-1.5 py-0.2 rounded-full bg-rose-600 text-white text-[10px] font-bold font-mono tabular-nums">
                      {unreadNotifCount > 99 ? '99+' : unreadNotifCount}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>

          <div className="flex items-center gap-2 shrink-0">
            <div ref={bellContainerRef} className="relative">
              <button
                type="button"
                id="nav-notifications-bell-btn"
                onClick={() => setBellDropdownOpen((prev) => !prev)}
                aria-expanded={bellDropdownOpen}
                aria-haspopup="true"
                aria-label={t('navNotifications')}
                title={t('navNotifications')}
                className={`relative p-2 rounded-lg border transition-colors cursor-pointer shrink-0 ${
                  bellDropdownOpen || currentPage === 'notifications'
                    ? 'bg-emerald-50 border-emerald-300 text-emerald-700'
                    : 'bg-slate-50 hover:bg-slate-100 border-slate-200 text-slate-700'
                }`}
              >
                <Bell className="w-4 h-4" />
                {unreadNotifCount > 0 && (
                  <span
                    id="nav-notifications-unread-badge"
                    className="absolute -top-1.5 -right-1.5 min-w-[18px] h-[18px] px-1 rounded-full bg-rose-600 text-white text-[10px] font-bold font-mono tabular-nums flex items-center justify-center border border-white"
                  >
                    {unreadNotifCount > 99 ? '99+' : unreadNotifCount}
                  </span>
                )}
              </button>

              {bellDropdownOpen && (
                <div
                  id="nav-notifications-dropdown"
                  className="absolute right-0 mt-2 w-80 sm:w-96 bg-white rounded-2xl border border-slate-200 shadow-xl z-50 overflow-hidden"
                >
                  <div className="flex items-center justify-between px-4 py-3 border-b border-slate-100 bg-slate-50/70">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-bold text-slate-900">
                        {t('navNotifications')}
                      </span>
                      {user && (
                        <span className="text-[11px] font-mono font-bold tabular-nums px-2 py-0.5 rounded bg-slate-200/80 text-slate-700">
                          {unreadNotifCount} unread
                        </span>
                      )}
                    </div>

                    {user && unreadNotifCount > 0 && (
                      <button
                        type="button"
                        onClick={handleMarkAllRead}
                        className="text-xs font-semibold text-emerald-700 hover:text-emerald-800 flex items-center gap-1 cursor-pointer"
                      >
                        <CheckCheck className="w-3.5 h-3.5" />
                        <span>Mark all read</span>
                      </button>
                    )}
                  </div>

                  {!user ? (
                    <div className="py-8 px-5 text-center space-y-3">
                      <Bell className="w-6 h-6 text-slate-300 mx-auto" />
                      <p className="text-xs font-semibold text-slate-700">
                        Sign in to view live notifications
                      </p>
                      <button
                        type="button"
                        onClick={() => handleNavClick('auth')}
                        className="px-4 py-2 rounded-xl bg-slate-900 text-white text-xs font-bold cursor-pointer"
                      >
                        {t('navLogin')}
                      </button>
                    </div>
                  ) : recentNotifications.length === 0 ? (
                    <div className="py-10 px-4 text-center space-y-1.5">
                      <Bell className="w-6 h-6 text-slate-300 mx-auto" />
                      <p className="text-xs font-semibold text-slate-700">
                        No operational alerts recorded
                      </p>
                      <p className="text-[11px] text-slate-500">
                        Alerts trigger automatically when bins hit 80% or 100%, sensors go offline, or collections change status.
                      </p>
                    </div>
                  ) : (
                    <div className="max-h-80 overflow-y-auto divide-y divide-slate-100">
                      {recentNotifications.map((item) => (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => handleMarkOneRead(item)}
                          className={`w-full text-left px-4 py-3 flex items-start gap-3 transition-colors cursor-pointer ${
                            !item.is_read
                              ? 'bg-blue-50/50 hover:bg-blue-50'
                              : 'bg-white hover:bg-slate-50'
                          }`}
                        >
                          <div className="mt-0.5">{getPriorityIcon(item)}</div>
                          <div className="min-w-0 flex-1 space-y-1">
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-xs font-bold text-slate-900 truncate">
                                {item.title}
                              </span>
                              {!item.is_read && (
                                <span
                                  className="w-2 h-2 rounded-full bg-blue-600 shrink-0"
                                  aria-label="Unread"
                                />
                              )}
                            </div>
                            <p className="text-[11px] text-slate-600 line-clamp-2 leading-snug">
                              {item.message}
                            </p>
                            <div className="flex items-center justify-between text-[10px] text-slate-500 font-mono tabular-nums pt-0.5">
                              <span>
                                {item.complaint_id || item.bin_id || item.notification_type}
                                {typeof item.capacity_reading === 'number' ? ` · ${item.capacity_reading}%` : ''}
                              </span>
                              <span>
                                {new Date(item.created_at).toLocaleTimeString([], {
                                  hour: '2-digit',
                                  minute: '2-digit',
                                })}
                              </span>
                            </div>
                          </div>
                        </button>
                      ))}
                    </div>
                  )}

                  <div className="p-2.5 border-t border-slate-100 bg-slate-50">
                    <button
                      type="button"
                      id="btn-dropdown-view-all-notifs"
                      onClick={() => handleNavClick('notifications')}
                      className="w-full py-2 px-3 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <span>Open Notifications Center</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              )}
            </div>

            <div className="flex items-center gap-1 bg-slate-100 px-2 py-1 rounded-lg border border-slate-200">
              <Globe className="w-3.5 h-3.5 text-slate-500 shrink-0" />
              <select
                id="language-selector"
                aria-label={t('languageLabel')}
                value={language}
                onChange={(e) => changeLanguage(e.target.value as LanguageCode)}
                className="bg-transparent text-xs font-semibold text-slate-800 focus:outline-none cursor-pointer"
              >
                <option value="en">English</option>
                <option value="kn">ಕನ್ನಡ</option>
                <option value="hi">हिन्दी</option>
              </select>
            </div>

            {user ? (
              <div className="hidden sm:flex items-center gap-2">
                <button
                  type="button"
                  onClick={() =>
                    handleNavClick(
                      user.role === 'admin'
                        ? 'admin'
                        : user.role === 'collector'
                          ? 'collector'
                          : 'citizen'
                    )
                  }
                  className="px-3 py-1.5 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-bold flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                >
                  {user.role === 'admin' ? (
                    <Shield className="w-3.5 h-3.5" />
                  ) : user.role === 'collector' ? (
                    <Truck className="w-3.5 h-3.5" />
                  ) : (
                    <UserCheck className="w-3.5 h-3.5" />
                  )}
                  <span className="max-w-[110px] truncate">{user.fullName}</span>
                </button>

                <button
                  type="button"
                  id="nav-logout-btn"
                  onClick={handleLogout}
                  className="p-2 rounded-lg text-slate-500 hover:text-rose-600 hover:bg-rose-50 transition-colors cursor-pointer"
                  title={t('navLogout')}
                >
                  <LogOut className="w-4 h-4" />
                </button>
              </div>
            ) : (
              <div className="hidden sm:flex items-center gap-1.5">
                <button
                  type="button"
                  id="nav-collector-portal-btn"
                  onClick={() => handleNavClick('collector-auth')}
                  className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border text-xs font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    currentPage === 'collector-auth'
                      ? 'bg-emerald-50 border-emerald-400 text-emerald-800'
                      : 'bg-white border-slate-200 hover:bg-slate-50 text-slate-800'
                  }`}
                >
                  <Truck className="w-3.5 h-3.5 text-emerald-600" />
                  <span>Collector Login</span>
                </button>
                <button
                  type="button"
                  id="nav-login-btn"
                  onClick={() => handleNavClick('auth')}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <KeyRound className="w-3.5 h-3.5" />
                  <span>{t('navLogin')}</span>
                </button>
              </div>
            )}

            <button
              id="mobile-menu-toggle-btn"
              type="button"
              onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
              className="lg:hidden p-2 rounded-lg text-slate-600 hover:text-slate-900 hover:bg-slate-100 focus:outline-none cursor-pointer"
              aria-label="Toggle navigation menu"
            >
              {mobileMenuOpen ? <X className="w-6 h-6" /> : <Menu className="w-6 h-6" />}
            </button>
          </div>
        </div>
      </div>

      {mobileMenuOpen && (
        <div className="lg:hidden border-b border-slate-200 bg-white px-4 pt-2 pb-4 space-y-1 shadow-lg">
          {navItems.map((item) => {
            const isActive = currentPage === item.id;
            return (
              <button
                key={item.id}
                type="button"
                id={`mobile-nav-link-${item.id}`}
                onClick={() => handleNavClick(item.id)}
                className={`w-full flex items-center justify-between px-3 py-2.5 rounded-lg text-sm font-medium text-left transition-colors cursor-pointer ${
                  isActive
                    ? 'bg-emerald-50 text-emerald-700 font-semibold'
                    : 'text-slate-700 hover:bg-slate-100'
                }`}
              >
                <span>{item.label}</span>
                {item.id === 'notifications' && unreadNotifCount > 0 && (
                  <span className="px-2 py-0.5 rounded-full bg-rose-600 text-white text-xs font-bold font-mono tabular-nums">
                    {unreadNotifCount}
                  </span>
                )}
              </button>
            );
          })}

          <div className="pt-2 border-t border-slate-100">
            {user ? (
              <button
                type="button"
                onClick={handleLogout}
                className="w-full flex items-center gap-2 px-3 py-2.5 rounded-lg text-sm font-semibold text-rose-700 bg-rose-50 cursor-pointer"
              >
                <LogOut className="w-4 h-4" />
                <span>
                  {t('navLogout')} ({user.fullName})
                </span>
              </button>
            ) : (
              <div className="space-y-1.5">
                <button
                  type="button"
                  onClick={() => handleNavClick('collector-auth')}
                  className="w-full flex items-center justify-center gap-2 px-3 py-2.5 rounded-lg text-sm font-bold text-slate-800 border border-slate-200 bg-white cursor-pointer"
                >
                  <Truck className="w-4 h-4 text-emerald-600" />
                  <span>Collector Login &amp; Onboarding</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleNavClick('auth')}
                  className="w-full flex items-center justify-center gap-2 px-3 py-2.5 rounded-lg text-sm font-bold text-white bg-slate-900 cursor-pointer"
                >
                  <KeyRound className="w-4 h-4" />
                  <span>{t('navLogin')}</span>
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </header>
  );
};
