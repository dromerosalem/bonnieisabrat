const http = require('http');
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const { URL } = require('url');

const PORT = Number(process.env.PORT) || 3000;
const ROOT = path.join(os.tmpdir(), 'yt-to-mp4');
const jobs = new Map();
const ytDlp = process.env.YT_DLP
  || (process.env.PATH || '').split(path.delimiter)
    .map(dir => path.join(dir, 'yt-dlp'))
    .find(candidate => fs.existsSync(candidate))
  || '/opt/homebrew/bin/yt-dlp';

function normalizeUrl(value) {
  if (typeof value !== 'string') return '';
  const url = value.trim();
  return url.includes('://') ? url : `https://${url}`;
}

function isYouTubeUrl(value) {
  if (typeof value !== 'string' || !value || value.startsWith('-')) return false;
  try {
    const parsed = new URL(value);
    const hosts = new Set([
      'youtube.com',
      'www.youtube.com',
      'm.youtube.com',
      'music.youtube.com',
      'youtube-nocookie.com',
      'www.youtube-nocookie.com',
      'youtu.be'
    ]);
    if (!['http:', 'https:'].includes(parsed.protocol)
      || !hosts.has(parsed.hostname.toLowerCase())) return false;
    if (parsed.hostname.toLowerCase() === 'youtu.be') {
      return /^\/[\w-]+/.test(parsed.pathname);
    }
    return parsed.pathname === '/watch'
      ? parsed.searchParams.has('v')
      : /^\/(shorts|live|embed)\/[\w-]+/.test(parsed.pathname);
  } catch {
    return false;
  }
}

function contentDisposition(name) {
  const fallback = name.replace(/[^\x20-\x7e]|["\\]/g, '_');
  return `attachment; filename="${fallback}"; filename*=UTF-8''${encodeURIComponent(name)}`;
}

function json(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body)
  });
  res.end(body);
}

function safeError(text) {
  return String(text || 'Download failed')
    .split(/\r?\n/)
    .filter(Boolean)
    .slice(-3)
    .join('\n')
    .trim() || 'Download failed';
}

function runDownload(job, format) {
  return new Promise((resolve, reject) => {
    job.step = format;
    const args = ['--newline', '--progress-template', 'download:%(progress._percent_str)s', '--no-playlist'];
    // The desktop app has no node/deno on PATH; it passes its own runtime for YouTube's JS challenge.
    if (process.env.YT_DLP_JS) args.push('--js-runtimes', process.env.YT_DLP_JS);
    if (format === 'mp4') {
      // AAC audio when available: Opus-in-MP4 won't play in QuickTime/iOS; video stream stays the best one.
      args.push('-f', 'bv*+ba[ext=m4a]/bv*+ba/b','--merge-output-format', 'mp4', '--remux-video', 'mp4');
    } else {
      args.push('-f', 'ba/b', '-x', '--audio-format', 'mp3', '--audio-quality', '0');
    }
    args.push('-o', '%(title).150B [%(id)s].%(ext)s', '-P', job.dir, '--', job.url);
    // windowsHide: no console window flashing up in the desktop app.
    const env = process.env.YT_DLP_JS ? { ...process.env, ELECTRON_RUN_AS_NODE: '1' } : process.env;
    const child = spawn(ytDlp, args, { windowsHide: true, env });
    let stderr = '';
    const handleData = (chunk) => {
      const text = chunk.toString();
      stderr += text;
      for (const line of text.split(/\r?\n/)) {
        const match = line.match(/^download:\s*([\d.]+)%/);
        if (match) job.progress = Math.max(0, Math.min(100, Number(match[1])));
      }
    };
    child.stdout.on('data', handleData);
    child.stderr.on('data', handleData);
    child.once('error', reject);
    child.once('close', (code) => {
      if (code === 0) resolve();
      else reject(new Error(safeError(stderr)));
    });
  });
}

async function startJob(job) {
  try {
    if (job.mp4) await runDownload(job, 'mp4');
    if (job.mp3) await runDownload(job, 'mp3');
    job.status = 'done';
    job.progress = 100;
    job.step = job.mp3 ? 'mp3' : 'mp4';
  } catch (error) {
    job.status = 'error';
    job.error = safeError(error.message);
  }
}

