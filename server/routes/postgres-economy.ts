/**
 * Isolated PostgreSQL implementation of NEX's manual-payment marketplace.
 * Not mounted by server.ts until the full economy parity review is complete.
 */
import { Router, type Request, type Response } from 'express';
import type { Pool } from 'pg';
import crypto from 'crypto';
import { createPostgresRequireAuth } from '../postgres-security.ts';
import { withPostgresTransaction } from '../postgres.ts';

type AuthReq = Request & { authUser?: any };

function pricing() {
  const number = (key: string) => Math.max(0, Math.floor(Number(process.env[key] || 0)));
  return {
    starsPer100Uzs: number('NEX_MARKETPLACE_STARS_PER_100_UZS'),
    premium3MonthsUzs: number('NEX_MARKETPLACE_PREMIUM_3_MONTH_UZS'),
    premium6MonthsUzs: number('NEX_MARKETPLACE_PREMIUM_6_MONTH_UZS'),
    premium12MonthsUzs: number('NEX_MARKETPLACE_PREMIUM_12_MONTH_UZS'),
    steamUsdRateUzs: number('NEX_MARKETPLACE_STEAM_USD_RATE_UZS'),
  };
}

function enabled() {
  const p = pricing();
  return process.env.NEX_MARKETPLACE_BETA_ENABLED === 'true'
    && Boolean((process.env.NEX_MARKETPLACE_CARD_NUMBER || '').replace(/\D/g, ''))
    && Boolean((process.env.NEX_MARKETPLACE_CARD_HOLDER || '').trim())
    && Boolean(p.starsPer100Uzs || p.premium3MonthsUzs || p.premium6MonthsUzs || p.premium12MonthsUzs || p.steamUsdRateUzs);
}

async function notifyAdmins(pool: Pool, order: any, buyer: any) {
  const detail = `#${order.id} · ${order.service} · @${buyer?.username || 'user'} · ${Number(order.amount_uzs).toLocaleString('en-US')} UZS · ${order.status}`;
  await pool.query(`
    INSERT INTO notifications (user_id,type,title,body,data_json)
    SELECT id,'marketplace_order','Новый заказ Marketplace',$1,$2
    FROM users WHERE role IN ('admin','super_admin') AND status = 'approved'
  `, [detail, JSON.stringify({ orderId: order.id })]);
}

