import { Router } from 'express';
import multer from 'multer';
import path from 'path';
import fs from 'fs';
import crypto from 'crypto';
import type { Pool } from 'pg';
import { createPostgresRequireAuth } from '../postgres-security.ts';
import { hashToken, parseCookies, VAULT_COOKIE_NAME } from '../auth-shared.ts';
import { resolvePostgresSession } from '../postgres-auth.ts';

const RAILWAY_VOLUME_DIR = process.env.RAILWAY_VOLUME_MOUNT_PATH?.trim();
const UPLOADS_DIR = path.resolve(process.env.NEX_UPLOADS_DIR || (RAILWAY_VOLUME_DIR ? path.join(RAILWAY_VOLUME_DIR, 'uploads') : path.resolve(process.cwd(), 'uploads')));
if (!fs.existsSync(UPLOADS_DIR)) fs.mkdirSync(UPLOADS_DIR, { recursive: true });

function createUploadRateLimit(maxRequests: number, windowMs: number) {
  const buckets = new Map<string, { count: number; resetAt: number }>();
  return (req: any, res: any, next: any) => {
    const key = req.ip || req.socket?.remoteAddress || 'unknown';
    const now = Date.now();
    const bucket = buckets.get(key);
    if (!bucket || bucket.resetAt <= now) {
      buckets.set(key, { count: 1, resetAt: now + windowMs });
      return next();
    }
    if (bucket.count >= maxRequests) return res.status(429).json({ error: 'Too many requests. Please slow down and try again shortly.' });
    bucket.count += 1;
    return next();
  };
}

async function resolvePostgresRequestSession(pool: Pool, req: any) {
  const authHeader = req.headers.authorization;
  const bearerToken = authHeader?.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  const cookies = parseCookies(req.headers.cookie);
  return resolvePostgresSession(pool, {
    bearerTokenHash: bearerToken ? hashToken(bearerToken) : undefined,
    vaultId: cookies[VAULT_COOKIE_NAME] || undefined,
  });
}

export function createPostgresMediaRouter(pool: Pool) {
  const mediaRouter = Router();

const ALLOWED_MIMES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'image/gif',
  'image/heic',
  'image/heif',
  'image/avif',
  'video/mp4',
  'video/webm',
  'video/quicktime',
  'video/x-m4v',
  'video/3gpp',
  'audio/webm',
  'audio/ogg',
  'audio/mpeg',
  'audio/mp3',
  'audio/wav',
  'audio/mp4',
  'audio/aac',
  'audio/m4a',
  'audio/x-m4a',
  'application/pdf',
  'text/plain',
  'application/zip',
  'application/json',
  'text/csv',
]);

const EXT_TO_MIME: Record<string, string> = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.heic': 'image/heic',
  '.heif': 'image/heif',
  '.avif': 'image/avif',
  '.mp4': 'video/mp4',
  '.m4v': 'video/x-m4v',
  '.mov': 'video/quicktime',
  '.webm': 'video/webm',
  '.3gp': 'video/3gpp',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.ogg': 'audio/ogg',
  '.m4a': 'audio/mp4',
  '.aac': 'audio/aac',
  '.pdf': 'application/pdf',
  '.txt': 'text/plain',
  '.zip': 'application/zip',
  '.json': 'application/json',
  '.csv': 'text/csv',
};

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => {
    if (!fs.existsSync(UPLOADS_DIR)) {
      fs.mkdirSync(UPLOADS_DIR, { recursive: true });
    }
    cb(null, UPLOADS_DIR);
  },
  filename: (_req, file, cb) => {
    let ext = path.extname(file.originalname || '').toLowerCase().replace(/[^.a-z0-9]/g, '').slice(0, 10);
    if (!ext) {
      const base = (file.mimetype || '').split(';')[0].trim().toLowerCase();
      if (base === 'image/png') ext = '.png';
      else if (base === 'image/webp') ext = '.webp';
      else if (base === 'image/jpeg') ext = '.jpg';
      else if (base === 'video/webm') ext = '.webm';
      else if (base === 'video/mp4') ext = '.mp4';
      else if (base === 'audio/webm') ext = '.webm';
    }
    const id = crypto.randomBytes(16).toString('hex');
    cb(null, `${Date.now()}-${id}${ext}`);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: 60 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const baseMime = (file.mimetype || '').split(';')[0].trim().toLowerCase();
    const ext = path.extname(file.originalname || '').toLowerCase();
    if (ALLOWED_MIMES.has(baseMime)) {
      return cb(null, true);
    }
    // iOS/Android webviews sometimes emit empty or application/octet-stream for gallery photos/videos
    if ((!baseMime || baseMime === 'application/octet-stream') && EXT_TO_MIME[ext]) {
      file.mimetype = EXT_TO_MIME[ext];
      return cb(null, true);
    }
    return cb(new Error(`Unsupported file type (${baseMime || ext || 'unknown'}).`));
  },
});

