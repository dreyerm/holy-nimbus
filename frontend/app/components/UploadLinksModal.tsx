"use client";

import { useState, useEffect, useCallback } from 'react';
import { X, Link2, Copy, CheckCircle2, Trash2, Plus, AlertCircle, FolderOpen, ChevronLeft, FolderPlus, Folder, Lock, Eye } from 'lucide-react';
import { api } from '../utils/api';

interface Props {
    token: string;
    onClose: () => void;
}

interface UploadLink {
    id: string;
    label: string;
    destPath: string;
    expiresAt: number;
    hasPassword: boolean;
    maxFileMB: number;
    createdAt: number;
}

interface ShareLink {
    id: string;
    filePath: string;
    expiresAt: number;
    createdAt: number;
    hasPassword: boolean;
    accessCount: number;
    lastAccessedAt: number;
}

function daysLeft(expiresAt: number): { text: string; color: string } {
    if (!expiresAt) return { text: 'Never expires', color: 'text-slate-500 bg-white/[0.05]' };
    const secs = expiresAt - Math.floor(Date.now() / 1000);
    const days = Math.ceil(secs / 86400);
    if (days <= 0) return { text: 'Expired', color: 'text-red-400 bg-red-500/10' };
    if (days === 1) return { text: '1 day left', color: 'text-red-400 bg-red-500/10' };
    if (days <= 7) return { text: `${days} days left`, color: 'text-amber-400 bg-amber-500/10' };
    return { text: `${days} days left`, color: 'text-green-400 bg-green-500/10' };
}

