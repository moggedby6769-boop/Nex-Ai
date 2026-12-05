import { Router } from 'express';
import crypto from 'crypto';
import { db, hashPassword, generateGiftSerial, getPlatformSettings, setPlatformSetting } from '../db.ts';
import {
  requireAdmin,
  requireSeniorAdmin,
  logAdminAudit,
  createNotification,
  type AuthenticatedRequest,
} from '../security.ts';
import { sendToChatMembers, sendToUser, isUserOnline } from '../realtime.ts';

export const adminRouter = Router();

adminRouter.use(requireAdmin);

adminRouter.get('/quiz/students', (_req: AuthenticatedRequest, res) => {
  const today = db.prepare(`SELECT COUNT(DISTINCT user_id) as students, COALESCE(SUM(seconds_active),0) as seconds, COUNT(*) as sessions
    FROM quiz_sessions WHERE date(started_at, '+5 hours') = date('now', '+5 hours')`).get() as any;
  const todayAnswers = (db.prepare(`SELECT COUNT(*) as count FROM quiz_events
    WHERE event_type = 'answer' AND date(created_at, '+5 hours') = date('now', '+5 hours')`).get() as any).count || 0;
  const students = db.prepare(`SELECT u.id, u.full_name, u.username, u.avatar_url, u.status, u.last_seen_at, u.learning_language,
    qp.xp, qp.completed, qp.streak, qp.unlocked_level, qp.correct, qp.total, qp.activity_json,
    qp.updated_at as quiz_updated_at, qp.last_activity_at,
    COALESCE((SELECT SUM(qs.seconds_active) FROM quiz_sessions qs WHERE qs.user_id = u.id), 0) as study_seconds,
    COALESCE((SELECT SUM(qs.seconds_active) FROM quiz_sessions qs WHERE qs.user_id = u.id AND date(qs.started_at, '+5 hours') = date('now', '+5 hours')), 0) as study_seconds_today,
    (SELECT COUNT(*) FROM quiz_events qe WHERE qe.user_id = u.id AND qe.event_type = 'answer' AND date(qe.created_at, '+5 hours') = date('now', '+5 hours')) as answers_today,
    (SELECT COUNT(*) FROM quiz_messages qm WHERE qm.user_id = u.id AND qm.is_read = 0) as unread_messages
    FROM users u LEFT JOIN quiz_progress qp ON qp.user_id = u.id
    WHERE u.status = 'approved' AND u.role = 'user'
    ORDER BY COALESCE(qp.updated_at, u.last_seen_at) DESC LIMIT 300`).all() as any[];
  res.json({ today: { students: Number(today.students || 0), minutes: Math.round(Number(today.seconds || 0) / 60), sessions: Number(today.sessions || 0), answers: Number(todayAnswers || 0) }, students: students.map((s) => {
    let activity: any = {};
    try { activity = JSON.parse(s.activity_json || '{}'); } catch {}
    const activityTime = Date.parse(String(s.last_activity_at || '').replace(' ', 'T') + 'Z');
    return { ...s, online: isUserOnline(s.id), quiz_active: Number.isFinite(activityTime) && Date.now() - activityTime < 45000, activity };
  }) });
});

adminRouter.get('/quiz/students/:id/activity', (req: AuthenticatedRequest, res) => {
  const studentId = Number(req.params.id);
  if (!Number.isInteger(studentId) || studentId <= 0) return res.status(400).json({ error: 'Invalid student.' });
  const student = db.prepare("SELECT id, full_name, username FROM users WHERE id = ? AND role = 'user'").get(studentId);
  if (!student) return res.status(404).json({ error: 'Student not found.' });
  const sessions = db.prepare(`SELECT id, started_at, last_seen_at, ended_at, seconds_active,
    CASE WHEN ended_at IS NULL AND datetime(last_seen_at) > datetime('now', '-45 seconds') THEN 1 ELSE 0 END as active
    FROM quiz_sessions WHERE user_id = ? ORDER BY started_at DESC LIMIT 30`).all(studentId) as any[];
  const events = db.prepare(`SELECT id, session_id, event_type, level_name, topic, question, selected_answer, correct_answer, is_correct, detail, created_at
    FROM quiz_events WHERE user_id = ? ORDER BY id DESC LIMIT 150`).all(studentId) as any[];
  const totals = db.prepare(`SELECT COUNT(*) as events,
    SUM(CASE WHEN event_type = 'answer' THEN 1 ELSE 0 END) as answers,
    SUM(CASE WHEN event_type = 'answer' AND is_correct = 1 THEN 1 ELSE 0 END) as correct,
    SUM(CASE WHEN event_type = 'answer' AND is_correct = 0 THEN 1 ELSE 0 END) as wrong,
    COALESCE(SUM(CASE WHEN event_type = 'lesson_complete' THEN 1 ELSE 0 END),0) as lessons
    FROM quiz_events WHERE user_id = ?`).get(studentId) as any;
  const seconds = (db.prepare('SELECT COALESCE(SUM(seconds_active),0) as seconds FROM quiz_sessions WHERE user_id = ?').get(studentId) as any).seconds || 0;
  res.json({ student, sessions, events, totals: { ...totals, seconds, minutes: Math.round(seconds / 60) } });
});

adminRouter.get('/quiz/students/:id/speaking', (req: AuthenticatedRequest, res) => {
  const studentId = Number(req.params.id);
  if (!Number.isInteger(studentId) || studentId <= 0) return res.status(400).json({ error: 'Invalid student.' });
  const student = db.prepare("SELECT id FROM users WHERE id = ? AND role = 'user'").get(studentId);
  if (!student) return res.status(404).json({ error: 'Student not found.' });
  const submissions = db.prepare(`SELECT id, language, level_name, question, mime_type, duration_seconds, analysis_json, created_at
    FROM quiz_speaking_submissions WHERE user_id = ? ORDER BY id DESC LIMIT 30`).all(studentId);
  res.json({ submissions });
});

adminRouter.get('/quiz/students/:id/speaking/:submissionId', (req: AuthenticatedRequest, res) => {
  const studentId = Number(req.params.id);
  const submissionId = Number(req.params.submissionId);
  if (!Number.isInteger(studentId) || studentId <= 0 || !Number.isInteger(submissionId) || submissionId <= 0) {
    return res.status(400).json({ error: 'Invalid speaking recording.' });
  }
  const row = db.prepare(`SELECT id, mime_type, audio_blob FROM quiz_speaking_submissions
    WHERE id = ? AND user_id = ?`).get(submissionId, studentId) as any;
  if (!row) return res.status(404).json({ error: 'Recording not found or not shared by the student.' });
  logAdminAudit(req.authUser!.id, 'quiz_speaking_audio_play', 'user', studentId, { submissionId }, req.ip || '');
  res.json({ id: row.id, mimeType: row.mime_type, audioBase64: Buffer.from(row.audio_blob).toString('base64') });
});

adminRouter.patch('/quiz/students/:id/language', (req: AuthenticatedRequest, res) => {
  const studentId = Number(req.params.id);
  const language = String(req.body?.language || '');
  if (!Number.isInteger(studentId) || studentId <= 0) return res.status(400).json({ error: 'Invalid student.' });
  if (!['en', 'ja', 'ko'].includes(language)) return res.status(400).json({ error: 'Choose English, Japanese or Korean.' });
  const student = db.prepare(`UPDATE users SET learning_language = ?, quiz_onboarding_version = COALESCE(quiz_onboarding_version, 0) + 1,
    updated_at = datetime('now') WHERE id = ? AND status = 'approved' AND role = 'user'
    RETURNING id, role, learning_language, quiz_onboarding_version`).get(language, studentId) as any;
  if (!student) return res.status(404).json({ error: 'Student not found.' });
  logAdminAudit(req.authUser!.id, 'quiz_language_changed', 'user', studentId, { language }, req.ip || '');
  sendToUser(studentId, 'quiz:language_changed', { language, version: Number(student.quiz_onboarding_version) });
  return res.json({ ok: true, student });
});

adminRouter.post('/quiz/students/:id/message', (req: AuthenticatedRequest, res) => {
  const studentId = Number(req.params.id);
  const title = String(req.body?.title || 'Message from your teacher').trim().slice(0, 90);
  const body = String(req.body?.body || '').trim().slice(0, 1200);
  if (!Number.isInteger(studentId) || studentId <= 0 || !body) return res.status(400).json({ error: 'Choose a student and enter a message.' });
  const student = db.prepare(`SELECT id FROM users WHERE id = ? AND status = 'approved' AND role = 'user'`).get(studentId);
  if (!student) return res.status(404).json({ error: 'Student not found.' });
  const info = db.prepare(`INSERT INTO quiz_messages (user_id, admin_id, title, body) VALUES (?, ?, ?, ?)`)
    .run(studentId, req.authUser!.id, title || 'Message from your teacher', body);
  const message = { id: Number(info.lastInsertRowid), title: title || 'Message from your teacher', body, created_at: new Date().toISOString() };
  const notification = createNotification(studentId, 'quiz_message', message.title, body, { quizMessageId: message.id });
  sendToUser(studentId, 'quiz:message', { message, notification });
  sendToUser(studentId, 'notification:new', notification);
  logAdminAudit(req.authUser!.id, 'quiz_teacher_message', 'user', studentId, { messageId: message.id }, req.ip || '');
  res.json({ ok: true, message });
});

