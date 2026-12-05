import React, { useState } from 'react';
import { Page } from './types';
import { LanguageProvider } from './contexts/LanguageContext';
import { AuthProvider, useAuth } from './contexts/AuthContext';
import { Navbar } from './components/Navbar';
import { Footer } from './components/Footer';
import { HomePage } from './components/HomePage';
import { WasteClassifierPage } from './components/WasteClassifierPage';
import { BinMonitorPage } from './components/BinMonitorPage';
import { DashboardPage } from './components/DashboardPage';
import { EducationPage } from './components/EducationPage';
import { AuthPage } from './components/AuthPage';
import { CollectorAuthPage } from './components/CollectorAuthPage';
import { CitizenDashboard } from './components/CitizenDashboard';
import { CollectorDashboard } from './components/CollectorDashboard';
import { AdminDashboard } from './components/AdminDashboard';
import { NotificationsDashboardPage } from './components/NotificationsDashboardPage';

function AppShell() {
  const { user } = useAuth();
  const [currentPage, setCurrentPage] = useState<Page>('home');
  const [focusedBinId, setFocusedBinId] = useState<string | null>(null);
  const [focusedComplaintId, setFocusedComplaintId] = useState<string | null>(null);

  const handleNavigate = (page: Page) => {
    setCurrentPage(page);
    if (page !== 'monitor') {
      setFocusedBinId(null);
    }
    if (!['collector', 'admin', 'citizen'].includes(page)) {
      setFocusedComplaintId(null);
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleOpenBin = (binId: string) => {
    setFocusedBinId(binId);
    setFocusedComplaintId(null);
    setCurrentPage('monitor');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleOpenComplaint = (complaintId: string, targetPage?: Page) => {
    setFocusedComplaintId(complaintId);
    setFocusedBinId(null);
    const dest: Page =
      targetPage ||
      (user?.role === 'admin'
        ? 'admin'
        : user?.role === 'collector'
          ? 'collector'
          : user?.role === 'citizen'
            ? 'citizen'
            : 'notifications');
    setCurrentPage(dest);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 text-slate-900 font-sans selection:bg-emerald-100 selection:text-emerald-900">
      <Navbar
        currentPage={currentPage}
        onNavigate={handleNavigate}
        onOpenBin={handleOpenBin}
        onOpenComplaint={handleOpenComplaint}
      />

      <main className="flex-1">
        {currentPage === 'home' && <HomePage onNavigate={handleNavigate} />}
        {currentPage === 'classifier' && <WasteClassifierPage onNavigate={handleNavigate} />}
        {currentPage === 'monitor' && (
          <BinMonitorPage
            onNavigate={handleNavigate}
            focusedBinId={focusedBinId}
            onClearFocusedBin={() => setFocusedBinId(null)}
          />
        )}
        {currentPage === 'notifications' && (
          <NotificationsDashboardPage
            onNavigate={handleNavigate}
            onOpenBin={handleOpenBin}
            onOpenComplaint={handleOpenComplaint}
          />
        )}
        {currentPage === 'dashboard' && (
          <DashboardPage
            onNavigate={handleNavigate}
            onOpenBin={handleOpenBin}
          />
        )}
        {currentPage === 'education' && <EducationPage onNavigate={handleNavigate} />}
        {currentPage === 'auth' && <AuthPage onNavigate={handleNavigate} />}
        {currentPage === 'collector-auth' && <CollectorAuthPage onNavigate={handleNavigate} />}
        {currentPage === 'citizen' && (
          <CitizenDashboard
            onNavigate={handleNavigate}
            focusedComplaintId={focusedComplaintId}
            onClearFocusedComplaint={() => setFocusedComplaintId(null)}
          />
        )}
        {currentPage === 'collector' && (
          <CollectorDashboard
            onNavigate={handleNavigate}
            focusedComplaintId={focusedComplaintId}
            onClearFocusedComplaint={() => setFocusedComplaintId(null)}
          />
        )}
        {currentPage === 'admin' && (
          <AdminDashboard
            onNavigate={handleNavigate}
            focusedComplaintId={focusedComplaintId}
            onClearFocusedComplaint={() => setFocusedComplaintId(null)}
          />
        )}
      </main>

      <Footer onNavigate={handleNavigate} />
    </div>
  );
}

export default function App() {
  return (
    <LanguageProvider>
      <AuthProvider>
        <AppShell />
      </AuthProvider>
    </LanguageProvider>
  );
}
