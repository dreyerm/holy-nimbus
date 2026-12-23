"use client";

import { useState, useEffect, useRef } from 'react';
import { X, Music, File as FileIcon, ChevronLeft, ChevronRight, Download, Pencil, Save, Loader2 } from 'lucide-react';
import { FileItem } from '../types';
import type { PDFDocumentProxy } from 'pdfjs-dist';

const TEXT_EXTENSIONS = new Set([
    'txt', 'md', 'json', 'yaml', 'yml', 'xml', 'csv', 'log',
    'js', 'ts', 'tsx', 'jsx', 'go', 'py', 'sh', 'env',
    'toml', 'ini', 'html', 'css', 'scss', 'sql', 'gitignore',
]);

interface Props {
    item: FileItem | null;
    onClose: () => void;
    getFileUrl: (item: FileItem) => string;
    onNext: () => void;
    onPrev: () => void;
    onWrite?: (content: string) => Promise<boolean>;
}

export default function FilePreview({ item, onClose, getFileUrl, onNext, onPrev, onWrite }: Props) {
    const [textContent, setTextContent] = useState<string | null>(null);
    const [isEditing, setIsEditing] = useState(false);
    const [editedContent, setEditedContent] = useState("");
    const [isSaving, setIsSaving] = useState(false);
    const [textTooLarge, setTextTooLarge] = useState(false);
    const [textLoading, setTextLoading] = useState(false);
    const [pdfDoc, setPdfDoc] = useState<PDFDocumentProxy | null>(null);
    const [pdfPage, setPdfPage] = useState(1);
    const [pdfNumPages, setPdfNumPages] = useState(0);
    const [pdfLoading, setPdfLoading] = useState(false);
    const [useTranscode, setUseTranscode] = useState(false);
    const canvasRef = useRef<HTMLCanvasElement>(null);

    const ext = item?.name.split('.').pop()?.toLowerCase() || '';
    const isText = TEXT_EXTENSIONS.has(ext) || TEXT_EXTENSIONS.has(item?.name.toLowerCase() || '');

    // Reset transcode fallback whenever the previewed file changes
    useEffect(() => { setUseTranscode(false); }, [item?.name]);

    // Load PDF document via fetch (auth header handled by token in URL)
    useEffect(() => {
        if (!item || ext !== 'pdf') {
            setPdfDoc(prev => { prev?.destroy(); return null; });
            return;
        }
        let cancelled = false;
        let docRef: PDFDocumentProxy | null = null;
        setPdfLoading(true);
        setPdfPage(1);
        setPdfDoc(null);

        Promise.all([
            import('pdfjs-dist'),
            fetch(getFileUrl(item)).then(r => r.arrayBuffer()),
        ]).then(([pdfjs, buf]) => {
            if (cancelled) return;
            pdfjs.GlobalWorkerOptions.workerSrc = '/pdf.worker.min.js';
            return pdfjs.getDocument({ data: buf }).promise;
        }).then(doc => {
            if (!doc || cancelled) return;
            docRef = doc;
            setPdfDoc(doc);
            setPdfNumPages(doc.numPages);
        }).catch(console.error)
          .finally(() => { if (!cancelled) setPdfLoading(false); });

        return () => {
            cancelled = true;
            docRef?.destroy();
            setPdfDoc(null);
            setPdfLoading(false);
        };
    }, [item?.name]);

    // Render current page to canvas whenever doc or page number changes
    useEffect(() => {
        if (!pdfDoc || !canvasRef.current) return;
        let cancelled = false;
        pdfDoc.getPage(pdfPage).then(page => {
            if (cancelled || !canvasRef.current) return;
            const canvas = canvasRef.current;
            const ctx = canvas.getContext('2d');
            if (!ctx) return;
            const viewport = page.getViewport({ scale: 1.5 });
            canvas.width = viewport.width;
            canvas.height = viewport.height;
            page.render({ canvasContext: ctx, viewport });
        });
        return () => { cancelled = true; };
    }, [pdfDoc, pdfPage]);

    useEffect(() => {
        if (!item || !isText) {
            setTextContent(null);
            setIsEditing(false);
            setTextTooLarge(false);
            return;
        }
        if (item.size > 500 * 1024) {
            setTextTooLarge(true);
            setTextContent(null);
            return;
        }
        setTextTooLarge(false);
        setTextContent(null);
        setIsEditing(false);
        setTextLoading(true);
        fetch(getFileUrl(item))
            .then(r => r.text())
            .then(t => { setTextContent(t); setEditedContent(t); })
            .catch(() => setTextTooLarge(true))
            .finally(() => setTextLoading(false));
    }, [item?.name]);

    if (!item) return null;

    const isImage = ['jpg', 'jpeg', 'png', 'gif', 'webp', 'svg'].includes(ext);
    const NATIVE_VIDEO = new Set(['mp4', 'webm']);
    const TRANSCODE_VIDEO = new Set(['mov', 'mkv', 'avi', 'm4v', 'wmv', '3gp', 'flv']);
    const isVideo = NATIVE_VIDEO.has(ext) || TRANSCODE_VIDEO.has(ext);
    const needsTranscode = TRANSCODE_VIDEO.has(ext) || useTranscode;
    const videoSrc = needsTranscode
        ? getFileUrl(item).replace('/files/raw?', '/files/transcode?')
        : getFileUrl(item);
    const isAudio = ['mp3', 'wav', 'ogg', 'm4a', 'flac', 'aac', 'opus'].includes(ext);
    const isPDF = ext === 'pdf';

    const handleSave = async () => {
        if (!onWrite) return;
        setIsSaving(true);
        const ok = await onWrite(editedContent);
        if (ok) { setTextContent(editedContent); setIsEditing(false); }
        setIsSaving(false);
    };

    const renderContent = () => {
        if (isText) {
            if (textTooLarge) return (
                <div className="text-center text-white">
                    <FileIcon className="w-20 h-20 mx-auto mb-8 text-slate-700" />
                    <p className="text-slate-400 text-sm mb-2">File too large to preview</p>
                    <a href={getFileUrl(item)} download={item.name} className="text-blue-400 text-sm hover:underline">Download instead</a>
                </div>
            );
            if (textLoading || textContent === null) return (
                <div className="text-slate-500 flex items-center gap-2 text-sm">
                    <Loader2 size={16} className="animate-spin" /> Loading...
                </div>
            );
            if (isEditing) return (
                <textarea
                    className="w-full h-[80vh] max-w-4xl bg-slate-900/90 text-slate-200 font-mono text-sm p-6 rounded-2xl border border-white/10 resize-none focus:outline-none focus:border-blue-500/50"
                    value={editedContent}
                    onChange={e => setEditedContent(e.target.value)}
                    spellCheck={false}
                    autoFocus
                />
            );
            return (
                <pre className="w-full max-w-4xl max-h-[80vh] overflow-auto bg-slate-900/90 text-slate-200 font-mono text-sm p-6 rounded-2xl border border-white/10 whitespace-pre-wrap break-words">
                    {textContent}
                </pre>
            );
        }
        if (isImage) return (
            <img
                src={getFileUrl(item)}
                className="max-w-full max-h-[85vh] rounded-2xl shadow-2xl object-contain animate-in zoom-in-95 duration-300"
                alt={item.name}
            />
        );
        if (isAudio) return (
            <div className="bg-white p-12 rounded-[3rem] w-full max-w-md shadow-2xl text-center animate-in zoom-in-95">
                <Music size={64} className="mx-auto mb-6 text-blue-600 animate-pulse" />
                <audio controls autoPlay className="w-full">
                    <source src={getFileUrl(item)} />
                </audio>
                <p className="mt-6 font-black uppercase text-xs text-slate-400 tracking-widest">{item.name}</p>
            </div>
        );
        if (isVideo) return (
            <video
                key={videoSrc}
                controls
                autoPlay
                className="max-w-full max-h-[80vh] rounded-2xl shadow-2xl"
                onLoadedMetadata={(e) => {
                    // videoWidth === 0 means the codec isn't supported (e.g. H.265 on Chrome)
                    if (e.currentTarget.videoWidth === 0 && !useTranscode) {
                        setUseTranscode(true);
                    }
                }}
            >
                <source src={videoSrc} />
            </video>
        );
        if (isPDF) return (
            <div className="flex flex-col items-center gap-4 w-full max-h-[85vh] overflow-auto">
                {pdfLoading && (
                    <div className="text-slate-500 flex items-center gap-2 text-sm">
                        <Loader2 size={16} className="animate-spin" /> Loading PDF...
                    </div>
                )}
                <canvas ref={canvasRef} className="rounded-2xl shadow-2xl max-w-full" />
                {pdfNumPages > 1 && (
                    <div className="flex gap-6 items-center text-white text-sm bg-slate-800/80 px-6 py-3 rounded-2xl sticky bottom-2">
                        <button
                            onClick={() => setPdfPage(p => Math.max(1, p - 1))}
                            disabled={pdfPage === 1}
                            className="disabled:opacity-40 hover:text-blue-400 transition-colors"
                        >
                            <ChevronLeft size={18} />
                        </button>
                        <span>Page {pdfPage} of {pdfNumPages}</span>
                        <button
                            onClick={() => setPdfPage(p => Math.min(pdfNumPages, p + 1))}
                            disabled={pdfPage === pdfNumPages}
                            className="disabled:opacity-40 hover:text-blue-400 transition-colors"
                        >
                            <ChevronRight size={18} />
                        </button>
                    </div>
                )}
            </div>
        );
        return (
            <div className="text-center text-white">
                <FileIcon className="w-20 h-20 mx-auto mb-8 text-slate-700" />
                <p className="mb-4 font-black uppercase italic tracking-tighter text-xl">{item.name}</p>
                <p className="text-slate-500 text-xs font-bold uppercase mb-8">No Preview Available</p>
                <a
                    href={getFileUrl(item)}
                    download
                    className="bg-blue-600 p-5 px-10 rounded-2xl font-black uppercase hover:bg-blue-700 transition-all shadow-xl inline-block"
                >
                    Download File
                </a>
            </div>
        );
    };

    return (
        <div className="fixed inset-0 bg-slate-950/95 backdrop-blur-xl z-[300] flex flex-col items-center justify-center p-4 animate-in fade-in duration-300">
            <div className="absolute top-8 right-8 flex gap-4 z-[310]">
                {isText && !textTooLarge && onWrite && (
                    isEditing ? (
                        <button
                            onClick={handleSave}
                            disabled={isSaving}
                            className="text-white p-4 bg-green-600 rounded-2xl shadow-lg hover:bg-green-700 transition-all active:scale-90 disabled:opacity-50"
                            title="Save"
                        >
                            {isSaving ? <Loader2 size={24} className="animate-spin" /> : <Save size={24} />}
                        </button>
                    ) : (
                        <button
                            onClick={() => setIsEditing(true)}
                            className="text-white p-4 bg-slate-800 rounded-2xl shadow-lg hover:bg-slate-700 transition-all active:scale-90"
                            title="Edit"
                        >
                            <Pencil size={24} />
                        </button>
                    )
                )}
                <a
                    href={getFileUrl(item)}
                    download={item.name}
                    className="text-white p-4 bg-slate-800 rounded-2xl shadow-lg hover:bg-slate-700 transition-all active:scale-90"
                    title="Download Original"
                >
                    <Download size={24} />
                </a>
                <button
                    onClick={onClose}
                    className="text-white p-4 bg-red-500 rounded-2xl shadow-lg hover:bg-red-600 transition-all active:scale-90"
                >
                    <X size={24} />
                </button>
            </div>

            <div className="w-full h-full flex items-center justify-center max-w-5xl">
                {renderContent()}
            </div>

            <div className="fixed bottom-8 left-0 right-0 flex justify-center gap-20 pointer-events-none">
                <button
                    onClick={onPrev}
                    className="pointer-events-auto text-white/20 hover:text-white transition-all transform hover:scale-110 active:scale-90"
                >
                    <ChevronLeft className="w-16 h-16" />
                </button>
                <button
                    onClick={onNext}
                    className="pointer-events-auto text-white/20 hover:text-white transition-all transform hover:scale-110 active:scale-90"
                >
                    <ChevronRight className="w-16 h-16" />
                </button>
            </div>
        </div>
    );
}
