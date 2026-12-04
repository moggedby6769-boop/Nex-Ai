/**
 * PostgreSQL admin economy actions. Kept isolated until the full admin router
 * has parity coverage; never mounted by the live SQLite server yet.
 */
import { Router, type Request, type Response } from 'express';
import type { Pool } from 'pg';
import crypto from 'crypto';
import { createPostgresRequireSeniorAdmin } from '../postgres-security.ts';
import { withPostgresTransaction } from '../postgres.ts';

type AdminRequest = Request & { authUser?: any };

export function createPostgresAdminEconomyRouter(pool: Pool) {
  const router = Router();
  router.use(createPostgresRequireSeniorAdmin(pool));

  async function audit(client: any, adminId: number, action: string, targetType: string, targetId: string | number, details: unknown, ip: string) {
    await client.query(
      'INSERT INTO admin_audit_logs (admin_id,action,target_type,target_id,details_json,ip_address) VALUES ($1,$2,$3,$4,$5,$6)',
      [adminId, action, targetType, String(targetId), JSON.stringify(details ?? {}), ip || ''],
    );
  }

  router.get('/economy', async (_req: AdminRequest, res: Response) => {
    try {
      await pool.query("UPDATE marketplace_orders SET status='expired',updated_at=CURRENT_TIMESTAMP::text WHERE status='awaiting_payment' AND expires_at::timestamptz <= NOW()");
      const [packages, plans, payments, telegramOrders, ledger] = await Promise.all([
        pool.query('SELECT * FROM stars_packages ORDER BY stars_amount ASC'),
        pool.query('SELECT * FROM premium_plans ORDER BY duration_days ASC'),
        pool.query(`SELECT pt.*,u.username,u.full_name FROM payment_transactions pt JOIN users u ON u.id=pt.user_id ORDER BY pt.created_at DESC LIMIT 80`),
        pool.query(`SELECT o.*,u.username,u.full_name,u.phone FROM telegram_purchase_orders o JOIN users u ON u.id=o.user_id ORDER BY o.created_at DESC LIMIT 100`),
        pool.query(`SELECT sl.*,u.username,a.username AS actor_username FROM stars_ledger sl JOIN users u ON u.id=sl.user_id LEFT JOIN users a ON a.id=sl.actor_id ORDER BY sl.created_at DESC LIMIT 100`),
      ]);
      const parsedPlans = plans.rows.map(plan => {
        let benefits: unknown = [];
        try { benefits = JSON.parse(plan.benefits_json || '[]'); } catch { benefits = []; }
        return { ...plan, benefits };
      });
      return res.json({ packages: packages.rows, plans: parsedPlans, payments: payments.rows, telegramOrders: telegramOrders.rows, ledger: ledger.rows });
    } catch {
      return res.status(503).json({ error: 'Economy data is temporarily unavailable.' });
    }
  });

  router.get('/audit-logs', async (_req: AdminRequest, res: Response) => {
    try {
      const result = await pool.query(`
        SELECT l.*,u.username AS admin_username,u.full_name AS admin_name
        FROM admin_audit_logs l LEFT JOIN users u ON u.id=l.admin_id
        ORDER BY l.created_at DESC,l.id DESC LIMIT 150
      `);
      return res.json({ logs: result.rows });
    } catch {
      return res.status(503).json({ error: 'Audit logs are temporarily unavailable.' });
    }
  });

  router.patch('/economy/packages/:id', async (req: AdminRequest, res: Response) => {
    const id = Number(req.params.id);
    if (!Number.isSafeInteger(id) || id < 1) return res.status(400).json({ error: 'Invalid package ID.' });
    const body = req.body || {};
    const result = await pool.query(`
      UPDATE stars_packages SET
        price_uzs=COALESCE($1,price_uzs),
        stars_amount=COALESCE($2,stars_amount),
        bonus_stars=COALESCE($3,bonus_stars),
        is_enabled=COALESCE($4,is_enabled)
      WHERE id=$5 RETURNING id
    `, [
      typeof body.price_uzs === 'number' && Number.isFinite(body.price_uzs) ? Math.max(1,Math.floor(body.price_uzs)) : null,
      typeof body.stars_amount === 'number' && Number.isFinite(body.stars_amount) ? Math.max(1,Math.floor(body.stars_amount)) : null,
      typeof body.bonus_stars === 'number' && Number.isFinite(body.bonus_stars) ? Math.max(0,Math.floor(body.bonus_stars)) : null,
      typeof body.is_enabled === 'boolean' ? (body.is_enabled ? 1 : 0) : null,
      id,
    ]);
    if (!result.rows[0]) return res.status(404).json({ error: 'Stars package not found.' });
    await pool.query(
      'INSERT INTO admin_audit_logs (admin_id,action,target_type,target_id,details_json,ip_address) VALUES ($1,$2,$3,$4,$5,$6)',
      [req.authUser!.id,'stars_package_updated','stars_package',String(id),JSON.stringify(body),req.ip || ''],
    );
    return res.json({ success: true });
  });

  router.patch('/economy/plans/:id', async (req: AdminRequest, res: Response) => {
    const id = Number(req.params.id);
    if (!Number.isSafeInteger(id) || id < 1) return res.status(400).json({ error: 'Invalid plan ID.' });
    const body = req.body || {};
    const result = await pool.query(`
      UPDATE premium_plans SET
        name=COALESCE($1,name),
        price_uzs=COALESCE($2,price_uzs),
        price_stars=COALESCE($3,price_stars),
        duration_days=COALESCE($4,duration_days),
        is_enabled=COALESCE($5,is_enabled)
      WHERE id=$6 RETURNING id
    `, [
      typeof body.name === 'string' && body.name.trim() ? body.name.trim().slice(0,100) : null,
      typeof body.price_uzs === 'number' && Number.isFinite(body.price_uzs) ? Math.max(1,Math.floor(body.price_uzs)) : null,
      typeof body.price_stars === 'number' && Number.isFinite(body.price_stars) ? Math.max(0,Math.floor(body.price_stars)) : null,
      typeof body.duration_days === 'number' && Number.isFinite(body.duration_days) ? Math.max(1,Math.floor(body.duration_days)) : null,
      typeof body.is_enabled === 'boolean' ? (body.is_enabled ? 1 : 0) : null,
      id,
    ]);
    if (!result.rows[0]) return res.status(404).json({ error: 'Premium plan not found.' });
    await pool.query(
      'INSERT INTO admin_audit_logs (admin_id,action,target_type,target_id,details_json,ip_address) VALUES ($1,$2,$3,$4,$5,$6)',
      [req.authUser!.id,'premium_plan_updated','premium_plan',String(id),JSON.stringify(body),req.ip || ''],
    );
    return res.json({ success: true });
  });

  router.post('/economy/payments/:id/refund', async (req: AdminRequest, res: Response) => {
    const id = Number(req.params.id);
    if (!Number.isSafeInteger(id) || id < 1) return res.status(400).json({ error: 'Invalid transaction ID.' });
    try {
      const result = await withPostgresTransaction(pool, async client => {
        const found = await client.query('SELECT * FROM payment_transactions WHERE id=$1 FOR UPDATE',[id]);
        const tx = found.rows[0];
        if (!tx) return { kind: 'missing' as const };
        if (tx.status !== 'verified') return { kind: 'invalid' as const };
        await client.query("UPDATE payment_transactions SET status='refunded',updated_at=CURRENT_TIMESTAMP::text WHERE id=$1 AND status='verified'",[id]);
        await audit(client,Number(req.authUser!.id),'payment_refunded','payment',id,{userId:tx.user_id,amountUzs:tx.amount_uzs},req.ip || '');
        return { kind: 'refunded' as const };
      });
      if (result.kind === 'missing') return res.status(404).json({ error: 'Transaction not found.' });
      if (result.kind === 'invalid') return res.status(400).json({ error: 'Only verified transactions can be refunded.' });
      return res.json({ success: true });
    } catch {
      return res.status(503).json({ error: 'Could not refund transaction.' });
    }
  });

  router.post('/economy/telegram-orders/:id/resolve', async (req: AdminRequest, res: Response) => {
    const id = Number(req.params.id);
    const action = String(req.body?.action || '');
    if (!Number.isSafeInteger(id) || id < 1 || !['confirm','decline'].includes(action)) {
      return res.status(400).json({ error: 'Invalid order action.' });
    }
    try {
      const result = await withPostgresTransaction(pool, async client => {
        const found = await client.query('SELECT * FROM telegram_purchase_orders WHERE id=$1 FOR UPDATE',[id]);
        const order = found.rows[0];
        if (!order) return { kind: 'missing' as const };
        if (order.status !== 'pending') return { kind: 'resolved' as const };
        if (action === 'decline') {
          await client.query("UPDATE telegram_purchase_orders SET status='cancelled',updated_at=CURRENT_TIMESTAMP::text WHERE id=$1 AND status='pending'",[id]);
          await audit(client,Number(req.authUser!.id),'telegram_order_declined','telegram_order',id,{userId:order.user_id},req.ip || '');
          await client.query(
            'INSERT INTO notifications (user_id,type,title,body,data_json) VALUES ($1,$2,$3,$4,$5)',
            [order.user_id,'payment','Заказ отклонён','Статус заказа обновлён.',JSON.stringify({orderId:id,status:'cancelled',credited:0})],
          );
          return { kind: 'updated' as const,status:'cancelled',credited:0 };
        }
        if (order.item_type === 'stars_package') {
          const packResult = await client.query('SELECT stars_amount,bonus_stars FROM stars_packages WHERE id=$1',[order.item_id]);
          const pack = packResult.rows[0];
          if (!pack) return { kind: 'item_missing' as const };
          const amount = Number(pack.stars_amount) + Number(pack.bonus_stars || 0);
          await client.query('INSERT INTO stars_wallets (user_id,balance,total_earned,total_spent) VALUES ($1,0,0,0) ON CONFLICT (user_id) DO NOTHING',[order.user_id]);
          const walletResult = await client.query('SELECT balance FROM stars_wallets WHERE user_id=$1 FOR UPDATE',[order.user_id]);
          const after = Number(walletResult.rows[0].balance) + amount;
          await client.query('UPDATE stars_wallets SET balance=$1,total_earned=total_earned+$2,updated_at=CURRENT_TIMESTAMP::text WHERE user_id=$3',[after,amount,order.user_id]);
          await client.query(`INSERT INTO stars_ledger (user_id,amount,balance_after,tx_type,reference_id,idempotency_key,description,actor_id)
            VALUES ($1,$2,$3,'purchase',$4,$5,$6,$7)`,
            [order.user_id,amount,after,String(id),'telegram_order_'+id,'Verified Telegram order #'+id,req.authUser!.id],
          );
          await client.query("UPDATE telegram_purchase_orders SET status='confirmed',updated_at=CURRENT_TIMESTAMP::text WHERE id=$1 AND status='pending'",[id]);
          await audit(client,Number(req.authUser!.id),'telegram_order_confirmed','telegram_order',id,{userId:order.user_id,stars:amount},req.ip || '');
          await client.query(
            'INSERT INTO notifications (user_id,type,title,body,data_json) VALUES ($1,$2,$3,$4,$5)',
            [order.user_id,'payment','Заказ подтверждён','На баланс зачислено '+amount+' NEX Stars.',JSON.stringify({orderId:id,status:'confirmed',credited:amount})],
          );
          return { kind: 'updated' as const,status:'confirmed',credited:amount };
        }
        const planResult = await client.query('SELECT duration_days FROM premium_plans WHERE id=$1',[order.item_id]);
        const plan = planResult.rows[0];
        if (!plan) return { kind: 'item_missing' as const };
        await client.query(`
          UPDATE users SET is_premium=1,
            premium_expires_at=CASE WHEN premium_expires_at IS NOT NULL AND premium_expires_at::timestamptz>NOW()
              THEN (premium_expires_at::timestamptz + ($1::bigint * INTERVAL '1 day'))::text
              ELSE (NOW() + ($1::bigint * INTERVAL '1 day'))::text END,
            updated_at=CURRENT_TIMESTAMP::text
          WHERE id=$2
        `,[plan.duration_days,order.user_id]);
        await client.query("UPDATE telegram_purchase_orders SET status='confirmed',updated_at=CURRENT_TIMESTAMP::text WHERE id=$1 AND status='pending'",[id]);
        await audit(client,Number(req.authUser!.id),'telegram_order_confirmed','telegram_order',id,{userId:order.user_id,premiumDays:plan.duration_days},req.ip || '');
        await client.query(
          'INSERT INTO notifications (user_id,type,title,body,data_json) VALUES ($1,$2,$3,$4,$5)',
          [order.user_id,'payment','Заказ подтверждён','Статус заказа обновлён.',JSON.stringify({orderId:id,status:'confirmed',credited:0})],
        );
        return { kind: 'updated' as const,status:'confirmed',credited:0 };
      });
      if (result.kind === 'missing') return res.status(404).json({ error: 'Order not found.' });
      if (result.kind === 'resolved') return res.status(409).json({ error: 'This order was already resolved.' });
      if (result.kind === 'item_missing') return res.status(409).json({ error: 'The selected store item no longer exists.' });
      if (result.kind === 'updated') return res.json({ success: true,status:result.status,credited:result.credited });
    } catch {
      return res.status(503).json({ error: 'Could not resolve Telegram order.' });
    }
  });

  router.get('/marketplace/orders', async (_req: AdminRequest, res: Response) => {
    try {
      await pool.query("UPDATE marketplace_orders SET status='expired',updated_at=CURRENT_TIMESTAMP::text WHERE status='awaiting_payment' AND expires_at::timestamptz <= NOW()");
      const result = await pool.query(`
        SELECT o.*,u.username,u.full_name,u.phone
        FROM marketplace_orders o JOIN users u ON u.id=o.user_id
        ORDER BY CASE o.status WHEN 'awaiting_verification' THEN 0 WHEN 'payment_confirmed' THEN 1 ELSE 2 END,
          o.created_at DESC LIMIT 200
      `);
      return res.json({ orders: result.rows });
    } catch {
      return res.status(503).json({ error: 'Заказы Marketplace временно недоступны.' });
    }
  });

  router.patch('/marketplace/orders/:id', async (req: AdminRequest, res: Response) => {
    const orderId = Number(req.params.id);
    const action = String(req.body?.action || '');
    const adminNote = String(req.body?.adminNote || '').trim().slice(0, 500);
    if (!Number.isSafeInteger(orderId) || orderId < 1 || !['confirm','complete','reject'].includes(action)) {
      return res.status(400).json({ error: 'Некорректное действие с заказом.' });
    }
    try {
      const result = await withPostgresTransaction(pool, async client => {
        const found = await client.query('SELECT * FROM marketplace_orders WHERE id=$1 FOR UPDATE', [orderId]);
        const order = found.rows[0];
        if (!order) return { kind: 'missing' as const };
        let status = '';
        if (action === 'confirm' && order.status === 'awaiting_verification') status = 'payment_confirmed';
        else if (action === 'complete' && order.status === 'payment_confirmed') status = 'completed';
        else if (action === 'reject' && ['awaiting_payment','awaiting_verification','payment_confirmed'].includes(order.status)) status = 'rejected';
        else return { kind: 'conflict' as const };
        const updated = await client.query(
          'UPDATE marketplace_orders SET status=$1,admin_note=$2,updated_at=CURRENT_TIMESTAMP::text WHERE id=$3 AND status=$4 RETURNING *',
          [status,adminNote,orderId,order.status],
        );
        if (!updated.rows[0]) return { kind: 'conflict' as const };
        await audit(client, Number(req.authUser!.id), 'marketplace_order_' + action, 'marketplace_order', orderId,
          { from: order.status, to: status }, req.ip || '');
        const title = status === 'completed' ? 'Заказ выполнен' : status === 'rejected' ? 'Заказ отклонён' : 'Оплата подтверждена';
        const body = status === 'completed'
          ? `Заказ #${orderId} выполнен.`
          : status === 'rejected'
            ? `Заказ #${orderId} отклонён.${adminNote ? ' Причина: ' + adminNote : ''}`
            : `Оплата по заказу #${orderId} подтверждена. Заказ ожидает выполнения.`;
        await client.query(
          'INSERT INTO notifications (user_id,type,title,body,data_json) VALUES ($1,$2,$3,$4,$5)',
          [order.user_id,'marketplace_order_update',title,body,JSON.stringify({orderId,status,emailSent:false})],
        );
        return { kind: 'updated' as const, status };
      });
      if (result.kind === 'missing') return res.status(404).json({ error: 'Заказ не найден.' });
      if (result.kind === 'conflict') return res.status(409).json({ error: 'Нельзя выполнить это действие для текущего статуса заказа.' });
      return res.json({ success: true, status: result.status, emailSent: false });
    } catch {
      return res.status(503).json({ error: 'Не удалось обновить заказ.' });
    }
  });

  router.post('/users/:id/stars', async (req: AdminRequest, res: Response) => {
    const targetId = Number(req.params.id);
    const delta = Number(req.body?.amount);
    const reason = String(req.body?.reason || '').trim().slice(0, 200);
    if (!Number.isSafeInteger(targetId) || targetId < 1) return res.status(400).json({ error: 'Invalid user ID.' });
    if (!Number.isSafeInteger(delta) || delta === 0 || Math.abs(delta) > 1_000_000) return res.status(400).json({ error: 'Amount must be a non-zero integer.' });
    if (!reason) return res.status(400).json({ error: 'Audit reason is required for Stars adjustments.' });
    try {
      const result = await withPostgresTransaction(pool, async client => {
        const target = await client.query('SELECT id FROM users WHERE id=$1', [targetId]);
        if (!target.rows[0]) return { kind: 'missing' as const };
        await client.query('INSERT INTO stars_wallets (user_id,balance,total_earned,total_spent) VALUES ($1,0,0,0) ON CONFLICT (user_id) DO NOTHING', [targetId]);
        const walletResult = await client.query('SELECT balance FROM stars_wallets WHERE user_id=$1 FOR UPDATE', [targetId]);
        const before = Number(walletResult.rows[0].balance);
        const after = before + delta;
        if (after < 0) return { kind: 'negative' as const };
        await client.query(
          'UPDATE stars_wallets SET balance=$1,total_earned=total_earned+$2,updated_at=CURRENT_TIMESTAMP::text WHERE user_id=$3',
          [after,Math.max(0,delta),targetId],
        );
        const txType = delta > 0 ? 'admin_grant' : 'admin_revoke';
        await client.query(`INSERT INTO stars_ledger (user_id,amount,balance_after,tx_type,reference_id,idempotency_key,description,actor_id)
          VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
          [targetId,delta,after,txType,`admin:${req.authUser!.id}`,`adm_${crypto.randomUUID()}`,reason,req.authUser!.id],
        );
        await audit(client, Number(req.authUser!.id), txType, 'user', targetId, {delta,balanceAfter:after,reason}, req.ip || '');
        await client.query(
          'INSERT INTO notifications (user_id,type,title,body,data_json) VALUES ($1,\'stars\',$2,$3,$4)',
          [targetId,delta > 0 ? 'Stars Granted' : 'Stars Adjusted',`${delta > 0 ? '+' : ''}${delta} NEX Stars (${reason})`,JSON.stringify({delta,balance:after})],
        );
        return { kind: 'updated' as const, balance: after };
      });
      if (result.kind === 'missing') return res.status(404).json({ error: 'Target user not found.' });
      if (result.kind === 'negative') return res.status(400).json({ error: 'Cannot revoke more Stars than user currently holds.' });
      return res.json({ success: true, balance: result.balance });
    } catch {
      return res.status(503).json({ error: 'Stars adjustment failed.' });
    }
  });

  router.post('/users/:id/premium', async (req: AdminRequest, res: Response) => {
    const targetId = Number(req.params.id);
    const grant = Boolean(req.body?.grant);
    const days = Math.max(1, Math.min(Number(req.body?.days) || 30, 3650));
    if (!Number.isSafeInteger(targetId) || targetId < 1) return res.status(400).json({ error: 'Invalid user ID.' });
    try {
      const result = await withPostgresTransaction(pool, async client => {
        const target = await client.query('SELECT id FROM users WHERE id=$1 FOR UPDATE', [targetId]);
        if (!target.rows[0]) return false;
        if (grant) {
          await client.query(
            "UPDATE users SET is_premium=1,premium_expires_at=(NOW() + ($1::bigint * INTERVAL '1 day'))::text,updated_at=CURRENT_TIMESTAMP::text WHERE id=$2",
            [days,targetId],
          );
          await client.query(
            'INSERT INTO notifications (user_id,type,title,body,data_json) VALUES ($1,\'premium\',$2,$3,$4)',
            [targetId,'NEX Premium Granted',`An administrator granted you ${days} days of NEX Premium.`,'{}'],
          );
          await audit(client, Number(req.authUser!.id), 'premium_granted', 'user', targetId, {days}, req.ip || '');
        } else {
          await client.query("UPDATE users SET is_premium=0,premium_expires_at=NULL,updated_at=CURRENT_TIMESTAMP::text WHERE id=$1", [targetId]);
          await audit(client, Number(req.authUser!.id), 'premium_revoked', 'user', targetId, {}, req.ip || '');
        }
        return true;
      });
      if (!result) return res.status(404).json({ error: 'Target user not found.' });
      return res.json({ success: true });
    } catch {
      return res.status(503).json({ error: 'Premium update failed.' });
    }
  });

  return router;
}
