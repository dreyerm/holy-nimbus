package main

import (
	"archive/zip"
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"database/sql"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"log"
	"net/http"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/disintegration/imaging"
	"github.com/gabriel-vasile/mimetype"
	"github.com/gin-gonic/gin"
	"github.com/ledongthuc/pdf"
	"github.com/golang-jwt/jwt/v5"
	"github.com/pquerna/otp"
	"github.com/pquerna/otp/totp"
	"golang.org/x/crypto/bcrypt"
	"golang.org/x/net/webdav"
	_ "modernc.org/sqlite"
)

// ── Configuration ────────────────────────────────────────────────────────────

const (
	dataDir      = "/app/data"
	usersFile    = "/app/data/users.json"
	thumbsDir    = "/app/data/thumbnails"
	uploadsDir   = "/app/data/uploads"
	avatarsDir   = "/app/data/avatars"
	dbFile       = "/app/data/app.db"
	port         = ":8080"
	nearCapacity = 0.9
)

// ── Data Models ───────────────────────────────────────────────────────────────

// totpValidate accepts codes within ±2 windows (60 s) to tolerate minor clock drift.
func totpValidate(code, secret string) bool {
	valid, _ := totp.ValidateCustom(code, secret, time.Now(), totp.ValidateOpts{
		Period: 30,
		Skew:   2,
		Digits: otp.DigitsSix,
	})
	return valid
}

type User struct {
	ID            string `json:"id"`
	Username      string `json:"username"`
	PasswordHash  string `json:"passwordHash"`
	IsAdmin       bool   `json:"isAdmin"`
	IsApproved    bool   `json:"isApproved"`
	StorageLimit  int64  `json:"storageLimit"`
	TOTPSecret    string `json:"totpSecret,omitempty"`
	TOTPEnabled   bool   `json:"totpEnabled"`
	AvatarPath    string `json:"avatarPath,omitempty"`
	DemoExpiresAt int64  `json:"demoExpiresAt,omitempty"`
}

type UserRecord struct {
	ID           string `json:"id"`
	Username     string `json:"username"`
	IsAdmin      bool   `json:"isAdmin"`
	IsApproved   bool   `json:"isApproved"`
	StorageLimit int64  `json:"storageLimit"`
	UsedStorage  int64  `json:"usedStorage"`
	TrashUsed    int64  `json:"trashUsed"`
}

type FileItem struct {
	Name             string   `json:"name"`
	IsDir            bool     `json:"isDir"`
	Size             int64    `json:"size"`
	ModTime          int64    `json:"modTime"`
	Path             string   `json:"path,omitempty"`
	Snippet          string   `json:"snippet,omitempty"`
	Tags             []string `json:"tags,omitempty"`
	IsShared         bool     `json:"isShared,omitempty"`
	ShareID          string   `json:"shareId,omitempty"`
	SharedOwner      string   `json:"sharedOwner,omitempty"`
	SharedPermission string   `json:"sharedPermission,omitempty"`
}

type FolderShare struct {
	ID             string `json:"id"`
	OwnerID        string `json:"ownerId"`
	OwnerPath      string `json:"ownerPath"`
	OwnerName      string `json:"ownerName,omitempty"`
	SharedWithID   string `json:"sharedWithId"`
	SharedWithName string `json:"sharedWithName,omitempty"`
	Permission     string `json:"permission"`
	CreatedAt      int64  `json:"createdAt"`
}

type ActivityEntry struct {
	Action    string `json:"action"`
	Path      string `json:"path"`
	Details   string `json:"details"`
	CreatedAt int64  `json:"createdAt"`
}

type ShareEntry struct {
	ID             string `json:"id"`
	UserID         string `json:"userId"`
	FilePath       string `json:"filePath"`
	ExpiresAt      int64  `json:"expiresAt"`
	CreatedAt      int64  `json:"createdAt"`
	PasswordHash   string `json:"passwordHash"`
	AccessCount    int64  `json:"accessCount"`
	LastAccessedAt int64  `json:"lastAccessedAt"`
}

type LogEntry struct {
	Timestamp string `json:"timestamp"`
	User      string `json:"user"`
	Action    string `json:"action"`
	Level     string `json:"level"`
	Details   string `json:"details"`
}

type SystemSettings struct {
	TrashRetentionDays int `json:"trashRetentionDays"`
}

type PendingUpload struct {
	ID            string
	UserID        string
	DestPath      string
	Filename      string
	TempPath      string
	Size          int64
	CurrentOffset int64
}

type UploadLink struct {
	ID           string `json:"id"`
	UserID       string `json:"userId"`
	DestPath     string `json:"destPath"`
	Label        string `json:"label"`
	ExpiresAt    int64  `json:"expiresAt"`
	PasswordHash string `json:"-"`
	HasPassword  bool   `json:"hasPassword"`
	MaxFileMB    int    `json:"maxFileMB"`
	CreatedAt    int64  `json:"createdAt"`
}

type APIToken struct {
	ID        string `json:"id"`
	Name      string `json:"name"`
	CreatedAt int64  `json:"createdAt"`
	LastUsed  int64  `json:"lastUsed"`
	ExpiresAt int64  `json:"expiresAt"`
}

// ── Persistence ───────────────────────────────────────────────────────────────

var (
	mu         sync.RWMutex
	users      []User
	shares     []ShareEntry
	settings   = SystemSettings{TrashRetentionDays: 30}
	settingsMu sync.RWMutex

	logMu sync.Mutex
	logs  []LogEntry

	jwtSecret []byte

	db *sql.DB

	pendingUploads   = map[string]*PendingUpload{}
	pendingUploadsMu sync.Mutex

	uploadLinks   []UploadLink
	uploadLinksMu sync.RWMutex

	apiTokenCache   = map[string]string{} // tokenHash → userID
	apiTokenCacheMu sync.RWMutex

	sseHubs     sync.Map // userID → *sseHub
	webdavLocks sync.Map // userID → webdav.LockSystem

	demoMode bool
	demoCap  int64 // total bytes allowed across all demo users; 0 = unlimited
)

// ── Database ──────────────────────────────────────────────────────────────────

func initDB() {
	os.MkdirAll(dataDir, 0755)
	var err error
	db, err = sql.Open("sqlite", dbFile)
	if err != nil {
		log.Fatalf("initDB: open: %v", err)
	}
	db.SetMaxOpenConns(1)
	db.Exec("PRAGMA journal_mode=WAL")
	db.Exec("PRAGMA synchronous=NORMAL")

	db.Exec(`CREATE TABLE IF NOT EXISTS users (
		id TEXT PRIMARY KEY,
		username TEXT NOT NULL UNIQUE,
		password_hash TEXT NOT NULL,
		is_admin INTEGER NOT NULL DEFAULT 0,
		is_approved INTEGER NOT NULL DEFAULT 0,
		storage_limit INTEGER NOT NULL DEFAULT 0
	)`)
	db.Exec(`CREATE TABLE IF NOT EXISTS shares (
		id TEXT PRIMARY KEY,
		user_id TEXT NOT NULL,
		file_path TEXT NOT NULL,
		expires_at INTEGER NOT NULL DEFAULT 0,
		created_at INTEGER NOT NULL,
		password_hash TEXT NOT NULL DEFAULT ''
	)`)
	db.Exec(`CREATE TABLE IF NOT EXISTS settings (
		key TEXT NOT NULL PRIMARY KEY,
		value TEXT NOT NULL
	)`)

	// Idempotent migrations — errors from "duplicate column name" are expected and ignored.
	// Any other error is logged as fatal so a failed migration is never silent.
	runMigration := func(sql string) {
		if _, err := db.Exec(sql); err != nil && !strings.Contains(err.Error(), "duplicate column name") {
			log.Fatalf("DB migration failed (%s): %v", sql, err)
		}
	}
	runMigration(`ALTER TABLE users ADD COLUMN totp_secret TEXT NOT NULL DEFAULT ''`)
	runMigration(`ALTER TABLE users ADD COLUMN totp_enabled INTEGER NOT NULL DEFAULT 0`)
	runMigration(`ALTER TABLE users ADD COLUMN avatar_path TEXT NOT NULL DEFAULT ''`)
	runMigration(`ALTER TABLE users ADD COLUMN demo_expires_at INTEGER NOT NULL DEFAULT 0`)
	runMigration(`ALTER TABLE shares ADD COLUMN access_count INTEGER NOT NULL DEFAULT 0`)
	runMigration(`ALTER TABLE shares ADD COLUMN last_accessed_at INTEGER NOT NULL DEFAULT 0`)
	runMigration(`ALTER TABLE upload_links ADD COLUMN max_file_mb INTEGER NOT NULL DEFAULT 0`)
	runMigration(`ALTER TABLE upload_links ADD COLUMN created_at INTEGER NOT NULL DEFAULT 0`)

	db.Exec(`CREATE TABLE IF NOT EXISTS upload_links (
		id TEXT PRIMARY KEY,
		user_id TEXT NOT NULL,
		dest_path TEXT NOT NULL,
		label TEXT NOT NULL DEFAULT '',
		expires_at INTEGER NOT NULL DEFAULT 0,
		password_hash TEXT NOT NULL DEFAULT '',
		max_file_mb INTEGER NOT NULL DEFAULT 0,
		created_at INTEGER NOT NULL
	)`)
	db.Exec(`CREATE TABLE IF NOT EXISTS api_tokens (
		id TEXT PRIMARY KEY,
		user_id TEXT NOT NULL,
		name TEXT NOT NULL,
		token_hash TEXT NOT NULL UNIQUE,
		created_at INTEGER NOT NULL,
		last_used INTEGER NOT NULL DEFAULT 0,
		expires_at INTEGER NOT NULL DEFAULT 0
	)`)

	db.Exec(`CREATE TABLE IF NOT EXISTS folder_shares (
		id TEXT PRIMARY KEY,
		owner_id TEXT NOT NULL,
		owner_path TEXT NOT NULL,
		shared_with_id TEXT NOT NULL,
		permission TEXT NOT NULL DEFAULT 'read',
		created_at INTEGER NOT NULL
	)`)

	db.Exec(`CREATE TABLE IF NOT EXISTS file_tags (
		id INTEGER PRIMARY KEY AUTOINCREMENT,
		user_id TEXT NOT NULL,
		file_path TEXT NOT NULL,
		tag TEXT NOT NULL,
		UNIQUE(user_id, file_path, tag)
	)`)
	db.Exec(`CREATE INDEX IF NOT EXISTS idx_file_tags_user ON file_tags(user_id, file_path)`)

	db.Exec(`CREATE TABLE IF NOT EXISTS activity_log (
		id INTEGER PRIMARY KEY AUTOINCREMENT,
		user_id TEXT NOT NULL,
		action TEXT NOT NULL,
		path TEXT NOT NULL DEFAULT '',
		details TEXT NOT NULL DEFAULT '',
		created_at INTEGER NOT NULL
	)`)
	db.Exec(`CREATE INDEX IF NOT EXISTS idx_activity_log_user ON activity_log(user_id, created_at)`)

	db.Exec(`CREATE TABLE IF NOT EXISTS pending_uploads (
		id TEXT PRIMARY KEY,
		user_id TEXT NOT NULL,
		dest_path TEXT NOT NULL,
		filename TEXT NOT NULL,
		temp_path TEXT NOT NULL,
		size INTEGER NOT NULL,
		current_offset INTEGER NOT NULL DEFAULT 0,
		created_at INTEGER NOT NULL
	)`)

	db.Exec(`CREATE VIRTUAL TABLE IF NOT EXISTS file_content_fts USING fts5(
		user_id UNINDEXED,
		file_path UNINDEXED,
		content,
		tokenize='porter unicode61'
	)`)

	var count int
	db.QueryRow("SELECT COUNT(*) FROM users").Scan(&count)
	if count == 0 {
		migrateFromJSON()
	}
}

// ── Full-text search helpers ──────────────────────────────────────────────────

func extractTextContent(absPath, mimeType string) string {
	const maxBytes = 512 * 1024
	if strings.HasPrefix(mimeType, "text/") {
		data, err := os.ReadFile(absPath)
		if err != nil {
			return ""
		}
		if len(data) > maxBytes {
			data = data[:maxBytes]
		}
		return string(data)
	}
	if mimeType == "application/pdf" {
		f, r, err := pdf.Open(absPath)
		if err != nil {
			return ""
		}
		defer f.Close()
		var buf strings.Builder
		for i := 1; i <= r.NumPage(); i++ {
			page := r.Page(i)
			if page.V.IsNull() {
				continue
			}
			text, err := page.GetPlainText(nil)
			if err != nil {
				continue
			}
			buf.WriteString(text)
			if buf.Len() >= maxBytes {
				break
			}
		}
		return buf.String()
	}
	return ""
}

func indexFileContent(userID, relPath, absPath string) {
	mt, err := mimetype.DetectFile(absPath)
	if err != nil {
		return
	}
	text := extractTextContent(absPath, mt.String())
	if text == "" {
		return
	}
	db.Exec(`DELETE FROM file_content_fts WHERE user_id=? AND file_path=?`, userID, relPath)
	db.Exec(`INSERT INTO file_content_fts(user_id, file_path, content) VALUES(?,?,?)`, userID, relPath, text)
}

func removeFileFromIndex(userID, relPath string) {
	db.Exec(`DELETE FROM file_content_fts WHERE user_id=? AND file_path=?`, userID, relPath)
}

func fts5SafeQuery(q string) string {
	words := strings.Fields(q)
	for i, w := range words {
		words[i] = `"` + strings.ReplaceAll(w, `"`, `""`) + `"`
	}
	return strings.Join(words, " ")
}

func reindexAllFiles() {
	base := filepath.Join(dataDir, "files")
	entries, err := os.ReadDir(base)
	if err != nil {
		return
	}
	for _, entry := range entries {
		if !entry.IsDir() {
			continue
		}
		userID := entry.Name()
		userBase := filepath.Join(base, userID)
		filepath.Walk(userBase, func(path string, info os.FileInfo, err error) error {
			if err != nil || info.IsDir() {
				return nil
			}
			if strings.Contains(path, ".trash") {
				return nil
			}
			rel, _ := filepath.Rel(userBase, path)
			var count int
			db.QueryRow(`SELECT COUNT(*) FROM file_content_fts WHERE user_id=? AND file_path=?`, userID, rel).Scan(&count)
			if count == 0 {
				indexFileContent(userID, rel, path)
			}
			return nil
		})
	}
}

func migrateFromJSON() {
	data, err := os.ReadFile(usersFile)
	if err != nil {
		return
	}
	var s struct {
		Users  []User       `json:"users"`
		Shares []ShareEntry `json:"shares"`
	}
	if err := json.Unmarshal(data, &s); err != nil {
		var legacy []User
		if err2 := json.Unmarshal(data, &legacy); err2 != nil {
			log.Printf("migrateFromJSON: unrecognised format")
			return
		}
		s.Users = legacy
	}
	tx, _ := db.Begin()
	for _, u := range s.Users {
		tx.Exec(
			"INSERT OR IGNORE INTO users (id, username, password_hash, is_admin, is_approved, storage_limit) VALUES (?,?,?,?,?,?)",
			u.ID, u.Username, u.PasswordHash, u.IsAdmin, u.IsApproved, u.StorageLimit,
		)
	}
	for _, sh := range s.Shares {
		tx.Exec(
			"INSERT OR IGNORE INTO shares (id, user_id, file_path, expires_at, created_at, password_hash) VALUES (?,?,?,?,?,?)",
			sh.ID, sh.UserID, sh.FilePath, sh.ExpiresAt, sh.CreatedAt, sh.PasswordHash,
		)
	}
	tx.Commit()
	log.Printf("migrateFromJSON: migrated %d users, %d shares", len(s.Users), len(s.Shares))
	os.Rename(usersFile, usersFile+".bak")
}

func loadUsers() {
	mu.Lock()
	defer mu.Unlock()

	rows, err := db.Query("SELECT id, username, password_hash, is_admin, is_approved, storage_limit, COALESCE(totp_secret,''), COALESCE(totp_enabled,0), COALESCE(avatar_path,''), COALESCE(demo_expires_at,0) FROM users")
	if err != nil {
		log.Printf("loadUsers: %v", err)
		return
	}
	defer rows.Close()
	var result []User
	for rows.Next() {
		var u User
		rows.Scan(&u.ID, &u.Username, &u.PasswordHash, &u.IsAdmin, &u.IsApproved, &u.StorageLimit, &u.TOTPSecret, &u.TOTPEnabled, &u.AvatarPath, &u.DemoExpiresAt)
		result = append(result, u)
	}
	users = result

	shareRows, err := db.Query("SELECT id, user_id, file_path, expires_at, created_at, password_hash, COALESCE(access_count,0), COALESCE(last_accessed_at,0) FROM shares")
	if err != nil {
		log.Printf("loadUsers shares: %v", err)
		return
	}
	defer shareRows.Close()
	var shareResult []ShareEntry
	for shareRows.Next() {
		var s ShareEntry
		shareRows.Scan(&s.ID, &s.UserID, &s.FilePath, &s.ExpiresAt, &s.CreatedAt, &s.PasswordHash, &s.AccessCount, &s.LastAccessedAt)
		shareResult = append(shareResult, s)
	}
	shares = shareResult
}