adminRouter.get('/overview', (_req: AuthenticatedRequest, res) => {
  const totalUsers = (db.prepare(`SELECT COUNT(*) as c FROM users WHERE COALESCE(suspension_reason, '') <> 'deleted_by_admin'`).get() as { c: number }).c;
  const activeUsers = (
    db.prepare(`SELECT COUNT(*) as c FROM users WHERE status = 'approved' AND datetime(last_seen_at) > datetime('now', '-7 days')`).get() as {
      c: number;
    }
  ).c;
  const pendingRegistrations = (db.prepare(`SELECT COUNT(*) as c FROM users WHERE status = 'pending'`).get() as { c: number }).c;
  const bannedUsers = (db.prepare(`SELECT COUNT(*) as c FROM users WHERE status = 'banned'`).get() as { c: number }).c;
  const suspendedUsers = (db.prepare(`SELECT COUNT(*) as c FROM users WHERE status = 'suspended'`).get() as { c: number }).c;
  const newRegistrations24h = (
    db.prepare(`SELECT COUNT(*) as c FROM users WHERE COALESCE(suspension_reason, '') <> 'deleted_by_admin' AND datetime(created_at) > datetime('now', '-1 day')`).get() as { c: number }
  ).c;
  const totalMessages = (db.prepare(`SELECT COUNT(*) as c FROM messages WHERE deleted_for_all = 0`).get() as { c: number }).c;
  const groupsCount = (db.prepare(`SELECT COUNT(*) as c FROM chats WHERE type = 'group'`).get() as { c: number }).c;
  const channelsCount = (db.prepare(`SELECT COUNT(*) as c FROM chats WHERE type = 'channel'`).get() as { c: number }).c;
  const storiesCount = (db.prepare(`SELECT COUNT(*) as c FROM stories WHERE is_archived = 0`).get() as { c: number }).c;
  const premiumSubscribers = (db.prepare(`SELECT COUNT(*) as c FROM users WHERE is_premium = 1`).get() as { c: number }).c;
  const starsTransactions = (db.prepare(`SELECT COUNT(*) as c FROM stars_ledger`).get() as { c: number }).c;
  const starsVolumeGranted = (
    db.prepare(`SELECT COALESCE(SUM(CASE WHEN amount > 0 THEN amount ELSE 0 END), 0) as s FROM stars_ledger`).get() as { s: number }
  ).s;
  const starsVolumeSpent = (
    db.prepare(`SELECT COALESCE(SUM(CASE WHEN amount < 0 THEN ABS(amount) ELSE 0 END), 0) as s FROM stars_ledger`).get() as { s: number }
  ).s;
  const giftPurchases = (db.prepare(`SELECT COUNT(*) as c FROM gift_inventory`).get() as { c: number }).c;
  const paymentsCount = (db.prepare(`SELECT COUNT(*) as c FROM payment_transactions`).get() as { c: number }).c;
  const paymentAgg = db
    .prepare(
      `SELECT COUNT(*) as totalPayments,
              SUM(CASE WHEN status = 'verified' THEN 1 ELSE 0 END) as verifiedPayments,
              SUM(CASE WHEN status = 'pending' THEN 1 ELSE 0 END) as pendingPayments,
              SUM(CASE WHEN status = 'refunded' THEN 1 ELSE 0 END) as refundedPayments,
              COALESCE(SUM(CASE WHEN status = 'verified' THEN amount_uzs ELSE 0 END), 0) as totalRevenueUzs
       FROM payment_transactions`
    )
    .get() as any;
  const openReports = (db.prepare(`SELECT COUNT(*) as c FROM reports WHERE status IN ('open', 'reviewing')`).get() as { c: number }).c;
  const pendingResets = (db.prepare(`SELECT COUNT(*) as c FROM password_resets WHERE status = 'pending'`).get() as { c: number }).c;
  const totalGiftsCatalog = (db.prepare(`SELECT COUNT(*) as c FROM gifts WHERE is_enabled = 1`).get() as { c: number }).c;
  const activeMarketplaceListings = (db.prepare(`SELECT COUNT(*) as c FROM gift_marketplace_listings WHERE status = 'active'`).get() as { c: number }).c;
  const starsCirculation = (db.prepare(`SELECT COALESCE(SUM(balance), 0) as s FROM stars_wallets`).get() as { s: number }).s;
  const giveawaysCount = (db.prepare(`SELECT COUNT(*) as c FROM giveaways`).get() as { c: number }).c;

  res.json({
    overview: {
      totalUsers,
      activeUsers,
      pendingRegistrations,
      bannedUsers,
      suspendedUsers,
      newRegistrations24h,
      totalMessages,
      groupsCount,
      channelsCount,
      storiesCount,
      premiumSubscribers,
      starsTransactions,
      starsVolumeGranted,
      starsVolumeSpent,
      giftPurchases,
      giftsIssued: giftPurchases,
      paymentsCount,
      paymentStats: {
        totalPayments: paymentAgg?.totalPayments || 0,
        verifiedPayments: paymentAgg?.verifiedPayments || 0,
        pendingPayments: paymentAgg?.pendingPayments || 0,
        refundedPayments: paymentAgg?.refundedPayments || 0,
        totalRevenueUzs: paymentAgg?.totalRevenueUzs || 0,
      },
      openReports,
      pendingResets,
      totalGiftsCatalog,
      activeMarketplaceListings,
      starsCirculation,
      giveawaysCount,
    },
  });
});

adminRouter.get('/registrations-history', (_req: AuthenticatedRequest, res) => {
  const registrations = db.prepare(`
    SELECT u.id, u.phone, u.username, u.full_name, u.avatar_url, u.role, u.status,
           u.created_at, u.last_login_at,
           (SELECT mh.action FROM moderation_history mh WHERE mh.user_id = u.id
            ORDER BY mh.created_at DESC, mh.id DESC LIMIT 1) AS last_action,
           (SELECT mh.created_at FROM moderation_history mh WHERE mh.user_id = u.id
            ORDER BY mh.created_at DESC, mh.id DESC LIMIT 1) AS last_action_at,
           (SELECT a.username FROM moderation_history mh
            LEFT JOIN users a ON a.id = mh.admin_id
            WHERE mh.user_id = u.id
            ORDER BY mh.created_at DESC, mh.id DESC LIMIT 1) AS action_by
    FROM users u
    WHERE u.role = 'user' AND COALESCE(u.suspension_reason, '') <> 'deleted_by_admin'
    ORDER BY u.created_at DESC
    LIMIT 300
  `).all();
  res.json({ registrations });
});

adminRouter.get('/users', (req: AuthenticatedRequest, res) => {
  const q = String(req.query.q || '').trim();
  const status = String(req.query.status || '').trim();
  let sql = `
    SELECT u.id, u.phone, u.username, u.full_name, u.bio, u.avatar_url, u.role, u.status,
           u.is_verified, u.is_premium, u.premium_expires_at, u.last_seen_at, u.last_login_at,
           u.suspended_until, u.suspension_reason, u.created_at,
           COALESCE(sw.balance, 0) as stars_balance,
           (SELECT COUNT(*) FROM gift_inventory gi WHERE gi.owner_id = u.id) as gifts_count
    FROM users u
    LEFT JOIN stars_wallets sw ON sw.user_id = u.id
    WHERE COALESCE(u.suspension_reason, '') <> 'deleted_by_admin'
  `;
  const params: any[] = [];
  if (status && ['pending', 'approved', 'rejected', 'suspended', 'banned'].includes(status)) {
    sql += ` AND u.status = ?`;
    params.push(status);
  }
  if (q) {
    sql += ` AND (u.full_name LIKE ? OR u.username LIKE ? OR u.phone LIKE ?)`;
    const like = `%${q.replace(/^@/, '')}%`;
    params.push(like, like, like);
  }
  sql += ` ORDER BY CASE u.status WHEN 'pending' THEN 0 ELSE 1 END, u.created_at DESC LIMIT 200`;

  const users = db.prepare(sql).all(...params) as any[];
  res.json({
    users: users.map((u) => ({
      ...u,
      is_verified: Boolean(u.is_verified),
      is_premium: Boolean(u.is_premium),
    })),
  });
});

adminRouter.get('/users/:id/details', (req: AuthenticatedRequest, res) => {
  const targetId = Number(req.params.id);
  const user = db
    .prepare(
      `SELECT u.id, u.phone, u.username, u.full_name, u.bio, u.avatar_url, u.role, u.status,
              u.is_verified, u.is_premium, u.premium_expires_at, u.last_seen_at, u.last_login_at,
              u.suspended_until, u.suspension_reason, u.created_at,
              CASE WHEN length(u.password_hash) > 0 THEN 1 ELSE 0 END as has_password,
              COALESCE(sw.balance, 0) as stars_balance, COALESCE(sw.total_earned, 0) as total_earned, COALESCE(sw.total_spent, 0) as total_spent
       FROM users u LEFT JOIN stars_wallets sw ON sw.user_id = u.id WHERE u.id = ?`
    )
    .get(targetId) as any;

  if (!user) return res.status(404).json({ error: 'User not found.' });

  const messagesCount = (db.prepare(`SELECT COUNT(*) as c FROM messages WHERE sender_id = ?`).get(targetId) as { c: number }).c;
  const chatsCount = (db.prepare(`SELECT COUNT(*) as c FROM chat_members WHERE user_id = ? AND is_banned = 0`).get(targetId) as { c: number }).c;
  const storiesCount = (db.prepare(`SELECT COUNT(*) as c FROM stories WHERE user_id = ?`).get(targetId) as { c: number }).c;
  const contactsCount = (db.prepare(`SELECT COUNT(*) as c FROM contacts WHERE user_id = ?`).get(targetId) as { c: number }).c;
  const activeSessionsCount = (
    db
      .prepare(`SELECT COUNT(*) as c FROM sessions WHERE user_id = ? AND revoked_at IS NULL AND datetime(expires_at) > datetime('now')`)
      .get(targetId) as { c: number }
  ).c;
  const recentLedger = db.prepare(`SELECT * FROM stars_ledger WHERE user_id = ? ORDER BY created_at DESC LIMIT 12`).all(targetId);
  const moderationHistory = db
    .prepare(
      `SELECT mh.*, a.username as actor_username, a.full_name as actor_name
       FROM moderation_history mh
       LEFT JOIN users a ON a.id = mh.admin_id
       WHERE mh.user_id = ?
       ORDER BY mh.created_at DESC, mh.id DESC LIMIT 30`
    )
    .all(targetId);
  const gifts = db
    .prepare(
      `SELECT gi.*, g.name, g.rarity, g.price_stars, g.collection_name, g.model_type, g.accent_color, s.username as sender_username
       FROM gift_inventory gi
       JOIN gifts g ON g.id = gi.gift_id
       LEFT JOIN users s ON s.id = gi.sender_id
       WHERE gi.owner_id = ? ORDER BY gi.purchased_at DESC LIMIT 20`
    )
    .all(targetId);

  res.json({
    user: {
      ...user,
      is_verified: Boolean(user.is_verified),
      is_premium: Boolean(user.is_premium),
      hasPassword: Boolean(user.has_password),
      activeSessionsCount,
    },
    activity: {
      messagesCount,
      chatsCount,
      storiesCount,
      contactsCount,
    },
    moderationHistory,
    recentLedger,
    gifts,
  });
});

adminRouter.post('/users/:id/approve', (req: AuthenticatedRequest, res) => {
  const adminId = req.authUser!.id;
  const targetId = Number(req.params.id);
  const target = db.prepare(`SELECT * FROM users WHERE id = ?`).get(targetId) as any;
  if (!target) return res.status(404).json({ error: 'User not found.' });
  if (target.status !== 'pending') {
    return res.status(409).json({ error: 'This registration request is no longer pending.' });
  }

  const updated = db.prepare(
    `UPDATE users SET status = 'approved', suspended_until = NULL, suspension_reason = '', updated_at = datetime('now') WHERE id = ? AND status = 'pending'`
  ).run(targetId);
  if (updated.changes === 0) {
    return res.status(409).json({ error: 'This registration request has already been processed.' });
  }
  db.prepare(`INSERT INTO moderation_history (user_id, admin_id, action, reason) VALUES (?, ?, 'approved', 'Registration approved')`).run(
    targetId,
    adminId
  );
  logAdminAudit(adminId, 'user_approved', 'user', targetId, { username: target.username }, req.ip || '');
  createNotification(targetId, 'account_status', 'Account Approved', 'Your NEX registration has been approved. Welcome!', {});

  res.json({ success: true });
});

adminRouter.post('/users/:id/reject', (req: AuthenticatedRequest, res) => {
  const adminId = req.authUser!.id;
  const targetId = Number(req.params.id);
  const target = db.prepare(`SELECT * FROM users WHERE id = ?`).get(targetId) as any;
  if (!target) return res.status(404).json({ error: 'User not found.' });
  if (target.role === 'super_admin') return res.status(403).json({ error: 'Cannot reject super administrator.' });
  if (target.status !== 'pending') {
    return res.status(409).json({ error: 'This registration request is no longer pending.' });
  }

  const updated = db.prepare(
    `UPDATE users SET status = 'rejected', updated_at = datetime('now') WHERE id = ? AND status = 'pending'`
  ).run(targetId);
  if (updated.changes === 0) {
    return res.status(409).json({ error: 'This registration request has already been processed.' });
  }
  db.prepare(`INSERT INTO moderation_history (user_id, admin_id, action, reason) VALUES (?, ?, 'rejected', 'Registration rejected')`).run(
    targetId,
    adminId
  );
  logAdminAudit(adminId, 'user_rejected', 'user', targetId, { username: target.username }, req.ip || '');
  res.json({ success: true });
});

