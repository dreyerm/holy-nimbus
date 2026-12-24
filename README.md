# Holy Nimbus

A self-hosted, private cloud file storage application. Store, share, and manage your files on your own server — no subscriptions (the Android app has a one-time purchase fee for a lifetime), no third-party access.

## What is it and why did I create it?

For as long as I can remember I've been searching for a file storage application that let me host my own data on my own server. I've tried them all — Nextcloud, FileBrowser, FileCloud, Seafile, etc. Some were decent, but they always ended up being either complete overkill for a simple file storage solution (looking at you, Nextcloud!) or lacking some feature I wanted. So I decided to build my own. Since I imagine plenty of people are looking for a similar experience, I decided to share it publicly. I hate paying for cloud services like Google Drive or iCloud — especially when you have the technical knowledge to run your own server and store your own data safely. And so Holy Nimbus was born.

**Features:**

📁 **File browser**
   * Set tags on files or folders to make filtering easier
   * Move, rename, or delete folders
   * Share folders by generating a shared link

   Selecting a folder via its checkbox reveals additional actions:
   * Cut / paste (move to another location)
   * Copy a folder
   * Download as a `.zip` archive
   * Rename or delete

📂 **Folder sharing** (Shared by me / Shared with me)
   * Password protection for public access (optional)
   * Expiry: 7 days, 14 days, 30 days, unlimited, or a custom value
   * Share a folder directly with other users on the same instance
   * Extend expiry before it runs out

🔗 **Public shared links** (individual files)
   * Password protection for public access (optional)
   * Expiry: 7 days, 14 days, 30 days, unlimited, or a custom value
   * Tracks how many times the link has been opened
   * Extend expiry before it runs out

⬆️ **Upload links** — generate a link pointing to your root or any subfolder, allowing others to upload files directly to it
   * Password protection (optional)
   * Expiry: 7 days, 30 days, 90 days, unlimited, or a custom value
   * Maximum file-size quota (MB/GB) to prevent filling up your instance
   * Labels so you can tell at a glance which link belongs to what
   * Extend expiry before it runs out

🏷️ **Tags** — assign tags to files for easy filtering within a folder
   * Example: a recipe folder containing PDFs from Mindful Chef, Gousto, and Hello Fresh — tag each accordingly and filter by tag to see only what you want

🗑️ **Trash with auto-expiry** — deleted files land in trash so you can restore accidents. Retention policy is configurable by an admin.

🔎 **Full-text search** — search locally within a folder, or switch to global mode to search across your entire instance.

🎬 **Video transcoding** — enables in-browser playback of any video format, regardless of native browser support.
   * Progressive streaming: playback starts immediately without waiting for a full download
   * Bandwidth savings: a 4K HEVC file from an iPhone can be transcoded to a smaller H.264 stream for preview, without touching the original

📄 **PDF preview** — fully rendered within the app with multi-page support. No need to download PDFs first.

🎵 **Audio player** — MP3, WAV, OGG, M4A, FLAC, AAC, OPUS. Plays directly in the browser, no download needed.

---

👔 **Admin panel**

1. **Users** — view all registered users, set per-user storage quotas, approve join requests, promote or demote admins, delete users.

2. **Infrastructure** — displays total vault capacity (the mounted disk size) and global usage across all users. The storage breakdown shows how much is live files vs. trash. Adjust the trash retention policy or empty trash manually from here.

3. **Logs** — login attempts and general activity. Note: logs are not persisted and will be cleared on backend restart.

---

🕐 **Recent files** — handy when you can't remember where a file lives but know you opened it recently.

📤 **Upload folder** — upload an entire folder including all subfolders and their contents in one go. Note: the browser will show a security prompt which cannot be suppressed.

🗂️ **New folder** — creates a new, empty folder at the current location.

📥 **Upload** — upload individual files with multi-file selection. Up to 3 files upload in parallel; additional files are queued. An overlay shows upload progress and speed per file. Failed uploads can be retried directly from the overlay.

---

👤 **User profile**
   * Change your username
   * Upload an avatar displayed in the top-right corner of the app

🎨 **Appearance**
   * 5 themes: Midnight, Aurora, Ember, Forest, Snow
   * **Colorful icons** toggle:
     * **On** — folders and file types shown in distinct colours, making them easier to identify at a glance
     * **Off** — all icons match the theme colour for a more cohesive, minimal look

🔒 **Security**
   * 🔑 **2FA (TOTP)** — Google Authenticator supported. Off by default; recommended to enable via profile settings.
   * **API tokens** — generate a token for WebDAV access. Listing, uploading, and downloading via API endpoints is documented inline.
   * **WebDAV** — connection instructions provided in-app.
   * **Change password**

