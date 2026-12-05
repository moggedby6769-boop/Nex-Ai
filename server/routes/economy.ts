import { Router } from 'express';
import crypto from 'crypto';
import { db, generateGiftSerial, getPlatformSettings } from '../db.ts';
import { requireAuth, createNotification, type AuthenticatedRequest } from '../security.ts';
import { sendToChatMembers, sendToUser } from '../realtime.ts';

export const economyRouter = Router();

function getPaymentProviderStatus() {
  const clickConfigured = Boolean(process.env.CLICK_MERCHANT_ID && process.env.CLICK_SERVICE_ID && process.env.CLICK_SECRET_KEY);
  const paymeConfigured = Boolean(process.env.PAYME_MERCHANT_ID && process.env.PAYME_SECRET_KEY);
  const paynetConfigured = Boolean(process.env.PAYNET_MERCHANT_ID && process.env.PAYNET_SECRET_KEY);

  return {
    click: {
      configured: clickConfigured,
      missingCredentials: clickConfigured ? [] : ['CLICK_MERCHANT_ID', 'CLICK_SERVICE_ID', 'CLICK_SECRET_KEY'],
      requirementNote: 'Requires registered merchant contract and service approval from Click Uzbekistan.',
    },
    payme: {
      configured: paymeConfigured,
      missingCredentials: paymeConfigured ? [] : ['PAYME_MERCHANT_ID', 'PAYME_SECRET_KEY'],
      requirementNote: 'Requires active Payme Business merchant ID and Subscribe/Merchant API approval.',
    },
    paynet: {
      configured: paynetConfigured,
      missingCredentials: paynetConfigured ? [] : ['PAYNET_MERCHANT_ID', 'PAYNET_SECRET_KEY'],
      requirementNote: 'Requires active Paynet merchant onboarding and callback secret.',
    },
  };
}

economyRouter.post('/payments/webhook/:provider', (req, res) => {
  const provider = String(req.params.provider || '').toLowerCase();
  if (!['click', 'payme', 'paynet'].includes(provider)) {
    return res.status(400).json({ error: 'Unknown payment provider.' });
  }

  const secretMap: Record<string, string | undefined> = {
    click: process.env.CLICK_SECRET_KEY,
    payme: process.env.PAYME_SECRET_KEY,
    paynet: process.env.PAYNET_SECRET_KEY,
  };
  const secret = (secretMap[provider] || '').trim();
  if (!secret) {
    return res.status(503).json({
      error: `${provider.toUpperCase()} merchant secret is not configured on the server.`,
    });
  }

  const signature = String(req.headers['x-nex-signature'] || req.body?.sign_string || '');
  const payloadStr = JSON.stringify({
    txId: req.body?.transactionId,
    providerTxId: req.body?.providerTxId,
    status: req.body?.status,
  });
  const expectedSig = crypto.createHmac('sha256', secret).update(payloadStr).digest('hex');

  if (!signature || signature.length !== expectedSig.length || !crypto.timingSafeEqual(Buffer.from(signature), Buffer.from(expectedSig))) {
    return res.status(401).json({ error: 'Invalid payment webhook signature.' });
  }

  const txId = Number(req.body?.transactionId);
  const providerTxId = String(req.body?.providerTxId || '').trim();
  const paymentStatus = String(req.body?.status || '');

  const tx = db.prepare(`SELECT * FROM payment_transactions WHERE id = ? AND provider = ?`).get(txId, provider) as any;
  if (!tx) return res.status(404).json({ error: 'Payment transaction not found.' });
  if (tx.status === 'verified') return res.json({ success: true, idempotent: true });

  if (paymentStatus !== 'verified') {
    db.prepare(`UPDATE payment_transactions SET status = 'failed', provider_tx_id = ?, error_message = ?, updated_at = datetime('now') WHERE id = ?`).run(
      providerTxId,
      String(req.body?.error || 'Provider declined payment'),
      tx.id
    );
    return res.json({ success: true, status: 'failed' });
  }

  db.transaction(() => {
    db.prepare(`UPDATE payment_transactions SET status = 'verified', provider_tx_id = ?, updated_at = datetime('now') WHERE id = ?`).run(
      providerTxId,
      tx.id
    );

    if (tx.item_type === 'stars_package') {
      const pkg = db.prepare(`SELECT * FROM stars_packages WHERE id = ?`).get(tx.item_id) as any;
      if (pkg) {
        const totalStars = pkg.stars_amount + (pkg.bonus_stars || 0);
        const wallet = db.prepare(`SELECT balance FROM stars_wallets WHERE user_id = ?`).get(tx.user_id) as { balance: number };
        const nextBalance = (wallet?.balance || 0) + totalStars;
        db.prepare(`UPDATE stars_wallets SET balance = ?, total_earned = total_earned + ?, updated_at = datetime('now') WHERE user_id = ?`).run(
          nextBalance,
          totalStars,
          tx.user_id
        );
        db.prepare(
          `INSERT INTO stars_ledger (user_id, amount, balance_after, tx_type, reference_id, idempotency_key, description, actor_id)
           VALUES (?, ?, ?, 'purchase', ?, ?, ?, ?)`
        ).run(tx.user_id, totalStars, nextBalance, `pay:${tx.id}`, `pay_stars:${tx.id}`, `Purchased ${pkg.name} via ${provider.toUpperCase()}`, tx.user_id);
      }
    } else if (tx.item_type === 'premium_plan') {
      const plan = db.prepare(`SELECT * FROM premium_plans WHERE id = ?`).get(tx.item_id) as any;
      if (plan) {
        db.prepare(
          `UPDATE users SET is_premium = 1, premium_plan_id = ?,
           premium_expires_at = datetime(COALESCE(CASE WHEN datetime(premium_expires_at) > datetime('now') THEN premium_expires_at ELSE 'now' END, 'now'), '+' || ? || ' days'),
           updated_at = datetime('now') WHERE id = ?`
        ).run(plan.id, plan.duration_days, tx.user_id);
      }
    }
  })();

  const notif = createNotification(
    tx.user_id,
    'payment',
    'Payment Confirmed',
    `Your ${provider.toUpperCase()} payment (#${tx.id}) has been verified.`,
    { transactionId: tx.id }
  );
  sendToUser(tx.user_id, 'notification:new', notif);

  res.json({ success: true, status: 'verified' });
});

economyRouter.use(requireAuth);

economyRouter.post('/telegram-orders', (req: AuthenticatedRequest, res) => {
  const userId = req.authUser!.id;
  const itemType = String(req.body?.itemType || '');
  const itemId = Number(req.body?.itemId);
  const key = String(req.body?.idempotencyKey || crypto.randomUUID()).slice(0, 128);
  const reason = String(req.body?.reason || '').trim().slice(0, 500);
  if (!['stars_package', 'premium_plan'].includes(itemType) || !Number.isInteger(itemId) || !key) {
    return res.status(400).json({ error: 'Invalid purchase request.' });
  }
  const item = itemType === 'stars_package'
    ? db.prepare('SELECT id, name, price_uzs, stars_amount, bonus_stars FROM stars_packages WHERE id = ? AND is_enabled = 1').get(itemId) as any
    : db.prepare('SELECT id, name, price_uzs, duration_days FROM premium_plans WHERE id = ? AND is_enabled = 1').get(itemId) as any;
  if (!item) return res.status(404).json({ error: 'Selected package or plan not found.' });

  let order = db.prepare('SELECT * FROM telegram_purchase_orders WHERE user_id = ? AND idempotency_key = ?').get(userId, key) as any;
  if (!order) {
    const info = db.prepare(`INSERT INTO telegram_purchase_orders
      (user_id, item_type, item_id, item_name, amount_uzs, reason, idempotency_key)
      VALUES (?, ?, ?, ?, ?, ?, ?)`).run(userId, itemType, itemId, item.name, item.price_uzs, reason, key);
    order = db.prepare('SELECT * FROM telegram_purchase_orders WHERE id = ?').get(Number(info.lastInsertRowid));
    const buyer = req.authUser!;
    const admins = db.prepare(`SELECT id FROM users WHERE role IN ('admin', 'super_admin', 'moderator') AND status = 'approved'`).all() as { id: number }[];
    const description = itemType === 'stars_package'
      ? `${item.stars_amount} NEX Stars${item.bonus_stars ? ` + ${item.bonus_stars} bonus` : ''}`
      : `NEX Premium: ${item.duration_days} days`;
    for (const admin of admins) {
      const notification = createNotification(admin.id, 'telegram_purchase_order', 'Новая заявка на покупку', `#${order.id} · @${buyer.username} · ${description} · ${Number(item.price_uzs).toLocaleString('en-US')} UZS · Причина: ${reason || 'не указана'}`, { orderId: order.id, userId, itemType, itemId });
      sendToUser(admin.id, 'notification:new', notification);
    }
  }
  const description = itemType === 'stars_package'
    ? `${item.stars_amount} NEX Stars${item.bonus_stars ? ` + ${item.bonus_stars} bonus` : ''}`
    : `NEX Premium ${item.duration_days} days`;
  const message = `Здравствуйте! Хочу оформить заказ в NEX: ${description}. Сумма: ${Number(item.price_uzs).toLocaleString('en-US')} UZS. Заказ #${order.id}. Пользователь: @${req.authUser!.username} (ID: ${userId}).`;
  res.status(201).json({ success: true, orderId: order.id, status: order.status, telegramUrl: `https://t.me/SkinPorts?text=${encodeURIComponent(message)}` });
});