adminRouter.delete('/users/:id', requireSeniorAdmin, (req: AuthenticatedRequest, res) => {
  const adminId = req.authUser!.id;
  const targetId = Number(req.params.id);
  if (!Number.isInteger(targetId) || targetId <= 0) return res.status(400).json({ error: 'Invalid user ID.' });
  if (targetId === adminId) return res.status(403).json({ error: 'You cannot delete your own administrator account.' });
  const target = db.prepare('SELECT id, username, role FROM users WHERE id = ?').get(targetId) as any;
  if (!target) return res.status(404).json({ error: 'User not found.' });
  if (target.role !== 'user') return res.status(403).json({ error: 'Only ordinary user accounts can be deleted.' });
  try {
    // Keep a minimal tombstone for the active session so the client can show
    // the dedicated deleted-account screen instead of falling into a dead session.
    // Release the original unique identifiers so the person can register again.
    db.transaction(() => {
      const tombstoneSuffix = crypto.randomBytes(4).toString('hex');
      db.prepare(
        `UPDATE users
         SET phone = ?, username = ?, full_name = 'Deleted account',
             bio = '', avatar_url = '', password_hash = ?,
             is_premium = 0, is_verified = 0, premium_expires_at = NULL,
             status = 'rejected', suspended_until = NULL,
             suspension_reason = 'deleted_by_admin', updated_at = datetime('now')
         WHERE id = ?`
      ).run(`deleted-${targetId}-${tombstoneSuffix}@invalid.nex`, `deleted_${targetId}_${tombstoneSuffix}`, hashPassword(crypto.randomBytes(32).toString('hex')), targetId);
      logAdminAudit(adminId, 'user_deleted', 'user', targetId, { username: target.username }, req.ip || '');
    })();
    sendToUser(targetId, 'account:deleted', { userId: targetId });
    return res.json({ success: true, accountDeleted: true });
  } catch {
    return res.status(503).json({ error: 'Account could not be deleted. Check related account data and try again.' });
  }
});

adminRouter.post('/users/:id/status', (req: AuthenticatedRequest, res) => {
  const adminId = req.authUser!.id;
  const targetId = Number(req.params.id);
  const status = String(req.body?.status || '');
  const durationHoursRaw = Number(req.body?.durationHours);
  const reason = String(req.body?.reason || '').trim().slice(0, 300);

  if (!['approved', 'suspended', 'banned'].includes(status)) {
    return res.status(400).json({ error: 'Invalid status.' });
  }
  const target = db.prepare(`SELECT role, username FROM users WHERE id = ?`).get(targetId) as any;
  if (!target) return res.status(404).json({ error: 'User not found.' });
  if (target.role === 'super_admin') return res.status(403).json({ error: 'Cannot suspend or ban super administrator.' });

  const durationHours =
    status === 'suspended' && Number.isFinite(durationHoursRaw) && durationHoursRaw > 0
      ? Math.min(24 * 365, Math.round(durationHoursRaw))
      : null;
  const finalReason =
    reason ||
    (status === 'approved' ? 'Account restored by administrator' : status === 'suspended' ? 'Temporary suspension' : 'Permanent ban');

  let expiresAt: string | null = null;
  db.transaction(() => {
    if (status === 'suspended' && durationHours) {
      db.prepare(
        `UPDATE users
         SET status = 'suspended',
             suspended_until = datetime('now', '+' || ? || ' hours'),
             suspension_reason = ?,
             updated_at = datetime('now')
         WHERE id = ?`
      ).run(durationHours, finalReason, targetId);
      const row = db.prepare(`SELECT suspended_until FROM users WHERE id = ?`).get(targetId) as { suspended_until: string | null };
      expiresAt = row?.suspended_until || null;
    } else if (status === 'approved') {
      db.prepare(
        `UPDATE users SET status = 'approved', suspended_until = NULL, suspension_reason = '', updated_at = datetime('now') WHERE id = ?`
      ).run(targetId);
    } else {
      db.prepare(
        `UPDATE users SET status = ?, suspended_until = NULL, suspension_reason = ?, updated_at = datetime('now') WHERE id = ?`
      ).run(status, finalReason, targetId);
    }

    if (status === 'suspended' || status === 'banned') {
      db.prepare(`UPDATE sessions SET revoked_at = datetime('now') WHERE user_id = ?`).run(targetId);
    }

    const action = status === 'approved' ? 'unbanned' : status === 'suspended' ? 'suspended' : 'banned';
    db.prepare(
      `INSERT INTO moderation_history (user_id, admin_id, action, reason, duration_hours, expires_at)
       VALUES (?, ?, ?, ?, ?, ?)`
    ).run(targetId, adminId, action, finalReason, durationHours, expiresAt);

    logAdminAudit(
      adminId,
      `user_status_${status}`,
      'user',
      targetId,
      { username: target.username, reason: finalReason, durationHours, expiresAt },
      req.ip || ''
    );
  })();

  if (status === 'approved') {
    const notif = createNotification(targetId, 'account_status', 'Account Restored', 'Your NEX account access has been restored.', {});
    sendToUser(targetId, 'notification:new', notif);
  }

  res.json({ success: true, status, suspended_until: expiresAt });
});

adminRouter.post('/users/:id/reset-password', requireSeniorAdmin, (req: AuthenticatedRequest, res) => {
  const adminId = req.authUser!.id;
  const targetId = Number(req.params.id);
  const newPassword = String(req.body?.newPassword || '');
  const reason = String(req.body?.reason || 'Administrator security password reset').trim().slice(0, 240);

  if (newPassword.length < 6 || newPassword.length > 128) {
    return res.status(400).json({ error: 'New password must be 6–128 characters.' });
  }
  const target = db.prepare(`SELECT id, role, username FROM users WHERE id = ?`).get(targetId) as any;
  if (!target) return res.status(404).json({ error: 'User not found.' });
  if (target.role === 'super_admin' && targetId !== adminId) {
    return res.status(403).json({ error: 'Cannot reset another super administrator password.' });
  }

  const nextHash = hashPassword(newPassword);
  db.transaction(() => {
    db.prepare(`UPDATE users SET password_hash = ?, updated_at = datetime('now') WHERE id = ?`).run(nextHash, targetId);
    db.prepare(`UPDATE sessions SET revoked_at = datetime('now') WHERE user_id = ? AND revoked_at IS NULL`).run(targetId);
    db.prepare(`INSERT INTO moderation_history (user_id, admin_id, action, reason) VALUES (?, ?, 'password_reset', ?)`).run(
      targetId,
      adminId,
      reason
    );
    logAdminAudit(adminId, 'admin_password_reset', 'user', targetId, { username: target.username, reason }, req.ip || '');
  })();

  const notif = createNotification(
    targetId,
    'security',
    'Password Reset by Administration',
    'Your NEX account password was reset by an administrator. Active sessions were signed out.',
    {}
  );
  sendToUser(targetId, 'notification:new', notif);

  res.json({ success: true });
});

adminRouter.get('/moderation-history', (_req, res) => {
  const history = db
    .prepare(
      `SELECT mh.*, u.username as user_username, u.full_name as user_name, u.status as current_status,
              a.username as actor_username, a.full_name as actor_name
       FROM moderation_history mh
       JOIN users u ON u.id = mh.user_id
       LEFT JOIN users a ON a.id = mh.admin_id
       ORDER BY mh.created_at DESC, mh.id DESC LIMIT 100`
    )
    .all();
  res.json({ history });
});

adminRouter.post('/users/:id/verify', (req: AuthenticatedRequest, res) => {
  const adminId = req.authUser!.id;
  const targetId = Number(req.params.id);
  const verified = req.body?.verified ? 1 : 0;
  db.prepare(`UPDATE users SET is_verified = ?, updated_at = datetime('now') WHERE id = ?`).run(verified, targetId);
  logAdminAudit(adminId, verified ? 'user_verified' : 'user_unverified', 'user', targetId, {}, req.ip || '');
  res.json({ success: true });
});

adminRouter.post('/users/:id/role', requireSeniorAdmin, (req: AuthenticatedRequest, res) => {
  const admin = req.authUser!;
  const targetId = Number(req.params.id);
  const newRole = String(req.body?.role || '');
  if (!['user', 'moderator', 'admin'].includes(newRole)) {
    return res.status(400).json({ error: 'Invalid role. Permitted roles: user, moderator, admin.' });
  }
  if (newRole === 'admin' && admin.role !== 'super_admin') {
    return res.status(403).json({ error: 'Only Super Admin can promote users to Admin.' });
  }
  const target = db.prepare(`SELECT role, username FROM users WHERE id = ?`).get(targetId) as any;
  if (!target) return res.status(404).json({ error: 'User not found.' });
  if (target.role === 'super_admin') return res.status(403).json({ error: 'Cannot demote Super Admin.' });

  db.prepare(`UPDATE users SET role = ?, updated_at = datetime('now') WHERE id = ?`).run(newRole, targetId);
  logAdminAudit(admin.id, 'user_role_changed', 'user', targetId, { from: target.role, to: newRole }, req.ip || '');
  const notif = createNotification(targetId, 'security', 'Role Updated', `Your NEX role was updated to ${newRole}.`, { role: newRole });
  sendToUser(targetId, 'notification:new', notif);

  res.json({ success: true });
});

