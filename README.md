# Lyra Brain API

Neural network visualization backend for Lyra Mind Stream.

## Deploy to Railway

### Option 1: One-Click Deploy (Recommended)

[![Deploy on Railway](https://railway.app/button.svg)](https://railway.app/new)

1. Click the button above
2. Select "Deploy from GitHub repo"
3. Connect your GitHub account
4. Select this repository
5. Deploy!

### Option 2: Manual Deploy

1. Push this code to a GitHub repository
2. Go to [Railway](https://railway.app)
3. Create new project → Deploy from GitHub repo
4. Select your repo
5. Railway auto-detects Node.js and deploys

## After Deploy

Railway will give you a permanent URL like:
```
https://lyra-brain-api-production.up.railway.app
```

Use this URL in your Lovable frontend:
- REST API: `https://lyra-brain-api-production.up.railway.app/api/brain/health`
- WebSocket: `https://lyra-brain-api-production.up.railway.app`

## API Endpoints

| Method | Path | Description |
|--------|------|-------------|
| GET | `/api/brain/health` | Health check |
| GET | `/api/brain/graph` | Neural graph (1088 nodes, 4000+ edges) |
| GET | `/api/brain/activity` | Activity events |
| WS | `/ws` | Real-time neural activity stream |

## Local Development

```bash
npm install
npm start
```

Server runs on port 3001 (or PORT env var).

## Features

- 1,088 neurons across 5 layers (input → concept → processing → output → memory)
- 4,000+ weighted connections
- Real-time activity streaming at 30fps
- CORS configured for Lovable domains