func saveUsers() {
	tx, err := db.Begin()
	if err != nil {
		log.Printf("saveUsers: begin: %v", err)
		return
	}
	defer tx.Rollback()
	tx.Exec("DELETE FROM users")
	for _, u := range users {
		tx.Exec(
			"INSERT INTO users (id, username, password_hash, is_admin, is_approved, storage_limit, totp_secret, totp_enabled, avatar_path, demo_expires_at) VALUES (?,?,?,?,?,?,?,?,?,?)",
			u.ID, u.Username, u.PasswordHash, u.IsAdmin, u.IsApproved, u.StorageLimit, u.TOTPSecret, u.TOTPEnabled, u.AvatarPath, u.DemoExpiresAt,
		)
	}
	tx.Exec("DELETE FROM shares")
	for _, s := range shares {
		tx.Exec(
			"INSERT INTO shares (id, user_id, file_path, expires_at, created_at, password_hash, access_count, last_accessed_at) VALUES (?,?,?,?,?,?,?,?)",
			s.ID, s.UserID, s.FilePath, s.ExpiresAt, s.CreatedAt, s.PasswordHash, s.AccessCount, s.LastAccessedAt,
		)
	}
	if err := tx.Commit(); err != nil {
		log.Printf("saveUsers: commit: %v", err)
	}
}

func loadSettings() {
	var val string
	if err := db.QueryRow("SELECT value FROM settings WHERE key='trashRetentionDays'").Scan(&val); err == nil {
		if days, err := strconv.Atoi(val); err == nil {
			settingsMu.Lock()
			settings.TrashRetentionDays = days
			settingsMu.Unlock()
		}
	}
}

func saveSettings() {
	settingsMu.RLock()
	days := settings.TrashRetentionDays
	settingsMu.RUnlock()
	db.Exec("INSERT OR REPLACE INTO settings (key, value) VALUES ('trashRetentionDays', ?)", strconv.Itoa(days))
}

func addLog(user, action, level, details string) {
	entry := LogEntry{
		Timestamp: time.Now().UTC().Format(time.RFC3339),
		User:      user,
		Action:    action,
		Level:     level,
		Details:   details,
	}
	logMu.Lock()
	logs = append([]LogEntry{entry}, logs...)
	if len(logs) > 500 {
		logs = logs[:500]
	}
	logMu.Unlock()
}

func logActivity(userID, action, path, details string) {
	go db.Exec(
		"INSERT INTO activity_log (user_id, action, path, details, created_at) VALUES (?,?,?,?,?)",
		userID, action, path, details, time.Now().Unix(),
	)
}

func parseSharedPath(path string) (shareID, subpath string, ok bool) {
	if !strings.HasPrefix(path, "~shared/") {
		return "", "", false
	}
	rest := strings.TrimPrefix(path, "~shared/")
	parts := strings.SplitN(rest, "/", 2)
	shareID = parts[0]
	if len(parts) > 1 {
		subpath = parts[1]
	}
	return shareID, subpath, true
}

func resolveSharedPath(shareID, subpath, requesterID string) (ownerID, absPath, permission string, err error) {
	var ownerPath string
	err = db.QueryRow(
		"SELECT owner_id, owner_path, permission FROM folder_shares WHERE id=? AND shared_with_id=?",
		shareID, requesterID,
	).Scan(&ownerID, &ownerPath, &permission)
	if err != nil {
		return "", "", "", fmt.Errorf("share not found")
	}
	fullRel := filepath.Join(ownerPath, subpath)
	abs, err := getSafePath(ownerID, fullRel)
	if err != nil {
		return "", "", "", err
	}
	return ownerID, abs, permission, nil
}

func buildTagMap(userID, dirPath string) map[string][]string {
	dirPath = strings.TrimPrefix(filepath.ToSlash(dirPath), "/")
	prefix := dirPath
	if prefix != "" {
		prefix += "/"
	}
	var rows *sql.Rows
	var err error
	if prefix == "" {
		rows, err = db.Query("SELECT file_path, tag FROM file_tags WHERE user_id=?", userID)
	} else {
		rows, err = db.Query("SELECT file_path, tag FROM file_tags WHERE user_id=? AND file_path LIKE ?", userID, prefix+"%")
	}
	if err != nil {
		return nil
	}
	defer rows.Close()
	tagMap := make(map[string][]string)
	for rows.Next() {
		var filePath, tag string
		rows.Scan(&filePath, &tag)
		rel := strings.TrimPrefix(filePath, prefix)
		if !strings.Contains(rel, "/") && rel != "" {
			tagMap[rel] = append(tagMap[rel], tag)
		}
	}
	return tagMap
}

func getSharedFolderEntries(userID string) []FileItem {
	rows, err := db.Query(
		"SELECT fs.id, fs.owner_path, fs.permission, u.username FROM folder_shares fs JOIN users u ON fs.owner_id=u.id WHERE fs.shared_with_id=?",
		userID,
	)
	if err != nil {
		return nil
	}
	defer rows.Close()
	var items []FileItem
	for rows.Next() {
		var shareID, ownerPath, permission, ownerUsername string
		rows.Scan(&shareID, &ownerPath, &permission, &ownerUsername)
		name := filepath.Base(ownerPath)
		if name == "." || name == "/" || name == "" {
			name = ownerUsername + "'s files"
		} else {
			name = name + " (" + ownerUsername + ")"
		}
		items = append(items, FileItem{
			Name:             name,
			IsDir:            true,
			IsShared:         true,
			ShareID:          shareID,
			SharedOwner:      ownerUsername,
			SharedPermission: permission,
		})
	}
	return items
}

func loadPendingUploads() {
	db.Exec("DELETE FROM pending_uploads WHERE created_at < ?", time.Now().Add(-24*time.Hour).Unix())
	rows, err := db.Query("SELECT id, user_id, dest_path, filename, temp_path, size, current_offset FROM pending_uploads")
	if err != nil {
		return
	}
	var stale []string
	var toRestore []*PendingUpload
	for rows.Next() {
		u := &PendingUpload{}
		rows.Scan(&u.ID, &u.UserID, &u.DestPath, &u.Filename, &u.TempPath, &u.Size, &u.CurrentOffset)
		if _, err := os.Stat(u.TempPath); err == nil {
			toRestore = append(toRestore, u)
		} else {
			stale = append(stale, u.ID)
		}
	}
	rows.Close()
	for _, id := range stale {
		db.Exec("DELETE FROM pending_uploads WHERE id=?", id)
	}
	pendingUploadsMu.Lock()
	for _, u := range toRestore {
		pendingUploads[u.ID] = u
	}
	pendingUploadsMu.Unlock()
	if len(toRestore) > 0 {
		log.Printf("loadPendingUploads: restored %d incomplete upload sessions", len(toRestore))
	}
}

// ── SSE ───────────────────────────────────────────────────────────────────────

type sseHub struct {
	mu      sync.Mutex
	clients []chan string
}

func (h *sseHub) subscribe() chan string {
	ch := make(chan string, 16)
	h.mu.Lock()
	h.clients = append(h.clients, ch)
	h.mu.Unlock()
	return ch
}

func (h *sseHub) unsubscribe(ch chan string) {
	h.mu.Lock()
	defer h.mu.Unlock()
	for i, c := range h.clients {
		if c == ch {
			h.clients = append(h.clients[:i], h.clients[i+1:]...)
			close(ch)
			return
		}
	}
}

func (h *sseHub) broadcast(msg string) {
	h.mu.Lock()
	defer h.mu.Unlock()
	for _, ch := range h.clients {
		select {
		case ch <- msg:
		default:
		}
	}
}

func getSSEHub(userID string) *sseHub {
	v, _ := sseHubs.LoadOrStore(userID, &sseHub{})
	return v.(*sseHub)
}

func broadcastFileChange(userID string) {
	getSSEHub(userID).broadcast("file_changed")
}

func handleSSE(c *gin.Context) {
	userID := c.GetString("userId")
	hub := getSSEHub(userID)
	ch := hub.subscribe()
	defer hub.unsubscribe(ch)

	w := c.Writer
	w.Header().Set("Content-Type", "text/event-stream")
	w.Header().Set("Cache-Control", "no-cache")
	w.Header().Set("Connection", "keep-alive")
	w.Header().Set("X-Accel-Buffering", "no")
	w.WriteHeader(http.StatusOK)

	flusher, canFlush := w.(http.Flusher)
	fmt.Fprintf(w, "data: connected\n\n")
	if canFlush {
		flusher.Flush()
	}

	done := c.Request.Context().Done()
	ticker := time.NewTicker(25 * time.Second)
	defer ticker.Stop()

	for {
		select {
		case <-done:
			return
		case <-ticker.C:
			fmt.Fprintf(w, ": ping\n\n")
			if canFlush {
				flusher.Flush()
			}
		case event := <-ch:
			fmt.Fprintf(w, "data: %s\n\n", event)
			if canFlush {
				flusher.Flush()
			}
		}
	}
}

// ── Helpers ───────────────────────────────────────────────────────────────────
func getUserStorageUsage(userID string) (active int64, trash int64) {
	base := filepath.Join(dataDir, "files", userID)
	trashPath := filepath.Join(base, ".trash")

	filepath.Walk(base, func(p string, info os.FileInfo, err error) error {
		if err != nil || info.IsDir() {
			return nil
		}
		if strings.HasPrefix(p, trashPath) {
			trash += info.Size()
		} else {
			active += info.Size()
		}
		return nil
	})
	return
}

func demoInstanceFull() bool {
	if !demoMode || demoCap <= 0 {
		return false
	}
	var total int64
	mu.RLock()
	ids := make([]string, len(users))
	for i, u := range users {
		ids[i] = u.ID
	}
	mu.RUnlock()
	for _, id := range ids {
		active, _ := getUserStorageUsage(id)
		total += active
	}
	return total >= demoCap
}

func getSafePath(userID, rel string) (string, error) {
	base := filepath.Join(dataDir, "files", userID)
	full := filepath.Join(base, rel)
	if !strings.HasPrefix(full, base+string(os.PathSeparator)) && full != base {
		return "", fmt.Errorf("access denied")
	}
	return full, nil
}

func calculateSHA256(path string) (string, error) {
	f, err := os.Open(path)
	if err != nil {
		return "", err
	}
	defer f.Close()
	h := sha256.New()
	if _, err := io.Copy(h, f); err != nil {
		return "", err
	}
	return hex.EncodeToString(h.Sum(nil)), nil
}

func copyRecursive(src, dst string) error {
	return filepath.Walk(src, func(path string, info os.FileInfo, err error) error {
		if err != nil {
			return err
		}
		rel, _ := filepath.Rel(src, path)
		target := filepath.Join(dst, rel)
		if info.IsDir() {
			return os.MkdirAll(target, 0755)
		}
		return copyFile(path, target)
	})
}

func copyFile(src, dst string) error {
	if err := os.MkdirAll(filepath.Dir(dst), 0755); err != nil {
		return err
	}
	in, err := os.Open(src)
	if err != nil {
		return err
	}
	defer in.Close()
	out, err := os.Create(dst)
	if err != nil {
		return err
	}
	defer out.Close()
	_, err = io.Copy(out, in)
	return err
}

func dirSize(path string) int64 {
	var size int64
	filepath.Walk(path, func(_ string, info os.FileInfo, err error) error {
		if err == nil && !info.IsDir() {
			size += info.Size()
		}
		return nil
	})
	return size
}

// ── Auth ──────────────────────────────────────────────────────────────────────

func hashPassword(pw string) string {
	hash, err := bcrypt.GenerateFromPassword([]byte(pw), bcrypt.DefaultCost)
	if err != nil {
		log.Fatalf("bcrypt: %v", err)
	}
	return string(hash)
}

func isBcryptHash(stored string) bool {
	return strings.HasPrefix(stored, "$2a$") || strings.HasPrefix(stored, "$2b$") || strings.HasPrefix(stored, "$2y$")
}

func verifyPassword(storedHash, provided string) bool {
	if isBcryptHash(storedHash) {
		return bcrypt.CompareHashAndPassword([]byte(storedHash), []byte(provided)) == nil
	}
	// Legacy unsalted SHA-256 (older share/link passwords). Constant-time compare.
	h := sha256.Sum256([]byte(provided))
	return subtle.ConstantTimeCompare([]byte(hex.EncodeToString(h[:])), []byte(storedHash)) == 1
}

// ── Rate limiting (per-IP, for auth endpoints) ─────────────────────────────────
var (
	rlMu      sync.Mutex
	rlHits    = map[string][]int64{}
)

// rateLimit allows at most `max` requests per `window` from one IP. Returns false when over.
func rateLimit(ip string, max int, window time.Duration) bool {
	now := time.Now().UnixNano()
	cutoff := now - int64(window)
	rlMu.Lock()
	defer rlMu.Unlock()
	hits := rlHits[ip][:0]
	for _, t := range rlHits[ip] {
		if t > cutoff {
			hits = append(hits, t)
		}
	}
	if len(hits) >= max {
		rlHits[ip] = hits
		return false
	}
	rlHits[ip] = append(hits, now)
	return true
}

func authRateLimit() gin.HandlerFunc {
	return func(c *gin.Context) {
		// 10 attempts per 5 minutes per IP on auth endpoints — slows brute force / spray.
		if !rateLimit(c.ClientIP(), 10, 5*time.Minute) {
			c.AbortWithStatusJSON(http.StatusTooManyRequests, gin.H{"error": "Too many attempts, try again later"})
			return
		}
		c.Next()
	}
}

func generateToken(userID string, isAdmin bool) (string, error) {
	return generateTokenWithDuration(userID, isAdmin, 7*24*time.Hour)
}

func generateTokenWithDuration(userID string, isAdmin bool, duration time.Duration) (string, error) {
	claims := jwt.MapClaims{
		"sub":     userID,
		"isAdmin": isAdmin,
		"exp":     time.Now().Add(duration).Unix(),
	}
	t := jwt.NewWithClaims(jwt.SigningMethodHS256, claims)
	return t.SignedString(jwtSecret)
}

func loadAPITokenCache() {
	rows, err := db.Query("SELECT token_hash, user_id FROM api_tokens")
	if err != nil {
		return
	}
	defer rows.Close()
	apiTokenCacheMu.Lock()
	defer apiTokenCacheMu.Unlock()
	for rows.Next() {
		var hash, userID string
		if rows.Scan(&hash, &userID) == nil {
			apiTokenCache[hash] = userID
		}
	}
}

func lookupAPIToken(rawToken string) (userID string, isAdmin bool, ok bool) {
	h := sha256.Sum256([]byte(rawToken))
	hash := hex.EncodeToString(h[:])
	apiTokenCacheMu.RLock()
	uid, found := apiTokenCache[hash]
	apiTokenCacheMu.RUnlock()
	if !found {
		return "", false, false
	}
	var expiresAt int64
	if err := db.QueryRow("SELECT expires_at FROM api_tokens WHERE token_hash=?", hash).Scan(&expiresAt); err != nil {
		return "", false, false
	}
	if expiresAt > 0 && time.Now().Unix() > expiresAt {
		return "", false, false
	}
	go db.Exec("UPDATE api_tokens SET last_used=? WHERE token_hash=?", time.Now().Unix(), hash)
	mu.RLock()
	u := getUserByID(uid)
	approved := u != nil && u.IsApproved
	if u != nil {
		isAdmin = u.IsAdmin
	}
	mu.RUnlock()
	if !approved {
		return "", false, false
	}
	return uid, isAdmin, true
}

func authMiddleware() gin.HandlerFunc {
	return func(c *gin.Context) {
		tokenStr := c.GetHeader("Authorization")
		if tokenStr == "" {
			tokenStr = c.Query("token")
		}
		token, err := jwt.Parse(tokenStr, func(t *jwt.Token) (interface{}, error) {
			if _, ok := t.Method.(*jwt.SigningMethodHMAC); !ok {
				return nil, fmt.Errorf("unexpected signing method")
			}
			return jwtSecret, nil
		})
		if err == nil && token.Valid {
			claims, _ := token.Claims.(jwt.MapClaims)
			sub, okSub := claims["sub"].(string)
			if !okSub || sub == "" {
				c.AbortWithStatusJSON(http.StatusUnauthorized, gin.H{"error": "Unauthorized"})
				return
			}
			isAdmin, _ := claims["isAdmin"].(bool)
			c.Set("userId", sub)
			c.Set("isAdmin", isAdmin)
			c.Next()
			return
		}
		// Fall back to API token
		if strings.HasPrefix(tokenStr, "hc_") {
			if uid, isAdmin, ok := lookupAPIToken(tokenStr); ok {
				c.Set("userId", uid)
				c.Set("isAdmin", isAdmin)
				c.Next()
				return
			}
		}
		c.AbortWithStatusJSON(http.StatusUnauthorized, gin.H{"error": "Unauthorized"})
	}
}

func adminMiddleware() gin.HandlerFunc {
	return func(c *gin.Context) {
		if !c.GetBool("isAdmin") {
			c.AbortWithStatusJSON(http.StatusForbidden, gin.H{"error": "Forbidden"})
			return
		}
		c.Next()
	}
}

