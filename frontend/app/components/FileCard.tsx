"use client";

import { useState, useRef, useEffect } from 'react';
import {
    Folder,
    File as FileIcon,
    Share2,
    Trash2,
    Music,
    Film,
    Pencil,
    CheckSquare,
    Square,
    Tag,
    X,
    Users,
    FolderInput,
} from 'lucide-react';
import { FileItem } from '../types';
import { useTheme } from '../theme-provider';

const TAG_COLORS = [
    'bg-blue-500/20 text-blue-300 border border-blue-500/30',
    'bg-purple-500/20 text-purple-300 border border-purple-500/30',
    'bg-green-500/20 text-green-300 border border-green-500/30',
    'bg-amber-500/20 text-amber-300 border border-amber-500/30',
    'bg-pink-500/20 text-pink-300 border border-pink-500/30',
    'bg-cyan-500/20 text-cyan-300 border border-cyan-500/30',
    'bg-red-500/20 text-red-300 border border-red-500/30',
];

function tagColor(tag: string) {
    let h = 0;
    for (let i = 0; i < tag.length; i++) h = (h * 31 + tag.charCodeAt(i)) % TAG_COLORS.length;
    return TAG_COLORS[h];
}

interface Props {
    item: FileItem;
    viewMode: 'grid' | 'list';
    isGlobalSearch: boolean;
    currentPath?: string;
    getFileUrl: (item: FileItem) => string;
    onPreview: () => void;
    onNavigate: (nameOrPath: string) => void;
    onShare: () => void;
    onDelete: () => void;
    onRename: () => void;
    formatFileSize: (bytes: number) => string;
    isSelected: boolean;
    onSelect: () => void;
    token: string | null;
    onDropOnFolder?: (draggedName: string) => void;
    onMoveTo?: () => void;
    allTags?: string[];
    onAddTag?: (tag: string) => void;
    onRemoveTag?: (tag: string) => void;
}

