"use client";

import { useState } from 'react';
import { Copy, Check, Eye, EyeOff } from 'lucide-react';

interface Props {
    isOpen: boolean;
    onClose: () => void;
    onGenerate: (days: number, password?: string) => void;
    shareDays: number;
    setShareDays: (days: number) => void;
    generatedLink?: string;
    isDemoMode?: boolean;
}

export default function ShareModal({ isOpen, onClose, onGenerate, shareDays, setShareDays, generatedLink, isDemoMode }: Props) {
    const [sharePassword, setSharePassword] = useState("");
    const [copied, setCopied] = useState(false);
    const [showPw, setShowPw] = useState(false);

    if (!isOpen) return null;

    const handleGenerate = () => {
        onGenerate(shareDays, sharePassword || undefined);
        setSharePassword("");
    };

    const handleCopy = () => {
        if (!generatedLink) return;
        navigator.clipboard.writeText(generatedLink).catch(() => {
            const el = document.createElement('textarea');
            el.value = generatedLink;
            document.body.appendChild(el);
            el.select();
            document.execCommand('copy');
            document.body.removeChild(el);
        });
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
    };

    const handleClose = () => {
        setCopied(false);
        onClose();
    };

    if (isDemoMode) {
        return (
            <div className="fixed inset-0 bg-black/70 z-[500] flex items-center justify-center p-6 backdrop-blur-md animate-in fade-in duration-200">
                <div className="glass-elevated rounded-3xl p-8 w-full max-w-sm shadow-2xl animate-in zoom-in-95">
                    <h3 className="text-xl font-bold text-white mb-1.5">Sharing Disabled</h3>
                    <p className="text-slate-500 text-sm mb-6">Sharing is not available on the demo instance. Purchase Holy Nimbus to unlock sharing on your own instance.</p>
                    <button onClick={onClose} className="w-full glass py-3 rounded-2xl text-slate-300 font-semibold text-sm hover:text-white transition-all active:scale-[0.98]">
                        Close
                    </button>
                </div>
            </div>
        );
    }

    if (generatedLink) {
        return (
            <div className="fixed inset-0 bg-black/70 z-[500] flex items-center justify-center p-6 backdrop-blur-md animate-in fade-in duration-200">
                <div className="glass-elevated rounded-3xl p-8 w-full max-w-sm shadow-2xl animate-in zoom-in-95">
                    <h3 className="text-xl font-bold text-white mb-1.5">Link Ready</h3>
                    <p className="text-slate-500 text-sm mb-6">Copy and share this link</p>

                    <div className="flex items-center gap-2 glass rounded-2xl px-4 py-3 mb-6">
                        <span className="flex-1 text-xs text-slate-300 font-mono truncate select-all">{generatedLink}</span>
                        <button
                            onClick={handleCopy}
                            className={`shrink-0 p-1.5 rounded-xl transition-all ${copied ? 'text-green-400' : 'text-slate-400 hover:text-white'}`}
                            title="Copy link"
                        >
                            {copied ? <Check size={16} /> : <Copy size={16} />}
                        </button>
                    </div>

                    <div className="flex gap-3">
                        <button
                            onClick={handleCopy}
                            className="flex-1 bg-blue-600/80 text-white py-3 rounded-2xl font-semibold text-sm hover:bg-blue-500/80 transition-all shadow-[0_0_20px_rgba(59,130,246,0.25)] active:scale-[0.98] flex items-center justify-center gap-2">
                            {copied ? <><Check size={15} /> Copied!</> : <><Copy size={15} /> Copy Link</>}
                        </button>
                        <button
                            onClick={handleClose}
                            className="flex-1 glass py-3 rounded-2xl text-slate-300 font-semibold text-sm hover:text-white transition-all active:scale-[0.98]">
                            Done
                        </button>
                    </div>
                </div>
            </div>
        );
    }

    return (
        <div className="fixed inset-0 bg-black/70 z-[500] flex items-center justify-center p-6 backdrop-blur-md animate-in fade-in duration-200">
            <div className="glass-elevated rounded-3xl p-8 w-full max-w-sm shadow-2xl animate-in zoom-in-95">
                <h3 className="text-xl font-bold text-white mb-1.5">Share</h3>
                <p className="text-slate-500 text-sm mb-6">Set link expiry and optional password</p>

                <div className="space-y-4 mb-6">
                    <div>
                        <label className="text-xs font-semibold text-slate-500 block mb-2">Duration</label>
                        <select
                            className="glass-input w-full rounded-2xl px-4 py-3.5 text-sm font-medium cursor-pointer"
                            value={shareDays}
                            onChange={(e) => setShareDays(parseInt(e.target.value))}
                        >
                            <option value={1}>24 Hours</option>
                            <option value={7}>7 Days</option>
                            <option value={30}>30 Days</option>
                            <option value={0}>Never Expire</option>
                        </select>
                    </div>
                    <div>
                        <label className="text-xs font-semibold text-slate-500 block mb-2">Password (optional)</label>
                        <div className="relative">
                            <input
                                type={showPw ? 'text' : 'password'}
                                placeholder="Leave blank for no password"
                                className="glass-input w-full rounded-2xl px-4 py-3.5 pr-11 text-sm font-medium"
                                value={sharePassword}
                                onChange={(e) => setSharePassword(e.target.value)}
                            />
                            <button
                                type="button"
                                onClick={() => setShowPw(v => !v)}
                                className="absolute right-3.5 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-300 transition-colors"
                                tabIndex={-1}
                            >
                                {showPw ? <EyeOff size={16} /> : <Eye size={16} />}
                            </button>
                        </div>
                    </div>
                </div>

                <div className="flex gap-3">
                    <button
                        onClick={handleGenerate}
                        className="flex-1 bg-blue-600/80 text-white py-3 rounded-2xl font-semibold text-sm hover:bg-blue-500/80 transition-all shadow-[0_0_20px_rgba(59,130,246,0.25)] active:scale-[0.98]">
                        Generate Link
                    </button>
                    <button
                        onClick={handleClose}
                        className="flex-1 glass py-3 rounded-2xl text-slate-300 font-semibold text-sm hover:text-white transition-all active:scale-[0.98]">
                        Cancel
                    </button>
                </div>
            </div>
        </div>
    );
}
