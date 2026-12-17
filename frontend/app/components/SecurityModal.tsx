"use client";

import { useState, useEffect } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { Shield, ShieldCheck, ShieldOff, X, Copy, CheckCircle2, AlertCircle, Key, Plus, Trash2, KeyRound, Terminal, ChevronDown } from 'lucide-react';
import { api } from '../utils/api';

interface Props {
    token: string;
    onClose: () => void;
}

interface APIToken {
    id: string;
    name: string;
    createdAt: number;
    lastUsed: number;
    expiresAt: number;
}

export default function SecurityModal({ token, onClose }: Props) {
    const [activeTab, setActiveTab] = useState<'2fa' | 'tokens' | 'password'>('2fa');

    // 2FA state
    const [totpEnabled, setTotpEnabled] = useState(false);
    const [loading, setLoading] = useState(true);
    const [step, setStep] = useState<'status' | 'setup' | 'disable'>('status');
    const [setupData, setSetupData] = useState<{ uri: string; secret: string } | null>(null);
    const [code, setCode] = useState('');
    const [msg, setMsg] = useState<{ text: string; type: 'error' | 'success' } | null>(null);
    const [copied, setCopied] = useState(false);
    const [working, setWorking] = useState(false);

    // Token state
    const [tokens, setTokens] = useState<APIToken[]>([]);
    const [tokensLoading, setTokensLoading] = useState(false);
    const [newToken, setNewToken] = useState<{ name: string; expiryDays: number }>({ name: '', expiryDays: 0 });
    const [createdToken, setCreatedToken] = useState<string | null>(null);
    const [tokenCopied, setTokenCopied] = useState(false);
    const [tokenMsg, setTokenMsg] = useState<{ text: string; type: 'error' | 'success' } | null>(null);
    const [creatingToken, setCreatingToken] = useState(false);
    const [showUsage, setShowUsage] = useState(false);

    // Password state
    const [cpCurrent, setCpCurrent] = useState('');
    const [cpNew, setCpNew] = useState('');
    const [cpConfirm, setCpConfirm] = useState('');
    const [cpMsg, setCpMsg] = useState<{ text: string; type: 'error' | 'success' } | null>(null);
    const [cpWorking, setCpWorking] = useState(false);

    useEffect(() => {
        api.totpStatus(token).then(data => {
            setTotpEnabled(data.enabled);
            setLoading(false);
        });
    }, [token]);

    useEffect(() => {
        if (activeTab === 'tokens' && tokens.length === 0) {
            setTokensLoading(true);
            api.listTokens(token).then(data => {
                setTokens(data);
                setTokensLoading(false);
            }).catch(() => setTokensLoading(false));
        }
    }, [activeTab, token]);

    const startSetup = async () => {
        setWorking(true);
        try {
            const data = await api.totpSetup(token);
            setSetupData(data);
            setStep('setup');
            setCode('');
            setMsg(null);
        } finally {
            setWorking(false);
        }
    };

    const verifySetup = async () => {
        if (code.length !== 6) return;
        setWorking(true);
        try {
            const res = await api.totpVerify(token, code);
            if (res.error) {
                setMsg({ text: res.error, type: 'error' });
            } else {
                setTotpEnabled(true);
                setStep('status');
                setMsg(null);
            }
        } finally {
            setWorking(false);
        }
    };

    const disableTOTP = async () => {
        if (code.length !== 6) return;
        setWorking(true);
        try {
            const res = await api.totpDisable(token, code);
            if (res.error) {
                setMsg({ text: res.error, type: 'error' });
            } else {
                setTotpEnabled(false);
                setStep('status');
                setCode('');
                setMsg(null);
            }
        } finally {
            setWorking(false);
        }
    };

    const copySecret = () => {
        navigator.clipboard.writeText(setupData?.secret || '');
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
    };

    const handleCreateToken = async () => {
        if (!newToken.name.trim()) return;
        setCreatingToken(true);
        setTokenMsg(null);
        try {
            const result = await api.createToken(token, newToken.name.trim(), newToken.expiryDays);
            setCreatedToken(result.token);
            setTokens(prev => [{ id: result.id, name: result.name, createdAt: result.createdAt, lastUsed: 0, expiresAt: result.expiresAt }, ...prev]);
            setNewToken({ name: '', expiryDays: 0 });
        } catch (e: any) {
            setTokenMsg({ text: e.message || 'Failed to create token', type: 'error' });
        } finally {
            setCreatingToken(false);
        }
    };

    const handleDeleteToken = async (id: string) => {
        await api.deleteToken(token, id);
        setTokens(prev => prev.filter(t => t.id !== id));
    };

    const copyToken = () => {
        if (createdToken) {
            navigator.clipboard.writeText(createdToken);
            setTokenCopied(true);
            setTimeout(() => setTokenCopied(false), 2000);
        }
    };

    const formatDate = (ts: number) => ts ? new Date(ts * 1000).toLocaleDateString() : '—';

    const handleChangePassword = async () => {
        if (cpNew !== cpConfirm) { setCpMsg({ text: "Passwords don't match", type: 'error' }); return; }
        if (!cpNew) { setCpMsg({ text: "New password is required", type: 'error' }); return; }
        setCpWorking(true);
        setCpMsg(null);
        try {
            const res = await api.changePassword(token, cpCurrent, cpNew);
            if (res.error) {
                setCpMsg({ text: res.error, type: 'error' });
            } else {
                setCpMsg({ text: "Password changed successfully", type: 'success' });
                setTimeout(() => {
                    setCpCurrent(''); setCpNew(''); setCpConfirm(''); setCpMsg(null);
                    setActiveTab('2fa');
                }, 1500);
            }
        } finally {
            setCpWorking(false);
        }
    };

    return (
        <div className="fixed inset-0 bg-black/70 z-[500] flex items-center justify-center p-6 backdrop-blur-md animate-in fade-in duration-200">
            <div className="glass-elevated rounded-3xl p-8 w-full max-w-md shadow-2xl animate-in zoom-in-95">
                <div className="flex justify-between items-center mb-5">
                    <h3 className="text-xl font-bold text-white">Security</h3>
                    <button onClick={onClose} className="text-slate-500 hover:text-white transition-colors">
                        <X size={18} />
                    </button>
                </div>

                {/* Tab bar */}
                <div className="flex gap-1 glass rounded-xl p-1 mb-6">
                    {(['2fa', 'tokens', 'password'] as const).map(tab => (
                        <button
                            key={tab}
                            onClick={() => setActiveTab(tab)}
                            className={`flex-1 py-2 rounded-lg text-xs font-semibold transition-all ${activeTab === tab ? 'bg-white/10 text-white' : 'text-slate-500 hover:text-slate-300'}`}>
                            {tab === '2fa' ? '2FA' : tab === 'tokens' ? 'API Tokens' : 'Password'}
                        </button>
                    ))}
                </div>

                {activeTab === '2fa' ? (
                    loading ? (
                        <div className="text-center text-slate-500 py-8 text-sm">Loading...</div>
                    ) : step === 'status' ? (
                        <div>
                            <div className={`flex items-center gap-4 p-4 rounded-2xl mb-6 ${totpEnabled ? 'bg-green-500/10 border border-green-500/20' : 'bg-slate-800/50 border border-white/[0.06]'}`}>
                                {totpEnabled
                                    ? <ShieldCheck size={24} className="text-green-400 shrink-0" />
                                    : <Shield size={24} className="text-slate-500 shrink-0" />
                                }
                                <div>
                                    <p className="font-semibold text-white text-sm">Authenticator App (2FA)</p>
                                    <p className={`text-xs mt-0.5 ${totpEnabled ? 'text-green-400' : 'text-slate-500'}`}>
                                        {totpEnabled ? '2FA is active — your account is protected' : '2FA is off — enable for extra security'}
                                    </p>
                                </div>
                            </div>
                            <button
                                onClick={totpEnabled ? () => { setStep('disable'); setCode(''); setMsg(null); } : startSetup}
                                disabled={working}
                                className={`w-full py-3 rounded-2xl font-semibold text-sm transition-all disabled:opacity-50 ${
                                    totpEnabled
                                        ? 'glass text-red-400 hover:text-red-300 border-red-500/20 hover:bg-red-500/10'
                                        : 'bg-blue-600/80 text-white hover:bg-blue-500/80 shadow-[0_0_20px_rgba(59,130,246,0.25)]'
                                }`}>
                                {totpEnabled ? 'Disable 2FA' : 'Enable 2FA'}
                            </button>
                        </div>
                    ) : step === 'setup' ? (
                        <div className="space-y-4">
                            <p className="text-slate-400 text-sm">Scan with Google Authenticator or any TOTP app:</p>
                            {setupData && (
                                <div className="flex justify-center bg-white p-4 rounded-2xl">
                                    <QRCodeSVG value={setupData.uri} size={176} />
                                </div>
                            )}
                            <div className="glass rounded-2xl p-3 flex items-center gap-2">
                                <code className="text-xs text-slate-400 font-mono break-all flex-1 select-all">{setupData?.secret}</code>
                                <button onClick={copySecret} className="text-slate-500 hover:text-blue-400 transition-colors shrink-0" title="Copy secret">
                                    {copied ? <CheckCircle2 size={15} className="text-green-400" /> : <Copy size={15} />}
                                </button>
                            </div>
                            <p className="text-slate-600 text-xs text-center">Or enter the key manually in your app</p>
                            {msg && (
                                <div className={`px-4 py-3 rounded-2xl text-sm font-medium flex items-center gap-2 ${msg.type === 'error' ? 'bg-red-500/15 border border-red-500/25 text-red-300' : 'bg-green-500/15 border border-green-500/25 text-green-300'}`}>
                                    {msg.type === 'error' ? <AlertCircle size={14} /> : <CheckCircle2 size={14} />}
                                    {msg.text}
                                </div>
                            )}
                            <input
                                type="text"
                                placeholder="Enter 6-digit code to confirm"
                                inputMode="numeric"
                                maxLength={6}
                                autoFocus
                                className="glass-input w-full rounded-2xl px-5 py-4 text-sm font-medium text-center tracking-[0.3em]"
                                value={code}
                                onChange={e => setCode(e.target.value.replace(/\D/g, ''))}
                                onKeyDown={e => e.key === 'Enter' && verifySetup()}
                            />
                            <div className="flex gap-3">
                                <button onClick={verifySetup} disabled={working || code.length !== 6}
                                    className="flex-1 bg-blue-600/80 text-white py-3 rounded-2xl font-semibold text-sm hover:bg-blue-500/80 transition-all shadow-[0_0_20px_rgba(59,130,246,0.25)] disabled:opacity-50">
                                    Verify & Enable
                                </button>
                                <button onClick={() => { setStep('status'); setMsg(null); }}
                                    className="flex-1 glass py-3 rounded-2xl text-slate-300 font-semibold text-sm hover:text-white transition-all">
                                    Cancel
                                </button>
                            </div>
                        </div>
                    ) : (
                        <div className="space-y-4">
                            <div className="text-center mb-2">
                                <div className="w-14 h-14 mx-auto mb-4 bg-red-500/15 rounded-2xl flex items-center justify-center">
                                    <ShieldOff size={24} className="text-red-400" />
                                </div>
                                <p className="text-slate-400 text-sm">Enter your authenticator code to disable 2FA:</p>
                            </div>
                            {msg && (
                                <div className={`px-4 py-3 rounded-2xl text-sm font-medium flex items-center gap-2 ${msg.type === 'error' ? 'bg-red-500/15 border border-red-500/25 text-red-300' : 'bg-green-500/15 border border-green-500/25 text-green-300'}`}>
                                    {msg.type === 'error' ? <AlertCircle size={14} /> : <CheckCircle2 size={14} />}
                                    {msg.text}
                                </div>
                            )}
                            <input
                                type="text"
                                placeholder="6-digit code"
                                inputMode="numeric"
                                maxLength={6}
                                autoFocus
                                className="glass-input w-full rounded-2xl px-5 py-4 text-sm font-medium text-center tracking-[0.3em]"
                                value={code}
                                onChange={e => setCode(e.target.value.replace(/\D/g, ''))}
                                onKeyDown={e => e.key === 'Enter' && disableTOTP()}
                            />
                            <div className="flex gap-3">
                                <button onClick={disableTOTP} disabled={working || code.length !== 6}
                                    className="flex-1 bg-red-600/80 text-white py-3 rounded-2xl font-semibold text-sm hover:bg-red-500/80 transition-all disabled:opacity-50">
                                    Disable 2FA
                                </button>
                                <button onClick={() => { setStep('status'); setMsg(null); }}
                                    className="flex-1 glass py-3 rounded-2xl text-slate-300 font-semibold text-sm hover:text-white transition-all">
                                    Cancel
                                </button>
                            </div>
                        </div>
                    )
                ) : activeTab === 'tokens' ? (
                    <div className="space-y-4">
                        {createdToken && (
                            <div className="bg-amber-500/10 border border-amber-500/25 rounded-2xl p-4 space-y-2">
                                <p className="text-amber-300 text-xs font-semibold">Copy this token — it won't be shown again</p>
                                <div className="flex items-center gap-2">
                                    <code className="text-xs text-slate-300 font-mono break-all flex-1">{createdToken}</code>
                                    <button onClick={copyToken} className="text-slate-500 hover:text-blue-400 shrink-0">
                                        {tokenCopied ? <CheckCircle2 size={14} className="text-green-400" /> : <Copy size={14} />}
                                    </button>
                                </div>
                                <button onClick={() => setCreatedToken(null)} className="text-xs text-slate-600 hover:text-slate-400">Dismiss</button>
                            </div>
                        )}

                        {/* Create form */}
                        <div className="glass rounded-2xl p-3 space-y-2">
                            <div className="flex gap-2">
                                <input
                                    placeholder="Token name"
                                    className="glass-input flex-1 rounded-xl px-3 py-2 text-sm"
                                    value={newToken.name}
                                    onChange={e => setNewToken(p => ({ ...p, name: e.target.value }))}
                                    onKeyDown={e => e.key === 'Enter' && handleCreateToken()}
                                />
                                <select
                                    className="glass-input rounded-xl px-3 py-2 text-sm bg-transparent"
                                    value={newToken.expiryDays}
                                    onChange={e => setNewToken(p => ({ ...p, expiryDays: parseInt(e.target.value) }))}>
                                    <option value={0}>No expiry</option>
                                    <option value={30}>30 days</option>
                                    <option value={90}>90 days</option>
                                    <option value={365}>1 year</option>
                                </select>
                            </div>
                            {tokenMsg && (
                                <div className={`text-xs flex items-center gap-1 ${tokenMsg.type === 'error' ? 'text-red-400' : 'text-green-400'}`}>
                                    <AlertCircle size={11} />{tokenMsg.text}
                                </div>
                            )}
                            <button
                                onClick={handleCreateToken}
                                disabled={creatingToken || !newToken.name.trim()}
                                className="w-full bg-blue-600/80 text-white py-2 rounded-xl font-semibold text-xs hover:bg-blue-500/80 transition-all disabled:opacity-50 flex items-center justify-center gap-1.5">
                                <Plus size={12} />
                                {creatingToken ? 'Creating...' : 'Create Token'}
                            </button>
                        </div>

                        {/* Token list */}
                        <div className="space-y-1.5 max-h-40 overflow-y-auto">
                            {tokensLoading ? (
                                <div className="text-center text-slate-500 py-4 text-sm">Loading...</div>
                            ) : tokens.length === 0 ? (
                                <div className="text-center text-slate-600 py-6 text-sm flex flex-col items-center gap-2">
                                    <Key size={20} className="text-slate-700" />
                                    No tokens yet
                                </div>
                            ) : tokens.map(t => (
                                <div key={t.id} className="glass rounded-xl px-3 py-2 flex items-center gap-2">
                                    <Key size={12} className="text-slate-500 shrink-0" />
                                    <div className="flex-1 min-w-0">
                                        <p className="text-sm text-white font-medium truncate">{t.name}</p>
                                        <p className="text-xs text-slate-500">
                                            Created {formatDate(t.createdAt)}
                                            {t.lastUsed ? ` · Used ${formatDate(t.lastUsed)}` : ''}
                                            {t.expiresAt ? ` · Expires ${formatDate(t.expiresAt)}` : ''}
                                        </p>
                                    </div>
                                    <button
                                        onClick={() => handleDeleteToken(t.id)}
                                        className="text-slate-600 hover:text-red-400 transition-colors shrink-0">
                                        <Trash2 size={13} />
                                    </button>
                                </div>
                            ))}
                        </div>

                        {/* Usage examples */}
                        <div className="border-t border-white/[0.06] pt-3">
                            <button
                                onClick={() => setShowUsage(p => !p)}
                                className="w-full flex items-center justify-between text-xs text-slate-500 hover:text-slate-300 transition-colors py-1">
                                <span className="flex items-center gap-1.5"><Terminal size={11} />Usage examples</span>
                                <ChevronDown size={12} className={`transition-transform duration-200 ${showUsage ? 'rotate-180' : ''}`} />
                            </button>
                            {showUsage && (
                                <div className="mt-3 space-y-3">
                                    <div>
                                        <p className="text-xs text-slate-500 mb-1.5 font-semibold uppercase tracking-wide">cURL</p>
                                        <pre className="glass rounded-xl p-3 text-xs font-mono text-slate-300 overflow-x-auto leading-relaxed whitespace-pre">{`# List files
curl -H "Authorization: hc_..." \\
  ${typeof window !== 'undefined' ? window.location.origin : 'https://your-server'}/api/files?path=/

# Upload a file
curl -H "Authorization: hc_..." \\
  -F "files=@photo.jpg" -F "path=/" \\
  ${typeof window !== 'undefined' ? window.location.origin : 'https://your-server'}/api/upload

# Download a file
curl -H "Authorization: hc_..." \\
  "${typeof window !== 'undefined' ? window.location.origin : 'https://your-server'}/api/download?path=/photo.jpg" \\
  -o photo.jpg`}</pre>
                                    </div>
                                    <div>
                                        <p className="text-xs text-slate-500 mb-1.5 font-semibold uppercase tracking-wide">WebDAV — mount as network drive</p>
                                        <pre className="glass rounded-xl p-3 text-xs font-mono text-slate-300 overflow-x-auto leading-relaxed whitespace-pre">{`URL:      ${typeof window !== 'undefined' ? window.location.origin : 'https://your-server'}/webdav/
Username: (your username)
Password: hc_... (your API token)`}</pre>
                                        <p className="text-xs text-slate-600 mt-2">Compatible with macOS Finder, Windows Explorer, Cyberduck, rclone, and any WebDAV client.</p>
                                    </div>
                                </div>
                            )}
                        </div>
                    </div>
                ) : (
                    <div className="space-y-4">
                        <div className="flex items-center gap-3 p-4 glass rounded-2xl mb-2">
                            <KeyRound size={20} className="text-slate-400 shrink-0" />
                            <p className="text-sm text-slate-400">Update your account password</p>
                        </div>
                        {cpMsg && (
                            <div className={`px-4 py-3 rounded-2xl text-sm font-medium flex items-center gap-2 ${cpMsg.type === 'error' ? 'bg-red-500/15 border border-red-500/25 text-red-300' : 'bg-green-500/15 border border-green-500/25 text-green-300'}`}>
                                {cpMsg.type === 'error' ? <AlertCircle size={14} /> : <CheckCircle2 size={14} />}
                                {cpMsg.text}
                            </div>
                        )}
                        <div className="space-y-2">
                            <input
                                type="password"
                                placeholder="Current password"
                                className="glass-input w-full rounded-2xl px-5 py-3.5 text-sm"
                                value={cpCurrent}
                                onChange={e => setCpCurrent(e.target.value)}
                            />
                            <input
                                type="password"
                                placeholder="New password"
                                className="glass-input w-full rounded-2xl px-5 py-3.5 text-sm"
                                value={cpNew}
                                onChange={e => setCpNew(e.target.value)}
                            />
                            <input
                                type="password"
                                placeholder="Confirm new password"
                                className="glass-input w-full rounded-2xl px-5 py-3.5 text-sm"
                                value={cpConfirm}
                                onChange={e => setCpConfirm(e.target.value)}
                                onKeyDown={e => e.key === 'Enter' && handleChangePassword()}
                            />
                        </div>
                        <button
                            onClick={handleChangePassword}
                            disabled={cpWorking || !cpCurrent || !cpNew}
                            className="w-full bg-blue-600/80 text-white py-3 rounded-2xl font-semibold text-sm hover:bg-blue-500/80 transition-all shadow-[0_0_20px_rgba(59,130,246,0.25)] disabled:opacity-50">
                            {cpWorking ? 'Updating...' : 'Update Password'}
                        </button>
                    </div>
                )}
            </div>
        </div>
    );
}
