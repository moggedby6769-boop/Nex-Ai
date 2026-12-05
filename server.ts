import 'dotenv/config';
import express from 'express';
import http from 'http';
import path from 'path';
import fs from 'fs';
import { db, getPlatformSettings, initDatabase } from './server/db.ts';
import { createNotification } from './server/security.ts';
import { attachWebSocketServer } from './server/realtime.ts';
import { authRouter } from './server/routes/auth.ts';
import { socialRouter } from './server/routes/social.ts';
import { messagingRouter } from './server/routes/messaging.ts';
import { storiesRouter } from './server/routes/stories.ts';
import { economyRouter } from './server/routes/economy.ts';
import { adminRouter } from './server/routes/admin.ts';
import { mediaRouter } from './server/routes/media.ts';
import { quizRouter } from './server/routes/quiz.ts';

async function startServer() {
  initDatabase();

  // Speaking recordings are retained only for the consented 30-day review window.
  const cleanupExpiredSpeakingAudio = () => {
    try {
      db.prepare("DELETE FROM quiz_speaking_submissions WHERE created_at < datetime('now', '-30 days')").run();
    } catch (error) {
      console.warn('[quiz/speaking] Could not clean expired recordings:', error);
    }
  };
  cleanupExpiredSpeakingAudio();
  const speakingAudioCleanupTimer = setInterval(cleanupExpiredSpeakingAudio, 6 * 60 * 60 * 1000);
  speakingAudioCleanupTimer.unref?.();

  // Auto-approve registrations after the configured delay (0 disables it).
  const autoApprovePendingRegistrations = () => {
    const seconds = Number(getPlatformSettings().registration_auto_approve_seconds ?? 30);
    if (!Number.isFinite(seconds) || seconds <= 0) return;
    const approvedUsers = db.transaction(() => {
      const candidates = db.prepare(`
        SELECT id, username FROM users
        WHERE status = 'pending' AND role = 'user'
          AND datetime(created_at) <= datetime('now', '-' || ? || ' seconds')
      `).all(Math.floor(seconds)) as { id: number; username: string }[];
      const update = db.prepare(`
        UPDATE users SET status = 'approved', updated_at = datetime('now')
        WHERE id = ? AND status = 'pending'
      `);
      const history = db.prepare(`
        INSERT INTO moderation_history (user_id, admin_id, action, reason)
        VALUES (?, NULL, 'auto_approved', 'Automatically approved after the configured registration delay')
      `);
      return candidates.filter((user) => {
        const result = update.run(user.id);
        if (result.changes === 0) return false;
        history.run(user.id);
        return true;
      });
    })();
    for (const user of approvedUsers) {
      createNotification(user.id, 'account_status', 'Account Approved', 'Your NEX account was automatically approved. Welcome!', {});
    }
  };
  autoApprovePendingRegistrations();
  const registrationApprovalTimer = setInterval(autoApprovePendingRegistrations, 5000);
  registrationApprovalTimer.unref?.();

  const app = express();
  app.set('trust proxy', 1);

  app.use(express.json({ limit: '2mb' }));
  app.use(express.urlencoded({ extended: true, limit: '2mb' }));

  // API responses contain account/session data and must never be cached by browsers or proxies.
  app.use('/api', (_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
    res.setHeader('Pragma', 'no-cache');
    next();
  });

  // Security headers compatible with AI Studio iframe preview
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, service: 'nex', timestamp: new Date().toISOString() });
  });

  app.use('/api/auth', authRouter);
  app.use('/api', mediaRouter);
  app.use('/api', socialRouter);
  app.use('/api', messagingRouter);
  app.use('/api', storiesRouter);
  app.use('/api', economyRouter);
  app.use('/api/admin', adminRouter);
  app.use('/api/quiz', quizRouter);

  const server = http.createServer(app);
  attachWebSocketServer(server);

  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: process.env.ENABLE_HMR === 'true' ? { server } : false,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    if (fs.existsSync(distDir)) {
      app.use(
        express.static(distDir, {
          setHeaders: (res, filePath) => {
            const fileName = path.basename(filePath);
            if (fileName === 'index.html' || fileName === 'sw.js' || fileName === 'manifest.webmanifest') {
              res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
            } else if (/\.[a-f0-9]{8,}\./i.test(fileName)) {
              res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
            } else {
              res.setHeader('Cache-Control', 'public, max-age=0, must-revalidate');
            }
          },
        })
      );
      app.get('*', (req, res, next) => {
        if (req.path.startsWith('/api/') || req.path.startsWith('/ws')) return next();
        res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  const PORT = Number(process.env.PORT || 3000);
  server.listen(PORT, '0.0.0.0', () => {
    console.log(`NEX server running on http://0.0.0.0:${PORT} (${isProd ? 'production' : 'development'})`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start NEX server:', err);
  process.exit(1);
});