adminRouter.post('/users/:id/stars', requireSeniorAdmin, (req: AuthenticatedRequest, res) => {
  const adminId = req.authUser!.id;
  const targetId = Number(req.params.id);
  const delta = Number(req.body?.amount);
  const reason = String(req.body?.reason || '').trim().slice(0, 200);

  if (!Number.isInteger(targetId)) {
    return res.status(400).json({ error: 'Invalid user ID.' });
  }
  const targetExists = db.prepare(`SELECT id FROM users WHERE id = ?`).get(targetId);
  if (!targetExists) {
    return res.status(404).json({ error: 'Target user not found.' });
  }
  if (!Number.isInteger(delta) || delta === 0 || Math.abs(delta) > 1_000_000) {
    return res.status(400).json({ error: 'Amount must be a non-zero integer.' });
  }
  if (!reason) return res.status(400).json({ error: 'Audit reason is required for Stars adjustments.' });

  try {
    const nextBalance = db.transaction(() => {
      db.prepare(`INSERT OR IGNORE INTO stars_wallets (user_id, balance, total_earned, total_spent) VALUES (?, 0, 0, 0)`).run(targetId);
      const wallet = db.prepare(`SELECT balance FROM stars_wallets WHERE user_id = ?`).get(targetId) as { balance: number };
      const after = wallet.balance + delta;
      if (after < 0) throw new Error('NEGATIVE_BALANCE');

      if (delta > 0) {
        db.prepare(`UPDATE stars_wallets SET balance = balance + ?, total_earned = total_earned + ?, updated_at = datetime('now') WHERE user_id = ?`).run(
          delta,
          delta,
          targetId
        );
      } else {
        db.prepare(`UPDATE stars_wallets SET balance = balance + ?, updated_at = datetime('now') WHERE user_id = ? AND balance >= ?`).run(
          delta,
          targetId,
          Math.abs(delta)
        );
      }

      const txType = delta > 0 ? 'admin_grant' : 'admin_revoke';
      db.prepare(
        `INSERT INTO stars_ledger (user_id, amount, balance_after, tx_type, reference_id, idempotency_key, description, actor_id)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(targetId, delta, after, txType, `admin:${adminId}`, `adm_${crypto.randomUUID()}`, reason, adminId);

      logAdminAudit(adminId, txType, 'user', targetId, { delta, balanceAfter: after, reason }, req.ip || '');
      return after;
    })();

    const notif = createNotification(
      targetId,
      'stars',
      delta > 0 ? 'Stars Granted' : 'Stars Adjusted',
      `${delta > 0 ? '+' : ''}${delta} NEX Stars (${reason})`,
      { delta, balance: nextBalance }
    );
    sendToUser(targetId, 'notification:new', notif);

    res.json({ success: true, balance: nextBalance });
  } catch (err: any) {
    if (err.message === 'NEGATIVE_BALANCE') {
      return res.status(400).json({ error: 'Cannot revoke more Stars than user currently holds.' });
    }
    return res.status(500).json({ error: 'Stars adjustment failed.' });
  }
});

// Quick Action: GIVE GIFT (Free administrator collectible gift grant with audit + optional chat card)
adminRouter.post('/users/:id/gift', requireSeniorAdmin, (req: AuthenticatedRequest, res) => {
  const adminId = req.authUser!.id;
  const targetId = Number(req.params.id);
  const giftId = Number(req.body?.giftId);
  const message = String(req.body?.message || 'Granted by NEX Administration').trim().slice(0, 240);

  if (!Number.isInteger(targetId) || !Number.isInteger(giftId)) {
    return res.status(400).json({ error: 'Target user and gift selection are required.' });
  }
  const targetUser = db.prepare(`SELECT id, full_name, username, status FROM users WHERE id = ?`).get(targetId) as any;
  if (!targetUser) return res.status(404).json({ error: 'Recipient user not found.' });

  try {
    const granted = db.transaction(() => {
      const gift = db.prepare(`SELECT * FROM gifts WHERE id = ?`).get(giftId) as any;
      if (!gift) throw new Error('GIFT_NOT_FOUND');
      if (gift.remaining_supply !== null) {
        if (gift.remaining_supply <= 0) throw new Error('OUT_OF_STOCK');
        db.prepare(`UPDATE gifts SET remaining_supply = remaining_supply - 1 WHERE id = ? AND remaining_supply > 0`).run(gift.id);
      }

      const { serial, editionNumber } = generateGiftSerial(gift.id, gift.total_supply);
      const attributes = {
        collection: gift.collection_name || 'Exclusive',
        model: gift.model_type || 'prism',
        finish: gift.material_finish || 'Official Admin Grant Edition',
        backdrop: gift.backdrop_style || 'violet-nebula',
        animation: gift.animation_type || 'spin',
        pattern: gift.pattern_type || 'faceted',
        edition: editionNumber,
        accentColor: gift.accent_color || '#A855F7',
        secondaryColor: gift.secondary_color || '#22D3EE',
      };

      const invInfo = db
        .prepare(
          `INSERT INTO gift_inventory (gift_id, owner_id, sender_id, message, serial_number, is_opened, attributes_json, is_displayed_on_profile, is_anonymous, sent_at)
           VALUES (?, ?, ?, ?, ?, 0, ?, 1, 0, datetime('now'))`
        )
        .run(gift.id, targetId, adminId, message, serial, JSON.stringify(attributes));
      const inventoryId = Number(invInfo.lastInsertRowid);

      db.prepare(
        `INSERT INTO gift_ownership_history (inventory_id, from_user_id, to_user_id, event_type, price_stars, note)
         VALUES (?, ?, ?, 'admin_grant', 0, ?)`
      ).run(inventoryId, adminId, targetId, message || 'Granted by NEX Administration');

      let chatId: number | null = null;
      let msgId: number | null = null;
      let giftMeta: any = null;
      if (targetId !== adminId) {
        let chat = db
          .prepare(
            `SELECT c.id FROM chats c
             JOIN chat_members cm1 ON cm1.chat_id = c.id AND cm1.user_id = ?
             JOIN chat_members cm2 ON cm2.chat_id = c.id AND cm2.user_id = ?
             WHERE c.type = 'private'`
          )
          .get(adminId, targetId) as { id: number } | undefined;
        chatId = chat?.id || null;
        if (!chatId) {
          const ci = db.prepare(`INSERT INTO chats (type, title, created_by) VALUES ('private', '', ?)`).run(adminId);
          chatId = Number(ci.lastInsertRowid);
          db.prepare(`INSERT INTO chat_members (chat_id, user_id, role, can_post, can_delete) VALUES (?, ?, 'member', 1, 1)`).run(chatId, adminId);
          db.prepare(`INSERT INTO chat_members (chat_id, user_id, role, can_post, can_delete) VALUES (?, ?, 'member', 1, 1)`).run(chatId, targetId);
        }

        giftMeta = {
          giftId: gift.id,
          inventoryId,
          ownerId: targetId,
          serialNumber: serial,
          giftName: gift.name,
          description: gift.description,
          collectionName: gift.collection_name || 'Exclusive',
          modelType: gift.model_type || 'prism',
          materialFinish: gift.material_finish || 'Official Admin Grant Edition',
          backdropStyle: gift.backdrop_style || 'violet-nebula',
          animationType: gift.animation_type || 'spin',
          patternType: gift.pattern_type || 'faceted',
          accentColor: gift.accent_color || '#A855F7',
          secondaryColor: gift.secondary_color || '#22D3EE',
          rarity: gift.rarity,
          priceStars: gift.price_stars,
          imageUrl: gift.image_url,
          emoji: gift.emoji_fallback,
          isAnonymous: false,
          isOpened: false,
          isAdminGrant: true,
          attributes,
        };

        const mi = db
          .prepare(`INSERT INTO messages (chat_id, sender_id, type, content, metadata_json) VALUES (?, ?, 'gift', ?, ?)`)
          .run(chatId, adminId, message, JSON.stringify(giftMeta));
        msgId = Number(mi.lastInsertRowid);
        db.prepare(`UPDATE chats SET updated_at = datetime('now') WHERE id = ?`).run(chatId);
      }

      logAdminAudit(
        adminId,
        'admin_gift_granted',
        'user',
        targetId,
        { giftId: gift.id, giftName: gift.name, serialNumber: serial, inventoryId, reason: message },
        req.ip || ''
      );

      return { gift, inventoryId, serialNumber: serial, chatId, msgId, giftMeta };
    })();

    const notif = createNotification(
      targetId,
      'gift',
      'Official Gift Received',
      `NEX Administration granted you ${granted.gift.name} (${granted.serialNumber})!`,
      { giftId: granted.gift.id, inventoryId: granted.inventoryId, serialNumber: granted.serialNumber }
    );
    sendToUser(targetId, 'notification:new', notif);

    if (granted.chatId && granted.msgId && granted.giftMeta) {
      sendToChatMembers(granted.chatId, 'message:new', {
        chatId: granted.chatId,
        message: {
          id: granted.msgId,
          chat_id: granted.chatId,
          sender_id: adminId,
          sender_name: req.authUser!.full_name,
          sender_username: req.authUser!.username,
          type: 'gift',
          content: message,
          metadata: granted.giftMeta,
          reactions: [],
          created_at: new Date().toISOString(),
        },
      });
    }

    res.status(201).json({ success: true, inventoryId: granted.inventoryId, serialNumber: granted.serialNumber });
  } catch (err: any) {
    if (err.message === 'GIFT_NOT_FOUND') return res.status(404).json({ error: 'Gift not found.' });
    if (err.message === 'OUT_OF_STOCK') return res.status(409).json({ error: 'Gift supply exhausted.' });
    return res.status(500).json({ error: 'Failed to grant gift.' });
  }
});

adminRouter.post('/users/:id/premium', requireSeniorAdmin, (req: AuthenticatedRequest, res) => {
  const adminId = req.authUser!.id;
  const targetId = Number(req.params.id);
  const grant = Boolean(req.body?.grant);
  const days = Math.max(1, Math.min(Number(req.body?.days) || 30, 3650));

  if (grant) {
    db.prepare(
      `UPDATE users SET is_premium = 1, premium_expires_at = datetime('now', '+' || ? || ' days'), updated_at = datetime('now') WHERE id = ?`
    ).run(days, targetId);
    logAdminAudit(adminId, 'premium_granted', 'user', targetId, { days }, req.ip || '');
    const notif = createNotification(targetId, 'premium', 'NEX Premium Granted', `An administrator granted you ${days} days of NEX Premium.`, {});
    sendToUser(targetId, 'notification:new', notif);
  } else {
    db.prepare(`UPDATE users SET is_premium = 0, premium_expires_at = NULL, updated_at = datetime('now') WHERE id = ?`).run(targetId);
    logAdminAudit(adminId, 'premium_revoked', 'user', targetId, {}, req.ip || '');
  }
  res.json({ success: true });
});

adminRouter.get('/users/:id/gifts', (req: AuthenticatedRequest, res) => {
  const gifts = db
    .prepare(
      `SELECT gi.*, g.name, g.rarity, g.price_stars, g.collection_name, g.model_type, g.accent_color, s.username as sender_username
       FROM gift_inventory gi
       JOIN gifts g ON g.id = gi.gift_id
       LEFT JOIN users s ON s.id = gi.sender_id
       WHERE gi.owner_id = ?
       ORDER BY gi.purchased_at DESC`
    )
    .all(Number(req.params.id));
  res.json({ gifts });
});

adminRouter.get('/password-resets', (_req, res) => {
  const resets = db
    .prepare(
      `SELECT pr.id, pr.user_id, pr.status, pr.reason, pr.created_at, u.full_name, u.username, u.phone
       FROM password_resets pr JOIN users u ON u.id = pr.user_id
       ORDER BY CASE pr.status WHEN 'pending' THEN 0 ELSE 1 END, pr.created_at DESC LIMIT 50`
    )
    .all();
  res.json({ resets });
});

adminRouter.post('/password-resets/:id/resolve', requireSeniorAdmin, (req: AuthenticatedRequest, res) => {
  const adminId = req.authUser!.id;
  const resetId = Number(req.params.id);
  const action = req.body?.action === 'approve' ? 'approve' : 'reject';

  const row = db.prepare(`SELECT * FROM password_resets WHERE id = ? AND status = 'pending'`).get(resetId) as any;
  if (!row) return res.status(404).json({ error: 'Pending reset request not found.' });

  db.transaction(() => {
    if (action === 'approve') {
      db.prepare(`UPDATE users SET password_hash = ?, updated_at = datetime('now') WHERE id = ?`).run(row.new_password_hash, row.user_id);
      db.prepare(`UPDATE password_resets SET status = 'completed', reviewed_by = ?, updated_at = datetime('now') WHERE id = ?`).run(
        adminId,
        resetId
      );
    } else {
      db.prepare(`UPDATE password_resets SET status = 'rejected', reviewed_by = ?, updated_at = datetime('now') WHERE id = ?`).run(
        adminId,
        resetId
      );
    }
    logAdminAudit(adminId, `password_reset_${action}`, 'user', row.user_id, { resetId }, req.ip || '');
  })();

  res.json({ success: true });
});

const ALLOWED_GIFT_MODELS = [
  'lotus',
  'crown',
  'helmet',
  'rose',
  'prism',
  'trophy',
  'lantern',
  'orb',
  'ring',
  'rocket',
  'crystal_heart',
  'phoenix',
];

function sanitizeSafeAssetUrl(raw: unknown): string {
  const val = String(raw || '').trim();
  if (!val) return '';
  if (val.startsWith('/api/media/') || val.startsWith('/src/assets/')) return val.slice(0, 300);
  try {
    const parsed = new URL(val);
    if (parsed.protocol === 'https:') return val.slice(0, 300);
  } catch {}
  return '';
}

// Admin Gift, Collection & Marketplace Management
adminRouter.get('/gifts', (req, res) => {
  const q = String(req.query.q || '').trim();
  const collection = String(req.query.collection || 'all').trim();
  const rarity = String(req.query.rarity || 'all').trim();
  const adminOnly = req.query.adminOnly === 'true' || req.query.adminOnly === '1';
  const page = Math.max(1, Number(req.query.page) || 1);
  const limit = Math.max(10, Math.min(60, Number(req.query.limit) || 30));
  const offset = (page - 1) * limit;

  const where: string[] = ['1=1'];
  const params: any[] = [];
  if (collection && collection !== 'all') {
    where.push('g.collection_name = ?');
    params.push(collection);
  }
  if (rarity && rarity !== 'all') {
    where.push('g.rarity = ?');
    params.push(rarity);
  }
  if (adminOnly) {
    where.push('g.is_admin_only = 1');
  }
  if (q) {
    const like = `%${q}%`;
    where.push('(g.name LIKE ? OR g.collection_name LIKE ? OR g.item_code LIKE ?)');
    params.push(like, like, like);
  }

  const whereSql = where.join(' AND ');
  const total = (db.prepare(`SELECT COUNT(*) as c FROM gifts g WHERE ${whereSql}`).get(...params) as { c: number }).c;

  const gifts = db
    .prepare(
      `SELECT g.*, (SELECT COUNT(*) FROM gift_inventory gi WHERE gi.gift_id = g.id) as purchased_count
       FROM gifts g
       WHERE ${whereSql}
       ORDER BY g.is_admin_only DESC, g.is_featured DESC, g.id DESC
       LIMIT ? OFFSET ?`
    )
    .all(...params, limit, offset);

  const collections = db
    .prepare(`SELECT collection_name as name, COUNT(*) as count FROM gifts GROUP BY collection_name ORDER BY collection_name ASC`)
    .all();

  const recentTx = db
    .prepare(
      `SELECT gh.id, gh.event_type, gh.price_stars, gh.note, gh.created_at,
              gi.id as inventory_id, gi.serial_number,
              g.name as gift_name, g.collection_name,
              fu.username as from_username, tu.username as to_username
       FROM gift_ownership_history gh
       JOIN gift_inventory gi ON gi.id = gh.inventory_id
       JOIN gifts g ON g.id = gi.gift_id
       LEFT JOIN users fu ON fu.id = gh.from_user_id
       JOIN users tu ON tu.id = gh.to_user_id
       ORDER BY gh.created_at DESC, gh.id DESC LIMIT 60`
    )
    .all();

  const marketplaceListings = db
    .prepare(
      `SELECT ml.id as listing_id, ml.inventory_id, ml.price_stars, ml.created_at,
              gi.serial_number, g.name as gift_name, g.collection_name, g.rarity,
              u.username as seller_username, u.full_name as seller_name
       FROM gift_marketplace_listings ml
       JOIN gift_inventory gi ON gi.id = ml.inventory_id
       JOIN gifts g ON g.id = gi.gift_id
       JOIN users u ON u.id = ml.seller_id
       WHERE ml.status = 'active'
       ORDER BY ml.created_at DESC LIMIT 60`
    )
    .all();

  res.json({
    gifts,
    total,
    page,
    totalPages: Math.max(1, Math.ceil(total / limit)),
    collections,
    recentTransactions: recentTx,
    marketplaceListings,
  });
});

adminRouter.post('/gifts', requireSeniorAdmin, (req: AuthenticatedRequest, res) => {
  const adminId = req.authUser!.id;
  const body = req.body || {};
  const name = String(body.name || '').trim().slice(0, 80);
  const description = String(body.description || '').trim().slice(0, 260);
  const imageUrl = sanitizeSafeAssetUrl(body.image_url);
  const modelUrl = sanitizeSafeAssetUrl(body.model_url);
  const emoji = String(body.emoji_fallback || '✦').trim().slice(0, 8);
  const collectionName = String(body.collection_name || 'Exclusive').trim().slice(0, 60);
  const modelType = ALLOWED_GIFT_MODELS.includes(body.model_type) ? body.model_type : 'prism';
  const accentColor = /^#[0-9a-fA-F]{6}$/.test(String(body.accent_color || '')) ? String(body.accent_color) : '#A855F7';
  const secondaryColor = /^#[0-9a-fA-F]{6}$/.test(String(body.secondary_color || '')) ? String(body.secondary_color) : '#22D3EE';
  const materialFinish = String(body.material_finish || 'Sapphire Crystal').trim().slice(0, 48);
  const backdropStyle = String(body.backdrop_style || 'violet-nebula').trim().slice(0, 40);
  const animationType = ['spin', 'float', 'pulse', 'orbit', 'shimmer'].includes(body.animation_type) ? body.animation_type : 'spin';
  const patternType = String(body.pattern_type || 'faceted').trim().slice(0, 40);
  const priceStars = Math.max(0, Math.floor(Number(body.price_stars) || 50));
  const rarity = ['common', 'rare', 'epic', 'legendary', 'limited'].includes(body.rarity) ? body.rarity : 'common';
  const totalSupply = body.total_supply ? Math.max(1, Math.floor(Number(body.total_supply))) : null;
  const isAdminOnly = body.is_admin_only ? 1 : 0;

  if (name.length < 2) return res.status(400).json({ error: 'Gift name is required.' });
  const slug = `${name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${crypto.randomBytes(3).toString('hex')}`;
  const itemCode = `NX-${crypto.randomBytes(2).toString('hex').toUpperCase()}-${Math.floor(100 + Math.random() * 900)}`;

  const info = db
    .prepare(
      `INSERT INTO gifts (slug, item_code, name, description, image_url, model_url, emoji_fallback, collection_name, model_type, accent_color, secondary_color, material_finish, backdrop_style, animation_type, pattern_type, price_stars, rarity, total_supply, remaining_supply, is_featured, is_new, is_enabled, is_admin_only, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 1, ?, ?)`
    )
    .run(
      slug,
      itemCode,
      name,
      description,
      imageUrl,
      modelUrl,
      emoji,
      collectionName,
      modelType,
      accentColor,
      secondaryColor,
      materialFinish,
      backdropStyle,
      animationType,
      patternType,
      priceStars,
      rarity,
      totalSupply,
      totalSupply,
      body.is_featured ? 1 : 0,
      isAdminOnly,
      adminId
    );

  logAdminAudit(
    adminId,
    'gift_created',
    'gift',
    Number(info.lastInsertRowid),
    { name, collectionName, modelType, priceStars, rarity, isAdminOnly: Boolean(isAdminOnly) },
    req.ip || ''
  );
  res.status(201).json({ id: Number(info.lastInsertRowid), item_code: itemCode });
});

adminRouter.patch('/gifts/:id', requireSeniorAdmin, (req: AuthenticatedRequest, res) => {
  const adminId = req.authUser!.id;
  const giftId = Number(req.params.id);
  const body = req.body || {};
  const updates: string[] = [];
  const params: any[] = [];

  if (typeof body.name === 'string' && body.name.trim()) {
    updates.push('name = ?');
    params.push(body.name.trim().slice(0, 80));
  }
  if (typeof body.description === 'string') {
    updates.push('description = ?');
    params.push(body.description.trim().slice(0, 260));
  }
  if (typeof body.image_url === 'string') {
    updates.push('image_url = ?');
    params.push(sanitizeSafeAssetUrl(body.image_url));
  }
  if (typeof body.model_url === 'string') {
    updates.push('model_url = ?');
    params.push(sanitizeSafeAssetUrl(body.model_url));
  }
  if (typeof body.collection_name === 'string' && body.collection_name.trim()) {
    updates.push('collection_name = ?');
    params.push(body.collection_name.trim().slice(0, 60));
  }
  if (typeof body.model_type === 'string' && ALLOWED_GIFT_MODELS.includes(body.model_type)) {
    updates.push('model_type = ?');
    params.push(body.model_type);
  }
  if (typeof body.accent_color === 'string' && /^#[0-9a-fA-F]{6}$/.test(body.accent_color)) {
    updates.push('accent_color = ?');
    params.push(body.accent_color);
  }
  if (typeof body.secondary_color === 'string' && /^#[0-9a-fA-F]{6}$/.test(body.secondary_color)) {
    updates.push('secondary_color = ?');
    params.push(body.secondary_color);
  }
  if (typeof body.material_finish === 'string' && body.material_finish.trim()) {
    updates.push('material_finish = ?');
    params.push(body.material_finish.trim().slice(0, 48));
  }
  if (typeof body.backdrop_style === 'string' && body.backdrop_style.trim()) {
    updates.push('backdrop_style = ?');
    params.push(body.backdrop_style.trim().slice(0, 40));
  }
  if (typeof body.animation_type === 'string' && ['spin', 'float', 'pulse', 'orbit', 'shimmer'].includes(body.animation_type)) {
    updates.push('animation_type = ?');
    params.push(body.animation_type);
  }
  if (typeof body.price_stars === 'number' && body.price_stars >= 0) {
    updates.push('price_stars = ?');
    params.push(Math.floor(body.price_stars));
  }
  if (typeof body.rarity === 'string' && ['common', 'rare', 'epic', 'legendary', 'limited'].includes(body.rarity)) {
    updates.push('rarity = ?');
    params.push(body.rarity);
  }
  if (typeof body.is_enabled === 'boolean') {
    updates.push('is_enabled = ?');
    params.push(body.is_enabled ? 1 : 0);
  }
  if (typeof body.is_featured === 'boolean') {
    updates.push('is_featured = ?');
    params.push(body.is_featured ? 1 : 0);
  }
  if (typeof body.is_admin_only === 'boolean') {
    updates.push('is_admin_only = ?');
    params.push(body.is_admin_only ? 1 : 0);
  }

  if (updates.length > 0) {
    params.push(giftId);
    db.prepare(`UPDATE gifts SET ${updates.join(', ')} WHERE id = ?`).run(...params);
    logAdminAudit(adminId, 'gift_updated', 'gift', giftId, body, req.ip || '');
  }
  res.json({ success: true });
});

adminRouter.delete('/marketplace/:listingId', requireSeniorAdmin, (req: AuthenticatedRequest, res) => {
  const listingId = Number(req.params.listingId);
  const info = db
    .prepare(`UPDATE gift_marketplace_listings SET status = 'cancelled' WHERE id = ? AND status = 'active'`)
    .run(listingId);
  if (info.changes === 0) return res.status(404).json({ error: 'Active marketplace listing not found.' });
  logAdminAudit(req.authUser!.id, 'marketplace_listing_cancelled', 'marketplace', listingId, {}, req.ip || '');
  res.json({ success: true });
});

// Admin Economy Management
adminRouter.get('/economy', (_req, res) => {
  db.prepare("UPDATE marketplace_orders SET status = 'expired', updated_at = datetime('now') WHERE status = 'awaiting_payment' AND datetime(expires_at) <= datetime('now')").run();
  const packages = db.prepare(`SELECT * FROM stars_packages ORDER BY stars_amount ASC`).all();
  const plans = db.prepare(`SELECT * FROM premium_plans ORDER BY duration_days ASC`).all() as any[];
  const payments = db
    .prepare(
      `SELECT pt.*, u.username, u.full_name
       FROM payment_transactions pt JOIN users u ON u.id = pt.user_id
       ORDER BY pt.created_at DESC LIMIT 80`
    )
    .all();
  const telegramOrders = db.prepare(`
    SELECT o.*, u.username, u.full_name, u.phone
    FROM telegram_purchase_orders o JOIN users u ON u.id = o.user_id
    ORDER BY o.created_at DESC LIMIT 100
  `).all();
  const ledger = db
    .prepare(
      `SELECT sl.*, u.username, a.username as actor_username
       FROM stars_ledger sl
       JOIN users u ON u.id = sl.user_id
       LEFT JOIN users a ON a.id = sl.actor_id
       ORDER BY sl.created_at DESC LIMIT 100`
    )
    .all();

  res.json({
    packages,
    plans: plans.map((p) => ({ ...p, benefits: JSON.parse(p.benefits_json || '[]') })),
    payments,
    telegramOrders,
    ledger,
  });
});

adminRouter.get('/marketplace/orders', requireSeniorAdmin, (_req, res) => {
  const orders = db.prepare(`
    SELECT o.*, u.username, u.full_name, u.phone
    FROM marketplace_orders o JOIN users u ON u.id = o.user_id
    ORDER BY CASE o.status WHEN 'awaiting_verification' THEN 0 WHEN 'payment_confirmed' THEN 1 ELSE 2 END,
      o.created_at DESC LIMIT 200
  `).all();
  res.json({ orders });
});

adminRouter.patch('/marketplace/orders/:id', requireSeniorAdmin, async (req: AuthenticatedRequest, res) => {
  const orderId = Number(req.params.id);
  const action = String(req.body?.action || '');
  const adminNote = String(req.body?.adminNote || '').trim().slice(0, 500);
  if (!Number.isInteger(orderId) || !['confirm', 'complete', 'reject'].includes(action)) {
    return res.status(400).json({ error: 'Некорректное действие с заказом.' });
  }
  const order = db.prepare('SELECT * FROM marketplace_orders WHERE id = ?').get(orderId) as any;
  if (!order) return res.status(404).json({ error: 'Заказ не найден.' });
  let nextStatus = '';
  if (action === 'confirm' && order.status === 'awaiting_verification') nextStatus = 'payment_confirmed';
  else if (action === 'complete' && order.status === 'payment_confirmed') nextStatus = 'completed';
  else if (action === 'reject' && ['awaiting_payment', 'awaiting_verification', 'payment_confirmed'].includes(order.status)) nextStatus = 'rejected';
  else return res.status(409).json({ error: 'Нельзя выполнить это действие для текущего статуса заказа.' });

  const update = db.prepare(`UPDATE marketplace_orders SET status = ?, admin_note = ?, updated_at = datetime('now') WHERE id = ? AND status = ?`)
    .run(nextStatus, adminNote, orderId, order.status);
  if (update.changes !== 1) return res.status(409).json({ error: 'Статус заказа уже изменился. Обнови список.' });
  logAdminAudit(req.authUser!.id, 'marketplace_order_' + action, 'marketplace_order', orderId, { from: order.status, to: nextStatus }, req.ip || '');

  let emailSent = false;
  if (nextStatus === 'completed' && process.env.RESEND_API_KEY && process.env.NEX_EMAIL_FROM) {
    try {
      const response = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + process.env.RESEND_API_KEY, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          from: process.env.NEX_EMAIL_FROM,
          to: [order.email],
          subject: `NEX · Заказ #${orderId} выполнен`,
          html: `<div style="font-family:Arial,sans-serif;max-width:560px;margin:auto"><h2>Заказ NEX выполнен</h2><p>Номер заказа: <b>#${orderId}</b></p><p>Сумма: <b>${Number(order.amount_uzs).toLocaleString('en-US')} UZS</b></p><p>Услуга: <b>${order.service}</b></p><p>Спасибо за использование NEX.</p></div>`,
        }),
      });
      emailSent = response.ok;
      if (!response.ok) console.warn('[marketplace] Receipt email failed:', response.status);
    } catch (error) {
      console.warn('[marketplace] Receipt email failed:', error);
    }
    if (emailSent) db.prepare('UPDATE marketplace_orders SET email_sent = 1 WHERE id = ? AND status = ?').run(orderId, 'completed');
  }

  const title = nextStatus === 'completed' ? 'Заказ выполнен' : nextStatus === 'rejected' ? 'Заказ отклонён' : 'Оплата подтверждена';
  const message = nextStatus === 'completed'
    ? (emailSent
      ? `Заказ #${orderId} выполнен. Чек отправлен на ${order.email}.`
      : `Заказ #${orderId} выполнен. Чек по email не отправлен: почтовая отправка не настроена или недоступна.`)
    : nextStatus === 'rejected'
      ? `Заказ #${orderId} отклонён.${adminNote ? ' Причина: ' + adminNote : ''}`
      : `Оплата по заказу #${orderId} подтверждена. Заказ ожидает выполнения.`;
  const notification = createNotification(order.user_id, 'marketplace_order_update', title, message, { orderId, status: nextStatus, emailSent });
  sendToUser(order.user_id, 'notification:new', notification);
  res.json({ success: true, status: nextStatus, emailSent });
});

