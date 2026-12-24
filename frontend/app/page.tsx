"use client";

import { useState, useEffect, useCallback, useMemo, useRef, Fragment } from 'react';
import { createPortal } from 'react-dom';
import {
  Loader2, LogOut, FolderPlus, Search, Home as HomeIcon,
  Scissors, FolderUp, Upload, Copy, Save, X, RotateCcw,
  CheckSquare, Square, Trash2, CheckCircle2, AlertTriangle,
  Download, List, Pause, Play, Pencil, LayoutGrid, RefreshCw, AlertCircle, Eye, EyeOff, ShieldCheck,
  LayoutDashboard, Clock, File as FileIcon, Folder, ChevronRight, Music, Image, Link2, UsersRound,
  Tag, Activity, UserCircle, Palette, ScanLine
} from 'lucide-react';

import { FileItem, UserRecord, StorageStats, ActivityEntry } from './types';
import { api } from './utils/api';
import FilePreview from './components/FilePreview';
import ShareModal from './components/ShareModal';
import AdminPanel from './components/AdminPanel';
import FileCard from './components/FileCard';
import SecurityModal from './components/SecurityModal';
import UploadLinksModal from './components/UploadLinksModal';
import UploadLinkPage from './components/UploadLinkPage';
import FolderShareModal from './components/FolderShareModal';
import ProfileModal from './components/ProfileModal';
import ShareDestinationModal from './components/ShareDestinationModal';
import MoveDestinationModal from './components/MoveDestinationModal';
import DuplicatesModal from './components/DuplicatesModal';

async function readEntryRecursive(
  entry: FileSystemEntry,
  pathPrefix: string
): Promise<{ file: File; relPath: string }[]> {
  if (entry.isFile) {
    const fe = entry as FileSystemFileEntry;
    return new Promise(resolve => fe.file(f => resolve([{ file: f, relPath: pathPrefix + f.name }])));
  }
  const de = entry as FileSystemDirectoryEntry;
  const prefix = pathPrefix + de.name + '/';
  const reader = de.createReader();
  const all: FileSystemEntry[] = [];
  while (true) {
    const batch: FileSystemEntry[] = await new Promise((res, rej) => reader.readEntries(res, rej));
    if (batch.length === 0) break;
    all.push(...batch);
  }
  const results: { file: File; relPath: string }[] = [];
  for (const e of all) {
    const sub = await readEntryRecursive(e, prefix);
    results.push(...sub);
  }
  return results;
}

