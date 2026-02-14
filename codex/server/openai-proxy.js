const express = require('express');
const cors = require('cors');
const multer = require('multer');
const fs = require('fs');
const path = require('path');
const os = require('os');

const app = express();
const upload = multer({
  limits: {
    fileSize: 25 * 1024 * 1024, // 25MB
  },
});

app.use(cors({ origin: true }));
app.use(express.json({ limit: '4mb' }));

// Load ../.env into process.env for local dev (minimal parser, no deps)
try {
  const envPath = path.join(__dirname, '..', '.env');
  if (fs.existsSync(envPath)) {
    const raw = fs.readFileSync(envPath, 'utf8');
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const eq = trimmed.indexOf('=');
      if (eq === -1) continue;
      const key = trimmed.slice(0, eq).trim();
      let value = trimmed.slice(eq + 1).trim();
      if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
        value = value.slice(1, -1);
      }
      if (process.env[key] == null) process.env[key] = value;
    }
  }
} catch (e) {
  console.warn('[openai-proxy] failed to load .env:', e);
}

const OPENAI_API_KEY = process.env.OPENAI_API_KEY || process.env.EXPO_PUBLIC_OPENAI_API_KEY;

app.get('/health', (_req, res) => {
  res.json({ ok: true });
});

app.post('/api/openai/chat', async (req, res) => {
  try {
    if (!OPENAI_API_KEY) {
      return res.status(500).json({ error: 'Missing OPENAI_API_KEY on proxy server' });
    }

    const body = req.body || {};
    try {
      const model = body?.model;
      const msgCount = Array.isArray(body?.messages) ? body.messages.length : 0;
      console.log('[openai-proxy] /chat request:', { model, messages: msgCount });
    } catch {
      // ignore logging failures
    }
    const upstream = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${OPENAI_API_KEY}`,
      },
      body: JSON.stringify(body),
    });

    const text = await upstream.text();

    if (!upstream.ok) {
      console.warn('[openai-proxy] upstream /chat failed:', upstream.status, text.slice(0, 800));
    } else {
      console.log('[openai-proxy] upstream /chat ok:', upstream.status, `len=${text.length}`);
    }
    res.status(upstream.status);
    res.setHeader('Content-Type', upstream.headers.get('content-type') || 'application/json');
    return res.send(text);
  } catch (err) {
    console.error('Proxy /chat error:', err);
    return res.status(500).json({ error: String(err?.message || err) });
  }
});

app.post('/api/openai/transcriptions', upload.single('file'), async (req, res) => {
  try {
    if (!OPENAI_API_KEY) {
      return res.status(500).json({ error: 'Missing OPENAI_API_KEY on proxy server' });
    }

    if (!req.file) {
      console.warn('[openai-proxy] /transcriptions missing file. body keys:', Object.keys(req.body || {}));
      return res.status(400).json({ error: 'Missing file' });
    }

    console.log('[openai-proxy] /transcriptions file:', {
      originalname: req.file.originalname,
      mimetype: req.file.mimetype,
      size: req.file.size,
    });

    const form = new FormData();
    const model = req.body?.model || 'whisper-1';
    const language = req.body?.language || 'en';

    const blob = new Blob([req.file.buffer], { type: req.file.mimetype || 'application/octet-stream' });
    form.append('file', blob, req.file.originalname || 'audio.webm');
    form.append('model', model);
    form.append('language', language);

    const upstream = await fetch('https://api.openai.com/v1/audio/transcriptions', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${OPENAI_API_KEY}`,
      },
      body: form,
    });

    const text = await upstream.text();

    if (!upstream.ok) {
      console.warn('[openai-proxy] upstream /audio/transcriptions failed:', upstream.status, text.slice(0, 800));
    } else {
      console.log('[openai-proxy] upstream /audio/transcriptions ok:', upstream.status, `len=${text.length}`);
    }
    res.status(upstream.status);
    res.setHeader('Content-Type', upstream.headers.get('content-type') || 'application/json');
    return res.send(text);
  } catch (err) {
    console.error('Proxy /transcriptions error:', err);
    return res.status(500).json({ error: String(err?.message || err) });
  }
});

app.post('/api/openai/images', async (req, res) => {
  try {
    if (!OPENAI_API_KEY) {
      return res.status(500).json({ error: 'Missing OPENAI_API_KEY on proxy server' });
    }

    const body = req.body || {};
    const upstream = await fetch('https://api.openai.com/v1/images/generations', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${OPENAI_API_KEY}`,
      },
      body: JSON.stringify(body),
    });

    const text = await upstream.text();
    if (!upstream.ok) {
      console.warn('[openai-proxy] upstream /images failed:', upstream.status, text.slice(0, 800));
    } else {
      console.log('[openai-proxy] upstream /images ok:', upstream.status, `len=${text.length}`);
    }
    res.status(upstream.status);
    res.setHeader('Content-Type', upstream.headers.get('content-type') || 'application/json');
    return res.send(text);
  } catch (err) {
    console.error('Proxy /images error:', err);
    return res.status(500).json({ error: String(err?.message || err) });
  }
});

const port = Number(process.env.OPENAI_PROXY_PORT || 8787);
const host = process.env.OPENAI_PROXY_HOST || '0.0.0.0';

app.listen(port, host, () => {
  console.log(`[openai-proxy] listening on http://${host}:${port}`);
  console.log(`[openai-proxy] health: http://localhost:${port}/health`);

  try {
    const nets = os.networkInterfaces();
    const ipv4 = [];
    for (const addrs of Object.values(nets)) {
      for (const a of addrs || []) {
        if (a && a.family === 'IPv4' && !a.internal) ipv4.push(a.address);
      }
    }
    if (ipv4.length) {
      console.log('[openai-proxy] LAN URLs:');
      for (const ip of Array.from(new Set(ipv4))) {
        console.log(`  - http://${ip}:${port}/health`);
      }
    }
  } catch {
    // ignore
  }
});
     