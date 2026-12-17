"use client";

import { useState, useEffect, useRef } from 'react';
import { Upload, CheckCircle2, AlertCircle, X, File, Lock } from 'lucide-react';

interface Props {
    id: string;
}

interface Meta {
    label: string;
    hasPassword: boolean;
    maxFileMB: number;
}

interface UploadState {
    file: File;
    status: 'pending' | 'done' | 'error';
    error?: string;
}

export default function UploadLinkPage({ id }: Props) {
    const [meta, setMeta] = useState<Meta | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [password, setPassword] = useState('');
    const [passwordEntered, setPasswordEntered] = useState(false);
    const [files, setFiles] = useState<UploadState[]>([]);
    const [uploading, setUploading] = useState(false);
    const [done, setDone] = useState(false);
    const [dragging, setDragging] = useState(false);
    const inputRef = useRef<HTMLInputElement>(null);

    useEffect(() => {
        fetch(`/api/public/upload/${id}`)
            .then(r => {
                if (r.status === 404) throw new Error('Upload link not found');
                if (r.status === 410) throw new Error('This upload link has expired');
                if (!r.ok) throw new Error('Failed to load upload link');
                return r.json();
            })
            .then(setMeta)
            .catch(e => setError(e.message));
    }, [id]);

    const addFiles = (fileList: FileList | null) => {
        if (!fileList) return;
        const newItems: UploadState[] = Array.from(fileList).map(f => ({ file: f, status: 'pending' }));
        setFiles(prev => [...prev, ...newItems]);
    };

    const removeFile = (idx: number) => {
        setFiles(prev => prev.filter((_, i) => i !== idx));
    };

    const handleUpload = async () => {
        if (files.length === 0) return;
        setUploading(true);
        const formData = new FormData();
        if (meta?.hasPassword && passwordEntered) formData.append('password', password);
        files.forEach(f => formData.append('files', f.file));
        try {
            const res = await fetch(`/api/public/upload/${id}`, { method: 'POST', body: formData });
            if (res.status === 401) {
                setError('Wrong password');
                setUploading(false);
                return;
            }
            if (!res.ok) {
                const d = await res.json().catch(() => ({}));
                setFiles(prev => prev.map(f => ({ ...f, status: 'error', error: d.error || 'Upload failed' })));
                setUploading(false);
                return;
            }
            setFiles(prev => prev.map(f => ({ ...f, status: 'done' })));
            setDone(true);
        } catch {
            setFiles(prev => prev.map(f => ({ ...f, status: 'error', error: 'Network error' })));
        }
        setUploading(false);
    };

    const formatSize = (b: number) => b < 1024 * 1024
        ? `${(b / 1024).toFixed(1)} KB`
        : `${(b / (1024 * 1024)).toFixed(1)} MB`;

    if (error) return (
        <div className="min-h-screen flex items-center justify-center bg-[#0a0a0f] p-6">
            <div className="glass-elevated rounded-3xl p-8 max-w-sm w-full text-center space-y-4">
                <div className="w-14 h-14 mx-auto bg-red-500/15 rounded-2xl flex items-center justify-center">
                    <AlertCircle size={24} className="text-red-400" />
                </div>
                <p className="text-white font-semibold">{error}</p>
            </div>
        </div>
    );

    if (!meta) return (
        <div className="min-h-screen flex items-center justify-center bg-[#0a0a0f]">
            <div className="text-slate-500 text-sm">Loading...</div>
        </div>
    );

    if (meta.hasPassword && !passwordEntered) return (
        <div className="min-h-screen flex items-center justify-center bg-[#0a0a0f] p-6">
            <div className="glass-elevated rounded-3xl p-8 max-w-sm w-full space-y-6">
                <div className="text-center">
                    <div className="w-14 h-14 mx-auto mb-4 bg-blue-500/15 rounded-2xl flex items-center justify-center">
                        <Lock size={24} className="text-blue-400" />
                    </div>
                    <h1 className="text-xl font-bold text-white">{meta.label || 'Upload Link'}</h1>
                    <p className="text-slate-500 text-sm mt-1">This link is password protected</p>
                </div>
                <input
                    type="password"
                    placeholder="Enter password"
                    className="glass-input w-full rounded-2xl px-5 py-4 text-sm"
                    value={password}
                    onChange={e => setPassword(e.target.value)}
                    onKeyDown={e => e.key === 'Enter' && password && setPasswordEntered(true)}
                    autoFocus
                />
                <button
                    onClick={() => setPasswordEntered(true)}
                    disabled={!password}
                    className="w-full bg-blue-600/80 text-white py-3 rounded-2xl font-semibold text-sm hover:bg-blue-500/80 transition-all disabled:opacity-50">
                    Continue
                </button>
            </div>
        </div>
    );

    return (
        <div className="min-h-screen flex items-center justify-center bg-[#0a0a0f] p-6">
            <div className="glass-elevated rounded-3xl p-8 max-w-lg w-full space-y-6">
                <div className="text-center">
                    <h1 className="text-xl font-bold text-white">{meta.label || 'Upload Files'}</h1>
                    {meta.maxFileMB > 0 && (
                        <p className="text-slate-500 text-xs mt-1">Max file size: {meta.maxFileMB} MB per file</p>
                    )}
                </div>

                {done ? (
                    <div className="text-center space-y-4 py-4">
                        <div className="w-14 h-14 mx-auto bg-green-500/15 rounded-2xl flex items-center justify-center">
                            <CheckCircle2 size={24} className="text-green-400" />
                        </div>
                        <p className="text-white font-semibold">Upload complete!</p>
                        <p className="text-slate-500 text-sm">Your files were uploaded successfully.</p>
                        <button
                            onClick={() => { setFiles([]); setDone(false); }}
                            className="glass px-6 py-2 rounded-2xl text-sm text-slate-300 hover:text-white transition-all">
                            Upload more
                        </button>
                    </div>
                ) : (
                    <>
                        <div
                            className={`border-2 border-dashed rounded-2xl p-8 text-center transition-all cursor-pointer ${dragging ? 'border-blue-500/60 bg-blue-500/10' : 'border-white/[0.08] hover:border-white/20'}`}
                            onDragOver={e => { e.preventDefault(); setDragging(true); }}
                            onDragLeave={() => setDragging(false)}
                            onDrop={e => { e.preventDefault(); setDragging(false); addFiles(e.dataTransfer.files); }}
                            onClick={() => inputRef.current?.click()}
                        >
                            <Upload size={28} className="mx-auto text-slate-500 mb-3" />
                            <p className="text-sm text-slate-400 font-medium">Drop files here or <span className="text-blue-400">browse</span></p>
                            <input ref={inputRef} type="file" multiple className="hidden" onChange={e => addFiles(e.target.files)} />
                        </div>

                        {files.length > 0 && (
                            <div className="space-y-2 max-h-52 overflow-y-auto">
                                {files.map((f, i) => (
                                    <div key={i} className="glass rounded-xl px-4 py-2.5 flex items-center gap-3">
                                        <File size={14} className={f.status === 'done' ? 'text-green-400' : f.status === 'error' ? 'text-red-400' : 'text-slate-500'} />
                                        <div className="flex-1 min-w-0">
                                            <p className="text-sm text-white truncate">{f.file.name}</p>
                                            {f.status === 'error' && <p className="text-xs text-red-400">{f.error}</p>}
                                            {f.status === 'done' && <p className="text-xs text-green-400">Uploaded</p>}
                                            {f.status === 'pending' && <p className="text-xs text-slate-500">{formatSize(f.file.size)}</p>}
                                        </div>
                                        {f.status === 'pending' && (
                                            <button onClick={() => removeFile(i)} className="text-slate-600 hover:text-slate-400">
                                                <X size={14} />
                                            </button>
                                        )}
                                    </div>
                                ))}
                            </div>
                        )}

                        <button
                            onClick={handleUpload}
                            disabled={uploading || files.filter(f => f.status === 'pending').length === 0}
                            className="w-full bg-blue-600/80 text-white py-3 rounded-2xl font-semibold text-sm hover:bg-blue-500/80 transition-all shadow-[0_0_20px_rgba(59,130,246,0.25)] disabled:opacity-50">
                            {uploading ? 'Uploading...' : `Upload ${files.filter(f => f.status === 'pending').length > 0 ? files.filter(f => f.status === 'pending').length + ' file' + (files.filter(f => f.status === 'pending').length !== 1 ? 's' : '') : 'Files'}`}
                        </button>
                    </>
                )}
            </div>
        </div>
    );
}
