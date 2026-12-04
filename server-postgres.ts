import 'dotenv/config';
import express from 'express';
import http from 'http';
import path from 'path';
import fs from 'fs';
import { createPostgresPool, initializePostgresSchema, initializePostgresEconomyCatalog, verifyPostgresConnection, withPostgresTransaction } from './server/postgres.ts';
import { attachPostgresWebSocketServer, sendPostgresToUser } from './server/postgres-realtime.ts';
import { createPostgresAuthRouter } from './server/routes/postgres-auth.ts';
import { createPostgresSocialRouter } from './server/routes/postgres-social.ts';
import { createPostgresMessagingRouter } from './server/routes/postgres-messaging.ts';
import { createPostgresStoriesRouter } from './server/routes/postgres-stories.ts';
import { createPostgresEconomyRouter } from './server/routes/postgres-economy.ts';
import { createPostgresAdminRouter } from './server/routes/postgres-admin.ts';
import { createPostgresAdminEconomyRouter } from './server/routes/postgres-admin-economy.ts';
import { createPostgresMediaRouter } from './server/routes/postgres-media.ts';
import { createPostgresQuizRouter } from './server/routes/postgres-quiz.ts';

function parseSetting(value: unknown, fallback: any) {
  if (typeof value !== 'string') return value ?? fallback;
  try { return JSON.parse(value); } catch { return value; }
}

async function startServer() {
  const pool = createPostgresPool();
  await verifyPostgresConnection(pool);
  await initializePostgresSchema(pool);
  if (process.env.NEX_POSTGRES_TEST_MODE !== 'true') {
    await initializePostgresEconomyCatalog(pool);
  }

  const autoApprovePendingRegistrations = async () => {
    try {
      // New user registrations are automatically approved after 45 seconds.
      // Do not let an old platform setting silently extend the waiting period.
      const seconds = 45;
      const approvedUsers = await withPostgresTransaction(pool, async client => {
        const candidates = await client.query(
          "UPDATE users SET status='approved',updated_at=CURRENT_TIMESTAMP::text WHERE status='pending' AND role='user' AND created_at::timestamptz <= NOW() - ($1::text || ' seconds')::interval RETURNING id",
          [Math.floor(seconds)],
        );
        for (const user of candidates.rows) {
          await client.query(
            "INSERT INTO moderation_history (user_id,admin_id,action,reason) VALUES ($1,NULL,'auto_approved','Automatically approved after 45 seconds')",
            [Number(user.id)],
          );
          await client.query(
            "INSERT INTO notifications (user_id,type,title,body,data_json) VALUES ($1,'account_status','Account Approved','Your NEX account was automatically approved. Welcome!','{}')",
            [Number(user.id)],
          );
        }
        return candidates.rows.map(user => Number(user.id));
      });
      for (const userId of approvedUsers) {
        sendPostgresToUser(userId,'notification:new',{type:'account_status',title:'Account Approved'});
      }
    } catch {
      console.error('NEX PostgreSQL registration auto-approval check failed.');
    }
  };

  await autoApprovePendingRegistrations();
  const registrationApprovalTimer = setInterval(() => { void autoApprovePendingRegistrations(); }, 5000);
  registrationApprovalTimer.unref?.();

  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '2mb' }));
  app.use(express.urlencoded({ extended: true, limit: '2mb' }));
  app.use('/api', (_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
    res.setHeader('Pragma', 'no-cache');
    next();
  });
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  app.get('/api/health', async (_req, res) => {
    try {
      await pool.query('SELECT 1');
      res.json({ ok: true, service: 'nex', database: 'postgresql', timestamp: new Date().toISOString() });
    } catch {
      res.status(503).json({ ok: false, service: 'nex', database: 'unavailable' });
    }
  });

  app.use('/api/auth', createPostgresAuthRouter(pool));
  app.use('/api', createPostgresMediaRouter(pool));
  // The economy router is mounted before authenticated routers so payment providers can call its signed webhook.
  app.use('/api', createPostgresEconomyRouter(pool));
  app.use('/api', createPostgresSocialRouter(pool));
  app.use('/api', createPostgresMessagingRouter(pool));
  app.use('/api', createPostgresStoriesRouter(pool));
  app.use('/api/admin', createPostgresAdminRouter(pool));
  app.use('/api/admin', createPostgresAdminEconomyRouter(pool));
  app.use('/api/quiz', createPostgresQuizRouter(pool));

  const server = http.createServer(app);
  attachPostgresWebSocketServer(server, pool);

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
      app.use(express.static(distDir, {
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
      }));
      app.get('*', (req, res, next) => {
        if (req.path.startsWith('/api/') || req.path.startsWith('/ws')) return next();
        res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  const port = Number(process.env.PORT || 3000);
  server.listen(port, '0.0.0.0', () => {
    console.log('NEX PostgreSQL server running on http://0.0.0.0:' + port + ' (' + (isProd ? 'production' : 'development') + ')');
  });

  const shutdown = () => {
    clearInterval(registrationApprovalTimer);
    server.close(() => { void pool.end(); });
  };
  process.once('SIGTERM', shutdown);
  process.once('SIGINT', shutdown);
}

startServer().catch((error) => {
  console.error('Failed to start NEX PostgreSQL server:', error instanceof Error ? error.message : 'Unknown startup error.');
  process.exit(1);
});
