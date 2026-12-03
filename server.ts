import 'dotenv/config';
import express from 'express';
import http from 'http';
import path from 'path';
import fs from 'fs';
import { initDatabase } from './server/db.ts';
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

  const app = express();
  app.set('trust proxy', 1);

  app.use(express.json({ limit: '2mb' }));
  app.use(express.urlencoded({ extended: true, limit: '2mb' }));

  // Security headers compatible with AI Studio iframe preview
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  // Isolated Telegram Mini App storefront; existing NEX routes remain unchanged.\n  app.use('/store', express.static(path.resolve(process.cwd(), 'mini-app'), { index: 'index.html' }));\n  app.get('/api/health', (_req, res) => {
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
      app.use(express.static(distDir));
      app.get('*', (req, res, next) => {
        if (req.path.startsWith('/api/') || req.path.startsWith('/ws')) return next();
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
