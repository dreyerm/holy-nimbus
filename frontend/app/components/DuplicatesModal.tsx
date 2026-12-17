"use client";

import { useState, useEffect } from 'react';
import { X, Trash2, ChevronDown, ChevronUp, AlertTriangle, ScanLine } from 'lucide-react';
import { api } from '../utils/api';
import { DuplicateGroup } from '../types';

interface Props {
    token: string;
    onClose: () => void;
    onDeleted?: () => void;
}

function formatBytes(bytes: number): string {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
    return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export default function DuplicatesModal({ token, onClose, onDeleted }: Props) {
    const [groups, setGroups] = useState<DuplicateGroup[]>([]);
    const [loading, setLoading] = useState(true);
    const [expanded, setExpanded] = useState<Set<string>>(new Set());
    const [deleting, setDeleting] = useState<Set<string>>(new Set());
    const [deleted, setDeleted] = useState<Set<string>>(new Set());

    useEffect(() => {
        api.findDuplicates(token)
            .then(data => { setGroups(data); setLoading(false); })
            .catch(() => setLoading(false));
    }, [token]);

    const toggleGroup = (hash: string) => {
        setExpanded(prev => {
            const next = new Set(prev);
            next.has(hash) ? next.delete(hash) : next.add(hash);
            return next;
        });
    };

    const handleDelete = async (path: string) => {
        setDeleting(prev => new Set(prev).add(path));
        const ok = await api.deleteFile(token, path);
        if (ok) {
            setDeleted(prev => new Set(prev).add(path));
            setGroups(prev => prev
                .map(g => ({ ...g, files: g.files.filter(f => f.path !== path) }))
                .filter(g => g.files.length >= 2)
            );
            onDeleted?.();
        }
        setDeleting(prev => { const n = new Set(prev); n.delete(path); return n; });
    };

    const totalWasted = groups.reduce((sum, g) => sum + g.wastedBytes, 0);

    return (
        <div className="fixed inset-0 bg-black/70 z-[500] flex items-center justify-center p-6 backdrop-blur-md animate-in fade-in duration-200">
            <div className="glass-elevated rounded-3xl p-8 w-full max-w-lg shadow-2xl animate-in zoom-in-95 flex flex-col max-h-[85vh]">
                <div className="flex justify-between items-center mb-5 shrink-0">
                    <div className="flex items-center gap-3">
                        <ScanLine size={18} className="text-amber-400" />
                        <h3 className="text-xl font-bold text-white">Find Duplicates</h3>
                    </div>
                    <button onClick={onClose} className="text-slate-500 hover:text-white transition-colors">
                        <X size={18} />
                    </button>
                </div>

                {loading ? (
                    <div className="flex-1 flex flex-col items-center justify-center gap-3 py-16">
                        <ScanLine size={28} className="text-slate-600 animate-pulse" />
                        <p className="text-slate-500 text-sm">Scanning your files...</p>
                    </div>
                ) : groups.length === 0 ? (
                    <div className="flex-1 flex flex-col items-center justify-center gap-3 py-16">
                        <div className="w-12 h-12 rounded-full bg-green-500/10 flex items-center justify-center">
                            <ScanLine size={22} className="text-green-400" />
                        </div>
                        <p className="text-white font-semibold">No duplicates found</p>
                        <p className="text-slate-500 text-sm text-center">All files in your storage are unique.</p>
                    </div>
                ) : (
                    <>
                        <div className="glass rounded-xl px-4 py-3 mb-4 shrink-0 flex items-center gap-3">
                            <AlertTriangle size={14} className="text-amber-400 shrink-0" />
                            <div className="text-sm">
                                <span className="text-white font-semibold">{groups.length} duplicate {groups.length === 1 ? 'group' : 'groups'}</span>
                                <span className="text-slate-500"> · </span>
                                <span className="text-amber-400 font-semibold">{formatBytes(totalWasted)} wasted</span>
                            </div>
                        </div>

                        <div className="overflow-y-auto flex-1 space-y-2 min-h-0">
                            {groups.map(g => {
                                const isOpen = expanded.has(g.hash);
                                return (
                                    <div key={g.hash} className="glass rounded-xl overflow-hidden">
                                        <button
                                            onClick={() => toggleGroup(g.hash)}
                                            className="w-full px-4 py-3 flex items-center gap-3 hover:bg-white/[0.04] transition-colors text-left">
                                            <div className="flex-1 min-w-0">
                                                <p className="text-sm text-white font-medium">
                                                    {g.files.length} identical files
                                                </p>
                                                <p className="text-xs text-slate-500">
                                                    {formatBytes(g.size)} each · {formatBytes(g.wastedBytes)} wasted
                                                </p>
                                            </div>
                                            <span className="text-[10px] font-mono text-slate-600 shrink-0 hidden sm:block">
                                                {g.hash.slice(0, 8)}…
                                            </span>
                                            {isOpen
                                                ? <ChevronUp size={14} className="text-slate-500 shrink-0" />
                                                : <ChevronDown size={14} className="text-slate-500 shrink-0" />}
                                        </button>

                                        {isOpen && (
                                            <div className="border-t border-white/[0.05] divide-y divide-white/[0.04]">
                                                {g.files.map(f => {
                                                    const isDeleted = deleted.has(f.path);
                                                    const isDeletingNow = deleting.has(f.path);
                                                    return (
                                                        <div key={f.path} className="px-4 py-2.5 flex items-center gap-3">
                                                            <span className="flex-1 text-xs text-slate-300 font-mono truncate min-w-0" title={f.path}>
                                                                {f.path}
                                                            </span>
                                                            {isDeleted ? (
                                                                <span className="text-[10px] text-slate-600">moved to trash</span>
                                                            ) : (
                                                                <button
                                                                    onClick={() => handleDelete(f.path)}
                                                                    disabled={isDeletingNow}
                                                                    title="Move to trash"
                                                                    className="text-slate-600 hover:text-red-400 transition-colors shrink-0 disabled:opacity-40">
                                                                    <Trash2 size={13} />
                                                                </button>
                                                            )}
                                                        </div>
                                                    );
                                                })}
                                            </div>
                                        )}
                                    </div>
                                );
                            })}
                        </div>
                    </>
                )}
            </div>
        </div>
    );
}
