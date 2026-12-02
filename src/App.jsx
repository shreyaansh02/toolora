import React, { useEffect } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { WorkspaceProvider, useWorkspace } from './context/WorkspaceContext';
import Navbar from './components/Navbar';
import Footer from './components/Footer';
import QuickSearchModal from './components/QuickSearchModal';
import CloudImportModal from './components/CloudImportModal';
import FormatListModal from './components/FormatListModal';
import HomePage from './pages/HomePage';
import CategorySuitePage from './pages/CategorySuitePage';
import AllToolsDirectoryPage from './pages/AllToolsDirectoryPage';
import UploadStudioPage from './pages/UploadStudioPage';
import ToolPage from './pages/ToolPage';
import SecurityPrivacyPage from './pages/SecurityPrivacyPage';
import LoginPage from './pages/LoginPage';

function ScrollToTop() {
  const { pathname, hash } = useLocation();
  useEffect(() => {
    if (hash) {
      const target = document.getElementById(hash.slice(1));
      if (target) {
        target.scrollIntoView({ behavior: 'smooth' });
        return;
      }
    }
    window.scrollTo({ top: 0, behavior: 'instant' });
  }, [pathname, hash]);
  return null;
}

function ToastBanner() {
  const { toast } = useWorkspace();
  if (!toast) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-5 right-5 z-[80] max-w-sm px-4 py-3 rounded-xl bg-inverse-surface text-inverse-on-surface shadow-xl flex items-center gap-2.5 font-body-sm"
    >
      <span
        className={`material-symbols-outlined text-[18px] ${
          toast.tone === 'success'
            ? 'text-tertiary-fixed'
            : toast.tone === 'error'
            ? 'text-error-container'
            : 'text-inverse-primary'
        }`}
      >
        {toast.tone === 'success' ? 'check_circle' : toast.tone === 'error' ? 'error' : 'info'}
      </span>
      <span>{toast.message}</span>
    </div>
  );
}

function AppShell() {
  return (
    <div className="min-h-screen flex flex-col bg-surface text-on-surface">
      <ScrollToTop />
      <Navbar />
      <main className="w-full pt-16 bg-surface flex-1 flex flex-col">
        <Routes>
          <Route path="/" element={<HomePage />} />
          <Route path="/pdf-tools" element={<CategorySuitePage category="pdf" />} />
          <Route path="/image-tools" element={<CategorySuitePage category="image" />} />
          <Route path="/document-tools" element={<CategorySuitePage category="document" />} />
          <Route path="/all-tools-directory" element={<AllToolsDirectoryPage />} />
          <Route path="/upload-studio" element={<UploadStudioPage />} />
          <Route path="/tool/:toolId" element={<ToolPage />} />
          <Route path="/security-and-privacy" element={<SecurityPrivacyPage />} />
          <Route path="/login" element={<LoginPage />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </main>
      <Footer />
      <QuickSearchModal />
      <CloudImportModal />
      <FormatListModal />
      <ToastBanner />
    </div>
  );
}

export default function App() {
  return (
    <WorkspaceProvider>
      <AppShell />
    </WorkspaceProvider>
  );
}