function marketplacePricing() {
  const number = (key: string) => Math.max(0, Math.floor(Number(process.env[key] || 0)));
  return {
    starsPer100Uzs: number('NEX_MARKETPLACE_STARS_PER_100_UZS'),
    premium3MonthsUzs: number('NEX_MARKETPLACE_PREMIUM_3_MONTH_UZS'),
    premium6MonthsUzs: number('NEX_MARKETPLACE_PREMIUM_6_MONTH_UZS'),
    premium12MonthsUzs: number('NEX_MARKETPLACE_PREMIUM_12_MONTH_UZS'),
    steamUsdRateUzs: number('NEX_MARKETPLACE_STEAM_USD_RATE_UZS'),
  };
}

function marketplaceEnabled() {
  const p = marketplacePricing();
  return process.env.NEX_MARKETPLACE_BETA_ENABLED === 'true'
    && Boolean((process.env.NEX_MARKETPLACE_CARD_NUMBER || '').replace(/\D/g, ''))
    && Boolean((process.env.NEX_MARKETPLACE_CARD_HOLDER || '').trim())
    && Boolean(p.starsPer100Uzs || p.premium3MonthsUzs || p.premium6MonthsUzs || p.premium12MonthsUzs || p.steamUsdRateUzs);
}

async function notifyMarketplaceAdmins(order: any, buyer: AuthenticatedRequest['authUser']) {
  const admins = db.prepare("SELECT id FROM users WHERE role IN ('admin', 'super_admin') AND status = 'approved'").all() as { id: number }[];
  const detail = `#${order.id} · ${order.service} · @${buyer?.username || 'user'} · ${Number(order.amount_uzs).toLocaleString('en-US')} UZS · ${order.status}`;
  for (const admin of admins) {
    const notification = createNotification(admin.id, 'marketplace_order', 'Новый заказ Marketplace', detail, { orderId: order.id });
    sendToUser(admin.id, 'notification:new', notification);
  }
  const token = (process.env.NEX_TELEGRAM_BOT_TOKEN || '').trim();
  const chatId = (process.env.NEX_TELEGRAM_ADMIN_CHAT_ID || '').trim();
  if (token && chatId) {
    try {
      await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ chat_id: chatId, text: detail }),
      });
    } catch (error) {
      console.warn('[marketplace] Telegram admin notification failed:', error);
    }
  }
}

economyRouter.get('/marketplace/config', (req: AuthenticatedRequest, res) => {
  const pricing = marketplacePricing();
  const enabled = marketplaceEnabled();
  res.json({
    enabled,
    configured: enabled,
    payment: enabled ? {
      cardNumber: String(process.env.NEX_MARKETPLACE_CARD_NUMBER || '').replace(/\s/g, ''),
      cardHolder: String(process.env.NEX_MARKETPLACE_CARD_HOLDER || ''),
      windowMinutes: Math.min(60, Math.max(5, Number(process.env.NEX_MARKETPLACE_PAYMENT_WINDOW_MINUTES || 20))),
    } : null,
    pricing,
  });
});

economyRouter.get('/marketplace/orders/mine', (req: AuthenticatedRequest, res) => {
  db.prepare("UPDATE marketplace_orders SET status = 'expired', updated_at = datetime('now') WHERE user_id = ? AND status = 'awaiting_payment' AND datetime(expires_at) <= datetime('now')").run(req.authUser!.id);
  const orders = db.prepare(`SELECT id, service, quantity, months, steam_amount_usd, telegram_username, steam_login,
    email, amount_uzs, status, expires_at, admin_note, created_at, updated_at
    FROM marketplace_orders WHERE user_id = ? ORDER BY id DESC LIMIT 30`).all(req.authUser!.id);
  res.json({ orders });
});

economyRouter.post('/marketplace/orders', async (req: AuthenticatedRequest, res) => {
  if (!marketplaceEnabled()) return res.status(503).json({ error: 'Marketplace Beta пока не настроен администратором.' });
  const body = req.body || {};
  const service = String(body.service || '');
  const telegramUsername = String(body.telegramUsername || '').trim();
  const steamLogin = String(body.steamLogin || '').trim();
  const email = String(body.email || '').trim().toLowerCase();
  const idempotencyKey = String(body.idempotencyKey || crypto.randomUUID()).slice(0, 128);
  const usernameOk = /^@[A-Za-z0-9_]{5,32}$/.test(telegramUsername);
  const emailOk = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
  if (!['telegram_stars', 'telegram_premium', 'steam_topup'].includes(service)) return res.status(400).json({ error: 'Выбери услугу из списка.' });
  if (!usernameOk) return res.status(400).json({ error: 'Укажи корректный Telegram username в формате @username.' });
  if (!emailOk) return res.status(400).json({ error: 'Укажи корректный email.' });
  if (service === 'steam_topup' && !/^[A-Za-z0-9_.-]{2,64}$/.test(steamLogin)) return res.status(400).json({ error: 'Укажи корректный Steam login.' });

  const pricing = marketplacePricing();
  let quantity = 0;
  let months = 0;
  let steamAmountUsd = 0;
  let amountUzs = 0;
  if (service === 'telegram_stars') {
    quantity = Number(body.quantity);
    if (!Number.isInteger(quantity) || quantity < 50 || quantity > 10000 || quantity % 50 !== 0) return res.status(400).json({ error: 'Количество Stars должно быть от 50 до 10 000 и кратно 50.' });
    if (!pricing.starsPer100Uzs) return res.status(503).json({ error: 'Цена Telegram Stars ещё не настроена.' });
    amountUzs = Math.ceil(quantity / 100 * pricing.starsPer100Uzs);
  } else if (service === 'telegram_premium') {
    months = Number(body.months);
    const premiumPrice: Record<number, number> = { 3: pricing.premium3MonthsUzs, 6: pricing.premium6MonthsUzs, 12: pricing.premium12MonthsUzs };
    if (![3, 6, 12].includes(months)) return res.status(400).json({ error: 'Выбери Premium на 3, 6 или 12 месяцев.' });
    amountUzs = premiumPrice[months];
    if (!amountUzs) return res.status(503).json({ error: 'Цена Telegram Premium ещё не настроена.' });
  } else {
    steamAmountUsd = Number(body.steamAmountUsd);
    if (!Number.isInteger(steamAmountUsd) || steamAmountUsd < 5 || steamAmountUsd > 500) return res.status(400).json({ error: 'Сумма Steam должна быть от 5 до 500 USD.' });
    if (!pricing.steamUsdRateUzs) return res.status(503).json({ error: 'Курс Steam ещё не настроен.' });
    amountUzs = Math.ceil(steamAmountUsd * pricing.steamUsdRateUzs);
  }
  if (!Number.isSafeInteger(amountUzs) || amountUzs < 1000) return res.status(400).json({ error: 'Некорректная сумма заказа.' });

  let order = db.prepare('SELECT * FROM marketplace_orders WHERE user_id = ? AND idempotency_key = ?').get(req.authUser!.id, idempotencyKey) as any;
  if (!order) {
    const recentCount = (db.prepare(`SELECT COUNT(*) as count FROM marketplace_orders
      WHERE user_id = ? AND created_at >= datetime('now', '-10 minutes')`).get(req.authUser!.id) as any).count || 0;
    if (recentCount >= 5) return res.status(429).json({ error: 'Слишком много заказов. Подожди 10 минут и попробуй снова.' });
    const windowMinutes = Math.min(60, Math.max(5, Number(process.env.NEX_MARKETPLACE_PAYMENT_WINDOW_MINUTES || 20)));
    const info = db.prepare(`INSERT INTO marketplace_orders
      (user_id, service, quantity, months, steam_amount_usd, telegram_username, steam_login, email, amount_uzs, expires_at, idempotency_key)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now', '+' || ? || ' minutes'), ?)`)
      .run(req.authUser!.id, service, quantity, months, steamAmountUsd, telegramUsername, steamLogin, email, amountUzs, windowMinutes, idempotencyKey);
    order = db.prepare('SELECT * FROM marketplace_orders WHERE id = ?').get(Number(info.lastInsertRowid));
    // Persist the order first; external Telegram delivery must never block checkout.
    void notifyMarketplaceAdmins(order, req.authUser!).catch((error) => console.warn('[marketplace] Admin notification failed:', error));
  }
  res.status(201).json({
    success: true,
    order: { id: order.id, service: order.service, quantity: order.quantity, months: order.months, steamAmountUsd: order.steam_amount_usd, amountUzs: order.amount_uzs, status: order.status, expiresAt: order.expires_at },
    payment: { cardNumber: String(process.env.NEX_MARKETPLACE_CARD_NUMBER || '').replace(/\s/g, ''), cardHolder: String(process.env.NEX_MARKETPLACE_CARD_HOLDER || ''), expiresAt: order.expires_at },
  });
});

