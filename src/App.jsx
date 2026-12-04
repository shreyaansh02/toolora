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
      className="fixed bottom-5 right-5 z-[80] max-w-sm px-4 py-3 bg-paper border-2 border-ink shadow-[4px_4px_0px_#141413] text-ink flex items-center gap-2.5 font-mono text-xs"
    >
      <span
        className={`material-symbols-outlined text-[18px] ${
          toast.tone === 'success'
            ? 'text-sage'
            : toast.tone === 'error'
            ? 'text-signal'
            : 'text-ink'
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
    <div className="min-h-screen flex flex-col drafting-grid text-ink font-sans">
      <ScrollToTop />
      <Navbar />
      <main className="max-w-[1280px] w-full mx-auto px-4 sm:px-8 border-x border-ink/20 bg-desk/70 flex-1 flex flex-col">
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