func getUserByID(id string) *User {
	for i := range users {
		if users[i].ID == id {
			return &users[i]
		}
	}
	return nil
}

func generateID() string {
	// 128-bit: these IDs are the only secret guarding unauthenticated public
	// share / upload-link access, so 64-bit was too few to resist enumeration.
	b := make([]byte, 16)
	rand.Read(b)
	return hex.EncodeToString(b)
}

// ── Trash GC ──────────────────────────────────────────────────────────────────

func startTrashGC() {
	ticker := time.NewTicker(6 * time.Hour)
	go func() {
		for range ticker.C {
			settingsMu.RLock()
			days := settings.TrashRetentionDays
			settingsMu.RUnlock()

			mu.RLock()
			usersCopy := make([]User, len(users))
			copy(usersCopy, users)
			mu.RUnlock()

			cutoff := time.Now().Add(-time.Duration(days) * 24 * time.Hour)
			for _, u := range usersCopy {
				trashPath := filepath.Join(dataDir, "files", u.ID, ".trash")
				entries, err := os.ReadDir(trashPath)
				if err != nil {
					continue
				}
				for _, e := range entries {
					info, err := e.Info()
					if err != nil {
						continue
					}
					if info.ModTime().Before(cutoff) {
						os.RemoveAll(filepath.Join(trashPath, e.Name()))
					}
				}
			}

			// Remove stale chunked upload temp files older than 24 hours
			if entries, err := os.ReadDir(uploadsDir); err == nil {
				for _, e := range entries {
					info, err := e.Info()
					if err != nil {
						continue
					}
					if time.Since(info.ModTime()) > 24*time.Hour {
						os.Remove(filepath.Join(uploadsDir, e.Name()))
					}
				}
			}
		}
	}()
}

// ── Demo GC ───────────────────────────────────────────────────────────────────

func deleteDemoAccount(id, username string) {
	os.RemoveAll(filepath.Join(dataDir, "files", id))
	db.Exec("DELETE FROM users WHERE id=?", id)
	db.Exec("DELETE FROM shares WHERE user_id=?", id)
	db.Exec("DELETE FROM file_tags WHERE user_id=?", id)
	db.Exec("DELETE FROM activity_log WHERE user_id=?", id)
	db.Exec("DELETE FROM api_tokens WHERE user_id=?", id)
	db.Exec("DELETE FROM upload_links WHERE user_id=?", id)
	db.Exec("DELETE FROM folder_shares WHERE owner_id=? OR shared_with_id=?", id, id)
	db.Exec("DELETE FROM file_content_fts WHERE user_id=?", id)
	db.Exec("DELETE FROM pending_uploads WHERE user_id=?", id)

	mu.Lock()
	for i, u := range users {
		if u.ID == id {
			users = append(users[:i], users[i+1:]...)
			break
		}
	}
	mu.Unlock()

	log.Printf("demo: deleted session %s", username)
}

func startDemoGC() {
	go func() {
		cleanupExpiredDemoAccounts()
		ticker := time.NewTicker(15 * time.Minute)
		defer ticker.Stop()
		for range ticker.C {
			cleanupExpiredDemoAccounts()
		}
	}()
}

func cleanupExpiredDemoAccounts() {
	now := time.Now().Unix()
	rows, err := db.Query("SELECT id, username FROM users WHERE demo_expires_at > 0 AND demo_expires_at < ?", now)
	if err != nil {
		return
	}
	type expiredUser struct{ id, username string }
	var expired []expiredUser
	for rows.Next() {
		var eu expiredUser
		rows.Scan(&eu.id, &eu.username)
		expired = append(expired, eu)
	}
	rows.Close()
	for _, eu := range expired {
		deleteDemoAccount(eu.id, eu.username)
	}
}

func handleLogout(c *gin.Context) {
	userID := c.GetString("userId")
	user := getUserByID(userID)
	if user != nil && user.DemoExpiresAt > 0 {
		deleteDemoAccount(user.ID, user.Username)
	}
	c.JSON(http.StatusOK, gin.H{"ok": true})
}

// ── Thumbnail ─────────────────────────────────────────────────────────────────

func getOrCreateThumb(src, userID, relPath string) (string, error) {
	hash := fmt.Sprintf("%x", sha256.Sum256([]byte(userID+relPath)))[:16]
	thumbPath := filepath.Join(thumbsDir, hash+".jpg")

	if _, err := os.Stat(thumbPath); err == nil {
		return thumbPath, nil
	}

	mt, _ := mimetype.DetectFile(src)
	mimeStr := ""
	if mt != nil {
		mimeStr = mt.String()
	}

	os.MkdirAll(thumbsDir, 0755)

	if strings.HasPrefix(mimeStr, "image/") {
		img, err := imaging.Open(src)
		if err != nil {
			return "", err
		}
		thumb := imaging.Thumbnail(img, 400, 400, imaging.Lanczos)
		if err := imaging.Save(thumb, thumbPath); err != nil {
			return "", err
		}
		return thumbPath, nil
	}

	if strings.HasPrefix(mimeStr, "video/") {
		if _, err := exec.LookPath("ffmpeg"); err != nil {
			return "", fmt.Errorf("ffmpeg not available")
		}
		// Try seeking to 1 second for a good frame
		cmd := exec.Command("ffmpeg",
			"-ss", "1", "-i", src,
			"-vframes", "1",
			"-vf", "scale=400:400:force_original_aspect_ratio=decrease",
			"-q:v", "3", "-y", thumbPath,
		)
		cmd.Stderr = io.Discard
		if err := cmd.Run(); err != nil {
			// Fall back to first frame
			cmd2 := exec.Command("ffmpeg",
				"-i", src,
				"-vframes", "1",
				"-vf", "scale=400:400:force_original_aspect_ratio=decrease",
				"-q:v", "3", "-y", thumbPath,
			)
			cmd2.Stderr = io.Discard
			if err2 := cmd2.Run(); err2 != nil {
				return "", fmt.Errorf("video thumbnail failed")
			}
		}
		if _, err := os.Stat(thumbPath); err != nil {
			return "", fmt.Errorf("video thumbnail not created")
		}
		return thumbPath, nil
	}

	if strings.HasPrefix(mimeStr, "audio/") {
		if _, err := exec.LookPath("ffmpeg"); err != nil {
			return "", fmt.Errorf("ffmpeg not available")
		}
		// Extract embedded cover art
		cmd := exec.Command("ffmpeg",
			"-i", src,
			"-map", "0:v:0",
			"-vframes", "1",
			"-q:v", "3", "-y", thumbPath,
		)
		cmd.Stderr = io.Discard
		if err := cmd.Run(); err != nil {
			return "", fmt.Errorf("no cover art")
		}
		if _, err := os.Stat(thumbPath); err != nil {
			return "", fmt.Errorf("no cover art")
		}
		return thumbPath, nil
	}

	return "", fmt.Errorf("unsupported type for thumbnail")
}

// ── Range-Aware File Serving ──────────────────────────────────────────────────

func serveFileWithRanges(c *gin.Context, filePath string) {
	f, err := os.Open(filePath)
	if err != nil {
		c.JSON(http.StatusNotFound, gin.H{"error": "File not found"})
		return
	}
	defer f.Close()
	stat, err := f.Stat()
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "Stat failed"})
		return
	}
	http.ServeContent(c.Writer, c.Request, filepath.Base(filePath), stat.ModTime(), f)
}

// ── Route Handlers ────────────────────────────────────────────────────────────

// ── Demo Login ────────────────────────────────────────────────────────────────

func handleDemoLogin(c *gin.Context) {
	b := make([]byte, 4)
	rand.Read(b)
	id := generateID()
	username := "demo_" + hex.EncodeToString(b)

	pwBytes := make([]byte, 16)
	rand.Read(pwBytes)
	hash, err := bcrypt.GenerateFromPassword(pwBytes, bcrypt.DefaultCost)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "Demo setup failed"})
		return
	}

	const demoStorageLimit = 100 * 1024 * 1024 // 100 MB
	const demoDuration = 2 * time.Hour
	expiresAt := time.Now().Add(demoDuration).Unix()

	if err := os.MkdirAll(filepath.Join(dataDir, "files", id), 0755); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "Demo setup failed"})
		return
	}

	_, dbErr := db.Exec(
		"INSERT INTO users (id, username, password_hash, is_admin, is_approved, storage_limit, demo_expires_at) VALUES (?,?,?,0,1,?,?)",
		id, username, string(hash), demoStorageLimit, expiresAt,
	)
	if dbErr != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "Demo setup failed"})
		return
	}

	u := User{ID: id, Username: username, PasswordHash: string(hash), IsApproved: true, StorageLimit: demoStorageLimit, DemoExpiresAt: expiresAt}
	mu.Lock()
	users = append(users, u)
	mu.Unlock()

	tokenStr, err := generateTokenWithDuration(id, false, demoDuration)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "Token generation failed"})
		return
	}

	addLog(username, "DEMO_LOGIN", "info", "Demo session created")
	c.JSON(http.StatusOK, gin.H{"token": tokenStr, "isAdmin": false, "demoExpiresAt": expiresAt})
}

func handleLogin(c *gin.Context) {
	var body struct {
		Username string `json:"username"`
		Password string `json:"password"`
		TOTPCode string `json:"totpCode"`
	}
	if err := c.BindJSON(&body); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "Invalid request"})
		return
	}

	if demoMode && strings.EqualFold(body.Username, "demo") {
		handleDemoLogin(c)
		return
	}

	mu.RLock()
	var foundID, foundPasswordHash, foundTOTPSecret string
	var foundIsAdmin, foundIsApproved, foundTOTPEnabled bool
	for i := range users {
		if strings.EqualFold(users[i].Username, body.Username) {
			foundID = users[i].ID
			foundPasswordHash = users[i].PasswordHash
			foundIsAdmin = users[i].IsAdmin
			foundIsApproved = users[i].IsApproved
			foundTOTPSecret = users[i].TOTPSecret
			foundTOTPEnabled = users[i].TOTPEnabled
			break
		}
	}
	mu.RUnlock()

	if foundID == "" || !verifyPassword(foundPasswordHash, body.Password) {
		c.JSON(http.StatusUnauthorized, gin.H{"error": "Invalid credentials"})
		return
	}
	if !foundIsApproved {
		c.JSON(http.StatusForbidden, gin.H{"error": "Account pending approval"})
		return
	}

	if foundTOTPEnabled {
		if body.TOTPCode == "" {
			c.JSON(http.StatusOK, gin.H{"requiresTOTP": true})
			return
		}
		if !totpValidate(body.TOTPCode, foundTOTPSecret) {
			c.JSON(http.StatusUnauthorized, gin.H{"error": "Invalid authenticator code"})
			return
		}
	}

	tokenStr, err := generateToken(foundID, foundIsAdmin)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "Token generation failed"})
		return
	}
	addLog(body.Username, "LOGIN", "info", "Login successful")
	c.JSON(http.StatusOK, gin.H{"token": tokenStr, "isAdmin": foundIsAdmin})
}

func handleRegister(c *gin.Context) {
	if demoMode {
		c.JSON(http.StatusForbidden, gin.H{"error": "Registration is disabled on the demo instance"})
		return
	}
	var body struct {
		Username string `json:"username"`
		Password string `json:"password"`
	}
	if err := c.BindJSON(&body); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "Invalid request"})
		return
	}
	if len(body.Username) < 3 || len(body.Password) < 8 {
		c.JSON(http.StatusBadRequest, gin.H{"error": "Username min 3 chars, password min 8 chars"})
		return
	}

	mu.Lock()
	defer mu.Unlock()

	for _, u := range users {
		if strings.EqualFold(u.Username, body.Username) {
			c.JSON(http.StatusConflict, gin.H{"error": "Username already taken"})
			return
		}
	}

	isFirst := len(users) == 0
	newUser := User{
		ID:           generateID(),
		Username:     body.Username,
		PasswordHash: hashPassword(body.Password),
		IsAdmin:      isFirst,
		IsApproved:   isFirst,
	}
	users = append(users, newUser)
	saveUsers()
	os.MkdirAll(filepath.Join(dataDir, "files", newUser.ID), 0755)
	addLog(body.Username, "REGISTER", "info", "New user registered")
	c.JSON(http.StatusCreated, gin.H{"message": "Registered"})
}

func handleListFiles(c *gin.Context) {
	userID := c.GetString("userId")
	rel := c.DefaultQuery("path", "")
	searchQuery := c.Query("q")

	if searchQuery != "" {
		handleSearch(c)
		return
	}

	// Handle shared folder path
	if shareID, subpath, ok := parseSharedPath(rel); ok {
		_, absPath, _, err := resolveSharedPath(shareID, subpath, userID)
		if err != nil {
			c.JSON(http.StatusForbidden, gin.H{"error": "Share not found or access denied"})
			return
		}
		entries, err := os.ReadDir(absPath)
		if err != nil {
			c.JSON(http.StatusNotFound, gin.H{"error": "Directory not found"})
			return
		}
		items := make([]FileItem, 0, len(entries))
		for _, e := range entries {
			info, err := e.Info()
			if err != nil {
				continue
			}
			size := info.Size()
			if e.IsDir() {
				size = dirSize(filepath.Join(absPath, e.Name()))
			}
			items = append(items, FileItem{Name: e.Name(), IsDir: e.IsDir(), Size: size, ModTime: info.ModTime().Unix()})
		}
		sort.Slice(items, func(i, j int) bool {
			if items[i].IsDir != items[j].IsDir {
				return items[i].IsDir
			}
			return strings.ToLower(items[i].Name) < strings.ToLower(items[j].Name)
		})
		c.JSON(http.StatusOK, items)
		return
	}

	absPath, err := getSafePath(userID, rel)
	if err != nil {
		c.JSON(http.StatusForbidden, gin.H{"error": "Access denied"})
		return
	}

	entries, err := os.ReadDir(absPath)
	if err != nil {
		c.JSON(http.StatusNotFound, gin.H{"error": "Directory not found"})
		return
	}

	items := make([]FileItem, 0, len(entries))
	for _, e := range entries {
		info, err := e.Info()
		if err != nil {
			continue
		}
		size := info.Size()
		if e.IsDir() {
			size = dirSize(filepath.Join(absPath, e.Name()))
		}
		items = append(items, FileItem{
			Name:    e.Name(),
			IsDir:   e.IsDir(),
			Size:    size,
			ModTime: info.ModTime().Unix(),
		})
	}

	// Attach tags for files in this directory
	tagMap := buildTagMap(userID, rel)
	for i := range items {
		if tags, ok := tagMap[items[i].Name]; ok {
			items[i].Tags = tags
		}
	}

	sort.Slice(items, func(i, j int) bool {
		if items[i].IsDir != items[j].IsDir {
			return items[i].IsDir
		}
		return strings.ToLower(items[i].Name) < strings.ToLower(items[j].Name)
	})

	// At root, append virtual shared folder entries
	if rel == "" || rel == "/" {
		items = append(items, getSharedFolderEntries(userID)...)
	}

	c.JSON(http.StatusOK, items)
}

func handleSearch(c *gin.Context) {
	userID := c.GetString("userId")
	query := strings.ToLower(c.Query("q"))
	base := filepath.Join(dataDir, "files", userID)

	seen := map[string]bool{}
	var results []FileItem

	// Filename walk
	filepath.Walk(base, func(path string, info os.FileInfo, err error) error {
		if err != nil {
			return nil
		}
		if strings.Contains(filepath.Base(path), ".trash") {
			return filepath.SkipDir
		}
		if strings.Contains(strings.ToLower(info.Name()), query) && path != base {
			rel, _ := filepath.Rel(base, filepath.Dir(path))
			if rel == "." {
				rel = ""
			}
			relPath, _ := filepath.Rel(base, path)
			seen[relPath] = true
			results = append(results, FileItem{
				Name:    info.Name(),
				IsDir:   info.IsDir(),
				Size:    info.Size(),
				ModTime: info.ModTime().Unix(),
				Path:    rel,
			})
		}
		return nil
	})

	// FTS5 content search
	if query != "" {
		ftsQuery := fts5SafeQuery(query)
		rows, err := db.Query(
			`SELECT file_path, snippet(file_content_fts, 2, '[', ']', '...', 20)
			 FROM file_content_fts
			 WHERE content MATCH ? AND user_id=?`,
			ftsQuery, userID,
		)
		if err == nil {
			defer rows.Close()
			for rows.Next() {
				var relPath, snippet string
				if err := rows.Scan(&relPath, &snippet); err != nil {
					continue
				}
				if seen[relPath] {
					continue
				}
				seen[relPath] = true
				absPath := filepath.Join(base, relPath)
				info, err := os.Stat(absPath)
				if err != nil {
					continue
				}
				parentRel, _ := filepath.Rel(base, filepath.Dir(absPath))
				if parentRel == "." {
					parentRel = ""
				}
				results = append(results, FileItem{
					Name:    info.Name(),
					IsDir:   false,
					Size:    info.Size(),
					ModTime: info.ModTime().Unix(),
					Path:    parentRel,
					Snippet: snippet,
				})
			}
		}
	}

	c.JSON(http.StatusOK, results)
}

