"use client";

import { useState, useEffect } from 'react';
import { X, Folder, ChevronRight, Home, Upload, FolderOpen, Loader2 } from 'lucide-react';
import { api } from '../utils/api';
import { FileItem } from '../types';

interface Props {
    token: string;
    files: File[];
    onConfirm: (destPath: string) => void;
    onCancel: () => void;
}

export default function ShareDestinationModal({ token, files, onConfirm, onCancel }: Props) {
    const [currentPath, setCurrentPath] = useState('');
    const [folders, setFolders] = useState<FileItem[]>([]);
    const [loading, setLoading] = useState(true);

    useEffect(() => {
        setLoading(true);
        api.fetchFiles(token, currentPath)
            .then(items => setFolders(items.filter(f => f.isDir)))
            .catch(() => setFolders([]))
            .finally(() => setLoading(false));
    }, [token, currentPath]);

    const breadcrumbs = currentPath ? currentPath.split('/').filter(Boolean) : [];

    const navigateTo = (path: string) => setCurrentPath(path);

    const fileLabel = files.length === 1
        ? files[0].name
        : `${files.length} files`;

    return (
        <div className="fixed inset-0 bg-black/75 z-[500] flex items-end justify-center backdrop-blur-md animate-in fade-in duration-200 sm:items-center">
            <div className="glass-elevated rounded-t-3xl sm:rounded-3xl w-full max-w-lg shadow-2xl animate-in slide-in-from-bottom-4 sm:zoom-in-95 flex flex-col max-h-[85vh]">

                {/* Header */}
                <div className="flex items-start justify-between px-6 pt-6 pb-4 shrink-0">
                    <div className="flex-1 min-w-0 pr-4">
                        <h3 className="text-lg font-bold text-white">Choose destination</h3>
                        <p className="text-slate-500 text-xs mt-0.5 truncate">Uploading: {fileLabel}</p>
                    </div>
                    <button onClick={onCancel} className="text-slate-500 hover:text-white transition-colors shrink-0 mt-0.5">
                        <X size={18} />
                    </button>
                </div>

                {/* Breadcrumb path bar */}
                <div className="flex items-center gap-1 px-6 pb-3 shrink-0 overflow-x-auto no-scrollbar">
                    <button
                        onClick={() => navigateTo('')}
                        className={`flex items-center gap-1 text-xs font-semibold px-2.5 py-1.5 rounded-xl transition-all shrink-0 ${currentPath === '' ? 'bg-blue-600/70 text-white' : 'text-slate-400 hover:text-white glass'}`}>
                        <Home size={11} />
                        Home
                    </button>
                    {breadcrumbs.map((segment, i) => {
                        const path = breadcrumbs.slice(0, i + 1).join('/');
                        const isLast = i === breadcrumbs.length - 1;
                        return (
                            <div key={path} className="flex items-center gap-1 shrink-0">
                                <ChevronRight size={11} className="text-slate-600" />
                                <button
                                    onClick={() => navigateTo(path)}
                                    className={`text-xs font-semibold px-2.5 py-1.5 rounded-xl transition-all ${isLast ? 'bg-blue-600/70 text-white' : 'text-slate-400 hover:text-white glass'}`}>
                                    {segment}
                                </button>
                            </div>
                        );
                    })}
                </div>

                {/* Folder list */}
                <div className="flex-1 overflow-y-auto px-4 pb-2 min-h-0">
                    {loading ? (
                        <div className="flex items-center justify-center py-12">
                            <Loader2 size={24} className="text-slate-500 animate-spin" />
                        </div>
                    ) : folders.length === 0 ? (
                        <div className="flex flex-col items-center justify-center py-12 gap-2 text-slate-600">
                            <FolderOpen size={28} />
                            <p className="text-sm">No sub-folders here</p>
                        </div>
                    ) : (
                        <div className="space-y-1">
                            {folders.map(folder => {
                                const folderPath = currentPath ? `${currentPath}/${folder.name}` : folder.name;
                                return (
                                    <button
                                        key={folder.name}
                                        onClick={() => navigateTo(folderPath)}
                                        className="w-full flex items-center gap-3 px-4 py-4 rounded-2xl glass hover:bg-white/[0.06] transition-all text-left active:scale-[0.98]">
                                        <Folder size={20} className="text-blue-400 shrink-0" />
                                        <span className="flex-1 text-sm font-medium text-white truncate">{folder.name}</span>
                                        <ChevronRight size={16} className="text-slate-600 shrink-0" />
                                    </button>
                                );
                            })}
                        </div>
                    )}
                </div>

                {/* Upload here button */}
                <div className="px-4 pb-6 pt-3 shrink-0 border-t border-white/[0.06]">
                    <button
                        onClick={() => onConfirm(currentPath)}
                        className="w-full flex items-center justify-center gap-2.5 bg-blue-600/80 hover:bg-blue-500/80 text-white font-bold py-4 rounded-2xl transition-all shadow-[0_0_24px_rgba(59,130,246,0.30)] active:scale-[0.98] text-base">
                        <Upload size={18} />
                        Upload here
                        {currentPath ? (
                            <span className="text-blue-200 font-normal text-sm">— /{currentPath}</span>
                        ) : (
                            <span className="text-blue-200 font-normal text-sm">— Home</span>
                        )}
                    </button>
                </div>
            </div>
        </div>
    );
}