🚪 **Logout** — signs you out and invalidates the JWT session.

---

🤖 **Android app** — the only paid feature. Free 7-day trial, then £5.99 as a one-time lifetime purchase via Google Play. No adverts, no paywalls, no micro-transactions. Built natively in Kotlin for a smooth Android experience. Full feature parity with the desktop version.

Connect to multiple Holy Nimbus instances by logging out and entering a different host address.

---

## Quick start (recommended)

Run the interactive setup script on your server:

```bash
curl -fsSL https://raw.githubusercontent.com/dreyerm/holy-nimbus/main/install.sh | bash
```

The script will ask you a few questions (app name, port, storage path), generate a secure secret key, and start everything with Docker Compose.

---

## Manual setup

**1. Download the compose file and example config:**

```bash
curl -fsSL https://raw.githubusercontent.com/dreyerm/holy-nimbus/main/docker-compose.yml -o docker-compose.yml
curl -fsSL https://raw.githubusercontent.com/dreyerm/holy-nimbus/main/.env.example -o .env
```

**2. Edit `.env`:**

```env
APP_NAME=My Cloud
SECRET_KEY=         # required — generate with: openssl rand -hex 32
PORT=80
DATA_DIR=./data     # path on your host where files will be stored
```

**3. Start:**

```bash
docker compose up -d
```

Open your browser at `http://<your-server-ip>`.  
The first registered account automatically becomes admin.

---

## Storage

`DATA_DIR` can point to any path your server can reach:

| Use case | Example |
|---|---|
| Local folder next to the compose file | `DATA_DIR=./data` |
| A second disk mounted at the OS level | `DATA_DIR=/mnt/storage` |
| A NAS share mounted at the OS level | `DATA_DIR=/mnt/nas/cloud` |

If you are using a separate disk or NAS share, mount it at the OS level first, then set `DATA_DIR` to that mount point. Docker handles the rest.

---

## Portainer

1. In Portainer, go to **Stacks → Add stack**
2. Paste the contents of `docker-compose.yml`
3. Under **Environment variables**, add:
   - `APP_NAME` — your chosen display name
   - `SECRET_KEY` — a long random string (`openssl rand -hex 32`)
   - `DATA_DIR` — full path to your storage directory
   - `PORT` — port to expose (default `80`)
4. Click **Deploy the stack**

---

## Reverse proxy / HTTPS

Holy Nimbus ships with a **built-in nginx container** that handles all internal routing (`/api/`, `/webdav/`, and the frontend). When you put an external reverse proxy in front of it (Nginx Proxy Manager, Caddy, Traefik, etc.), you only need to proxy all traffic to a single destination — the nginx container's port.

**Nginx Proxy Manager example:**

| Field | Value |
|---|---|
| Forward Hostname / IP | your server's IP or hostname |
| Forward Port | the value of `PORT` in your `.env` (default `80`) |

**No custom locations are needed.** Do not add separate rules for `/api/` or `/webdav/` — the bundled nginx already handles those internally. Adding custom location rules in NPM that point directly to port 8080 (the backend) will bypass the bundled nginx and cause requests to fail.

**HTTPS:** Enable SSL in NPM (or your proxy of choice) with a Let's Encrypt certificate as normal. The proxy terminates TLS and forwards plain HTTP to the nginx container.

---

## Proxmox LXC — AppArmor on privileged containers

> **This section only applies if you are running Docker inside a _privileged_ Proxmox LXC.** Standard deployments (unprivileged LXC, KVM/VM, VPS, bare metal) are unaffected and require no changes.

### Background

Holy Nimbus works out of the box on **unprivileged** Proxmox LXCs with `nesting=1` (the standard Proxmox Docker setup), on KVM virtual machines, on VPS providers, and on bare metal. No AppArmor configuration is needed in those environments.

**Privileged** LXCs are a special case. They are typically used when a container needs direct hardware access — GPU passthrough, USB devices, special kernel interfaces — that an unprivileged container cannot provide. In a privileged LXC, Docker cannot load or apply AppArmor profiles because the container shares the host's AppArmor namespace but does not have the kernel-level policy admin capability (`CAP_MAC_ADMIN`) required to manage it. Any attempt to start a new Docker container fails with:

```
AppArmor enabled on system but the docker-default profile could not be loaded:
running '/usr/sbin/apparmor_parser -Kr' failed with output:
apparmor_parser: Unable to replace "docker-default".
apparmor_parser: Access denied. You need policy admin privileges to manage profiles.
```