func handleRawFile(c *gin.Context) {
	userID := c.GetString("userId")
	rel := c.Query("path")

	var absPath string
	if shareID, subpath, ok := parseSharedPath(rel); ok {
		_, abs, _, err := resolveSharedPath(shareID, subpath, userID)
		if err != nil {
			c.JSON(http.StatusForbidden, gin.H{"error": "Access denied"})
			return
		}
		absPath = abs
	} else {
		var err error
		absPath, err = getSafePath(userID, rel)
		if err != nil {
			c.JSON(http.StatusForbidden, gin.H{"error": "Access denied"})
			return
		}
	}

	mime, _ := mimetype.DetectFile(absPath)
	disposition := "attachment"
	if mime != nil {
		mt := mime.String()
		// SVG and (X)HTML can carry script and would execute on the app origin if
		// shown inline — always force download for those. Allow true media/pdf/plain-text inline.
		dangerousInline := mt == "image/svg+xml" || strings.HasPrefix(mt, "text/html") || mt == "application/xhtml+xml"
		if !dangerousInline && (mt == "application/pdf" ||
			strings.HasPrefix(mt, "image/") ||
			strings.HasPrefix(mt, "video/") ||
			strings.HasPrefix(mt, "audio/") ||
			strings.HasPrefix(mt, "text/")) {
			disposition = "inline"
		}
	}
	c.Header("Content-Disposition", disposition+"; filename*=UTF-8''"+filepath.Base(absPath))
	serveFileWithRanges(c, absPath)
}

func handleThumb(c *gin.Context) {
	userID := c.GetString("userId")
	rel := c.Query("path")

	var absPath string
	var thumbUserID, thumbRel string
	if shareID, subpath, ok := parseSharedPath(rel); ok {
		ownerID, abs, _, err := resolveSharedPath(shareID, subpath, userID)
		if err != nil {
			c.JSON(http.StatusForbidden, gin.H{"error": "Access denied"})
			return
		}
		absPath = abs
		thumbUserID = ownerID
		thumbRel = subpath
	} else {
		var err error
		absPath, err = getSafePath(userID, rel)
		if err != nil {
			c.JSON(http.StatusForbidden, gin.H{"error": "Access denied"})
			return
		}
		thumbUserID = userID
		thumbRel = rel
	}

	thumbPath, err := getOrCreateThumb(absPath, thumbUserID, thumbRel)
	if err != nil {
		c.JSON(http.StatusNotFound, gin.H{"error": "No thumbnail available"})
		return
	}
	c.Header("Cache-Control", "public, max-age=86400")
	c.File(thumbPath)
}

func handleUpload(c *gin.Context) {
	userID := c.GetString("userId")
	destPath := c.PostForm("path")

	// Handle upload into a shared folder (write permission required)
	var broadcastID string
	var resolvedDestPath string
	if shareID, subpath, ok := parseSharedPath(destPath); ok {
		ownerID, absBase, permission, err := resolveSharedPath(shareID, subpath, userID)
		if err != nil || permission != "write" {
			c.JSON(http.StatusForbidden, gin.H{"error": "Access denied"})
			return
		}
		// For shared uploads, use absBase directly; skip quota check on owner for simplicity
		form, err := c.MultipartForm()
		if err != nil {
			c.JSON(http.StatusBadRequest, gin.H{"error": "Bad form"})
			return
		}
		for _, fh := range form.File["files"] {
			absTarget := filepath.Join(absBase, filepath.Clean(fh.Filename))
			// Prefix check WITH trailing separator, else ".../shared" also matches
			// a sibling ".../shared-evil" (prefix-confusion escape).
			if absTarget != absBase && !strings.HasPrefix(absTarget, absBase+string(os.PathSeparator)) {
				continue
			}
			os.MkdirAll(filepath.Dir(absTarget), 0755)
			c.SaveUploadedFile(fh, absTarget)
		}
		go broadcastFileChange(ownerID)
		go broadcastFileChange(userID)
		c.JSON(http.StatusOK, gin.H{"message": "ok"})
		return
	}

	broadcastID = userID
	resolvedDestPath = destPath

	mu.RLock()
	user := getUserByID(userID)
	mu.RUnlock()

	if user == nil {
		c.JSON(http.StatusUnauthorized, gin.H{"error": "User not found"})
		return
	}

	active, _ := getUserStorageUsage(userID)
	if user.StorageLimit > 0 && active >= user.StorageLimit {
		addLog(user.Username, "UPLOAD_BLOCKED", "error", "Quota exceeded")
		c.JSON(http.StatusForbidden, gin.H{"error": "Storage quota exceeded."})
		return
	}
	if demoInstanceFull() {
		c.JSON(http.StatusInsufficientStorage, gin.H{"error": "Demo storage is full. Please try again later."})
		return
	}

	form, err := c.MultipartForm()
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "Bad form"})
		return
	}

	files := form.File["files"]
	relPaths := form.Value["relativePaths"]
	overwrite := c.Query("overwrite") != "false"

	if !overwrite {
		var existing []string
		for i, fh := range files {
			relFile := fh.Filename
			if i < len(relPaths) {
				relFile = relPaths[i]
			}
			absTarget, err := getSafePath(userID, filepath.Join(resolvedDestPath, filepath.Clean(relFile)))
			if err != nil {
				continue
			}
			if _, err := os.Stat(absTarget); err == nil {
				existing = append(existing, fh.Filename)
			}
		}
		if len(existing) > 0 {
			c.JSON(http.StatusConflict, gin.H{"existing": existing})
			return
		}
	}

	for i, fh := range files {
		relFile := fh.Filename
		if i < len(relPaths) {
			relFile = relPaths[i]
		}
		relFile = filepath.Clean(relFile)

		targetRel := filepath.Join(resolvedDestPath, relFile)
		absTarget, err := getSafePath(userID, targetRel)
		if err != nil {
			continue
		}
		if err := os.MkdirAll(filepath.Dir(absTarget), 0755); err != nil {
			continue
		}
		if err := c.SaveUploadedFile(fh, absTarget); err != nil {
			continue
		}

		// Generate thumbnail asynchronously for video/audio
		mt, _ := mimetype.DetectFile(absTarget)
		if mt != nil && (strings.HasPrefix(mt.String(), "video/") || strings.HasPrefix(mt.String(), "audio/")) {
			go getOrCreateThumb(absTarget, userID, targetRel)
		}
		go indexFileContent(userID, targetRel, absTarget)

		if user.StorageLimit > 0 {
			newActive, _ := getUserStorageUsage(userID)
			ratio := float64(newActive) / float64(user.StorageLimit)
			if ratio >= nearCapacity {
				addLog(user.Username, "UPLOAD", "info", "User nearing capacity")
			}
		}
		addLog(user.Username, "UPLOAD", "info", "Uploaded: "+fh.Filename)
		logActivity(userID, "upload", targetRel, fh.Filename)
	}
	go broadcastFileChange(broadcastID)
	c.JSON(http.StatusOK, gin.H{"message": "ok"})
}

func handleMkdir(c *gin.Context) {
	userID := c.GetString("userId")
	var body struct {
		Path string `json:"path"`
		Name string `json:"name"`
	}
	c.BindJSON(&body)

	var absPath string
	var broadcastID string
	if shareID, subpath, ok := parseSharedPath(body.Path); ok {
		ownerID, abs, permission, err := resolveSharedPath(shareID, subpath, userID)
		if err != nil || permission != "write" {
			c.JSON(http.StatusForbidden, gin.H{"error": "Access denied"})
			return
		}
		absPath = filepath.Join(abs, filepath.Clean(body.Name))
		if absPath != abs && !strings.HasPrefix(absPath, abs+string(os.PathSeparator)) {
			c.JSON(http.StatusForbidden, gin.H{"error": "Access denied"})
			return
		}
		broadcastID = ownerID
	} else {
		var err error
		absPath, err = getSafePath(userID, filepath.Join(body.Path, body.Name))
		if err != nil {
			c.JSON(http.StatusForbidden, gin.H{"error": "Access denied"})
			return
		}
		broadcastID = userID
	}

	if err := os.MkdirAll(absPath, 0755); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}
	logActivity(userID, "mkdir", filepath.Join(body.Path, body.Name), "")
	go broadcastFileChange(broadcastID)
	c.JSON(http.StatusOK, gin.H{"message": "ok"})
}

func handleRename(c *gin.Context) {
	userID := c.GetString("userId")
	var body struct {
		Path    string `json:"path"`
		OldName string `json:"oldName"`
		NewName string `json:"newName"`
	}
	c.BindJSON(&body)

	oldAbs, err := getSafePath(userID, filepath.Join(body.Path, body.OldName))
	if err != nil {
		c.JSON(http.StatusForbidden, gin.H{"error": "Access denied"})
		return
	}
	newAbs, err := getSafePath(userID, filepath.Join(body.Path, body.NewName))
	if err != nil {
		c.JSON(http.StatusForbidden, gin.H{"error": "Access denied"})
		return
	}
	if err := os.Rename(oldAbs, newAbs); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}
	logActivity(userID, "rename", filepath.Join(body.Path, body.OldName), body.NewName)
	oldRel := filepath.Join(body.Path, body.OldName)
	newRel := filepath.Join(body.Path, body.NewName)
	removeFileFromIndex(userID, oldRel)
	go indexFileContent(userID, newRel, newAbs)
	go broadcastFileChange(userID)
	c.JSON(http.StatusOK, gin.H{"message": "ok"})
}

func handleDelete(c *gin.Context) {
	userID := c.GetString("userId")
	rel := c.Query("path")

	mu.RLock()
	user := getUserByID(userID)
	mu.RUnlock()

	absPath, err := getSafePath(userID, rel)
	if err != nil {
		c.JSON(http.StatusForbidden, gin.H{"error": "Access denied"})
		return
	}

	trashPath := filepath.Join(dataDir, "files", userID, ".trash")
	os.MkdirAll(trashPath, 0755)

	name := filepath.Base(absPath)
	dest := filepath.Join(trashPath, name)
	if _, err := os.Stat(dest); err == nil {
		dest = filepath.Join(trashPath, fmt.Sprintf("%s_%d", name, time.Now().Unix()))
	}

	if err := os.Rename(absPath, dest); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}

	if user != nil {
		addLog(user.Username, "DELETE", "info", "Moved to trash: "+name)
	}
	logActivity(userID, "delete", rel, name)
	// Remove from FTS index — handle directories by prefix
	if info, err := os.Stat(dest); err == nil && info.IsDir() {
		db.Exec(`DELETE FROM file_content_fts WHERE user_id=? AND file_path LIKE ?`, userID, rel+"/%")
	} else {
		removeFileFromIndex(userID, rel)
	}
	go broadcastFileChange(userID)
	c.JSON(http.StatusOK, gin.H{"message": "ok"})
}

func handlePaste(c *gin.Context) {
	userID := c.GetString("userId")
	var body struct {
		Action     string   `json:"action"`
		SourcePath string   `json:"sourcePath"`
		DestPath   string   `json:"destPath"`
		Items      []string `json:"items"`
	}
	c.BindJSON(&body)

	for _, item := range body.Items {
		srcAbs, err := getSafePath(userID, filepath.Join(body.SourcePath, item))
		if err != nil {
			continue
		}
		dstAbs, err := getSafePath(userID, filepath.Join(body.DestPath, item))
		if err != nil {
			continue
		}
		if body.Action == "cut" {
			os.Rename(srcAbs, dstAbs)
			logActivity(userID, "move", filepath.Join(body.SourcePath, item), body.DestPath)
			removeFileFromIndex(userID, filepath.Join(body.SourcePath, item))
			go indexFileContent(userID, filepath.Join(body.DestPath, item), dstAbs)
		} else {
			copyRecursive(srcAbs, dstAbs)
			logActivity(userID, "copy", filepath.Join(body.SourcePath, item), body.DestPath)
			go indexFileContent(userID, filepath.Join(body.DestPath, item), dstAbs)
		}
	}
	go broadcastFileChange(userID)
	c.JSON(http.StatusOK, gin.H{"message": "ok"})
}

func handleBatchRename(c *gin.Context) {
	userID := c.GetString("userId")
	var body struct {
		Path   string   `json:"path"`
		Items  []string `json:"items"`
		Prefix string   `json:"prefix"`
		Suffix string   `json:"suffix"`
	}
	c.BindJSON(&body)

	for _, name := range body.Items {
		ext := filepath.Ext(name)
		base := strings.TrimSuffix(name, ext)
		newName := body.Prefix + base + body.Suffix + ext

		oldAbs, err := getSafePath(userID, filepath.Join(body.Path, name))
		if err != nil {
			continue
		}
		newAbs, err := getSafePath(userID, filepath.Join(body.Path, newName))
		if err != nil {
			continue
		}
		os.Rename(oldAbs, newAbs)
	}
	go broadcastFileChange(userID)
	c.JSON(http.StatusOK, gin.H{"message": "ok"})
}

func handleStorageStats(c *gin.Context) {
	userID := c.GetString("userId")

	mu.RLock()
	user := getUserByID(userID)
	mu.RUnlock()

	if user == nil {
		c.JSON(http.StatusNotFound, gin.H{"error": "User not found"})
		return
	}

	active, trash := getUserStorageUsage(userID)
	used := active + trash
	isLow := user.StorageLimit > 0 && float64(used)/float64(user.StorageLimit) >= nearCapacity

	c.JSON(http.StatusOK, gin.H{
		"used":     used,
		"capacity": user.StorageLimit,
		"isLow":    isLow,
	})
}

func handleTrashEmpty(c *gin.Context) {
	userID := c.GetString("userId")
	trashPath := filepath.Join(dataDir, "files", userID, ".trash")

	entries, _ := os.ReadDir(trashPath)
	for _, e := range entries {
		os.RemoveAll(filepath.Join(trashPath, e.Name()))
	}

	mu.RLock()
	user := getUserByID(userID)
	mu.RUnlock()
	if user != nil {
		addLog(user.Username, "TRASH_EMPTY", "info", "Permanently cleared trash bin")
	}
	go broadcastFileChange(userID)
	c.JSON(http.StatusOK, gin.H{"message": "ok"})
}

func handleTrashRestore(c *gin.Context) {
	userID := c.GetString("userId")
	var body struct {
		Name string `json:"name"`
	}
	c.BindJSON(&body)

	// Security: Name must be a single trash entry, never a path. Reject separators and
	// traversal so restore can't move files into or out of arbitrary locations.
	if body.Name == "" || strings.ContainsRune(body.Name, '/') || strings.ContainsRune(body.Name, os.PathSeparator) || body.Name == "." || body.Name == ".." {
		c.JSON(http.StatusForbidden, gin.H{"error": "Access denied"})
		return
	}
	trashPath, trashErr := getSafePath(userID, filepath.Join(".trash", body.Name))
	destPath, destErr := getSafePath(userID, body.Name)
	if trashErr != nil || destErr != nil {
		c.JSON(http.StatusForbidden, gin.H{"error": "Access denied"})
		return
	}

	if _, err := os.Stat(destPath); err == nil {
		destPath = filepath.Join(dataDir, "files", userID, fmt.Sprintf("%s_%d", body.Name, time.Now().Unix()))
	}

	if err := os.Rename(trashPath, destPath); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}
	go broadcastFileChange(userID)
	c.JSON(http.StatusOK, gin.H{"message": "ok"})
}

func handleTrashRestoreAll(c *gin.Context) {
	userID := c.GetString("userId")
	trashPath := filepath.Join(dataDir, "files", userID, ".trash")
	basePath := filepath.Join(dataDir, "files", userID)

	entries, _ := os.ReadDir(trashPath)
	for _, e := range entries {
		src := filepath.Join(trashPath, e.Name())
		dst := filepath.Join(basePath, e.Name())
		if _, err := os.Stat(dst); err == nil {
			dst = filepath.Join(basePath, fmt.Sprintf("%s_%d", e.Name(), time.Now().Unix()))
		}
		os.Rename(src, dst)
	}
	go broadcastFileChange(userID)
	c.JSON(http.StatusOK, gin.H{"message": "ok"})
}

func handleCreateShare(c *gin.Context) {
	userID := c.GetString("userId")
	if u := getUserByID(userID); u != nil && u.DemoExpiresAt > 0 {
		c.JSON(http.StatusForbidden, gin.H{"error": "Sharing is disabled on the demo instance."})
		return
	}
	var body struct {
		Path           string `json:"path"`
		ExpirationDays int    `json:"expirationDays"`
		Password       string `json:"password"`
	}
	c.BindJSON(&body)

	// Security: the shared path is later joined with the user dir and streamed to
	// UNAUTHENTICATED public endpoints. Reject traversal here so a share can never
	// point outside the user's own files (e.g. ../../app.db or /etc/passwd).
	if _, err := getSafePath(userID, body.Path); err != nil {
		c.JSON(http.StatusForbidden, gin.H{"error": "Access denied"})
		return
	}

	shareID := generateID()
	var expiresAt int64
	if body.ExpirationDays > 0 {
		expiresAt = time.Now().Add(time.Duration(body.ExpirationDays) * 24 * time.Hour).Unix()
	}

	var passwordHash string
	if body.Password != "" {
		passwordHash = hashPassword(body.Password)
	}

	entry := ShareEntry{
		ID:           shareID,
		UserID:       userID,
		FilePath:     body.Path,
		ExpiresAt:    expiresAt,
		CreatedAt:    time.Now().Unix(),
		PasswordHash: passwordHash,
	}

	mu.Lock()
	shares = append(shares, entry)
	saveUsers()
	mu.Unlock()

	c.JSON(http.StatusOK, gin.H{"shareId": shareID})
}