adminRouter.patch('/economy/packages/:id', requireSeniorAdmin, (req: AuthenticatedRequest, res) => {
  const pkgId = Number(req.params.id);
  const { price_uzs, stars_amount, bonus_stars, is_enabled } = req.body || {};
  db.prepare(
    `UPDATE stars_packages
     SET price_uzs = COALESCE(?, price_uzs),
         stars_amount = COALESCE(?, stars_amount),
         bonus_stars = COALESCE(?, bonus_stars),
         is_enabled = COALESCE(?, is_enabled)
     WHERE id = ?`
  ).run(
    typeof price_uzs === 'number' ? price_uzs : null,
    typeof stars_amount === 'number' ? stars_amount : null,
    typeof bonus_stars === 'number' ? bonus_stars : null,
    typeof is_enabled === 'boolean' ? (is_enabled ? 1 : 0) : null,
    pkgId
  );
  logAdminAudit(req.authUser!.id, 'stars_package_updated', 'stars_package', pkgId, req.body || {}, req.ip || '');
  res.json({ success: true });
});

adminRouter.patch('/economy/plans/:id', requireSeniorAdmin, (req: AuthenticatedRequest, res) => {
  const planId = Number(req.params.id);
  const { name, price_uzs, price_stars, duration_days, is_enabled } = req.body || {};
  db.prepare(
    `UPDATE premium_plans
     SET name = COALESCE(?, name),
         price_uzs = COALESCE(?, price_uzs),
         price_stars = COALESCE(?, price_stars),
         duration_days = COALESCE(?, duration_days),
         is_enabled = COALESCE(?, is_enabled)
     WHERE id = ?`
  ).run(
    typeof name === 'string' && name.trim() ? name.trim() : null,
    typeof price_uzs === 'number' ? price_uzs : null,
    typeof price_stars === 'number' ? price_stars : null,
    typeof duration_days === 'number' ? duration_days : null,
    typeof is_enabled === 'boolean' ? (is_enabled ? 1 : 0) : null,
    planId
  );
  logAdminAudit(req.authUser!.id, 'premium_plan_updated', 'premium_plan', planId, req.body || {}, req.ip || '');
  res.json({ success: true });
});