export default function UploadLinksModal({ token, onClose }: Props) {
    const [activeTab, setActiveTab] = useState<'share' | 'upload'>('share');

    // — Share links state —
    const [shareLinks, setShareLinks] = useState<ShareLink[]>([]);
    const [shareLoading, setShareLoading] = useState(true);
    const [copiedShareId, setCopiedShareId] = useState<string | null>(null);
    const [extendingShareId, setExtendingShareId] = useState<string | null>(null);
    const [shareCustomDays, setShareCustomDays] = useState<Record<string, string>>({});

    // — Upload links state —
    const [uploadLinks, setUploadLinks] = useState<UploadLink[]>([]);
    const [uploadLoading, setUploadLoading] = useState(true);
    const [creating, setCreating] = useState(false);
    const [copiedUploadId, setCopiedUploadId] = useState<string | null>(null);
    const [extendingUploadId, setExtendingUploadId] = useState<string | null>(null);
    const [uploadCustomDays, setUploadCustomDays] = useState<Record<string, string>>({});
    const [error, setError] = useState<string | null>(null);

    const [form, setForm] = useState({
        destPath: '/',
        label: '',
        expiryDays: 7,
        password: '',
        maxFileMB: 0,
    });

    // Folder picker state
    const [showPicker, setShowPicker] = useState(false);
    const [pickerPath, setPickerPath] = useState('/');
    const [pickerDirs, setPickerDirs] = useState<string[]>([]);
    const [pickerLoading, setPickerLoading] = useState(false);
    const [newFolderName, setNewFolderName] = useState('');
    const [showNewFolder, setShowNewFolder] = useState(false);
    const [creatingFolder, setCreatingFolder] = useState(false);

    useEffect(() => {
        api.listShares(token).then(data => {
            setShareLinks(data);
            setShareLoading(false);
        }).catch(() => setShareLoading(false));
        api.listUploadLinks(token).then(data => {
            setUploadLinks(data);
            setUploadLoading(false);
        }).catch(() => setUploadLoading(false));
    }, [token]);

    const loadPickerDirs = useCallback(async (path: string) => {
        setPickerLoading(true);
        try {
            const items = await api.fetchFiles(token, path);
            setPickerDirs(items.filter(f => f.isDir).map(f => f.name));
        } catch {
            setPickerDirs([]);
        } finally {
            setPickerLoading(false);
        }
    }, [token]);

    const openPicker = () => {
        const start = form.destPath || '/';
        setPickerPath(start);
        setShowPicker(true);
        setShowNewFolder(false);
        setNewFolderName('');
        loadPickerDirs(start);
    };

    const navigatePicker = (dir: string) => {
        const newPath = pickerPath === '/' ? `/${dir}` : `${pickerPath}/${dir}`;
        setPickerPath(newPath);
        loadPickerDirs(newPath);
    };

    const pickerBack = () => {
        if (pickerPath === '/') return;
        const parts = pickerPath.split('/').filter(Boolean);
        parts.pop();
        const newPath = parts.length === 0 ? '/' : '/' + parts.join('/');
        setPickerPath(newPath);
        loadPickerDirs(newPath);
    };

    const selectPickerPath = () => {
        setForm(p => ({ ...p, destPath: pickerPath }));
        setShowPicker(false);
    };

    const handleCreateFolder = async () => {
        if (!newFolderName.trim()) return;
        setCreatingFolder(true);
        try {
            await api.mkdir(token, pickerPath, newFolderName.trim());
            setNewFolderName('');
            setShowNewFolder(false);
            await loadPickerDirs(pickerPath);
        } finally {
            setCreatingFolder(false);
        }
    };

    const copyShareLink = (id: string) => {
        navigator.clipboard.writeText(`${window.location.origin}/?s=${id}`);
        setCopiedShareId(id);
        setTimeout(() => setCopiedShareId(null), 2000);
    };

    const handleExtendShare = async (id: string, addDays: number) => {
        setExtendingShareId(id);
        try {
            const { expiresAt } = await api.extendShare(token, id, addDays);
            setShareLinks(prev => prev.map(s => s.id === id ? { ...s, expiresAt } : s));
        } finally {
            setExtendingShareId(null);
        }
    };

    const handleDeleteShare = async (id: string) => {
        await api.deleteShare(token, id);
        setShareLinks(prev => prev.filter(s => s.id !== id));
    };

    const copyUploadLink = (id: string) => {
        navigator.clipboard.writeText(`${window.location.origin}/?ul=${id}`);
        setCopiedUploadId(id);
        setTimeout(() => setCopiedUploadId(null), 2000);
    };

    const handleExtendUploadLink = async (id: string, addDays: number) => {
        setExtendingUploadId(id);
        try {
            const { expiresAt } = await api.extendUploadLink(token, id, addDays);
            setUploadLinks(prev => prev.map(l => l.id === id ? { ...l, expiresAt } : l));
        } finally {
            setExtendingUploadId(null);
        }
    };

    const deleteUploadLink = async (id: string) => {
        await api.deleteUploadLink(token, id);
        setUploadLinks(prev => prev.filter(l => l.id !== id));
    };

    const createUploadLink = async () => {
        if (!form.destPath.trim()) return;
        setCreating(true);
        setError(null);
        try {
            const link = await api.createUploadLink(
                token, form.destPath.trim(), form.label.trim(),
                form.expiryDays, form.password || undefined, form.maxFileMB || undefined
            );
            setUploadLinks(prev => [link, ...prev]);
            setForm({ destPath: '/', label: '', expiryDays: 7, password: '', maxFileMB: 0 });
        } catch (e: any) {
            setError(e.message || 'Failed to create link');
        } finally {
            setCreating(false);
        }
    };

    return (
        <div className="fixed inset-0 bg-black/70 z-[500] flex items-center justify-center p-6 backdrop-blur-md animate-in fade-in duration-200">
            <div className="glass-elevated rounded-3xl p-8 w-full max-w-lg shadow-2xl animate-in zoom-in-95 flex flex-col max-h-[85vh]">
                <div className="flex justify-between items-center mb-5 shrink-0">
                    <h3 className="text-xl font-bold text-white">Links</h3>
                    <button onClick={onClose} className="text-slate-500 hover:text-white transition-colors">
                        <X size={18} />
                    </button>
                </div>

                {/* Tab switcher */}
                <div className="glass rounded-xl p-1 flex gap-1 mb-5 shrink-0">
                    <button
                        onClick={() => setActiveTab('share')}
                        className={`flex-1 py-2 rounded-lg text-sm font-semibold transition-all ${activeTab === 'share' ? 'bg-blue-600/70 text-white' : 'text-slate-500 hover:text-white'}`}>
                        Share Links
                    </button>
                    <button
                        onClick={() => setActiveTab('upload')}
                        className={`flex-1 py-2 rounded-lg text-sm font-semibold transition-all ${activeTab === 'upload' ? 'bg-blue-600/70 text-white' : 'text-slate-500 hover:text-white'}`}>
                        Upload Links
                    </button>
                </div>

                {/* ── Share Links tab ── */}
                {activeTab === 'share' && (
                    <div className="overflow-y-auto flex-1 space-y-2 min-h-0">
                        {shareLoading ? (
                            <div className="text-center text-slate-500 py-6 text-sm">Loading...</div>
                        ) : shareLinks.length === 0 ? (
                            <div className="text-center text-slate-600 py-12 text-sm flex flex-col items-center gap-3">
                                <Link2 size={28} className="text-slate-700" />
                                <p>No active share links</p>
                                <p className="text-xs text-slate-700">Create share links via the share button on any file or folder.</p>
                            </div>
                        ) : shareLinks.map(s => {
                            const { text: expiryText, color: expiryColor } = daysLeft(s.expiresAt);
                            const parts = s.filePath ? s.filePath.split('/') : [];
                            const fileName = parts.length > 0 ? parts[parts.length - 1] : 'Home';
                            const parentFolder = parts.length > 1 ? parts[parts.length - 2] : parts.length === 1 ? 'Home' : null;
                            return (
                                <div key={s.id} className="glass rounded-xl px-4 py-3 space-y-2">
                                    <div className="flex items-center gap-2">
                                        <Link2 size={13} className="text-slate-500 shrink-0" />
                                        <div className="flex-1 min-w-0">
                                            <p className="text-sm text-white font-medium truncate" title={s.filePath}>{fileName}</p>
                                            {parentFolder && <p className="text-xs text-slate-500 truncate">{parentFolder}</p>}
                                        </div>
                                        {s.hasPassword && (
                                            <span title="Password protected">
                                                <Lock size={12} className="text-amber-400 shrink-0" />
                                            </span>
                                        )}
                                        <button
                                            onClick={() => copyShareLink(s.id)}
                                            className="text-slate-500 hover:text-blue-400 transition-colors shrink-0"
                                            title="Copy link">
                                            {copiedShareId === s.id
                                                ? <CheckCircle2 size={14} className="text-green-400" />
                                                : <Copy size={14} />}
                                        </button>
                                        <button
                                            onClick={() => handleDeleteShare(s.id)}
                                            className="text-slate-600 hover:text-red-400 transition-colors shrink-0"
                                            title="Revoke">
                                            <Trash2 size={13} />
                                        </button>
                                    </div>
                                    <div className="flex items-center gap-3 text-[10px] text-slate-500">
                                        <span className="flex items-center gap-1">
                                            <Eye size={10} />
                                            {s.accessCount} {s.accessCount === 1 ? 'view' : 'views'}
                                        </span>
                                        {s.lastAccessedAt > 0 && (
                                            <span>Last: {new Date(s.lastAccessedAt * 1000).toLocaleDateString()}</span>
                                        )}
                                    </div>
                                    <div className="flex items-center gap-2 flex-wrap">
                                        <span className={`text-[10px] px-2 py-0.5 rounded-lg font-semibold ${expiryColor}`}>
                                            {expiryText}
                                        </span>
                                        {s.expiresAt > 0 && (
                                            <>
                                                <span className="text-slate-700 text-[10px]">Extend:</span>
                                                {[7, 30, 90].map(d => (
                                                    <button
                                                        key={d}
                                                        onClick={() => handleExtendShare(s.id, d)}
                                                        disabled={extendingShareId === s.id}
                                                        className="text-[10px] px-2 py-0.5 glass rounded-lg text-slate-400 hover:text-blue-400 hover:bg-blue-500/10 transition-all disabled:opacity-40">
                                                        +{d}d
                                                    </button>
                                                ))}
                                                <button
                                                    onClick={() => handleExtendShare(s.id, -1)}
                                                    disabled={extendingShareId === s.id}
                                                    title="Set to never expire"
                                                    className="text-[10px] px-2 py-0.5 glass rounded-lg text-slate-400 hover:text-purple-400 hover:bg-purple-500/10 transition-all disabled:opacity-40">
                                                    ∞
                                                </button>
                                                <div className="flex items-center gap-1">
                                                    <input
                                                        type="number"
                                                        min={1}
                                                        placeholder="?"
                                                        value={shareCustomDays[s.id] ?? ''}
                                                        onChange={e => setShareCustomDays(p => ({ ...p, [s.id]: e.target.value }))}
                                                        onKeyDown={e => {
                                                            if (e.key === 'Enter') {
                                                                const d = parseInt(shareCustomDays[s.id]);
                                                                if (d > 0) { handleExtendShare(s.id, d); setShareCustomDays(p => ({ ...p, [s.id]: '' })); }
                                                            }
                                                        }}
                                                        className="w-10 text-[10px] px-1.5 py-0.5 glass-input rounded-lg text-slate-300 text-center"
                                                    />
                                                    <button
                                                        onClick={() => {
                                                            const d = parseInt(shareCustomDays[s.id]);
                                                            if (d > 0) { handleExtendShare(s.id, d); setShareCustomDays(p => ({ ...p, [s.id]: '' })); }
                                                        }}
                                                        disabled={!parseInt(shareCustomDays[s.id]) || extendingShareId === s.id}
                                                        className="text-[10px] px-1.5 py-0.5 glass rounded-lg text-slate-400 hover:text-blue-400 hover:bg-blue-500/10 transition-all disabled:opacity-30">
                                                        +d
                                                    </button>
                                                </div>
                                            </>
                                        )}
                                        {s.expiresAt === 0 && (
                                            <>
                                                <span className="text-slate-700 text-[10px]">Set expiry:</span>
                                                {[7, 30, 90].map(d => (
                                                    <button
                                                        key={d}
                                                        onClick={() => handleExtendShare(s.id, d)}
                                                        disabled={extendingShareId === s.id}
                                                        className="text-[10px] px-2 py-0.5 glass rounded-lg text-slate-400 hover:text-blue-400 hover:bg-blue-500/10 transition-all disabled:opacity-40">
                                                        {d}d
                                                    </button>
                                                ))}
                                                <div className="flex items-center gap-1">
                                                    <input
                                                        type="number"
                                                        min={1}
                                                        placeholder="?"
                                                        value={shareCustomDays[s.id] ?? ''}
                                                        onChange={e => setShareCustomDays(p => ({ ...p, [s.id]: e.target.value }))}
                                                        onKeyDown={e => {
                                                            if (e.key === 'Enter') {
                                                                const d = parseInt(shareCustomDays[s.id]);
                                                                if (d > 0) { handleExtendShare(s.id, d); setShareCustomDays(p => ({ ...p, [s.id]: '' })); }
                                                            }
                                                        }}
                                                        className="w-10 text-[10px] px-1.5 py-0.5 glass-input rounded-lg text-slate-300 text-center"
                                                    />
                                                    <button
                                                        onClick={() => {
                                                            const d = parseInt(shareCustomDays[s.id]);
                                                            if (d > 0) { handleExtendShare(s.id, d); setShareCustomDays(p => ({ ...p, [s.id]: '' })); }
                                                        }}
                                                        disabled={!parseInt(shareCustomDays[s.id]) || extendingShareId === s.id}
                                                        className="text-[10px] px-1.5 py-0.5 glass rounded-lg text-slate-400 hover:text-blue-400 hover:bg-blue-500/10 transition-all disabled:opacity-30">
                                                        +d
                                                    </button>
                                                </div>
                                            </>
                                        )}
                                    </div>
                                </div>
                            );
                        })}
                    </div>
                )}

                {/* ── Upload Links tab ── */}
                {activeTab === 'upload' && (
                    showPicker ? (
                        <div className="flex flex-col flex-1 min-h-0 space-y-3">
                            <div className="flex items-center gap-2 shrink-0">
                                <button
                                    onClick={pickerBack}
                                    disabled={pickerPath === '/'}
                                    className="glass p-2 rounded-xl text-slate-400 hover:text-white transition-colors disabled:opacity-30">
                                    <ChevronLeft size={16} />
                                </button>
                                <div className="flex-1 glass rounded-xl px-3 py-2 text-sm text-slate-300 font-mono truncate">
                                    {pickerPath}
                                </div>
                                <button
                                    onClick={selectPickerPath}
                                    className="bg-blue-600/80 text-white px-4 py-2 rounded-xl text-sm font-semibold hover:bg-blue-500/80 transition-all shrink-0">
                                    Select
                                </button>
                            </div>

                            <div className="flex-1 overflow-y-auto space-y-1 min-h-0">
                                {pickerLoading ? (
                                    <div className="text-center text-slate-500 py-8 text-sm">Loading...</div>
                                ) : pickerDirs.length === 0 ? (
                                    <div className="text-center text-slate-600 py-8 text-sm flex flex-col items-center gap-2">
                                        <Folder size={20} className="text-slate-700" />
                                        No subfolders here
                                    </div>
                                ) : pickerDirs.map(dir => (
                                    <button
                                        key={dir}
                                        onClick={() => navigatePicker(dir)}
                                        className="w-full glass rounded-xl px-4 py-2.5 flex items-center gap-3 text-left hover:bg-white/[0.06] transition-colors">
                                        <FolderOpen size={14} className="text-amber-400 shrink-0" />
                                        <span className="text-sm text-white">{dir}</span>
                                    </button>
                                ))}
                            </div>

                            <div className="shrink-0 border-t border-white/[0.06] pt-3">
                                {showNewFolder ? (
                                    <div className="flex gap-2">
                                        <input
                                            autoFocus
                                            placeholder="New folder name"
                                            className="glass-input flex-1 rounded-xl px-3 py-2 text-sm"
                                            value={newFolderName}
                                            onChange={e => setNewFolderName(e.target.value)}
                                            onKeyDown={e => { if (e.key === 'Enter') handleCreateFolder(); if (e.key === 'Escape') setShowNewFolder(false); }}
                                        />
                                        <button
                                            onClick={handleCreateFolder}
                                            disabled={creatingFolder || !newFolderName.trim()}
                                            className="glass px-3 py-2 rounded-xl text-sm text-green-400 hover:text-green-300 transition-colors disabled:opacity-50">
                                            {creatingFolder ? '...' : 'Create'}
                                        </button>
                                        <button onClick={() => setShowNewFolder(false)} className="glass px-3 py-2 rounded-xl text-slate-500 hover:text-white text-sm transition-colors">
                                            Cancel
                                        </button>
                                    </div>
                                ) : (
                                    <button
                                        onClick={() => setShowNewFolder(true)}
                                        className="w-full glass rounded-xl px-4 py-2.5 flex items-center gap-2 text-slate-500 hover:text-white transition-colors text-sm">
                                        <FolderPlus size={14} />
                                        New folder here
                                    </button>
                                )}
                            </div>

                            <button
                                onClick={() => setShowPicker(false)}
                                className="shrink-0 glass py-2.5 rounded-xl text-slate-400 hover:text-white text-sm transition-all">
                                Cancel
                            </button>
                        </div>
                    ) : (
                        <>
                            <div className="glass rounded-2xl p-4 mb-5 space-y-3 shrink-0">
                                <p className="text-xs font-semibold text-slate-400 uppercase tracking-wider">New Upload Link</p>

                                <button
                                    type="button"
                                    onClick={openPicker}
                                    className="glass-input w-full rounded-xl px-4 py-2.5 flex items-center gap-2 text-left hover:bg-white/[0.06] transition-colors">
                                    <FolderOpen size={14} className="text-amber-400 shrink-0" />
                                    <span className={`text-sm flex-1 font-mono truncate ${form.destPath ? 'text-white' : 'text-slate-500'}`}>
                                        {form.destPath || 'Select destination folder'}
                                    </span>
                                    <span className="text-xs text-slate-500 shrink-0">Browse</span>
                                </button>

                                <div className="grid grid-cols-2 gap-2">
                                    <input
                                        placeholder="Label (optional)"
                                        className="glass-input rounded-xl px-4 py-2.5 text-sm"
                                        value={form.label}
                                        onChange={e => setForm(p => ({ ...p, label: e.target.value }))}
                                    />
                                    <select
                                        className="glass-input rounded-xl px-4 py-2.5 text-sm bg-transparent"
                                        value={form.expiryDays}
                                        onChange={e => setForm(p => ({ ...p, expiryDays: parseInt(e.target.value) }))}>
                                        <option value={7}>7 days</option>
                                        <option value={30}>30 days</option>
                                        <option value={90}>90 days</option>
                                        <option value={0}>Never expire</option>
                                    </select>
                                    <input
                                        type="password"
                                        placeholder="Password (optional)"
                                        className="glass-input rounded-xl px-4 py-2.5 text-sm"
                                        value={form.password}
                                        onChange={e => setForm(p => ({ ...p, password: e.target.value }))}
                                    />
                                    <input
                                        type="number"
                                        placeholder="Max file MB (0 = unlimited)"
                                        className="glass-input rounded-xl px-4 py-2.5 text-sm"
                                        value={form.maxFileMB || ''}
                                        onChange={e => setForm(p => ({ ...p, maxFileMB: parseInt(e.target.value) || 0 }))}
                                    />
                                </div>
                                {error && (
                                    <div className="flex items-center gap-2 text-red-400 text-xs">
                                        <AlertCircle size={12} />{error}
                                    </div>
                                )}
                                <button
                                    onClick={createUploadLink}
                                    disabled={creating || !form.destPath.trim()}
                                    className="w-full bg-blue-600/80 text-white py-2.5 rounded-xl font-semibold text-sm hover:bg-blue-500/80 transition-all disabled:opacity-50 flex items-center justify-center gap-2">
                                    <Plus size={14} />
                                    {creating ? 'Creating...' : 'Create Link'}
                                </button>
                            </div>

                            <div className="overflow-y-auto flex-1 space-y-2 min-h-0">
                                {uploadLoading ? (
                                    <div className="text-center text-slate-500 py-6 text-sm">Loading...</div>
                                ) : uploadLinks.length === 0 ? (
                                    <div className="text-center text-slate-600 py-8 text-sm flex flex-col items-center gap-2">
                                        <Link2 size={24} className="text-slate-700" />
                                        No upload links yet
                                    </div>
                                ) : uploadLinks.map(l => {
                                    const { text: expiryText, color: expiryColor } = daysLeft(l.expiresAt);
                                    return (
                                        <div key={l.id} className="glass rounded-xl px-4 py-3 space-y-2">
                                            <div className="flex items-center gap-2">
                                                <FolderOpen size={13} className="text-slate-500 shrink-0" />
                                                <div className="flex-1 min-w-0">
                                                    <p className="text-sm text-white font-medium truncate">{l.label || l.destPath}</p>
                                                    <p className="text-xs text-slate-500 truncate">
                                                        {l.destPath}
                                                        {l.hasPassword && ' · 🔒'}
                                                        {l.maxFileMB > 0 && ` · max ${l.maxFileMB}MB`}
                                                    </p>
                                                </div>
                                                <button
                                                    onClick={() => copyUploadLink(l.id)}
                                                    className="text-slate-500 hover:text-blue-400 transition-colors shrink-0"
                                                    title="Copy link">
                                                    {copiedUploadId === l.id
                                                        ? <CheckCircle2 size={14} className="text-green-400" />
                                                        : <Copy size={14} />}
                                                </button>
                                                <button
                                                    onClick={() => deleteUploadLink(l.id)}
                                                    className="text-slate-600 hover:text-red-400 transition-colors shrink-0"
                                                    title="Delete">
                                                    <Trash2 size={13} />
                                                </button>
                                            </div>
                                            <div className="flex items-center gap-2 flex-wrap">
                                                <span className={`text-[10px] px-2 py-0.5 rounded-lg font-semibold ${expiryColor}`}>
                                                    {expiryText}
                                                </span>
                                                {l.expiresAt > 0 && (
                                                    <>
                                                        <span className="text-slate-700 text-[10px]">Extend:</span>
                                                        {[7, 30, 90].map(d => (
                                                            <button
                                                                key={d}
                                                                onClick={() => handleExtendUploadLink(l.id, d)}
                                                                disabled={extendingUploadId === l.id}
                                                                className="text-[10px] px-2 py-0.5 glass rounded-lg text-slate-400 hover:text-blue-400 hover:bg-blue-500/10 transition-all disabled:opacity-40">
                                                                +{d}d
                                                            </button>
                                                        ))}
                                                        <button
                                                            onClick={() => handleExtendUploadLink(l.id, -1)}
                                                            disabled={extendingUploadId === l.id}
                                                            title="Set to never expire"
                                                            className="text-[10px] px-2 py-0.5 glass rounded-lg text-slate-400 hover:text-purple-400 hover:bg-purple-500/10 transition-all disabled:opacity-40">
                                                            ∞
                                                        </button>
                                                        <div className="flex items-center gap-1">
                                                            <input
                                                                type="number"
                                                                min={1}
                                                                placeholder="?"
                                                                value={uploadCustomDays[l.id] ?? ''}
                                                                onChange={e => setUploadCustomDays(p => ({ ...p, [l.id]: e.target.value }))}
                                                                onKeyDown={e => {
                                                                    if (e.key === 'Enter') {
                                                                        const d = parseInt(uploadCustomDays[l.id]);
                                                                        if (d > 0) { handleExtendUploadLink(l.id, d); setUploadCustomDays(p => ({ ...p, [l.id]: '' })); }
                                                                    }
                                                                }}
                                                                className="w-10 text-[10px] px-1.5 py-0.5 glass-input rounded-lg text-slate-300 text-center"
                                                            />
                                                            <button
                                                                onClick={() => {
                                                                    const d = parseInt(uploadCustomDays[l.id]);
                                                                    if (d > 0) { handleExtendUploadLink(l.id, d); setUploadCustomDays(p => ({ ...p, [l.id]: '' })); }
                                                                }}
                                                                disabled={!parseInt(uploadCustomDays[l.id]) || extendingUploadId === l.id}
                                                                className="text-[10px] px-1.5 py-0.5 glass rounded-lg text-slate-400 hover:text-blue-400 hover:bg-blue-500/10 transition-all disabled:opacity-30">
                                                                +d
                                                            </button>
                                                        </div>
                                                    </>
                                                )}
                                                {l.expiresAt === 0 && (
                                                    <>
                                                        <span className="text-slate-700 text-[10px]">Set expiry:</span>
                                                        {[7, 30, 90].map(d => (
                                                            <button
                                                                key={d}
                                                                onClick={() => handleExtendUploadLink(l.id, d)}
                                                                disabled={extendingUploadId === l.id}
                                                                className="text-[10px] px-2 py-0.5 glass rounded-lg text-slate-400 hover:text-blue-400 hover:bg-blue-500/10 transition-all disabled:opacity-40">
                                                                {d}d
                                                            </button>
                                                        ))}
                                                        <div className="flex items-center gap-1">
                                                            <input
                                                                type="number"
                                                                min={1}
                                                                placeholder="?"
                                                                value={uploadCustomDays[l.id] ?? ''}
                                                                onChange={e => setUploadCustomDays(p => ({ ...p, [l.id]: e.target.value }))}
                                                                onKeyDown={e => {
                                                                    if (e.key === 'Enter') {
                                                                        const d = parseInt(uploadCustomDays[l.id]);
                                                                        if (d > 0) { handleExtendUploadLink(l.id, d); setUploadCustomDays(p => ({ ...p, [l.id]: '' })); }
                                                                    }
                                                                }}
                                                                className="w-10 text-[10px] px-1.5 py-0.5 glass-input rounded-lg text-slate-300 text-center"
                                                            />
                                                            <button
                                                                onClick={() => {
                                                                    const d = parseInt(uploadCustomDays[l.id]);
                                                                    if (d > 0) { handleExtendUploadLink(l.id, d); setUploadCustomDays(p => ({ ...p, [l.id]: '' })); }
                                                                }}
                                                                disabled={!parseInt(uploadCustomDays[l.id]) || extendingUploadId === l.id}
                                                                className="text-[10px] px-1.5 py-0.5 glass rounded-lg text-slate-400 hover:text-blue-400 hover:bg-blue-500/10 transition-all disabled:opacity-30">
                                                                +d
                                                            </button>
                                                        </div>
                                                    </>
                                                )}
                                            </div>
                                        </div>
                                    );
                                })}
                            </div>
                        </>
                    )
                )}
            </div>
        </div>
    );
}