func handleListShares(c *gin.Context) {
	userID := c.GetString("userId")
	mu.RLock()
	defer mu.RUnlock()
	now := time.Now().Unix()
	type shareInfo struct {
		ID             string `json:"id"`
		FilePath       string `json:"filePath"`
		ExpiresAt      int64  `json:"expiresAt"`
		CreatedAt      int64  `json:"createdAt"`
		HasPassword    bool   `json:"hasPassword"`
		AccessCount    int64  `json:"accessCount"`
		LastAccessedAt int64  `json:"lastAccessedAt"`
	}
	result := []shareInfo{}
	for _, s := range shares {
		if s.UserID != userID {
			continue
		}
		if s.ExpiresAt > 0 && s.ExpiresAt < now {
			continue
		}
		result = append(result, shareInfo{
			ID:             s.ID,
			FilePath:       s.FilePath,
			ExpiresAt:      s.ExpiresAt,
			CreatedAt:      s.CreatedAt,
			HasPassword:    s.PasswordHash != "",
			AccessCount:    s.AccessCount,
			LastAccessedAt: s.LastAccessedAt,
		})
	}
	c.JSON(http.StatusOK, result)
}

func handleExtendShare(c *gin.Context) {
	userID := c.GetString("userId")
	shareID := c.Param("id")
	var body struct {
		AddDays int `json:"addDays"`
	}
	c.BindJSON(&body)
	if body.AddDays == 0 {
		c.JSON(http.StatusBadRequest, gin.H{"error": "addDays must be non-zero"})
		return
	}
	mu.Lock()
	defer mu.Unlock()
	for i := range shares {
		if shares[i].ID == shareID && shares[i].UserID == userID {
			if body.AddDays < 0 {
				shares[i].ExpiresAt = 0
			} else {
				base := shares[i].ExpiresAt
				if base == 0 || base < time.Now().Unix() {
					base = time.Now().Unix()
				}
				shares[i].ExpiresAt = base + int64(body.AddDays)*24*3600
			}
			saveUsers()
			c.JSON(http.StatusOK, gin.H{"expiresAt": shares[i].ExpiresAt})
			return
		}
	}
	c.JSON(http.StatusNotFound, gin.H{"error": "share not found"})
}

func handleDeleteShare(c *gin.Context) {
	userID := c.GetString("userId")
	shareID := c.Param("id")
	mu.Lock()
	defer mu.Unlock()
	for i, s := range shares {
		if s.ID == shareID && s.UserID == userID {
			shares = append(shares[:i], shares[i+1:]...)
			saveUsers()
			c.JSON(http.StatusOK, gin.H{"ok": true})
			return
		}
	}
	c.JSON(http.StatusNotFound, gin.H{"error": "share not found"})
}

func handlePublicShare(c *gin.Context) {
	shareID := c.Param("id")

	mu.RLock()
	var found *ShareEntry
	for i := range shares {
		if shares[i].ID == shareID {
			found = &shares[i]
			break
		}
	}
	mu.RUnlock()

	if found == nil {
		c.JSON(http.StatusNotFound, gin.H{"error": "This link has expired"})
		return
	}
	if found.ExpiresAt > 0 && time.Now().Unix() > found.ExpiresAt {
		c.JSON(http.StatusGone, gin.H{"error": "This link has expired"})
		return
	}
	if found.PasswordHash != "" {
		provided := c.GetHeader("X-Share-Password")
		if provided == "" {
			provided = c.Query("p")
		}
		if !verifyPassword(found.PasswordHash, provided) {
			c.JSON(http.StatusUnauthorized, gin.H{"error": "Password required", "passwordRequired": true})
			return
		}
	}

	absPath, pathErr := getSafePath(found.UserID, found.FilePath)
	if pathErr != nil {
		c.JSON(http.StatusForbidden, gin.H{"error": "Access denied"})
		return
	}
	info, err := os.Stat(absPath)
	if err != nil {
		c.JSON(http.StatusNotFound, gin.H{"error": "File not found"})
		return
	}

	addLog("public", "SHARE_ACCESS", "info", "Share accessed: "+shareID)

	mu.Lock()
	for i := range shares {
		if shares[i].ID == shareID {
			shares[i].AccessCount++
			shares[i].LastAccessedAt = time.Now().Unix()
			db.Exec("UPDATE shares SET access_count = access_count + 1, last_accessed_at = ? WHERE id = ?",
				shares[i].LastAccessedAt, shareID)
			break
		}
	}
	mu.Unlock()

	if info.IsDir() {
		subpathParam := c.Query("subpath")
		targetPath := absPath
		if subpathParam != "" {
			targetPath = filepath.Join(absPath, filepath.Clean(subpathParam))
			if !strings.HasPrefix(targetPath+string(os.PathSeparator), absPath+string(os.PathSeparator)) {
				c.JSON(http.StatusForbidden, gin.H{"error": "Access denied"})
				return
			}
		}

		entries, readErr := os.ReadDir(targetPath)
		if readErr != nil {
			c.JSON(http.StatusNotFound, gin.H{"error": "Directory not found"})
			return
		}

		type fileEntry struct {
			Name    string `json:"name"`
			IsDir   bool   `json:"isDir"`
			Size    int64  `json:"size"`
			ModTime int64  `json:"modTime"`
		}
		dirFiles := make([]fileEntry, 0, len(entries))
		for _, e := range entries {
			fi, fiErr := e.Info()
			if fiErr != nil {
				continue
			}
			dirFiles = append(dirFiles, fileEntry{
				Name:    e.Name(),
				IsDir:   e.IsDir(),
				Size:    fi.Size(),
				ModTime: fi.ModTime().Unix(),
			})
		}
		sort.Slice(dirFiles, func(i, j int) bool {
			if dirFiles[i].IsDir != dirFiles[j].IsDir {
				return dirFiles[i].IsDir
			}
			return strings.ToLower(dirFiles[i].Name) < strings.ToLower(dirFiles[j].Name)
		})

		c.JSON(http.StatusOK, gin.H{
			"name":    info.Name(),
			"isDir":   true,
			"subpath": subpathParam,
			"files":   dirFiles,
		})
		return
	}

	ext := strings.ToLower(filepath.Ext(found.FilePath))
	c.JSON(http.StatusOK, gin.H{
		"name":  info.Name(),
		"size":  info.Size(),
		"type":  ext,
		"isDir": false,
	})
}

func handlePublicRaw(c *gin.Context) {
	shareID := c.Param("id")

	mu.RLock()
	var found *ShareEntry
	for i := range shares {
		if shares[i].ID == shareID {
			found = &shares[i]
			break
		}
	}
	mu.RUnlock()

	if found == nil || (found.ExpiresAt > 0 && time.Now().Unix() > found.ExpiresAt) {
		c.JSON(http.StatusGone, gin.H{"error": "Invalid link"})
		return
	}
	if found.PasswordHash != "" {
		provided := c.GetHeader("X-Share-Password")
		if provided == "" {
			provided = c.Query("p")
		}
		if !verifyPassword(found.PasswordHash, provided) {
			c.JSON(http.StatusUnauthorized, gin.H{"error": "Password required"})
			return
		}
	}

	absPath, pathErr := getSafePath(found.UserID, found.FilePath)
	if pathErr != nil {
		c.JSON(http.StatusForbidden, gin.H{"error": "Access denied"})
		return
	}
	info, err := os.Stat(absPath)
	if err != nil {
		c.JSON(http.StatusNotFound, gin.H{"error": "File not found"})
		return
	}

	if info.IsDir() {
		relPath := c.Query("path")
		if relPath != "" {
			filePath := filepath.Join(absPath, filepath.Clean(relPath))
			if !strings.HasPrefix(filePath+string(os.PathSeparator), absPath+string(os.PathSeparator)) {
				c.JSON(http.StatusForbidden, gin.H{"error": "Access denied"})
				return
			}
			fileInfo, statErr := os.Stat(filePath)
			if statErr != nil || fileInfo.IsDir() {
				c.JSON(http.StatusNotFound, gin.H{"error": "File not found"})
				return
			}
			fileMime, _ := mimetype.DetectFile(filePath)
			if fileMime != nil {
				c.Header("Content-Type", fileMime.String())
			}
			serveFileWithRanges(c, filePath)
			return
		}

		folderName := filepath.Base(absPath)
		c.Header("Content-Type", "application/zip")
		c.Header("Content-Disposition", `attachment; filename="`+folderName+`.zip"`)
		zw := zip.NewWriter(c.Writer)
		filepath.Walk(absPath, func(path string, fi os.FileInfo, err error) error {
			if err != nil || fi.IsDir() {
				return nil
			}
			entryName := filepath.ToSlash(strings.TrimPrefix(path, absPath+string(os.PathSeparator)))
			w, wErr := zw.Create(entryName)
			if wErr != nil {
				return nil
			}
			f, fErr := os.Open(path)
			if fErr != nil {
				return nil
			}
			defer f.Close()
			io.Copy(w, f)
			return nil
		})
		zw.Close()
		return
	}

	mime, _ := mimetype.DetectFile(absPath)
	if mime != nil {
		c.Header("Content-Type", mime.String())
	}
	serveFileWithRanges(c, absPath)
}

func handleMe(c *gin.Context) {
	userID := c.GetString("userId")
	mu.RLock()
	var username string
	var hasAvatar bool
	for _, u := range users {
		if u.ID == userID {
			username = u.Username
			hasAvatar = u.AvatarPath != ""
			break
		}
	}
	mu.RUnlock()
	c.JSON(200, gin.H{"username": username, "hasAvatar": hasAvatar})
}

func handleGetAvatar(c *gin.Context) {
	userID := c.GetString("userId")
	mu.RLock()
	var avatarPath string
	for _, u := range users {
		if u.ID == userID {
			avatarPath = u.AvatarPath
			break
		}
	}
	mu.RUnlock()
	if avatarPath == "" {
		c.Status(404)
		return
	}
	data, err := os.ReadFile(avatarPath)
	if err != nil {
		c.Status(404)
		return
	}
	ct := http.DetectContentType(data)
	c.Header("Cache-Control", "private, max-age=3600")
	c.Data(200, ct, data)
}

func handleUploadAvatar(c *gin.Context) {
	userID := c.GetString("userId")
	fh, err := c.FormFile("avatar")
	if err != nil {
		c.JSON(400, gin.H{"error": "no file provided"})
		return
	}
	if fh.Size > 2*1024*1024 {
		c.JSON(400, gin.H{"error": "file too large (max 2 MB)"})
		return
	}
	f, err := fh.Open()
	if err != nil {
		c.JSON(500, gin.H{"error": "failed to open file"})
		return
	}
	defer f.Close()
	data, err := io.ReadAll(f)
	if err != nil {
		c.JSON(500, gin.H{"error": "failed to read file"})
		return
	}
	ct := http.DetectContentType(data)
	if !strings.HasPrefix(ct, "image/") {
		c.JSON(400, gin.H{"error": "file must be an image"})
		return
	}
	if err := os.MkdirAll(avatarsDir, 0755); err != nil {
		c.JSON(500, gin.H{"error": "storage error"})
		return
	}
	avatarPath := filepath.Join(avatarsDir, userID)
	if err := os.WriteFile(avatarPath, data, 0644); err != nil {
		c.JSON(500, gin.H{"error": "failed to save avatar"})
		return
	}
	mu.Lock()
	for i := range users {
		if users[i].ID == userID {
			users[i].AvatarPath = avatarPath
			break
		}
	}
	mu.Unlock()
	saveUsers()
	c.JSON(200, gin.H{"ok": true})
}

func handleChangeUsername(c *gin.Context) {
	userID := c.GetString("userId")
	var body struct {
		Username string `json:"username"`
	}
	if err := c.BindJSON(&body); err != nil {
		c.JSON(400, gin.H{"error": "invalid request"})
		return
	}
	newName := strings.TrimSpace(body.Username)
	if len(newName) < 2 || len(newName) > 30 {
		c.JSON(400, gin.H{"error": "Username must be 2–30 characters"})
		return
	}
	mu.Lock()
	defer mu.Unlock()
	for _, u := range users {
		if u.ID != userID && strings.EqualFold(u.Username, newName) {
			c.JSON(409, gin.H{"error": "Username already taken"})
			return
		}
	}
	for i := range users {
		if users[i].ID == userID {
			users[i].Username = newName
			break
		}
	}
	saveUsers()
	c.JSON(200, gin.H{"ok": true, "username": newName})
}

func handleChangePassword(c *gin.Context) {
	userID := c.GetString("userId")
	var body struct {
		CurrentPassword string `json:"currentPassword"`
		NewPassword     string `json:"newPassword"`
	}
	c.BindJSON(&body)

	mu.Lock()
	defer mu.Unlock()

	idx := -1
	for i := range users {
		if users[i].ID == userID {
			idx = i
			break
		}
	}
	if idx == -1 {
		c.JSON(http.StatusUnauthorized, gin.H{"error": "User not found"})
		return
	}

	if !verifyPassword(users[idx].PasswordHash, body.CurrentPassword) {
		c.JSON(http.StatusBadRequest, gin.H{"error": "Current password is incorrect"})
		return
	}
	if len(body.NewPassword) < 8 {
		c.JSON(http.StatusBadRequest, gin.H{"error": "New password too short"})
		return
	}

	users[idx].PasswordHash = hashPassword(body.NewPassword)
	saveUsers()
	c.JSON(http.StatusOK, gin.H{"message": "Password updated"})
}

func handleTOTPStatus(c *gin.Context) {
	userID := c.GetString("userId")
	mu.RLock()
	var enabled bool
	for i := range users {
		if users[i].ID == userID {
			enabled = users[i].TOTPEnabled
			break
		}
	}
	mu.RUnlock()
	c.JSON(http.StatusOK, gin.H{"enabled": enabled})
}

func handleTOTPSetup(c *gin.Context) {
	userID := c.GetString("userId")
	mu.RLock()
	var username string
	var alreadyEnabled bool
	for i := range users {
		if users[i].ID == userID {
			username = users[i].Username
			alreadyEnabled = users[i].TOTPEnabled
			break
		}
	}
	mu.RUnlock()

	if alreadyEnabled {
		c.JSON(http.StatusConflict, gin.H{"error": "TOTP is already enabled. Disable it first before setting up again."})
		return
	}

	key, err := totp.Generate(totp.GenerateOpts{
		Issuer:      "Holy Nimbus",
		AccountName: username,
	})
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "Failed to generate secret"})
		return
	}

	mu.Lock()
	for i := range users {
		if users[i].ID == userID {
			users[i].TOTPSecret = key.Secret()
			break
		}
	}
	mu.Unlock()
	saveUsers()

	c.JSON(http.StatusOK, gin.H{"uri": key.URL(), "secret": key.Secret()})
}

func handleTOTPVerify(c *gin.Context) {
	var body struct {
		Code string `json:"code"`
	}
	if err := c.BindJSON(&body); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "Invalid request"})
		return
	}
	userID := c.GetString("userId")

	mu.RLock()
	var secret string
	for i := range users {
		if users[i].ID == userID {
			secret = users[i].TOTPSecret
			break
		}
	}
	mu.RUnlock()

	if secret == "" {
		c.JSON(http.StatusBadRequest, gin.H{"error": "No TOTP setup in progress"})
		return
	}
	if !totpValidate(body.Code, secret) {
		c.JSON(http.StatusUnauthorized, gin.H{"error": "Invalid code"})
		return
	}

	mu.Lock()
	for i := range users {
		if users[i].ID == userID {
			users[i].TOTPEnabled = true
			break
		}
	}
	mu.Unlock()
	saveUsers()
	c.JSON(http.StatusOK, gin.H{"message": "TOTP enabled"})
}

func handleTOTPDisable(c *gin.Context) {
	var body struct {
		Code string `json:"code"`
	}
	if err := c.BindJSON(&body); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "Invalid request"})
		return
	}
	userID := c.GetString("userId")

	mu.RLock()
	var secret string
	var enabled bool
	for i := range users {
		if users[i].ID == userID {
			secret = users[i].TOTPSecret
			enabled = users[i].TOTPEnabled
			break
		}
	}
	mu.RUnlock()

	if !enabled {
		c.JSON(http.StatusBadRequest, gin.H{"error": "TOTP not enabled"})
		return
	}
	if !totpValidate(body.Code, secret) {
		c.JSON(http.StatusUnauthorized, gin.H{"error": "Invalid code"})
		return
	}

	mu.Lock()
	for i := range users {
		if users[i].ID == userID {
			users[i].TOTPEnabled = false
			users[i].TOTPSecret = ""
			break
		}
	}
	mu.Unlock()
	saveUsers()
	c.JSON(http.StatusOK, gin.H{"message": "TOTP disabled"})
}