economyRouter.post('/marketplace/orders/:id/paid', (req: AuthenticatedRequest, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) return res.status(400).json({ error: 'Некорректный номер заказа.' });
  const order = db.prepare('SELECT * FROM marketplace_orders WHERE id = ? AND user_id = ?').get(id, req.authUser!.id) as any;
  if (!order) return res.status(404).json({ error: 'Заказ не найден.' });
  if (order.status !== 'awaiting_payment') return res.status(409).json({ error: 'Этот заказ уже отправлен или закрыт.' });
  if (Date.parse(String(order.expires_at).replace(' ', 'T') + 'Z') <= Date.now()) {
    db.prepare("UPDATE marketplace_orders SET status = 'expired', updated_at = datetime('now') WHERE id = ?").run(id);
    return res.status(410).json({ error: 'Время оплаты истекло. Создай новый заказ.' });
  }
  const update = db.prepare("UPDATE marketplace_orders SET status = 'awaiting_verification', updated_at = datetime('now') WHERE id = ? AND user_id = ? AND status = 'awaiting_payment'").run(id, req.authUser!.id);
  if (update.changes !== 1) return res.status(409).json({ error: 'Статус заказа уже изменился. Обнови список заказов.' });
  const updated = db.prepare('SELECT * FROM marketplace_orders WHERE id = ?').get(id);
  void notifyMarketplaceAdmins(updated, req.authUser!).catch((error) => console.warn('[marketplace] Admin notification failed:', error));
  res.json({ success: true, status: 'awaiting_verification' });
});

economyRouter.get('/store', (req: AuthenticatedRequest, res) => {
  const userId = req.authUser!.id;
  const platform = getPlatformSettings();
  const gifts = db
    .prepare(
      `SELECT g.*, EXISTS(SELECT 1 FROM gift_favorites gf WHERE gf.user_id = ? AND gf.gift_id = g.id) as is_favorite
       FROM gifts g
       WHERE g.is_enabled = 1 AND g.is_admin_only = 0
       ORDER BY g.is_featured DESC, g.id ASC
       LIMIT 36`
    )
    .all(userId)
    .map((g: any) => ({ ...g, is_favorite: Boolean(g.is_favorite) }));

  const totalCatalogGifts = (
    db.prepare(`SELECT COUNT(*) as c FROM gifts WHERE is_enabled = 1 AND is_admin_only = 0`).get() as { c: number }
  ).c;

  const collections = db
    .prepare(
      `SELECT collection_name as name, COUNT(*) as count
       FROM gifts
       WHERE is_enabled = 1 AND is_admin_only = 0
       GROUP BY collection_name
       ORDER BY count DESC, collection_name ASC`
    )
    .all();

  const starsPackages = db.prepare(`SELECT * FROM stars_packages WHERE is_enabled = 1 ORDER BY stars_amount ASC`).all();
  const premiumPlans = db.prepare(`SELECT * FROM premium_plans WHERE is_enabled = 1 ORDER BY duration_days ASC`).all() as any[];
  const storeItems = db.prepare(`SELECT * FROM store_items WHERE is_enabled = 1 ORDER BY category, price_stars ASC`).all() as any[];
  const wallet = db.prepare(`SELECT * FROM stars_wallets WHERE user_id = ?`).get(userId);
  const ownedItems = db.prepare(`SELECT item_id FROM user_purchases WHERE user_id = ?`).all(userId) as { item_id: number }[];
  const ownedSet = new Set(ownedItems.map((o) => o.item_id));
  const favoriteGiftIds = (
    db.prepare(`SELECT gift_id FROM gift_favorites WHERE user_id = ?`).all(userId) as { gift_id: number }[]
  ).map((r) => r.gift_id);

  const inventory = db
    .prepare(
      `SELECT gi.*, g.name, g.description, g.image_url, g.emoji_fallback, g.collection_name, g.model_type,
              g.accent_color, g.secondary_color, g.material_finish, g.backdrop_style, g.animation_type, g.pattern_type,
              g.price_stars, g.rarity, g.total_supply, g.item_code,
              s.full_name as sender_name, s.username as sender_username,
              ml.id as listing_id, ml.price_stars as listing_price_stars
       FROM gift_inventory gi
       JOIN gifts g ON g.id = gi.gift_id
       LEFT JOIN users s ON s.id = gi.sender_id
       LEFT JOIN gift_marketplace_listings ml ON ml.inventory_id = gi.id AND ml.status = 'active'
       WHERE gi.owner_id = ?
       ORDER BY gi.is_pinned DESC, gi.display_order ASC, gi.purchased_at DESC`
    )
    .all(userId)
    .map((inv: any) => ({
      ...inv,
      is_opened: Boolean(inv.is_opened),
      is_pinned: Boolean(inv.is_pinned),
      attributes: (() => {
        try {
          return JSON.parse(inv.attributes_json || '{}');
        } catch {
          return {};
        }
      })(),
    }));

  res.json({
    wallet: wallet || { user_id: userId, balance: 0, total_earned: 0, total_spent: 0 },
    giftsEnabled: Boolean(platform.gifts_enabled),
    gifts,
    totalCatalogGifts,
    collections,
    favoriteGiftIds,
    starsPackages,
    premiumPlans: premiumPlans.map((p) => ({
      ...p,
      benefits: JSON.parse(p.benefits_json || '[]'),
    })),
    storeItems: storeItems.map((i) => ({
      ...i,
      preview: JSON.parse(i.preview_json || '{}'),
      owned: ownedSet.has(i.id),
    })),
    inventory,
    paymentProviders: getPaymentProviderStatus(),
  });
});

economyRouter.get('/gifts/catalog', (req: AuthenticatedRequest, res) => {
  const userId = req.authUser!.id;
  const search = String(req.query.search || '').trim();
  const collection = String(req.query.collection || 'all').trim();
  const rarity = String(req.query.rarity || 'all').trim();
  const sort = String(req.query.sort || 'featured').trim();
  const favoritesOnly = req.query.favoritesOnly === 'true' || req.query.favoritesOnly === '1';
  const limitedOnly = req.query.limitedOnly === 'true' || req.query.limitedOnly === '1';
  const page = Math.max(1, Number(req.query.page) || 1);
  const limit = Math.max(6, Math.min(60, Number(req.query.limit) || 24));
  const offset = (page - 1) * limit;

  const where: string[] = ['g.is_enabled = 1', 'g.is_admin_only = 0'];
  const params: any[] = [];

  if (collection && collection !== 'all') {
    where.push('g.collection_name = ?');
    params.push(collection);
  }
  if (rarity && rarity !== 'all' && ['common', 'rare', 'epic', 'legendary', 'limited'].includes(rarity)) {
    where.push('g.rarity = ?');
    params.push(rarity);
  }
  if (limitedOnly) {
    where.push('(g.total_supply IS NOT NULL OR g.rarity = ?)');
    params.push('limited');
  }
  if (favoritesOnly) {
    where.push('EXISTS (SELECT 1 FROM gift_favorites gf WHERE gf.user_id = ? AND gf.gift_id = g.id)');
    params.push(userId);
  }
  if (search) {
    const like = `%${search}%`;
    where.push('(g.name LIKE ? OR g.description LIKE ? OR g.collection_name LIKE ? OR g.item_code LIKE ? OR g.material_finish LIKE ?)');
    params.push(like, like, like, like, like);
  }

  let orderBy = 'g.is_featured DESC, g.is_new DESC, g.id ASC';
  if (sort === 'price_asc') orderBy = 'g.price_stars ASC, g.id ASC';
  else if (sort === 'price_desc') orderBy = 'g.price_stars DESC, g.id ASC';
  else if (sort === 'newest') orderBy = 'g.is_new DESC, g.id DESC';
  else if (sort === 'limited') orderBy = 'CASE WHEN g.total_supply IS NOT NULL THEN 0 ELSE 1 END, g.remaining_supply ASC, g.price_stars DESC';
  else if (sort === 'rarity') {
    orderBy = `CASE g.rarity WHEN 'limited' THEN 0 WHEN 'legendary' THEN 1 WHEN 'epic' THEN 2 WHEN 'rare' THEN 3 ELSE 4 END, g.price_stars DESC`;
  }

  const whereSql = where.join(' AND ');
  const total = (db.prepare(`SELECT COUNT(*) as c FROM gifts g WHERE ${whereSql}`).get(...params) as { c: number }).c;

  const rows = db
    .prepare(
      `SELECT g.*, EXISTS(SELECT 1 FROM gift_favorites gf WHERE gf.user_id = ? AND gf.gift_id = g.id) as is_favorite
       FROM gifts g
       WHERE ${whereSql}
       ORDER BY ${orderBy}
       LIMIT ? OFFSET ?`
    )
    .all(userId, ...params, limit, offset)
    .map((g: any) => ({ ...g, is_favorite: Boolean(g.is_favorite) }));

  const collections = db
    .prepare(
      `SELECT collection_name as name, COUNT(*) as count
       FROM gifts
       WHERE is_enabled = 1 AND is_admin_only = 0
       GROUP BY collection_name
       ORDER BY collection_name ASC`
    )
    .all();

  res.json({
    gifts: rows,
    total,
    page,
    limit,
    totalPages: Math.max(1, Math.ceil(total / limit)),
    collections,
  });
});

economyRouter.post('/gifts/:id/favorite', (req: AuthenticatedRequest, res) => {
  const userId = req.authUser!.id;
  const giftId = Number(req.params.id);
  if (!Number.isInteger(giftId)) return res.status(400).json({ error: 'Invalid gift ID.' });

  const exists = db.prepare(`SELECT 1 FROM gift_favorites WHERE user_id = ? AND gift_id = ?`).get(userId, giftId);
  if (exists) {
    db.prepare(`DELETE FROM gift_favorites WHERE user_id = ? AND gift_id = ?`).run(userId, giftId);
    return res.json({ is_favorite: false });
  }
  db.prepare(`INSERT OR IGNORE INTO gift_favorites (user_id, gift_id) VALUES (?, ?)`).run(userId, giftId);
  res.json({ is_favorite: true });
});

