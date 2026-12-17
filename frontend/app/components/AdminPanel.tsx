import {
    X, Users, Database, UserMinus, Clock,
    Save, PieChart, Terminal, CheckCircle2,
    AlertCircle, Loader2, ShieldCheck, HardDrive, Trash2, Search, Filter
} from 'lucide-react';
import { UserRecord, LogEntry, StorageBreakdown, SystemStats } from '../types';
import { useState, useEffect, useMemo } from 'react';
import { api } from '../utils/api';

interface Props {
    isOpen: boolean;
    onClose: () => void;
    systemStats: SystemStats | null;
    allUsers: UserRecord[] | null;
    formatFileSize: (bytes: number) => string;
    updateUserInfo: (id: string, isAdmin: boolean, limitGB: number) => void;
    deleteUser: (id: string) => void;
    token: string;
    refreshUsers: () => void;
}

export default function AdminPanel({
    isOpen, onClose, systemStats, allUsers,
    formatFileSize, updateUserInfo, deleteUser, token, refreshUsers
}: Props) {
    const [retentionDays, setRetentionDays] = useState(30);
    const [breakdown, setBreakdown] = useState<StorageBreakdown | null>(null);
    const [logs, setLogs] = useState<LogEntry[]>([]);
    const [activeTab, setActiveTab] = useState<'users' | 'system' | 'logs'>('users');
    const [userToDelete, setUserToDelete] = useState<UserRecord | null>(null);
    const [logSearch, setLogSearch] = useState("");
    const [logFilter, setLogFilter] = useState<'all' | 'error' | 'info'>('all');

    useEffect(() => {
        if (isOpen && token) {
            api.fetchSystemSettings(token).then(data => {
                if (data && data.trashRetentionDays) setRetentionDays(data.trashRetentionDays);
            });
            api.fetchStorageBreakdown(token).then(setBreakdown);
            api.fetchServerLogs(token).then(setLogs);
        }
    }, [isOpen, token]);

    const filteredLogs = useMemo(() => {
        if (!logs) return [];
        return logs.filter(log => {
            const matchesSearch = log.details.toLowerCase().includes(logSearch.toLowerCase()) ||
                log.user.toLowerCase().includes(logSearch.toLowerCase());
            const matchesFilter = logFilter === 'all' ? true : log.level === logFilter;
            return matchesSearch && matchesFilter;
        });
    }, [logs, logSearch, logFilter]);

    const confirmDelete = async () => {
        if (userToDelete) {
            deleteUser(userToDelete.id);
            setUserToDelete(null);
        }
    };

    if (!isOpen) return null;

    const tabs = [
        { id: 'users', label: 'Users' },
        { id: 'system', label: 'Infrastructure' },
        { id: 'logs', label: 'Logs' },
    ] as const;

    return (
        <div className="fixed inset-0 bg-black/80 backdrop-blur-md z-[600] flex items-center justify-center p-4 md:p-6 animate-in fade-in duration-200">

            {/* Confirm Delete Overlay */}
            {userToDelete && (
                <div className="fixed inset-0 bg-black/60 z-[700] flex items-center justify-center p-6 backdrop-blur-sm animate-in fade-in duration-150">
                    <div className="glass-elevated rounded-3xl p-8 w-full max-w-sm text-center shadow-2xl animate-in zoom-in-95">
                        <div className="w-14 h-14 mx-auto mb-5 bg-red-500/15 rounded-2xl flex items-center justify-center">
                            <Trash2 size={26} className="text-red-400" />
                        </div>
                        <h3 className="text-xl font-bold text-white mb-2">Delete User?</h3>
                        <p className="text-slate-500 text-sm mb-2">
                            This will permanently erase
                        </p>
                        <p className="text-red-400 font-semibold text-sm mb-8">{userToDelete.username}</p>
                        <div className="flex gap-3">
                            <button onClick={confirmDelete} className="flex-1 bg-red-600/80 text-white py-3 rounded-2xl font-semibold text-sm hover:bg-red-500/80 transition-all active:scale-[0.98]">Confirm</button>
                            <button onClick={() => setUserToDelete(null)} className="flex-1 glass py-3 rounded-2xl text-slate-300 font-semibold text-sm hover:text-white transition-all">Cancel</button>
                        </div>
                    </div>
                </div>
            )}

            <div className="glass-elevated w-full max-w-6xl max-h-[95vh] md:max-h-[90vh] rounded-3xl shadow-[0_30px_80px_rgba(0,0,0,0.7)] overflow-hidden flex flex-col">
                {/* Header */}
                <div className="p-6 md:p-7 border-b border-white/[0.06] flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
                    <div className="flex items-center gap-4">
                        <div className="p-3 bg-blue-600/80 rounded-2xl text-white shadow-[0_0_20px_rgba(59,130,246,0.3)]">
                            <ShieldCheck size={22} />
                        </div>
                        <div>
                            <h2 className="text-2xl font-bold text-white tracking-tight">Admin Panel</h2>
                            <div className="flex gap-1 mt-2.5">
                                {tabs.map(tab => (
                                    <button
                                        key={tab.id}
                                        onClick={() => setActiveTab(tab.id)}
                                        className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-all ${
                                            activeTab === tab.id
                                                ? 'bg-blue-600/60 text-white'
                                                : 'text-slate-500 hover:text-white'
                                        }`}>
                                        {tab.label}
                                    </button>
                                ))}
                            </div>
                        </div>
                    </div>
                    <button onClick={onClose} className="absolute top-5 right-5 md:static glass p-2.5 rounded-xl text-slate-500 hover:text-white transition-all">
                        <X size={18} />
                    </button>
                </div>

                <div className="flex-1 overflow-y-auto p-5 md:p-8 custom-scrollbar">

                    {/* Users Tab */}
                    {activeTab === 'users' && (
                        <div className="space-y-5 animate-in slide-in-from-bottom-4">
                            <div className="glass rounded-2xl p-5">
                                <div className="flex items-center gap-3 mb-1">
                                    <Users className="text-blue-400" size={18} />
                                    <span className="text-xs font-semibold text-slate-500 uppercase tracking-wide">Total Users</span>
                                </div>
                                <p className="text-3xl font-bold text-white">{allUsers?.length || 0}</p>
                            </div>

                            <div className="space-y-3">
                                {allUsers?.map(u => (
                                    <div key={u.id} className="glass rounded-2xl p-5 md:p-6 flex flex-col md:flex-row md:items-center justify-between gap-5 hover:border-white/[0.12] transition-all">
                                        <div className="flex items-start md:items-center gap-4">
                                            <div className={`w-2.5 h-2.5 mt-1.5 md:mt-0 rounded-full shrink-0 ${u.isApproved ? 'bg-green-400 shadow-[0_0_8px_rgba(74,222,128,0.5)]' : 'bg-amber-400 animate-pulse'}`} />
                                            <div>
                                                <span className="font-semibold text-white text-base block">{u.username}</span>
                                                <div className="flex items-center gap-4 mt-2 flex-wrap">
                                                    <div className="flex flex-col gap-0.5">
                                                        <span className="text-[10px] text-blue-400 font-medium">Used: {formatFileSize(u.usedStorage || 0)}</span>
                                                        <span className="text-[10px] text-red-400 font-medium">Trash: {formatFileSize(u.trashUsed || 0)}</span>
                                                    </div>
                                                    <div className="h-8 w-px bg-white/[0.06]" />
                                                    <div>
                                                        <span className="text-[10px] text-slate-600 block mb-1">Limit (GB)</span>
                                                        <input
                                                            type="number"
                                                            defaultValue={u.storageLimit / 1024 ** 3}
                                                            onBlur={(e) => updateUserInfo(u.id, u.isAdmin, parseFloat(e.target.value))}
                                                            className="w-16 glass-input rounded-xl text-xs font-semibold p-1.5 text-center"
                                                        />
                                                    </div>
                                                </div>
                                            </div>
                                        </div>

                                        <div className="flex flex-wrap items-center gap-2">
                                            <label className="flex items-center gap-2 cursor-pointer glass px-3 py-2 rounded-xl">
                                                <input
                                                    type="checkbox"
                                                    checked={u.isAdmin}
                                                    onChange={(e) => updateUserInfo(u.id, e.target.checked, u.storageLimit / 1024 ** 3)}
                                                    className="accent-blue-500 w-3.5 h-3.5"
                                                />
                                                <span className="text-xs font-semibold text-slate-300">Admin</span>
                                            </label>

                                            {!u.isApproved ? (
                                                <button
                                                    onClick={() => api.approveUser(token, u.id, true).then(refreshUsers)}
                                                    className="bg-blue-600/70 text-white px-4 py-2 rounded-xl font-semibold text-xs hover:bg-blue-500/70 transition-all active:scale-95">
                                                    Approve
                                                </button>
                                            ) : (
                                                <div className="bg-green-500/15 border border-green-500/20 text-green-400 px-3 py-2 rounded-xl text-xs font-semibold flex items-center gap-1.5">
                                                    <CheckCircle2 size={11} /> Approved
                                                </div>
                                            )}

                                            <button onClick={() => setUserToDelete(u)} className="p-2 text-slate-600 hover:text-red-400 transition-all rounded-xl hover:bg-red-500/10">
                                                <UserMinus size={16} />
                                            </button>
                                        </div>
                                    </div>
                                ))}
                            </div>
                        </div>
                    )}

                    {/* Infrastructure Tab */}
                    {activeTab === 'system' && (
                        <div className="space-y-5 animate-in fade-in">
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                <div className="glass rounded-2xl p-6">
                                    <Database className="text-purple-400 mb-3" size={20} />
                                    <p className="text-xs font-semibold text-slate-500 uppercase tracking-wide mb-1">Vault Capacity</p>
                                    <p className="text-3xl font-bold text-white">{systemStats ? formatFileSize((systemStats as any).total) : '—'}</p>
                                </div>
                                <div className="glass rounded-2xl p-6">
                                    <PieChart className="text-green-400 mb-3" size={20} />
                                    <p className="text-xs font-semibold text-slate-500 uppercase tracking-wide mb-1">Global Usage</p>
                                    <p className="text-3xl font-bold text-white">
                                        {systemStats ? Math.round(((systemStats as any).used / (systemStats as any).total) * 100) : 0}%
                                    </p>
                                </div>
                            </div>

                            <div className="glass rounded-2xl p-6">
                                <h3 className="text-base font-semibold text-white mb-5 flex items-center gap-2.5">
                                    <HardDrive className="text-blue-400" size={18} /> Storage Breakdown
                                </h3>
                                {breakdown && (
                                    <div className="space-y-4">
                                        <div className="h-3 w-full bg-white/[0.05] rounded-full overflow-hidden flex gap-0.5 p-0.5">
                                            <div
                                                style={{ width: `${(breakdown.active / (breakdown.active + breakdown.trash || 1)) * 100}%` }}
                                                className="h-full bg-gradient-to-r from-blue-600 to-blue-400 rounded-full"
                                            />
                                            <div
                                                style={{ width: `${(breakdown.trash / (breakdown.active + breakdown.trash || 1)) * 100}%` }}
                                                className="h-full bg-red-500/80 rounded-full"
                                            />
                                        </div>
                                        <div className="flex flex-col sm:flex-row gap-3 sm:gap-8">
                                            <div className="flex items-center gap-2">
                                                <div className="w-2 h-2 bg-blue-400 rounded-full" />
                                                <span className="text-xs text-slate-500">Active: <span className="text-white font-medium">{formatFileSize(breakdown.active)}</span></span>
                                            </div>
                                            <div className="flex items-center gap-2">
                                                <div className="w-2 h-2 bg-red-400 rounded-full" />
                                                <span className="text-xs text-slate-500">Trash: <span className="text-white font-medium">{formatFileSize(breakdown.trash)}</span></span>
                                            </div>
                                        </div>
                                    </div>
                                )}
                            </div>

                            <div className="glass rounded-2xl p-6">
                                <h3 className="text-base font-semibold text-white mb-5 flex items-center gap-2.5">
                                    <Clock className="text-blue-400" size={18} /> Trash Retention Policy
                                </h3>
                                <div className="flex flex-col gap-5">
                                    <input
                                        type="range"
                                        min="1"
                                        max="365"
                                        value={retentionDays}
                                        onChange={(e) => setRetentionDays(parseInt(e.target.value))}
                                        className="w-full h-1.5 bg-white/[0.06] rounded-full appearance-none cursor-pointer accent-blue-500"
                                    />
                                    <div className="flex justify-between items-center">
                                        <span className="text-xs text-slate-600">1 day</span>
                                        <span className="text-blue-400 text-xl font-bold">{retentionDays} days</span>
                                        <span className="text-xs text-slate-600">1 year</span>
                                    </div>
                                    <button
                                        onClick={() => api.updateSystemSettings(token, retentionDays)}
                                        className="w-full sm:w-auto bg-blue-600/70 text-white px-8 py-3 rounded-2xl font-semibold text-sm hover:bg-blue-500/70 transition-all shadow-[0_0_20px_rgba(59,130,246,0.2)]">
                                        Save Policy
                                    </button>
                                </div>
                            </div>
                        </div>
                    )}

                    {/* Logs Tab */}
                    {activeTab === 'logs' && (
                        <div className="space-y-4 animate-in zoom-in-95">
                            <div className="relative">
                                <Search className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-600" size={14} />
                                <input
                                    type="text"
                                    placeholder="Search logs..."
                                    value={logSearch}
                                    onChange={(e) => setLogSearch(e.target.value)}
                                    className="glass-input w-full rounded-2xl py-3 pl-11 pr-4 text-sm"
                                />
                            </div>

                            <div className="glass rounded-2xl overflow-hidden">
                                <div className="h-[440px] overflow-y-auto p-3 space-y-1 font-mono text-[11px] custom-scrollbar">
                                    {filteredLogs.length === 0 && (
                                        <div className="py-16 text-center text-slate-600 text-xs">No logs found</div>
                                    )}
                                    {filteredLogs.map((log, i) => (
                                        <div key={i} className="flex gap-3 p-2 rounded-xl hover:bg-white/[0.03] transition-colors">
                                            <span className="text-slate-700 shrink-0">[{new Date(log.timestamp).toLocaleTimeString()}]</span>
                                            <span className="text-blue-400 font-semibold w-20 truncate shrink-0">{log.user}</span>
                                            <span className={`px-2 py-0.5 rounded-lg text-[9px] font-bold uppercase shrink-0 self-start ${log.level === 'error' ? 'bg-red-500/20 text-red-400' : 'bg-green-500/15 text-green-400'}`}>
                                                {log.action}
                                            </span>
                                            <span className="text-slate-500 truncate">{log.details}</span>
                                        </div>
                                    ))}
                                </div>
                            </div>
                        </div>
                    )}
                </div>
            </div>
        </div>
    );
}