adminRouter.post('/economy/payments/:id/refund', requireSeniorAdmin, (req: AuthenticatedRequest, res) => {
  const txId = Number(req.params.id);
  const tx = db.prepare(`SELECT * FROM payment_transactions WHERE id = ?`).get(txId) as any;
  if (!tx) return res.status(404).json({ error: 'Transaction not found.' });
  if (tx.status !== 'verified') return res.status(400).json({ error: 'Only verified transactions can be refunded.' });

  db.prepare(`UPDATE payment_transactions SET status = 'refunded', updated_at = datetime('now') WHERE id = ?`).run(txId);
  logAdminAudit(req.authUser!.id, 'payment_refunded', 'payment', txId, { userId: tx.user_id, amountUzs: tx.amount_uzs }, req.ip || '');
  res.json({ success: true });
});

// Platform & Stories & Feature Settings
adminRouter.get('/settings', (_req, res) => {
  res.json({ settings: getPlatformSettings() });
});

adminRouter.patch('/settings', requireSeniorAdmin, (req: AuthenticatedRequest, res) => {
  const body = req.body || {};
  const allowedKeys: Record<string, (val: any) => any> = {
    stories_enabled: (v) => Boolean(v),
    stories_max_duration_hours: (v) => Math.max(6, Math.min(168, Number(v) || 72)),
    stories_max_video_sec: (v) => Math.max(10, Math.min(180, Number(v) || 60)),
    stories_max_file_mb: (v) => Math.max(5, Math.min(100, Number(v) || 50)),
    registration_approval_required: (v) => Boolean(v),
    gifts_enabled: (v) => Boolean(v),
    calls_enabled: (v) => Boolean(v),
    discovery_enabled: (v) => Boolean(v),
    maintenance_mode: (v) => Boolean(v),
  };

  const changed: Record<string, any> = {};
  for (const [key, sanitize] of Object.entries(allowedKeys)) {
    if (key in body) {
      const cleanVal = sanitize(body[key]);
      setPlatformSetting(key, cleanVal);
      changed[key] = cleanVal;
    }
  }
  logAdminAudit(req.authUser!.id, 'platform_settings_updated', 'platform', 'settings', changed, req.ip || '');
  res.json({ settings: getPlatformSettings() });
});

// Communities Management (Groups & Channels)
adminRouter.get('/communities', (_req, res) => {
  const items = db
    .prepare(
      `SELECT c.id, c.type, c.title, c.description, c.username, c.is_public, c.comments_enabled, c.created_at,
              u.username as creator_username, u.full_name as creator_name,
              (SELECT COUNT(*) FROM chat_members cm WHERE cm.chat_id = c.id AND cm.is_banned = 0) as member_count,
              (SELECT COUNT(*) FROM messages m WHERE m.chat_id = c.id AND m.deleted_for_all = 0) as message_count
       FROM chats c
       JOIN users u ON u.id = c.created_by
       WHERE c.type IN ('group', 'channel')
       ORDER BY c.created_at DESC LIMIT 100`
    )
    .all()
    .map((c: any) => ({
      ...c,
      is_public: Boolean(c.is_public),
      comments_enabled: Boolean(c.comments_enabled),
    }));
  res.json({ communities: items });
});

adminRouter.patch('/communities/:id', requireSeniorAdmin, (req: AuthenticatedRequest, res) => {
  const id = Number(req.params.id);
  const { is_public, comments_enabled, title } = req.body || {};
  db.prepare(
    `UPDATE chats
     SET is_public = COALESCE(?, is_public),
         comments_enabled = COALESCE(?, comments_enabled),
         title = COALESCE(?, title),
         updated_at = datetime('now')
     WHERE id = ? AND type IN ('group', 'channel')`
  ).run(
    typeof is_public === 'boolean' ? (is_public ? 1 : 0) : null,
    typeof comments_enabled === 'boolean' ? (comments_enabled ? 1 : 0) : null,
    typeof title === 'string' && title.trim().length >= 2 ? title.trim().slice(0, 80) : null,
    id
  );
  logAdminAudit(req.authUser!.id, 'community_updated', 'chat', id, req.body || {}, req.ip || '');
  res.json({ success: true });
});

adminRouter.delete('/communities/:id', requireSeniorAdmin, (req: AuthenticatedRequest, res) => {
  const id = Number(req.params.id);
  const info = db.prepare(`DELETE FROM chats WHERE id = ? AND type IN ('group', 'channel')`).run(id);
  if (info.changes === 0) return res.status(404).json({ error: 'Community not found.' });
  logAdminAudit(req.authUser!.id, 'community_deleted', 'chat', id, {}, req.ip || '');
  res.json({ success: true });
});