economyRouter.get('/gifts/marketplace', (req: AuthenticatedRequest, res) => {
  const search = String(req.query.search || '').trim();
  const collection = String(req.query.collection || 'all').trim();
  const rarity = String(req.query.rarity || 'all').trim();
  const sort = String(req.query.sort || 'newest').trim();

  const where: string[] = [`ml.status = 'active'`];
  const params: any[] = [];
  if (collection && collection !== 'all') {
    where.push('g.collection_name = ?');
    params.push(collection);
  }
  if (rarity && rarity !== 'all') {
    where.push('g.rarity = ?');
    params.push(rarity);
  }
  if (search) {
    const like = `%${search}%`;
    where.push('(g.name LIKE ? OR gi.serial_number LIKE ? OR u.username LIKE ?)');
    params.push(like, like, like);
  }

  const orderBy =
    sort === 'price_asc'
      ? 'ml.price_stars ASC'
      : sort === 'price_desc'
      ? 'ml.price_stars DESC'
      : 'ml.created_at DESC';

  const listings = db
    .prepare(
      `SELECT ml.id as listing_id, ml.inventory_id, ml.seller_id, ml.price_stars as listing_price_stars, ml.created_at as listed_at,
              gi.serial_number, gi.upgrade_level, gi.custom_finish, gi.custom_backdrop, gi.attributes_json,
              g.id as gift_id, g.name, g.description, g.collection_name, g.model_type, g.accent_color, g.secondary_color,
              g.material_finish, g.backdrop_style, g.animation_type, g.pattern_type, g.rarity, g.total_supply, g.item_code,
              u.full_name as seller_name, u.username as seller_username
       FROM gift_marketplace_listings ml
       JOIN gift_inventory gi ON gi.id = ml.inventory_id
       JOIN gifts g ON g.id = gi.gift_id
       JOIN users u ON u.id = ml.seller_id
       WHERE ${where.join(' AND ')}
       ORDER BY ${orderBy}
       LIMIT 60`
    )
    .all(...params)
    .map((r: any) => ({
      ...r,
      attributes: (() => {
        try {
          return JSON.parse(r.attributes_json || '{}');
        } catch {
          return {};
        }
      })(),
    }));

  res.json({ listings });
});

economyRouter.post('/gifts/marketplace/list', (req: AuthenticatedRequest, res) => {
  const userId = req.authUser!.id;
  const inventoryId = Number(req.body?.inventoryId);
  const priceStars = Math.floor(Number(req.body?.priceStars));

  if (!Number.isInteger(inventoryId) || !Number.isFinite(priceStars) || priceStars < 5 || priceStars > 250000) {
    return res.status(400).json({ error: 'Listing price must be between 5 and 250,000 Stars.' });
  }

  const inv = db.prepare(`SELECT id, owner_id, is_opened FROM gift_inventory WHERE id = ? AND owner_id = ?`).get(inventoryId, userId) as any;
  if (!inv) return res.status(404).json({ error: 'Collectible not found in your inventory.' });

  const existing = db.prepare(`SELECT id, status FROM gift_marketplace_listings WHERE inventory_id = ?`).get(inventoryId) as any;
  if (existing && existing.status === 'active') {
    return res.status(409).json({ error: 'This collectible is already listed for sale.' });
  }

  const info = existing
    ? db
        .prepare(
          `UPDATE gift_marketplace_listings SET seller_id = ?, price_stars = ?, status = 'active', sold_at = NULL, created_at = datetime('now')
           WHERE inventory_id = ?`
        )
        .run(userId, priceStars, inventoryId)
    : db
        .prepare(`INSERT INTO gift_marketplace_listings (inventory_id, seller_id, price_stars, status) VALUES (?, ?, ?, 'active')`)
        .run(inventoryId, userId, priceStars);

  res.status(201).json({ success: true, listingId: existing ? existing.id : Number(info.lastInsertRowid) });
});

economyRouter.delete('/gifts/marketplace/:listingId', (req: AuthenticatedRequest, res) => {
  const userId = req.authUser!.id;
  const listingId = Number(req.params.listingId);
  const info = db
    .prepare(`UPDATE gift_marketplace_listings SET status = 'cancelled' WHERE id = ? AND seller_id = ? AND status = 'active'`)
    .run(listingId, userId);
  if (info.changes === 0) return res.status(404).json({ error: 'Active listing not found.' });
  res.json({ success: true });
});

economyRouter.post('/gifts/marketplace/:listingId/buy', (req: AuthenticatedRequest, res) => {
  const buyerId = req.authUser!.id;
  const listingId = Number(req.params.listingId);
  const idempotencyKey = String(req.body?.idempotencyKey || crypto.randomUUID());

  if (!Number.isInteger(listingId)) return res.status(400).json({ error: 'Invalid listing ID.' });

  try {
    const out = db.transaction(() => {
      const listing = db
        .prepare(
          `SELECT ml.*, gi.serial_number, gi.gift_id, g.name as gift_name
           FROM gift_marketplace_listings ml
           JOIN gift_inventory gi ON gi.id = ml.inventory_id
           JOIN gifts g ON g.id = gi.gift_id
           WHERE ml.id = ? AND ml.status = 'active'`
        )
        .get(listingId) as any;
      if (!listing) throw new Error('LISTING_NOT_FOUND');
      if (listing.seller_id === buyerId) throw new Error('CANNOT_BUY_OWN');

      const buyerWallet = db.prepare(`SELECT balance FROM stars_wallets WHERE user_id = ?`).get(buyerId) as { balance: number } | undefined;
      if (!buyerWallet || buyerWallet.balance < listing.price_stars) throw new Error('INSUFFICIENT_STARS');

      const nextBuyerBal = buyerWallet.balance - listing.price_stars;
      const updBuyer = db
        .prepare(`UPDATE stars_wallets SET balance = balance - ?, total_spent = total_spent + ?, updated_at = datetime('now') WHERE user_id = ? AND balance >= ?`)
        .run(listing.price_stars, listing.price_stars, buyerId, listing.price_stars);
      if (updBuyer.changes === 0) throw new Error('INSUFFICIENT_STARS');

      db.prepare(`INSERT OR IGNORE INTO stars_wallets (user_id, balance, total_earned, total_spent) VALUES (?, 0, 0, 0)`).run(listing.seller_id);
      db.prepare(`UPDATE stars_wallets SET balance = balance + ?, total_earned = total_earned + ?, updated_at = datetime('now') WHERE user_id = ?`).run(
        listing.price_stars,
        listing.price_stars,
        listing.seller_id
      );
      const sellerWallet = db.prepare(`SELECT balance FROM stars_wallets WHERE user_id = ?`).get(listing.seller_id) as { balance: number };

      db.prepare(
        `INSERT INTO stars_ledger (user_id, amount, balance_after, tx_type, reference_id, idempotency_key, description, actor_id)
         VALUES (?, ?, ?, 'gift_buy', ?, ?, ?, ?)`
      ).run(buyerId, -listing.price_stars, nextBuyerBal, `resale:${listingId}`, idempotencyKey, `Bought ${listing.gift_name} (${listing.serial_number}) on Marketplace`, buyerId);

      db.prepare(
        `INSERT INTO stars_ledger (user_id, amount, balance_after, tx_type, reference_id, idempotency_key, description, actor_id)
         VALUES (?, ?, ?, 'reward', ?, ?, ?, ?)`
      ).run(listing.seller_id, listing.price_stars, sellerWallet.balance, `resale_sale:${listingId}`, `sale_${idempotencyKey}`, `Sold ${listing.gift_name} (${listing.serial_number}) on Marketplace`, buyerId);

      db.prepare(
        `UPDATE gift_inventory SET owner_id = ?, sender_id = ?, is_opened = 1, is_pinned = 0, is_displayed_on_profile = 1, sent_at = datetime('now') WHERE id = ?`
      ).run(buyerId, listing.seller_id, listing.inventory_id);

      db.prepare(`UPDATE gift_marketplace_listings SET status = 'sold', sold_at = datetime('now') WHERE id = ?`).run(listingId);

      db.prepare(
        `INSERT INTO gift_ownership_history (inventory_id, from_user_id, to_user_id, event_type, price_stars, note)
         VALUES (?, ?, ?, 'resale', ?, 'Marketplace resale purchase')`
      ).run(listing.inventory_id, listing.seller_id, buyerId, listing.price_stars);

      return { listing, buyerBalance: nextBuyerBal };
    })();

    const notif = createNotification(
      out.listing.seller_id,
      'gift',
      'Collectible Sold on Marketplace',
      `${out.listing.gift_name} (${out.listing.serial_number}) sold for ${out.listing.price_stars} ★!`,
      { inventoryId: out.listing.inventory_id }
    );
    sendToUser(out.listing.seller_id, 'notification:new', notif);

    res.json({ success: true, balance: out.buyerBalance, inventoryId: out.listing.inventory_id });
  } catch (err: any) {
    if (err.message === 'LISTING_NOT_FOUND') return res.status(404).json({ error: 'Marketplace listing no longer available.' });
    if (err.message === 'CANNOT_BUY_OWN') return res.status(400).json({ error: 'You cannot buy your own listing.' });
    if (err.message === 'INSUFFICIENT_STARS') return res.status(400).json({ error: 'Insufficient NEX Stars balance.' });
    return res.status(500).json({ error: 'Marketplace purchase failed.' });
  }
});