func isH264(absPath string) bool {
	out, err := exec.Command("ffprobe",
		"-v", "error",
		"-select_streams", "v:0",
		"-show_entries", "stream=codec_name",
		"-of", "default=noprint_wrappers=1:nokey=1",
		absPath,
	).Output()
	if err != nil {
		return false
	}
	return strings.TrimSpace(string(out)) == "h264"
}

func handleTranscodeVideo(c *gin.Context) {
	userID := c.GetString("userId")
	rel := c.Query("path")

	var absPath string
	if shareID, subpath, ok := parseSharedPath(rel); ok {
		_, abs, _, err := resolveSharedPath(shareID, subpath, userID)
		if err != nil {
			c.JSON(http.StatusForbidden, gin.H{"error": "Access denied"})
			return
		}
		absPath = abs
	} else {
		var err error
		absPath, err = getSafePath(userID, rel)
		if err != nil {
			c.JSON(http.StatusForbidden, gin.H{"error": "Access denied"})
			return
		}
	}

	if _, err := os.Stat(absPath); err != nil {
		c.JSON(http.StatusNotFound, gin.H{"error": "File not found"})
		return
	}

	mime, _ := mimetype.DetectFile(absPath)
	if mime != nil {
		mt := mime.String()
		if mt == "video/webm" {
			c.Header("Content-Disposition", "inline")
			serveFileWithRanges(c, absPath)
			return
		}
		if mt == "video/mp4" && isH264(absPath) {
			c.Header("Content-Disposition", "inline")
			serveFileWithRanges(c, absPath)
			return
		}
	}

	if _, lookErr := exec.LookPath("ffmpeg"); lookErr != nil {
		c.JSON(http.StatusNotImplemented, gin.H{"error": "Transcoding not available"})
		return
	}

	c.Header("Content-Type", "video/mp4")
	c.Header("Cache-Control", "no-store")
	c.Writer.WriteHeader(http.StatusOK)

	cmd := exec.CommandContext(c.Request.Context(), "ffmpeg",
		"-i", absPath,
		"-c:v", "libx264", "-preset", "fast", "-crf", "23",
		"-c:a", "aac", "-b:a", "128k",
		"-movflags", "frag_keyframe+empty_moov",
		"-f", "mp4", "pipe:1",
	)
	cmd.Stdout = c.Writer
	cmd.Stderr = io.Discard
	if err := cmd.Run(); err != nil {
		log.Printf("transcode: %v", err)
	}
}

func handlePublicTranscode(c *gin.Context) {
	shareID := c.Param("id")

	mu.RLock()
	var found *ShareEntry
	for i := range shares {
		if shares[i].ID == shareID {
			found = &shares[i]
			break
		}
	}
	mu.RUnlock()

	if found == nil || (found.ExpiresAt > 0 && time.Now().Unix() > found.ExpiresAt) {
		c.JSON(http.StatusGone, gin.H{"error": "Invalid link"})
		return
	}
	if found.PasswordHash != "" {
		provided := c.GetHeader("X-Share-Password")
		if provided == "" {
			provided = c.Query("p")
		}
		if !verifyPassword(found.PasswordHash, provided) {
			c.JSON(http.StatusUnauthorized, gin.H{"error": "Password required"})
			return
		}
	}

	absPath, pathErr := getSafePath(found.UserID, found.FilePath)
	if pathErr != nil {
		c.JSON(http.StatusForbidden, gin.H{"error": "Access denied"})
		return
	}
	info, err := os.Stat(absPath)
	if err != nil {
		c.JSON(http.StatusNotFound, gin.H{"error": "File not found"})
		return
	}

	targetPath := absPath
	if info.IsDir() {
		relPath := c.Query("path")
		if relPath == "" {
			c.JSON(http.StatusBadRequest, gin.H{"error": "path required for directory share"})
			return
		}
		targetPath = filepath.Join(absPath, filepath.Clean(relPath))
		if !strings.HasPrefix(targetPath+string(os.PathSeparator), absPath+string(os.PathSeparator)) {
			c.JSON(http.StatusForbidden, gin.H{"error": "Access denied"})
			return
		}
		fi, fiErr := os.Stat(targetPath)
		if fiErr != nil || fi.IsDir() {
			c.JSON(http.StatusNotFound, gin.H{"error": "File not found"})
			return
		}
	}

	mime, _ := mimetype.DetectFile(targetPath)
	if mime != nil {
		mt := mime.String()
		if mt == "video/webm" {
			c.Header("Content-Disposition", "inline")
			serveFileWithRanges(c, targetPath)
			return
		}
		if mt == "video/mp4" && isH264(targetPath) {
			c.Header("Content-Disposition", "inline")
			serveFileWithRanges(c, targetPath)
			return
		}
	}

	if _, lookErr := exec.LookPath("ffmpeg"); lookErr != nil {
		c.JSON(http.StatusNotImplemented, gin.H{"error": "Transcoding not available"})
		return
	}

	c.Header("Content-Type", "video/mp4")
	c.Header("Cache-Control", "no-store")
	c.Writer.WriteHeader(http.StatusOK)

	cmd := exec.CommandContext(c.Request.Context(), "ffmpeg",
		"-i", targetPath,
		"-c:v", "libx264", "-preset", "fast", "-crf", "23",
		"-c:a", "aac", "-b:a", "128k",
		"-movflags", "frag_keyframe+empty_moov",
		"-f", "mp4", "pipe:1",
	)
	cmd.Stdout = c.Writer
	cmd.Stderr = io.Discard
	if err := cmd.Run(); err != nil {
		log.Printf("public transcode: %v", err)
	}
}

func handleDownloadZip(c *gin.Context) {
	userID := c.GetString("userId")
	pathsParam := c.Query("paths")

	var relPaths []string
	if err := json.Unmarshal([]byte(pathsParam), &relPaths); err != nil || len(relPaths) == 0 {
		c.JSON(http.StatusBadRequest, gin.H{"error": "Invalid paths"})
		return
	}

	c.Header("Content-Type", "application/zip")
	c.Header("Content-Disposition", `attachment; filename="download.zip"`)

	zw := zip.NewWriter(c.Writer)
	defer zw.Close()

	for _, rel := range relPaths {
		absPath, err := getSafePath(userID, rel)
		if err != nil {
			continue
		}
		info, err := os.Stat(absPath)
		if err != nil {
			continue
		}
		if info.IsDir() {
			filepath.Walk(absPath, func(path string, fi os.FileInfo, err error) error {
				if err != nil || fi.IsDir() {
					return nil
				}
				entryName := filepath.ToSlash(strings.TrimPrefix(path, filepath.Join(dataDir, "files", userID)+string(os.PathSeparator)))
				w, err := zw.Create(entryName)
				if err != nil {
					return nil
				}
				f, err := os.Open(path)
				if err != nil {
					return nil
				}
				defer f.Close()
				io.Copy(w, f)
				return nil
			})
		} else {
			entryName := filepath.ToSlash(strings.TrimPrefix(absPath, filepath.Join(dataDir, "files", userID)+string(os.PathSeparator)))
			w, err := zw.Create(entryName)
			if err != nil {
				continue
			}
			f, err := os.Open(absPath)
			if err != nil {
				continue
			}
			io.Copy(w, f)
			f.Close()
		}
	}
}

func handleRecentFiles(c *gin.Context) {
	userID := c.GetString("userId")
	limitStr := c.DefaultQuery("limit", "20")
	limit, _ := strconv.Atoi(limitStr)
	if limit <= 0 || limit > 100 {
		limit = 20
	}

	baseDir := filepath.Join(dataDir, "files", userID)
	trashDir := filepath.Join(baseDir, ".trash")

	var items []FileItem
	filepath.Walk(baseDir, func(path string, info os.FileInfo, err error) error {
		if err != nil || info.IsDir() {
			return nil
		}
		if strings.HasPrefix(path, trashDir) {
			return nil
		}
		rel := strings.TrimPrefix(path, baseDir+string(os.PathSeparator))
		dir := filepath.ToSlash(filepath.Dir(rel))
		if dir == "." {
			dir = ""
		}
		items = append(items, FileItem{
			Name:    info.Name(),
			IsDir:   false,
			Size:    info.Size(),
			ModTime: info.ModTime().Unix(),
			Path:    dir,
		})
		return nil
	})

	sort.Slice(items, func(i, j int) bool {
		return items[i].ModTime > items[j].ModTime
	})
	if len(items) > limit {
		items = items[:limit]
	}

	c.JSON(http.StatusOK, items)
}

func handleWriteFile(c *gin.Context) {
	userID := c.GetString("userId")
	var body struct {
		Path    string `json:"path"`
		Content string `json:"content"`
	}
	c.BindJSON(&body)

	if len(body.Content) > 5*1024*1024 {
		c.JSON(http.StatusBadRequest, gin.H{"error": "Content too large (max 5MB)"})
		return
	}

	absPath, err := getSafePath(userID, body.Path)
	if err != nil {
		c.JSON(http.StatusForbidden, gin.H{"error": "Access denied"})
		return
	}

	if err := os.WriteFile(absPath, []byte(body.Content), 0644); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}
	go broadcastFileChange(userID)
	c.JSON(http.StatusOK, gin.H{"message": "ok"})
}

// ── Chunked Upload Handlers ───────────────────────────────────────────────────

func handleUploadBegin(c *gin.Context) {
	userID := c.GetString("userId")
	var body struct {
		Filename string `json:"filename"`
		Size     int64  `json:"size"`
		Path     string `json:"path"`
	}
	if err := c.BindJSON(&body); err != nil || body.Filename == "" {
		c.JSON(http.StatusBadRequest, gin.H{"error": "Invalid request"})
		return
	}

	mu.RLock()
	user := getUserByID(userID)
	mu.RUnlock()
	if user == nil {
		c.JSON(http.StatusUnauthorized, gin.H{"error": "User not found"})
		return
	}
	active, _ := getUserStorageUsage(userID)
	if user.StorageLimit > 0 && active+body.Size > user.StorageLimit {
		c.JSON(http.StatusForbidden, gin.H{"error": "Storage quota exceeded"})
		return
	}
	if demoInstanceFull() {
		c.JSON(http.StatusInsufficientStorage, gin.H{"error": "Demo storage is full. Please try again later."})
		return
	}

	uploadID := generateID()
	tmpPath := filepath.Join(uploadsDir, uploadID+".tmp")

	f, err := os.Create(tmpPath)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "Failed to create temp file"})
		return
	}
	f.Close()

	pendingUploadsMu.Lock()
	pendingUploads[uploadID] = &PendingUpload{
		ID:       uploadID,
		UserID:   userID,
		DestPath: body.Path,
		Filename: filepath.Clean(body.Filename),
		TempPath: tmpPath,
		Size:     body.Size,
	}
	pendingUploadsMu.Unlock()

	db.Exec(
		"INSERT OR REPLACE INTO pending_uploads (id, user_id, dest_path, filename, temp_path, size, current_offset, created_at) VALUES (?,?,?,?,?,?,0,?)",
		uploadID, userID, body.Path, filepath.Clean(body.Filename), tmpPath, body.Size, time.Now().Unix(),
	)

	c.JSON(http.StatusOK, gin.H{"uploadId": uploadID})
}

func handleUploadChunk(c *gin.Context) {
	userID := c.GetString("userId")
	uploadID := c.Param("uploadId")

	pendingUploadsMu.Lock()
	upload, ok := pendingUploads[uploadID]
	pendingUploadsMu.Unlock()

	if !ok || upload.UserID != userID {
		c.JSON(http.StatusNotFound, gin.H{"error": "Upload not found"})
		return
	}

	offsetStr := c.GetHeader("Upload-Offset")
	offset, err := strconv.ParseInt(offsetStr, 10, 64)
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "Invalid Upload-Offset header"})
		return
	}

	f, err := os.OpenFile(upload.TempPath, os.O_WRONLY, 0644)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "Failed to open temp file"})
		return
	}
	defer f.Close()

	if _, err := f.Seek(offset, io.SeekStart); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "Seek failed"})
		return
	}

	n, err := io.Copy(f, c.Request.Body)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "Write failed"})
		return
	}

	newOffset := offset + n
	pendingUploadsMu.Lock()
	if up, ok := pendingUploads[uploadID]; ok {
		up.CurrentOffset = newOffset
	}
	pendingUploadsMu.Unlock()
	db.Exec("UPDATE pending_uploads SET current_offset=? WHERE id=?", newOffset, uploadID)

	c.JSON(http.StatusOK, gin.H{"offset": newOffset})
}

func handleUploadComplete(c *gin.Context) {
	userID := c.GetString("userId")
	uploadID := c.Param("uploadId")

	pendingUploadsMu.Lock()
	upload, ok := pendingUploads[uploadID]
	if ok {
		delete(pendingUploads, uploadID)
	}
	pendingUploadsMu.Unlock()

	if !ok || upload.UserID != userID {
		c.JSON(http.StatusNotFound, gin.H{"error": "Upload not found"})
		return
	}

	destRel := filepath.Join(upload.DestPath, upload.Filename)
	absTarget, err := getSafePath(userID, destRel)
	if err != nil {
		os.Remove(upload.TempPath)
		c.JSON(http.StatusForbidden, gin.H{"error": "Access denied"})
		return
	}

	if err := os.MkdirAll(filepath.Dir(absTarget), 0755); err != nil {
		os.Remove(upload.TempPath)
		c.JSON(http.StatusInternalServerError, gin.H{"error": "Failed to create directory"})
		return
	}

	if err := os.Rename(upload.TempPath, absTarget); err != nil {
		if err2 := copyFile(upload.TempPath, absTarget); err2 != nil {
			os.Remove(upload.TempPath)
			c.JSON(http.StatusInternalServerError, gin.H{"error": "Failed to finalize upload"})
			return
		}
		os.Remove(upload.TempPath)
	}

	// Generate thumbnail asynchronously for video/audio
	mt, _ := mimetype.DetectFile(absTarget)
	if mt != nil && (strings.HasPrefix(mt.String(), "video/") || strings.HasPrefix(mt.String(), "audio/")) {
		go getOrCreateThumb(absTarget, userID, destRel)
	}
	go indexFileContent(userID, destRel, absTarget)

	mu.RLock()
	user := getUserByID(userID)
	mu.RUnlock()
	if user != nil {
		addLog(user.Username, "UPLOAD", "info", "Uploaded (chunked): "+upload.Filename)
	}
	logActivity(userID, "upload_chunked", destRel, upload.Filename)
	db.Exec("DELETE FROM pending_uploads WHERE id=?", uploadID)

	go broadcastFileChange(userID)
	c.JSON(http.StatusOK, gin.H{"message": "ok"})
}

// ── Upload Status / Folder Shares / Tags / Activity / Users ──────────────────

func handleGetUploadStatus(c *gin.Context) {
	userID := c.GetString("userId")
	uploadID := c.Param("uploadId")

	pendingUploadsMu.Lock()
	upload, ok := pendingUploads[uploadID]
	pendingUploadsMu.Unlock()

	if !ok || upload.UserID != userID {
		c.JSON(http.StatusNotFound, gin.H{"error": "Upload not found"})
		return
	}
	c.JSON(http.StatusOK, gin.H{
		"uploadId":      upload.ID,
		"filename":      upload.Filename,
		"size":          upload.Size,
		"currentOffset": upload.CurrentOffset,
	})
}

func handleListFolderShares(c *gin.Context) {
	userID := c.GetString("userId")

	rows, err := db.Query(`
		SELECT fs.id, fs.owner_id, fs.owner_path, fs.shared_with_id, fs.permission, fs.created_at,
		       u_owner.username, u_with.username
		FROM folder_shares fs
		JOIN users u_owner ON fs.owner_id = u_owner.id
		JOIN users u_with  ON fs.shared_with_id = u_with.id
		WHERE fs.owner_id = ? OR fs.shared_with_id = ?`, userID, userID)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}
	defer rows.Close()

	var shares []FolderShare
	for rows.Next() {
		var s FolderShare
		rows.Scan(&s.ID, &s.OwnerID, &s.OwnerPath, &s.SharedWithID, &s.Permission, &s.CreatedAt,
			&s.OwnerName, &s.SharedWithName)
		shares = append(shares, s)
	}
	if shares == nil {
		shares = []FolderShare{}
	}
	c.JSON(http.StatusOK, shares)
}

func handleCreateFolderShare(c *gin.Context) {
	userID := c.GetString("userId")
	if u := getUserByID(userID); u != nil && u.DemoExpiresAt > 0 {
		c.JSON(http.StatusForbidden, gin.H{"error": "Sharing is disabled on the demo instance."})
		return
	}
	var body struct {
		Path             string `json:"path"`
		SharedWithUser   string `json:"sharedWithUsername"`
		Permission       string `json:"permission"`
	}
	if err := c.BindJSON(&body); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "Invalid request"})
		return
	}
	if body.Permission != "read" && body.Permission != "write" {
		body.Permission = "read"
	}

	// Verify path is valid
	if _, err := getSafePath(userID, body.Path); err != nil {
		c.JSON(http.StatusForbidden, gin.H{"error": "Access denied"})
		return
	}

	// Look up target user
	var targetID string
	err := db.QueryRow("SELECT id FROM users WHERE username=?", body.SharedWithUser).Scan(&targetID)
	if err != nil {
		c.JSON(http.StatusNotFound, gin.H{"error": "User not found"})
		return
	}
	if targetID == userID {
		c.JSON(http.StatusBadRequest, gin.H{"error": "Cannot share with yourself"})
		return
	}

	shareID := generateID()
	_, err = db.Exec(
		"INSERT INTO folder_shares (id, owner_id, owner_path, shared_with_id, permission, created_at) VALUES (?,?,?,?,?,?)",
		shareID, userID, body.Path, targetID, body.Permission, time.Now().Unix(),
	)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}
	logActivity(userID, "share_create", body.Path, body.SharedWithUser)
	go broadcastFileChange(targetID)
	c.JSON(http.StatusOK, gin.H{"id": shareID})
}