export function createPostgresEconomyRouter(pool: Pool) {
  const router = Router();
  router.use(createPostgresRequireAuth(pool));

  router.get('/marketplace/config', (_req: AuthReq, res: Response) => {
    const configured = enabled();
    res.json({
      enabled: configured,
      configured,
      payment: configured ? {
        cardNumber: String(process.env.NEX_MARKETPLACE_CARD_NUMBER || '').replace(/\s/g, ''),
        cardHolder: String(process.env.NEX_MARKETPLACE_CARD_HOLDER || ''),
        windowMinutes: Math.min(60, Math.max(5, Number(process.env.NEX_MARKETPLACE_PAYMENT_WINDOW_MINUTES || 20))),
      } : null,
      pricing: pricing(),
    });
  });

  router.get('/marketplace/orders/mine', async (req: AuthReq, res: Response) => {
    try {
      const userId = Number(req.authUser!.id);
      await pool.query(`UPDATE marketplace_orders SET status='expired',updated_at=CURRENT_TIMESTAMP::text
        WHERE user_id=$1 AND status='awaiting_payment' AND expires_at::timestamptz <= NOW()`, [userId]);
      const result = await pool.query(`SELECT id,service,quantity,months,steam_amount_usd,telegram_username,steam_login,
        email,amount_uzs,status,expires_at,admin_note,created_at,updated_at
        FROM marketplace_orders WHERE user_id=$1 ORDER BY id DESC LIMIT 30`, [userId]);
      return res.json({ orders: result.rows });
    } catch {
      return res.status(503).json({ error: 'Заказы временно недоступны.' });
    }
  });

  router.post('/marketplace/orders', async (req: AuthReq, res: Response) => {
    if (!enabled()) return res.status(503).json({ error: 'Marketplace Beta пока не настроен администратором.' });
    const body = req.body || {};
    const service = String(body.service || '');
    const telegramUsername = String(body.telegramUsername || '').trim();
    const steamLogin = String(body.steamLogin || '').trim();
    const email = String(body.email || '').trim().toLowerCase();
    const idempotencyKey = String(body.idempotencyKey || crypto.randomUUID()).slice(0,128);
    if (!['telegram_stars','telegram_premium','steam_topup'].includes(service)) return res.status(400).json({ error: 'Выбери услугу из списка.' });
    if (!/^@[A-Za-z0-9_]{5,32}$/.test(telegramUsername)) return res.status(400).json({ error: 'Укажи корректный Telegram username в формате @username.' });
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return res.status(400).json({ error: 'Укажи корректный email.' });
    if (service === 'steam_topup' && !/^[A-Za-z0-9_.-]{2,64}$/.test(steamLogin)) return res.status(400).json({ error: 'Укажи корректный Steam login.' });

    const p = pricing();
    let quantity = 0, months = 0, steamAmountUsd = 0, amountUzs = 0;
    if (service === 'telegram_stars') {
      quantity = Number(body.quantity);
      if (!Number.isInteger(quantity) || quantity < 50 || quantity > 10000 || quantity % 50 !== 0) return res.status(400).json({ error: 'Количество Stars должно быть от 50 до 10 000 и кратно 50.' });
      if (!p.starsPer100Uzs) return res.status(503).json({ error: 'Цена Telegram Stars ещё не настроена.' });
      amountUzs = Math.ceil(quantity / 100 * p.starsPer100Uzs);
    } else if (service === 'telegram_premium') {
      months = Number(body.months);
      const prices: Record<number,number> = {3:p.premium3MonthsUzs,6:p.premium6MonthsUzs,12:p.premium12MonthsUzs};
      if (![3,6,12].includes(months)) return res.status(400).json({ error: 'Выбери Premium на 3, 6 или 12 месяцев.' });
      amountUzs = prices[months];
      if (!amountUzs) return res.status(503).json({ error: 'Цена Telegram Premium ещё не настроена.' });
    } else {
      steamAmountUsd = Number(body.steamAmountUsd);
      if (!Number.isInteger(steamAmountUsd) || steamAmountUsd < 5 || steamAmountUsd > 500) return res.status(400).json({ error: 'Сумма Steam должна быть от 5 до 500 USD.' });
      if (!p.steamUsdRateUzs) return res.status(503).json({ error: 'Курс Steam ещё не настроен.' });
      amountUzs = Math.ceil(steamAmountUsd * p.steamUsdRateUzs);
    }
    if (!Number.isSafeInteger(amountUzs) || amountUzs < 1000) return res.status(400).json({ error: 'Некорректная сумма заказа.' });

    try {
      const userId = Number(req.authUser!.id);
      const result = await withPostgresTransaction(pool, async client => {
        const existing = await client.query('SELECT * FROM marketplace_orders WHERE user_id=$1 AND idempotency_key=$2', [userId,idempotencyKey]);
        if (existing.rows[0]) return existing.rows[0];
        const recent = await client.query(`SELECT COUNT(*)::int AS count FROM marketplace_orders
          WHERE user_id=$1 AND created_at::timestamptz >= NOW() - INTERVAL '10 minutes'`, [userId]);
        if (Number(recent.rows[0]?.count || 0) >= 5) throw Object.assign(new Error('RATE_LIMIT'), { code:'RATE_LIMIT' });
        const windowMinutes = Math.min(60,Math.max(5,Number(process.env.NEX_MARKETPLACE_PAYMENT_WINDOW_MINUTES || 20)));
        const inserted = await client.query(`INSERT INTO marketplace_orders
          (user_id,service,quantity,months,steam_amount_usd,telegram_username,steam_login,email,amount_uzs,expires_at,idempotency_key)
          VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,(NOW() + ($10::text || ' minutes')::interval)::text,$11)
          RETURNING *`, [userId,service,quantity,months,steamAmountUsd,telegramUsername,steamLogin,email,amountUzs,windowMinutes,idempotencyKey]);
        const order = inserted.rows[0];
        const detail = `#${order.id} · ${order.service} · @${req.authUser?.username || 'user'} · ${Number(order.amount_uzs).toLocaleString('en-US')} UZS · ${order.status}`;
        await client.query(`INSERT INTO notifications (user_id,type,title,body,data_json)
          SELECT id,'marketplace_order','Новый заказ Marketplace',$1,$2
          FROM users WHERE role IN ('admin','super_admin') AND status='approved'`,
          [detail,JSON.stringify({orderId:Number(order.id)})]);
        return order;
      });
      return res.status(201).json({
        success:true,
        order:{id:Number(result.id),service:result.service,quantity:Number(result.quantity),months:Number(result.months),steamAmountUsd:Number(result.steam_amount_usd),amountUzs:Number(result.amount_uzs),status:result.status,expiresAt:result.expires_at},
        payment:{cardNumber:String(process.env.NEX_MARKETPLACE_CARD_NUMBER || '').replace(/\s/g,''),cardHolder:String(process.env.NEX_MARKETPLACE_CARD_HOLDER || ''),expiresAt:result.expires_at},
      });
    } catch (error:any) {
      if (error?.code === 'RATE_LIMIT') return res.status(429).json({ error:'Слишком много заказов. Подожди 10 минут и попробуй снова.' });
      return res.status(503).json({ error:'Не удалось создать заказ. Попробуй позже.' });
    }
  });

  router.post('/marketplace/orders/:id/paid', async (req: AuthReq, res: Response) => {
    const id = Number(req.params.id);
    if (!Number.isSafeInteger(id) || id < 1) return res.status(400).json({ error:'Некорректный номер заказа.' });
    try {
      const result = await withPostgresTransaction(pool, async client => {
        const found = await client.query('SELECT * FROM marketplace_orders WHERE id=$1 AND user_id=$2 FOR UPDATE', [id,Number(req.authUser!.id)]);
        const order = found.rows[0];
        if (!order) return { kind:'missing' };
        if (order.status !== 'awaiting_payment') return { kind:'closed' };
        if (new Date(order.expires_at).getTime() <= Date.now()) {
          await client.query("UPDATE marketplace_orders SET status='expired',updated_at=CURRENT_TIMESTAMP::text WHERE id=$1",[id]);
          return { kind:'expired' };
        }
        const updated = await client.query("UPDATE marketplace_orders SET status='awaiting_verification',updated_at=CURRENT_TIMESTAMP::text WHERE id=$1 RETURNING *",[id]);
        const detail = `#${id} · ${order.service} · @${req.authUser?.username || 'user'} · ${Number(order.amount_uzs).toLocaleString('en-US')} UZS · awaiting_verification`;
        await client.query(`INSERT INTO notifications (user_id,type,title,body,data_json)
          SELECT uid,'marketplace_order','Пользователь отметил оплату',$1,$2
          FROM (SELECT id AS uid FROM users WHERE role IN ('admin','super_admin') AND status='approved') a`,
          [detail,JSON.stringify({orderId:id})]);
        return {kind:'updated',order:updated.rows[0]};
      });
      if (result.kind==='missing') return res.status(404).json({error:'Заказ не найден.'});
      if (result.kind==='closed') return res.status(409).json({error:'Этот заказ уже отправлен или закрыт.'});
      if (result.kind==='expired') return res.status(410).json({error:'Время оплаты истекло. Создай новый заказ.'});
      return res.json({success:true,status:'awaiting_verification'});
    } catch {
      return res.status(503).json({error:'Не удалось обновить заказ.'});
    }
  });

  router.get('/wallet/transactions', async (req: AuthReq, res: Response) => {
    try {
      const userId = Number(req.authUser!.id);
      const [wallet, ledger] = await Promise.all([
        pool.query('SELECT balance,total_earned,total_spent FROM stars_wallets WHERE user_id=$1',[userId]),
        pool.query('SELECT id,amount,balance_after,tx_type,reference_id,description,created_at FROM stars_ledger WHERE user_id=$1 ORDER BY id DESC LIMIT 100',[userId]),
      ]);
      return res.json({wallet:wallet.rows[0] || {balance:0,total_earned:0,total_spent:0},transactions:ledger.rows});
    } catch {
      return res.status(503).json({error:'История кошелька временно недоступна.'});
    }
  });

  return router;
}