Existing containers that were created before this issue appeared continue to run fine — Docker only applies AppArmor at container creation time, not on restart. This means the problem surfaces the first time you try to deploy or redeploy a stack.

### How to tell if you are affected

You are affected if **all** of the following are true:

- You are running Docker inside a **Proxmox LXC**
- The LXC is **privileged** (Proxmox UI: Options → Unprivileged container: **No**)
- You see the `apparmor_parser: Access denied` error when deploying a stack

You are **not** affected if your LXC shows "Unprivileged container: Yes" — in that case, AppArmor namespacing works automatically and no fix is needed.

### Fix

Two changes are required, both on the LXC host machine (not in Portainer or docker-compose).

**Step 1 — Wrap `apparmor_parser` to suppress the loading error**

Docker calls `/usr/sbin/apparmor_parser` to load AppArmor profiles before starting containers. On a privileged LXC this call always fails. The fix is to replace it with a wrapper that calls the real binary but always exits successfully, so Docker proceeds to start the container:

```bash
sudo mv /usr/sbin/apparmor_parser /usr/sbin/apparmor_parser.real
echo IyEvYmluL3NoCi91c3Ivc2Jpbi9hcHBhcm1vcl9wYXJzZXIucmVhbCAiJEAiIDI+L2Rldi9udWxsOyBleGl0IDAK \
  | base64 -d | sudo tee /usr/sbin/apparmor_parser > /dev/null
sudo chmod +x /usr/sbin/apparmor_parser
sudo systemctl restart docker
```

The wrapper script contains:
```sh
#!/bin/sh
/usr/sbin/apparmor_parser.real "$@" 2>/dev/null; exit 0
```

**Step 2 — Add `security_opt: apparmor=unconfined` to every service in your compose file**

Even after the loading step succeeds, Docker's container runtime (runc) still tries to apply the profile by writing to `/proc/thread-self/attr/apparmor/exec`, a kernel interface that does not exist in this LXC context. Setting `apparmor=unconfined` tells runc to skip this step entirely — the container starts without an AppArmor profile, which is equivalent to the behaviour `apparmor:unconfined` was already trying to achieve.

Add the following to **each service** in your `docker-compose.yml`:

```yaml
services:
  backend:
    image: dreyerm/holy-nimbus-backend:latest
    security_opt:
      - apparmor=unconfined
    # ... rest of config

  frontend:
    image: dreyerm/holy-nimbus-frontend:latest
    security_opt:
      - apparmor=unconfined
    # ... rest of config

  nginx:
    image: dreyerm/holy-nimbus-nginx:latest
    security_opt:
      - apparmor=unconfined
    # ... rest of config
```

### Security note

These changes mean Docker containers on this machine run without an AppArmor profile. This is a minor reduction in kernel-level isolation. For a home or self-hosted server running trusted containers on a private network it is an acceptable trade-off — and it matches the behaviour that `apparmor:unconfined` in the original compose was already attempting to achieve.

The wrapper does not affect any other process on the system. `apparmor_parser` is still invoked normally; it just never returns an error to its caller.

### Why unprivileged LXCs are not affected

Unprivileged LXCs with `features: nesting=1` automatically receive their own AppArmor policy namespace from the kernel. Within that namespace, Docker can freely load and apply profiles. Privileged LXCs do not get this namespace — they operate directly in the host's AppArmor namespace but without host-level policy admin rights, which is what causes the error.

---

## Updating

```bash
docker compose pull
docker compose up -d
```

---

## Configuration reference

| Variable | Required | Default | Description |
|---|---|---|---|
| `SECRET_KEY` | ✅ | — | JWT signing secret. Generate with `openssl rand -hex 32` |
| `APP_NAME` | | `Holy Nimbus` | Display name shown in the UI and mobile app |
| `DATA_DIR` | | `./data` | Host path for file storage |
| `PORT` | | `80` | Host port the app listens on |

---

## Android app

On first launch, the Android app will ask for your server address. Enter the full URL including protocol, for example:

```
https://cloud.example.com
or
http://192.168.1.100
```

The app connects to your self-hosted instance directly — no relay, no third-party servers.

---

## GitHub Actions CI/CD

Builds and pushes Docker images automatically on every push to `main` (tagged `latest`) and on every semver tag (`v1.2.3` → versioned tags).

**Required GitHub secrets** (Settings → Secrets → Actions):

- `DOCKERHUB_USERNAME` — your Docker Hub username
- `DOCKERHUB_TOKEN` — a Docker Hub access token (not your password)

---

## Building from source

```bash
git clone https://github.com/dreyerm/holy-nimbus.git
cd holy-nimbus
cp .env.example .env
# edit .env
docker compose up --build -d
```

---

## License

MIT