function filesFor(job) {
  if (!fs.existsSync(job.dir)) return [];
  return fs.readdirSync(job.dir, { withFileTypes: true })
    .filter(entry => entry.isFile())
    .map(entry => ({
      name: entry.name,
      url: `/files/${job.id}/${encodeURIComponent(entry.name)}`
    }));
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let data = '';
    req.on('data', chunk => {
      data += chunk;
      if (Buffer.byteLength(data) > 10240) reject(new Error('Request body too large'));
    });
    req.on('end', () => resolve(data));
    req.on('error', reject);
  });
}

const server = http.createServer(async (req, res) => {
  try {
    const parsed = new URL(req.url, 'http://127.0.0.1');
    if (req.method === 'GET' && parsed.pathname === '/') {
      return fs.createReadStream(path.join(__dirname, 'index.html')).pipe(res);
    }
    const asset = parsed.pathname.match(/^\/assets\/([\w-]+\.(png|webp|jpg))$/);
    if (req.method === 'GET' && asset) {
      const target = path.join(__dirname, 'assets', asset[1]);
      if (!fs.existsSync(target)) return json(res, 404, { error: 'File not found' });
      res.writeHead(200, {
        'Content-Type': `image/${asset[2] === 'jpg' ? 'jpeg' : asset[2]}`,
        'Cache-Control': 'max-age=86400'
      });
      return fs.createReadStream(target).pipe(res);
    }
    if (req.method === 'POST' && parsed.pathname === '/api/jobs') {
      let body;
      try {
        body = JSON.parse(await readBody(req));
      } catch (error) {
        return json(res, 400, { error: error.message || 'Invalid JSON' });
      }
      const url = normalizeUrl(body.url);
      if (!isYouTubeUrl(url) || (!body.mp4 && !body.mp3)) {
        return json(res, 400, {
          error: 'Provide a valid YouTube URL and select at least one format.'
        });
      }
      const id = crypto.randomBytes(12).toString('hex');
      const dir = path.join(ROOT, id);
      fs.mkdirSync(dir, { recursive: true });
      jobs.set(id, {
        id,
        dir,
        url,
        mp4: body.mp4 === true,
        mp3: body.mp3 === true,
        status: 'running',
        step: body.mp4 ? 'mp4' : 'mp3',
        progress: 0,
        created: Date.now()
      });
      startJob(jobs.get(id));
      return json(res, 200, { id });
    }
    const match = parsed.pathname.match(/^\/api\/jobs\/([a-f0-9]+)$/);
    if (req.method === 'GET' && match) {
      const job = jobs.get(match[1]);
      return job ? json(res, 200, {
        status: job.status,
        step: job.step,
        progress: job.progress,
        ...(job.error ? { error: job.error } : {}),
        files: job.status === 'done' ? filesFor(job) : []
      }) : json(res, 404, { error: 'Job not found' });
    }
    const fileMatch = parsed.pathname.match(/^\/files\/([a-f0-9]+)\/(.+)$/);
    if (req.method === 'GET' && fileMatch) {
      const job = jobs.get(fileMatch[1]);
      if (!job) return json(res, 404, { error: 'Job not found' });
      const name = decodeURIComponent(fileMatch[2]);
      const target = path.resolve(job.dir, name);
      if (!target.startsWith(path.resolve(job.dir) + path.sep)
        || !fs.existsSync(target) || !fs.statSync(target).isFile()) {
        return json(res, 404, { error: 'File not found' });
      }
      res.writeHead(200, {
        'Content-Type': 'application/octet-stream',
        'Content-Disposition': contentDisposition(name)
      });
      return fs.createReadStream(target).pipe(res);
    }
    res.writeHead(404);
    res.end('Not found');
  } catch (error) {
    if (!res.headersSent) json(res, 500, { error: error.message || 'Internal server error' });
  }
});

fs.mkdirSync(ROOT, { recursive: true });
const sweep = setInterval(() => {
  for (const [id, job] of jobs) {
    if (Date.now() - job.created > 3600000) {
      fs.rmSync(job.dir, { recursive: true, force: true });
      jobs.delete(id);
    }
  }
}, 10 * 60 * 1000);
sweep.unref();

if (require.main === module) {
  const host = process.env.HOST || '127.0.0.1';
  server.listen(PORT, host, () => console.log(`Listening on http://${host}:${PORT}`));
}
module.exports = { isYouTubeUrl, normalizeUrl, contentDisposition, server };