mediaRouter.post('/upload-avatar', createUploadRateLimit(10, 60_000), (req, res) => {
  upload.single('file')(req, res, async (err: any) => {
    if (err) {
      return res.status(400).json({ error: err.message || 'File upload failed.' });
    }
    if (!req.file) return res.status(400).json({ error: 'No file uploaded.' });
    const ext = path.extname(req.file.originalname || '').toLowerCase();
    const resolvedMime = req.file.mimetype.startsWith('image/') ? req.file.mimetype : EXT_TO_MIME[ext] || req.file.mimetype;
    if (!resolvedMime.startsWith('image/')) {
      fs.unlink(req.file.path, () => {});
      return res.status(400).json({ error: 'Avatar must be an image.' });
    }
    if (req.file.size > 5 * 1024 * 1024) {
      fs.unlink(req.file.path, () => {});
      return res.status(400).json({ error: 'Avatar image must be under 5 MB.' });
    }
    res.status(201).json({
      url: `/api/media/${req.file.filename}`,
      name: req.file.originalname,
      mime: resolvedMime,
      size: req.file.size,
    });
  });
});

mediaRouter.post('/upload', createPostgresRequireAuth(pool), (req: AuthenticatedRequest, res) => {
  upload.single('file')(req, res, (err: any) => {
    if (err) {
      return res.status(400).json({ error: err.message || 'File upload failed.' });
    }
    if (!req.file) {
      return res.status(400).json({ error: 'No file provided.' });
    }
    let adminStoryLimitMb = 50;
    try {
      const setting = await pool.query("SELECT value_json FROM platform_settings WHERE key='stories_max_file_mb' LIMIT 1");
      if (setting.rows[0]) {
        const parsed = typeof setting.rows[0].value_json === 'string' ? JSON.parse(setting.rows[0].value_json) : setting.rows[0].value_json;
        adminStoryLimitMb = Number(parsed) || 50;
      }
    } catch { /* retain safe default */ }
    const isPremium = Boolean((req as any).authUser?.is_premium);
    const maxMb = isPremium ? Math.max(50, adminStoryLimitMb) : Math.min(25, adminStoryLimitMb);
    const maxBytes = maxMb * 1024 * 1024;
    if (req.file.size > maxBytes) {
      fs.unlink(req.file.path, () => {});
      return res.status(413).json({
        error: isPremium
          ? `File exceeds the ${maxMb} MB Premium limit.`
          : `File exceeds the ${maxMb} MB standard limit (upgrade to NEX Premium for higher upload limits).`,
      });
    }

    const ext = path.extname(req.file.originalname || '').toLowerCase();
    const mime =
      req.file.mimetype && req.file.mimetype !== 'application/octet-stream'
        ? req.file.mimetype
        : EXT_TO_MIME[ext] || req.file.mimetype;

    res.status(201).json({
      url: `/api/media/${req.file.filename}`,
      name: req.file.originalname,
      mime,
      size: req.file.size,
    });
  });
});

mediaRouter.get('/media/:filename', async (req, res) => {
  const filename = String(req.params.filename || '');
  if (!/^[a-zA-Z0-9._-]+$/.test(filename)) {
    return res.status(400).json({ error: 'Invalid file name.' });
  }
  const resolved = path.resolve(UPLOADS_DIR, filename);
  if (!resolved.startsWith(UPLOADS_DIR + path.sep)) {
    return res.status(403).json({ error: 'Access denied.' });
  }
  if (!fs.existsSync(resolved)) {
    return res.status(404).json({ error: 'Media not found.' });
  }

  const session = resolveSessionFromRequest(req);
  if (!session) {
    const accept = String(req.headers.accept || '');
    const ext = path.extname(filename).toLowerCase();
    const isMedia = ['.jpg', '.jpeg', '.png', '.webp', '.gif', '.heic', '.heif', '.avif'].includes(ext);
    if (!isMedia && !accept.includes('image/')) {
      return res.status(401).json({ error: 'Authentication required for private media.' });
    }
  }

  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'private, max-age=86400');
  res.setHeader('Accept-Ranges', 'bytes');
  res.sendFile(resolved);
  });

  return mediaRouter;
}