func handleDeleteFolderShare(c *gin.Context) {
	userID := c.GetString("userId")
	shareID := c.Param("id")

	var ownerID, sharedWithID string
	err := db.QueryRow("SELECT owner_id, shared_with_id FROM folder_shares WHERE id=?", shareID).
		Scan(&ownerID, &sharedWithID)
	if err != nil {
		c.JSON(http.StatusNotFound, gin.H{"error": "Share not found"})
		return
	}
	// Only owner or the recipient can remove the share
	if userID != ownerID && userID != sharedWithID {
		c.JSON(http.StatusForbidden, gin.H{"error": "Access denied"})
		return
	}
	db.Exec("DELETE FROM folder_shares WHERE id=?", shareID)
	logActivity(userID, "share_delete", "", shareID)
	go broadcastFileChange(sharedWithID)
	c.JSON(http.StatusOK, gin.H{"message": "ok"})
}

func handleListUsernames(c *gin.Context) {
	userID := c.GetString("userId")
	rows, err := db.Query("SELECT id, username FROM users WHERE id != ?", userID)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}
	defer rows.Close()
	type UserEntry struct {
		ID       string `json:"id"`
		Username string `json:"username"`
	}
	var result []UserEntry
	for rows.Next() {
		var e UserEntry
		rows.Scan(&e.ID, &e.Username)
		result = append(result, e)
	}
	if result == nil {
		result = []UserEntry{}
	}
	c.JSON(http.StatusOK, result)
}

func handleAddTag(c *gin.Context) {
	userID := c.GetString("userId")
	var body struct {
		Path string `json:"path"`
		Tag  string `json:"tag"`
	}
	if err := c.BindJSON(&body); err != nil || body.Tag == "" || body.Path == "" {
		c.JSON(http.StatusBadRequest, gin.H{"error": "Invalid request"})
		return
	}
	tag := strings.TrimSpace(strings.ToLower(body.Tag))
	if len(tag) > 50 {
		tag = tag[:50]
	}
	fp := strings.TrimPrefix(filepath.ToSlash(body.Path), "/")
	db.Exec("INSERT OR IGNORE INTO file_tags (user_id, file_path, tag) VALUES (?,?,?)", userID, fp, tag)
	c.JSON(http.StatusOK, gin.H{"message": "ok"})
}

func handleRemoveTag(c *gin.Context) {
	userID := c.GetString("userId")
	var body struct {
		Path string `json:"path"`
		Tag  string `json:"tag"`
	}
	if err := c.BindJSON(&body); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "Invalid request"})
		return
	}
	fp := strings.TrimPrefix(filepath.ToSlash(body.Path), "/")
	db.Exec("DELETE FROM file_tags WHERE user_id=? AND file_path=? AND tag=?", userID, fp, body.Tag)
	c.JSON(http.StatusOK, gin.H{"message": "ok"})
}

func handleListAllTags(c *gin.Context) {
	userID := c.GetString("userId")
	rows, err := db.Query("SELECT DISTINCT tag FROM file_tags WHERE user_id=? ORDER BY tag", userID)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}
	defer rows.Close()
	var tags []string
	for rows.Next() {
		var t string
		rows.Scan(&t)
		tags = append(tags, t)
	}
	if tags == nil {
		tags = []string{}
	}
	c.JSON(http.StatusOK, tags)
}

func handleTaggedFiles(c *gin.Context) {
	userID := c.GetString("userId")
	tag := c.Query("tag")
	if tag == "" {
		c.JSON(http.StatusBadRequest, gin.H{"error": "tag required"})
		return
	}

	// IMPORTANT: the DB pool is capped at 1 connection (SetMaxOpenConns(1)). We must fully
	// read and CLOSE each result set before issuing the next query — a nested db.Query while
	// an outer cursor is still open deadlocks (the nested query waits forever for the single
	// connection the outer cursor holds), which silently wedges the whole backend.

	// 1) Collect the file paths carrying this tag, then close the cursor.
	paths := make([]string, 0)
	rows, err := db.Query("SELECT file_path FROM file_tags WHERE user_id=? AND tag=?", userID, tag)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}
	for rows.Next() {
		var fp string
		if err := rows.Scan(&fp); err == nil {
			paths = append(paths, fp)
		}
	}
	rows.Close()

	// 2) Load ALL tags for this user in one pass, grouped by file path (cursor fully drained).
	tagsByPath := make(map[string][]string)
	tagRows, err := db.Query("SELECT file_path, tag FROM file_tags WHERE user_id=?", userID)
	if err == nil {
		for tagRows.Next() {
			var fp, t string
			if err := tagRows.Scan(&fp, &t); err == nil {
				tagsByPath[fp] = append(tagsByPath[fp], t)
			}
		}
		tagRows.Close()
	}

	// 3) Build the response from the filesystem — no DB access in this loop.
	items := make([]FileItem, 0, len(paths))
	for _, fp := range paths {
		abs, err := getSafePath(userID, fp)
		if err != nil {
			continue
		}
		info, err := os.Stat(abs)
		if err != nil {
			continue
		}
		items = append(items, FileItem{
			Name:    info.Name(),
			IsDir:   info.IsDir(),
			Size:    info.Size(),
			ModTime: info.ModTime().Unix(),
			Path:    fp,
			Tags:    tagsByPath[fp],
		})
	}
	c.JSON(http.StatusOK, items)
}

func handleActivity(c *gin.Context) {
	userID := c.GetString("userId")
	limitStr := c.DefaultQuery("limit", "50")
	limit, _ := strconv.Atoi(limitStr)
	if limit <= 0 || limit > 200 {
		limit = 50
	}
	rows, err := db.Query(
		"SELECT action, path, details, created_at FROM activity_log WHERE user_id=? ORDER BY created_at DESC LIMIT ?",
		userID, limit,
	)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}
	defer rows.Close()
	var entries []ActivityEntry
	for rows.Next() {
		var e ActivityEntry
		rows.Scan(&e.Action, &e.Path, &e.Details, &e.CreatedAt)
		entries = append(entries, e)
	}
	if entries == nil {
		entries = []ActivityEntry{}
	}
	c.JSON(http.StatusOK, entries)
}

// ── API Token Handlers ────────────────────────────────────────────────────────

func handleListTokens(c *gin.Context) {
	userID := c.GetString("userId")
	rows, err := db.Query("SELECT id, name, created_at, last_used, expires_at FROM api_tokens WHERE user_id=? ORDER BY created_at DESC", userID)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}
	defer rows.Close()
	tokens := []APIToken{}
	for rows.Next() {
		var t APIToken
		rows.Scan(&t.ID, &t.Name, &t.CreatedAt, &t.LastUsed, &t.ExpiresAt)
		tokens = append(tokens, t)
	}
	c.JSON(http.StatusOK, tokens)
}

func handleCreateToken(c *gin.Context) {
	userID := c.GetString("userId")
	if u := getUserByID(userID); u != nil && u.DemoExpiresAt > 0 {
		c.JSON(http.StatusForbidden, gin.H{"error": "API tokens are disabled on the demo instance."})
		return
	}
	var body struct {
		Name      string `json:"name"`
		ExpiryDays int   `json:"expiryDays"`
	}
	if err := c.BindJSON(&body); err != nil || strings.TrimSpace(body.Name) == "" {
		c.JSON(http.StatusBadRequest, gin.H{"error": "name required"})
		return
	}
	rawBytes := make([]byte, 32)
	rand.Read(rawBytes)
	raw := "hc_" + hex.EncodeToString(rawBytes)
	h := sha256.Sum256([]byte(raw))
	hash := hex.EncodeToString(h[:])
	id := generateID()
	now := time.Now().Unix()
	var expiresAt int64
	if body.ExpiryDays > 0 {
		expiresAt = now + int64(body.ExpiryDays)*86400
	}
	if _, err := db.Exec("INSERT INTO api_tokens (id, user_id, name, token_hash, created_at, last_used, expires_at) VALUES (?,?,?,?,?,0,?)",
		id, userID, body.Name, hash, now, expiresAt); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}
	apiTokenCacheMu.Lock()
	apiTokenCache[hash] = userID
	apiTokenCacheMu.Unlock()
	c.JSON(http.StatusOK, gin.H{"id": id, "name": body.Name, "token": raw, "createdAt": now, "expiresAt": expiresAt})
}

func handleDeleteToken(c *gin.Context) {
	userID := c.GetString("userId")
	id := c.Param("id")
	var hash string
	if err := db.QueryRow("SELECT token_hash FROM api_tokens WHERE id=? AND user_id=?", id, userID).Scan(&hash); err != nil {
		c.JSON(http.StatusNotFound, gin.H{"error": "Not found"})
		return
	}
	db.Exec("DELETE FROM api_tokens WHERE id=?", id)
	apiTokenCacheMu.Lock()
	delete(apiTokenCache, hash)
	apiTokenCacheMu.Unlock()
	c.JSON(http.StatusOK, gin.H{"message": "ok"})
}

// ── Upload Link Handlers ──────────────────────────────────────────────────────

func loadUploadLinks() {
	rows, err := db.Query("SELECT id, user_id, dest_path, label, expires_at, password_hash, max_file_mb, created_at FROM upload_links")
	if err != nil {
		return
	}
	defer rows.Close()
	uploadLinksMu.Lock()
	defer uploadLinksMu.Unlock()
	uploadLinks = nil
	for rows.Next() {
		var l UploadLink
		if rows.Scan(&l.ID, &l.UserID, &l.DestPath, &l.Label, &l.ExpiresAt, &l.PasswordHash, &l.MaxFileMB, &l.CreatedAt) == nil {
			l.HasPassword = l.PasswordHash != ""
			uploadLinks = append(uploadLinks, l)
		}
	}
}

func handleListUploadLinks(c *gin.Context) {
	userID := c.GetString("userId")
	uploadLinksMu.RLock()
	defer uploadLinksMu.RUnlock()
	result := []UploadLink{}
	for _, l := range uploadLinks {
		if l.UserID == userID {
			result = append(result, l)
		}
	}
	c.JSON(http.StatusOK, result)
}

func handleCreateUploadLink(c *gin.Context) {
	userID := c.GetString("userId")
	if u := getUserByID(userID); u != nil && u.DemoExpiresAt > 0 {
		c.JSON(http.StatusForbidden, gin.H{"error": "Upload links are disabled on the demo instance."})
		return
	}
	var body struct {
		DestPath   string `json:"destPath"`
		Label      string `json:"label"`
		ExpiryDays int    `json:"expiryDays"`
		Password   string `json:"password"`
		MaxFileMB  int    `json:"maxFileMB"`
	}
	if err := c.BindJSON(&body); err != nil || strings.TrimSpace(body.DestPath) == "" {
		c.JSON(http.StatusBadRequest, gin.H{"error": "destPath required"})
		return
	}
	if _, err := getSafePath(userID, body.DestPath); err != nil {
		c.JSON(http.StatusForbidden, gin.H{"error": "invalid path"})
		return
	}
	id := generateID()
	now := time.Now().Unix()
	var expiresAt int64
	if body.ExpiryDays > 0 {
		expiresAt = now + int64(body.ExpiryDays)*86400
	}
	var pwHash string
	if body.Password != "" {
		pwHash = hashPassword(body.Password)
	}
	link := UploadLink{
		ID: id, UserID: userID, DestPath: body.DestPath, Label: body.Label,
		ExpiresAt: expiresAt, PasswordHash: pwHash, HasPassword: pwHash != "",
		MaxFileMB: body.MaxFileMB, CreatedAt: now,
	}
	if _, err := db.Exec("INSERT INTO upload_links (id, user_id, dest_path, label, expires_at, password_hash, max_file_mb, created_at) VALUES (?,?,?,?,?,?,?,?)",
		id, userID, body.DestPath, body.Label, expiresAt, pwHash, body.MaxFileMB, now); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}
	uploadLinksMu.Lock()
	uploadLinks = append(uploadLinks, link)
	uploadLinksMu.Unlock()
	c.JSON(http.StatusOK, link)
}

func handleDeleteUploadLink(c *gin.Context) {
	userID := c.GetString("userId")
	id := c.Param("id")
	res, err := db.Exec("DELETE FROM upload_links WHERE id=? AND user_id=?", id, userID)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}
	if n, _ := res.RowsAffected(); n == 0 {
		c.JSON(http.StatusNotFound, gin.H{"error": "Not found"})
		return
	}
	uploadLinksMu.Lock()
	for i, l := range uploadLinks {
		if l.ID == id {
			uploadLinks = append(uploadLinks[:i], uploadLinks[i+1:]...)
			break
		}
	}
	uploadLinksMu.Unlock()
	c.JSON(http.StatusOK, gin.H{"message": "ok"})
}

func handleExtendUploadLink(c *gin.Context) {
	userID := c.GetString("userId")
	id := c.Param("id")
	var body struct {
		AddDays int `json:"addDays"`
	}
	c.BindJSON(&body)
	if body.AddDays == 0 {
		c.JSON(http.StatusBadRequest, gin.H{"error": "addDays must be non-zero"})
		return
	}
	uploadLinksMu.Lock()
	defer uploadLinksMu.Unlock()
	for i := range uploadLinks {
		if uploadLinks[i].ID == id && uploadLinks[i].UserID == userID {
			var newExpiry int64
			if body.AddDays < 0 {
				newExpiry = 0
			} else {
				base := uploadLinks[i].ExpiresAt
				if base == 0 || base < time.Now().Unix() {
					base = time.Now().Unix()
				}
				newExpiry = base + int64(body.AddDays)*24*3600
			}
			if _, err := db.Exec("UPDATE upload_links SET expires_at=? WHERE id=? AND user_id=?", newExpiry, id, userID); err != nil {
				c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
				return
			}
			uploadLinks[i].ExpiresAt = newExpiry
			c.JSON(http.StatusOK, gin.H{"expiresAt": newExpiry})
			return
		}
	}
	c.JSON(http.StatusNotFound, gin.H{"error": "upload link not found"})
}

func handlePublicUploadMeta(c *gin.Context) {
	id := c.Param("id")
	uploadLinksMu.RLock()
	defer uploadLinksMu.RUnlock()
	for _, l := range uploadLinks {
		if l.ID == id {
			if l.ExpiresAt > 0 && time.Now().Unix() > l.ExpiresAt {
				c.JSON(http.StatusGone, gin.H{"error": "Link expired"})
				return
			}
			c.JSON(http.StatusOK, gin.H{
				"label":      l.Label,
				"hasPassword": l.HasPassword,
				"maxFileMB":  l.MaxFileMB,
			})
			return
		}
	}
	c.JSON(http.StatusNotFound, gin.H{"error": "Not found"})
}

func handlePublicUpload(c *gin.Context) {
	id := c.Param("id")
	uploadLinksMu.RLock()
	var link *UploadLink
	for i := range uploadLinks {
		if uploadLinks[i].ID == id {
			cp := uploadLinks[i]
			link = &cp
			break
		}
	}
	uploadLinksMu.RUnlock()
	if link == nil {
		c.JSON(http.StatusNotFound, gin.H{"error": "Not found"})
		return
	}
	if link.ExpiresAt > 0 && time.Now().Unix() > link.ExpiresAt {
		c.JSON(http.StatusGone, gin.H{"error": "Link expired"})
		return
	}
	if link.HasPassword {
		provided := c.PostForm("password")
		if !verifyPassword(link.PasswordHash, provided) {
			c.JSON(http.StatusUnauthorized, gin.H{"error": "Wrong password"})
			return
		}
	}
	form, err := c.MultipartForm()
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "Bad request"})
		return
	}
	files := form.File["files"]
	if len(files) == 0 {
		c.JSON(http.StatusBadRequest, gin.H{"error": "No files"})
		return
	}
	destDir, err := getSafePath(link.UserID, link.DestPath)
	if err != nil {
		c.JSON(http.StatusForbidden, gin.H{"error": "Invalid dest"})
		return
	}
	if err := os.MkdirAll(destDir, 0755); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}
	for _, fh := range files {
		if link.MaxFileMB > 0 && fh.Size > int64(link.MaxFileMB)*1024*1024 {
			c.JSON(http.StatusRequestEntityTooLarge, gin.H{"error": "File too large"})
			return
		}
		name := filepath.Base(fh.Filename)
		dest := filepath.Join(destDir, name)
		// resolve collision
		if _, err := os.Stat(dest); err == nil {
			ext := filepath.Ext(name)
			base := strings.TrimSuffix(name, ext)
			for i := 1; ; i++ {
				candidate := filepath.Join(destDir, fmt.Sprintf("%s_%d%s", base, i, ext))
				if _, err := os.Stat(candidate); err != nil {
					dest = candidate
					break
				}
			}
		}
		src, err := fh.Open()
		if err != nil {
			continue
		}
		out, err := os.Create(dest)
		if err != nil {
			src.Close()
			continue
		}
		io.Copy(out, src)
		out.Close()
		src.Close()
	}
	go broadcastFileChange(link.UserID)
	c.JSON(http.StatusOK, gin.H{"message": "ok"})
}