// Moderation Queue
adminRouter.get('/reports', (_req: AuthenticatedRequest, res) => {
  const reports = db
    .prepare(
      `SELECT r.*, rep.username as reporter_username, rep.full_name as reporter_name, resv.username as resolved_by_username
       FROM reports r
       JOIN users rep ON rep.id = r.reporter_id
       LEFT JOIN users resv ON resv.id = r.resolved_by
       ORDER BY CASE r.status WHEN 'open' THEN 0 WHEN 'reviewing' THEN 1 ELSE 2 END, r.created_at DESC LIMIT 100`
    )
    .all() as any[];

  const enriched = reports.map((r) => {
    let targetPreview: any = null;
    if (r.target_type === 'user') {
      targetPreview = db.prepare(`SELECT id, full_name, username, status FROM users WHERE id = ?`).get(r.target_id);
    } else if (r.target_type === 'message') {
      targetPreview = db
        .prepare(
          `SELECT m.id, m.content, m.type, m.created_at, u.username as sender_username
           FROM messages m JOIN users u ON u.id = m.sender_id WHERE m.id = ?`
        )
        .get(r.target_id);
    } else if (r.target_type === 'group' || r.target_type === 'channel') {
      targetPreview = db.prepare(`SELECT id, title, username, type FROM chats WHERE id = ?`).get(r.target_id);
    }
    return { ...r, targetPreview };
  });

  res.json({ reports: enriched });
});

adminRouter.post('/reports/:id/resolve', (req: AuthenticatedRequest, res) => {
  const adminId = req.authUser!.id;
  const reportId = Number(req.params.id);
  const status = ['resolved', 'dismissed', 'reviewing'].includes(req.body?.status) ? req.body.status : 'resolved';
  const note = String(req.body?.note || '').trim().slice(0, 400);
  const banTargetUser = Boolean(req.body?.banTargetUser);

  const report = db.prepare(`SELECT * FROM reports WHERE id = ?`).get(reportId) as any;
  if (!report) return res.status(404).json({ error: 'Report not found.' });

  db.transaction(() => {
    db.prepare(`UPDATE reports SET status = ?, resolution_note = ?, resolved_by = ?, updated_at = datetime('now') WHERE id = ?`).run(
      status,
      note,
      adminId,
      reportId
    );
    if (banTargetUser && report.target_type === 'user') {
      db.prepare(`UPDATE users SET status = 'banned' WHERE id = ? AND role != 'super_admin'`).run(report.target_id);
      db.prepare(`UPDATE sessions SET revoked_at = datetime('now') WHERE user_id = ?`).run(report.target_id);
    }
    logAdminAudit(adminId, `report_${status}`, 'report', reportId, { note, banTargetUser }, req.ip || '');
  })();

  res.json({ success: true });
});

// Announcements
adminRouter.get('/announcements', (_req, res) => {
  const rows = db
    .prepare(
      `SELECT a.*, u.username as author_username, u.full_name as author_name
       FROM announcements a JOIN users u ON u.id = a.created_by
       ORDER BY a.created_at DESC LIMIT 40`
    )
    .all();
  res.json({ announcements: rows });
});

adminRouter.post('/announcements', (req: AuthenticatedRequest, res) => {
  const adminId = req.authUser!.id;
  const title = String(req.body?.title || '').trim();
  const body = String(req.body?.body || '').trim();
  const scope = ['all', 'premium', 'selected'].includes(req.body?.targetScope) ? req.body.targetScope : 'all';
  const selectedIds: number[] = Array.isArray(req.body?.selectedUserIds) ? req.body.selectedUserIds.map(Number) : [];

  if (!title || !body) return res.status(400).json({ error: 'Announcement title and body are required.' });

  const info = db
    .prepare(`INSERT INTO announcements (title, body, target_scope, target_user_ids_json, created_by) VALUES (?, ?, ?, ?, ?)`)
    .run(title.slice(0, 120), body.slice(0, 2000), scope, JSON.stringify(selectedIds), adminId);

  let targetUsers: { id: number }[] = [];
  if (scope === 'all') {
    targetUsers = db.prepare(`SELECT id FROM users WHERE status = 'approved'`).all() as { id: number }[];
  } else if (scope === 'premium') {
    targetUsers = db.prepare(`SELECT id FROM users WHERE status = 'approved' AND is_premium = 1`).all() as { id: number }[];
  } else {
    targetUsers = selectedIds.filter(Number.isInteger).map((id) => ({ id }));
  }

  for (const u of targetUsers) {
    const notif = createNotification(u.id, 'announcement', title, body, { announcementId: Number(info.lastInsertRowid) });
    sendToUser(u.id, 'notification:new', notif);
  }

  logAdminAudit(adminId, 'announcement_sent', 'announcement', Number(info.lastInsertRowid), { scope, recipients: targetUsers.length }, req.ip || '');
  res.status(201).json({ success: true, recipients: targetUsers.length });
});

adminRouter.get('/audit-logs', (_req, res) => {
  const logs = db
    .prepare(
      `SELECT l.*, u.username as admin_username, u.full_name as admin_name
       FROM admin_audit_logs l
       LEFT JOIN users u ON u.id = l.admin_id
       ORDER BY l.created_at DESC, l.id DESC LIMIT 150`
    )
    .all();
  res.json({ logs });
});

adminRouter.get('/sessions', (_req, res) => {
  const sessions = db
    .prepare(
      `SELECT s.id, s.user_id, s.user_agent, s.ip_address, s.created_at, s.expires_at,
              u.username, u.full_name, u.role
       FROM sessions s
       JOIN users u ON u.id = s.user_id
       WHERE s.revoked_at IS NULL AND datetime(s.expires_at) > datetime('now')
       ORDER BY s.created_at DESC LIMIT 80`
    )
    .all();
  res.json({ sessions });
});

adminRouter.delete('/sessions/:id', requireSeniorAdmin, (req: AuthenticatedRequest, res) => {
  const sessionId = String(req.params.id || '');
  const info = db.prepare(`UPDATE sessions SET revoked_at = datetime('now') WHERE id = ? AND revoked_at IS NULL`).run(sessionId);
  if (info.changes === 0) return res.status(404).json({ error: 'Active session not found.' });
  logAdminAudit(req.authUser!.id, 'session_revoked', 'session', sessionId, {}, req.ip || '');
  res.json({ success: true });
});

// Giveaways
adminRouter.get('/giveaways', (_req, res) => {
  const rows = db
    .prepare(
      `SELECT gw.*, u.username as creator_username, u.full_name as creator_name,
              g.name as gift_name, g.rarity as gift_rarity, g.collection_name as gift_collection
       FROM giveaways gw
       LEFT JOIN users u ON u.id = gw.created_by
       LEFT JOIN gifts g ON g.id = gw.gift_id
       ORDER BY gw.created_at DESC, gw.id DESC LIMIT 40`
    )
    .all() as any[];

  const giveaways = rows.map((gw) => {
    const winners = db
      .prepare(
        `SELECT ge.id, ge.user_id, ge.prize_description as prize_summary, ge.stars_awarded, ge.gift_inventory_id, ge.created_at as won_at,
                u.full_name, u.username, u.avatar_url
         FROM giveaway_entries ge
         JOIN users u ON u.id = ge.user_id
         WHERE ge.giveaway_id = ?
         ORDER BY ge.id ASC`
      )
      .all(gw.id);
    return { ...gw, winners };
  });

  res.json({ giveaways });
});

adminRouter.post('/giveaways', requireSeniorAdmin, (req: AuthenticatedRequest, res) => {
  const adminId = req.authUser!.id;
  const body = req.body || {};
  const title = String(body.title || '').trim().slice(0, 120);
  const prizeType = ['stars', 'gift', 'both'].includes(body.prizeType) ? body.prizeType : 'stars';
  const starsAmount = prizeType === 'stars' || prizeType === 'both' ? Math.max(0, Math.floor(Number(body.starsAmount) || 0)) : 0;
  const giftId = prizeType === 'gift' || prizeType === 'both' ? Number(body.giftId) || null : null;
  const eligibility = ['all', 'premium', 'selected'].includes(body.eligibility) ? body.eligibility : 'all';
  const selectedIds: number[] = Array.isArray(body.selectedUserIds)
    ? body.selectedUserIds.map(Number).filter((id: number) => Number.isInteger(id) && id > 0)
    : [];
  const quantity = Math.max(1, Math.min(100, Math.floor(Number(body.quantity) || 1)));

  if (title.length < 2) {
    return res.status(400).json({ error: 'Giveaway title is required (min 2 characters).' });
  }
  if ((prizeType === 'stars' || prizeType === 'both') && starsAmount <= 0) {
    return res.status(400).json({ error: 'Stars prize amount must be greater than 0.' });
  }
  if ((prizeType === 'gift' || prizeType === 'both') && !giftId) {
    return res.status(400).json({ error: 'Please select a collectible gift prize.' });
  }

  let pool: { id: number; full_name: string; username: string }[] = [];
  if (eligibility === 'all') {
    pool = db.prepare(`SELECT id, full_name, username FROM users WHERE status = 'approved'`).all() as any[];
  } else if (eligibility === 'premium') {
    pool = db.prepare(`SELECT id, full_name, username FROM users WHERE status = 'approved' AND is_premium = 1`).all() as any[];
  } else {
    if (selectedIds.length === 0) {
      return res.status(400).json({ error: 'Please choose at least one eligible user for a selected-users giveaway.' });
    }
    const placeholders = selectedIds.map(() => '?').join(',');
    pool = db
      .prepare(`SELECT id, full_name, username FROM users WHERE status = 'approved' AND id IN (${placeholders})`)
      .all(...selectedIds) as any[];
  }

  if (pool.length === 0) {
    return res.status(400).json({ error: 'No eligible approved users match the selected criteria.' });
  }

  // Fisher-Yates shuffle using crypto.randomInt
  const shuffled = [...pool];
  for (let i = shuffled.length - 1; i > 0; i--) {
    const j = crypto.randomInt(i + 1);
    const tmp = shuffled[i];
    shuffled[i] = shuffled[j];
    shuffled[j] = tmp;
  }
  const winners = shuffled.slice(0, Math.min(quantity, shuffled.length));

  try {
    const result = db.transaction(() => {
      let gift: any = null;
      if (giftId) {
        gift = db.prepare(`SELECT * FROM gifts WHERE id = ?`).get(giftId);
        if (!gift) throw new Error('GIFT_NOT_FOUND');
        if (gift.remaining_supply !== null && gift.remaining_supply < winners.length) {
          throw new Error('INSUFFICIENT_SUPPLY');
        }
      }

      const gwInfo = db
        .prepare(
          `INSERT INTO giveaways (title, prize_type, stars_amount, gift_id, eligibility, quantity, status, created_by)
           VALUES (?, ?, ?, ?, ?, ?, 'completed', ?)`
        )
        .run(title, prizeType, starsAmount, giftId, eligibility, winners.length, adminId);
      const giveawayId = Number(gwInfo.lastInsertRowid);

      const awarded: any[] = [];
      for (const w of winners) {
        const parts: string[] = [];

        if (starsAmount > 0) {
          db.prepare(`INSERT OR IGNORE INTO stars_wallets (user_id, balance, total_earned, total_spent) VALUES (?, 0, 0, 0)`).run(w.id);
          const wallet = db.prepare(`SELECT balance FROM stars_wallets WHERE user_id = ?`).get(w.id) as { balance: number };
          const after = wallet.balance + starsAmount;
          db.prepare(`UPDATE stars_wallets SET balance = balance + ?, total_earned = total_earned + ?, updated_at = datetime('now') WHERE user_id = ?`).run(
            starsAmount,
            starsAmount,
            w.id
          );
          db.prepare(
            `INSERT INTO stars_ledger (user_id, amount, balance_after, tx_type, reference_id, idempotency_key, description, actor_id)
             VALUES (?, ?, ?, 'reward', ?, ?, ?, ?)`
          ).run(w.id, starsAmount, after, `giveaway:${giveawayId}`, `gw_${giveawayId}_${w.id}`, `Giveaway: ${title}`, adminId);
          parts.push(`${starsAmount} Stars`);
        }

        let awardedInventoryId: number | null = null;
        if (gift) {
          if (gift.remaining_supply !== null) {
            db.prepare(`UPDATE gifts SET remaining_supply = remaining_supply - 1 WHERE id = ? AND remaining_supply > 0`).run(gift.id);
          }
          const { serial, editionNumber } = generateGiftSerial(gift.id, gift.total_supply);
          const attributes = {
            collection: gift.collection_name || 'Exclusive',
            model: gift.model_type || 'prism',
            finish: gift.material_finish || 'Giveaway Winner Edition',
            backdrop: gift.backdrop_style || 'violet-nebula',
            animation: gift.animation_type || 'spin',
            pattern: gift.pattern_type || 'faceted',
            edition: editionNumber,
            accentColor: gift.accent_color || '#A855F7',
            secondaryColor: gift.secondary_color || '#22D3EE',
          };
          const invInfo = db
            .prepare(
              `INSERT INTO gift_inventory (gift_id, owner_id, sender_id, message, serial_number, is_opened, attributes_json, is_displayed_on_profile, is_anonymous, sent_at)
               VALUES (?, ?, ?, ?, ?, 0, ?, 1, 0, datetime('now'))`
            )
            .run(gift.id, w.id, adminId, `Won in giveaway: ${title}`, serial, JSON.stringify(attributes));
          awardedInventoryId = Number(invInfo.lastInsertRowid);
          db.prepare(
            `INSERT INTO gift_ownership_history (inventory_id, from_user_id, to_user_id, event_type, price_stars, note)
             VALUES (?, ?, ?, 'admin_grant', 0, ?)`
          ).run(awardedInventoryId, adminId, w.id, `Giveaway winner: ${title}`);
          parts.push(`${gift.name} (${serial})`);
        }

        const prizeSummary = parts.join(' + ');
        db.prepare(
          `INSERT INTO giveaway_entries (giveaway_id, user_id, prize_description, stars_awarded, gift_inventory_id)
           VALUES (?, ?, ?, ?, ?)`
        ).run(giveawayId, w.id, prizeSummary, starsAmount, awardedInventoryId);
        awarded.push({ user_id: w.id, full_name: w.full_name, username: w.username, prize_summary: prizeSummary });
      }

      logAdminAudit(
        adminId,
        'giveaway_executed',
        'giveaway',
        giveawayId,
        { title, prizeType, starsAmount, giftId, eligibility, winnersCount: winners.length },
        req.ip || ''
      );

      return { giveawayId, awarded };
    })();

    for (const w of result.awarded) {
      const notif = createNotification(
        w.user_id,
        'giveaway',
        'Giveaway Winner!',
        `Congratulations! You won ${w.prize_summary} in "${title}".`,
        { giveawayId: result.giveawayId }
      );
      sendToUser(w.user_id, 'notification:new', notif);
    }

    const created = db
      .prepare(
        `SELECT gw.*, u.username as creator_username, g.name as gift_name
         FROM giveaways gw
         LEFT JOIN users u ON u.id = gw.created_by
         LEFT JOIN gifts g ON g.id = gw.gift_id
         WHERE gw.id = ?`
      )
      .get(result.giveawayId) as any;

    res.status(201).json({ giveaway: { ...created, winners: result.awarded } });
  } catch (err: any) {
    if (err.message === 'GIFT_NOT_FOUND') return res.status(404).json({ error: 'Selected gift not found.' });
    if (err.message === 'INSUFFICIENT_SUPPLY') {
      return res.status(409).json({ error: 'Not enough remaining gift supply for all giveaway winners.' });
    }
    return res.status(500).json({ error: 'Failed to execute giveaway.' });
  }
});


