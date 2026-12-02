import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import {
  deleteBackendFile,
  fetchBackendHealth,
  getBackendFileDownloadUrl,
  listBackendFiles,
  purgeAllBackendFiles,
  uploadFilesToBackend,
} from '../services/apiClient';
import { computeSha256, getFileExtension, isImageFile } from '../engines/fileUtils';

const WorkspaceContext = createContext(null);

let localIdCounter = 1;

function mapServerFileToEntry(serverFile, rawFile = null) {
  return {
    id: serverFile.id,
    serverId: serverFile.id,
    storedOnBackend: true,
    file: rawFile,
    name: serverFile.originalName,
    size: serverFile.sizeBytes,
    type: serverFile.detectedMime || serverFile.declaredMime || 'application/octet-stream',
    ext: serverFile.ext || getFileExtension(serverFile.originalName),
    sha256: serverFile.sha256,
    previewUrl:
      serverFile.previewUrl || (rawFile && isImageFile(rawFile) ? URL.createObjectURL(rawFile) : null),
    downloadUrl: serverFile.downloadUrl || getBackendFileDownloadUrl(serverFile.id),
    addedAt: new Date(serverFile.createdAt).getTime(),
    expiresAt: new Date(serverFile.expiresAt).getTime(),
  };
}

export function WorkspaceProvider({ children }) {
  const [stagedFiles, setStagedFiles] = useState([]);
  const [backendHealth, setBackendHealth] = useState(null);
  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [uploadError, setUploadError] = useState('');
  const [activePreset, setActivePreset] = useState(null);
  const [quickSearchOpen, setQuickSearchOpen] = useState(false);
  const [cloudModalProvider, setCloudModalProvider] = useState(null);
  const [formatsModalOpen, setFormatsModalOpen] = useState(false);
  const [language, setLanguage] = useState('English (US)');
  const [recentOperations, setRecentOperations] = useState([]);
  const [toast, setToast] = useState(null);
  const [localUser, setLocalUser] = useState(() => {
    try {
      const saved = sessionStorage.getItem('toolora_local_user');
      return saved ? JSON.parse(saved) : null;
    } catch {
      return null;
    }
  });

  const showToast = useCallback((message, tone = 'info') => {
    const id = Date.now();
    setToast({ id, message, tone });
    setTimeout(() => {
      setToast((prev) => (prev && prev.id === id ? null : prev));
    }, 3800);
  }, []);

  const refreshBackendState = useCallback(async () => {
    try {
      const health = await fetchBackendHealth();
      setBackendHealth(health);
      const { files } = await listBackendFiles();
      setStagedFiles((prev) => {
        const localRawById = new Map(prev.map((p) => [p.id, p.file]));
        return (files || []).map((sf) => mapServerFileToEntry(sf, localRawById.get(sf.id) || null));
      });
      return health;
    } catch {
      setBackendHealth(null);
      return null;
    }
  }, []);

  useEffect(() => {
    refreshBackendState();
  }, [refreshBackendState]);

  // Global Cmd+K / Ctrl+K shortcut for Quick Search
  useEffect(() => {
    const onKeyDown = (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setQuickSearchOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const addFiles = useCallback(
    async (fileList) => {
      const rawFiles = Array.from(fileList || []);
      if (rawFiles.length === 0) return [];

      setUploadError('');
      setUploading(true);
      setUploadProgress(5);

      try {
        // Upload to real Express backend with byte-level progress + magic-byte validation
        const res = await uploadFilesToBackend(rawFiles, (pct) => setUploadProgress(pct));
        const newEntries = (res.files || []).map((sf, idx) =>
          mapServerFileToEntry(sf, rawFiles[idx] || null)
        );
        setStagedFiles((prev) => [...newEntries, ...prev]);
        // Refresh health metrics cleanly in background
        fetchBackendHealth()
          .then(setBackendHealth)
          .catch(() => {});
        return newEntries;
      } catch (err) {
        // Surface real backend validation rejections (413, 415, 422, 400) directly without faking success
        if (err.status && err.status >= 400 && err.status < 500) {
          setUploadError(err.message);
          showToast(err.message, 'error');
          throw err;
        }

        // Only if backend server is completely unreachable (NETWORK_ERROR), fall back cleanly to browser-local staging
        if (err.code === 'NETWORK_ERROR') {
          setBackendHealth(null);
          const now = Date.now();
          const fallbackEntries = await Promise.all(
            rawFiles.map(async (file) => ({
              id: `local-${now}-${localIdCounter++}`,
              serverId: null,
              storedOnBackend: false,
              file,
              name: file.name,
              size: file.size,
              type: file.type || 'application/octet-stream',
              ext: getFileExtension(file.name),
              sha256: await computeSha256(file),
              previewUrl: isImageFile(file) ? URL.createObjectURL(file) : null,
              downloadUrl: null,
              addedAt: now,
              expiresAt: now + 60 * 60 * 1000,
            }))
          );
          setStagedFiles((prev) => [...fallbackEntries, ...prev]);
          showToast('Backend API unreachable — staged locally in browser memory.', 'info');
          return fallbackEntries;
        }

        setUploadError(err.message || 'Upload failed.');
        showToast(err.message || 'Upload failed.', 'error');
        throw err;
      } finally {
        setUploading(false);
        setTimeout(() => setUploadProgress(0), 600);
      }
    },
    [showToast]
  );

  const removeFile = useCallback(
    async (id) => {
      const target = stagedFiles.find((f) => f.id === id);
      if (target?.storedOnBackend && target.serverId) {
        try {
          await deleteBackendFile(target.serverId);
        } catch {
          // Proceed with local removal if already expired/purged on server
        }
      }
      setStagedFiles((prev) => {
        const entry = prev.find((f) => f.id === id);
        if (entry?.previewUrl && entry.previewUrl.startsWith('blob:')) {
          URL.revokeObjectURL(entry.previewUrl);
        }
        return prev.filter((f) => f.id !== id);
      });
      fetchBackendHealth().then(setBackendHealth).catch(() => {});
    },
    [stagedFiles]
  );

  const clearFiles = useCallback(async () => {
    try {
      await purgeAllBackendFiles();
    } catch {
      // ignore if backend offline
    }
    setStagedFiles((prev) => {
      prev.forEach((f) => {
        if (f.previewUrl && f.previewUrl.startsWith('blob:')) {
          URL.revokeObjectURL(f.previewUrl);
        }
      });
      return [];
    });
    setUploadError('');
    fetchBackendHealth().then(setBackendHealth).catch(() => {});
    showToast('Temporary files purged from server disk and session.', 'success');
  }, [showToast]);

  const reorderStagedFiles = useCallback((fromIndex, toIndex) => {
    setStagedFiles((prev) => {
      if (toIndex < 0 || toIndex >= prev.length) return prev;
      const next = [...prev];
      const [moved] = next.splice(fromIndex, 1);
      next.splice(toIndex, 0, moved);
      return next;
    });
  }, []);

  const recordOperation = useCallback((op) => {
    setRecentOperations((prev) =>
      [{ id: `op-${Date.now()}`, timestamp: Date.now(), ...op }, ...prev].slice(0, 15)
    );
  }, []);

  const signInLocal = useCallback(
    (email, name) => {
      const userObj = {
        email,
        name: name || email.split('@')[0],
        plan: 'Local Sandbox Session',
        signedInAt: new Date().toISOString(),
      };
      setLocalUser(userObj);
      try {
        sessionStorage.setItem('toolora_local_user', JSON.stringify(userObj));
      } catch {
        // ignore storage errors
      }
      showToast(`Signed in locally as ${userObj.name}`, 'success');
    },
    [showToast]
  );

  const signOutLocal = useCallback(() => {
    setLocalUser(null);
    try {
      sessionStorage.removeItem('toolora_local_user');
    } catch {
      // ignore
    }
    showToast('Local session cleared.', 'info');
  }, [showToast]);

  return (
    <WorkspaceContext.Provider
      value={{
        stagedFiles,
        backendHealth,
        refreshBackendState,
        uploading,
        uploadProgress,
        uploadError,
        setUploadError,
        addFiles,
        removeFile,
        clearFiles,
        reorderStagedFiles,
        activePreset,
        setActivePreset,
        quickSearchOpen,
        setQuickSearchOpen,
        cloudModalProvider,
        setCloudModalProvider,
        formatsModalOpen,
        setFormatsModalOpen,
        language,
        setLanguage,
        recentOperations,
        recordOperation,
        localUser,
        signInLocal,
        signOutLocal,
        toast,
        showToast,
      }}
    >
      {children}
    </WorkspaceContext.Provider>
  );
}

export function useWorkspace() {
  const ctx = useContext(WorkspaceContext);
  if (!ctx) throw new Error('useWorkspace must be used inside WorkspaceProvider');
  return ctx;
}
