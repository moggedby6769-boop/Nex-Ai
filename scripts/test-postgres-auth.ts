import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createHmac } from 'node:crypto';
import express from 'express';
import { createServer } from 'node:http';
import { WebSocket } from 'ws';
import { createPostgresPool, initializePostgresSchema, initializePostgresEconomyCatalog } from '../server/postgres.ts';
import { attachPostgresWebSocketServer } from '../server/postgres-realtime.ts';
import { createPostgresAuthRouter } from '../server/routes/postgres-auth.ts';
import { createPostgresMessagingRouter } from '../server/routes/postgres-messaging.ts';
import { createPostgresSocialRouter } from '../server/routes/postgres-social.ts';
import { createPostgresStoriesRouter } from '../server/routes/postgres-stories.ts';
import { createPostgresEconomyRouter } from '../server/routes/postgres-economy.ts';
import { createPostgresQuizRouter } from '../server/routes/postgres-quiz.ts';
import { createPostgresAdminRouter } from '../server/routes/postgres-admin.ts';
import { createPostgresAdminEconomyRouter } from '../server/routes/postgres-admin-economy.ts';
import { createPostgresMediaRouter } from '../server/routes/postgres-media.ts';

if (process.env.NEX_POSTGRES_TEST_MODE !== 'true') {
  throw new Error('Refusing to run PostgreSQL integration tests unless NEX_POSTGRES_TEST_MODE=true.');
}
const databaseUrl = process.env.DATABASE_URL || '';
const parsedUrl = new URL(databaseUrl);
if (!['localhost', '127.0.0.1', 'postgres'].includes(parsedUrl.hostname)) {
  throw new Error('Integration tests may only run against a local PostgreSQL test service.');
}

const pool = createPostgresPool(databaseUrl);
const app = express();
app.use(express.json());
app.use('/api/auth', createPostgresAuthRouter(pool));
app.use('/api', createPostgresMediaRouter(pool));
app.use('/api', createPostgresEconomyRouter(pool));
app.use('/api', createPostgresSocialRouter(pool));
app.use('/api', createPostgresMessagingRouter(pool));
app.use('/api', createPostgresStoriesRouter(pool));
app.use('/api/admin', createPostgresAdminRouter(pool));
app.use('/api/admin', createPostgresAdminEconomyRouter(pool));
app.use('/api/quiz', createPostgresQuizRouter(pool));
const server = createServer(app);
const wsServer = attachPostgresWebSocketServer(server, pool);

function cookieFrom(response: Response): string {
  return (response.headers.get('set-cookie') || '').split(';')[0];
}
async function request(base: string, path: string, init: RequestInit = {}) {
  return fetch(base + path, {
    ...init,
    headers: { 'content-type': 'application/json', ...(init.headers || {}) },
  });
}

function connectPostgresSocket(base: string, token: string): Promise<WebSocket> {
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(base.replace(/^http/, 'ws') + '/ws?token=' + encodeURIComponent(token));
    const timeout = setTimeout(() => {
      socket.terminate();
      reject(new Error('Timed out waiting for PostgreSQL WebSocket authentication.'));
    }, 5000);
    socket.on('message', raw => {
      try {
        const message = JSON.parse(raw.toString());
        if (message.event === 'ws:ready') {
          clearTimeout(timeout);
          resolve(socket);
        }
      } catch { /* Ignore non-JSON test messages. */ }
    });
    socket.once('error', error => {
      clearTimeout(timeout);
      reject(error);
    });
  });
}

function waitForPostgresSocketEvent(
  socket: WebSocket,
  eventName: string,
  predicate: (payload: any) => boolean = () => true,
): Promise<any> {
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      socket.off('message', handler);
      reject(new Error('Timed out waiting for WebSocket event: ' + eventName));
    }, 5000);
    const handler = (raw: Buffer) => {
      try {
        const message = JSON.parse(raw.toString());
        if (message.event !== eventName || !predicate(message.payload)) return;
        clearTimeout(timeout);
        socket.off('message', handler);
        resolve(message.payload);
      } catch { /* Ignore non-JSON test messages. */ }
    };
    socket.on('message', handler);
  });
}

