export interface FileItem {
    name: string;
    isDir: boolean;
    size: number;
    modTime: number;
    path?: string;
    snippet?: string;
    tags?: string[];
    isShared?: boolean;
    shareId?: string;
    sharedOwner?: string;
    sharedPermission?: 'read' | 'write';
}

export interface FolderShare {
    id: string;
    ownerId: string;
    ownerPath: string;
    sharedWithId: string;
    permission: 'read' | 'write';
    createdAt: number;
    ownerName?: string;
    sharedWithName?: string;
}

export interface ActivityEntry {
    action: string;
    path: string;
    details: string;
    createdAt: number;
}

export interface UserRecord {
    id: string;
    username: string;
    isAdmin: boolean;
    isApproved: boolean;
    storageLimit: number;
    usedStorage: number;
    trashUsed: number;
}

export interface StorageStats {
    used: number;
    capacity: number;
    isLow: boolean;
}

export interface LogEntry {
    timestamp: string;
    user: string;
    action: string;
    level: 'info' | 'error';
    details: string;
}

export interface StorageBreakdown {
    active: number;
    trash: number;
}

export interface SystemStats {
    total: number;
    used: number;
}

export interface DuplicateFile {
    path: string;
    hash: string;
    size: number;
}

export interface DuplicateGroup {
    hash: string;
    size: number;
    wastedBytes: number;
    files: DuplicateFile[];
}
