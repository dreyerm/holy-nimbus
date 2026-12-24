import { FileItem, UserRecord, LogEntry, StorageBreakdown, FolderShare, ActivityEntry, DuplicateGroup } from '../types';

const getHeaders = (token: string) => ({
    'Authorization': token,
    'Content-Type': 'application/json',
});

export const api = {

    login: async (username: string, password: string, totpCode?: string): Promise<{ token: string; isAdmin: boolean; requiresTOTP?: boolean }> => {
        const res = await fetch('/api/login', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ username, password, ...(totpCode ? { totpCode } : {}) }),
        });
        if (res.status === 401 || res.status === 403) throw new Error(await res.json().then(d => d.error).catch(() => 'Invalid credentials'));
        if (!res.ok) throw new Error('Login failed');
        return res.json();
    },

    register: async (username: string, password: string): Promise<{ message: string }> => {
        const res = await fetch('/api/register', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ username, password }),
        });
        if (!res.ok) throw new Error('Registration failed');
        return res.json();
    },

    fetchFiles: async (token: string, path: string, query?: string): Promise<FileItem[]> => {
        const url = query
            ? `/api/search?q=${encodeURIComponent(query)}`
            : `/api/files?path=${encodeURIComponent(path)}`;
        const res = await fetch(url, { headers: getHeaders(token) });

        // ADD THIS CHECK:
        if (res.status === 401) throw new Error("Unauthorized");

        if (!res.ok) throw new Error('Failed to fetch files');
        return res.json();
    },

    deleteUserAccount: async (token: string, id: string) => {
        return fetch(`/api/admin/users/${id}`, {
            method: 'DELETE',
            headers: { 'Authorization': token },
        }).then(res => res.ok);
    },

    emptyTrash: async (token: string) => {
        return fetch('/api/trash/empty', {
            method: 'POST',
            headers: { 'Authorization': token },
        }).then(res => res.ok);
    },

    restoreFile: async (token: string, trashFileName: string) => {
        return fetch('/api/trash/restore', {
            method: 'POST',
            headers: getHeaders(token),
            body: JSON.stringify({ name: trashFileName }),
        }).then(res => res.ok);
    },

    restoreAllTrash: async (token: string) => {
        return fetch('/api/trash/restore-all', {
            method: 'POST',
            headers: { 'Authorization': token },
        }).then(res => res.ok);
    },

    fetchStorageBreakdown: async (token: string): Promise<StorageBreakdown> => {
        const res = await fetch('/api/admin/storage-breakdown', { headers: getHeaders(token) });
        return res.json();
    },

    fetchServerLogs: async (token: string): Promise<LogEntry[]> => {
        const res = await fetch('/api/admin/logs', { headers: getHeaders(token) });
        return res.json();
    },

    fetchSystemSettings: async (token: string) => {
        const res = await fetch('/api/admin/settings', { headers: getHeaders(token) });
        return res.json();
    },

    updateSystemSettings: async (token: string, days: number) => {
        return fetch('/api/admin/settings', {
            method: 'POST',
            headers: getHeaders(token),
            body: JSON.stringify({ trashRetentionDays: days }),
        }).then(res => res.ok);
    },

    uploadFiles: async (token: string, path: string, fileList: FileList | File[]) => {
        const formData = new FormData();
        formData.append('path', path);
        Array.from(fileList).forEach(file => {
            formData.append('files', file);
            formData.append('relativePaths', (file as any).webkitRelativePath || file.name);
        });

        return fetch('/api/upload', {
            method: 'POST',
            headers: { 'Authorization': token },
            body: formData
        });
    },

    mkdir: async (token: string, path: string, name: string) => {
        return fetch('/api/mkdir', {
            method: 'POST',
            headers: getHeaders(token),
            body: JSON.stringify({ path, name })
        }).then(res => res.ok);
    },

    batchRename: async (token: string, path: string, items: string[], prefix: string, suffix: string) => {
        return fetch('/api/batch-rename', {
            method: 'POST',
            headers: getHeaders(token),
            body: JSON.stringify({ path, items, prefix, suffix }),
        }).then(res => res.ok);
    },

    deleteFile: async (token: string, path: string) => {
        return fetch(`/api/delete?path=${encodeURIComponent(path)}`, {
            method: 'DELETE',
            headers: getHeaders(token),
        }).then(res => res.ok);
    },

    renameFile: async (token: string, path: string, oldName: string, newName: string) => {
        return fetch('/api/rename', {
            method: 'POST',
            headers: getHeaders(token),
            body: JSON.stringify({ path, oldName, newName }),
        }).then(res => res.ok);
    },

    createShare: async (token: string, path: string, expirationDays: number, password?: string): Promise<{ shareId: string }> => {
        const res = await fetch('/api/share/create', {
            method: 'POST',
            headers: getHeaders(token),
            body: JSON.stringify({ path, expirationDays, password }),
        });
        return res.json();
    },

    fetchStorageStats: async (token: string) => {
        const res = await fetch('/api/storage-stats', { headers: getHeaders(token) });
        if (res.status === 401) throw new Error("Unauthorized");
        return res.json();
    },

    fetchSystemStats: async (token: string) => {
        const res = await fetch('/api/admin/system-stats', { headers: getHeaders(token) });
        return res.json();
    },

    fetchUsers: async (token: string): Promise<UserRecord[]> => {
        const res = await fetch('/api/admin/users', { headers: getHeaders(token) });
        return res.json();
    },

    updateUser: async (token: string, id: string, isAdmin: boolean, limitBytes: number) => {
        return fetch(`/api/admin/users/${id}`, {
            method: 'PATCH',
            headers: getHeaders(token),
            body: JSON.stringify({ isAdmin, storageLimit: limitBytes }),
        }).then(res => res.ok);
    },

    approveUser: async (token: string, id: string, approved: boolean) => {
        const res = await fetch(`/api/admin/users/${id}/approve`, {
            method: 'PATCH',
            headers: {
                'Authorization': token,
                'Content-Type': 'application/json',
            },
            body: JSON.stringify({ isApproved: approved }),
        });
        return res.ok;
    },

    changePassword: async (token: string, currentPassword: string, newPassword: string): Promise<{ message?: string; error?: string }> => {
        const res = await fetch('/api/change-password', {
            method: 'POST',
            headers: getHeaders(token),
            body: JSON.stringify({ currentPassword, newPassword }),
        });
        return res.json();
    },

    fetchRecentFiles: async (token: string, limit = 20): Promise<FileItem[]> => {
        const res = await fetch(`/api/files/recent?limit=${limit}`, { headers: getHeaders(token) });
        if (!res.ok) return [];
        return res.json();
    },

    writeFile: async (token: string, path: string, content: string): Promise<boolean> => {
        const res = await fetch('/api/files/write', {
            method: 'POST',
            headers: getHeaders(token),
            body: JSON.stringify({ path, content }),
        });
        return res.ok;
    },

    zipDownloadUrl: (token: string, paths: string[]): string => {
        return `/api/download/zip?paths=${encodeURIComponent(JSON.stringify(paths))}&token=${token}`;
    },

    totpStatus: async (token: string): Promise<{ enabled: boolean }> => {
        const res = await fetch('/api/totp/status', { headers: getHeaders(token) });
        return res.json();
    },

    totpSetup: async (token: string): Promise<{ uri: string; secret: string }> => {
        const res = await fetch('/api/totp/setup', { method: 'POST', headers: getHeaders(token) });
        return res.json();
    },

    totpVerify: async (token: string, code: string): Promise<{ message?: string; error?: string }> => {
        const res = await fetch('/api/totp/verify', {
            method: 'POST',
            headers: getHeaders(token),
            body: JSON.stringify({ code }),
        });
        return res.json();
    },

    totpDisable: async (token: string, code: string): Promise<{ message?: string; error?: string }> => {
        const res = await fetch('/api/totp/disable', {
            method: 'POST',
            headers: getHeaders(token),
            body: JSON.stringify({ code }),
        });
        return res.json();
    },

    listTokens: async (token: string): Promise<{ id: string; name: string; createdAt: number; lastUsed: number; expiresAt: number }[]> => {
        const res = await fetch('/api/tokens', { headers: getHeaders(token) });
        return res.json();
    },

    createToken: async (token: string, name: string, expiryDays: number): Promise<{ id: string; name: string; token: string; createdAt: number; expiresAt: number }> => {
        const res = await fetch('/api/tokens', {
            method: 'POST',
            headers: getHeaders(token),
            body: JSON.stringify({ name, expiryDays }),
        });
        if (!res.ok) throw new Error('Failed to create token');
        return res.json();
    },

    deleteToken: async (token: string, id: string): Promise<boolean> => {
        const res = await fetch(`/api/tokens/${id}`, { method: 'DELETE', headers: getHeaders(token) });
        return res.ok;
    },

    listUploadLinks: async (token: string): Promise<{ id: string; label: string; destPath: string; expiresAt: number; hasPassword: boolean; maxFileMB: number; createdAt: number }[]> => {
        const res = await fetch('/api/upload-links', { headers: getHeaders(token) });
        return res.json();
    },

    createUploadLink: async (token: string, destPath: string, label: string, expiryDays: number, password?: string, maxFileMB?: number) => {
        const res = await fetch('/api/upload-links', {
            method: 'POST',
            headers: getHeaders(token),
            body: JSON.stringify({ destPath, label, expiryDays, password: password || '', maxFileMB: maxFileMB || 0 }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Failed to create upload link');
        return data;
    },

    deleteUploadLink: async (token: string, id: string): Promise<boolean> => {
        const res = await fetch(`/api/upload-links/${id}`, { method: 'DELETE', headers: getHeaders(token) });
        return res.ok;
    },

    extendUploadLink: async (token: string, id: string, addDays: number): Promise<{ expiresAt: number }> => {
        const res = await fetch(`/api/upload-links/${id}`, {
            method: 'PATCH',
            headers: getHeaders(token),
            body: JSON.stringify({ addDays }),
        });
        return res.json();
    },

    getUploadStatus: async (token: string, uploadId: string): Promise<{ uploadId: string; filename: string; size: number; currentOffset: number } | null> => {
        const res = await fetch(`/api/upload/${uploadId}`, { headers: getHeaders(token) });
        if (!res.ok) return null;
        return res.json();
    },

    listFolderShares: async (token: string): Promise<FolderShare[]> => {
        const res = await fetch('/api/folder-shares', { headers: getHeaders(token) });
        if (!res.ok) return [];
        return res.json();
    },

    createFolderShare: async (token: string, path: string, sharedWithUsername: string, permission: 'read' | 'write'): Promise<{ id: string }> => {
        const res = await fetch('/api/folder-shares', {
            method: 'POST',
            headers: getHeaders(token),
            body: JSON.stringify({ path, sharedWithUsername, permission }),
        });
        if (!res.ok) throw new Error(await res.json().then(d => d.error).catch(() => 'Failed to create share'));
        return res.json();
    },

    deleteFolderShare: async (token: string, id: string): Promise<boolean> => {
        const res = await fetch(`/api/folder-shares/${id}`, { method: 'DELETE', headers: getHeaders(token) });
        return res.ok;
    },

    listUsers: async (token: string): Promise<{ id: string; username: string }[]> => {
        const res = await fetch('/api/users/list', { headers: getHeaders(token) });
        if (!res.ok) return [];
        return res.json();
    },

    addTag: async (token: string, path: string, tag: string): Promise<boolean> => {
        const res = await fetch('/api/tags', {
            method: 'POST',
            headers: getHeaders(token),
            body: JSON.stringify({ path, tag }),
        });
        return res.ok;
    },

    removeTag: async (token: string, path: string, tag: string): Promise<boolean> => {
        const res = await fetch('/api/tags', {
            method: 'DELETE',
            headers: getHeaders(token),
            body: JSON.stringify({ path, tag }),
        });
        return res.ok;
    },

    listAllTags: async (token: string): Promise<string[]> => {
        const res = await fetch('/api/tags/all', { headers: getHeaders(token) });
        if (!res.ok) return [];
        return res.json();
    },

    fetchTaggedFiles: async (token: string, tag: string): Promise<FileItem[]> => {
        const res = await fetch(`/api/files/tagged?tag=${encodeURIComponent(tag)}`, { headers: getHeaders(token) });
        if (!res.ok) return [];
        return res.json();
    },

    fetchActivity: async (token: string, limit = 50): Promise<ActivityEntry[]> => {
        const res = await fetch(`/api/activity?limit=${limit}`, { headers: getHeaders(token) });
        if (!res.ok) return [];
        return res.json();
    },

    listShares: async (token: string): Promise<{ id: string; filePath: string; expiresAt: number; createdAt: number; hasPassword: boolean; accessCount: number; lastAccessedAt: number }[]> => {
        const res = await fetch('/api/shares', { headers: getHeaders(token) });
        if (!res.ok) return [];
        return res.json();
    },

    extendShare: async (token: string, id: string, addDays: number): Promise<{ expiresAt: number }> => {
        const res = await fetch(`/api/shares/${id}`, {
            method: 'PATCH',
            headers: getHeaders(token),
            body: JSON.stringify({ addDays }),
        });
        if (!res.ok) throw new Error('Failed to extend share');
        return res.json();
    },

    deleteShare: async (token: string, id: string): Promise<boolean> => {
        const res = await fetch(`/api/shares/${id}`, { method: 'DELETE', headers: getHeaders(token) });
        return res.ok;
    },

    getMe: async (token: string): Promise<{ username: string; hasAvatar: boolean }> => {
        const res = await fetch('/api/me', { headers: getHeaders(token) });
        if (!res.ok) return { username: '', hasAvatar: false };
        return res.json();
    },

    fetchAvatarBlob: async (token: string): Promise<string | null> => {
        const res = await fetch('/api/profile/avatar', { headers: { 'Authorization': token } });
        if (!res.ok) return null;
        const blob = await res.blob();
        return URL.createObjectURL(blob);
    },

    uploadAvatar: async (token: string, file: File): Promise<boolean> => {
        const fd = new FormData();
        fd.append('avatar', file);
        const res = await fetch('/api/profile/avatar', {
            method: 'POST',
            headers: { 'Authorization': token },
            body: fd,
        });
        return res.ok;
    },

    changeUsername: async (token: string, username: string): Promise<{ ok?: boolean; username?: string; error?: string }> => {
        const res = await fetch('/api/profile/username', {
            method: 'POST',
            headers: getHeaders(token),
            body: JSON.stringify({ username }),
        });
        return res.json();
    },

    findDuplicates: async (token: string): Promise<DuplicateGroup[]> => {
        const res = await fetch('/api/duplicates', { headers: getHeaders(token) });
        if (!res.ok) return [];
        return res.json();
    },
};