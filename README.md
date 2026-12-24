# Holy Nimbus

A self-hosted, private cloud file storage application. Store, share, and manage your files on your own server — no subscriptions (the Android application has a one-time purchase fee for a lifetime), no third-party access.

# What is it and why did I create this?

For since the beginning of time I have been looking for a file storage application that enabled me to host my own data, on my own server / infrastructure. I've tried them all, Nextcloud, FileBrowser, FileCloud, Seafile, etc. Some of them were decent, but one way or another they were either complete overkill for a simple file storage solution (looking at you, Nextcloud!) or they somehow always lacked a feature I wanted. So I decided to create my own application with the functionality I wanted, fit for my purpose. Since I imagine there will be plenty of people looking for similar experiences, I decided to share this with the public. I hate having to pay for cloud services such as Google, iCloud, etc, especially when you have the technical knowledge to host your own server and safely store your own data, and so Holy Nimbus was born.

**Features:** 

📁 File browser
   * Set tags to files or folders making it easier to filter for the things you like
   * Move a whole folder to a different place
   * Rename existing folders
   * Share existing folders by generating a shared link
   * Delete existing folders

   Selecting a folder (check the checkmark box) provides additional features through an overlay modal:
   * Cut a folder, so you can paste it somewhere else (similar to Move feature)
   * Copy a folder
   * Download an entire folder (create a .zip of the folder and downloads it to disk)
   * Rename the folder
   * Delete the folder

🔗 Folder sharing (Shared by me, Shared with me)
   Supports a password for public users to access the folder (optional)
   Supports an expiration (7 days, 14 days, 30 days, unlimited, custom value).
   Supports sharing a folder with other users on that same instance. The folder will show up in their instance.
   If a folder expiration is about to expire, you can extend it.

🔗 Public shared links for individual files
   Supports a password for public users to access the file (optional)
   Supports an expiration (7 days, 14 days, 30 days, unlimited, custom value).
   Public shared links also track how many times the link has been opened.
   If a link expiration is about to expire, you can extend it.
   
⬆️ Upload links, generate an upload link either in your root folder, or a specific (sub)folder for someone to upload files to.
   Supports a password for public users to access the upload folder (optional).
   Supports an expiration (7 day, 14 days or 30 days, unlimited, custom value).
   Supports setting a maximum MB/GB quota so users don't fill up your entire instance.
   Supports labels so it's easy for you to know which upload link belongs to what. 
   If a link expiration is about to expire, you can extend it.

🏷️ Tags, create tags to assign to files, so you can easily filter a folder with many files based on custom tags. 
   For example, a food recipe folder which contains PDF's from Mindful Chef, Gousto, and Hello Fresh. 
   Label the files with those names, and enabling one or several of those tags would only show files from that specific tag.

🗑️ Trash with auto-expiry, deleted files end up in trash so you can restore accidentally deleted files. Trash retention policy can be configured by an admin.

🔎 Full-text search, either search for something locally in a folder, or switch to global mode to search all folders in your instance.

🎬 Video transcoding, useful because it will support in-browser playback of any video format, regardless of what your browser supports natively. 
   Streaming, transcoding can serve the video progressively so playback starts immediately rather than waiting for a full download to happen. Bandwidth savings — a 4K HEVC file       from an iPhone can be transcoded to a smaller H.264 stream for preview, without touching the original.

![PDF](https://shields.io) PDF preview, fully rendered within the application itself, multi-page support included. No need to download your PDF's first!

🎵 Multiple audio formats are supported: MP3, WAV, OGG, M4A, FLAC, AAC, OPUS. Audio files are played directly within the application, no need to download them first!



👔 Admin panel: 

1. Users tab: Shows all currently registered users for that instance. Gives admin the ability to configure quota per user. Gives admin ability to approve new user join requests. Gives admin the ability to turn other users into admins, or take that power away. Gives admin the ability to delete users.

2. Infrastructure tab: Shows your total vault capacity (disk size of the mounted disk). Also shows the global usage of said mounted disk across all registered users on the instance. 
Storage breakdown shows you how much of the storage are actual files, and how much is trash. If trash is too much, reduce the retention policy or clean it manually on the UI.
Trash retention policy allows you to configure how long files should remain in the trash, before being emptied and permanently deleted.

3. Logs: Provides an overview of login attempts and general activity on the instance. Logs are currently not retained and will be purged upon a backend restart!

Recent files: Handy if you can't remember where the file was (in case you're a messy user) but you've recently opened it.

⬆️ Upload folder:
   Provides the ability to upload an entire folder, all it's sub-folders, and content inside those in one go. Does generate an annoying browser pop-up security warning which I        have been unable to get rid of.

New folder:
Speaks for itself. Creates a new, empty folder.

Upload:
Upload individual files. Multi-file selection is supported. Upload happens asynchronously and will upload a maximum of 3 files at a time. Additional files are queued.
Provides you with an overlay showing you the upload status of the files, including the upload speed.
Broken uploads due to network connection issues or errors, can be retried from this overlay.

User Profile:
 Manage profile, change your username here if you want to.
 Upload an avatar / image of yourself or your favourite thing. Will be displayed on the top right of the application.

Appearance:
 Currently 5 themes are supported: Midnight, Aurora, Ember, Forest, Snow.
 Seperate toggle for Colorful Icons: 
  If ENABLED it will show folders and filetypes in distinct colors, making it easier to identify certain file types based on their colour.
  If DISABLED it will show all folders and filetypes in the same color as the theme, creating a more fluid and cohesive but less distinctive look.

Security:
 * 🔑 2FA (TOTP), Google Authenticator is supported. Off by default, recommended to switch it on through your profile settings.
 * API Tokens, provides you with an API token to implement with WebDAV. Currently only WebDAV is supported.
 * Usage examples, gives you three distinct endpoint examples of listing files, uploading files, or downloading files, in case you wish to access it programmatically.
 * WebDAV example is provided too, on how to connect to WebDAV.
 * Password, change your password here.

Logout:
 * Logs you out of the application and destroys the JWT token / session.


🤖 Android app: This is the only paid for feature. Free to trial for 7 days, after which you can purchase it for £5.99. Purchasing the Android App binds the purchase to your Google Play account. You only have to purchase the application once, for a lifetime. There are no adverts or hidden features that are behind paywalls or micro-transactions. The Android app is built in Kotlin and is native to Android, for a smoother experience. The Android app has 100% feature parity with the desktop version.

The Android app also enables you to connect to multiple instances, by simply logging out of one instance, and connecting to a different host address. Handy if you have multiple instances of Holy Nimbus running.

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