let listening = false;
try {
  await initializePostgresSchema(pool);
  await pool.query(
    "INSERT INTO platform_settings (key, value_json) VALUES ('registration_approval_required', 'false') ON CONFLICT (key) DO UPDATE SET value_json = 'false'"
  );
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  listening = true;
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('Test server did not bind to a TCP port.');
  const base = `http://127.0.0.1:${address.port}`;
  const unauthenticatedUpload = await request(base, '/api/upload', { method: 'POST', headers: { 'x-requested-with': 'NEX' } });
  assert.equal(unauthenticatedUpload.status, 401, 'private media upload must require PostgreSQL authentication');
  const avatarUploadWithoutFile = await request(base, '/api/upload-avatar', { method: 'POST' });
  assert.equal(avatarUploadWithoutFile.status, 400, 'avatar upload should reject missing files');
  const missingMedia = await request(base, '/api/media/nex-ci-missing.pdf');
  assert.equal(missingMedia.status, 404, 'media route should safely report missing files');

  const anonymousMe = await request(base, '/api/auth/me');
  assert.equal(anonymousMe.status, 200, 'session introspection should allow anonymous visitors');
  assert.equal((await anonymousMe.json() as any).user, null, 'anonymous session introspection must not invent a user');

  const protectedRouteChecks = [
    '/api/me',
    '/api/chats',
    '/api/stories',
    '/api/marketplace/config',
    '/api/quiz/progress',
    '/api/admin/overview',
  ];
  for (const route of protectedRouteChecks) {
    const response = await request(base, route);
    assert.equal(response.status, 401, `unauthenticated request to ${route} must be rejected`);
  }

  const suffix = `${Date.now()}${Math.floor(Math.random() * 1000)}`;
  const phone1 = `+99890${suffix.slice(-7).padStart(7, '0')}`;
  const phone2 = `+99891${suffix.slice(-7).padStart(7, '0')}`;
  const username1 = `ci_user_${suffix}`.slice(0, 24);
  const username2 = `ci_user2_${suffix}`.slice(0, 24);
  const password = 'NexTestPassword123';

  const register1 = await request(base, '/api/auth/register', {
    method: 'POST',
    body: JSON.stringify({ phone: phone1, username: username1, fullName: 'NEX CI One', password }),
  });
  assert.equal(register1.status, 201, 'first account registration should succeed');
  const register2 = await request(base, '/api/auth/register', {
    method: 'POST',
    body: JSON.stringify({ phone: phone2, username: username2, fullName: 'NEX CI Two', password }),
  });
  assert.equal(register2.status, 201, 'second account registration should succeed');

  const login1 = await request(base, '/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ identifier: phone1, password }),
  });
  assert.equal(login1.status, 200, 'first login should succeed');
  const firstLogin = await login1.json() as any;
  assert.ok(firstLogin.token, 'login should return a bearer token');
  assert.equal(firstLogin.user.username, username1);
  const firstCookie = cookieFrom(login1);
  assert.ok(firstCookie.startsWith('nex_vault='), 'login should attach a device vault cookie');

  const uploadForm = new FormData();
  const uploadBytes = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 0]);
  uploadForm.append('file', new Blob([uploadBytes], { type: 'image/png' }), 'nex-ci-upload.png');
  const uploadResponse = await fetch(base + '/api/upload', {
    method: 'POST',
    headers: { authorization: `Bearer ${firstLogin.token}` },
    body: uploadForm,
  });
  assert.equal(uploadResponse.status, 201, 'authenticated media upload should succeed');
  const uploadedMedia = await uploadResponse.json() as any;
  assert.ok(typeof uploadedMedia.url === 'string' && uploadedMedia.url.startsWith('/api/media/'));
  const uploadedFilename = uploadedMedia.url.split('/').pop();
  assert.ok(uploadedFilename && /^[a-zA-Z0-9._-]+$/.test(uploadedFilename));
  const mediaResponse = await fetch(base + uploadedMedia.url, {
    headers: { authorization: `Bearer ${firstLogin.token}` },
  });
  assert.equal(mediaResponse.status, 200, 'uploaded private media should be retrievable by its owner');
  assert.deepEqual(new Uint8Array(await mediaResponse.arrayBuffer()), uploadBytes);
  const uploadDirectory = path.resolve(
    process.env.NEX_UPLOADS_DIR ||
    (process.env.RAILWAY_VOLUME_MOUNT_PATH
      ? path.join(process.env.RAILWAY_VOLUME_MOUNT_PATH, 'uploads')
      : path.resolve(process.cwd(), 'uploads')),
  );
  fs.rmSync(path.join(uploadDirectory, uploadedFilename), { force: true });

  const me1 = await request(base, '/api/auth/me', {
    headers: { authorization: `Bearer ${firstLogin.token}` },
  });
  assert.equal(me1.status, 200);
  const meBody = await me1.json() as any;
  assert.equal(meBody.user.id, firstLogin.user.id, '/me should resolve the persistent session');

  const savedChat = await pool.query(
    "SELECT id FROM chats WHERE type = 'saved' AND created_by = $1 LIMIT 1",
    [firstLogin.user.id],
  );
  assert.ok(savedChat.rows[0], 'registration should create Saved Messages');
  const messageBody = {
    type: 'text',
    content: 'NEX PostgreSQL persistence check',
    client_msg_id: `ci-${suffix}`,
  };
  const sentMessageResponse = await request(base, `/api/chats/${savedChat.rows[0].id}/messages`, {
    method: 'POST',
    headers: { authorization: `Bearer ${firstLogin.token}` },
    body: JSON.stringify(messageBody),
  });
  assert.equal(sentMessageResponse.status, 201, 'posting a chat message should succeed');
  const sentMessage = await sentMessageResponse.json() as any;
  assert.equal(sentMessage.message.content, messageBody.content);

  const duplicateMessageResponse = await request(base, `/api/chats/${savedChat.rows[0].id}/messages`, {
    method: 'POST',
    headers: { authorization: `Bearer ${firstLogin.token}` },
    body: JSON.stringify(messageBody),
  });
  assert.equal(duplicateMessageResponse.status, 200, 'repeated client message ID should be deduplicated');
  assert.equal((await duplicateMessageResponse.json() as any).message.id, sentMessage.message.id);

  const historyResponse = await request(base, `/api/chats/${savedChat.rows[0].id}/messages`, {
    headers: { authorization: `Bearer ${firstLogin.token}` },
  });
  assert.equal(historyResponse.status, 200, 'chat history should load');
  assert.ok((await historyResponse.json() as any).messages.some((message: any) => message.id === sentMessage.message.id));

  const reactionResponse = await request(base, `/api/messages/${sentMessage.message.id}/react`, {
    method: 'POST',
    headers: { authorization: `Bearer ${firstLogin.token}` },
    body: JSON.stringify({ emoji: '👍' }),
  });
  assert.equal(reactionResponse.status, 200, 'message reaction should be saved');
  assert.equal((await reactionResponse.json() as any).reactions[0].count, 1);

  const editResponse = await request(base, `/api/messages/${sentMessage.message.id}`, {
    method: 'PATCH',
    headers: { authorization: `Bearer ${firstLogin.token}` },
    body: JSON.stringify({ content: 'NEX PostgreSQL edited message' }),
  });
  assert.equal(editResponse.status, 200, 'message edit should succeed');
  assert.equal((await editResponse.json() as any).message.content, 'NEX PostgreSQL edited message');

  const messageSearch = await request(base, '/api/search?q=edited%20message', {
    headers: { authorization: `Bearer ${firstLogin.token}` },
  });
  assert.equal(messageSearch.status, 200);
  assert.ok((await messageSearch.json() as any).messages.some((message: any) => message.id === sentMessage.message.id));

  const readResponse = await request(base, `/api/chats/${savedChat.rows[0].id}/read`, {
    method: 'POST',
    headers: { authorization: `Bearer ${firstLogin.token}` },
    body: JSON.stringify({ messageId: sentMessage.message.id }),
  });
  assert.equal(readResponse.status, 200, 'read cursor should be saved');

  const secondPool = createPostgresPool(databaseUrl);
  try {
    const persisted = await secondPool.query(
      'SELECT content, client_msg_id FROM messages WHERE id = $1',
      [sentMessage.message.id],
    );
    assert.equal(persisted.rows[0]?.content, 'NEX PostgreSQL edited message', 'message edits should persist across independent database connections');
    assert.equal(persisted.rows[0]?.client_msg_id, messageBody.client_msg_id);
  } finally {
    await secondPool.end();
  }

  const login2 = await request(base, '/api/auth/login', {
    method: 'POST',
    headers: { cookie: firstCookie },
    body: JSON.stringify({ identifier: phone2, password }),
  });
  assert.equal(login2.status, 200, 'second login on the same device should succeed');
  const secondLogin = await login2.json() as any;
  const sharedCookie = cookieFrom(login2) || firstCookie;
  assert.equal(secondLogin.accounts.length, 2, 'both accounts should be attached to the device vault');

  const ordinaryUserAdminAccess = await request(base, '/api/admin/overview', {
    headers: { authorization: `Bearer ${secondLogin.token}` },
  });
  assert.equal(ordinaryUserAdminAccess.status, 403, 'ordinary users must not access administrator APIs');

  const realtimeChat = await pool.query(
    "INSERT INTO chats (type,title,created_by) VALUES ('group','CI Realtime Group',$1) RETURNING id",
    [firstLogin.user.id],
  );
  const realtimeChatId = Number(realtimeChat.rows[0].id);
  await pool.query(
    'INSERT INTO chat_members (chat_id,user_id,role) VALUES ($1,$2,$3),($1,$4,$5)',
    [realtimeChatId, firstLogin.user.id, 'owner', secondLogin.user.id, 'member'],
  );
  const firstSocket = await connectPostgresSocket(base, firstLogin.token);
  const secondPresence = waitForPostgresSocketEvent(
    firstSocket,
    'presence:update',
    payload => Number(payload.userId) === Number(secondLogin.user.id) && payload.online === true,
  );
  const secondSocket = await connectPostgresSocket(base, secondLogin.token);
  await secondPresence;
  const typingUpdate = waitForPostgresSocketEvent(
    secondSocket,
    'typing:update',
    payload => Number(payload.chatId) === realtimeChatId && Number(payload.userId) === Number(firstLogin.user.id),
  );
  firstSocket.send(JSON.stringify({ event: 'typing', payload: { chatId: realtimeChatId, isTyping: true } }));
  await typingUpdate;
  const offlinePresence = waitForPostgresSocketEvent(
    secondSocket,
    'presence:update',
    payload => Number(payload.userId) === Number(firstLogin.user.id) && payload.online === false,
  );
  firstSocket.close();
  await offlinePresence;
  secondSocket.close();

  process.env.NEX_MARKETPLACE_BETA_ENABLED = 'true';
  process.env.NEX_MARKETPLACE_CARD_NUMBER = '8600000000000000';
  process.env.NEX_MARKETPLACE_CARD_HOLDER = 'NEX CI TEST';
  process.env.NEX_MARKETPLACE_STARS_PER_100_UZS = '1000';
  process.env.NEX_MARKETPLACE_PREMIUM_3_MONTH_UZS = '25000';
  process.env.NEX_MARKETPLACE_PREMIUM_6_MONTH_UZS = '45000';
  process.env.NEX_MARKETPLACE_PREMIUM_12_MONTH_UZS = '80000';
  process.env.NEX_MARKETPLACE_STEAM_USD_RATE_UZS = '13000';

  const marketplaceConfig = await request(base, '/api/marketplace/config', {
    headers: { authorization: `Bearer ${firstLogin.token}` },
  });
  assert.equal(marketplaceConfig.status, 200);
  assert.equal((await marketplaceConfig.json() as any).enabled, true);

  const marketplaceOrderResponse = await request(base, '/api/marketplace/orders', {
    method: 'POST',
    headers: { authorization: `Bearer ${firstLogin.token}` },
    body: JSON.stringify({
      service: 'telegram_stars', quantity: 100, telegramUsername: '@nex_ci_user',
      email: 'nex-ci@example.test', idempotencyKey: `market-${suffix}`,
    }),
  });
  assert.equal(marketplaceOrderResponse.status, 201, 'marketplace order should be created');
  const marketplaceOrder = await marketplaceOrderResponse.json() as any;
  const paidOrder = await request(base, `/api/marketplace/orders/${marketplaceOrder.order.id}/paid`, {
    method: 'POST',
    headers: { authorization: `Bearer ${firstLogin.token}` },
  });
  assert.equal(paidOrder.status, 200, 'paid marker should move order to admin verification');
  assert.equal((await paidOrder.json() as any).status, 'awaiting_verification');

  const myOrders = await request(base, '/api/marketplace/orders/mine', {
    headers: { authorization: `Bearer ${firstLogin.token}` },
  });
  assert.ok((await myOrders.json() as any).orders.some((order: any) => order.id === marketplaceOrder.order.id));
  const walletTransactions = await request(base, '/api/wallet/transactions', {
    headers: { authorization: `Bearer ${firstLogin.token}` },
  });
  assert.equal(walletTransactions.status, 200);

  const quizSessionId = `quiz-${suffix}`;
  const quizSessionStart = await request(base, '/api/quiz/session', {
    method: 'POST', headers: { authorization: `Bearer ${firstLogin.token}` },
    body: JSON.stringify({ sessionId: quizSessionId, action: 'start' }),
  });
  assert.equal(quizSessionStart.status, 200, 'quiz session should start');
  const quizEvent = await request(base, '/api/quiz/events', {
    method: 'POST', headers: { authorization: `Bearer ${firstLogin.token}` },
    body: JSON.stringify({ type: 'answer', sessionId: quizSessionId, level: 'Beginner', topic: 'Grammar', question: 'Choose the verb', selectedAnswer: 'is', correctAnswer: 'is', correct: true }),
  });
  assert.equal(quizEvent.status, 200, 'quiz event should persist');
  const quizProgressSave = await request(base, '/api/quiz/progress', {
    method: 'PUT', headers: { authorization: `Bearer ${firstLogin.token}` },
    body: JSON.stringify({ xp: 125, completed: 2, streak: 3, unlocked: 2, correct: 8, total: 10, words: ['apple'], missed: [], done: ['lesson-1'], activity: { lastDay: '2026-12-04' } }),
  });
  assert.equal(quizProgressSave.status, 200, 'quiz progress should save');
  const quizProgress = await request(base, '/api/quiz/progress', {
    headers: { authorization: `Bearer ${firstLogin.token}` },
  });
  const quizProgressBody = await quizProgress.json() as any;
  assert.equal(quizProgressBody.progress.xp, 125);
  assert.equal(quizProgressBody.progress.streak, 3);
  const quizVocabulary = await request(base, '/api/quiz/vocabulary', {
    method: 'POST', headers: { authorization: `Bearer ${firstLogin.token}` },
    body: JSON.stringify({ level: 'Beginner', existingWords: [] }),
  });
  assert.equal(quizVocabulary.status, 200, 'offline vocabulary fallback should work without Gemini');
  assert.ok((await quizVocabulary.json() as any).words.length > 0);
  const quizPractice = await request(base, '/api/quiz/practice', {
    method: 'POST', headers: { authorization: `Bearer ${firstLogin.token}` },
    body: JSON.stringify({ level: 'Beginner', category: 'Vocabulary' }),
  });
  assert.equal(quizPractice.status, 200);
  const quizLeaderboard = await request(base, '/api/quiz/leaderboard', {
    headers: { authorization: `Bearer ${firstLogin.token}` },
  });
  assert.ok((await quizLeaderboard.json() as any).leaderboard.some((row: any) => row.id === firstLogin.user.id));
  const quizSessionEnd = await request(base, '/api/quiz/session', {
    method: 'POST', headers: { authorization: `Bearer ${firstLogin.token}` },
    body: JSON.stringify({ sessionId: quizSessionId, action: 'end' }),
  });
  assert.equal(quizSessionEnd.status, 200);

  const homeworkNoKey = await request(base, '/api/quiz/homework', {
    method: 'POST', headers: { authorization: `Bearer ${firstLogin.token}` },
    body: JSON.stringify({ submission: 'I went to school yesterday.', level: 'Beginner', topic: 'Past Simple' }),
  });
  assert.equal(homeworkNoKey.status, 503, 'homework review should clearly report a missing Gemini key');
  await pool.query(
    "INSERT INTO quiz_events (user_id,event_type,level_name,topic,question,selected_answer,detail) VALUES ($1,'homework_submit','Beginner','CI limit','first','first','test'),($1,'homework_submit','Beginner','CI limit','second','second','test')",
    [firstLogin.user.id],
  );
  const homeworkLimit = await request(base, '/api/quiz/homework', {
    method: 'POST', headers: { authorization: `Bearer ${firstLogin.token}` },
    body: JSON.stringify({ submission: 'I went to school yesterday.', level: 'Beginner', topic: 'Past Simple' }),
  });
  assert.equal(homeworkLimit.status, 402, 'free homework daily limit should be enforced before AI request');
  await pool.query("DELETE FROM quiz_events WHERE user_id=$1 AND topic='CI limit'",[firstLogin.user.id]);

  await pool.query("UPDATE users SET role = 'admin' WHERE id = $1", [firstLogin.user.id]);

  const adminOrders = await request(base, '/api/admin/marketplace/orders', {
    headers: { authorization: `Bearer ${firstLogin.token}` },
  });
  assert.equal(adminOrders.status, 200, 'admin should load marketplace orders');

  const adminEconomy = await request(base, '/api/admin/economy', {
    headers: { authorization: `Bearer ${firstLogin.token}` },
  });
  assert.equal(adminEconomy.status, 200, 'admin should load economy overview');
  const adminEconomyBody = await adminEconomy.json() as any;
  assert.ok(Array.isArray(adminEconomyBody.packages));
  assert.ok(Array.isArray(adminEconomyBody.plans));
  assert.ok(Array.isArray(adminEconomyBody.payments));
  assert.ok(Array.isArray(adminEconomyBody.telegramOrders));
  assert.ok(Array.isArray(adminEconomyBody.ledger));

  const adminOverview = await request(base, '/api/admin/overview', {
    headers: { authorization: `Bearer ${firstLogin.token}` },
  });
  assert.equal(adminOverview.status, 200, 'admin dashboard overview should load');
  assert.ok((await adminOverview.json() as any).overview.totalUsers >= 2);

  const adminStudents = await request(base, '/api/admin/quiz/students', {
    headers: { authorization: `Bearer ${firstLogin.token}` },
  });
  assert.equal(adminStudents.status, 200, 'admin should load quiz students');
  assert.ok(Array.isArray((await adminStudents.json() as any).students));

  const studentActivity = await request(base, `/api/admin/quiz/students/${secondLogin.user.id}/activity`, {
    headers: { authorization: `Bearer ${firstLogin.token}` },
  });
  assert.equal(studentActivity.status, 200, 'admin should load student activity');
  assert.ok(Array.isArray((await studentActivity.json() as any).sessions));

  const teacherMessage = await request(base, `/api/admin/quiz/students/${secondLogin.user.id}/message`, {
    method: 'POST', headers: { authorization: `Bearer ${firstLogin.token}` },
    body: JSON.stringify({ title: 'NEX CI teacher note', body: 'Keep learning!' }),
  });
  assert.equal(teacherMessage.status, 200, 'admin should send a teacher message');

  const userDetails = await request(base, `/api/admin/users/${secondLogin.user.id}/details`, {
    headers: { authorization: `Bearer ${firstLogin.token}` },
  });
  assert.equal(userDetails.status, 200, 'admin should load user details');
  assert.equal((await userDetails.json() as any).user.id, secondLogin.user.id);

  const moderationHistory = await request(base, '/api/admin/moderation-history', {
    headers: { authorization: `Bearer ${firstLogin.token}` },
  });
  assert.equal(moderationHistory.status, 200, 'admin should load moderation history');
  assert.ok(Array.isArray((await moderationHistory.json() as any).history));

  const adminAuditLogs = await request(base, '/api/admin/audit-logs', {
    headers: { authorization: `Bearer ${firstLogin.token}` },
  });
  assert.equal(adminAuditLogs.status, 200, 'admin should load audit logs');
  assert.ok(Array.isArray((await adminAuditLogs.json() as any).logs));

  const activeSessions = await request(base, '/api/admin/sessions', {
    headers: { authorization: `Bearer ${firstLogin.token}` },
  });
  assert.equal(activeSessions.status, 200, 'admin should load active sessions');

  const announcement = await request(base, '/api/admin/announcements', {
    method: 'POST', headers: { authorization: `Bearer ${firstLogin.token}` },
    body: JSON.stringify({ title: 'NEX CI announcement', body: 'Test announcement', targetScope: 'selected', selectedUserIds: [secondLogin.user.id] }),
  });
  assert.equal(announcement.status, 201, 'admin should publish a selected-user announcement');
  assert.equal((await announcement.json() as any).recipients, 1);

  const adminUsers = await request(base, '/api/admin/users', {
    headers: { authorization: `Bearer ${firstLogin.token}` },
  });
  assert.equal(adminUsers.status, 200, 'admin user list should load');
  assert.ok((await adminUsers.json() as any).users.some((user: any) => user.id === secondLogin.user.id));

  const registrationHistory = await request(base, '/api/admin/registrations-history', {
    headers: { authorization: `Bearer ${firstLogin.token}` },
  });
  assert.equal(registrationHistory.status, 200);

  const adminSettings = await request(base, '/api/admin/settings', {
    headers: { authorization: `Bearer ${firstLogin.token}` },
  });
  assert.equal(adminSettings.status, 200, 'admin settings should load');
  const updateSettings = await request(base, '/api/admin/settings', {
    method: 'PATCH', headers: { authorization: `Bearer ${firstLogin.token}` },
    body: JSON.stringify({ settings: { nex_ci_admin_setting: 'enabled' } }),
  });
  assert.equal(updateSettings.status, 200, 'admin settings should save');

  const reports = await request(base, '/api/admin/reports', {
    headers: { authorization: `Bearer ${firstLogin.token}` },
  });
  assert.equal(reports.status, 200, 'admin reports should load');

  const reportSeed = await pool.query(
    "INSERT INTO reports (reporter_id,target_type,target_id,reason,details) VALUES ($1,'user',$2,'CI review','Test moderation workflow') RETURNING id",
    [firstLogin.user.id,secondLogin.user.id],
  );
  const resolveReport = await request(base, `/api/admin/reports/${reportSeed.rows[0].id}/resolve`, {
    method: 'POST', headers: { authorization: `Bearer ${firstLogin.token}` },
    body: JSON.stringify({ status: 'reviewing', note: 'CI moderation review' }),
  });
  assert.equal(resolveReport.status, 200, 'admin should update report review status');
  const reportAfterReview = await pool.query('SELECT status,resolution_note,resolved_by FROM reports WHERE id=$1',[reportSeed.rows[0].id]);
  assert.equal(reportAfterReview.rows[0].status,'reviewing');
  assert.equal(reportAfterReview.rows[0].resolution_note,'CI moderation review');

  const communitySeed = await pool.query(
    "INSERT INTO chats (type,title,created_by) VALUES ('group','CI Community',$1) RETURNING id",
    [firstLogin.user.id],
  );
  const communityId = Number(communitySeed.rows[0].id);
  const communities = await request(base, '/api/admin/communities', {
    headers: { authorization: `Bearer ${firstLogin.token}` },
  });
  assert.equal(communities.status, 200, 'admin should load communities');
  assert.ok((await communities.json() as any).communities.some((item: any) => Number(item.id) === communityId));
  const updateCommunity = await request(base, `/api/admin/communities/${communityId}`, {
    method: 'PATCH', headers: { authorization: `Bearer ${firstLogin.token}` },
    body: JSON.stringify({ title: 'CI Updated Community', is_public: true }),
  });
  assert.equal(updateCommunity.status, 200, 'admin should update community');
  const deleteCommunity = await request(base, `/api/admin/communities/${communityId}`, {
    method: 'DELETE', headers: { authorization: `Bearer ${firstLogin.token}` },
  });
  assert.equal(deleteCommunity.status, 200, 'admin should delete community');

  const verifyUser = await request(base, `/api/admin/users/${secondLogin.user.id}/verify`, {
    method: 'POST', headers: { authorization: `Bearer ${firstLogin.token}` },
    body: JSON.stringify({ verified: true }),
  });
  assert.equal(verifyUser.status, 200, 'admin should verify a user');

  const auditLogs = await request(base, '/api/admin/audit-logs', {
    headers: { authorization: `Bearer ${firstLogin.token}` },
  });
  assert.equal(auditLogs.status, 200, 'admin should load audit logs');
  assert.ok(Array.isArray((await auditLogs.json() as any).logs));

  const packageSeed = await pool.query(
    "INSERT INTO stars_packages (name,stars_amount,price_uzs,bonus_stars,is_popular,is_enabled) VALUES ('CI Stars',100,10000,10,0,1) RETURNING id"
  );
  const packageId = Number(packageSeed.rows[0].id);
  const patchPackage = await request(base, `/api/admin/economy/packages/${packageId}`, {
    method: 'PATCH', headers: { authorization: `Bearer ${firstLogin.token}` },
    body: JSON.stringify({ price_uzs: 12000, bonus_stars: 20 }),
  });
  assert.equal(patchPackage.status, 200, 'admin should update Stars package');

  const planSeed = await pool.query(
    "INSERT INTO premium_plans (name,duration_days,price_uzs,price_stars,benefits_json,is_enabled) VALUES ('CI Premium',30,50000,500,'[]',1) RETURNING id"
  );
  const planId = Number(planSeed.rows[0].id);
  const patchPlan = await request(base, `/api/admin/economy/plans/${planId}`, {
    method: 'PATCH', headers: { authorization: `Bearer ${firstLogin.token}` },
    body: JSON.stringify({ price_uzs: 55000, is_enabled: true }),
  });
  assert.equal(patchPlan.status, 200, 'admin should update Premium plan');

  const initiatePayment = await request(base, '/api/payments/initiate', {
    method: 'POST', headers: { authorization: `Bearer ${secondLogin.token}` },
    body: JSON.stringify({ provider: 'click', itemType: 'stars_package', itemId: packageId, idempotencyKey: `ci-initiate-${suffix}` }),
  });
  assert.equal(initiatePayment.status, 424, 'payment initiation should explain missing merchant credentials');
  const initiatedBody = await initiatePayment.json() as any;
  assert.equal(initiatedBody.status, 'awaiting_provider_credentials');
  const retryPayment = await request(base, '/api/payments/initiate', {
    method: 'POST', headers: { authorization: `Bearer ${secondLogin.token}` },
    body: JSON.stringify({ provider: 'click', itemType: 'stars_package', itemId: packageId, idempotencyKey: `ci-initiate-${suffix}` }),
  });
  assert.equal(retryPayment.status, 200, 'payment initiation should be idempotent');

  const telegramOrderRequest = await request(base, '/api/telegram-orders', {
    method: 'POST', headers: { authorization: `Bearer ${secondLogin.token}` },
    body: JSON.stringify({ itemType: 'stars_package', itemId: packageId, reason: 'CI manual payment', idempotencyKey: `ci-telegram-request-${suffix}` }),
  });
  assert.equal(telegramOrderRequest.status, 201, 'user should create a manual Telegram purchase order');
  assert.ok((await telegramOrderRequest.json() as any).telegramUrl.startsWith('https://t.me/SkinPorts?text='));

  process.env.CLICK_SECRET_KEY = 'nex-ci-webhook-secret';
  const webhookPayment = await pool.query(
    "INSERT INTO payment_transactions (user_id,provider,item_type,item_id,amount_uzs,status,idempotency_key) VALUES ($1,'click','stars_package',$2,12000,'pending',$3) RETURNING id",
    [secondLogin.user.id,packageId,`ci-webhook-${suffix}`],
  );
  const webhookPayload = { transactionId: Number(webhookPayment.rows[0].id), providerTxId: 'ci-click-provider', status: 'verified' };
  const webhookSignature = createHmac('sha256', process.env.CLICK_SECRET_KEY).update(JSON.stringify({ txId: webhookPayload.transactionId, providerTxId: webhookPayload.providerTxId, status: webhookPayload.status })).digest('hex');
  const paymentWebhook = await request(base, '/api/payments/webhook/click', {
    method: 'POST', headers: { 'x-nex-signature': webhookSignature },
    body: JSON.stringify(webhookPayload),
  });
  assert.equal(paymentWebhook.status, 200, 'public payment webhook should verify a signed transaction');
  assert.equal((await paymentWebhook.json() as any).status, 'verified');
  const webhookState = await pool.query('SELECT status FROM payment_transactions WHERE id=$1',[webhookPayment.rows[0].id]);
  assert.equal(webhookState.rows[0].status,'verified');
  delete process.env.CLICK_SECRET_KEY;

  const paymentSeed = await pool.query(
    "INSERT INTO payment_transactions (user_id,provider,item_type,item_id,amount_uzs,status,idempotency_key) VALUES ($1,'click','stars_package',$2,12000,'verified',$3) RETURNING id",
    [secondLogin.user.id,packageId,`ci-payment-${suffix}`],
  );
  const refundPayment = await request(base, `/api/admin/economy/payments/${paymentSeed.rows[0].id}/refund`, {
    method: 'POST', headers: { authorization: `Bearer ${firstLogin.token}` },
  });
  assert.equal(refundPayment.status, 200, 'admin should refund verified payment');
  const refunded = await pool.query('SELECT status FROM payment_transactions WHERE id=$1',[paymentSeed.rows[0].id]);
  assert.equal(refunded.rows[0].status,'refunded');

  const telegramStarsOrder = await pool.query(
    "INSERT INTO telegram_purchase_orders (user_id,item_type,item_id,item_name,amount_uzs,reason,status,idempotency_key) VALUES ($1,'stars_package',$2,'CI Stars',12000,'manual payment','pending',$3) RETURNING id",
    [secondLogin.user.id,packageId,`ci-telegram-stars-${suffix}`],
  );
  const resolveStarsOrder = await request(base, `/api/admin/economy/telegram-orders/${telegramStarsOrder.rows[0].id}/resolve`, {
    method: 'POST', headers: { authorization: `Bearer ${firstLogin.token}` },
    body: JSON.stringify({ action: 'confirm' }),
  });
  assert.equal(resolveStarsOrder.status,200,'admin should confirm Telegram Stars order');
  assert.equal((await resolveStarsOrder.json() as any).credited,120);

  const telegramPremiumOrder = await pool.query(
    "INSERT INTO telegram_purchase_orders (user_id,item_type,item_id,item_name,amount_uzs,reason,status,idempotency_key) VALUES ($1,'premium_plan',$2,'CI Premium',55000,'manual payment','pending',$3) RETURNING id",
    [secondLogin.user.id,planId,`ci-telegram-premium-${suffix}`],
  );
  const resolvePremiumOrder = await request(base, `/api/admin/economy/telegram-orders/${telegramPremiumOrder.rows[0].id}/resolve`, {
    method: 'POST', headers: { authorization: `Bearer ${firstLogin.token}` },
    body: JSON.stringify({ action: 'confirm' }),
  });
  assert.equal(resolvePremiumOrder.status,200,'admin should confirm Telegram Premium order');
  const premiumAfterTelegramOrder = await pool.query('SELECT is_premium,premium_expires_at FROM users WHERE id=$1',[secondLogin.user.id]);
  assert.equal(Number(premiumAfterTelegramOrder.rows[0].is_premium),1);
  assert.ok(premiumAfterTelegramOrder.rows[0].premium_expires_at);



  const confirmOrder = await request(base, `/api/admin/marketplace/orders/${marketplaceOrder.order.id}`, {
    method: 'PATCH', headers: { authorization: `Bearer ${firstLogin.token}` },
    body: JSON.stringify({ action: 'confirm', adminNote: 'CI payment verification' }),
  });
  assert.equal(confirmOrder.status, 200, 'admin should confirm marketplace payment');
  assert.equal((await confirmOrder.json() as any).status, 'payment_confirmed');

  const completeOrder = await request(base, `/api/admin/marketplace/orders/${marketplaceOrder.order.id}`, {
    method: 'PATCH', headers: { authorization: `Bearer ${firstLogin.token}` },
    body: JSON.stringify({ action: 'complete', adminNote: 'CI order completed' }),
  });
  assert.equal(completeOrder.status, 200, 'admin should complete marketplace order');

  const grantStars = await request(base, `/api/admin/users/${secondLogin.user.id}/stars`, {
    method: 'POST', headers: { authorization: `Bearer ${firstLogin.token}` },
    body: JSON.stringify({ amount: 500, reason: 'PostgreSQL integration test' }),
  });
  assert.equal(grantStars.status, 200, 'admin should grant Stars');
  assert.equal((await grantStars.json() as any).balance, 740);

  const grantPremium = await request(base, `/api/admin/users/${secondLogin.user.id}/premium`, {
    method: 'POST', headers: { authorization: `Bearer ${firstLogin.token}` },
    body: JSON.stringify({ grant: true, days: 30 }),
  });
  assert.equal(grantPremium.status, 200, 'admin should grant Premium');
  const premiumCheck = await pool.query('SELECT is_premium FROM users WHERE id = $1', [secondLogin.user.id]);
  assert.equal(Number(premiumCheck.rows[0].is_premium), 1);

  const giftSeed = await pool.query(
    "INSERT INTO gifts (slug,name,description,price_stars,rarity,collection_name) VALUES ($1,'CI Admin Gift','Test collectible',50,'rare','CI Collection') RETURNING id",
    [`ci-admin-gift-${suffix}`],
  );
  const giftId = Number(giftSeed.rows[0].id);
  const adminGiftCatalog = await request(base, '/api/admin/gifts?q=CI%20Admin%20Gift', {
    headers: { authorization: `Bearer ${firstLogin.token}` },
  });
  assert.equal(adminGiftCatalog.status, 200, 'admin should load gift catalog');
  assert.ok((await adminGiftCatalog.json() as any).gifts.some((gift: any) => Number(gift.id) === giftId));

  const updateGift = await request(base, `/api/admin/gifts/${giftId}`, {
    method: 'PATCH', headers: { authorization: `Bearer ${firstLogin.token}` },
    body: JSON.stringify({ price_stars: 75, is_featured: true }),
  });
  assert.equal(updateGift.status, 200, 'admin should update a gift');
  const createGift = await request(base, '/api/admin/gifts', {
    method: 'POST', headers: { authorization: `Bearer ${firstLogin.token}` },
    body: JSON.stringify({ name: 'CI Created Gift', price_stars: 35, collection_name: 'CI Collection' }),
  });
  assert.equal(createGift.status, 201, 'admin should create a gift');

  const grantGift = await request(base, `/api/admin/users/${secondLogin.user.id}/gift`, {
    method: 'POST', headers: { authorization: `Bearer ${firstLogin.token}` },
    body: JSON.stringify({ giftId, message: 'NEX CI gift grant' }),
  });
  assert.equal(grantGift.status, 201, 'admin should grant a collectible gift');
  const userGifts = await request(base, `/api/admin/users/${secondLogin.user.id}/gifts`, {
    headers: { authorization: `Bearer ${firstLogin.token}` },
  });
  assert.equal(userGifts.status, 200);
  assert.ok((await userGifts.json() as any).gifts.length > 0);

  const storeView = await request(base, '/api/store', {
    headers: { authorization: `Bearer ${secondLogin.token}` },
  });
  assert.equal(storeView.status, 200, 'user store should load');
  assert.ok((await storeView.json() as any).gifts.some((gift: any) => Number(gift.id) === giftId));
  const giftCatalog = await request(base, '/api/gifts/catalog?search=CI%20Admin%20Gift', {
    headers: { authorization: `Bearer ${secondLogin.token}` },
  });
  assert.equal(giftCatalog.status, 200, 'gift catalog should load');
  assert.ok((await giftCatalog.json() as any).gifts.some((gift: any) => Number(gift.id) === giftId));
  const favoriteGift = await request(base, `/api/gifts/${giftId}/favorite`, {
    method: 'POST', headers: { authorization: `Bearer ${secondLogin.token}` },
  });
  assert.equal(favoriteGift.status, 200);
  assert.equal((await favoriteGift.json() as any).is_favorite, true);

  const inventorySeed = await pool.query('SELECT id FROM gift_inventory WHERE owner_id=$1 AND gift_id=$2 ORDER BY id DESC LIMIT 1',[secondLogin.user.id,giftId]);
  assert.ok(inventorySeed.rows[0], 'admin gift grant should create user inventory');
  const inventoryId = Number(inventorySeed.rows[0].id);
  const inventoryDetails = await request(base, `/api/gifts/inventory/${inventoryId}`, {
    headers: { authorization: `Bearer ${secondLogin.token}` },
  });
  assert.equal(inventoryDetails.status, 200, 'gift inventory details should load');
  const openInventory = await request(base, `/api/gifts/inventory/${inventoryId}/open`, {
    method: 'POST', headers: { authorization: `Bearer ${secondLogin.token}` },
  });
  assert.equal(openInventory.status, 200, 'gift should open');
  const updateInventory = await request(base, `/api/gifts/inventory/${inventoryId}`, {
    method: 'PATCH', headers: { authorization: `Bearer ${secondLogin.token}` },
    body: JSON.stringify({ is_pinned: true, is_displayed_on_profile: true, display_order: 2 }),
  });
  assert.equal(updateInventory.status, 200, 'inventory preferences should update');
  const reorderInventory = await request(base, '/api/gifts/inventory/reorder', {
    method: 'POST', headers: { authorization: `Bearer ${secondLogin.token}` },
    body: JSON.stringify({ orderedIds: [inventoryId] }),
  });
  assert.equal(reorderInventory.status, 200, 'inventory order should save');

  const listGift = await request(base, '/api/gifts/marketplace/list', {
    method: 'POST', headers: { authorization: `Bearer ${secondLogin.token}` },
    body: JSON.stringify({ inventoryId, priceStars: 100 }),
  });
  assert.equal(listGift.status, 201, 'user should list a collectible');
  const giftMarketplace = await request(base, '/api/gifts/marketplace?search=CI%20Admin%20Gift', {
    headers: { authorization: `Bearer ${firstLogin.token}` },
  });
  assert.equal(giftMarketplace.status, 200);
  const listing = (await giftMarketplace.json() as any).listings.find((item: any) => Number(item.inventory_id) === inventoryId);
  assert.ok(listing, 'active collectible listing should be visible');
  const cancelListing = await request(base, `/api/gifts/marketplace/${listing.listing_id}`, {
    method: 'DELETE', headers: { authorization: `Bearer ${secondLogin.token}` },
  });
  assert.equal(cancelListing.status, 200, 'seller should cancel listing');

  const relistGift = await request(base, '/api/gifts/marketplace/list', {
    method: 'POST', headers: { authorization: `Bearer ${secondLogin.token}` },
    body: JSON.stringify({ inventoryId, priceStars: 125 }),
  });
  assert.equal(relistGift.status, 201);
  await pool.query("INSERT INTO stars_wallets (user_id,balance,total_earned,total_spent) VALUES ($1,500,500,0) ON CONFLICT (user_id) DO UPDATE SET balance=GREATEST(stars_wallets.balance,500)",[firstLogin.user.id]);
  const buyGift = await request(base, `/api/gifts/marketplace/${(await relistGift.json() as any).listingId}/buy`, {
    method: 'POST', headers: { authorization: `Bearer ${firstLogin.token}` },
    body: JSON.stringify({ idempotencyKey: `ci-resale-${suffix}` }),
  });
  assert.equal(buyGift.status, 200, 'buyer should purchase a listed collectible');
  assert.equal(Number((await pool.query('SELECT owner_id FROM gift_inventory WHERE id=$1',[inventoryId])).rows[0].owner_id),firstLogin.user.id);

  const upgradeGift = await request(base, `/api/gifts/inventory/${inventoryId}/upgrade`, {
    method: 'POST', headers: { authorization: `Bearer ${firstLogin.token}` },
    body: JSON.stringify({ idempotencyKey: `ci-upgrade-${suffix}` }),
  });
  assert.equal(upgradeGift.status, 200, 'new owner should upgrade a collectible');

  const storeItemSeed = await pool.query(
    "INSERT INTO store_items (category,slug,name,description,price_stars) VALUES ('theme',$1,'CI Theme','Test store item',25) RETURNING id",
    [`ci-theme-${suffix}`],
  );
  const buyStoreItem = await request(base, '/api/store/buy-item', {
    method: 'POST', headers: { authorization: `Bearer ${firstLogin.token}` },
    body: JSON.stringify({ itemId: Number(storeItemSeed.rows[0].id), idempotencyKey: `ci-store-${suffix}` }),
  });
  assert.equal(buyStoreItem.status, 200, 'user should purchase a Stars store item');

  const premiumPlanSeed = await pool.query(
    "INSERT INTO premium_plans (name,duration_days,price_uzs,price_stars,benefits_json) VALUES ('CI Stars Plan',30,10000,100,'[]') RETURNING id",
  );
  const activatePremiumStars = await request(base, '/api/premium/activate-with-stars', {
    method: 'POST', headers: { authorization: `Bearer ${firstLogin.token}` },
    body: JSON.stringify({ planId: Number(premiumPlanSeed.rows[0].id), idempotencyKey: `ci-premium-stars-${suffix}` }),
  });
  assert.equal(activatePremiumStars.status, 200, 'user should activate Premium with Stars');

  const mintGiftForFriend = await request(base, '/api/gifts/purchase', {
    method: 'POST', headers: { authorization: `Bearer ${secondLogin.token}` },
    body: JSON.stringify({ giftId, recipientId: firstLogin.user.id, message: 'A gift from NEX CI', idempotencyKey: `ci-gift-purchase-${suffix}` }),
  });
  assert.equal(mintGiftForFriend.status, 201, 'user should mint and gift a collectible');
  const mintedInventory = await pool.query('SELECT id,owner_id FROM gift_inventory WHERE owner_id=$1 AND gift_id=$2 ORDER BY id DESC LIMIT 1',[firstLogin.user.id,giftId]);
  assert.ok(mintedInventory.rows[0], 'gift purchase should create recipient inventory');

  const transferGift = await request(base, '/api/gifts/send', {
    method: 'POST', headers: { authorization: `Bearer ${firstLogin.token}` },
    body: JSON.stringify({ inventoryId: Number(mintedInventory.rows[0].id), recipientId: secondLogin.user.id, message: 'Passing the gift along', isAnonymous: false }),
  });
  assert.equal(transferGift.status, 200, 'user should transfer a collectible to another user');
  const transferredOwner = await pool.query('SELECT owner_id FROM gift_inventory WHERE id=$1',[Number(mintedInventory.rows[0].id)]);
  assert.equal(Number(transferredOwner.rows[0].owner_id),secondLogin.user.id);

  const notifications = await request(base, '/api/notifications', {
    headers: { authorization: `Bearer ${secondLogin.token}` },
  });
  assert.equal(notifications.status, 200);
  assert.ok((await notifications.json() as any).notifications.length > 0);
  const markNotificationsRead = await request(base, '/api/notifications/read', {
    method: 'POST', headers: { authorization: `Bearer ${secondLogin.token}` },
    body: JSON.stringify({}),
  });
  assert.equal(markNotificationsRead.status, 200);

  const giveaway = await request(base, '/api/admin/giveaways', {
    method: 'POST', headers: { authorization: `Bearer ${firstLogin.token}` },
    body: JSON.stringify({ title: 'NEX CI giveaway', prizeType: 'stars', starsAmount: 25, eligibility: 'selected', selectedUserIds: [secondLogin.user.id], quantity: 1 }),
  });
  assert.equal(giveaway.status, 201, 'admin should execute a giveaway');
  assert.equal((await giveaway.json() as any).giveaway.winners.length, 1);
  const giveawayList = await request(base, '/api/admin/giveaways', {
    headers: { authorization: `Bearer ${firstLogin.token}` },
  });
  assert.equal(giveawayList.status, 200);
  assert.ok((await giveawayList.json() as any).giveaways.length > 0);

  const resetSeed = await pool.query(
    "INSERT INTO password_resets (user_id,status,reason,new_password_hash) VALUES ($1,'pending','CI reset request','unused-test-hash') RETURNING id",
    [secondLogin.user.id],
  );
  const resetQueue = await request(base, '/api/admin/password-resets', {
    headers: { authorization: `Bearer ${firstLogin.token}` },
  });
  assert.equal(resetQueue.status, 200);
  assert.ok((await resetQueue.json() as any).resets.some((item: any) => Number(item.id) === Number(resetSeed.rows[0].id)));
  const rejectReset = await request(base, `/api/admin/password-resets/${resetSeed.rows[0].id}/resolve`, {
    method: 'POST', headers: { authorization: `Bearer ${firstLogin.token}` },
    body: JSON.stringify({ action: 'reject' }),
  });
  assert.equal(rejectReset.status, 200, 'senior admin should reject a reset request');

  await pool.query(
    "INSERT INTO email_verifications (user_id,email,status) VALUES ($1,'ci-email@example.test','pending') ON CONFLICT (user_id) DO UPDATE SET email=EXCLUDED.email,status='pending'",
    [secondLogin.user.id],
  );
  const emailQueue = await request(base, '/api/admin/email-verifications', {
    headers: { authorization: `Bearer ${firstLogin.token}` },
  });
  assert.equal(emailQueue.status, 200);
  const adminEmailRequest = (await emailQueue.json() as any).requests.find((item: any) => item.user_id === secondLogin.user.id || Number(item.user_id) === secondLogin.user.id);
  assert.ok(adminEmailRequest, 'email verification request should be listed');
  const prepareEmail = await request(base, `/api/admin/email-verifications/${adminEmailRequest.id}/prepare`, {
    method: 'POST', headers: { authorization: `Bearer ${firstLogin.token}` },
  });
  assert.equal(prepareEmail.status, 200, 'admin should prepare email verification draft');
  assert.ok((await prepareEmail.json() as any).gmailUrl.includes('mail.google.com'));
  const preparedEmailState = await pool.query('SELECT status,code_expires_at FROM email_verifications WHERE user_id=$1',[secondLogin.user.id]);
  assert.equal(preparedEmailState.rows[0].status,'code_sent');
  assert.ok(preparedEmailState.rows[0].code_expires_at);

  const profileResponse = await request(base, '/api/me', {
    method: 'PATCH',
    headers: { authorization: `Bearer ${firstLogin.token}` },
    body: JSON.stringify({ bio: 'NEX PostgreSQL profile test', language: 'ru' }),
  });
  assert.equal(profileResponse.status, 200, 'profile update should succeed');
  const profileBody = await profileResponse.json() as any;
  assert.equal(profileBody.user.bio, 'NEX PostgreSQL profile test');
  assert.equal(profileBody.user.language, 'ru');

  const contactRequestResponse = await request(base, '/api/contacts/request', {
    method: 'POST',
    headers: { authorization: `Bearer ${firstLogin.token}` },
    body: JSON.stringify({ userId: secondLogin.user.id }),
  });
  assert.equal(contactRequestResponse.status, 200, 'contact request should be created');
  assert.equal((await contactRequestResponse.json() as any).status, 'pending');

  const incomingContacts = await request(base, '/api/contacts', {
    headers: { authorization: `Bearer ${secondLogin.token}` },
  });
  assert.equal(incomingContacts.status, 200);
  const incomingBody = await incomingContacts.json() as any;
  assert.equal(incomingBody.incomingRequests.length, 1);
  const acceptContact = await request(base, '/api/contacts/respond', {
    method: 'POST',
    headers: { authorization: `Bearer ${secondLogin.token}` },
    body: JSON.stringify({ requestId: incomingBody.incomingRequests[0].id, action: 'accept' }),
  });
  assert.equal(acceptContact.status, 200, 'contact request should be accepted');
  const acceptedContacts = await request(base, '/api/contacts', {
    headers: { authorization: `Bearer ${firstLogin.token}` },
  });
  assert.ok((await acceptedContacts.json() as any).contacts.some((contact: any) => contact.id === secondLogin.user.id));

  const shareLocation = await request(base, '/api/friends/location', {
    method: 'POST', headers: { authorization: `Bearer ${firstLogin.token}` },
    body: JSON.stringify({ enabled: true, latitude: 40.38, longitude: 71.78, accuracy: 20 }),
  });
  assert.equal(shareLocation.status, 200, 'friend location sharing should save');
  const friendLocations = await request(base, '/api/friends/locations', {
    headers: { authorization: `Bearer ${secondLogin.token}` },
  });
  assert.equal(friendLocations.status, 200);
  assert.ok((await friendLocations.json() as any).friends.some((friend: any) => friend.id === firstLogin.user.id));
  const disableLocation = await request(base, '/api/friends/location', {
    method: 'POST', headers: { authorization: `Bearer ${firstLogin.token}` },
    body: JSON.stringify({ enabled: false }),
  });
  assert.equal(disableLocation.status, 200);

  const storageUsage = await request(base, '/api/storage-usage', {
    headers: { authorization: `Bearer ${firstLogin.token}` },
  });
  assert.equal(storageUsage.status, 200);
  const calls = await request(base, '/api/calls', {
    headers: { authorization: `Bearer ${firstLogin.token}` },
  });
  assert.equal(calls.status, 200);
  const callHistory = await request(base, '/api/calls/history', {
    headers: { authorization: `Bearer ${firstLogin.token}` },
  });
  assert.equal(callHistory.status, 200);
  const iceConfig = await request(base, '/api/calls/ice-config', {
    headers: { authorization: `Bearer ${firstLogin.token}` },
  });
  assert.equal(iceConfig.status, 200);
  assert.ok(Array.isArray((await iceConfig.json() as any).iceServers));
  const startOfflineCall = await request(base, '/api/calls', {
    method: 'POST', headers: { authorization: `Bearer ${firstLogin.token}` },
    body: JSON.stringify({ calleeId: secondLogin.user.id, callType: 'audio' }),
  });
  assert.equal(startOfflineCall.status, 409, 'offline recipient should produce a missed-call result');
  const offlineCallBody = await startOfflineCall.json() as any;
  const offlineCallRow = await pool.query('SELECT status FROM calls WHERE id=$1', [offlineCallBody.callId]);
  assert.equal(offlineCallRow.rows[0].status, 'missed');

  const reportResponse = await request(base, '/api/reports', {
    method: 'POST', headers: { authorization: `Bearer ${firstLogin.token}` },
    body: JSON.stringify({ targetType: 'user', targetId: secondLogin.user.id, reason: 'CI moderation test', details: 'Automated PostgreSQL test report' }),
  });
  assert.equal(reportResponse.status, 201, 'user report should be saved');

  const globalSearch = await request(base, '/api/search?q=ci_user2', {
    headers: { authorization: `Bearer ${firstLogin.token}` },
  });
  assert.equal(globalSearch.status, 200, 'global user search should load');
  assert.ok((await globalSearch.json() as any).users.some((user: any) => user.id === secondLogin.user.id));

  const storyCreate = await request(base, '/api/stories', {
    method: 'POST',
    headers: { authorization: `Bearer ${firstLogin.token}` },
    body: JSON.stringify({ media_type: 'text', text_content: 'NEX PostgreSQL story test', privacy: 'everyone', duration_hours: 6 }),
  });
  assert.equal(storyCreate.status, 201, 'story should be published');
  const storyBody = await storyCreate.json() as any;
  const storyId = storyBody.story.id;
  const storyFeed = await request(base, '/api/stories', {
    headers: { authorization: `Bearer ${firstLogin.token}` },
  });
  assert.equal(storyFeed.status, 200, 'story feed should load');
  assert.ok((await storyFeed.json() as any).feeds.some((feed: any) => feed.stories.some((story: any) => story.id === storyId)));

  await pool.query("UPDATE users SET avatar_url='/private-ci-avatar.png',privacy_photo='nobody' WHERE id=$1",[firstLogin.user.id]);
  const privatePhotoFeed = await request(base, '/api/stories', {
    headers: { authorization: `Bearer ${secondLogin.token}` },
  });
  assert.equal(privatePhotoFeed.status, 200);
  const privatePhotoOwner = (await privatePhotoFeed.json() as any).feeds.find((feed: any) => feed.user.id === firstLogin.user.id);
  assert.ok(privatePhotoOwner, 'public story should remain visible');
  assert.equal(privatePhotoOwner.user.avatar_url, '', 'story feed must respect hidden profile photo');
  await pool.query("UPDATE users SET avatar_url='',privacy_photo='everyone' WHERE id=$1",[firstLogin.user.id]);

  const storyView = await request(base, `/api/stories/${storyId}/view`, {
    method: 'POST',
    headers: { authorization: `Bearer ${secondLogin.token}` },
  });
  assert.equal(storyView.status, 200, 'story view should be recorded');
  const storyReaction = await request(base, `/api/stories/${storyId}/react`, {
    method: 'POST',
    headers: { authorization: `Bearer ${secondLogin.token}` },
    body: JSON.stringify({ emoji: '🔥' }),
  });
  assert.equal(storyReaction.status, 200, 'story reaction should be saved');

  const storyReply = await request(base, `/api/stories/${storyId}/reply`, {
    method: 'POST',
    headers: { authorization: `Bearer ${secondLogin.token}` },
    body: JSON.stringify({ text: 'Replying to the PostgreSQL story' }),
  });
  assert.equal(storyReply.status, 201, 'story reply should create a private chat message');
  const storyReplyBody = await storyReply.json() as any;
  assert.ok(storyReplyBody.chatId);
  assert.equal(storyReplyBody.message.metadata.storyReply.storyId, storyId);
  const storyReplyMessage = await pool.query('SELECT content,metadata_json FROM messages WHERE id=$1',[storyReplyBody.message.id]);
  assert.equal(storyReplyMessage.rows[0].content,'Replying to the PostgreSQL story');
  assert.equal(JSON.parse(storyReplyMessage.rows[0].metadata_json).storyReply.storyId,storyId);
  const storyReplyNotification = await pool.query("SELECT id FROM notifications WHERE user_id=$1 AND type='message' AND data_json LIKE $2",[firstLogin.user.id,`%"storyId":${storyId}%`]);
  assert.ok(storyReplyNotification.rowCount, 'story owner should receive a notification');
  const storyViewers = await request(base, `/api/stories/${storyId}/viewers`, {
    headers: { authorization: `Bearer ${firstLogin.token}` },
  });
  assert.equal(storyViewers.status, 200);
  assert.equal((await storyViewers.json() as any).viewers.length, 1);

  const savedChatResponse = await request(base, '/api/chats/saved', {
    headers: { authorization: `Bearer ${firstLogin.token}` },
  });
  assert.equal(savedChatResponse.status, 200, 'Saved Messages chat should load');
  const savedChatBody = await savedChatResponse.json() as any;
  assert.equal(savedChatBody.chat.type, 'saved');

  const privateChatResponse = await request(base, '/api/chats/private', {
    method: 'POST',
    headers: { authorization: `Bearer ${firstLogin.token}` },
    body: JSON.stringify({ userId: secondLogin.user.id }),
  });
  assert.equal(privateChatResponse.status, 200, 'private chat should be created');
  assert.equal(privateChatResponse.headers.get('content-type')?.includes('application/json'), true);
  const privateChat = await privateChatResponse.json() as any;
  assert.equal(privateChat.chat.type, 'private');
  assert.equal(privateChat.chat.peer.id, secondLogin.user.id);

  const publicProfile = await request(base, `/api/users/${secondLogin.user.id}`, {
    headers: { authorization: `Bearer ${firstLogin.token}` },
  });
  assert.equal(publicProfile.status, 200, 'public user profile should load');
  const publicProfileBody = await publicProfile.json() as any;
  assert.equal(publicProfileBody.profile.is_contact, true);
  assert.equal(publicProfileBody.profile.private_chat_id, privateChat.chat.id);

  const chatsResponse = await request(base, '/api/chats', {
    headers: { authorization: `Bearer ${firstLogin.token}` },
  });
  assert.equal(chatsResponse.status, 200, 'chat list should load');
  const chatsBody = await chatsResponse.json() as any;
  assert.ok(chatsBody.chats.some((chat: any) => chat.type === 'saved'));
  assert.ok(chatsBody.chats.some((chat: any) => chat.id === privateChat.chat.id));

  const groupResponse = await request(base, '/api/chats/group', {
    method: 'POST',
    headers: { authorization: `Bearer ${firstLogin.token}` },
    body: JSON.stringify({ title: 'NEX CI Group', memberIds: [secondLogin.user.id] }),
  });
  assert.equal(groupResponse.status, 201, 'group chat should be created');
  const groupBody = await groupResponse.json() as any;
  assert.equal(groupBody.chat.type, 'group');
  assert.equal(groupBody.chat.member_count, 2);

  const channelResponse = await request(base, '/api/chats/channel', {
    method: 'POST',
    headers: { authorization: `Bearer ${firstLogin.token}` },
    body: JSON.stringify({ title: 'NEX CI Channel', is_public: true, username: `ci_channel_${suffix}`.slice(0, 24) }),
  });
  assert.equal(channelResponse.status, 201, 'public channel should be created');
  const channelBody = await channelResponse.json() as any;
  assert.equal(channelBody.chat.type, 'channel');

  const socialDiscovery = await request(base, '/api/discover', {
    headers: { authorization: `Bearer ${firstLogin.token}` },
  });
  assert.equal(socialDiscovery.status, 200, 'social discovery should load');
  assert.ok((await socialDiscovery.json() as any).publicCommunities.some((item: any) => item.id === channelBody.chat.id));

  const discoveryResponse = await request(base, '/api/channels/discover', {
    headers: { authorization: `Bearer ${secondLogin.token}` },
  });
  assert.equal(discoveryResponse.status, 200, 'public channel discovery should load');
  assert.ok((await discoveryResponse.json() as any).items.some((item: any) => item.id === channelBody.chat.id));

  const subscribeResponse = await request(base, `/api/chats/${channelBody.chat.id}/subscribe`, {
    method: 'POST',
    headers: { authorization: `Bearer ${secondLogin.token}` },
  });
  assert.equal(subscribeResponse.status, 200, 'joining a public channel should succeed');

  const unsubscribeResponse = await request(base, `/api/chats/${channelBody.chat.id}/unsubscribe`, {
    method: 'POST',
    headers: { authorization: `Bearer ${secondLogin.token}` },
  });
  assert.equal(unsubscribeResponse.status, 200, 'leaving a public channel should succeed');

  const switchBack = await request(base, '/api/auth/switch', {
    method: 'POST',
    headers: { cookie: sharedCookie, authorization: `Bearer ${secondLogin.token}` },
    body: JSON.stringify({ userId: firstLogin.user.id }),
  });
  assert.equal(switchBack.status, 200, 'switching between device accounts should succeed');
  const switched = await switchBack.json() as any;
  assert.equal(switched.user.id, firstLogin.user.id);
  assert.equal(switched.accounts.filter((account: any) => account.is_active).length, 1);

  const sessions = await request(base, '/api/auth/sessions', {
    headers: { authorization: `Bearer ${switched.token}` },
  });
  assert.equal(sessions.status, 200, 'session listing should work');
  const sessionsBody = await sessions.json() as any;
  assert.ok(sessionsBody.sessions.length >= 1);

  const emailRequest = await request(base, '/api/auth/email-verification/request', {
    method: 'POST',
    headers: { authorization: `Bearer ${switched.token}` },
    body: JSON.stringify({ email: 'nex-ci@example.test' }),
  });
  assert.equal(emailRequest.status, 200, 'email verification request should persist');
  const emailStatus = await request(base, '/api/auth/email-verification/status', {
    headers: { authorization: `Bearer ${switched.token}` },
  });
  assert.equal(emailStatus.status, 200);
  assert.equal((await emailStatus.json() as any).status, 'pending');

  const changed = await request(base, '/api/auth/change-password', {
    method: 'POST',
    headers: { authorization: `Bearer ${switched.token}` },
    body: JSON.stringify({ currentPassword: password, newPassword: 'NexTestPassword456' }),
  });
  assert.equal(changed.status, 200, 'password change should succeed');

  const relogin = await request(base, '/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ identifier: phone1, password: 'NexTestPassword456' }),
  });
  assert.equal(relogin.status, 200, 'changed password should work for a new login');
  const reloginBody = await relogin.json() as any;

  await initializePostgresEconomyCatalog(pool);
  const approvedStars = await pool.query("SELECT stars_amount,price_uzs,bonus_stars FROM stars_packages WHERE is_enabled=1 ORDER BY stars_amount");
  assert.deepEqual(approvedStars.rows.map((row: any) => [Number(row.stars_amount),Number(row.price_uzs),Number(row.bonus_stars)]), [
    [100,18000,0],[250,42000,0],[1000,155000,100],
  ], 'approved Stars catalogue should be seeded and fulfill bonus credits');
  const approvedPremium = await pool.query("SELECT duration_days,price_uzs FROM premium_plans WHERE is_enabled=1 ORDER BY duration_days");
  assert.deepEqual(approvedPremium.rows.map((row: any) => [Number(row.duration_days),Number(row.price_uzs)]), [
    [30,29000],[90,79000],[180,139000],[365,249000],
  ], 'approved Premium plans should be seeded');
  const deleteAccount = await request(base, `/api/admin/users/${secondLogin.user.id}`, {
    method: 'DELETE',
    headers: { authorization: `Bearer ${reloginBody.token}` },
  });
  assert.equal(deleteAccount.status, 200, 'senior admin should delete a regular account');
  const deletedSessionCheck = await request(base, '/api/auth/me', {
    headers: { authorization: `Bearer ${secondLogin.token}` },
  });
  assert.equal(deletedSessionCheck.status, 200);
  assert.equal((await deletedSessionCheck.json() as any).accountDeleted, true, 'deleted sessions should return the dedicated account-deleted state');
  console.log('PostgreSQL auth integration tests passed: registration, login, session persistence, device accounts, switching, email request, and password change.');
} finally {
  for (const socket of wsServer.clients) socket.terminate();
  await new Promise<void>(resolve => wsServer.close(() => resolve()));
  if (listening) await new Promise<void>(resolve => server.close(() => resolve()));
  await pool.end();
}
