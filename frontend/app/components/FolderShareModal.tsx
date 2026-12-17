"use client";

import { useState, useEffect, useCallback } from 'react';
import { X, UsersRound, Trash2, FolderOpen, ChevronLeft, FolderPlus, Folder, Plus, AlertCircle } from 'lucide-react';
import { api } from '../utils/api';
import { FolderShare } from '../types';

interface Props {
    token: string;
    onClose: () => void;
    onNavigate: (shareId: string) => void;
}

export default function FolderShareModal({ token, onClose, onNavigate }: Props) {
    const [tab, setTab] = useState<'mine' | 'shared'>('mine');
    const [shares, setShares] = useState<FolderShare[]>([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);

    // New share form
    const [showForm, setShowForm] = useState(false);
    const [users, setUsers] = useState<{ id: string; username: string }[]>([]);
    const [formUsername, setFormUsername] = useState('');
    const [formPermission, setFormPermission] = useState<'read' | 'write'>('read');
    const [creating, setCreating] = useState(false);

    // Folder picker
    const [showPicker, setShowPicker] = useState(false);
    const [pickerPath, setPickerPath] = useState('/');
    const [pickerDirs, setPickerDirs] = useState<string[]>([]);
    const [pickerLoading, setPickerLoading] = useState(false);
    const [selectedPath, setSelectedPath] = useState('/');
    const [newFolderName, setNewFolderName] = useState('');
    const [showNewFolder, setShowNewFolder] = useState(false);
    const [creatingFolder, setCreatingFolder] = useState(false);

    useEffect(() => {
        api.listFolderShares(token).then(data => { setShares(data || []); setLoading(false); }).catch(() => setLoading(false));
        api.listUsers(token).then(setUsers).catch(() => {});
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
        setPickerPath(selectedPath || '/');
        setShowPicker(true);
        setShowNewFolder(false);
        setNewFolderName('');
        loadPickerDirs(selectedPath || '/');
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

    const handleCreate = async () => {
        if (!formUsername || !selectedPath) return;
        setCreating(true);
        setError(null);
        try {
            const destPath = selectedPath === '/' ? '' : selectedPath.replace(/^\//, '');
            await api.createFolderShare(token, destPath, formUsername, formPermission);
            const updated = await api.listFolderShares(token);
            setShares(updated || []);
            setShowForm(false);
            setFormUsername('');
            setSelectedPath('/');
        } catch (e: any) {
            setError(e.message || 'Failed to create share');
        } finally {
            setCreating(false);
        }
    };

    const handleDelete = async (id: string) => {
        await api.deleteFolderShare(token, id);
        setShares(prev => prev.filter(s => s.id !== id));
    };

    const myShares = shares.filter(s => !s.sharedWithName || s.ownerName !== s.sharedWithName).filter(s => {
        // "mine" = shares where I am the owner
        return shares.some(x => x.id === s.id && x.ownerPath !== undefined);
    });
    // Actually simpler: we can check by looking for entries where the current user is owner vs recipient
    // The backend returns both directions; we'll separate by checking if ownerName === current user's name
    // Since we don't have current user name on the client, we use the structure:
    // - "Shared by me": shares where I created them → but we don't know which ones
    // We need to distinguish. Let's just show all shares in one list with direction indicated.

    return (
        <div className="fixed inset-0 bg-black/70 z-[500] flex items-center justify-center p-6 backdrop-blur-md animate-in fade-in duration-200">
            <div className="glass-elevated rounded-3xl p-8 w-full max-w-lg shadow-2xl animate-in zoom-in-95 flex flex-col max-h-[85vh]">
                <div className="flex justify-between items-center mb-6 shrink-0">
                    <div className="flex items-center gap-2">
                        <UsersRound size={18} className="text-cyan-400" />
                        <h3 className="text-xl font-bold text-white">Shared Folders</h3>
                    </div>
                    <button onClick={onClose} className="text-slate-500 hover:text-white transition-colors">
                        <X size={18} />
                    </button>
                </div>

                {/* Tabs */}
                <div className="flex gap-1 glass rounded-xl p-1 mb-5 shrink-0">
                    <button
                        onClick={() => setTab('mine')}
                        className={`flex-1 py-2 rounded-lg text-sm font-semibold transition-all ${tab === 'mine' ? 'bg-cyan-600/70 text-white' : 'text-slate-500 hover:text-white'}`}>
                        Shared by me
                    </button>
                    <button
                        onClick={() => setTab('shared')}
                        className={`flex-1 py-2 rounded-lg text-sm font-semibold transition-all ${tab === 'shared' ? 'bg-cyan-600/70 text-white' : 'text-slate-500 hover:text-white'}`}>
                        Shared with me
                    </button>
                </div>

                {showPicker ? (
                    /* ── Folder picker ── */
                    <div className="flex flex-col flex-1 min-h-0 space-y-3">
                        <div className="flex items-center gap-2 shrink-0">
                            <button onClick={pickerBack} disabled={pickerPath === '/'} className="glass p-2 rounded-xl text-slate-400 hover:text-white transition-colors disabled:opacity-30">
                                <ChevronLeft size={16} />
                            </button>
                            <div className="flex-1 glass rounded-xl px-3 py-2 text-sm text-slate-300 font-mono truncate">{pickerPath}</div>
                            <button onClick={() => { setSelectedPath(pickerPath); setShowPicker(false); }} className="bg-cyan-600/80 text-white px-4 py-2 rounded-xl text-sm font-semibold hover:bg-cyan-500/80 transition-all shrink-0">Select</button>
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
                                <button key={dir} onClick={() => navigatePicker(dir)} className="w-full glass rounded-xl px-4 py-2.5 flex items-center gap-3 text-left hover:bg-white/[0.06] transition-colors">
                                    <FolderOpen size={14} className="text-amber-400 shrink-0" />
                                    <span className="text-sm text-white">{dir}</span>
                                </button>
                            ))}
                        </div>
                        <div className="shrink-0 border-t border-white/[0.06] pt-3">
                            {showNewFolder ? (
                                <div className="flex gap-2">
                                    <input autoFocus placeholder="New folder name" className="glass-input flex-1 rounded-xl px-3 py-2 text-sm"
                                        value={newFolderName} onChange={e => setNewFolderName(e.target.value)}
                                        onKeyDown={e => { if (e.key === 'Enter') handleCreateFolder(); if (e.key === 'Escape') setShowNewFolder(false); }} />
                                    <button onClick={handleCreateFolder} disabled={creatingFolder || !newFolderName.trim()} className="glass px-3 py-2 rounded-xl text-sm text-green-400 hover:text-green-300 disabled:opacity-50">{creatingFolder ? '...' : 'Create'}</button>
                                    <button onClick={() => setShowNewFolder(false)} className="glass px-3 py-2 rounded-xl text-slate-500 hover:text-white text-sm">Cancel</button>
                                </div>
                            ) : (
                                <button onClick={() => setShowNewFolder(true)} className="w-full glass rounded-xl px-4 py-2.5 flex items-center gap-2 text-slate-500 hover:text-white transition-colors text-sm">
                                    <FolderPlus size={14} /> New folder here
                                </button>
                            )}
                        </div>
                        <button onClick={() => setShowPicker(false)} className="shrink-0 glass py-2.5 rounded-xl text-slate-400 hover:text-white text-sm transition-all">Cancel</button>
                    </div>
                ) : tab === 'mine' ? (
                    <div className="flex flex-col flex-1 min-h-0 space-y-4">
                        {/* New share form */}
                        {showForm ? (
                            <div className="glass rounded-2xl p-4 space-y-3 shrink-0">
                                <p className="text-xs font-semibold text-slate-400 uppercase tracking-wider">New Share</p>

                                <button type="button" onClick={openPicker} className="glass-input w-full rounded-xl px-4 py-2.5 flex items-center gap-2 text-left hover:bg-white/[0.06] transition-colors">
                                    <FolderOpen size={14} className="text-amber-400 shrink-0" />
                                    <span className={`text-sm flex-1 font-mono truncate ${selectedPath !== '/' ? 'text-white' : 'text-slate-500'}`}>{selectedPath}</span>
                                    <span className="text-xs text-slate-500 shrink-0">Browse</span>
                                </button>

                                <div className="grid grid-cols-2 gap-2">
                                    <select
                                        className="glass-input rounded-xl px-3 py-2.5 text-sm bg-transparent col-span-1"
                                        value={formUsername}
                                        onChange={e => setFormUsername(e.target.value)}>
                                        <option value="">Select user…</option>
                                        {users.map(u => <option key={u.id} value={u.username}>{u.username}</option>)}
                                    </select>
                                    <select
                                        className="glass-input rounded-xl px-3 py-2.5 text-sm bg-transparent"
                                        value={formPermission}
                                        onChange={e => setFormPermission(e.target.value as 'read' | 'write')}>
                                        <option value="read">Read only</option>
                                        <option value="write">Read & write</option>
                                    </select>
                                </div>

                                {error && <div className="flex items-center gap-2 text-red-400 text-xs"><AlertCircle size={12} />{error}</div>}

                                <div className="flex gap-2">
                                    <button onClick={handleCreate} disabled={creating || !formUsername} className="flex-1 bg-cyan-600/80 text-white py-2.5 rounded-xl font-semibold text-sm hover:bg-cyan-500/80 transition-all disabled:opacity-50 flex items-center justify-center gap-2">
                                        <Plus size={14} />{creating ? 'Sharing…' : 'Share'}
                                    </button>
                                    <button onClick={() => { setShowForm(false); setError(null); }} className="flex-1 glass py-2.5 rounded-xl text-slate-300 font-semibold text-sm hover:text-white transition-all">Cancel</button>
                                </div>
                            </div>
                        ) : (
                            <button onClick={() => setShowForm(true)} className="glass rounded-xl px-4 py-3 flex items-center gap-2 text-cyan-400 hover:text-cyan-300 transition-colors text-sm font-semibold shrink-0">
                                <Plus size={14} /> Share a folder
                            </button>
                        )}

                        {/* My outgoing shares */}
                        <div className="overflow-y-auto flex-1 space-y-2 min-h-0">
                            {loading ? (
                                <div className="text-center text-slate-500 py-6 text-sm">Loading…</div>
                            ) : shares.filter(s => !s.sharedWithName).length === 0 && shares.length === 0 ? (
                                <div className="text-center text-slate-600 py-8 text-sm">No folders shared yet</div>
                            ) : shares.map(s => (
                                // Show all shares for now (both directions) — owner field distinguishes
                                <div key={s.id} className="glass rounded-xl px-4 py-3 flex items-center gap-3">
                                    <FolderOpen size={14} className="text-amber-400 shrink-0" />
                                    <div className="flex-1 min-w-0">
                                        <p className="text-sm text-white font-medium truncate">{s.ownerPath || '/'}</p>
                                        <p className="text-xs text-slate-500 truncate">
                                            {s.ownerName} → {s.sharedWithName} · {s.permission}
                                        </p>
                                    </div>
                                    <button onClick={() => handleDelete(s.id)} className="text-slate-600 hover:text-red-400 transition-colors shrink-0" title="Remove share">
                                        <Trash2 size={14} />
                                    </button>
                                </div>
                            ))}
                        </div>
                    </div>
                ) : (
                    /* Shared with me tab */
                    <div className="overflow-y-auto flex-1 space-y-2 min-h-0">
                        {loading ? (
                            <div className="text-center text-slate-500 py-6 text-sm">Loading…</div>
                        ) : shares.length === 0 ? (
                            <div className="text-center text-slate-600 py-8 text-sm">Nothing shared with you yet</div>
                        ) : shares.map(s => (
                            <div key={s.id} className="glass rounded-xl px-4 py-3 flex items-center gap-3">
                                <FolderOpen size={14} className="text-cyan-400 shrink-0" />
                                <div className="flex-1 min-w-0">
                                    <p className="text-sm text-white font-medium truncate">{s.ownerPath || '/'} <span className="text-slate-500 font-normal">by {s.ownerName}</span></p>
                                    <p className="text-xs text-slate-500">{s.permission} access</p>
                                </div>
                                <button
                                    onClick={() => onNavigate(s.id)}
                                    className="glass px-3 py-1.5 rounded-xl text-xs text-cyan-400 hover:text-cyan-300 font-semibold transition-colors shrink-0">
                                    Open
                                </button>
                            </div>
                        ))}
                    </div>
                )}
            </div>
        </div>
    );
}