economyRouter.get('/wallet/transactions', (req: AuthenticatedRequest, res) => {
  const userId = req.authUser!.id;
  const wallet = db.prepare(`SELECT * FROM stars_wallets WHERE user_id = ?`).get(userId);
  const ledger = db.prepare(`SELECT * FROM stars_ledger WHERE user_id = ? ORDER BY created_at DESC, id DESC LIMIT 100`).all(userId);
  const payments = db
    .prepare(`SELECT * FROM payment_transactions WHERE user_id = ? ORDER BY created_at DESC LIMIT 50`)
    .all(userId);
  res.json({ wallet, ledger, payments });
});

economyRouter.get('/gifts/inventory/:id', (req: AuthenticatedRequest, res) => {
  const viewerId = req.authUser!.id;
  const invId = Number(req.params.id);
  const item = db
    .prepare(
      `SELECT gi.*, g.name, g.description, g.image_url, g.emoji_fallback, g.collection_name, g.model_type,
              g.accent_color, g.secondary_color, g.material_finish, g.backdrop_style, g.animation_type, g.pattern_type,
              g.price_stars, g.rarity, g.total_supply, g.item_code,
              o.full_name as owner_name, o.username as owner_username,
              CASE WHEN gi.is_anonymous = 1 AND gi.sender_id != ? THEN NULL ELSE s.full_name END as sender_name,
              CASE WHEN gi.is_anonymous = 1 AND gi.sender_id != ? THEN NULL ELSE s.username END as sender_username,
              ml.id as listing_id, ml.price_stars as listing_price_stars
       FROM gift_inventory gi
       JOIN gifts g ON g.id = gi.gift_id
       JOIN users o ON o.id = gi.owner_id
       LEFT JOIN users s ON s.id = gi.sender_id
       LEFT JOIN gift_marketplace_listings ml ON ml.inventory_id = gi.id AND ml.status = 'active'
       WHERE gi.id = ?`
    )
    .get(viewerId, viewerId, invId) as any;

  if (!item) return res.status(404).json({ error: 'Gift item not found.' });
  if (item.owner_id !== viewerId && item.sender_id !== viewerId && !item.is_displayed_on_profile && !item.listing_id) {
    return res.status(403).json({ error: 'This collectible gift is private.' });
  }

  const ownershipHistory = db
    .prepare(
      `SELECT h.*, fu.username as from_username, fu.full_name as from_name,
              tu.username as to_username, tu.full_name as to_name
       FROM gift_ownership_history h
       LEFT JOIN users fu ON fu.id = h.from_user_id
       LEFT JOIN users tu ON tu.id = h.to_user_id
       WHERE h.inventory_id = ?
       ORDER BY h.created_at DESC, h.id DESC`
    )
    .all(invId);

  res.json({
    gift: {
      ...item,
      is_opened: Boolean(item.is_opened),
      is_pinned: Boolean(item.is_pinned),
      attributes: (() => {
        try {
          return JSON.parse(item.attributes_json || '{}');
        } catch {
          return {};
        }
      })(),
      ownershipHistory,
    },
  });
});

economyRouter.post('/gifts/inventory/:id/open', (req: AuthenticatedRequest, res) => {
  const userId = req.authUser!.id;
  const invId = Number(req.params.id);
  const item = db.prepare(`SELECT * FROM gift_inventory WHERE id = ? AND owner_id = ?`).get(invId, userId) as any;
  if (!item) return res.status(404).json({ error: 'Only the gift recipient can open this collectible.' });

  if (!item.is_opened) {
    db.prepare(`UPDATE gift_inventory SET is_opened = 1, opened_at = datetime('now'), is_displayed_on_profile = 1 WHERE id = ?`).run(invId);
  }
  const updated = db
    .prepare(
      `SELECT gi.*, g.name, g.description, g.image_url, g.emoji_fallback, g.collection_name, g.model_type,
              g.accent_color, g.secondary_color, g.material_finish, g.backdrop_style, g.animation_type, g.pattern_type,
              g.price_stars, g.rarity, g.total_supply
       FROM gift_inventory gi JOIN gifts g ON g.id = gi.gift_id WHERE gi.id = ?`
    )
    .get(invId) as any;

  res.json({ success: true, gift: { ...updated, is_opened: Boolean(updated.is_opened), is_pinned: Boolean(updated.is_pinned) } });
});

economyRouter.post('/gifts/inventory/:id/upgrade', (req: AuthenticatedRequest, res) => {
  const userId = req.authUser!.id;
  const invId = Number(req.params.id);
  const customBackdrop = String(req.body?.backdrop || '').trim().slice(0, 40);
  const customFinish = String(req.body?.finish || '').trim().slice(0, 40);
  const idempotencyKey = String(req.body?.idempotencyKey || crypto.randomUUID());

  const upgradeCosts = [50, 120, 250];
  const tierLabels = ['Tier I · Prismatic Polish', 'Tier II · Astral Holo', 'Tier III · Sovereign Mythic'];

  try {
    const out = db.transaction(() => {
      const inv = db
        .prepare(
          `SELECT gi.*, g.name as gift_name, g.material_finish, g.backdrop_style
           FROM gift_inventory gi JOIN gifts g ON g.id = gi.gift_id
           WHERE gi.id = ? AND gi.owner_id = ?`
        )
        .get(invId, userId) as any;
      if (!inv) throw new Error('NOT_FOUND');

      const curLevel = Number(inv.upgrade_level || 0);
      if (curLevel >= 3) throw new Error('MAX_LEVEL');

      const cost = upgradeCosts[curLevel];
      const nextLevel = curLevel + 1;
      const wallet = db.prepare(`SELECT balance FROM stars_wallets WHERE user_id = ?`).get(userId) as { balance: number } | undefined;
      if (!wallet || wallet.balance < cost) throw new Error('INSUFFICIENT_STARS');

      const nextBalance = wallet.balance - cost;
      const updWallet = db
        .prepare(`UPDATE stars_wallets SET balance = balance - ?, total_spent = total_spent + ?, updated_at = datetime('now') WHERE user_id = ? AND balance >= ?`)
        .run(cost, cost, userId, cost);
      if (updWallet.changes === 0) throw new Error('INSUFFICIENT_STARS');

      let attrs: Record<string, any> = {};
      try {
        attrs = JSON.parse(inv.attributes_json || '{}');
      } catch {}

      const nextFinish = customFinish || (nextLevel === 3 ? 'Sovereign Holo Diamond' : nextLevel === 2 ? 'Iridescent Chrome' : 'Sapphire Crystal');
      const nextBackdrop = customBackdrop || (nextLevel === 3 ? 'prismatic-halo' : nextLevel === 2 ? 'golden-vault' : 'cyan-aurora');

      attrs.upgradeTier = tierLabels[curLevel];
      attrs.finish = nextFinish;
      attrs.backdrop = nextBackdrop;

      db.prepare(
        `UPDATE gift_inventory SET upgrade_level = ?, custom_finish = ?, custom_backdrop = ?, attributes_json = ? WHERE id = ?`
      ).run(nextLevel, nextFinish, nextBackdrop, JSON.stringify(attrs), invId);

      db.prepare(
        `INSERT INTO stars_ledger (user_id, amount, balance_after, tx_type, reference_id, idempotency_key, description, actor_id)
         VALUES (?, ?, ?, 'store_buy', ?, ?, ?, ?)`
      ).run(userId, -cost, nextBalance, `upgrade:${invId}`, idempotencyKey, `Upgraded ${inv.gift_name} (${inv.serial_number}) to Tier ${nextLevel}`, userId);

      db.prepare(
        `INSERT INTO gift_ownership_history (inventory_id, from_user_id, to_user_id, event_type, price_stars, note)
         VALUES (?, ?, ?, 'upgrade', ?, ?)`
      ).run(invId, userId, userId, cost, `Upgraded to ${tierLabels[curLevel]}`);

      return { upgradeLevel: nextLevel, balance: nextBalance };
    })();

    res.json({ success: true, ...out });
  } catch (err: any) {
    if (err.message === 'NOT_FOUND') return res.status(404).json({ error: 'Collectible not found in your inventory.' });
    if (err.message === 'MAX_LEVEL') return res.status(400).json({ error: 'Collectible is already at maximum Sovereign Tier III.' });
    if (err.message === 'INSUFFICIENT_STARS') return res.status(400).json({ error: 'Insufficient NEX Stars balance for upgrade.' });
    return res.status(500).json({ error: 'Upgrade failed.' });
  }
});