export default function FileCard({
    item, viewMode, isGlobalSearch, currentPath, getFileUrl,
    onPreview, onNavigate, onShare, onDelete, onRename, formatFileSize,
    isSelected, onSelect, token, onDropOnFolder, onMoveTo,
    allTags = [], onAddTag, onRemoveTag,
}: Props) {
    const [isDragOver, setIsDragOver] = useState(false);
    const [thumbFailed, setThumbFailed] = useState(false);
    const [showTagEditor, setShowTagEditor] = useState(false);
    const [tagInput, setTagInput] = useState('');
    const tagEditorRef = useRef<HTMLDivElement>(null);
    const { colorfulIcons } = useTheme();

    useEffect(() => {
        if (!showTagEditor) return;
        const handler = (e: MouseEvent) => {
            if (tagEditorRef.current && !tagEditorRef.current.contains(e.target as Node)) {
                setShowTagEditor(false);
            }
        };
        document.addEventListener('mousedown', handler);
        return () => document.removeEventListener('mousedown', handler);
    }, [showTagEditor]);

    const handleClick = () => {
        if (item.isDir) {
            if (item.isShared && item.shareId) {
                onNavigate('~shared/' + item.shareId);
            } else {
                onNavigate(item.name);
            }
        } else {
            onPreview();
        }
    };

    const dragProps = item.isDir ? {
        onDragOver: (e: React.DragEvent) => { e.preventDefault(); setIsDragOver(true); },
        onDragLeave: () => setIsDragOver(false),
        onDrop: (e: React.DragEvent) => {
            e.preventDefault();
            setIsDragOver(false);
            const name = e.dataTransfer.getData('text/plain');
            if (name && name !== item.name) onDropOnFolder?.(name);
        },
    } : {};

    const isImage = (n: string) => ['jpg', 'jpeg', 'png', 'gif', 'webp', 'svg'].includes(n.split('.').pop()?.toLowerCase() || '');
    const isAudio = (n: string) => ['mp3', 'wav', 'ogg', 'm4a', 'flac', 'aac'].includes(n.split('.').pop()?.toLowerCase() || '');
    const isVideo = (n: string) => ['mp4', 'webm', 'mkv', 'avi', 'mov', 'm4v', 'wmv'].includes(n.split('.').pop()?.toLowerCase() || '');

    const getThumbPath = () => {
        const dir = item.path !== undefined ? item.path : (currentPath || '');
        return dir ? `${dir}/${item.name}` : item.name;
    };

    const renderThumbnail = () => {
        if (item.isDir) {
            if (item.isShared) return (
                <div className="relative">
                    <Folder className={colorfulIcons ? "text-cyan-400" : "text-slate-400"} size={viewMode === 'grid' ? 44 : 22} />
                    <Users size={10} className={`absolute -bottom-0.5 -right-0.5 ${colorfulIcons ? "text-cyan-300" : "text-slate-500"}`} />
                </div>
            );
            return <Folder className={colorfulIcons ? "text-amber-400" : "text-slate-400"} size={viewMode === 'grid' ? 44 : 22} />;
        }
        if (isImage(item.name)) {
            const thumbUrl = `/api/files/thumb?path=${encodeURIComponent(getThumbPath())}&token=${token}`;
            return <img src={thumbUrl} alt={item.name} className="w-full h-full object-cover" />;
        }
        if (isVideo(item.name)) {
            const thumbUrl = `/api/files/thumb?path=${encodeURIComponent(getThumbPath())}&token=${token}`;
            if (!thumbFailed) return <img src={thumbUrl} alt={item.name} className="w-full h-full object-cover" onError={() => setThumbFailed(true)} />;
            return <Film className={colorfulIcons ? "text-purple-400/70" : "text-slate-400/70"} size={viewMode === 'grid' ? 44 : 22} />;
        }
        if (isAudio(item.name)) {
            const thumbUrl = `/api/files/thumb?path=${encodeURIComponent(getThumbPath())}&token=${token}`;
            if (!thumbFailed) return <img src={thumbUrl} alt={item.name} className="w-full h-full object-cover" onError={() => setThumbFailed(true)} />;
            return <div className={`${colorfulIcons ? "bg-blue-500/15 text-blue-400" : "bg-slate-500/15 text-slate-400"} p-4 rounded-2xl`}><Music size={28} /></div>;
        }
        return <FileIcon className={colorfulIcons ? "text-blue-400/70" : "text-slate-400/70"} size={viewMode === 'grid' ? 44 : 22} />;
    };

    const fileTags = item.tags ?? [];
    const suggestions = tagInput.length > 0
        ? allTags.filter(t => t.includes(tagInput.toLowerCase()) && !fileTags.includes(t))
        : [];

    const submitTag = (tag: string) => {
        const t = tag.trim().toLowerCase();
        if (t && !fileTags.includes(t)) {
            onAddTag?.(t);
        }
        setTagInput('');
    };

    const TagEditorPopover = () => (
        <div
            ref={tagEditorRef}
            className="absolute bottom-full left-0 mb-1 z-50 glass-elevated rounded-xl p-2 shadow-lg min-w-[180px] max-w-[240px]"
            onClick={e => e.stopPropagation()}
        >
            {fileTags.length > 0 && (
                <div className="flex flex-wrap gap-1 mb-2">
                    {fileTags.map(t => (
                        <span key={t} className={`inline-flex items-center gap-1 text-[10px] px-1.5 py-0.5 rounded-md ${tagColor(t)}`}>
                            {t}
                            <button onClick={() => onRemoveTag?.(t)} className="opacity-60 hover:opacity-100">
                                <X size={9} />
                            </button>
                        </span>
                    ))}
                </div>
            )}
            <div className="relative">
                <input
                    autoFocus
                    placeholder="Add tag…"
                    className="w-full glass-input rounded-lg px-2 py-1 text-xs text-white placeholder-slate-500"
                    value={tagInput}
                    onChange={e => setTagInput(e.target.value)}
                    onKeyDown={e => {
                        if (e.key === 'Enter' && tagInput.trim()) { submitTag(tagInput); e.preventDefault(); }
                        if (e.key === 'Escape') { setShowTagEditor(false); e.preventDefault(); }
                    }}
                />
                {suggestions.length > 0 && (
                    <div className="absolute top-full left-0 right-0 mt-0.5 glass-elevated rounded-lg overflow-hidden z-50">
                        {suggestions.slice(0, 5).map(s => (
                            <button
                                key={s}
                                className="w-full text-left text-xs px-2 py-1 text-slate-300 hover:bg-white/10"
                                onClick={() => submitTag(s)}
                            >
                                {s}
                            </button>
                        ))}
                    </div>
                )}
            </div>
        </div>
    );

    const canEdit = !item.isShared;

    if (viewMode === 'list') {
        return (
            <div
                draggable
                onDragStart={(e) => e.dataTransfer.setData('text/plain', item.name)}
                {...dragProps}
                className={`px-4 py-3 md:px-5 md:py-4 flex items-center justify-between hover:bg-white/[0.03] group transition-all ${isSelected ? 'bg-blue-500/[0.07]' : ''} ${isDragOver ? 'ring-2 ring-blue-500/50 bg-blue-500/[0.07]' : ''}`}
            >
                <div className="flex items-center gap-4 flex-1 min-w-0">
                    <button onClick={(e) => { e.stopPropagation(); onSelect(); }}
                        className={`shrink-0 transition-colors ${isSelected ? 'text-blue-400' : 'text-slate-700 hover:text-slate-400'}`}>
                        {isSelected ? <CheckSquare size={16} /> : <Square size={16} />}
                    </button>
                    <div className="flex items-center gap-4 cursor-pointer flex-1 min-w-0" onClick={handleClick}>
                        <div className="shrink-0">{renderThumbnail()}</div>
                        <div className="min-w-0 flex-1">
                            <span title={item.name} className="font-medium text-white block truncate text-sm">{item.name}</span>
                            <div className="flex gap-2 items-center mt-0.5 flex-wrap">
                                <span className="text-slate-600 text-xs">{item.isDir ? null : formatFileSize(item.size)}</span>
                                {item.isShared && (
                                    <span className="text-cyan-400 text-[10px] font-medium bg-cyan-500/10 border border-cyan-500/20 px-1.5 py-0.5 rounded-md">
                                        {item.sharedOwner}
                                    </span>
                                )}
                                {isGlobalSearch && item.path !== undefined && (
                                    <span className="text-blue-400 text-[10px] font-medium bg-blue-500/10 border border-blue-500/20 px-2 py-0.5 rounded-lg">
                                        {item.path || 'Home'}
                                    </span>
                                )}
                                {isGlobalSearch && item.snippet && (
                                    <p className="text-slate-500 text-[10px] leading-relaxed line-clamp-2 w-full mt-0.5">
                                        {item.snippet}
                                    </p>
                                )}
                                {fileTags.map(t => (
                                    <span key={t} className={`text-[10px] px-1.5 py-0.5 rounded-md ${tagColor(t)}`}>{t}</span>
                                ))}
                            </div>
                        </div>
                    </div>
                </div>
                <div className="flex items-center gap-1 opacity-0 group-hover:opacity-100 [@media(hover:none)]:opacity-100 transition-opacity relative">
                    {showTagEditor && <TagEditorPopover />}
                    {onAddTag && (
                        <button onClick={(e) => { e.stopPropagation(); setShowTagEditor(v => !v); }} className="p-2 text-slate-600 hover:text-green-400 transition-colors rounded-xl hover:bg-green-500/10" title="Tags">
                            <Tag size={15} />
                        </button>
                    )}
                    {canEdit && <button onClick={(e) => { e.stopPropagation(); onMoveTo?.(); }} className="p-2 text-slate-600 hover:text-amber-400 transition-colors rounded-xl hover:bg-amber-500/10" title="Move to…"><FolderInput size={15} /></button>}
                    {canEdit && <button onClick={(e) => { e.stopPropagation(); onRename(); }} className="p-2 text-slate-600 hover:text-blue-400 transition-colors rounded-xl hover:bg-blue-500/10"><Pencil size={15} /></button>}
                    {canEdit && <button onClick={(e) => { e.stopPropagation(); onShare(); }} className="p-2 text-slate-600 hover:text-purple-400 transition-colors rounded-xl hover:bg-purple-500/10"><Share2 size={15} /></button>}
                    {canEdit && <button onClick={(e) => { e.stopPropagation(); onDelete(); }} className="p-2 text-slate-600 hover:text-red-400 transition-colors rounded-xl hover:bg-red-500/10"><Trash2 size={15} /></button>}
                </div>
            </div>
        );
    }

    return (
        <div
            draggable
            onDragStart={(e) => e.dataTransfer.setData('text/plain', item.name)}
            {...dragProps}
            className={`glass rounded-2xl overflow-hidden flex flex-col relative group transition-all hover:border-white/[0.13] ${
                isSelected
                    ? 'border-blue-500/50 ring-2 ring-blue-500/15'
                    : isDragOver
                    ? 'border-blue-500/50 ring-2 ring-blue-500/40'
                    : 'border-white/[0.07]'
            }`}
        >
            <button
                onClick={(e) => { e.stopPropagation(); onSelect(); }}
                className={`absolute top-2 right-2 z-20 p-1.5 rounded-xl backdrop-blur-sm transition-all ${
                    isSelected
                        ? 'text-blue-400 bg-blue-500/25'
                        : 'text-slate-600 bg-black/30 opacity-0 group-hover:opacity-100 [@media(hover:none)]:opacity-100'
                }`}>
                {isSelected ? <CheckSquare size={14} /> : <Square size={14} />}
            </button>

            <div
                className="aspect-square w-full bg-white/[0.02] flex items-center justify-center cursor-pointer overflow-hidden"
                onClick={handleClick}>
                {renderThumbnail()}
            </div>

            <div className="p-3 border-t border-white/[0.05]">
                <span title={item.name} className="font-medium text-white block truncate text-xs leading-snug">{item.name}</span>
                {fileTags.length > 0 && (
                    <div className="flex flex-wrap gap-1 mt-1">
                        {fileTags.slice(0, 3).map(t => (
                            <span key={t} className={`text-[9px] px-1 py-0.5 rounded ${tagColor(t)}`}>{t}</span>
                        ))}
                        {fileTags.length > 3 && <span className="text-[9px] text-slate-500">+{fileTags.length - 3}</span>}
                    </div>
                )}
                {isGlobalSearch && item.snippet && (
                    <p className="text-slate-500 text-[10px] leading-relaxed line-clamp-2 mt-1">
                        {item.snippet}
                    </p>
                )}
                <div className="flex justify-between items-center mt-1.5 relative">
                    <span className="text-slate-600 text-[10px]">{item.isDir ? (item.isShared ? `Shared by ${item.sharedOwner}` : null) : formatFileSize(item.size)}</span>
                    <div className="flex gap-0.5 opacity-0 group-hover:opacity-100 [@media(hover:none)]:opacity-100 transition-opacity">
                        {showTagEditor && <TagEditorPopover />}
                        {onAddTag && (
                            <button onClick={(e) => { e.stopPropagation(); setShowTagEditor(v => !v); }} className="p-1 text-slate-500 hover:text-green-400 transition-colors rounded-lg" title="Tags">
                                <Tag size={11} />
                            </button>
                        )}
                        {canEdit && <button onClick={(e) => { e.stopPropagation(); onMoveTo?.(); }} className="p-1 text-slate-500 hover:text-amber-400 transition-colors rounded-lg" title="Move to…"><FolderInput size={11} /></button>}
                        {canEdit && <button onClick={(e) => { e.stopPropagation(); onRename(); }} className="p-1 text-slate-500 hover:text-blue-400 transition-colors rounded-lg"><Pencil size={11} /></button>}
                        {canEdit && <button onClick={(e) => { e.stopPropagation(); onShare(); }} className="p-1 text-slate-500 hover:text-purple-400 transition-colors rounded-lg"><Share2 size={11} /></button>}
                        {canEdit && <button onClick={(e) => { e.stopPropagation(); onDelete(); }} className="p-1 text-slate-500 hover:text-red-400 transition-colors rounded-lg"><Trash2 size={11} /></button>}
                    </div>
                </div>
            </div>
        </div>
    );
}