export default function Home() {
  const [token, setToken] = useState<string | null>(null);
  const [isAdmin, setIsAdmin] = useState(false);
  const [currentPath, setCurrentPath] = useState("");
  const [files, setFiles] = useState<FileItem[]>([]);
  const [storage, setStorage] = useState<StorageStats | null>(null);
  const [allUsers, setAllUsers] = useState<UserRecord[]>([]);
  const [systemStats, setSystemStats] = useState(null);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState("");
  const [viewMode, setViewMode] = useState<'list' | 'grid'>('grid');
  const [shareLink, setShareLink] = useState<string | undefined>(undefined);
  const [showPassword, setShowPassword] = useState(false);
  const [authMsg, setAuthMsg] = useState<{ text: string, type: 'error' | 'success' } | null>(null);
  const [regPassword, setRegPassword] = useState("");

  const [previewItem, setPreviewItem] = useState<FileItem | null>(null);
  const [shareTargetItem, setShareTargetItem] = useState<FileItem | null>(null);
  const [shareDays, setShareDays] = useState(7);
  const [showAdminPanel, setShowAdminPanel] = useState(false);
  const [showFolderModal, setShowFolderModal] = useState(false);
  const [newFolderName, setNewFolderName] = useState("");
  const [renameTarget, setRenameTarget] = useState<FileItem | null>(null);
  const [moveTarget, setMoveTarget] = useState<FileItem | null>(null);
  const [newFileName, setNewFileName] = useState("");
  const [deleteTarget, setDeleteTarget] = useState<FileItem | null>(null);
  const [batchDeleteItems, setBatchDeleteItems] = useState<string[] | null>(null);
  const [selectedNames, setSelectedNames] = useState<string[]>([]);
  const [clipboard, setClipboard] = useState<{ action: 'cut' | 'copy', names: string[], sourcePath: string } | null>(null);

  const [uploadQueue, setUploadQueue] = useState<any[]>([]);
  const [controllers] = useState(new Map<string, XMLHttpRequest | AbortController>());
  const [isPaused, setIsPaused] = useState(false);
  const [showUploadProgress, setShowUploadProgress] = useState(false);

  const pendingRef = useRef<any[]>([]);
  const activeRef = useRef(0);
  const isPausedRef = useRef(false);
  const processNextRef = useRef<() => void>(() => {});
  const profileMenuRef = useRef<HTMLDivElement>(null);
  const profileBtnRef = useRef<HTMLButtonElement>(null);
  const profilePortalRef = useRef<HTMLDivElement>(null);
  const [profileMenuPos, setProfileMenuPos] = useState({ top: 0, right: 0 });
  const [activeShareId, setActiveShareId] = useState<string | null>(null);

  const [searchMode, setSearchMode] = useState<'global' | 'local'>('local');
  const [showBatchRename, setShowBatchRename] = useState(false);
  const [batchPrefix, setBatchPrefix] = useState("");
  const [batchSuffix, setBatchSuffix] = useState("");
  const [isCleaningTrash, setIsCleaningTrash] = useState(false);

  const [sortBy, setSortBy] = useState<'name' | 'size' | 'date'>('name');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');
  const [showSecurityModal, setShowSecurityModal] = useState(false);
  const [showProfileModal, setShowProfileModal] = useState(false);
  const [profileModalTab, setProfileModalTab] = useState<'profile' | 'security' | 'appearance'>('profile');
  const [showDuplicatesModal, setShowDuplicatesModal] = useState(false);
  const [appName, setAppName] = useState('Holy Nimbus');
  const [isDemoMode, setIsDemoMode] = useState(false);
  const [profileUsername, setProfileUsername] = useState('');
  const [profileAvatarUrl, setProfileAvatarUrl] = useState<string | null>(null);
  const [showProfileMenu, setShowProfileMenu] = useState(false);
  const [showUploadLinksModal, setShowUploadLinksModal] = useState(false);
  const [showFolderShareModal, setShowFolderShareModal] = useState(false);
  const [activeUploadLinkId, setActiveUploadLinkId] = useState<string | null>(null);
  const [totpPending, setTotpPending] = useState<{ username: string; password: string } | null>(null);
  const [totpLoginCode, setTotpLoginCode] = useState('');
  const [showRecentPanel, setShowRecentPanel] = useState(false);
  const [recentFiles, setRecentFiles] = useState<any[]>([]);
  const [recentTab, setRecentTab] = useState<'recent' | 'activity'>('recent');
  const [activityEntries, setActivityEntries] = useState<ActivityEntry[]>([]);
  const [allTags, setAllTags] = useState<string[]>([]);
  const [activeTagFilter, setActiveTagFilter] = useState<string | null>(null);
  const [duplicateConflict, setDuplicateConflict] = useState<{ existing: string[], pendingFiles: File[] } | null>(null);
  const [isDroppingFromOS, setIsDroppingFromOS] = useState(false);
  const [pendingShareFiles, setPendingShareFiles] = useState<File[] | null>(null);
  const [showShareDestination, setShowShareDestination] = useState(false);

  useEffect(() => {
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.getRegistrations().then(regs => regs.forEach(r => r.unregister()));
    }
  }, []);

  useEffect(() => {
    fetch('/api/config')
      .then(r => r.json())
      .then(d => { if (d.appName) setAppName(d.appName); if (d.demoMode) setIsDemoMode(true); })
      .catch(() => {});
  }, []);

  // Phase 1: retrieve files from the SW cache into state (runs at mount, token may be null)
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    if (!params.has('share')) return;
    window.history.replaceState({}, '', window.location.pathname);

    (async () => {
      try {
        const cache = await caches.open('hc-share-queue');
        const keys = await cache.keys();
        if (keys.length === 0) return;
        const files: File[] = [];
        for (const req of keys) {
          const res = await cache.match(req);
          if (!res) continue;
          const blob = await res.blob();
          const filename = decodeURIComponent(req.url.split('/hc-share-queue/')[1] || 'shared-file');
          files.push(new File([blob], filename, { type: blob.type || res.headers.get('Content-Type') || 'application/octet-stream' }));
          await cache.delete(req);
        }
        if (files.length > 0) setPendingShareFiles(files);
      } catch (e) {
        console.error('Share target retrieval failed:', e);
      }
    })();
  }, []);

  // Phase 2: once token is available and files are waiting, show the destination picker
  useEffect(() => {
    if (token && pendingShareFiles && pendingShareFiles.length > 0) {
      setShowShareDestination(true);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token, pendingShareFiles]);

  const passwordRequirements = useMemo(() => ({
    length: regPassword.length >= 12,
    upper: /[A-Z]/.test(regPassword),
    number: /[0-9]/.test(regPassword),
    special: /[^A-Za-z0-9]/.test(regPassword)
  }), [regPassword]);

  const batchStats = useMemo(() => {
    if (uploadQueue.length === 0) return { percent: 0, totalSize: 0, uploadedSize: 0 };
    const totalSize = uploadQueue.reduce((acc, t) => acc + (t.size || 0), 0);
    const uploadedSize = uploadQueue.reduce((acc, t) => acc + ((t.progress / 100) * (t.size || 0)), 0);
    return {
      percent: Math.round((uploadedSize / (totalSize || 1)) * 100) || 0,
      totalSize: (totalSize / 1024 ** 3).toFixed(2),
      uploadedSize: (uploadedSize / 1024 ** 3).toFixed(2)
    };
  }, [uploadQueue]);

  const loadData = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    try {
      let fileData: FileItem[];
      if (activeTagFilter) {
        fileData = await api.fetchTaggedFiles(token, activeTagFilter);
      } else if (searchMode === 'global' && searchQuery) {
        fileData = await api.fetchFiles(token, currentPath, searchQuery);
      } else {
        fileData = await api.fetchFiles(token, currentPath);
      }
      setFiles(fileData || []);
      const storageData = await api.fetchStorageStats(token);
      setStorage(storageData);
    } catch (err: any) {
      if (err.message === "Unauthorized") {
        localStorage.removeItem("pdc_token");
        localStorage.removeItem("pdc_admin");
        setToken(null);
        setIsAdmin(false);
        setAuthMsg({ text: "Session Expired", type: 'error' });
      }
      console.error(err);
    } finally { setLoading(false); }
  }, [token, currentPath, searchQuery, searchMode, activeTagFilter]);

  const loadDataRef = useRef(loadData);
  useEffect(() => { loadDataRef.current = loadData; }, [loadData]);

  const startXHR = useCallback((task: any) => {
    const formData = new FormData();
    formData.append('path', task.uploadPath);
    formData.append('files', task.file);
    formData.append('relativePaths', task.relPath ?? ((task.file as any).webkitRelativePath || task.file.name));

    const xhr = new XMLHttpRequest();
    controllers.set(task.id, xhr);
    const startTime = Date.now();

    xhr.open('POST', '/api/upload');
    xhr.setRequestHeader('Authorization', task.token);

    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) {
        const percent = Math.round((e.loaded / e.total) * 100);
        const duration = (Date.now() - startTime) / 1000;
        const bps = duration > 0 ? e.loaded / duration : 0;
        const speedText = bps > 1024 * 1024
          ? `${(bps / (1024 * 1024)).toFixed(1)} MB/s`
          : `${(bps / 1024).toFixed(0)} KB/s`;
        const remainingSecs = bps > 0 ? (e.total - e.loaded) / bps : 0;
        const eta = remainingSecs > 3600
          ? `${Math.floor(remainingSecs / 3600)}h ${Math.floor((remainingSecs % 3600) / 60)}m`
          : remainingSecs > 60
          ? `${Math.floor(remainingSecs / 60)}m ${Math.floor(remainingSecs % 60)}s`
          : `${Math.ceil(remainingSecs)}s`;
        setUploadQueue(q => q.map(t => t.id === task.id
          ? { ...t, progress: percent, speed: speedText, eta, status: 'uploading' }
          : t));
      }
    };

    xhr.onload = () => {
      controllers.delete(task.id);
      if (xhr.status === 403) {
        setUploadQueue(q => q.map(t => t.id === task.id ? { ...t, status: 'error', progress: 0 } : t));
        alert("Upload Failed: Storage Quota Exceeded.");
        isPausedRef.current = true;
        setIsPaused(true);
        activeRef.current--;
        return;
      }
      setUploadQueue(q => q.map(t => t.id === task.id ? { ...t, status: 'completed', progress: 100, file: null } : t));
      activeRef.current--;
      if (activeRef.current === 0 && pendingRef.current.length === 0) {
        loadDataRef.current();
      } else {
        processNextRef.current();
      }
    };

    xhr.onerror = () => {
      controllers.delete(task.id);
      setUploadQueue(q => q.map(t => t.id === task.id ? { ...t, status: 'error' } : t));
      activeRef.current--;
      processNextRef.current();
    };

    xhr.send(formData);
  }, [controllers]);

  const CHUNKED_THRESHOLD = 50 * 1024 * 1024; // 50 MB
  const CHUNK_SIZE = 5 * 1024 * 1024; // 5 MB

  const startChunkedUpload = useCallback(async (task: any) => {
    const file: File = task.file;
    const abortController = new AbortController();
    controllers.set(task.id, abortController);

    setUploadQueue(q => q.map(t => t.id === task.id ? { ...t, status: 'uploading' } : t));

    const fingerprintKey = `hc_upload_${file.name}_${file.size}_${task.uploadPath}`;

    try {
      let uploadId: string;
      let startOffset = 0;

      // Check for resumable session
      const savedId = localStorage.getItem(fingerprintKey);
      if (savedId) {
        const status = await api.getUploadStatus(task.token, savedId);
        if (status && status.currentOffset > 0) {
          uploadId = savedId;
          startOffset = status.currentOffset;
        } else {
          localStorage.removeItem(fingerprintKey);
          uploadId = '';
        }
      } else {
        uploadId = '';
      }

      if (!uploadId) {
        const beginRes = await fetch('/api/upload/begin', {
          method: 'POST',
          headers: { 'Authorization': task.token, 'Content-Type': 'application/json' },
          body: JSON.stringify({ filename: file.name, size: file.size, path: task.uploadPath }),
          signal: abortController.signal,
        });
        if (!beginRes.ok) throw new Error('Begin failed');
        const data = await beginRes.json();
        uploadId = data.uploadId;
        localStorage.setItem(fingerprintKey, uploadId);
      }

      const startTime = Date.now();
      let offset = startOffset;

      while (offset < file.size) {
        const chunkEnd = Math.min(offset + CHUNK_SIZE, file.size);
        const chunk = file.slice(offset, chunkEnd);

        const res = await fetch(`/api/upload/${uploadId}`, {
          method: 'PATCH',
          headers: {
            'Authorization': task.token,
            'Upload-Offset': String(offset),
            'Content-Type': 'application/octet-stream',
          },
          body: chunk,
          signal: abortController.signal,
        });
        if (!res.ok) throw new Error('Chunk failed');

        offset = chunkEnd;
        const percent = Math.round(offset / file.size * 100);
        const duration = (Date.now() - startTime) / 1000;
        const bps = duration > 0 ? (offset - startOffset) / duration : 0;
        const speedText = bps > 1024 * 1024
          ? `${(bps / (1024 * 1024)).toFixed(1)} MB/s`
          : `${(bps / 1024).toFixed(0)} KB/s`;
        const remainingSecs = bps > 0 ? (file.size - offset) / bps : 0;
        const eta = remainingSecs > 3600
          ? `${Math.floor(remainingSecs / 3600)}h ${Math.floor((remainingSecs % 3600) / 60)}m`
          : remainingSecs > 60
          ? `${Math.floor(remainingSecs / 60)}m ${Math.floor(remainingSecs % 60)}s`
          : `${Math.ceil(remainingSecs)}s`;
        setUploadQueue(q => q.map(t => t.id === task.id
          ? { ...t, progress: percent, speed: speedText, eta, status: 'uploading' }
          : t));
      }

      const completeRes = await fetch(`/api/upload/${uploadId}/complete`, {
        method: 'POST',
        headers: { 'Authorization': task.token },
        signal: abortController.signal,
      });
      if (!completeRes.ok) throw new Error('Complete failed');

      localStorage.removeItem(fingerprintKey);
      controllers.delete(task.id);
      setUploadQueue(q => q.map(t => t.id === task.id ? { ...t, status: 'completed', progress: 100, file: null } : t));
    } catch {
      controllers.delete(task.id);
      setUploadQueue(q => q.map(t => t.id === task.id ? { ...t, status: 'error' } : t));
    } finally {
      activeRef.current--;
      if (activeRef.current === 0 && pendingRef.current.length === 0) {
        loadDataRef.current();
      } else {
        processNextRef.current();
      }
    }
  }, [controllers]);

  const processNext = useCallback(() => {
    if (isPausedRef.current) return;
    while (activeRef.current < 2 && pendingRef.current.length > 0) {
      const task = pendingRef.current.shift()!;
      activeRef.current++;
      if (task.file && task.file.size >= CHUNKED_THRESHOLD) {
        startChunkedUpload(task);
      } else {
        startXHR(task);
      }
    }
  }, [startXHR, startChunkedUpload]);

  useEffect(() => { processNextRef.current = processNext; }, [processNext]);

  const retryTask = useCallback((taskId: string) => {
    setUploadQueue(q => {
      const task = q.find(t => t.id === taskId);
      if (!task || !task.file) return q;
      const reset = { ...task, status: 'pending', progress: 0, speed: '', eta: '' };
      pendingRef.current.push(reset);
      processNextRef.current();
      return q.map(t => t.id === taskId ? reset : t);
    });
  }, []);

  const navigateTo = (path: string) => {
    setCurrentPath(path);
    const url = path ? `?path=${encodeURIComponent(path)}` : window.location.pathname;
    window.history.pushState({ path }, "", url);
  };

  const handleEmptyTrash = async () => {
    if (!confirm("Permanently delete all items in trash?")) return;
    setIsCleaningTrash(true);
    try {
      await api.emptyTrash(token!);
      if (currentPath === ".trash") loadData();
      else {
        const storageData = await api.fetchStorageStats(token!);
        setStorage(storageData);
      }
    } catch (err) { console.error(err); } finally { setIsCleaningTrash(false); }
  };

  const handleRestore = async (name: string) => {
    try {
      await api.restoreFile(token!, name);
      loadData();
    } catch (err) { console.error(err); }
  };

  const handleRestoreAll = async () => {
    if (!confirm("Restore all items to your home folder?")) return;
    try {
      await api.restoreAllTrash(token!);
      loadData();
    } catch (err) { console.error("Restore all failed:", err); }
  };

  const handleBulkDownload = () => {
    const paths = selectedNames.map(name => currentPath ? `${currentPath}/${name}` : name);
    const url = api.zipDownloadUrl(token!, paths);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'download.zip';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };

  useEffect(() => {
    const handlePopState = () => {
      const params = new URLSearchParams(window.location.search);
      setCurrentPath(params.get("path") || "");
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  const proceedWithUpload = (filesArray: File[], destPath?: string) => {
    const currentToken = token;
    if (!currentToken) return;
    isPausedRef.current = false;
    setIsPaused(false);
    setShowUploadProgress(true);
    const newTasks = filesArray.map(f => ({
      id: Math.random().toString(36).substring(7),
      fileName: f.name,
      size: f.size,
      progress: 0,
      speed: '',
      eta: '',
      status: 'pending',
      file: f,
      token: currentToken,
      uploadPath: destPath ?? currentPath,
    }));
    setUploadQueue(q => [...q, ...newTasks]);
    pendingRef.current = [...pendingRef.current, ...newTasks];
    processNext();
  };

  const handleUpload = async (fileList: FileList | File[]) => {
    if (!token) return;

    const filesArray = Array.from(fileList).filter(file => {
      const path = (file as any).webkitRelativePath || file.name;
      return !path.includes('node_modules/') && !path.includes('.git/');
    });

    const rootLevelFiles = filesArray.filter(f => {
      const rel = (f as any).webkitRelativePath;
      return !rel || !rel.includes('/');
    });
    const conflicts = rootLevelFiles.filter(f => files.some(fi => fi.name === f.name)).map(f => f.name);

    if (conflicts.length > 0) {
      setDuplicateConflict({ existing: conflicts, pendingFiles: filesArray });
      return;
    }

    proceedWithUpload(filesArray);
  };

  const proceedWithDnDEntries = useCallback((entries: { file: File; relPath: string }[]) => {
    const currentToken = token;
    if (!currentToken || entries.length === 0) return;
    isPausedRef.current = false;
    setIsPaused(false);
    setShowUploadProgress(true);
    const newTasks = entries.map(({ file, relPath }) => ({
      id: Math.random().toString(36).substring(7),
      fileName: file.name,
      relPath,
      size: file.size,
      progress: 0,
      speed: '',
      eta: '',
      status: 'pending',
      file,
      token: currentToken,
      uploadPath: currentPath,
    }));
    setUploadQueue(q => [...q, ...newTasks]);
    pendingRef.current = [...pendingRef.current, ...newTasks];
    processNext();
  }, [token, currentPath, processNext]);

  const handleDragOver = useCallback((e: React.DragEvent<HTMLDivElement>) => {
    if (Array.from(e.dataTransfer.types).includes('Files')) {
      e.preventDefault();
      setIsDroppingFromOS(true);
    }
  }, []);

  const handleDragLeave = useCallback((e: React.DragEvent<HTMLDivElement>) => {
    if (!e.currentTarget.contains(e.relatedTarget as Node)) {
      setIsDroppingFromOS(false);
    }
  }, []);

  const handleOSDrop = useCallback(async (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDroppingFromOS(false);
    if (!Array.from(e.dataTransfer.types).includes('Files')) return;
    const items = Array.from(e.dataTransfer.items);
    const all: { file: File; relPath: string }[] = [];
    for (const item of items) {
      const entry = (item as any).webkitGetAsEntry?.() as FileSystemEntry | null;
      if (entry) {
        const sub = await readEntryRecursive(entry, '');
        all.push(...sub);
      } else {
        const f = item.getAsFile();
        if (f) all.push({ file: f, relPath: f.name });
      }
    }
    const filtered = all.filter(({ relPath }) =>
      !relPath.includes('node_modules/') && !relPath.includes('.git/')
    );
    proceedWithDnDEntries(filtered);
  }, [proceedWithDnDEntries]);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const sid = params.get("s");
    if (sid) { setActiveShareId(sid); setLoading(false); return; }
    const ulid = params.get("ul");
    if (ulid) { setActiveUploadLinkId(ulid); setLoading(false); return; }
    const t = localStorage.getItem("pdc_token");
    if (t) {
      setToken(t);
      setIsAdmin(localStorage.getItem("pdc_admin") === "true");
      setCurrentPath(params.get("path") || "");
    } else { setLoading(false); }
  }, []);

  useEffect(() => {
    if (token && !activeShareId) {
      loadData();
      api.getMe(token).then(d => { if (d.username) setProfileUsername(d.username); });
      api.fetchAvatarBlob(token).then(url => { if (url) setProfileAvatarUrl(url); });
    }
  }, [token, loadData, activeShareId]);

  useEffect(() => {
    if (token) api.listAllTags(token).then(setAllTags).catch(() => {});
  }, [token]);

  useEffect(() => {
    if (!token) return;
    let es: EventSource;
    let retryTimer: ReturnType<typeof setTimeout>;
    const connect = () => {
      es = new EventSource(`/api/events?token=${encodeURIComponent(token)}`);
      es.onmessage = (e) => {
        if (e.data === 'file_changed') loadDataRef.current();
      };
      es.onerror = () => {
        es.close();
        retryTimer = setTimeout(connect, 3000);
      };
    };
    connect();
    return () => { es?.close(); clearTimeout(retryTimer); };
  }, [token]);

  const displayedFiles = useMemo(() => {
    let result = files;
    if (searchMode === 'local' && searchQuery) {
      result = result.filter(f => f.name.toLowerCase().includes(searchQuery.toLowerCase()));
    }
    return [...result].sort((a, b) => {
      if (a.isDir !== b.isDir) return a.isDir ? -1 : 1;
      let cmp = 0;
      if (sortBy === 'name') cmp = a.name.localeCompare(b.name);
      else if (sortBy === 'size') cmp = (a.size || 0) - (b.size || 0);
      else if (sortBy === 'date') cmp = (a.modTime || 0) - (b.modTime || 0);
      return sortDir === 'asc' ? cmp : -cmp;
    });
  }, [files, searchQuery, searchMode, sortBy, sortDir]);

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      if (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT') return;
      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.key === 'a') {
        e.preventDefault();
        setSelectedNames(files.map(f => f.name));
      } else if (e.key === 'Escape') {
        setSelectedNames([]);
        setClipboard(null);
      } else if ((e.key === 'Delete' || e.key === 'Backspace') && selectedNames.length > 0) {
        e.preventDefault();
        setBatchDeleteItems(selectedNames);
      } else if (mod && e.key === 'c' && selectedNames.length > 0) {
        e.preventDefault();
        setClipboard({ action: 'copy', names: selectedNames, sourcePath: currentPath });
        setSelectedNames([]);
      } else if (mod && e.key === 'x' && selectedNames.length > 0) {
        e.preventDefault();
        setClipboard({ action: 'cut', names: selectedNames, sourcePath: currentPath });
        setSelectedNames([]);
      } else if (mod && e.key === 'v' && clipboard) {
        e.preventDefault();
        fetch('/api/paste', {
          method: 'POST',
          headers: { 'Authorization': token!, 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: clipboard.action, sourcePath: clipboard.sourcePath, destPath: currentPath, items: clipboard.names }),
        }).then(() => { setClipboard(null); loadData(); });
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [files, selectedNames, clipboard, currentPath, token, loadData]);

  useEffect(() => {
    if (!showProfileMenu) return;
    const handler = (e: MouseEvent) => {
      const inBtn = profileMenuRef.current?.contains(e.target as Node);
      const inPortal = profilePortalRef.current?.contains(e.target as Node);
      if (!inBtn && !inPortal) setShowProfileMenu(false);
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [showProfileMenu]);

  if (activeUploadLinkId) return <UploadLinkPage id={activeUploadLinkId} />;
  if (activeShareId) return <SharePreviewPage shareId={activeShareId} appName={appName} />;

  if (!token && !loading) {
    return (
      <div className="bg-page flex items-center justify-center p-6" style={{ minHeight: '100vh' }}>
        {authMsg && (
          <div className="fixed top-8 left-1/2 -translate-x-1/2 animate-in slide-in-from-top duration-300 z-[100]">
            <div className={`px-5 py-3 rounded-2xl font-semibold text-sm flex items-center gap-2.5 shadow-2xl ${
              authMsg.type === 'success'
                ? 'bg-green-500/15 border border-green-500/25 text-green-300'
                : 'bg-red-500/15 border border-red-500/25 text-red-300'
            }`}>
              {authMsg.type === 'success' ? <CheckCircle2 size={15} /> : <AlertCircle size={15} />}
              {authMsg.text}
            </div>
          </div>
        )}

        <div className="w-full max-w-sm">
          <div className="text-center mb-10">
            <div className="w-16 h-16 mx-auto mb-5 rounded-2xl bg-gradient-to-br from-blue-500 to-blue-700 flex items-center justify-center shadow-[0_0_40px_rgba(59,130,246,0.5)]">
              <span className="text-white font-extrabold text-2xl">H</span>
            </div>
            <h1 className="text-3xl font-bold text-white tracking-tight">{appName}</h1>
            <p className="text-slate-500 text-sm mt-1">Secure File Vault</p>
          </div>

          <div className="glass-elevated rounded-3xl p-8 shadow-[0_25px_60px_rgba(0,0,0,0.6)]">
            {totpPending ? (
              <div className="space-y-4">
                <div className="text-center mb-2">
                  <div className="w-14 h-14 mx-auto mb-4 bg-blue-500/15 rounded-2xl flex items-center justify-center">
                    <ShieldCheck size={24} className="text-blue-400" />
                  </div>
                  <p className="text-white font-semibold text-sm">Two-Factor Authentication</p>
                  <p className="text-slate-500 text-xs mt-1">Enter the 6-digit code from your authenticator app</p>
                </div>
                {authMsg && (
                  <div className={`px-4 py-3 rounded-2xl text-sm font-medium flex items-center gap-2 ${authMsg.type === 'error' ? 'bg-red-500/15 border border-red-500/25 text-red-300' : 'bg-green-500/15 border border-green-500/25 text-green-300'}`}>
                    {authMsg.type === 'success' ? <CheckCircle2 size={14} /> : <AlertCircle size={14} />}
                    {authMsg.text}
                  </div>
                )}
                <input
                  type="text"
                  placeholder="000000"
                  inputMode="numeric"
                  maxLength={6}
                  autoFocus
                  className="glass-input w-full rounded-2xl px-5 py-4 text-sm font-medium text-center tracking-[0.4em]"
                  value={totpLoginCode}
                  onChange={e => setTotpLoginCode(e.target.value.replace(/\D/g, ''))}
                  onKeyDown={async e => {
                    if (e.key === 'Enter' && totpLoginCode.length === 6) {
                      try {
                        const res = await api.login(totpPending.username, totpPending.password, totpLoginCode);
                        setToken(res.token);
                        setIsAdmin(res.isAdmin);
                        localStorage.setItem('pdc_token', res.token);
                        localStorage.setItem('pdc_admin', res.isAdmin ? 'true' : 'false');
                        setTotpPending(null);
                      } catch (err: any) {
                        setAuthMsg({ text: err.message || 'Invalid code', type: 'error' });
                        setTimeout(() => setAuthMsg(null), 4000);
                      }
                    }
                  }}
                />
                <button
                  onClick={async () => {
                    if (totpLoginCode.length !== 6) return;
                    try {
                      const res = await api.login(totpPending.username, totpPending.password, totpLoginCode);
                      setToken(res.token);
                      setIsAdmin(res.isAdmin);
                      localStorage.setItem('pdc_token', res.token);
                      localStorage.setItem('pdc_admin', res.isAdmin ? 'true' : 'false');
                      setTotpPending(null);
                    } catch (err: any) {
                      setAuthMsg({ text: err.message || 'Invalid code', type: 'error' });
                      setTimeout(() => setAuthMsg(null), 4000);
                    }
                  }}
                  disabled={totpLoginCode.length !== 6}
                  className="w-full bg-gradient-to-r from-blue-600 to-blue-500 text-white py-4 rounded-2xl font-semibold text-sm shadow-[0_4px_20px_rgba(59,130,246,0.4)] hover:brightness-110 transition-all active:scale-[0.98] disabled:opacity-50">
                  Verify
                </button>
                <button
                  onClick={() => { setTotpPending(null); setTotpLoginCode(''); setAuthMsg(null); }}
                  className="w-full glass py-3 rounded-2xl text-slate-400 text-sm font-semibold hover:text-white transition-all">
                  Back
                </button>
              </div>
            ) : (
              <>
              <form onSubmit={async (e) => {
              e.preventDefault();
              const target = e.target as HTMLFormElement;
              const user = (target.elements.namedItem('username') as HTMLInputElement).value;
              const pass = (target.elements.namedItem('password') as HTMLInputElement).value;
              const isReg = (e.nativeEvent as any).submitter.name === 'register';
              if (isReg && !Object.values(passwordRequirements).every(Boolean)) {
                setAuthMsg({ text: "Requirements not met", type: 'error' });
                return;
              }
              try {
                if (isReg) {
                  await api.register(user, pass);
                  setAuthMsg({ text: "Request sent — awaiting admin approval", type: 'success' });
                } else {
                  const res = await api.login(user, pass);
                  if (res.requiresTOTP) {
                    setTotpPending({ username: user, password: pass });
                    setTotpLoginCode('');
                    return;
                  }
                  setToken(res.token);
                  setIsAdmin(res.isAdmin);
                  localStorage.setItem('pdc_token', res.token);
                  localStorage.setItem('pdc_admin', res.isAdmin ? 'true' : 'false');
                }
              } catch (err: any) {
                setAuthMsg({ text: err.message || "Access denied — check credentials or approval status", type: 'error' });
                setTimeout(() => setAuthMsg(null), 4000);
              }
            }} className="space-y-3">

              <input name="username" type="text" required placeholder="Username"
                className="glass-input w-full rounded-2xl px-5 py-4 text-sm font-medium"
              />

              <div className="relative">
                <input
                  name="password"
                  type={showPassword ? "text" : "password"}
                  required
                  placeholder="Password"
                  onChange={(e) => setRegPassword(e.target.value)}
                  className="glass-input w-full rounded-2xl px-5 py-4 pr-14 text-sm font-medium"
                />
                <button type="button" onClick={() => setShowPassword(!showPassword)}
                  className="absolute right-5 top-1/2 -translate-y-1/2 text-slate-500 hover:text-blue-400 transition-colors">
                  {showPassword ? <EyeOff size={17} /> : <Eye size={17} />}
                </button>
              </div>

              {regPassword.length > 0 && (
                <div className="glass rounded-2xl p-4 grid grid-cols-2 gap-2">
                  {[
                    { label: '12+ Characters', met: passwordRequirements.length },
                    { label: 'Uppercase', met: passwordRequirements.upper },
                    { label: 'Number', met: passwordRequirements.number },
                    { label: 'Symbol', met: passwordRequirements.special },
                  ].map(req => (
                    <div key={req.label} className={`text-xs font-medium flex items-center gap-2 ${req.met ? 'text-green-400' : 'text-slate-600'}`}>
                      <div className={`w-1.5 h-1.5 rounded-full flex-shrink-0 ${req.met ? 'bg-green-400' : 'bg-slate-700'}`} />
                      {req.label}
                    </div>
                  ))}
                </div>
              )}

              <button name="login" type="submit"
                className="w-full bg-gradient-to-r from-blue-600 to-blue-500 text-white py-4 rounded-2xl font-semibold text-sm shadow-[0_4px_20px_rgba(59,130,246,0.4)] hover:shadow-[0_4px_30px_rgba(59,130,246,0.6)] hover:brightness-110 transition-all active:scale-[0.98]">
                Sign In
              </button>

              <button name="register" type="submit"
                className="w-full glass py-4 rounded-2xl text-slate-400 text-sm font-semibold hover:text-white hover:border-white/15 transition-all active:scale-[0.98]">
                Request Access
              </button>
            </form>
            {isDemoMode && (
              <p className="text-center text-xs text-slate-500 mt-2">Use username <span className="text-slate-300 font-mono">demo</span> with any password to start a trial session.</p>
            )}
              </>
            )}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="bg-page pb-36">
      <div className="max-w-5xl mx-auto px-4 py-8 md:px-10 md:py-10">

        {/* Header */}
        <header className="flex flex-col md:flex-row justify-between items-start md:items-center gap-6 mb-8">
          <div>
          <div
            onClick={() => navigateTo("")}
            className="flex items-center gap-3 cursor-pointer select-none group w-fit"
          >
            <div className="w-11 h-11 rounded-full overflow-hidden shrink-0 logo-mark transition-opacity group-hover:opacity-100">
              <img src="/nimbus-logo.jpg" alt="" className="w-full h-full object-cover scale-[1.12] origin-center" aria-hidden="true" />
            </div>
            <h1 className="text-3xl md:text-4xl font-bold text-white tracking-tight group-hover:text-blue-400 transition-colors">
              {appName}
            </h1>
          </div>
            {storage && (
              <div className="mt-4 w-full md:w-80 space-y-2">
                <div className="h-[3px] w-full bg-white/[0.06] rounded-full overflow-hidden">
                  <div
                    className={`h-full transition-all duration-700 rounded-full ${storage.isLow ? 'bg-red-500' : 'bg-gradient-to-r from-blue-600 to-blue-400'}`}
                    style={{ width: `${Math.min((storage.used / (storage.capacity || 1)) * 100, 100)}%` }}
                  />
                </div>
                <div className="flex justify-between items-center">
                  <span className={`text-xs font-medium ${storage.isLow ? 'text-red-400' : 'text-slate-500'}`}>
                    {(storage.used / 1024 ** 3).toFixed(2)} GB &nbsp;/&nbsp; {storage.capacity === 0 ? "∞" : (storage.capacity / 1024 ** 3).toFixed(0) + " GB"}
                  </span>
                  <div className="flex gap-2">
                    <button
                      onClick={() => navigateTo(currentPath === ".trash" ? "" : ".trash")}
                      className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold transition-all ${
                        currentPath === ".trash"
                          ? 'bg-red-500/15 border border-red-500/25 text-red-400'
                          : 'glass text-slate-500 hover:text-white'
                      }`}>
                      <Trash2 size={11} />
                      {currentPath === ".trash" ? "Close" : "Trash"}
                    </button>
                    {currentPath === ".trash" && files.length > 0 && (
                      <button onClick={handleRestoreAll}
                        className="flex items-center gap-1.5 px-3 py-1.5 glass rounded-xl text-xs font-semibold text-green-400 hover:text-green-300 transition-all">
                        <RotateCcw size={11} />
                        Restore All
                      </button>
                    )}
                    <button onClick={handleEmptyTrash} disabled={isCleaningTrash}
                      className="flex items-center gap-1.5 px-3 py-1.5 glass rounded-xl text-xs font-semibold text-red-400 hover:text-red-300 transition-all disabled:opacity-40">
                      {isCleaningTrash ? <Loader2 size={11} className="animate-spin" /> : <Trash2 size={11} />}
                      Empty
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-end gap-1.5">
            {isAdmin && (
              <button
                onClick={() => {
                  api.fetchUsers(token!).then(data => setAllUsers(data || []));
                  api.fetchSystemStats(token!).then(setSystemStats);
                  setShowAdminPanel(true);
                }}
                className="glass flex flex-col items-center gap-1 px-3 py-2 rounded-2xl text-amber-400 hover:text-amber-300 hover:bg-amber-500/10 transition-all"
                title="Admin center">
                <LayoutDashboard size={18} />
                <span className="text-[9px] font-semibold leading-none">Admin</span>
              </button>
            )}
            <button
              onClick={() => { setShowRecentPanel(true); setRecentTab('recent'); api.fetchRecentFiles(token!).then(data => setRecentFiles(data || [])); }}
              className="glass flex flex-col items-center gap-1 px-3 py-2 rounded-2xl text-purple-400 hover:text-purple-300 hover:bg-purple-500/10 transition-all"
              title="Recent files">
              <Clock size={18} />
              <span className="text-[9px] font-semibold leading-none">Recent</span>
            </button>
            <button
              onClick={() => setShowUploadLinksModal(true)}
              className="glass flex flex-col items-center gap-1 px-3 py-2 rounded-2xl text-teal-400 hover:text-teal-300 hover:bg-teal-500/10 transition-all"
              title="Upload Links">
              <Link2 size={18} />
              <span className="text-[9px] font-semibold leading-none">Links</span>
            </button>
            <button
              onClick={() => setShowFolderShareModal(true)}
              className="glass flex flex-col items-center gap-1 px-3 py-2 rounded-2xl text-cyan-400 hover:text-cyan-300 hover:bg-cyan-500/10 transition-all"
              title="Shared Folders">
              <UsersRound size={18} />
              <span className="text-[9px] font-semibold leading-none">Shared</span>
            </button>
            <label className="glass flex flex-col items-center gap-1 px-3 py-2 rounded-2xl text-blue-400 hover:text-blue-300 hover:bg-blue-500/10 transition-all cursor-pointer" title="Upload folder">
              <FolderUp size={18} />
              <span className="text-[9px] font-semibold leading-none">Folder</span>
              <input type="file" className="hidden" multiple {...({ webkitdirectory: "", directory: "" } as any)} onChange={(e) => e.target.files && handleUpload(e.target.files)} />
            </label>
            <button onClick={() => setShowFolderModal(true)} className="glass flex flex-col items-center gap-1 px-3 py-2 rounded-2xl text-green-400 hover:text-green-300 hover:bg-green-500/10 transition-all" title="New folder">
              <FolderPlus size={18} />
              <span className="text-[9px] font-semibold leading-none">New Folder</span>
            </button>
            <label className="bg-blue-600/90 backdrop-blur-sm flex flex-col items-center gap-1 px-3 py-2 rounded-2xl text-white shadow-[0_0_20px_rgba(59,130,246,0.35)] cursor-pointer hover:bg-blue-500/90 transition-all">
              <Upload size={18} />
              <span className="text-[9px] font-semibold leading-none">Upload</span>
              <input type="file" className="hidden" multiple onChange={(e) => e.target.files && handleUpload(e.target.files)} />
            </label>
            {/* Profile avatar button + dropdown */}
            <div ref={profileMenuRef} className="relative ml-1">
              <button
                ref={profileBtnRef}
                onClick={() => {
                  if (!showProfileMenu && profileBtnRef.current) {
                    const r = profileBtnRef.current.getBoundingClientRect();
                    setProfileMenuPos({ top: r.bottom + 8, right: window.innerWidth - r.right });
                  }
                  setShowProfileMenu(v => !v);
                }}
                className="glass flex flex-col items-center gap-1 px-3 py-2 rounded-2xl hover:bg-white/[0.06] transition-all"
                title="Profile">
                {profileAvatarUrl
                  ? <img src={profileAvatarUrl} alt="avatar" className="w-[18px] h-[18px] rounded-full object-cover ring-1 ring-white/20" />
                  : (
                    <div className="w-[18px] h-[18px] rounded-full bg-blue-600/50 flex items-center justify-center ring-1 ring-white/20">
                      <span className="text-[8px] font-bold text-blue-200 select-none leading-none">
                        {profileUsername ? profileUsername.slice(0, 2).toUpperCase() : '?'}
                      </span>
                    </div>
                  )
                }
                <span className="text-[9px] font-semibold leading-none text-slate-300 max-w-[48px] truncate">{profileUsername || 'Profile'}</span>
              </button>

              {showProfileMenu && typeof document !== 'undefined' && createPortal(
                <div
                  ref={profilePortalRef}
                  style={{ position: 'fixed', top: profileMenuPos.top, right: profileMenuPos.right }}
                  className="w-44 glass-elevated rounded-2xl shadow-2xl overflow-hidden z-[600] animate-in zoom-in-95 fade-in duration-150"
                >
                  <button
                    onClick={() => { setProfileModalTab('profile'); setShowProfileModal(true); setShowProfileMenu(false); }}
                    className="w-full flex items-center gap-3 px-4 py-3 text-sm text-white hover:bg-white/[0.06] transition-colors text-left">
                    <UserCircle size={15} className="text-blue-400 shrink-0" />
                    Manage Profile
                  </button>
                  <button
                    onClick={() => { setProfileModalTab('appearance'); setShowProfileModal(true); setShowProfileMenu(false); }}
                    className="w-full flex items-center gap-3 px-4 py-3 text-sm text-white hover:bg-white/[0.06] transition-colors text-left border-t border-white/[0.05]">
                    <Palette size={15} className="text-purple-400 shrink-0" />
                    Appearance
                  </button>
                  <button
                    onClick={() => { setProfileModalTab('security'); setShowProfileModal(true); setShowProfileMenu(false); }}
                    className="w-full flex items-center gap-3 px-4 py-3 text-sm text-white hover:bg-white/[0.06] transition-colors text-left border-t border-white/[0.05]">
                    <ShieldCheck size={15} className="text-green-400 shrink-0" />
                    Security
                  </button>
                  <button
                    onClick={() => { setShowDuplicatesModal(true); setShowProfileMenu(false); }}
                    className="w-full flex items-center gap-3 px-4 py-3 text-sm text-white hover:bg-white/[0.06] transition-colors text-left border-t border-white/[0.05]">
                    <ScanLine size={15} className="text-amber-400 shrink-0" />
                    Find Duplicates
                  </button>
                </div>,
                document.body
              )}
            </div>
            <button onClick={async () => {
              if (token) { try { await fetch('/api/logout', { method: 'POST', headers: { 'Authorization': `Bearer ${token}` } }); } catch {} }
              localStorage.clear(); window.location.reload();
            }} className="glass flex flex-col items-center gap-1 px-3 py-2 rounded-2xl text-slate-500 hover:text-red-400 transition-all">
              <LogOut size={18} />
              <span className="text-[9px] font-semibold leading-none">Logout</span>
            </button>
          </div>
        </header>

        {isDemoMode && token && (
          <div className="mb-6 bg-blue-500/10 border border-blue-500/20 text-blue-300 p-4 rounded-2xl flex items-center gap-3">
            <span className="text-lg">🧪</span>
            <div>
              <p className="text-sm font-semibold">Demo mode</p>
              <p className="text-xs text-blue-400/70">Your session and all uploaded files will be automatically deleted after 2 hours. Sharing is disabled.</p>
            </div>
          </div>
        )}

        {storage?.isLow && (
          <div className="mb-6 bg-red-500/10 border border-red-500/20 text-red-300 p-4 rounded-2xl flex items-center justify-between animate-in slide-in-from-top-4">
            <div className="flex items-center gap-3">
              <AlertTriangle size={17} className="animate-bounce shrink-0" />
              <div>
                <p className="text-sm font-semibold">Storage Low</p>
                <p className="text-xs text-red-400 mt-0.5">Over 90% of your quota used. Empty trash to free space.</p>
              </div>
            </div>
            <button onClick={handleEmptyTrash} className="bg-red-500/20 border border-red-500/30 text-red-300 px-4 py-2 rounded-xl text-xs font-semibold hover:bg-red-500/30 transition-all whitespace-nowrap ml-4">
              Empty Now
            </button>
          </div>
        )}

        {/* Breadcrumb + Controls Row */}
        <div className="flex flex-col md:flex-row gap-3 mb-5">
          <div className="glass rounded-2xl p-1.5 flex items-center gap-1 flex-1 overflow-x-auto no-scrollbar">
            <button
              onClick={() => setSelectedNames(prev => prev.length === (files?.length || 0) ? [] : files.map(f => f.name))}
              className={`flex-shrink-0 p-2 rounded-xl transition-all ${selectedNames.length === (files?.length || 0) && (files?.length || 0) > 0 ? 'text-blue-400' : 'text-slate-600 hover:text-slate-400'}`}>
              {selectedNames.length === (files?.length || 0) && (files?.length || 0) > 0 ? <CheckSquare size={15} /> : <Square size={15} />}
            </button>
            <button
              onClick={() => navigateTo("")}
              className={`flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold transition-all whitespace-nowrap ${currentPath === "" ? 'bg-blue-600/70 text-white' : 'text-slate-400 hover:text-white'}`}>
              <HomeIcon size={13} /> Home
            </button>
            {currentPath !== "" && currentPath !== ".trash" && currentPath.split("/").map((p, i, a) => p && (
              <div key={i} className="flex items-center gap-1">
                <span className="text-slate-700 text-xs">/</span>
                <button
                  onClick={() => navigateTo(a.slice(0, i + 1).join("/"))}
                  className="px-3 py-2 rounded-xl text-xs font-medium text-slate-400 hover:text-white transition-all whitespace-nowrap">
                  {p}
                </button>
              </div>
            ))}
          </div>

          <div className="flex items-center gap-2">
            <div className="glass rounded-2xl p-1.5 flex gap-1 shrink-0">
              <button onClick={() => setViewMode('grid')} className={`p-2 rounded-xl transition-all ${viewMode === 'grid' ? 'bg-blue-600/70 text-white' : 'text-slate-500 hover:text-white'}`}><LayoutGrid size={15} /></button>
              <button onClick={() => setViewMode('list')} className={`p-2 rounded-xl transition-all ${viewMode === 'list' ? 'bg-blue-600/70 text-white' : 'text-slate-500 hover:text-white'}`}><List size={15} /></button>
            </div>
            <div className="glass rounded-2xl p-1.5 flex gap-1 shrink-0">
              {(['name', 'size', 'date'] as const).map(s => (
                <button key={s}
                  onClick={() => { if (sortBy === s) setSortDir(d => d === 'asc' ? 'desc' : 'asc'); else { setSortBy(s); setSortDir('asc'); } }}
                  className={`px-2.5 py-1.5 rounded-xl text-[10px] font-bold uppercase transition-all ${sortBy === s ? 'bg-blue-600/70 text-white' : 'text-slate-500 hover:text-white'}`}>
                  {s}{sortBy === s ? (sortDir === 'asc' ? ' ↑' : ' ↓') : ''}
                </button>
              ))}
            </div>
            <div className="relative w-full md:w-80">
              <button
                onClick={() => setSearchMode(searchMode === 'global' ? 'local' : 'global')}
                className={`absolute left-3 top-1/2 -translate-y-1/2 z-10 px-2 py-1 rounded-lg text-[9px] font-bold uppercase transition-all ${searchMode === 'global' ? 'bg-purple-600/70 text-purple-200' : 'bg-white/5 text-slate-500'}`}>
                {searchMode}
              </button>
              <input
                type="text"
                placeholder={searchMode === 'global' ? "Search everywhere..." : "Search this folder..."}
                className="glass-input w-full rounded-2xl py-3 pl-16 pr-4 text-sm"
                value={searchQuery}
                onChange={e => setSearchQuery(e.target.value)}
              />
            </div>
          </div>
        </div>

        {/* Tag filter strip */}
        {(() => {
          const tagsInDir = Array.from(new Set(files.flatMap(f => f.tags ?? []))).sort();
          if (tagsInDir.length === 0 && !activeTagFilter) return null;
          return (
            <div className="flex flex-wrap gap-2 mb-4 items-center">
              <Tag size={13} className="text-slate-500 shrink-0" />
              {tagsInDir.map(t => (
                <button
                  key={t}
                  onClick={() => setActiveTagFilter(prev => prev === t ? null : t)}
                  className={`text-xs px-2.5 py-1 rounded-xl font-medium transition-all border ${
                    activeTagFilter === t
                      ? 'bg-blue-600/40 text-blue-200 border-blue-500/40'
                      : 'bg-white/[0.04] text-slate-400 border-white/[0.08] hover:text-white'
                  }`}>
                  {t}
                </button>
              ))}
              {activeTagFilter && !tagsInDir.includes(activeTagFilter) && (
                <button
                  onClick={() => setActiveTagFilter(null)}
                  className="text-xs px-2.5 py-1 rounded-xl font-medium bg-blue-600/40 text-blue-200 border border-blue-500/40 flex items-center gap-1">
                  {activeTagFilter} <X size={10} />
                </button>
              )}
              {activeTagFilter && (
                <button onClick={() => setActiveTagFilter(null)} className="text-xs text-slate-500 hover:text-white transition-colors ml-1">
                  Clear filter
                </button>
              )}
            </div>
          );
        })()}

        {/* File Browser */}
        <div
          className={`glass-card rounded-3xl overflow-hidden min-h-[420px] relative transition-all ${isDroppingFromOS ? 'ring-2 ring-blue-500/50' : ''}`}
          onDragOver={handleDragOver}
          onDragLeave={handleDragLeave}
          onDrop={handleOSDrop}
        >
          {isDroppingFromOS && (
            <div className="absolute inset-0 z-50 bg-blue-500/10 flex flex-col items-center justify-center gap-3 pointer-events-none rounded-3xl border-2 border-dashed border-blue-500/50">
              <FolderUp size={40} className="text-blue-400" />
              <p className="text-blue-300 font-semibold text-sm">Drop folders or files to upload</p>
            </div>
          )}
          {loading ? (
            <div className="p-32 text-center">
              <Loader2 className="animate-spin mx-auto text-blue-400/60" size={36} />
            </div>
          ) : (
            <div className={viewMode === "grid"
              ? "p-4 md:p-5 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3"
              : "flex flex-col divide-y divide-white/[0.04]"}>
              {displayedFiles.length === 0 && (
                <div className="col-span-full py-24 text-center flex flex-col items-center justify-center">
                  <div className="w-20 h-20 glass rounded-3xl flex items-center justify-center text-slate-700 mb-5 mx-auto">
                    {currentPath === ".trash" ? <Trash2 size={34} /> : <FolderPlus size={34} />}
                  </div>
                  <p className="text-slate-600 font-medium text-sm">
                    {currentPath === ".trash" ? "Trash is empty" : "No files here"}
                  </p>
                </div>
              )}
              {displayedFiles.map((item) => (
                <div key={item.name} className="relative">
                  <FileCard
                    item={item}
                    viewMode={viewMode}
                    isGlobalSearch={searchQuery !== ""}
                    currentPath={currentPath}
                    token={token}
                    getFileUrl={(it) => `/api/files/raw?path=${encodeURIComponent(it.path !== undefined ? (it.path ? it.path + '/' + it.name : it.name) : (currentPath ? currentPath + '/' + it.name : it.name))}&token=${token}`}
                    formatFileSize={(b) => (b / 1024 ** 3).toFixed(2) + " GB"}
                    onPreview={() => setPreviewItem(item)}
                    onNavigate={(nameOrPath) => {
                      if (nameOrPath.startsWith('~shared/')) {
                        navigateTo(nameOrPath);
                      } else {
                        navigateTo(currentPath ? `${currentPath}/${nameOrPath}` : nameOrPath);
                      }
                    }}
                    onShare={() => setShareTargetItem(item)}
                    onDelete={() => setDeleteTarget(item)}
                    onRename={() => { setRenameTarget(item); setNewFileName(item.name); }}
                    onMoveTo={!item.isShared ? () => setMoveTarget(item) : undefined}
                    isSelected={selectedNames.includes(item.name)}
                    onSelect={() => setSelectedNames(prev => prev.includes(item.name) ? prev.filter(n => n !== item.name) : [...prev, item.name])}
                    onDropOnFolder={item.isDir ? (draggedName) => {
                      const targetPath = currentPath ? `${currentPath}/${item.name}` : item.name;
                      fetch('/api/paste', { method: 'POST', headers: { 'Authorization': token!, 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'cut', sourcePath: currentPath, destPath: targetPath, items: [draggedName] }) })
                        .then(() => loadData());
                    } : undefined}
                    allTags={allTags}
                    onAddTag={!item.isShared ? async (tag) => {
                      const fp = currentPath ? `${currentPath}/${item.name}` : item.name;
                      await api.addTag(token!, fp, tag);
                      setFiles(prev => prev.map(f => f.name === item.name ? { ...f, tags: [...(f.tags ?? []), tag] } : f));
                      setAllTags(prev => prev.includes(tag) ? prev : [...prev, tag].sort());
                    } : undefined}
                    onRemoveTag={!item.isShared ? async (tag) => {
                      const fp = currentPath ? `${currentPath}/${item.name}` : item.name;
                      await api.removeTag(token!, fp, tag);
                      setFiles(prev => prev.map(f => f.name === item.name ? { ...f, tags: (f.tags ?? []).filter(t => t !== tag) } : f));
                    } : undefined}
                  />

                  {currentPath === ".trash" && (
                    <div className="absolute top-2 left-2 z-30 flex gap-1">
                      <button
                        onClick={(e) => { e.stopPropagation(); handleRestore(item.name); }}
                        className="p-1.5 bg-green-500/80 backdrop-blur-sm text-white rounded-xl shadow-lg hover:scale-110 active:scale-90 transition-all"
                        title="Restore">
                        <RotateCcw size={12} />
                      </button>
                      <div className="px-2 py-1 bg-red-500/20 backdrop-blur-sm border border-red-500/25 text-red-400 rounded-lg text-[9px] font-semibold">
                        {(() => {
                          const nowSeconds = Math.floor(Date.now() / 1000);
                          const retentionSeconds = 30 * 24 * 60 * 60;
                          const elapsedSeconds = nowSeconds - item.modTime;
                          const secondsLeft = retentionSeconds - elapsedSeconds;
                          const daysLeft = Math.max(0, Math.ceil(secondsLeft / (24 * 3600)));
                          return daysLeft > 0 ? `${daysLeft}d` : "Soon";
                        })()}
                      </div>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Selection Toolbar */}
      {(selectedNames.length > 0 || clipboard) && (
        <div className="fixed bottom-8 left-1/2 -translate-x-1/2 glass-elevated px-6 py-3.5 rounded-3xl shadow-[0_8px_40px_rgba(0,0,0,0.7)] flex items-center gap-5 z-[200] animate-in slide-in-from-bottom-4 whitespace-nowrap">
          {selectedNames.length > 0 ? (
            <>
              <span className="font-semibold text-blue-400 text-sm">{selectedNames.length} selected</span>
              <div className="w-px h-4 bg-white/10" />
              <button onClick={() => { setClipboard({ action: 'cut', names: selectedNames, sourcePath: currentPath }); setSelectedNames([]); }} className="flex items-center gap-1.5 text-slate-400 hover:text-white text-xs font-semibold transition-all"><Scissors size={14} /> Cut</button>
              <button onClick={() => { setClipboard({ action: 'copy', names: selectedNames, sourcePath: currentPath }); setSelectedNames([]); }} className="flex items-center gap-1.5 text-slate-400 hover:text-white text-xs font-semibold transition-all"><Copy size={14} /> Copy</button>
              <button onClick={handleBulkDownload} className="flex items-center gap-1.5 text-slate-400 hover:text-white text-xs font-semibold transition-all"><Download size={14} /> Download</button>
              <button onClick={() => setShowBatchRename(true)} className="flex items-center gap-1.5 text-slate-400 hover:text-white text-xs font-semibold transition-all"><Pencil size={14} /> Rename</button>
              <button onClick={() => setBatchDeleteItems(selectedNames)} className="flex items-center gap-1.5 text-red-500 hover:text-red-400 text-xs font-semibold transition-all"><Trash2 size={14} /> Delete</button>
            </>
          ) : (
            <button
              onClick={async () => {
                await fetch('/api/paste', { method: 'POST', headers: { 'Authorization': token!, 'Content-Type': 'application/json' }, body: JSON.stringify({ action: clipboard?.action, sourcePath: clipboard?.sourcePath, destPath: currentPath, items: clipboard?.names }) });
                setClipboard(null);
                loadData();
              }}
              className="bg-blue-600/80 text-white px-5 py-2 rounded-2xl text-xs font-semibold shadow-[0_0_20px_rgba(59,130,246,0.3)] hover:bg-blue-500/80 transition-all flex items-center gap-2">
              <Save size={14} /> Paste {clipboard?.names.length} items
            </button>
          )}
          <button onClick={() => { setSelectedNames([]); setClipboard(null); }} className="text-slate-600 hover:text-white transition-all ml-1">
            <X size={16} />
          </button>
        </div>
      )}

      {/* Upload Progress Panel */}
      {showUploadProgress && (
        <div className="fixed bottom-8 right-8 z-[1000] w-[calc(100%-4rem)] max-w-sm glass-elevated rounded-3xl shadow-2xl flex flex-col overflow-hidden animate-in slide-in-from-bottom-4">
          <div className="p-5 flex justify-between items-center border-b border-white/[0.06]">
            <div className="flex flex-col">
              <span className="font-semibold text-blue-400 text-xs">Upload Progress</span>
              <span className="text-xs text-slate-500 mt-0.5">{batchStats.uploadedSize} / {batchStats.totalSize} GB &nbsp;·&nbsp; {batchStats.percent}%</span>
            </div>
            <div className="flex gap-1.5">
              <button onClick={() => setUploadQueue(q => q.filter(t => t.status !== 'completed'))} className="glass p-2 text-slate-400 hover:text-white rounded-xl transition-all"><RefreshCw size={14} /></button>
              <button onClick={() => { setShowUploadProgress(false); setUploadQueue([]); pendingRef.current = []; activeRef.current = 0; }} className="glass p-2 text-slate-400 hover:text-red-400 rounded-xl transition-all"><X size={14} /></button>
            </div>
          </div>
          <div className="h-[2px] w-full bg-white/[0.04]">
            <div className="h-full bg-gradient-to-r from-blue-600 to-blue-400 transition-all duration-500" style={{ width: `${batchStats.percent}%` }} />
          </div>
          <div className="h-[320px] overflow-y-auto p-3 space-y-2 no-scrollbar">
            {[...uploadQueue]
              .sort((a, b) => {
                const order: Record<string, number> = { uploading: 0, pending: 1, error: 2, completed: 3 };
                return (order[a.status] ?? 4) - (order[b.status] ?? 4);
              })
              .map(t => (
              <div key={t.id} className={`p-3 rounded-2xl border transition-all ${
                t.status === 'error' ? 'bg-red-500/10 border-red-500/20' :
                t.status === 'completed' ? 'bg-white/[0.02] border-white/[0.04]' : 'glass'
              }`}>
                <div className="flex items-start justify-between gap-2 mb-2">
                  <div className="flex flex-col gap-0.5 min-w-0">
                    <span className={`text-xs font-semibold truncate ${t.status === 'error' ? 'text-red-400' : t.status === 'completed' ? 'text-slate-500' : 'text-white'}`}>{t.fileName}</span>
                    <div className="flex items-center gap-2">
                      <span className="text-[10px] text-slate-600">
                        {t.status === 'uploading' && t.speed}
                        {t.status === 'pending' && 'Waiting…'}
                        {t.status === 'completed' && 'Complete'}
                        {t.status === 'error' && 'Failed'}
                      </span>
                      {t.status === 'error' && t.file && (
                        <button
                          onClick={() => retryTask(t.id)}
                          className="flex items-center gap-1 text-[10px] font-semibold text-red-400 hover:text-white bg-red-500/10 hover:bg-red-500/20 px-1.5 py-0.5 rounded-md transition-colors"
                        >
                          <RotateCcw size={9} />
                          Retry
                        </button>
                      )}
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <span className={`text-xs font-bold tabular-nums ${t.status === 'completed' ? 'text-green-400' : t.status === 'error' ? 'text-red-400' : 'text-blue-400'}`}>
                      {t.status === 'completed' ? '100%' : t.status === 'error' ? '—' : `${t.progress}%`}
                    </span>
                    {t.status === 'uploading' && t.eta && (
                      <p className="text-[10px] text-slate-600 tabular-nums">{t.eta} left</p>
                    )}
                  </div>
                </div>
                <div className="h-[2px] w-full bg-white/10 rounded-full overflow-hidden">
                  <div className={`h-full transition-all duration-150 ${
                    t.status === 'error' ? 'bg-red-500' :
                    t.status === 'completed' ? 'bg-green-500/60' :
                    'bg-gradient-to-r from-blue-600 to-blue-400'
                  }`} style={{ width: `${t.progress}%` }} />
                </div>
              </div>
            ))}
          </div>
          <div className="p-3 border-t border-white/[0.06] flex justify-between items-center">
            <button onClick={() => {
              const next = !isPaused;
              isPausedRef.current = next;
              setIsPaused(next);
              if (!next) processNext();
            }} className="flex items-center gap-2 text-xs font-semibold text-slate-400 hover:text-white glass px-4 py-2 rounded-xl transition-all">
              {isPaused ? <Play size={11} /> : <Pause size={11} />}
              {isPaused ? 'Resume' : 'Pause'}
            </button>
            <p className="text-xs text-slate-600">{uploadQueue.filter(t => t.status === 'pending').length.toLocaleString()} waiting</p>
          </div>
        </div>
      )}

      {/* External Modals */}
      <FilePreview
        item={previewItem}
        onClose={() => setPreviewItem(null)}
        getFileUrl={(it) => `/api/files/raw?path=${encodeURIComponent(it.path !== undefined ? (it.path ? it.path + '/' + it.name : it.name) : (currentPath ? currentPath + '/' + it.name : it.name))}&token=${token}`}
        onNext={() => { }}
        onPrev={() => { }}
        onWrite={previewItem ? async (content) => {
          const fullPath = previewItem.path !== undefined
            ? (previewItem.path ? `${previewItem.path}/${previewItem.name}` : previewItem.name)
            : (currentPath ? `${currentPath}/${previewItem.name}` : previewItem.name);
          return api.writeFile(token!, fullPath, content);
        } : undefined}
      />

      <ShareModal
        isOpen={!!shareTargetItem}
        onClose={() => { setShareTargetItem(null); setShareLink(undefined); }}
        shareDays={shareDays}
        setShareDays={setShareDays}
        generatedLink={shareLink}
        isDemoMode={isDemoMode}
        onGenerate={(d, pw) => {
          const full = shareTargetItem!.path !== undefined ? (shareTargetItem!.path ? shareTargetItem!.path + '/' + shareTargetItem!.name : shareTargetItem!.name) : (currentPath ? currentPath + '/' + shareTargetItem!.name : shareTargetItem!.name);
          api.createShare(token!, full, d, pw).then(({ shareId }) => {
            setShareLink(`${window.location.origin}/?s=${shareId}`);
          });
        }}
      />

      <AdminPanel
        isOpen={showAdminPanel}
        onClose={() => setShowAdminPanel(false)}
        systemStats={systemStats}
        allUsers={allUsers}
        formatFileSize={(b) => (b / 1024 ** 3).toFixed(2) + " GB"}
        updateUserInfo={(id, admin, lim) =>
          api.updateUser(token!, id, admin, lim * 1024 ** 3)
            .then(() => api.fetchUsers(token!).then(setAllUsers))
        }
        deleteUser={(id) =>
          api.deleteUserAccount(token!, id)
            .then(() => api.fetchUsers(token!).then(setAllUsers))
        }
        token={token!}
        refreshUsers={() => api.fetchUsers(token!).then(setAllUsers)}
      />

      {/* Delete Modal */}
      {(deleteTarget || batchDeleteItems) && (
        <div className="fixed inset-0 bg-black/70 z-[700] flex items-center justify-center p-6 backdrop-blur-md animate-in fade-in duration-200">
          <div className="glass-elevated rounded-3xl p-8 w-full max-w-sm text-center shadow-2xl animate-in zoom-in-95">
            <div className="w-14 h-14 mx-auto mb-5 bg-red-500/15 rounded-2xl flex items-center justify-center">
              <Trash2 size={26} className="text-red-400" />
            </div>
            <h3 className="text-xl font-bold text-white mb-2">Move to Trash?</h3>
            <p className="text-slate-500 text-sm mb-8 truncate">{batchDeleteItems ? `${batchDeleteItems.length} items` : deleteTarget?.name}</p>
            <div className="flex gap-3">
              <button
                onClick={async () => {
                  if (batchDeleteItems) { for (const n of batchDeleteItems) await api.deleteFile(token!, currentPath ? `${currentPath}/${n}` : n); setBatchDeleteItems(null); setSelectedNames([]); }
                  else { await api.deleteFile(token!, currentPath ? `${currentPath}/${deleteTarget!.name}` : deleteTarget!.name); setDeleteTarget(null); }
                  loadData();
                }}
                className="flex-1 bg-red-600/80 text-white py-3 rounded-2xl font-semibold text-sm hover:bg-red-500/80 transition-all">
                Delete
              </button>
              <button onClick={() => { setDeleteTarget(null); setBatchDeleteItems(null); }} className="flex-1 glass py-3 rounded-2xl text-slate-300 font-semibold text-sm hover:text-white transition-all">
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}

      {/* New Folder Modal */}
      {showFolderModal && (
        <div className="fixed inset-0 bg-black/70 z-[500] flex items-center justify-center p-6 backdrop-blur-md animate-in fade-in duration-200">
          <div className="glass-elevated rounded-3xl p-8 w-full max-w-sm shadow-2xl animate-in zoom-in-95">
            <h3 className="text-xl font-bold text-white mb-6">New Folder</h3>
            <input
              autoFocus
              type="text"
              placeholder="Folder name"
              className="glass-input w-full rounded-2xl px-5 py-4 text-sm font-medium mb-6"
              value={newFolderName}
              onChange={e => setNewFolderName(e.target.value)}
              onKeyDown={e => e.key === 'Enter' && api.mkdir(token!, currentPath, newFolderName).then(() => { setNewFolderName(""); setShowFolderModal(false); loadData(); })}
            />
            <div className="flex gap-3">
              <button
                onClick={() => api.mkdir(token!, currentPath, newFolderName).then(() => { setNewFolderName(""); setShowFolderModal(false); loadData(); })}
                className="flex-1 bg-blue-600/80 text-white py-3 rounded-2xl font-semibold text-sm hover:bg-blue-500/80 transition-all shadow-[0_0_20px_rgba(59,130,246,0.25)]">
                Create
              </button>
              <button onClick={() => setShowFolderModal(false)} className="flex-1 glass py-3 rounded-2xl text-slate-300 font-semibold text-sm hover:text-white transition-all">
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Rename Modal */}
      {renameTarget && (
        <div className="fixed inset-0 bg-black/70 z-[500] flex items-center justify-center p-6 backdrop-blur-md animate-in fade-in duration-200">
          <div className="glass-elevated rounded-3xl p-8 w-full max-w-sm shadow-2xl animate-in zoom-in-95">
            <h3 className="text-xl font-bold text-white mb-6">Rename</h3>
            <input
              autoFocus
              type="text"
              className="glass-input w-full rounded-2xl px-5 py-4 text-sm font-medium mb-6"
              value={newFileName}
              onChange={e => setNewFileName(e.target.value)}
              onKeyDown={e => e.key === 'Enter' && api.renameFile(token!, currentPath, renameTarget.name, newFileName).then(() => { setRenameTarget(null); loadData(); })}
            />
            <div className="flex gap-3">
              <button
                onClick={() => api.renameFile(token!, currentPath, renameTarget.name, newFileName).then(() => { setRenameTarget(null); loadData(); })}
                className="flex-1 bg-blue-600/80 text-white py-3 rounded-2xl font-semibold text-sm hover:bg-blue-500/80 transition-all shadow-[0_0_20px_rgba(59,130,246,0.25)]">
                Apply
              </button>
              <button onClick={() => setRenameTarget(null)} className="flex-1 glass py-3 rounded-2xl text-slate-300 font-semibold text-sm hover:text-white transition-all">
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Batch Rename Modal */}
      {showBatchRename && (
        <div className="fixed inset-0 bg-black/70 z-[700] flex items-center justify-center p-6 backdrop-blur-md animate-in fade-in duration-200">
          <div className="glass-elevated rounded-3xl p-8 w-full max-w-sm shadow-2xl animate-in zoom-in-95">
            <h3 className="text-xl font-bold text-white mb-1.5">Batch Rename</h3>
            <p className="text-slate-500 text-sm mb-6">{selectedNames.length} items selected</p>
            <div className="space-y-4 mb-6">
              <div>
                <label className="text-xs font-semibold text-slate-500 block mb-2">Prefix</label>
                <input
                  type="text"
                  placeholder="e.g. Final_"
                  className="glass-input w-full rounded-2xl px-4 py-3 text-sm font-medium"
                  value={batchPrefix}
                  onChange={e => setBatchPrefix(e.target.value)}
                />
              </div>
              <div>
                <label className="text-xs font-semibold text-slate-500 block mb-2">Suffix</label>
                <input
                  type="text"
                  placeholder="e.g. _2026"
                  className="glass-input w-full rounded-2xl px-4 py-3 text-sm font-medium"
                  value={batchSuffix}
                  onChange={e => setBatchSuffix(e.target.value)}
                />
              </div>
            </div>
            <div className="flex gap-3">
              <button
                onClick={async () => {
                  await api.batchRename(token!, currentPath, selectedNames, batchPrefix, batchSuffix);
                  setShowBatchRename(false);
                  setSelectedNames([]);
                  setBatchPrefix("");
                  setBatchSuffix("");
                  loadData();
                }}
                className="flex-1 bg-blue-600/80 text-white py-3 rounded-2xl font-semibold text-sm hover:bg-blue-500/80 transition-all shadow-[0_0_20px_rgba(59,130,246,0.25)]">
                Apply
              </button>
              <button onClick={() => setShowBatchRename(false)} className="flex-1 glass py-3 rounded-2xl text-slate-300 font-semibold text-sm hover:text-white transition-all">
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}

      {showProfileModal && token && (
        <ProfileModal
          token={token}
          username={profileUsername}
          initialTab={profileModalTab}
          onClose={() => setShowProfileModal(false)}
          onUsernameChange={(newName) => setProfileUsername(newName)}
          onAvatarChange={(url) => setProfileAvatarUrl(url)}
        />
      )}

      {showDuplicatesModal && token && (
        <DuplicatesModal
          token={token}
          onClose={() => setShowDuplicatesModal(false)}
          onDeleted={loadData}
        />
      )}

      {moveTarget && token && (
        <MoveDestinationModal
          token={token}
          item={moveTarget}
          currentPath={currentPath}
          onConfirm={(destPath) => {
            fetch('/api/paste', {
              method: 'POST',
              headers: { 'Authorization': token, 'Content-Type': 'application/json' },
              body: JSON.stringify({ action: 'cut', sourcePath: currentPath, destPath, items: [moveTarget.name] }),
            }).then(() => loadData());
            setMoveTarget(null);
          }}
          onCancel={() => setMoveTarget(null)}
        />
      )}

      {showShareDestination && token && pendingShareFiles && (
        <ShareDestinationModal
          token={token}
          files={pendingShareFiles}
          onConfirm={(destPath) => {
            proceedWithUpload(pendingShareFiles, destPath);
            setCurrentPath(destPath);
            setPendingShareFiles(null);
            setShowShareDestination(false);
          }}
          onCancel={() => {
            setPendingShareFiles(null);
            setShowShareDestination(false);
          }}
        />
      )}

      {showSecurityModal && token && (
        <SecurityModal token={token} onClose={() => setShowSecurityModal(false)} />
      )}

      {showUploadLinksModal && token && (
        <UploadLinksModal token={token} onClose={() => setShowUploadLinksModal(false)} />
      )}

      {showFolderShareModal && token && (
        <FolderShareModal
          token={token}
          onClose={() => setShowFolderShareModal(false)}
          onNavigate={(shareId) => { navigateTo('~shared/' + shareId); setShowFolderShareModal(false); }}
        />
      )}

      {/* Recent Files / Activity Panel */}
      {showRecentPanel && (
        <div className="fixed inset-0 bg-black/70 z-[500] flex items-end md:items-center justify-center p-4 md:p-6 backdrop-blur-md animate-in fade-in duration-200" onClick={() => setShowRecentPanel(false)}>
          <div className="glass-elevated rounded-3xl w-full max-w-md shadow-2xl animate-in slide-in-from-bottom-4 max-h-[70vh] flex flex-col" onClick={e => e.stopPropagation()}>
            <div className="p-6 border-b border-white/[0.06] flex justify-between items-center">
              <div className="flex gap-1">
                <button
                  onClick={() => setRecentTab('recent')}
                  className={`px-3 py-1.5 rounded-xl text-sm font-semibold transition-all ${recentTab === 'recent' ? 'bg-blue-600/70 text-white' : 'text-slate-500 hover:text-white'}`}>
                  Recent
                </button>
                <button
                  onClick={() => { setRecentTab('activity'); api.fetchActivity(token!).then(data => setActivityEntries(data || [])); }}
                  className={`px-3 py-1.5 rounded-xl text-sm font-semibold transition-all ${recentTab === 'activity' ? 'bg-blue-600/70 text-white' : 'text-slate-500 hover:text-white'}`}>
                  Activity
                </button>
              </div>
              <button onClick={() => setShowRecentPanel(false)} className="text-slate-500 hover:text-white transition-colors"><X size={18} /></button>
            </div>
            <div className="overflow-y-auto flex-1 p-3 space-y-1 no-scrollbar">
              {recentTab === 'recent' ? (
                recentFiles.length === 0 ? (
                  <p className="text-slate-600 text-sm text-center py-8">No recent files</p>
                ) : recentFiles.map((f, i) => (
                  <button key={i} onClick={() => { navigateTo(f.path || ""); setShowRecentPanel(false); }}
                    className="w-full flex items-center gap-3 px-4 py-3 rounded-2xl hover:bg-white/[0.05] transition-all text-left">
                    <FileIcon size={16} className="text-blue-400 shrink-0" />
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium text-white truncate">{f.name}</p>
                      <p className="text-xs text-slate-600 truncate">{f.path || "Home"}</p>
                    </div>
                  </button>
                ))
              ) : (
                activityEntries.length === 0 ? (
                  <p className="text-slate-600 text-sm text-center py-8">No activity yet</p>
                ) : activityEntries.map((e, i) => {
                  const icons: Record<string, React.ReactNode> = {
                    upload: <Upload size={13} className="text-blue-400" />,
                    upload_chunked: <Upload size={13} className="text-blue-400" />,
                    delete: <Trash2 size={13} className="text-red-400" />,
                    rename: <Pencil size={13} className="text-amber-400" />,
                    mkdir: <FolderPlus size={13} className="text-green-400" />,
                    move: <Scissors size={13} className="text-purple-400" />,
                    copy: <Copy size={13} className="text-slate-400" />,
                    share_create: <UsersRound size={13} className="text-cyan-400" />,
                    share_delete: <UsersRound size={13} className="text-red-400" />,
                  };
                  return (
                    <div key={i} className="flex items-start gap-3 px-4 py-2.5 rounded-2xl hover:bg-white/[0.03] transition-all">
                      <div className="shrink-0 mt-0.5">{icons[e.action] ?? <Activity size={13} className="text-slate-500" />}</div>
                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-medium text-white capitalize">{e.action.replace('_', ' ')}</p>
                        <p className="text-[10px] text-slate-500 truncate">{e.path || e.details || '—'}</p>
                      </div>
                      <span className="text-[10px] text-slate-600 shrink-0">
                        {new Date(e.createdAt * 1000).toLocaleDateString()}
                      </span>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}

      {/* Duplicate File Conflict Dialog */}
      {duplicateConflict && (
        <div className="fixed inset-0 bg-black/70 z-[700] flex items-center justify-center p-6 backdrop-blur-md animate-in fade-in duration-200">
          <div className="glass-elevated rounded-3xl p-8 w-full max-w-sm shadow-2xl animate-in zoom-in-95">
            <div className="w-14 h-14 mx-auto mb-5 bg-amber-500/15 rounded-2xl flex items-center justify-center">
              <AlertTriangle size={26} className="text-amber-400" />
            </div>
            <h3 className="text-xl font-bold text-white mb-2 text-center">Files Already Exist</h3>
            <p className="text-slate-500 text-sm mb-4 text-center">{duplicateConflict.existing.length} file(s) already exist in this folder:</p>
            <div className="glass rounded-2xl p-3 mb-6 max-h-32 overflow-y-auto no-scrollbar">
              {duplicateConflict.existing.map(name => (
                <p key={name} className="text-xs text-slate-400 py-0.5 truncate">{name}</p>
              ))}
            </div>
            <div className="flex gap-2">
              <button onClick={() => { setDuplicateConflict(null); proceedWithUpload(duplicateConflict.pendingFiles); }}
                className="flex-1 bg-blue-600/80 text-white py-3 rounded-2xl font-semibold text-xs hover:bg-blue-500/80 transition-all">
                Overwrite
              </button>
              <button onClick={() => {
                const filtered = duplicateConflict.pendingFiles.filter(f => !duplicateConflict.existing.includes(f.name));
                setDuplicateConflict(null);
                if (filtered.length > 0) proceedWithUpload(filtered);
              }}
                className="flex-1 glass py-3 rounded-2xl text-slate-300 font-semibold text-xs hover:text-white transition-all">
                Skip
              </button>
              <button onClick={() => setDuplicateConflict(null)}
                className="flex-1 glass py-3 rounded-2xl text-slate-300 font-semibold text-xs hover:text-white transition-all">
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function SharePreviewPage({ shareId, appName }: { shareId: string; appName: string }) {
  const [data, setData] = useState<any>(null);
  const [error, setError] = useState<string | null>(null);
  const [password, setPassword] = useState("");
  const [needsPassword, setNeedsPassword] = useState(false);
  const [passwordError, setPasswordError] = useState(false);
  const [subpath, setSubpath] = useState<string[]>([]);
  const [previewFile, setPreviewFile] = useState<{ name: string; relPath: string } | null>(null);
  const [showSharePw, setShowSharePw] = useState(false);

  const fetchShare = async (pw?: string, sp: string[] = []) => {
    const params = new URLSearchParams();
    if (pw) params.set('p', pw);
    if (sp.length > 0) params.set('subpath', sp.join('/'));
    const qs = params.toString();
    const url = `/api/public/share/${shareId}${qs ? '?' + qs : ''}`;
    const res = await fetch(url);
    if (res.status === 401) {
      const json = await res.json();
      if (json.passwordRequired) {
        setNeedsPassword(true);
        if (pw) setPasswordError(true);
        return;
      }
    }
    if (!res.ok) throw new Error("Link invalid or expired");
    const json = await res.json();
    setData(json);
    setSubpath(sp);
    setNeedsPassword(false);
    setPasswordError(false);
  };

  useEffect(() => {
    fetchShare().catch(err => setError(err.message));
  }, [shareId]);

  if (error) return (
    <div className="bg-page flex flex-col items-center justify-center p-6" style={{ minHeight: '100vh' }}>
      <AlertCircle size={48} className="text-red-400 mb-4" />
      <p className="text-white font-semibold">{error}</p>
    </div>
  );

  if (needsPassword) return (
    <div className="bg-page flex items-center justify-center p-6" style={{ minHeight: '100vh' }}>
      <div className="w-full max-w-sm">
        <div className="text-center mb-8">
          <div className="w-12 h-12 bg-gradient-to-br from-blue-500 to-blue-700 rounded-2xl mx-auto mb-4 flex items-center justify-center font-extrabold text-lg text-white shadow-[0_0_30px_rgba(59,130,246,0.4)]">H</div>
          <h1 className="text-lg font-bold text-white">{appName}</h1>
          <p className="text-slate-500 text-sm mt-1">This link is password protected</p>
        </div>
        <div className="glass-elevated rounded-3xl p-8 shadow-2xl space-y-4">
          {passwordError && (
            <div className="bg-red-500/15 border border-red-500/25 text-red-300 px-4 py-3 rounded-2xl text-sm font-medium text-center">
              Incorrect password
            </div>
          )}
          <div className="relative">
            <input
              type={showSharePw ? 'text' : 'password'}
              placeholder="Enter password"
              className="glass-input w-full rounded-2xl px-5 py-4 pr-12 text-sm font-medium"
              value={password}
              onChange={e => setPassword(e.target.value)}
              onKeyDown={e => e.key === 'Enter' && fetchShare(password, subpath).catch(err => setError(err.message))}
              autoFocus
            />
            <button type="button" onClick={() => setShowSharePw(v => !v)} className="absolute right-4 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-300 transition-colors" tabIndex={-1}>
              {showSharePw ? <EyeOff size={16} /> : <Eye size={16} />}
            </button>
          </div>
          <button
            onClick={() => fetchShare(password, subpath).catch(err => setError(err.message))}
            className="w-full bg-gradient-to-r from-blue-600 to-blue-500 text-white py-4 rounded-2xl font-semibold text-sm shadow-[0_4px_20px_rgba(59,130,246,0.4)] hover:brightness-110 transition-all active:scale-[0.98]">
            Unlock
          </button>
        </div>
      </div>
    </div>
  );

  if (!data) return (
    <div className="bg-page flex items-center justify-center" style={{ minHeight: '100vh' }}>
      <Loader2 size={32} className="animate-spin text-blue-400" />
    </div>
  );

  const pwParam = password ? `?p=${encodeURIComponent(password)}` : '';
  const rawUrl = `/api/public/raw/${shareId}${pwParam}`;

  const fileRawUrl = (relPath: string) => {
    const params = new URLSearchParams({ path: relPath });
    if (password) params.set('p', password);
    return `/api/public/raw/${shareId}?${params}`;
  };

  const fileTranscodeUrl = (relPath: string) => {
    const params = new URLSearchParams({ path: relPath });
    if (password) params.set('p', password);
    return `/api/public/transcode/${shareId}?${params}`;
  };

  const TRANSCODE_EXTS_SET = new Set(['mov', 'mkv', 'avi', 'm4v', 'wmv', '3gp', 'flv']);
  const NATIVE_VIDEO_SET = new Set(['mp4', 'webm']);

  const renderPublicPreview = () => {
    if (!previewFile) return null;
    const ext = previewFile.name.split('.').pop()?.toLowerCase() || '';
    const rawSrc = fileRawUrl(previewFile.relPath);
    const isPreviewable = ['jpg','jpeg','png','gif','webp','svg'].includes(ext)
      || NATIVE_VIDEO_SET.has(ext) || TRANSCODE_EXTS_SET.has(ext)
      || ['mp3','wav','ogg','m4a','flac'].includes(ext)
      || ext === 'pdf';

    const content = (() => {
      if (['jpg','jpeg','png','gif','webp','svg'].includes(ext))
        return <img src={rawSrc} className="max-w-full max-h-[85vh] object-contain rounded-2xl shadow-2xl" alt={previewFile.name} />;
      if (NATIVE_VIDEO_SET.has(ext))
        return <video controls autoPlay className="max-w-full max-h-[80vh] rounded-2xl shadow-2xl"><source src={rawSrc} /></video>;
      if (TRANSCODE_EXTS_SET.has(ext))
        return <video controls autoPlay className="max-w-full max-h-[80vh] rounded-2xl shadow-2xl"><source src={fileTranscodeUrl(previewFile.relPath)} type="video/mp4" /></video>;
      if (['mp3','wav','ogg','m4a','flac'].includes(ext))
        return (
          <div className="bg-white p-12 rounded-[3rem] w-full max-w-md shadow-2xl text-center">
            <Music size={64} className="mx-auto mb-6 text-blue-600 animate-pulse" />
            <audio controls autoPlay className="w-full"><source src={rawSrc} /></audio>
            <p className="mt-6 font-black uppercase text-xs text-slate-400 tracking-widest">{previewFile.name}</p>
          </div>
        );
      if (ext === 'pdf')
        return <iframe src={`${rawSrc}#toolbar=0`} className="w-full h-[85vh]" title={previewFile.name} />;
      return (
        <div className="text-center text-white">
          <FileIcon className="w-20 h-20 mx-auto mb-8 text-slate-700" />
          <p className="mb-4 font-black uppercase italic tracking-tighter text-xl">{previewFile.name}</p>
          <p className="text-slate-500 text-xs font-bold uppercase mb-8">No Preview Available</p>
          <a href={rawSrc} download={previewFile.name} className="bg-blue-600 p-5 px-10 rounded-2xl font-black uppercase hover:bg-blue-700 transition-all shadow-xl inline-block">Download File</a>
        </div>
      );
    })();

    return (
      <div className="fixed inset-0 bg-slate-950/95 backdrop-blur-xl z-[300] flex flex-col items-center justify-center p-4 animate-in fade-in duration-300">
        <div className="absolute top-8 right-8 flex gap-4 z-[310]">
          <a href={rawSrc} download={previewFile.name} className="text-white p-4 bg-slate-800 rounded-2xl shadow-lg hover:bg-slate-700 transition-all active:scale-90" title="Download">
            <Download size={24} />
          </a>
          <button onClick={() => setPreviewFile(null)} className="text-white p-4 bg-red-500 rounded-2xl shadow-lg hover:bg-red-600 transition-all active:scale-90">
            <X size={24} />
          </button>
        </div>
        <div className="absolute top-8 left-8 z-[310]">
          <span className="text-slate-400 text-sm font-medium truncate max-w-[60vw] block">{previewFile.name}</span>
        </div>
        <div className="w-full h-full flex items-center justify-center max-w-5xl">
          {content}
        </div>
      </div>
    );
  };

  const formatSize = (bytes: number) => {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    if (bytes < 1024 ** 3) return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
    return `${(bytes / 1024 ** 3).toFixed(2)} GB`;
  };

  const fileIcon = (name: string) => {
    const ext = name.split('.').pop()?.toLowerCase() || '';
    if (['jpg', 'jpeg', 'png', 'gif', 'webp', 'svg'].includes(ext)) return <Image size={20} className="text-green-400/80 shrink-0" />;
    if (['mp4', 'webm', 'mov', 'mkv', 'avi', 'm4v'].includes(ext)) return <FileIcon size={20} className="text-purple-400/80 shrink-0" />;
    if (['mp3', 'wav', 'ogg', 'm4a', 'flac'].includes(ext)) return <Music size={20} className="text-pink-400/80 shrink-0" />;
    return <FileIcon size={20} className="text-blue-400/70 shrink-0" />;
  };

  // ── Folder share: file browser ──────────────────────────────────────────────
  if (data.isDir) {
    const files: any[] = data.files ?? [];
    const breadcrumbs = [data.name, ...subpath];

    return (
      <div className="bg-page flex flex-col items-center p-6 pt-12" style={{ minHeight: '100vh' }}>
        {renderPublicPreview()}
        <div className="mb-8 text-center">
          <div className="w-12 h-12 bg-gradient-to-br from-blue-500 to-blue-700 rounded-2xl mx-auto mb-4 flex items-center justify-center font-extrabold text-lg text-white shadow-[0_0_30px_rgba(59,130,246,0.4)]">H</div>
          <h1 className="text-lg font-bold text-white">{appName}</h1>
        </div>

        <div className="w-full max-w-3xl">
          {/* Breadcrumb */}
          <div className="flex items-center gap-1 flex-wrap mb-3 px-1">
            {breadcrumbs.map((crumb, i) => (
              <Fragment key={i}>
                {i > 0 && <ChevronRight size={14} className="text-slate-600 shrink-0" />}
                <button
                  onClick={() => {
                    if (i < breadcrumbs.length - 1) {
                      const newSp = subpath.slice(0, i);
                      fetchShare(password || undefined, newSp).catch(err => setError(err.message));
                    }
                  }}
                  className={`text-sm font-medium truncate max-w-[180px] ${
                    i === breadcrumbs.length - 1
                      ? 'text-white cursor-default'
                      : 'text-blue-400 hover:text-blue-300 transition-colors'
                  }`}
                >
                  {crumb}
                </button>
              </Fragment>
            ))}
          </div>

          {/* File list */}
          <div className="glass-elevated rounded-3xl overflow-hidden shadow-2xl">
            {files.length === 0 ? (
              <div className="p-12 text-center text-slate-500 text-sm">This folder is empty</div>
            ) : (
              <div className="divide-y divide-white/[0.05]">
                {files.map((file: any) => {
                  const relPath = [...subpath, file.name].join('/');
                  return (
                    <div
                      key={file.name}
                      className="flex items-center gap-4 px-5 py-3.5 hover:bg-white/[0.04] transition-colors group cursor-pointer"
                      onClick={() => {
                        if (file.isDir) {
                          const newSp = [...subpath, file.name];
                          fetchShare(password || undefined, newSp).catch(err => setError(err.message));
                        } else {
                          setPreviewFile({ name: file.name, relPath });
                        }
                      }}
                    >
                      <div className="shrink-0">
                        {file.isDir
                          ? <Folder size={20} className="text-amber-400" />
                          : fileIcon(file.name)
                        }
                      </div>
                      <div className="flex-1 min-w-0">
                        <span className="font-medium text-white text-sm truncate block">{file.name}</span>
                        {!file.isDir && (
                          <span className="text-slate-600 text-xs">{formatSize(file.size)}</span>
                        )}
                      </div>
                      <div className="shrink-0 flex items-center gap-1">
                        {file.isDir ? (
                          <button
                            onClick={e => {
                              e.stopPropagation();
                              const newSp = [...subpath, file.name];
                              fetchShare(password || undefined, newSp).catch(err => setError(err.message));
                            }}
                            className="text-slate-500 hover:text-white text-xs font-semibold px-3 py-1.5 rounded-xl hover:bg-white/[0.08] transition-all flex items-center gap-1"
                          >
                            Open <ChevronRight size={13} />
                          </button>
                        ) : (
                          <a
                            href={fileRawUrl(relPath)}
                            download={file.name}
                            onClick={e => e.stopPropagation()}
                            className="p-2 rounded-xl text-slate-500 hover:text-blue-400 hover:bg-blue-500/10 transition-all"
                            title={`Download ${file.name}`}
                          >
                            <Download size={16} />
                          </a>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
            <div className="border-t border-white/[0.07] px-5 py-3 flex justify-end">
              <a
                href={rawUrl}
                download={data.name + '.zip'}
                className="text-slate-600 hover:text-slate-400 text-xs font-medium flex items-center gap-1.5 transition-colors"
              >
                <Download size={12} /> Download all as ZIP
              </a>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // ── File share: preview ──────────────────────────────────────────────────────
  const fileType = (data.type || '').toLowerCase();
  const TRANSCODE_EXTS = new Set(['.mov', '.mkv', '.avi', '.m4v', '.wmv', '.3gp', '.flv']);
  const transcodeUrl = `/api/public/transcode/${shareId}${pwParam}`;
  const videoSrc = TRANSCODE_EXTS.has(fileType) ? transcodeUrl : rawUrl;

  const renderPreview = () => {
    if (fileType === '.pdf') return <iframe src={`${rawUrl}#toolbar=0`} className="w-full h-[70vh]" title="PDF" />;
    if (['.mp4', '.webm', '.mov', '.mkv', '.avi', '.m4v', '.wmv', '.3gp', '.flv'].includes(fileType))
      return <video controls autoPlay className="max-w-full max-h-[70vh]"><source src={videoSrc} /></video>;
    if (['.mp3', '.wav', '.m4a', '.ogg', '.flac', '.aac', '.opus', '.oga'].includes(fileType))
      return <div className="p-20"><audio controls autoPlay className="w-80"><source src={rawUrl} /></audio></div>;
    if (['.jpg', '.jpeg', '.png', '.gif', '.webp', '.svg', '.bmp', '.avif'].includes(fileType))
      return <img src={rawUrl} className="max-w-full max-h-[70vh] object-contain" alt={data.name} />;
    // Unknown type: don't try to render it as an image (shows nothing) — offer a download.
    return (
      <div className="text-center text-white p-16">
        <FileIcon className="w-20 h-20 mx-auto mb-6 text-slate-700" />
        <p className="mb-2 font-semibold">{data.name}</p>
        <p className="text-slate-500 text-xs mb-8">No preview available for this file type</p>
        <a href={rawUrl} download={data.name} className="bg-blue-600 px-8 py-4 rounded-2xl font-semibold inline-flex items-center gap-2 hover:bg-blue-700 transition-all">
          <Download size={17} /> Download
        </a>
      </div>
    );
  };

  return (
    <div className="bg-page flex flex-col items-center justify-center p-6" style={{ minHeight: '100vh' }}>
      <div className="mb-10 text-center">
        <div className="w-12 h-12 bg-gradient-to-br from-blue-500 to-blue-700 rounded-2xl mx-auto mb-4 flex items-center justify-center font-extrabold text-lg text-white shadow-[0_0_30px_rgba(59,130,246,0.4)]">H</div>
        <h1 className="text-lg font-bold text-white">{appName}</h1>
      </div>
      <div className="w-full max-w-4xl glass-elevated rounded-3xl overflow-hidden shadow-2xl">
        <div className="flex flex-col items-center justify-center min-h-[300px] w-full bg-black/20">
          {renderPreview()}
        </div>
        <div className="p-6 border-t border-white/[0.07] flex justify-between items-center">
          <div>
            <span className="block font-bold text-white">{data.name}</span>
            <span className="text-xs text-slate-500 mt-0.5 block">{(data.size / 1024 ** 2).toFixed(2)} MB</span>
          </div>
          <a href={rawUrl} download={data.name} className="bg-blue-600/80 text-white px-7 py-3 rounded-2xl font-semibold text-sm flex items-center gap-2.5 shadow-[0_0_20px_rgba(59,130,246,0.3)] hover:bg-blue-500/80 transition-all">
            <Download size={17} /> Download
          </a>
        </div>
      </div>
    </div>
  );
}