economyRouter.post('/gifts/purchase', (req: AuthenticatedRequest, res) => {
  const platform = getPlatformSettings();
  if (!platform.gifts_enabled) {
    return res.status(403).json({ error: 'Collectible gifting is currently disabled by administrators.' });
  }

  const userId = req.authUser!.id;
  const giftId = Number(req.body?.giftId);
  const recipientId = req.body?.recipientId ? Number(req.body.recipientId) : null;
  const targetChatId = req.body?.chatId ? Number(req.body.chatId) : null;
  const message = String(req.body?.message || '').trim().slice(0, 240);
  const isAnonymous = Boolean(req.body?.isAnonymous);
  const idempotencyKey = String(req.body?.idempotencyKey || crypto.randomUUID());

  if (!Number.isInteger(giftId)) return res.status(400).json({ error: 'Invalid gift ID.' });

  const existingLedger = db.prepare(`SELECT id FROM stars_ledger WHERE idempotency_key = ?`).get(idempotencyKey);
  if (existingLedger) {
    return res.status(409).json({ error: 'Duplicate transaction blocked.' });
  }

  if (recipientId !== null) {
    const rec = db.prepare(`SELECT id, status FROM users WHERE id = ?`).get(recipientId) as any;
    if (!rec || rec.status !== 'approved') return res.status(404).json({ error: 'Recipient user not found.' });
  }

  try {
    const result = db.transaction(() => {
      const gift = db.prepare(`SELECT * FROM gifts WHERE id = ? AND is_enabled = 1 AND is_admin_only = 0`).get(giftId) as any;
      if (!gift) throw new Error('GIFT_NOT_FOUND');
      if (gift.remaining_supply !== null && gift.remaining_supply <= 0) throw new Error('OUT_OF_STOCK');

      const wallet = db.prepare(`SELECT balance FROM stars_wallets WHERE user_id = ?`).get(userId) as { balance: number } | undefined;
      const balance = wallet?.balance ?? 0;
      if (balance < gift.price_stars) throw new Error('INSUFFICIENT_STARS');

      const nextBalance = balance - gift.price_stars;
      const updateWallet = db
        .prepare(
          `UPDATE stars_wallets SET balance = balance - ?, total_spent = total_spent + ?, updated_at = datetime('now')
           WHERE user_id = ? AND balance >= ?`
        )
        .run(gift.price_stars, gift.price_stars, userId, gift.price_stars);

      if (updateWallet.changes === 0) throw new Error('INSUFFICIENT_STARS');

      if (gift.remaining_supply !== null) {
        const dec = db
          .prepare(`UPDATE gifts SET remaining_supply = remaining_supply - 1 WHERE id = ? AND remaining_supply > 0`)
          .run(gift.id);
        if (dec.changes === 0) throw new Error('OUT_OF_STOCK');
      }

      const { serial, editionNumber } = generateGiftSerial(gift.id, gift.total_supply);
      const attributes = {
        collection: gift.collection_name || 'Exclusive',
        model: gift.model_type || 'prism',
        finish: gift.material_finish || 'Sapphire Crystal',
        backdrop: gift.backdrop_style || 'violet-nebula',
        animation: gift.animation_type || 'spin',
        pattern: gift.pattern_type || 'faceted',
        edition: editionNumber,
        accentColor: gift.accent_color || '#A855F7',
        secondaryColor: gift.secondary_color || '#22D3EE',
      };

      const ownerId = recipientId || userId;
      const invInfo = db
        .prepare(
          `INSERT INTO gift_inventory (gift_id, owner_id, sender_id, message, serial_number, is_opened, attributes_json, is_displayed_on_profile, is_anonymous, sent_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`
        )
        .run(
          gift.id,
          ownerId,
          recipientId ? userId : null,
          message,
          serial,
          recipientId && recipientId !== userId ? 0 : 1,
          JSON.stringify(attributes),
          isAnonymous ? 1 : 0,
          recipientId ? new Date().toISOString() : null
        );
      const inventoryId = Number(invInfo.lastInsertRowid);

      db.prepare(
        `INSERT INTO gift_ownership_history (inventory_id, from_user_id, to_user_id, event_type, price_stars, note)
         VALUES (?, ?, ?, ?, ?, ?)`
      ).run(
        inventoryId,
        recipientId ? userId : null,
        ownerId,
        recipientId && recipientId !== userId ? 'gift' : 'mint',
        gift.price_stars,
        recipientId && recipientId !== userId ? 'Minted & gifted inside NEX' : 'Minted into personal collection'
      );

      db.prepare(
        `INSERT INTO stars_ledger (user_id, amount, balance_after, tx_type, reference_id, idempotency_key, description, actor_id)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        userId,
        -gift.price_stars,
        nextBalance,
        recipientId ? 'gift_send' : 'gift_buy',
        `inv:${inventoryId}`,
        idempotencyKey,
        recipientId ? `Sent gift "${gift.name}" (${serial})` : `Purchased gift "${gift.name}" (${serial})`,
        userId
      );

      let chatId: number | null = targetChatId || null;
      if (recipientId && recipientId !== userId) {
        if (!chatId) {
          const chat = db
            .prepare(
              `SELECT c.id FROM chats c
               JOIN chat_members cm1 ON cm1.chat_id = c.id AND cm1.user_id = ?
               JOIN chat_members cm2 ON cm2.chat_id = c.id AND cm2.user_id = ?
               WHERE c.type = 'private'`
            )
            .get(userId, recipientId) as { id: number } | undefined;
          chatId = chat?.id || null;
        }
        if (!chatId) {
          const ci = db.prepare(`INSERT INTO chats (type, title, created_by) VALUES ('private', '', ?)`).run(userId);
          chatId = Number(ci.lastInsertRowid);
          db.prepare(`INSERT INTO chat_members (chat_id, user_id, role, can_post, can_delete) VALUES (?, ?, 'member', 1, 1)`).run(chatId, userId);
          db.prepare(`INSERT INTO chat_members (chat_id, user_id, role, can_post, can_delete) VALUES (?, ?, 'member', 1, 1)`).run(
            chatId,
            recipientId
          );
        }

        const giftMeta = {
          giftId: gift.id,
          inventoryId,
          ownerId: recipientId,
          serialNumber: serial,
          giftName: gift.name,
          description: gift.description,
          collectionName: gift.collection_name || 'Exclusive',
          modelType: gift.model_type || 'prism',
          materialFinish: gift.material_finish || 'Sapphire Crystal',
          backdropStyle: gift.backdrop_style || 'violet-nebula',
          animationType: gift.animation_type || 'spin',
          patternType: gift.pattern_type || 'faceted',
          accentColor: gift.accent_color || '#A855F7',
          secondaryColor: gift.secondary_color || '#22D3EE',
          rarity: gift.rarity,
          priceStars: gift.price_stars,
          imageUrl: gift.image_url,
          emoji: gift.emoji_fallback,
          isAnonymous,
          isOpened: false,
          attributes,
        };

        const msgInfo = db
          .prepare(`INSERT INTO messages (chat_id, sender_id, type, content, metadata_json) VALUES (?, ?, 'gift', ?, ?)`)
          .run(chatId, userId, message || `Sent 3D Collectible: ${gift.name}`, JSON.stringify(giftMeta));
        db.prepare(`UPDATE chats SET updated_at = datetime('now') WHERE id = ?`).run(chatId);
        return { balance: nextBalance, inventoryId, serialNumber: serial, gift, giftMeta, chatId, msgId: Number(msgInfo.lastInsertRowid) };
      }

      return { balance: nextBalance, inventoryId, serialNumber: serial, gift, giftMeta: null, chatId: null, msgId: null };
    })();

    if (recipientId && recipientId !== userId) {
      const notif = createNotification(
        recipientId,
        'gift',
        'You Received a 3D Collectible Gift',
        isAnonymous
          ? `Someone sent you ${result.gift.name} (${result.serialNumber})!`
          : `${req.authUser!.full_name} sent you ${result.gift.name} (${result.serialNumber})!`,
        { giftId: result.gift.id, inventoryId: result.inventoryId, serialNumber: result.serialNumber }
      );
      sendToUser(recipientId, 'notification:new', notif);
      if (result.chatId && result.msgId && result.giftMeta) {
        sendToChatMembers(result.chatId, 'message:new', {
          chatId: result.chatId,
          message: {
            id: result.msgId,
            chat_id: result.chatId,
            sender_id: userId,
            sender_name: req.authUser!.full_name,
            sender_username: req.authUser!.username,
            type: 'gift',
            content: message || `Sent 3D Collectible: ${result.gift.name}`,
            metadata: result.giftMeta,
            reactions: [],
            created_at: new Date().toISOString(),
          },
        });
      }
    }

    res.status(201).json({
      success: true,
      balance: result.balance,
      inventoryId: result.inventoryId,
      serialNumber: result.serialNumber,
      chatId: result.chatId,
    });
  } catch (err: any) {
    if (err.message === 'GIFT_NOT_FOUND') return res.status(404).json({ error: 'Gift not found or unavailable.' });
    if (err.message === 'OUT_OF_STOCK') return res.status(409).json({ error: 'Limited edition gift is sold out.' });
    if (err.message === 'INSUFFICIENT_STARS') return res.status(400).json({ error: 'Insufficient NEX Stars balance.' });
    return res.status(500).json({ error: 'Transaction failed.' });
  }
});

economyRouter.post('/gifts/send', (req: AuthenticatedRequest, res) => {
  const userId = req.authUser!.id;
  const inventoryId = Number(req.body?.inventoryId);
  const recipientId = Number(req.body?.recipientId);
  const message = String(req.body?.message || '').trim().slice(0, 240);
  const isAnonymous = Boolean(req.body?.isAnonymous);

  if (!Number.isInteger(inventoryId) || !Number.isInteger(recipientId) || recipientId === userId) {
    return res.status(400).json({ error: 'Invalid gift transfer request.' });
  }

  const inv = db
    .prepare(
      `SELECT gi.*, g.name, g.description, g.rarity, g.price_stars, g.image_url, g.emoji_fallback, g.collection_name,
              g.model_type, g.accent_color, g.secondary_color, g.material_finish, g.backdrop_style, g.animation_type, g.pattern_type
       FROM gift_inventory gi JOIN gifts g ON g.id = gi.gift_id WHERE gi.id = ? AND gi.owner_id = ?`
    )
    .get(inventoryId, userId) as any;
  if (!inv) return res.status(404).json({ error: 'Gift not found in your inventory.' });

  const rec = db.prepare(`SELECT id, status FROM users WHERE id = ?`).get(recipientId) as any;
  if (!rec || rec.status !== 'approved') return res.status(404).json({ error: 'Recipient not found.' });

  const giftMeta = {
    giftId: inv.gift_id,
    inventoryId,
    ownerId: recipientId,
    serialNumber: inv.serial_number,
    giftName: inv.name,
    description: inv.description,
    collectionName: inv.collection_name || 'Exclusive',
    modelType: inv.model_type || 'prism',
    materialFinish: inv.custom_finish || inv.material_finish || 'Sapphire Crystal',
    backdropStyle: inv.custom_backdrop || inv.backdrop_style || 'violet-nebula',
    animationType: inv.animation_type || 'spin',
    patternType: inv.pattern_type || 'faceted',
    accentColor: inv.accent_color || '#A855F7',
    secondaryColor: inv.secondary_color || '#22D3EE',
    rarity: inv.rarity,
    priceStars: inv.price_stars,
    imageUrl: inv.image_url,
    emoji: inv.emoji_fallback,
    isAnonymous,
    isOpened: false,
    upgradeLevel: inv.upgrade_level || 0,
  };

  let chatId: number | null = null;
  let msgId: number | null = null;
  db.transaction(() => {
    db.prepare(`UPDATE gift_marketplace_listings SET status = 'cancelled' WHERE inventory_id = ? AND status = 'active'`).run(inventoryId);
    db.prepare(`UPDATE gift_inventory SET owner_id = ?, sender_id = ?, message = ?, is_anonymous = ?, is_opened = 0, is_pinned = 0, sent_at = datetime('now') WHERE id = ?`).run(
      recipientId,
      userId,
      message,
      isAnonymous ? 1 : 0,
      inventoryId
    );
    db.prepare(
      `INSERT INTO gift_ownership_history (inventory_id, from_user_id, to_user_id, event_type, price_stars, note)
       VALUES (?, ?, ?, 'gift', 0, 'Transferred collectible in chat')`
    ).run(inventoryId, userId, recipientId);

    let chat = db
      .prepare(
        `SELECT c.id FROM chats c
         JOIN chat_members cm1 ON cm1.chat_id = c.id AND cm1.user_id = ?
         JOIN chat_members cm2 ON cm2.chat_id = c.id AND cm2.user_id = ?
         WHERE c.type = 'private'`
      )
      .get(userId, recipientId) as { id: number } | undefined;

    chatId = chat?.id || null;
    if (!chatId) {
      const ci = db.prepare(`INSERT INTO chats (type, title, created_by) VALUES ('private', '', ?)`).run(userId);
      chatId = Number(ci.lastInsertRowid);
      db.prepare(`INSERT INTO chat_members (chat_id, user_id, role, can_post, can_delete) VALUES (?, ?, 'member', 1, 1)`).run(chatId, userId);
      db.prepare(`INSERT INTO chat_members (chat_id, user_id, role, can_post, can_delete) VALUES (?, ?, 'member', 1, 1)`).run(
        chatId,
        recipientId
      );
    }

    const mi = db
      .prepare(`INSERT INTO messages (chat_id, sender_id, type, content, metadata_json) VALUES (?, ?, 'gift', ?, ?)`)
      .run(chatId, userId, message || `Sent 3D Collectible: ${inv.name}`, JSON.stringify(giftMeta));
    msgId = Number(mi.lastInsertRowid);
    db.prepare(`UPDATE chats SET updated_at = datetime('now') WHERE id = ?`).run(chatId);
  })();

  const notif = createNotification(
    recipientId,
    'gift',
    'You Received a 3D Collectible Gift',
    isAnonymous ? `Someone sent you ${inv.name} (${inv.serial_number})!` : `${req.authUser!.full_name} sent you ${inv.name} (${inv.serial_number})!`,
    { giftId: inv.gift_id, inventoryId }
  );
  sendToUser(recipientId, 'notification:new', notif);

  if (chatId && msgId) {
    sendToChatMembers(chatId, 'message:new', {
      chatId,
      message: {
        id: msgId,
        chat_id: chatId,
        sender_id: userId,
        sender_name: req.authUser!.full_name,
        sender_username: req.authUser!.username,
        type: 'gift',
        content: message || `Sent 3D Collectible: ${inv.name}`,
        metadata: giftMeta,
        reactions: [],
        created_at: new Date().toISOString(),
      },
    });
  }

  res.json({ success: true });
});

economyRouter.patch('/gifts/inventory/:id', (req: AuthenticatedRequest, res) => {
  const userId = req.authUser!.id;
  const invId = Number(req.params.id);
  const body = req.body || {};
  const existing = db.prepare(`SELECT id, is_displayed_on_profile, is_pinned, display_order FROM gift_inventory WHERE id = ? AND owner_id = ?`).get(invId, userId) as any;
  if (!existing) return res.status(404).json({ error: 'Inventory item not found.' });

  const display = typeof body.is_displayed_on_profile === 'boolean' ? (body.is_displayed_on_profile ? 1 : 0) : existing.is_displayed_on_profile;
  const pinned = typeof body.is_pinned === 'boolean' ? (body.is_pinned ? 1 : 0) : existing.is_pinned;
  const order = typeof body.display_order === 'number' && Number.isFinite(body.display_order) ? Math.floor(body.display_order) : existing.display_order;

  db.prepare(`UPDATE gift_inventory SET is_displayed_on_profile = ?, is_pinned = ?, display_order = ? WHERE id = ? AND owner_id = ?`).run(
    display,
    pinned,
    order,
    invId,
    userId
  );
  res.json({ success: true });
});

economyRouter.post('/gifts/inventory/reorder', (req: AuthenticatedRequest, res) => {
  const userId = req.authUser!.id;
  const orderedIds = Array.isArray(req.body?.orderedIds)
    ? req.body.orderedIds.map((id: any) => Number(id)).filter((id: number) => Number.isInteger(id) && id > 0)
    : [];

  if (orderedIds.length === 0) {
    return res.status(400).json({ error: 'orderedIds array is required.' });
  }

  db.transaction(() => {
    const stmt = db.prepare(`UPDATE gift_inventory SET display_order = ? WHERE id = ? AND owner_id = ?`);
    orderedIds.forEach((invId: number, idx: number) => {
      stmt.run(idx + 1, invId, userId);
    });
  })();

  res.json({ success: true });
});

economyRouter.post('/store/buy-item', (req: AuthenticatedRequest, res) => {
  const userId = req.authUser!.id;
  const itemId = Number(req.body?.itemId);
  const idempotencyKey = String(req.body?.idempotencyKey || crypto.randomUUID());

  if (!Number.isInteger(itemId)) return res.status(400).json({ error: 'Invalid item ID.' });

  try {
    const balance = db.transaction(() => {
      const item = db.prepare(`SELECT * FROM store_items WHERE id = ? AND is_enabled = 1`).get(itemId) as any;
      if (!item) throw new Error('ITEM_NOT_FOUND');
      if (item.is_premium_only && !req.authUser!.is_premium) throw new Error('PREMIUM_REQUIRED');

      const already = db.prepare(`SELECT 1 FROM user_purchases WHERE user_id = ? AND item_id = ?`).get(userId, itemId);
      if (already) throw new Error('ALREADY_OWNED');

      const wallet = db.prepare(`SELECT balance FROM stars_wallets WHERE user_id = ?`).get(userId) as { balance: number } | undefined;
      const current = wallet?.balance ?? 0;
      if (current < item.price_stars) throw new Error('INSUFFICIENT_STARS');

      const nextBalance = current - item.price_stars;
      const upd = db
        .prepare(
          `UPDATE stars_wallets SET balance = balance - ?, total_spent = total_spent + ?, updated_at = datetime('now')
           WHERE user_id = ? AND balance >= ?`
        )
        .run(item.price_stars, item.price_stars, userId, item.price_stars);
      if (upd.changes === 0) throw new Error('INSUFFICIENT_STARS');

      db.prepare(`INSERT INTO user_purchases (user_id, item_id) VALUES (?, ?)`).run(userId, itemId);
      db.prepare(
        `INSERT INTO stars_ledger (user_id, amount, balance_after, tx_type, reference_id, idempotency_key, description, actor_id)
         VALUES (?, ?, ?, 'store_buy', ?, ?, ?, ?)`
      ).run(userId, -item.price_stars, nextBalance, `item:${itemId}`, idempotencyKey, `Unlocked "${item.name}"`, userId);

      return nextBalance;
    })();
    res.json({ success: true, balance });
  } catch (err: any) {
    if (err.message === 'ITEM_NOT_FOUND') return res.status(404).json({ error: 'Store item not found.' });
    if (err.message === 'PREMIUM_REQUIRED') return res.status(403).json({ error: 'Requires active NEX Premium subscription.' });
    if (err.message === 'ALREADY_OWNED') return res.status(409).json({ error: 'You already own this item.' });
    if (err.message === 'INSUFFICIENT_STARS') return res.status(400).json({ error: 'Insufficient NEX Stars balance.' });
    return res.status(500).json({ error: 'Purchase failed.' });
  }
});

economyRouter.post('/premium/activate-with-stars', (req: AuthenticatedRequest, res) => {
  const userId = req.authUser!.id;
  const planId = Number(req.body?.planId);
  const idempotencyKey = String(req.body?.idempotencyKey || crypto.randomUUID());

  try {
    const result = db.transaction(() => {
      const plan = db.prepare(`SELECT * FROM premium_plans WHERE id = ? AND is_enabled = 1`).get(planId) as any;
      if (!plan || !plan.price_stars) throw new Error('PLAN_NOT_FOUND');

      const wallet = db.prepare(`SELECT balance FROM stars_wallets WHERE user_id = ?`).get(userId) as { balance: number };
      if (!wallet || wallet.balance < plan.price_stars) throw new Error('INSUFFICIENT_STARS');

      const nextBalance = wallet.balance - plan.price_stars;
      const upd = db
        .prepare(`UPDATE stars_wallets SET balance = balance - ?, total_spent = total_spent + ?, updated_at = datetime('now') WHERE user_id = ? AND balance >= ?`)
        .run(plan.price_stars, plan.price_stars, userId, plan.price_stars);
      if (upd.changes === 0) throw new Error('INSUFFICIENT_STARS');

      db.prepare(
        `INSERT INTO stars_ledger (user_id, amount, balance_after, tx_type, reference_id, idempotency_key, description, actor_id)
         VALUES (?, ?, ?, 'store_buy', ?, ?, ?, ?)`
      ).run(userId, -plan.price_stars, nextBalance, `plan:${plan.id}`, idempotencyKey, `Activated ${plan.name}`, userId);

      db.prepare(
        `INSERT INTO payment_transactions (user_id, provider, item_type, item_id, amount_uzs, status, provider_tx_id, idempotency_key)
         VALUES (?, 'stars_internal', 'premium_plan', ?, 0, 'verified', ?, ?)`
      ).run(userId, plan.id, `stars_${idempotencyKey}`, `stars_plan_${idempotencyKey}`);

      db.prepare(
        `UPDATE users SET is_premium = 1, premium_plan_id = ?,
         premium_expires_at = datetime(COALESCE(CASE WHEN datetime(premium_expires_at) > datetime('now') THEN premium_expires_at ELSE 'now' END, 'now'), '+' || ? || ' days'),
         updated_at = datetime('now') WHERE id = ?`
      ).run(plan.id, plan.duration_days, userId);

      const u = db.prepare(`SELECT premium_expires_at FROM users WHERE id = ?`).get(userId) as { premium_expires_at: string };
      return { balance: nextBalance, premium_expires_at: u.premium_expires_at };
    })();

    const notif = createNotification(userId, 'premium', 'NEX Premium Activated', 'Your NEX Premium subscription is now active.', {});
    sendToUser(userId, 'notification:new', notif);

    res.json({ success: true, ...result });
  } catch (err: any) {
    if (err.message === 'PLAN_NOT_FOUND') return res.status(404).json({ error: 'Premium plan not found.' });
    if (err.message === 'INSUFFICIENT_STARS') return res.status(400).json({ error: 'Insufficient NEX Stars balance.' });
    return res.status(500).json({ error: 'Activation failed.' });
  }
});

economyRouter.post('/payments/initiate', (req: AuthenticatedRequest, res) => {
  const userId = req.authUser!.id;
  const provider = String(req.body?.provider || '').toLowerCase();
  const itemType = String(req.body?.itemType || '');
  const itemId = Number(req.body?.itemId);
  const rawIdempotencyKey = req.body?.idempotencyKey;
  const idempotencyKey = typeof rawIdempotencyKey === 'string' && rawIdempotencyKey.trim()
    ? rawIdempotencyKey.trim()
    : crypto.randomUUID();

  if (idempotencyKey.length > 128) {
    return res.status(400).json({ error: 'Idempotency key is too long.' });
  }

  if (!['click', 'payme', 'paynet'].includes(provider)) {
    return res.status(400).json({ error: 'Unsupported payment provider.' });
  }
  if (!['stars_package', 'premium_plan'].includes(itemType) || !Number.isInteger(itemId)) {
    return res.status(400).json({ error: 'Invalid payment item.' });
  }

  const item =
    itemType === 'stars_package'
      ? (db.prepare(`SELECT * FROM stars_packages WHERE id = ? AND is_enabled = 1`).get(itemId) as any)
      : (db.prepare(`SELECT * FROM premium_plans WHERE id = ? AND is_enabled = 1`).get(itemId) as any);

  if (!item) return res.status(404).json({ error: 'Selected package or plan not found.' });

  // Return the original transaction for safe retries; never create duplicate orders.
  const existing = db.prepare(
    `SELECT id, provider, item_type, item_id, amount_uzs, status
     FROM payment_transactions WHERE user_id = ? AND idempotency_key = ?`
  ).get(userId, idempotencyKey) as
    | { id: number; provider: string; item_type: string; item_id: number; amount_uzs: number; status: string }
    | undefined;

  if (existing) {
    if (existing.provider !== provider || existing.item_type !== itemType || existing.item_id !== itemId) {
      return res.status(409).json({ error: 'Idempotency key was already used for a different order.' });
    }
    return res.status(200).json({
      transactionId: existing.id,
      status: existing.status,
      provider: existing.provider,
      amountUzs: existing.amount_uzs,
      reused: true,
    });
  }

  const statusMap = getPaymentProviderStatus() as Record<string, { configured: boolean; missingCredentials: string[]; requirementNote: string }>;
  const providerInfo = statusMap[provider];

  const txStatus = providerInfo.configured ? 'pending' : 'awaiting_provider_credentials';
  const errorMsg = providerInfo.configured
    ? ''
    : `Merchant credentials missing (${providerInfo.missingCredentials.join(', ')}). ${providerInfo.requirementNote}`;

  let info: { lastInsertRowid: number | bigint };
  try {
    info = db
      .prepare(
        `INSERT INTO payment_transactions (user_id, provider, item_type, item_id, amount_uzs, status, idempotency_key, error_message)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(userId, provider, itemType, itemId, item.price_uzs, txStatus, idempotencyKey, errorMsg);
  } catch (error: any) {
    // A concurrent retry may win the unique-key insert between the lookup and insert.
    if (error?.code === 'SQLITE_CONSTRAINT_UNIQUE') {
      const raced = db.prepare(
        `SELECT id, provider, item_type, item_id, amount_uzs, status
         FROM payment_transactions WHERE user_id = ? AND idempotency_key = ?`
      ).get(userId, idempotencyKey) as any;
      if (raced && raced.provider === provider && raced.item_type === itemType && raced.item_id === itemId) {
        return res.status(200).json({
          transactionId: raced.id,
          status: raced.status,
          provider: raced.provider,
          amountUzs: raced.amount_uzs,
          reused: true,
        });
      }
      return res.status(409).json({ error: 'Idempotency key conflict.' });
    }
    throw error;
  }

  if (!providerInfo.configured) {
    return res.status(424).json({
      transactionId: Number(info.lastInsertRowid),
      status: 'awaiting_provider_credentials',
      provider,
      amountUzs: item.price_uzs,
      missingCredentials: providerInfo.missingCredentials,
      error: errorMsg,
    });
  }

  const txId = Number(info.lastInsertRowid);
  let checkoutUrl = '';
  if (provider === 'click') {
    checkoutUrl = `https://my.click.uz/services/pay?service_id=${encodeURIComponent(process.env.CLICK_SERVICE_ID!)}&merchant_id=${encodeURIComponent(process.env.CLICK_MERCHANT_ID!)}&amount=${item.price_uzs}&transaction_param=${txId}`;
  } else if (provider === 'payme') {
    const paramsB64 = Buffer.from(`m=${process.env.PAYME_MERCHANT_ID};ac.order_id=${txId};a=${item.price_uzs * 100}`).toString('base64');
    checkoutUrl = `https://checkout.paycom.uz/${paramsB64}`;
  } else if (provider === 'paynet') {
    checkoutUrl = `https://app.paynet.uz/pay?merchant_id=${encodeURIComponent(process.env.PAYNET_MERCHANT_ID!)}&order_id=${txId}&amount=${item.price_uzs}`;
  }

  res.status(201).json({
    transactionId: txId,
    status: 'pending',
    provider,
    amountUzs: item.price_uzs,
    checkoutUrl,
  });
});

economyRouter.get('/notifications', (req: AuthenticatedRequest, res) => {
  const rows = db
    .prepare(`SELECT * FROM notifications WHERE user_id = ? ORDER BY created_at DESC, id DESC LIMIT 60`)
    .all(req.authUser!.id);
  res.json({ notifications: rows });
});

economyRouter.post('/notifications/read', (req: AuthenticatedRequest, res) => {
  const id = req.body?.id ? Number(req.body.id) : null;
  if (id) {
    db.prepare(`UPDATE notifications SET is_read = 1 WHERE id = ? AND user_id = ?`).run(id, req.authUser!.id);
  } else {
    db.prepare(`UPDATE notifications SET is_read = 1 WHERE user_id = ?`).run(req.authUser!.id);
  }
  res.json({ success: true });
});