// ── WebDAV Handler ────────────────────────────────────────────────────────────

type statusCapture struct {
	http.ResponseWriter
	status int
}

func (sc *statusCapture) WriteHeader(code int) {
	sc.status = code
	sc.ResponseWriter.WriteHeader(code)
}

func makeWebDAVHandler() http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		username, password, ok := r.BasicAuth()
		if !ok || !strings.HasPrefix(password, "hc_") {
			w.Header().Set("WWW-Authenticate", `Basic realm="Holy Nimbus WebDAV"`)
			http.Error(w, "Unauthorized", http.StatusUnauthorized)
			return
		}
		userID, _, tokenOk := lookupAPIToken(password)
		if !tokenOk {
			w.Header().Set("WWW-Authenticate", `Basic realm="Holy Nimbus WebDAV"`)
			http.Error(w, "Unauthorized", http.StatusUnauthorized)
			return
		}
		// Verify username matches
		mu.RLock()
		u := getUserByID(userID)
		mu.RUnlock()
		if u == nil || u.Username != username {
			w.Header().Set("WWW-Authenticate", `Basic realm="Holy Nimbus WebDAV"`)
			http.Error(w, "Unauthorized", http.StatusUnauthorized)
			return
		}
		userDir := filepath.Join(dataDir, "files", userID)
		lockSys, _ := webdavLocks.LoadOrStore(userID, webdav.NewMemLS())
		handler := &webdav.Handler{
			Prefix:     "/webdav",
			FileSystem: webdav.Dir(userDir),
			LockSystem: lockSys.(webdav.LockSystem),
		}
		sc := &statusCapture{ResponseWriter: w, status: http.StatusOK}
		handler.ServeHTTP(sc, r)
		method := r.Method
		if sc.status < 400 && (method == "PUT" || method == "DELETE" || method == "MKCOL" || method == "MOVE" || method == "COPY") {
			go broadcastFileChange(userID)
		}
	})
}

// ── Admin Handlers ────────────────────────────────────────────────────────────

func handleAdminUsers(c *gin.Context) {
	mu.RLock()
	defer mu.RUnlock()

	records := make([]UserRecord, 0, len(users))
	for _, u := range users {
		if u.DemoExpiresAt > 0 {
			continue // hide ephemeral demo accounts from admin view
		}
		active, trash := getUserStorageUsage(u.ID)
		records = append(records, UserRecord{
			ID:           u.ID,
			Username:     u.Username,
			IsAdmin:      u.IsAdmin,
			IsApproved:   u.IsApproved,
			StorageLimit: u.StorageLimit,
			UsedStorage:  active,
			TrashUsed:    trash,
		})
	}
	c.JSON(http.StatusOK, records)
}

func handleAdminUpdateUser(c *gin.Context) {
	targetID := c.Param("id")
	var body struct {
		IsAdmin      bool  `json:"isAdmin"`
		StorageLimit int64 `json:"storageLimit"`
	}
	c.BindJSON(&body)

	mu.Lock()
	defer mu.Unlock()

	for i := range users {
		if users[i].ID == targetID {
			users[i].IsAdmin = body.IsAdmin
			users[i].StorageLimit = body.StorageLimit
			saveUsers()
			addLog("admin", "USER_UPDATE", "info", "Status updated: "+users[i].Username)
			c.JSON(http.StatusOK, gin.H{"message": "ok"})
			return
		}
	}
	c.JSON(http.StatusNotFound, gin.H{"error": "User not found"})
}

func handleAdminDeleteUser(c *gin.Context) {
	targetID := c.Param("id")

	mu.Lock()
	defer mu.Unlock()

	for i, u := range users {
		if u.ID == targetID {
			users = append(users[:i], users[i+1:]...)
			os.RemoveAll(filepath.Join(dataDir, "files", targetID))
			saveUsers()
			// Revoke all API tokens so the deleted user can't re-authenticate.
			rows, _ := db.Query("SELECT token_hash FROM api_tokens WHERE user_id=?", targetID)
			var hashes []string
			for rows != nil && rows.Next() {
				var h string
				rows.Scan(&h)
				hashes = append(hashes, h)
			}
			if rows != nil {
				rows.Close()
			}
			db.Exec("DELETE FROM api_tokens WHERE user_id=?", targetID)
			apiTokenCacheMu.Lock()
			for _, h := range hashes {
				delete(apiTokenCache, h)
			}
			apiTokenCacheMu.Unlock()
			addLog("admin", "DELETE_USER", "info", "Deleted user ID: "+targetID)
			c.JSON(http.StatusOK, gin.H{"message": "ok"})
			return
		}
	}
	c.JSON(http.StatusNotFound, gin.H{"error": "User not found"})
}

func handleAdminApproveUser(c *gin.Context) {
	targetID := c.Param("id")
	var body struct {
		IsApproved bool `json:"isApproved"`
	}
	c.BindJSON(&body)

	mu.Lock()
	defer mu.Unlock()

	for i := range users {
		if users[i].ID == targetID {
			users[i].IsApproved = body.IsApproved
			saveUsers()
			addLog("admin", "APPROVE_USER", "info", "Status updated: "+users[i].Username)
			c.JSON(http.StatusOK, gin.H{"message": "ok"})
			return
		}
	}
	c.JSON(http.StatusNotFound, gin.H{"error": "User not found"})
}

func handleAdminLogs(c *gin.Context) {
	logMu.Lock()
	defer logMu.Unlock()
	c.JSON(http.StatusOK, logs)
}

func handleAdminStorageBreakdown(c *gin.Context) {
	mu.RLock()
	usersCopy := make([]User, len(users))
	copy(usersCopy, users)
	mu.RUnlock()

	var active, trash int64
	for _, u := range usersCopy {
		a, t := getUserStorageUsage(u.ID)
		active += a
		trash += t
	}
	c.JSON(http.StatusOK, gin.H{"active": active, "trash": trash})
}

func handleAdminSystemStats(c *gin.Context) {
	var stat syscallStatfs
	if err := getStatfs(dataDir, &stat); err != nil {
		used := dirSize(filepath.Join(dataDir, "files"))
		c.JSON(http.StatusOK, gin.H{"total": int64(1024 * 1024 * 1024 * 1024), "used": used})
		return
	}
	total := int64(stat.Blocks) * int64(stat.Bsize)
	free := int64(stat.Bfree) * int64(stat.Bsize)
	c.JSON(http.StatusOK, gin.H{"total": total, "used": total - free})
}

func handleAdminGetSettings(c *gin.Context) {
	settingsMu.RLock()
	defer settingsMu.RUnlock()
	c.JSON(http.StatusOK, settings)
}

func handleAdminUpdateSettings(c *gin.Context) {
	var body struct {
		TrashRetentionDays int `json:"trashRetentionDays"`
	}
	c.BindJSON(&body)
	settingsMu.Lock()
	settings.TrashRetentionDays = body.TrashRetentionDays
	settingsMu.Unlock()
	saveSettings()
	c.JSON(http.StatusOK, gin.H{"message": "ok"})
}

func handleDuplicates(c *gin.Context) {
	userID := c.GetString("userId")
	filesRoot := filepath.Join(dataDir, "files", userID)

	// Phase 1: group files by size (skip trash)
	sizeMap := map[int64][]string{}
	err := filepath.Walk(filesRoot, func(path string, info os.FileInfo, err error) error {
		if err != nil {
			return nil
		}
		if info.IsDir() {
			base := filepath.Base(path)
			if base == ".trash" {
				return filepath.SkipDir
			}
			return nil
		}
		rel, _ := filepath.Rel(filesRoot, path)
		sizeMap[info.Size()] = append(sizeMap[info.Size()], rel)
		return nil
	})
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "scan failed"})
		return
	}

	// Phase 2: hash only files that share a size
	type DuplicateFile struct {
		Path string `json:"path"`
		Hash string `json:"hash"`
		Size int64  `json:"size"`
	}
	type DuplicateGroup struct {
		Hash        string          `json:"hash"`
		Size        int64           `json:"size"`
		WastedBytes int64           `json:"wastedBytes"`
		Files       []DuplicateFile `json:"files"`
	}

	hashMap := map[string][]DuplicateFile{}
	for size, paths := range sizeMap {
		if len(paths) < 2 {
			continue
		}
		for _, rel := range paths {
			abs := filepath.Join(filesRoot, rel)
			f, err := os.Open(abs)
			if err != nil {
				continue
			}
			h := sha256.New()
			io.Copy(h, f)
			f.Close()
			hash := hex.EncodeToString(h.Sum(nil))
			hashMap[hash] = append(hashMap[hash], DuplicateFile{Path: rel, Hash: hash, Size: size})
		}
	}

	groups := []DuplicateGroup{}
	for hash, files := range hashMap {
		if len(files) < 2 {
			continue
		}
		groups = append(groups, DuplicateGroup{
			Hash:        hash,
			Size:        files[0].Size,
			WastedBytes: files[0].Size * int64(len(files)-1),
			Files:       files,
		})
	}
	sort.Slice(groups, func(i, j int) bool {
		return groups[i].WastedBytes > groups[j].WastedBytes
	})

	c.JSON(http.StatusOK, groups)
}

// ── Main ──────────────────────────────────────────────────────────────────────

func initSecrets() {
	secret := os.Getenv("SECRET_KEY")
	if secret == "" {
		log.Fatal("SECRET_KEY environment variable must be set")
	}
	jwtSecret = []byte(secret)
}

func main() {
	demoMode = os.Getenv("DEMO_MODE") == "true"
	if demoMode {
		capMB, _ := strconv.ParseInt(os.Getenv("DEMO_TOTAL_CAP_MB"), 10, 64)
		if capMB <= 0 {
			capMB = 100
		}
		demoCap = capMB * 1024 * 1024
	}
	initSecrets()
	os.MkdirAll(filepath.Join(dataDir, "files"), 0755)
	os.MkdirAll(thumbsDir, 0755)
	os.MkdirAll(uploadsDir, 0755)
	initDB()
	loadUsers()
	loadSettings()
	loadUploadLinks()
	loadAPITokenCache()
	loadPendingUploads()
	startTrashGC()
	if demoMode {
		startDemoGC()
		log.Println("demo mode enabled")
	}
	go reindexAllFiles()

	gin.SetMode(gin.ReleaseMode)
	r := gin.New()
	r.Use(gin.Recovery())
	// Custom access log that REDACTS the token / share-password query params so the
	// 7-day JWT (passed as ?token= on media endpoints) never lands in stdout/proxy logs.
	r.Use(gin.LoggerWithConfig(gin.LoggerConfig{
		Formatter: func(p gin.LogFormatterParams) string {
			path := p.Path
			if i := strings.IndexByte(path, '?'); i >= 0 {
				if u, err := url.Parse(path); err == nil {
					q := u.Query()
					for _, k := range []string{"token", "p", "password"} {
						if q.Has(k) {
							q.Set(k, "REDACTED")
						}
					}
					u.RawQuery = q.Encode()
					path = u.String()
				} else {
					path = path[:i] + "?[redacted]"
				}
			}
			return fmt.Sprintf("[GIN] %3d | %13v | %15s | %-7s %s\n",
				p.StatusCode, p.Latency, p.ClientIP, p.Method, path)
		},
	}))

	r.Use(func(c *gin.Context) {
		c.Header("Access-Control-Allow-Origin", "*")
		c.Header("Access-Control-Allow-Methods", "GET, POST, PUT, PATCH, DELETE, OPTIONS")
		c.Header("Access-Control-Allow-Headers", "Authorization, Content-Type, Upload-Offset")
		// Stop browsers MIME-sniffing served file bytes into an executable type.
		c.Header("X-Content-Type-Options", "nosniff")
		if c.Request.Method == "OPTIONS" {
			c.AbortWithStatus(http.StatusNoContent)
			return
		}
		c.Next()
	})

	// Public routes
	r.GET("/api/health", func(c *gin.Context) { c.JSON(http.StatusOK, gin.H{"status": "ok"}) })
	r.GET("/api/config", func(c *gin.Context) {
		name := os.Getenv("APP_NAME")
		if name == "" {
			name = "Holy Nimbus"
		}
		c.JSON(http.StatusOK, gin.H{"appName": name, "demoMode": demoMode})
	})
	r.POST("/api/login", authRateLimit(), handleLogin)
	r.POST("/api/register", authRateLimit(), handleRegister)
	r.GET("/api/public/share/:id", handlePublicShare)
	r.GET("/api/public/raw/:id", handlePublicRaw)
	r.GET("/api/public/transcode/:id", handlePublicTranscode)
	r.GET("/api/public/upload/:id", handlePublicUploadMeta)
	r.POST("/api/public/upload/:id", handlePublicUpload)

	// Authenticated routes
	auth := r.Group("/api", authMiddleware())
	{
		auth.GET("/events", handleSSE)
		auth.GET("/files", handleListFiles)
		auth.GET("/search", handleSearch)
		auth.GET("/files/raw", handleRawFile)
		auth.GET("/files/thumb", handleThumb)
		auth.GET("/files/transcode", handleTranscodeVideo)
		auth.POST("/upload", handleUpload)
		auth.POST("/upload/begin", handleUploadBegin)
		auth.PATCH("/upload/:uploadId", handleUploadChunk)
		auth.POST("/upload/:uploadId/complete", handleUploadComplete)
		auth.POST("/mkdir", handleMkdir)
		auth.POST("/rename", handleRename)
		auth.DELETE("/delete", handleDelete)
		auth.POST("/paste", handlePaste)
		auth.POST("/batch-rename", handleBatchRename)
		auth.GET("/storage-stats", handleStorageStats)
		auth.POST("/trash/empty", handleTrashEmpty)
		auth.POST("/trash/restore", handleTrashRestore)
		auth.POST("/trash/restore-all", handleTrashRestoreAll)
		auth.POST("/share/create", handleCreateShare)
		auth.GET("/shares", handleListShares)
		auth.PATCH("/shares/:id", handleExtendShare)
		auth.DELETE("/shares/:id", handleDeleteShare)
		auth.POST("/change-password", handleChangePassword)
		auth.GET("/totp/status", handleTOTPStatus)
		auth.POST("/totp/setup", handleTOTPSetup)
		auth.POST("/totp/verify", handleTOTPVerify)
		auth.POST("/totp/disable", handleTOTPDisable)
		auth.GET("/download/zip", handleDownloadZip)
		auth.GET("/files/recent", handleRecentFiles)
		auth.POST("/files/write", handleWriteFile)
		auth.GET("/tokens", handleListTokens)
		auth.POST("/tokens", handleCreateToken)
		auth.DELETE("/tokens/:id", handleDeleteToken)
		auth.GET("/upload-links", handleListUploadLinks)
		auth.POST("/upload-links", handleCreateUploadLink)
		auth.PATCH("/upload-links/:id", handleExtendUploadLink)
		auth.DELETE("/upload-links/:id", handleDeleteUploadLink)
		auth.GET("/upload/:uploadId", handleGetUploadStatus)
		auth.GET("/folder-shares", handleListFolderShares)
		auth.POST("/folder-shares", handleCreateFolderShare)
		auth.DELETE("/folder-shares/:id", handleDeleteFolderShare)
		auth.GET("/users/list", handleListUsernames)
		auth.POST("/tags", handleAddTag)
		auth.DELETE("/tags", handleRemoveTag)
		auth.GET("/tags/all", handleListAllTags)
		auth.GET("/files/tagged", handleTaggedFiles)
		auth.GET("/activity", handleActivity)
		auth.GET("/me", handleMe)
		auth.GET("/profile/avatar", handleGetAvatar)
		auth.POST("/profile/avatar", handleUploadAvatar)
		auth.POST("/profile/username", handleChangeUsername)
		auth.GET("/duplicates", handleDuplicates)
		auth.POST("/logout", handleLogout)

		// Admin routes
		admin := auth.Group("/admin", adminMiddleware())
		{
			admin.GET("/users", handleAdminUsers)
			admin.PATCH("/users/:id", handleAdminUpdateUser)
			admin.DELETE("/users/:id", handleAdminDeleteUser)
			admin.PATCH("/users/:id/approve", handleAdminApproveUser)
			admin.GET("/logs", handleAdminLogs)
			admin.GET("/storage-breakdown", handleAdminStorageBreakdown)
			admin.GET("/system-stats", handleAdminSystemStats)
			admin.GET("/settings", handleAdminGetSettings)
			admin.POST("/settings", handleAdminUpdateSettings)
		}
	}

	mux := http.NewServeMux()
	mux.Handle("/webdav/", makeWebDAVHandler())
	mux.Handle("/", r)
	log.Printf("Holy Nimbus backend starting on %s", port)
	log.Fatal(http.ListenAndServe(port, mux))
}
