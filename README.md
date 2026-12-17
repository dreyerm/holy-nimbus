# Personal Data Cloud

A self-hosted, private cloud file storage application. Store, share, and manage your files on your own server — no subscriptions, no third-party access.

**Features:** File browser · Folder sharing · Public share links with optional passwords & expiry · Upload links · Tags · Trash with auto-expiry · Full-text search · Video transcoding · PDF preview · 2FA (TOTP) · Admin panel · PWA (installable) · Android app

---

## Quick start (recommended)

Run the interactive setup script on your server:

```bash
curl -fsSL https://raw.githubusercontent.com/dreyerm/personal-data-cloud/main/install.sh | bash
```

The script will ask you a few questions (app name, port, storage path), generate a secure secret key, and start everything with Docker Compose.

---

## Manual setup

**1. Download the compose file and example config:**

```bash
curl -fsSL https://raw.githubusercontent.com/dreyerm/personal-data-cloud/main/docker-compose.yml -o docker-compose.yml
curl -fsSL https://raw.githubusercontent.com/dreyerm/personal-data-cloud/main/.env.example -o .env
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
| `APP_NAME` | | `Personal Data Cloud` | Display name shown in the UI and mobile app |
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
git clone https://github.com/dreyerm/personal-data-cloud.git
cd personal-data-cloud
cp .env.example .env
# edit .env
docker compose up --build -d
```

---

## License

MIT