adminRouter.get('/email-verifications', (_req: AuthenticatedRequest, res) => {
  const requests = db.prepare(`SELECT ev.id, ev.user_id, ev.email, ev.status, ev.created_at, ev.updated_at,
    u.full_name, u.username
    FROM email_verifications ev JOIN users u ON u.id = ev.user_id
    ORDER BY CASE ev.status WHEN 'pending' THEN 0 ELSE 1 END, ev.updated_at DESC LIMIT 200`).all();
  res.json({ requests });
});

adminRouter.post('/email-verifications/:id/prepare', (req: AuthenticatedRequest, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id < 1) return res.status(400).json({ error: 'Invalid request.' });
  const request = db.prepare(`SELECT ev.*, u.full_name FROM email_verifications ev JOIN users u ON u.id = ev.user_id WHERE ev.id = ?`).get(id) as any;
  if (!request || request.status === 'verified') return res.status(404).json({ error: 'Pending email request not found.' });
  const code = String(crypto.randomInt(0, 1000000)).padStart(6, '0');
  const codeHash = crypto.createHash('sha256').update(code).digest('hex');
  db.prepare(`UPDATE email_verifications SET status = 'code_sent', code_hash = ?, code_expires_at = datetime('now', '+10 minutes'), attempts = 0, updated_at = datetime('now') WHERE id = ?`).run(codeHash, id);
  const subject = 'Your NEX email verification code';
  const body = `Hello ${request.full_name},%0D%0A%0D%0AYour NEX verification code is: ${code}%0D%0A%0D%0AThis code expires in 10 minutes and can only be used once.`;
  const gmailUrl = 'https://mail.google.com/mail/?view=cm&fs=1&to=' + encodeURIComponent(request.email) + '&su=' + encodeURIComponent(subject) + '&body=' + encodeURIComponent(`Hello ${request.full_name},\n\nYour NEX verification code is: ${code}\n\nThis code expires in 10 minutes and can only be used once.`);
  const gmailAppUrl = 'googlegmail://co?to=' + encodeURIComponent(request.email) + '&subject=' + encodeURIComponent(subject) + '&body=' + encodeURIComponent(`Hello ${request.full_name},\n\nYour NEX verification code is: ${code}\n\nThis code expires in 10 minutes and can only be used once.`);
  logAdminAudit(req.authUser!.id, 'email_verification_code_prepared', 'email_verification', id, { userId: request.user_id }, req.ip || '');
  res.json({ success: true, gmailAppUrl, gmailUrl, expiresInMinutes: 10 });
});


// Telegram purchase orders: only mark confirmed after independently verifying the external payment.
adminRouter.post('/economy/telegram-orders/:id/resolve', requireSeniorAdmin, (req: AuthenticatedRequest, res) => {
  const orderId = Number(req.params.id);
  const action = String(req.body?.action || '');
  if (!Number.isInteger(orderId) || !['confirm', 'decline'].includes(action)) {
    return res.status(400).json({ error: 'Invalid order action.' });
  }
  const adminId = req.authUser!.id;
  try {
    const result = db.transaction(() => {
      const order = db.prepare('SELECT * FROM telegram_purchase_orders WHERE id = ?').get(orderId) as any;
      if (!order) throw new Error('ORDER_NOT_FOUND');
      if (order.status !== 'pending') throw new Error('ORDER_ALREADY_RESOLVED');
      if (action === 'decline') {
        db.prepare("UPDATE telegram_purchase_orders SET status = 'cancelled', updated_at = datetime('now') WHERE id = ? AND status = 'pending'").run(orderId);
        logAdminAudit(adminId, 'telegram_order_declined', 'telegram_order', orderId, { userId: order.user_id }, req.ip || '');
        return { status: 'cancelled', credited: 0 };
      }
      if (order.item_type === 'stars_package') {
        const pack = db.prepare('SELECT stars_amount, bonus_stars FROM stars_packages WHERE id = ?').get(order.item_id) as any;
        if (!pack) throw new Error('PACKAGE_NOT_FOUND');
        const amount = Number(pack.stars_amount) + Number(pack.bonus_stars || 0);
        db.prepare('INSERT OR IGNORE INTO stars_wallets (user_id, balance, total_earned, total_spent) VALUES (?, 0, 0, 0)').run(order.user_id);
        const wallet = db.prepare('SELECT balance FROM stars_wallets WHERE user_id = ?').get(order.user_id) as { balance: number };
        const after = wallet.balance + amount;
        db.prepare("UPDATE stars_wallets SET balance = balance + ?, total_earned = total_earned + ?, updated_at = datetime('now') WHERE user_id = ?").run(amount, amount, order.user_id);
        db.prepare(`INSERT INTO stars_ledger (user_id, amount, balance_after, tx_type, reference_id, idempotency_key, description, actor_id)
          VALUES (?, ?, ?, 'purchase', ?, ?, ?, ?)`).run(order.user_id, amount, after, String(orderId), 'telegram_order_' + orderId, 'Verified Telegram order #' + orderId, adminId);
        db.prepare("UPDATE telegram_purchase_orders SET status = 'confirmed', updated_at = datetime('now') WHERE id = ? AND status = 'pending'").run(orderId);
        logAdminAudit(adminId, 'telegram_order_confirmed', 'telegram_order', orderId, { userId: order.user_id, stars: amount }, req.ip || '');
        return { status: 'confirmed', credited: amount };
      }
      const plan = db.prepare('SELECT duration_days FROM premium_plans WHERE id = ?').get(order.item_id) as any;
      if (!plan) throw new Error('PLAN_NOT_FOUND');
      db.prepare(`UPDATE users SET is_premium = 1,
        premium_expires_at = CASE WHEN premium_expires_at IS NOT NULL AND datetime(premium_expires_at) > datetime('now')
          THEN datetime(premium_expires_at, '+' || ? || ' days') ELSE datetime('now', '+' || ? || ' days') END
        WHERE id = ?`).run(plan.duration_days, plan.duration_days, order.user_id);
      db.prepare("UPDATE telegram_purchase_orders SET status = 'confirmed', updated_at = datetime('now') WHERE id = ? AND status = 'pending'").run(orderId);
      logAdminAudit(adminId, 'telegram_order_confirmed', 'telegram_order', orderId, { userId: order.user_id, premiumDays: plan.duration_days }, req.ip || '');
      return { status: 'confirmed', credited: 0 };
    })();
    const notification = createNotification(orderId ? Number((db.prepare('SELECT user_id FROM telegram_purchase_orders WHERE id = ?').get(orderId) as any).user_id) : 0,
      'payment', result.status === 'confirmed' ? 'Заказ подтверждён' : 'Заказ отклонён',
      result.credited ? 'На баланс зачислено ' + result.credited + ' NEX Stars.' : 'Статус заказа обновлён.', { orderId, ...result });
    sendToUser(Number((db.prepare('SELECT user_id FROM telegram_purchase_orders WHERE id = ?').get(orderId) as any).user_id), 'notification:new', notification);
    res.json({ success: true, ...result });
  } catch (err: any) {
    if (err.message === 'ORDER_NOT_FOUND') return res.status(404).json({ error: 'Order not found.' });
    if (err.message === 'ORDER_ALREADY_RESOLVED') return res.status(409).json({ error: 'This order was already resolved.' });
    if (err.message === 'PACKAGE_NOT_FOUND' || err.message === 'PLAN_NOT_FOUND') return res.status(409).json({ error: 'The selected store item no longer exists.' });
    return res.status(500).json({ error: 'Could not resolve Telegram order.' });
  }
});
