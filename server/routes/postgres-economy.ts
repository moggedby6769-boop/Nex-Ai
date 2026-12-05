/**
 * Isolated PostgreSQL implementation of NEX's manual-payment marketplace.
 * Not mounted by server.ts until the full economy parity review is complete.
 */
import { Router, type Request, type Response } from 'express';
import type { Pool } from 'pg';
import crypto from 'crypto';
import { createPostgresRequireAuth } from '../postgres-security.ts';
import { withPostgresTransaction } from '../postgres.ts';
import { sendPostgresToUser, sendPostgresToChatMembers } from '../postgres-realtime.ts';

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

  router.post('/payments/webhook/:provider', async (req: Request,res: Response) => {
    const provider=String(req.params.provider||'').toLowerCase();
    if(!['click','payme','paynet'].includes(provider))return res.status(400).json({error:'Unknown payment provider.'});
    const secrets:Record<string,string|undefined>={click:process.env.CLICK_SECRET_KEY,payme:process.env.PAYME_SECRET_KEY,paynet:process.env.PAYNET_SECRET_KEY};
    const secret=(secrets[provider]||'').trim();
    if(!secret)return res.status(503).json({error:provider.toUpperCase()+' merchant secret is not configured on the server.'});
    const signature=String(req.headers['x-nex-signature']||req.body?.sign_string||'');
    const payload=JSON.stringify({txId:req.body?.transactionId,providerTxId:req.body?.providerTxId,status:req.body?.status});
    const expected=crypto.createHmac('sha256',secret).update(payload).digest('hex');
    if(!signature||signature.length!==expected.length||!crypto.timingSafeEqual(Buffer.from(signature),Buffer.from(expected)))return res.status(401).json({error:'Invalid payment webhook signature.'});
    const txId=Number(req.body?.transactionId),providerTxId=String(req.body?.providerTxId||'').trim(),status=String(req.body?.status||'');
    if(!Number.isSafeInteger(txId)||txId<1)return res.status(400).json({error:'Invalid payment transaction ID.'});
    try{
      const result=await withPostgresTransaction(pool,async client=>{
        const found=await client.query('SELECT * FROM payment_transactions WHERE id=$1 AND provider=$2 FOR UPDATE',[txId,provider]);
        const tx=found.rows[0];if(!tx)return {kind:'missing'};
        if(tx.status==='verified')return {kind:'verified',userId:Number(tx.user_id),idempotent:true};
        if(status!=='verified'){
          await client.query("UPDATE payment_transactions SET status='failed',provider_tx_id=$1,error_message=$2,updated_at=CURRENT_TIMESTAMP::text WHERE id=$3",[providerTxId,String(req.body?.error||'Provider declined payment'),txId]);
          return {kind:'failed'};
        }
        if(tx.item_type==='stars_package'){
          const pkg=await client.query('SELECT * FROM stars_packages WHERE id=$1',[Number(tx.item_id)]);
          if(!pkg.rows[0])return {kind:'item'};
          const amount=Number(pkg.rows[0].stars_amount)+Number(pkg.rows[0].bonus_stars||0);
          await client.query('INSERT INTO stars_wallets (user_id,balance,total_earned,total_spent) VALUES ($1,0,0,0) ON CONFLICT (user_id) DO NOTHING',[Number(tx.user_id)]);
          const wallet=await client.query('UPDATE stars_wallets SET balance=balance+$1,total_earned=total_earned+$1,updated_at=CURRENT_TIMESTAMP::text WHERE user_id=$2 RETURNING balance',[amount,Number(tx.user_id)]);
          await client.query("INSERT INTO stars_ledger (user_id,amount,balance_after,tx_type,reference_id,idempotency_key,description,actor_id) VALUES ($1,$2,$3,'purchase',$4,$5,$6,$1) ON CONFLICT (idempotency_key) DO NOTHING",[Number(tx.user_id),amount,Number(wallet.rows[0].balance),'pay:'+txId,'pay_stars:'+txId,'Purchased '+pkg.rows[0].name+' via '+provider.toUpperCase()]);
        }else if(tx.item_type==='premium_plan'){
          const plan=await client.query('SELECT * FROM premium_plans WHERE id=$1',[Number(tx.item_id)]);
          if(!plan.rows[0])return {kind:'item'};
          await client.query("UPDATE users SET is_premium=1,premium_plan_id=$1,premium_expires_at=(GREATEST(COALESCE(premium_expires_at::timestamptz,NOW()),NOW()) + ($2::bigint * INTERVAL '1 day'))::text,updated_at=CURRENT_TIMESTAMP::text WHERE id=$3",[Number(plan.rows[0].id),Number(plan.rows[0].duration_days),Number(tx.user_id)]);
        }
        await client.query("UPDATE payment_transactions SET status='verified',provider_tx_id=$1,error_message='',updated_at=CURRENT_TIMESTAMP::text WHERE id=$2",[providerTxId,txId]);
        const notification=await client.query("INSERT INTO notifications (user_id,type,title,body,data_json) VALUES ($1,'payment','Payment Confirmed',$2,$3) RETURNING *",[Number(tx.user_id),'Your '+provider.toUpperCase()+' payment (#'+txId+') has been verified.',JSON.stringify({transactionId:txId})]);
        return {kind:'verified',userId:Number(tx.user_id),notification:notification.rows[0],idempotent:false};
      });
      if(result.kind==='missing')return res.status(404).json({error:'Payment transaction not found.'});
      if(result.kind==='item')return res.status(404).json({error:'Payment item no longer exists.'});
      if(result.kind==='failed')return res.json({success:true,status:'failed'});
      if((result as any).notification)sendPostgresToUser(Number((result as any).userId),'notification:new',(result as any).notification);
      return res.json({success:true,status:'verified',idempotent:Boolean(result.idempotent)});
    }catch{return res.status(503).json({error:'Payment webhook could not be processed.'});}
  });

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


  const parseJson = (value: unknown, fallback: any) => {
    try { return typeof value === 'string' ? JSON.parse(value || '') : value ?? fallback; }
    catch { return fallback; }
  };
  const param = (n: number) => String.fromCharCode(36) + n;

  router.get('/store', async (req: AuthReq, res: Response) => {
    const userId = Number(req.authUser!.id);
    try {
      const [settingRows,giftsResult,totalResult,collectionsResult,packagesResult,plansResult,itemsResult,walletResult,ownedResult,favoritesResult,inventoryResult] = await Promise.all([
        pool.query("SELECT key,value_json FROM platform_settings WHERE key='gifts_enabled'"),
        pool.query("SELECT g.*,EXISTS(SELECT 1 FROM gift_favorites gf WHERE gf.user_id=$1 AND gf.gift_id=g.id) AS is_favorite FROM gifts g WHERE g.is_enabled=1 AND g.is_admin_only=0 ORDER BY g.is_featured DESC,g.id ASC LIMIT 36",[userId]),
        pool.query("SELECT COUNT(*)::int AS c FROM gifts WHERE is_enabled=1 AND is_admin_only=0"),
        pool.query("SELECT collection_name AS name,COUNT(*)::int AS count FROM gifts WHERE is_enabled=1 AND is_admin_only=0 GROUP BY collection_name ORDER BY count DESC,collection_name ASC"),
        pool.query("SELECT * FROM stars_packages WHERE is_enabled=1 ORDER BY stars_amount ASC"),
        pool.query("SELECT * FROM premium_plans WHERE is_enabled=1 ORDER BY duration_days ASC"),
        pool.query("SELECT * FROM store_items WHERE is_enabled=1 ORDER BY category,price_stars ASC"),
        pool.query("SELECT * FROM stars_wallets WHERE user_id=$1",[userId]),
        pool.query("SELECT item_id FROM user_purchases WHERE user_id=$1",[userId]),
        pool.query("SELECT gift_id FROM gift_favorites WHERE user_id=$1",[userId]),
        pool.query("SELECT gi.*,g.name,g.description,g.image_url,g.emoji_fallback,g.collection_name,g.model_type,g.accent_color,g.secondary_color,g.material_finish,g.backdrop_style,g.animation_type,g.pattern_type,g.price_stars,g.rarity,g.total_supply,g.item_code,s.full_name AS sender_name,s.username AS sender_username,ml.id AS listing_id,ml.price_stars AS listing_price_stars FROM gift_inventory gi JOIN gifts g ON g.id=gi.gift_id LEFT JOIN users s ON s.id=gi.sender_id LEFT JOIN gift_marketplace_listings ml ON ml.inventory_id=gi.id AND ml.status='active' WHERE gi.owner_id=$1 ORDER BY gi.is_pinned DESC,gi.display_order ASC,gi.purchased_at DESC",[userId]),
      ]);
      const platformValue = settingRows.rows[0] ? parseJson(settingRows.rows[0].value_json, true) : true;
      const owned = new Set(ownedResult.rows.map(r=>Number(r.item_id)));
      return res.json({
        wallet:walletResult.rows[0] || {user_id:userId,balance:0,total_earned:0,total_spent:0},
        giftsEnabled:Boolean(platformValue),
        gifts:giftsResult.rows.map(g=>({...g,is_favorite:Boolean(g.is_favorite)})),
        totalCatalogGifts:Number(totalResult.rows[0]?.c||0),
        collections:collectionsResult.rows,
        favoriteGiftIds:favoritesResult.rows.map(r=>Number(r.gift_id)),
        starsPackages:packagesResult.rows,
        premiumPlans:plansResult.rows.map(p=>({...p,benefits:parseJson(p.benefits_json,[])})),
        storeItems:itemsResult.rows.map(i=>({...i,preview:parseJson(i.preview_json,{}),owned:owned.has(Number(i.id))})),
        inventory:inventoryResult.rows.map(inv=>({...inv,is_opened:Boolean(inv.is_opened),is_pinned:Boolean(inv.is_pinned),attributes:parseJson(inv.attributes_json,{})})),
        paymentProviders:{
          click:{configured:Boolean(process.env.CLICK_MERCHANT_ID&&process.env.CLICK_SERVICE_ID&&process.env.CLICK_SECRET_KEY),missingCredentials:process.env.CLICK_MERCHANT_ID&&process.env.CLICK_SERVICE_ID&&process.env.CLICK_SECRET_KEY?[]:['CLICK_MERCHANT_ID','CLICK_SERVICE_ID','CLICK_SECRET_KEY'],requirementNote:'Requires registered merchant contract and service approval from Click Uzbekistan.'},
          payme:{configured:Boolean(process.env.PAYME_MERCHANT_ID&&process.env.PAYME_SECRET_KEY),missingCredentials:process.env.PAYME_MERCHANT_ID&&process.env.PAYME_SECRET_KEY?[]:['PAYME_MERCHANT_ID','PAYME_SECRET_KEY'],requirementNote:'Requires active Payme Business merchant ID and Subscribe/Merchant API approval.'},
          paynet:{configured:Boolean(process.env.PAYNET_MERCHANT_ID&&process.env.PAYNET_SECRET_KEY),missingCredentials:process.env.PAYNET_MERCHANT_ID&&process.env.PAYNET_SECRET_KEY?[]:['PAYNET_MERCHANT_ID','PAYNET_SECRET_KEY'],requirementNote:'Requires active Paynet merchant onboarding and callback secret.'}
        }
      });
    } catch { return res.status(503).json({error:'Store is temporarily unavailable.'}); }
  });

  router.get('/gifts/catalog', async (req: AuthReq,res: Response) => {
    const userId=Number(req.authUser!.id),search=String(req.query.search||'').trim(),collection=String(req.query.collection||'all').trim(),rarity=String(req.query.rarity||'all').trim(),sort=String(req.query.sort||'featured').trim();
    const favoritesOnly=req.query.favoritesOnly==='true'||req.query.favoritesOnly==='1',limitedOnly=req.query.limitedOnly==='true'||req.query.limitedOnly==='1';
    const page=Math.max(1,Number(req.query.page)||1),limit=Math.max(6,Math.min(60,Number(req.query.limit)||24)),offset=(page-1)*limit;
    const where:string[]=['g.is_enabled=1','g.is_admin_only=0'],values:any[]=[];
    if(collection!=='all'){values.push(collection);where.push('g.collection_name='+param(values.length));}
    if(rarity!=='all'&&['common','rare','epic','legendary','limited'].includes(rarity)){values.push(rarity);where.push('g.rarity='+param(values.length));}
    if(limitedOnly){values.push('limited');where.push('(g.total_supply IS NOT NULL OR g.rarity='+param(values.length)+')');}
    if(favoritesOnly){values.push(userId);where.push('EXISTS (SELECT 1 FROM gift_favorites gf WHERE gf.user_id='+param(values.length)+' AND gf.gift_id=g.id)');}
    if(search){values.push('%'+search+'%');const n=param(values.length);where.push('(g.name ILIKE '+n+' OR g.description ILIKE '+n+' OR g.collection_name ILIKE '+n+' OR g.item_code ILIKE '+n+' OR g.material_finish ILIKE '+n+')');}
    let orderBy='g.is_featured DESC,g.is_new DESC,g.id ASC';
    if(sort==='price_asc')orderBy='g.price_stars ASC,g.id ASC';else if(sort==='price_desc')orderBy='g.price_stars DESC,g.id ASC';else if(sort==='newest')orderBy='g.is_new DESC,g.id DESC';else if(sort==='limited')orderBy='CASE WHEN g.total_supply IS NOT NULL THEN 0 ELSE 1 END,g.remaining_supply ASC,g.price_stars DESC';else if(sort==='rarity')orderBy="CASE g.rarity WHEN 'limited' THEN 0 WHEN 'legendary' THEN 1 WHEN 'epic' THEN 2 WHEN 'rare' THEN 3 ELSE 4 END,g.price_stars DESC";
    try{
      const sql=where.join(' AND ');
      const [total,rows,collections]=await Promise.all([
        pool.query('SELECT COUNT(*)::int AS c FROM gifts g WHERE '+sql,values),
        pool.query('SELECT g.*,EXISTS(SELECT 1 FROM gift_favorites gf WHERE gf.user_id='+param(values.length+1)+' AND gf.gift_id=g.id) AS is_favorite FROM gifts g WHERE '+sql+' ORDER BY '+orderBy+' LIMIT '+param(values.length+2)+' OFFSET '+param(values.length+3),[...values,userId,limit,offset]),
        pool.query("SELECT collection_name AS name,COUNT(*)::int AS count FROM gifts WHERE is_enabled=1 AND is_admin_only=0 GROUP BY collection_name ORDER BY collection_name ASC")
      ]);
      const count=Number(total.rows[0]?.c||0);
      return res.json({gifts:rows.rows.map(g=>({...g,is_favorite:Boolean(g.is_favorite)})),total:count,page,limit,totalPages:Math.max(1,Math.ceil(count/limit)),collections:collections.rows});
    }catch{return res.status(503).json({error:'Gift catalog is temporarily unavailable.'});}
  });

  router.post('/gifts/:id/favorite', async (req: AuthReq,res: Response) => {
    const giftId=Number(req.params.id),userId=Number(req.authUser!.id);
    if(!Number.isSafeInteger(giftId)||giftId<1)return res.status(400).json({error:'Invalid gift ID.'});
    try{
      const found=await pool.query('SELECT 1 FROM gifts WHERE id=$1 AND is_enabled=1 AND is_admin_only=0',[giftId]);
      if(!found.rowCount)return res.status(404).json({error:'Gift not found.'});
      const deleted=await pool.query('DELETE FROM gift_favorites WHERE user_id=$1 AND gift_id=$2 RETURNING gift_id',[userId,giftId]);
      if(deleted.rowCount)return res.json({is_favorite:false});
      await pool.query('INSERT INTO gift_favorites (user_id,gift_id) VALUES ($1,$2) ON CONFLICT DO NOTHING',[userId,giftId]);
      return res.json({is_favorite:true});
    }catch{return res.status(503).json({error:'Favorite could not be updated.'});}
  });

  router.get('/gifts/marketplace', async (req: AuthReq,res: Response) => {
    const search=String(req.query.search||'').trim(),collection=String(req.query.collection||'all').trim(),rarity=String(req.query.rarity||'all').trim(),sort=String(req.query.sort||'newest').trim();
    const where:string[]=["ml.status='active'"],values:any[]=[];
    if(collection!=='all'){values.push(collection);where.push('g.collection_name='+param(values.length));}
    if(rarity!=='all'){values.push(rarity);where.push('g.rarity='+param(values.length));}
    if(search){values.push('%'+search+'%');const n=param(values.length);where.push('(g.name ILIKE '+n+' OR gi.serial_number ILIKE '+n+' OR u.username ILIKE '+n+')');}
    const order=sort==='price_asc'?'ml.price_stars ASC':sort==='price_desc'?'ml.price_stars DESC':'ml.created_at DESC';
    try{
      const rows=await pool.query("SELECT ml.id AS listing_id,ml.inventory_id,ml.seller_id,ml.price_stars AS listing_price_stars,ml.created_at AS listed_at,gi.serial_number,gi.upgrade_level,gi.custom_finish,gi.custom_backdrop,gi.attributes_json,g.id AS gift_id,g.name,g.description,g.collection_name,g.model_type,g.accent_color,g.secondary_color,g.material_finish,g.backdrop_style,g.animation_type,g.pattern_type,g.rarity,g.total_supply,g.item_code,u.full_name AS seller_name,u.username AS seller_username FROM gift_marketplace_listings ml JOIN gift_inventory gi ON gi.id=ml.inventory_id JOIN gifts g ON g.id=gi.gift_id JOIN users u ON u.id=ml.seller_id WHERE "+where.join(' AND ')+" ORDER BY "+order+" LIMIT 60",values);
      return res.json({listings:rows.rows.map(r=>({...r,attributes:parseJson(r.attributes_json,{})}))});
    }catch{return res.status(503).json({error:'Gift marketplace is temporarily unavailable.'});}
  });

  router.post('/gifts/marketplace/list', async (req: AuthReq,res: Response) => {
    const userId=Number(req.authUser!.id),inventoryId=Number(req.body?.inventoryId),priceStars=Math.floor(Number(req.body?.priceStars));
    if(!Number.isSafeInteger(inventoryId)||inventoryId<1||!Number.isFinite(priceStars)||priceStars<5||priceStars>250000)return res.status(400).json({error:'Listing price must be between 5 and 250,000 Stars.'});
    try{
      const result=await withPostgresTransaction(pool,async client=>{
        const inv=await client.query('SELECT id,owner_id FROM gift_inventory WHERE id=$1 AND owner_id=$2 FOR UPDATE',[inventoryId,userId]);
        if(!inv.rows[0])return {kind:'missing'};
        const existing=await client.query('SELECT id,status FROM gift_marketplace_listings WHERE inventory_id=$1 FOR UPDATE',[inventoryId]);
        if(existing.rows[0]?.status==='active')return {kind:'active'};
        if(existing.rows[0]){
          const updated=await client.query("UPDATE gift_marketplace_listings SET seller_id=$1,price_stars=$2,status='active',sold_at=NULL,created_at=CURRENT_TIMESTAMP::text WHERE inventory_id=$3 RETURNING id",[userId,priceStars,inventoryId]);
          return {kind:'ok',id:Number(updated.rows[0].id)};
        }
        const inserted=await client.query("INSERT INTO gift_marketplace_listings (inventory_id,seller_id,price_stars,status) VALUES ($1,$2,$3,'active') RETURNING id",[inventoryId,userId,priceStars]);
        return {kind:'ok',id:Number(inserted.rows[0].id)};
      });
      if(result.kind==='missing')return res.status(404).json({error:'Collectible not found in your inventory.'});
      if(result.kind==='active')return res.status(409).json({error:'This collectible is already listed for sale.'});
      return res.status(201).json({success:true,listingId:result.id});
    }catch{return res.status(503).json({error:'Listing could not be created.'});}
  });

  router.delete('/gifts/marketplace/:listingId', async (req: AuthReq,res: Response) => {
    const id=Number(req.params.listingId);
    if(!Number.isSafeInteger(id)||id<1)return res.status(400).json({error:'Invalid listing ID.'});
    try{
      const result=await pool.query("UPDATE gift_marketplace_listings SET status='cancelled' WHERE id=$1 AND seller_id=$2 AND status='active' RETURNING id",[id,Number(req.authUser!.id)]);
      if(!result.rowCount)return res.status(404).json({error:'Active listing not found.'});
      return res.json({success:true});
    }catch{return res.status(503).json({error:'Listing could not be cancelled.'});}
  });

  router.get('/gifts/inventory/:id', async (req: AuthReq,res: Response) => {
    const viewerId=Number(req.authUser!.id),id=Number(req.params.id);
    if(!Number.isSafeInteger(id)||id<1)return res.status(400).json({error:'Invalid inventory ID.'});
    try{
      const found=await pool.query("SELECT gi.*,g.name,g.description,g.image_url,g.emoji_fallback,g.collection_name,g.model_type,g.accent_color,g.secondary_color,g.material_finish,g.backdrop_style,g.animation_type,g.pattern_type,g.price_stars,g.rarity,g.total_supply,g.item_code,o.full_name AS owner_name,o.username AS owner_username,CASE WHEN gi.is_anonymous=1 AND gi.sender_id<>$1 THEN NULL ELSE s.full_name END AS sender_name,CASE WHEN gi.is_anonymous=1 AND gi.sender_id<>$1 THEN NULL ELSE s.username END AS sender_username,ml.id AS listing_id,ml.price_stars AS listing_price_stars FROM gift_inventory gi JOIN gifts g ON g.id=gi.gift_id JOIN users o ON o.id=gi.owner_id LEFT JOIN users s ON s.id=gi.sender_id LEFT JOIN gift_marketplace_listings ml ON ml.inventory_id=gi.id AND ml.status='active' WHERE gi.id=$2",[viewerId,id]);
      const item=found.rows[0];
      if(!item)return res.status(404).json({error:'Gift item not found.'});
      if(Number(item.owner_id)!==viewerId&&Number(item.sender_id)!==viewerId&&!Number(item.is_displayed_on_profile)&&!item.listing_id)return res.status(403).json({error:'This collectible gift is private.'});
      const history=await pool.query("SELECT h.*,fu.username AS from_username,fu.full_name AS from_name,tu.username AS to_username,tu.full_name AS to_name FROM gift_ownership_history h LEFT JOIN users fu ON fu.id=h.from_user_id LEFT JOIN users tu ON tu.id=h.to_user_id WHERE h.inventory_id=$1 ORDER BY h.created_at DESC,h.id DESC",[id]);
      return res.json({gift:{...item,is_opened:Boolean(item.is_opened),is_pinned:Boolean(item.is_pinned),attributes:parseJson(item.attributes_json,{}),ownershipHistory:history.rows}});
    }catch{return res.status(503).json({error:'Gift item is temporarily unavailable.'});}
  });

  router.post('/gifts/inventory/:id/open', async (req: AuthReq,res: Response) => {
    const id=Number(req.params.id),userId=Number(req.authUser!.id);
    try{
      const updated=await pool.query("UPDATE gift_inventory SET is_opened=1,opened_at=COALESCE(opened_at,CURRENT_TIMESTAMP::text),is_displayed_on_profile=1 WHERE id=$1 AND owner_id=$2 RETURNING *",[id,userId]);
      if(!updated.rows[0])return res.status(404).json({error:'Only the gift recipient can open this collectible.'});
      const result=await pool.query("SELECT gi.*,g.name,g.description,g.image_url,g.emoji_fallback,g.collection_name,g.model_type,g.accent_color,g.secondary_color,g.material_finish,g.backdrop_style,g.animation_type,g.pattern_type,g.price_stars,g.rarity,g.total_supply FROM gift_inventory gi JOIN gifts g ON g.id=gi.gift_id WHERE gi.id=$1",[id]);
      return res.json({success:true,gift:{...result.rows[0],is_opened:Boolean(result.rows[0].is_opened),is_pinned:Boolean(result.rows[0].is_pinned)}});
    }catch{return res.status(503).json({error:'Gift could not be opened.'});}
  });

  router.patch('/gifts/inventory/:id', async (req: AuthReq,res: Response) => {
    const id=Number(req.params.id),userId=Number(req.authUser!.id),body=req.body||{};
    try{
      const current=await pool.query('SELECT is_displayed_on_profile,is_pinned,display_order FROM gift_inventory WHERE id=$1 AND owner_id=$2',[id,userId]);
      if(!current.rows[0])return res.status(404).json({error:'Inventory item not found.'});
      const display=typeof body.is_displayed_on_profile==='boolean'?(body.is_displayed_on_profile?1:0):Number(current.rows[0].is_displayed_on_profile);
      const pinned=typeof body.is_pinned==='boolean'?(body.is_pinned?1:0):Number(current.rows[0].is_pinned);
      const order=typeof body.display_order==='number'&&Number.isFinite(body.display_order)?Math.floor(body.display_order):Number(current.rows[0].display_order);
      await pool.query('UPDATE gift_inventory SET is_displayed_on_profile=$1,is_pinned=$2,display_order=$3 WHERE id=$4 AND owner_id=$5',[display,pinned,order,id,userId]);
      return res.json({success:true});
    }catch{return res.status(503).json({error:'Inventory item could not be updated.'});}
  });

  router.post('/gifts/inventory/reorder', async (req: AuthReq,res: Response) => {
    const userId=Number(req.authUser!.id),ids=Array.isArray(req.body?.orderedIds)?req.body.orderedIds.map((v:any)=>Number(v)).filter((v:number)=>Number.isSafeInteger(v)&&v>0):[];
    if(!ids.length)return res.status(400).json({error:'orderedIds array is required.'});
    try{
      await withPostgresTransaction(pool,async client=>{for(let i=0;i<ids.length;i++)await client.query('UPDATE gift_inventory SET display_order=$1 WHERE id=$2 AND owner_id=$3',[i+1,ids[i],userId]);});
      return res.json({success:true});
    }catch{return res.status(503).json({error:'Inventory order could not be saved.'});}
  });

  router.get('/notifications', async (req: AuthReq,res: Response) => {
    try{
      const rows=await pool.query('SELECT * FROM notifications WHERE user_id=$1 ORDER BY created_at DESC,id DESC LIMIT 60',[Number(req.authUser!.id)]);
      return res.json({notifications:rows.rows});
    }catch{return res.status(503).json({error:'Notifications are temporarily unavailable.'});}
  });

  router.post('/notifications/read', async (req: AuthReq,res: Response) => {
    const id=req.body?.id?Number(req.body.id):null,userId=Number(req.authUser!.id);
    try{
      if(id)await pool.query('UPDATE notifications SET is_read=1 WHERE id=$1 AND user_id=$2',[id,userId]);
      else await pool.query('UPDATE notifications SET is_read=1 WHERE user_id=$1',[userId]);
      return res.json({success:true});
    }catch{return res.status(503).json({error:'Notifications could not be marked as read.'});}
  });


  router.post('/gifts/marketplace/:listingId/buy', async (req: AuthReq,res: Response) => {
    const buyerId=Number(req.authUser!.id),listingId=Number(req.params.listingId),key=String(req.body?.idempotencyKey||crypto.randomUUID()).slice(0,128);
    if(!Number.isSafeInteger(listingId)||listingId<1)return res.status(400).json({error:'Invalid listing ID.'});
    try{
      const out=await withPostgresTransaction(pool,async client=>{
        const duplicate=await client.query('SELECT id FROM stars_ledger WHERE idempotency_key=$1',[key]);
        if(duplicate.rowCount)return {kind:'duplicate'};
        const found=await client.query("SELECT ml.*,gi.serial_number,gi.gift_id,g.name AS gift_name FROM gift_marketplace_listings ml JOIN gift_inventory gi ON gi.id=ml.inventory_id JOIN gifts g ON g.id=gi.gift_id WHERE ml.id=$1 AND ml.status='active' FOR UPDATE OF ml,gi",[listingId]);
        const listing=found.rows[0];
        if(!listing)return {kind:'missing'};
        const sellerId=Number(listing.seller_id);
        if(sellerId===buyerId)return {kind:'own'};
        const price=Number(listing.price_stars);
        const debit=await client.query("UPDATE stars_wallets SET balance=balance-$1,total_spent=total_spent+$1,updated_at=CURRENT_TIMESTAMP::text WHERE user_id=$2 AND balance >= $1 RETURNING balance",[price,buyerId]);
        if(!debit.rowCount)return {kind:'funds'};
        await client.query('INSERT INTO stars_wallets (user_id,balance,total_earned,total_spent) VALUES ($1,0,0,0) ON CONFLICT (user_id) DO NOTHING',[sellerId]);
        const credit=await client.query("UPDATE stars_wallets SET balance=balance+$1,total_earned=total_earned+$1,updated_at=CURRENT_TIMESTAMP::text WHERE user_id=$2 RETURNING balance",[price,sellerId]);
        const buyerBalance=Number(debit.rows[0].balance);
        await client.query("INSERT INTO stars_ledger (user_id,amount,balance_after,tx_type,reference_id,idempotency_key,description,actor_id) VALUES ($1,$2,$3,'gift_buy',$4,$5,$6,$1)",[buyerId,-price,buyerBalance,'resale:'+listingId,key,'Bought '+listing.gift_name+' ('+listing.serial_number+') on Marketplace']);
        await client.query("INSERT INTO stars_ledger (user_id,amount,balance_after,tx_type,reference_id,idempotency_key,description,actor_id) VALUES ($1,$2,$3,'reward',$4,$5,$6,$7)",[sellerId,price,Number(credit.rows[0].balance),'resale_sale:'+listingId,'sale_'+key,'Sold '+listing.gift_name+' ('+listing.serial_number+') on Marketplace',buyerId]);
        await client.query("UPDATE gift_inventory SET owner_id=$1,sender_id=$2,is_opened=1,is_pinned=0,is_displayed_on_profile=1,sent_at=CURRENT_TIMESTAMP::text WHERE id=$3",[buyerId,sellerId,Number(listing.inventory_id)]);
        await client.query("UPDATE gift_marketplace_listings SET status='sold',sold_at=CURRENT_TIMESTAMP::text WHERE id=$1",[listingId]);
        await client.query("INSERT INTO gift_ownership_history (inventory_id,from_user_id,to_user_id,event_type,price_stars,note) VALUES ($1,$2,$3,'resale',$4,'Marketplace resale purchase')",[Number(listing.inventory_id),sellerId,buyerId,price]);
        await client.query("INSERT INTO notifications (user_id,type,title,body,data_json) VALUES ($1,'gift','Collectible Sold on Marketplace',$2,$3)",[sellerId,listing.gift_name+' ('+listing.serial_number+') sold for '+price+' ★!',JSON.stringify({inventoryId:Number(listing.inventory_id)})]);
        return {kind:'ok',balance:buyerBalance,inventoryId:Number(listing.inventory_id),sellerId};
      });
      if(out.kind==='duplicate')return res.status(409).json({error:'Duplicate transaction blocked.'});
      if(out.kind==='missing')return res.status(404).json({error:'Marketplace listing no longer available.'});
      if(out.kind==='own')return res.status(400).json({error:'You cannot buy your own listing.'});
      if(out.kind==='funds')return res.status(400).json({error:'Insufficient NEX Stars balance.'});
      sendPostgresToUser(Number(out.sellerId),'notification:new',{type:'gift',title:'Collectible Sold on Marketplace'});
      return res.json({success:true,balance:out.balance,inventoryId:out.inventoryId});
    }catch{return res.status(503).json({error:'Marketplace purchase failed.'});}
  });

  router.post('/gifts/inventory/:id/upgrade', async (req: AuthReq,res: Response) => {
    const userId=Number(req.authUser!.id),id=Number(req.params.id),key=String(req.body?.idempotencyKey||crypto.randomUUID()).slice(0,128);
    const customBackdrop=String(req.body?.backdrop||'').trim().slice(0,40),customFinish=String(req.body?.finish||'').trim().slice(0,40);
    const costs=[50,120,250],labels=['Tier I · Prismatic Polish','Tier II · Astral Holo','Tier III · Sovereign Mythic'];
    try{
      const out=await withPostgresTransaction(pool,async client=>{
        const duplicate=await client.query('SELECT id FROM stars_ledger WHERE idempotency_key=$1',[key]);
        if(duplicate.rowCount)return {kind:'duplicate'};
        const found=await client.query('SELECT gi.*,g.name AS gift_name FROM gift_inventory gi JOIN gifts g ON g.id=gi.gift_id WHERE gi.id=$1 AND gi.owner_id=$2 FOR UPDATE OF gi',[id,userId]);
        const inv=found.rows[0];if(!inv)return {kind:'missing'};
        const level=Number(inv.upgrade_level||0);if(level>=3)return {kind:'max'};
        const cost=costs[level],next=level+1;
        const debit=await client.query('UPDATE stars_wallets SET balance=balance-$1,total_spent=total_spent+$1,updated_at=CURRENT_TIMESTAMP::text WHERE user_id=$2 AND balance >= $1 RETURNING balance',[cost,userId]);
        if(!debit.rowCount)return {kind:'funds'};
        const attrs=parseJson(inv.attributes_json,{});
        const finish=customFinish||(next===3?'Sovereign Holo Diamond':next===2?'Iridescent Chrome':'Sapphire Crystal');
        const backdrop=customBackdrop||(next===3?'prismatic-halo':next===2?'golden-vault':'cyan-aurora');
        attrs.upgradeTier=labels[level];attrs.finish=finish;attrs.backdrop=backdrop;
        await client.query('UPDATE gift_inventory SET upgrade_level=$1,custom_finish=$2,custom_backdrop=$3,attributes_json=$4 WHERE id=$5',[next,finish,backdrop,JSON.stringify(attrs),id]);
        await client.query("INSERT INTO stars_ledger (user_id,amount,balance_after,tx_type,reference_id,idempotency_key,description,actor_id) VALUES ($1,$2,$3,'store_buy',$4,$5,$6,$1)",[userId,-cost,Number(debit.rows[0].balance),'upgrade:'+id,key,'Upgraded '+inv.gift_name+' ('+inv.serial_number+') to Tier '+next]);
        await client.query("INSERT INTO gift_ownership_history (inventory_id,from_user_id,to_user_id,event_type,price_stars,note) VALUES ($1,$2,$2,'upgrade',$3,$4)",[id,userId,cost,'Upgraded to '+labels[level]]);
        return {kind:'ok',upgradeLevel:next,balance:Number(debit.rows[0].balance)};
      });
      if(out.kind==='duplicate')return res.status(409).json({error:'Duplicate transaction blocked.'});
      if(out.kind==='missing')return res.status(404).json({error:'Collectible not found in your inventory.'});
      if(out.kind==='max')return res.status(400).json({error:'Collectible is already at maximum Sovereign Tier III.'});
      if(out.kind==='funds')return res.status(400).json({error:'Insufficient NEX Stars balance for upgrade.'});
      return res.json({success:true,upgradeLevel:out.upgradeLevel,balance:out.balance});
    }catch{return res.status(503).json({error:'Upgrade failed.'});}
  });

  router.post('/store/buy-item', async (req: AuthReq,res: Response) => {
    const userId=Number(req.authUser!.id),itemId=Number(req.body?.itemId),key=String(req.body?.idempotencyKey||crypto.randomUUID()).slice(0,128);
    if(!Number.isSafeInteger(itemId)||itemId<1)return res.status(400).json({error:'Invalid item ID.'});
    try{
      const out=await withPostgresTransaction(pool,async client=>{
        const duplicate=await client.query('SELECT id FROM stars_ledger WHERE idempotency_key=$1',[key]);
        if(duplicate.rowCount)return {kind:'duplicate'};
        const itemResult=await client.query('SELECT * FROM store_items WHERE id=$1 AND is_enabled=1 FOR UPDATE',[itemId]);
        const item=itemResult.rows[0];if(!item)return {kind:'missing'};
        if(Number(item.is_premium_only)&&!req.authUser!.is_premium)return {kind:'premium'};
        const owned=await client.query('SELECT 1 FROM user_purchases WHERE user_id=$1 AND item_id=$2',[userId,itemId]);
        if(owned.rowCount)return {kind:'owned'};
        const debit=await client.query('UPDATE stars_wallets SET balance=balance-$1,total_spent=total_spent+$1,updated_at=CURRENT_TIMESTAMP::text WHERE user_id=$2 AND balance >= $1 RETURNING balance',[Number(item.price_stars),userId]);
        if(!debit.rowCount)return {kind:'funds'};
        await client.query('INSERT INTO user_purchases (user_id,item_id) VALUES ($1,$2)',[userId,itemId]);
        await client.query("INSERT INTO stars_ledger (user_id,amount,balance_after,tx_type,reference_id,idempotency_key,description,actor_id) VALUES ($1,$2,$3,'store_buy',$4,$5,$6,$1)",[userId,-Number(item.price_stars),Number(debit.rows[0].balance),'item:'+itemId,key,'Unlocked "'+item.name+'"']);
        return {kind:'ok',balance:Number(debit.rows[0].balance)};
      });
      if(out.kind==='duplicate')return res.status(409).json({error:'Duplicate transaction blocked.'});
      if(out.kind==='missing')return res.status(404).json({error:'Store item not found.'});
      if(out.kind==='premium')return res.status(403).json({error:'Requires active NEX Premium subscription.'});
      if(out.kind==='owned')return res.status(409).json({error:'You already own this item.'});
      if(out.kind==='funds')return res.status(400).json({error:'Insufficient NEX Stars balance.'});
      return res.json({success:true,balance:out.balance});
    }catch{return res.status(503).json({error:'Purchase failed.'});}
  });

  router.post('/premium/activate-with-stars', async (req: AuthReq,res: Response) => {
    const userId=Number(req.authUser!.id),planId=Number(req.body?.planId),key=String(req.body?.idempotencyKey||crypto.randomUUID()).slice(0,128);
    try{
      const out=await withPostgresTransaction(pool,async client=>{
        const duplicate=await client.query('SELECT id FROM stars_ledger WHERE idempotency_key=$1',[key]);
        if(duplicate.rowCount)return {kind:'duplicate'};
        const found=await client.query('SELECT * FROM premium_plans WHERE id=$1 AND is_enabled=1 FOR UPDATE',[planId]);
        const plan=found.rows[0];if(!plan||!Number(plan.price_stars))return {kind:'plan'};
        const debit=await client.query('UPDATE stars_wallets SET balance=balance-$1,total_spent=total_spent+$1,updated_at=CURRENT_TIMESTAMP::text WHERE user_id=$2 AND balance >= $1 RETURNING balance',[Number(plan.price_stars),userId]);
        if(!debit.rowCount)return {kind:'funds'};
        await client.query("INSERT INTO stars_ledger (user_id,amount,balance_after,tx_type,reference_id,idempotency_key,description,actor_id) VALUES ($1,$2,$3,'store_buy',$4,$5,$6,$1)",[userId,-Number(plan.price_stars),Number(debit.rows[0].balance),'plan:'+plan.id,key,'Activated '+plan.name]);
        await client.query("INSERT INTO payment_transactions (user_id,provider,item_type,item_id,amount_uzs,status,provider_tx_id,idempotency_key) VALUES ($1,'stars_internal','premium_plan',$2,0,'verified',$3,$4)",[userId,Number(plan.id),'stars_'+key,'stars_plan_'+key]);
        const updated=await client.query("UPDATE users SET is_premium=1,premium_plan_id=$1,premium_expires_at=(GREATEST(COALESCE(premium_expires_at::timestamptz,NOW()),NOW()) + ($2::bigint * INTERVAL '1 day'))::text,updated_at=CURRENT_TIMESTAMP::text WHERE id=$3 RETURNING premium_expires_at",[Number(plan.id),Number(plan.duration_days),userId]);
        await client.query("INSERT INTO notifications (user_id,type,title,body,data_json) VALUES ($1,'premium','NEX Premium Activated','Your NEX Premium subscription is now active.','{}')",[userId]);
        return {kind:'ok',balance:Number(debit.rows[0].balance),expires:updated.rows[0].premium_expires_at};
      });
      if(out.kind==='duplicate')return res.status(409).json({error:'Duplicate transaction blocked.'});
      if(out.kind==='plan')return res.status(404).json({error:'Premium plan not found.'});
      if(out.kind==='funds')return res.status(400).json({error:'Insufficient NEX Stars balance.'});
      sendPostgresToUser(userId,'notification:new',{type:'premium',title:'NEX Premium Activated'});
      return res.json({success:true,balance:out.balance,premium_expires_at:out.expires});
    }catch{return res.status(503).json({error:'Activation failed.'});}
  });


  router.post('/gifts/purchase', async (req: AuthReq,res: Response) => {
    const userId=Number(req.authUser!.id),giftId=Number(req.body?.giftId),recipientId=req.body?.recipientId?Number(req.body.recipientId):null,targetChatId=req.body?.chatId?Number(req.body.chatId):null;
    const message=String(req.body?.message||'').trim().slice(0,240),anonymous=Boolean(req.body?.isAnonymous),key=String(req.body?.idempotencyKey||crypto.randomUUID()).slice(0,128);
    if(!Number.isSafeInteger(giftId)||giftId<1)return res.status(400).json({error:'Invalid gift ID.'});
    if(recipientId!==null&&(!Number.isSafeInteger(recipientId)||recipientId<1))return res.status(400).json({error:'Invalid recipient.'});
    try{
      const setting=await pool.query("SELECT value_json FROM platform_settings WHERE key='gifts_enabled'");
      if(setting.rows[0]&&!Boolean(parseJson(setting.rows[0].value_json,true)))return res.status(403).json({error:'Collectible gifting is currently disabled by administrators.'});
      if(recipientId&&recipientId!==userId){
        const recipient=await pool.query("SELECT id FROM users WHERE id=$1 AND status='approved'",[recipientId]);
        if(!recipient.rowCount)return res.status(404).json({error:'Recipient user not found.'});
      }
      const result=await withPostgresTransaction(pool,async client=>{
        const duplicate=await client.query('SELECT id FROM stars_ledger WHERE idempotency_key=$1',[key]);
        if(duplicate.rowCount)return {kind:'duplicate'};
        const giftResult=await client.query('SELECT * FROM gifts WHERE id=$1 AND is_enabled=1 AND is_admin_only=0 FOR UPDATE',[giftId]);
        const gift=giftResult.rows[0];if(!gift)return {kind:'gift'};
        if(gift.remaining_supply!==null&&Number(gift.remaining_supply)<=0)return {kind:'stock'};
        const debit=await client.query('UPDATE stars_wallets SET balance=balance-$1,total_spent=total_spent+$1,updated_at=CURRENT_TIMESTAMP::text WHERE user_id=$2 AND balance >= $1 RETURNING balance',[Number(gift.price_stars),userId]);
        if(!debit.rowCount)return {kind:'funds'};
        if(gift.remaining_supply!==null){
          const dec=await client.query('UPDATE gifts SET remaining_supply=remaining_supply-1 WHERE id=$1 AND remaining_supply>0 RETURNING id',[giftId]);
          if(!dec.rowCount)throw Object.assign(new Error('OUT_OF_STOCK'),{code:'OUT_OF_STOCK'});
        }
        await client.query('SELECT pg_advisory_xact_lock($1::bigint)',[giftId]);
        const count=await client.query('SELECT COUNT(*)::int AS c FROM gift_inventory WHERE gift_id=$1',[giftId]);
        const edition=Number(count.rows[0]?.c||0)+1,total=gift.total_supply===null?null:Number(gift.total_supply);
        const serial=total?('#'+String(edition).padStart(3,'0')+'/'+total):('#NX-'+giftId+String(edition).padStart(3,'0'));
        const attributes={collection:gift.collection_name||'Exclusive',model:gift.model_type||'prism',finish:gift.material_finish||'Sapphire Crystal',backdrop:gift.backdrop_style||'violet-nebula',animation:gift.animation_type||'spin',pattern:gift.pattern_type||'faceted',edition,accentColor:gift.accent_color||'#A855F7',secondaryColor:gift.secondary_color||'#22D3EE'};
        const ownerId=recipientId||userId;
        const inv=await client.query("INSERT INTO gift_inventory (gift_id,owner_id,sender_id,message,serial_number,is_opened,attributes_json,is_displayed_on_profile,is_anonymous,sent_at) VALUES ($1,$2,$3,$4,$5,$6,$7,1,$8,$9) RETURNING id",[giftId,ownerId,recipientId&&recipientId!==userId?userId:null,message,serial,recipientId&&recipientId!==userId?0:1,JSON.stringify(attributes),anonymous?1:0,recipientId?new Date().toISOString():null]);
        const inventoryId=Number(inv.rows[0].id),balance=Number(debit.rows[0].balance);
        await client.query("INSERT INTO gift_ownership_history (inventory_id,from_user_id,to_user_id,event_type,price_stars,note) VALUES ($1,$2,$3,$4,$5,$6)",[inventoryId,recipientId&&recipientId!==userId?userId:null,ownerId,recipientId&&recipientId!==userId?'gift':'mint',Number(gift.price_stars),recipientId&&recipientId!==userId?'Minted & gifted inside NEX':'Minted into personal collection']);
        await client.query("INSERT INTO stars_ledger (user_id,amount,balance_after,tx_type,reference_id,idempotency_key,description,actor_id) VALUES ($1,$2,$3,$4,$5,$6,$7,$1)",[userId,-Number(gift.price_stars),balance,recipientId&&recipientId!==userId?'gift_send':'gift_buy','inv:'+inventoryId,key,(recipientId&&recipientId!==userId?'Sent':'Purchased')+' gift "'+gift.name+'" ('+serial+')']);
        let chatId:number|null=null,msgId:number|null=null,giftMeta:any=null;
        if(recipientId&&recipientId!==userId){
          if(targetChatId){
            const chat=await client.query("SELECT c.id FROM chats c JOIN chat_members a ON a.chat_id=c.id AND a.user_id=$2 AND a.is_banned=0 JOIN chat_members b ON b.chat_id=c.id AND b.user_id=$3 AND b.is_banned=0 WHERE c.id=$1 AND c.type='private'",[targetChatId,userId,recipientId]);
            if(!chat.rowCount)throw Object.assign(new Error('TARGET_CHAT_INVALID'),{code:'TARGET_CHAT_INVALID'});
            chatId=Number(chat.rows[0].id);
          }else{
            const chat=await client.query("SELECT c.id FROM chats c JOIN chat_members a ON a.chat_id=c.id AND a.user_id=$1 AND a.is_banned=0 JOIN chat_members b ON b.chat_id=c.id AND b.user_id=$2 AND b.is_banned=0 WHERE c.type='private' ORDER BY c.id LIMIT 1",[userId,recipientId]);
            if(chat.rows[0])chatId=Number(chat.rows[0].id);
          }
          if(!chatId){
            const created=await client.query("INSERT INTO chats (type,title,created_by) VALUES ('private','',$1) RETURNING id",[userId]);
            chatId=Number(created.rows[0].id);
            await client.query("INSERT INTO chat_members (chat_id,user_id,role,can_post,can_delete) VALUES ($1,$2,'member',1,1),($1,$3,'member',1,1)",[chatId,userId,recipientId]);
          }
          giftMeta={giftId:Number(gift.id),inventoryId,ownerId:recipientId,serialNumber:serial,giftName:gift.name,description:gift.description,collectionName:gift.collection_name||'Exclusive',modelType:gift.model_type||'prism',materialFinish:gift.material_finish||'Sapphire Crystal',backdropStyle:gift.backdrop_style||'violet-nebula',animationType:gift.animation_type||'spin',patternType:gift.pattern_type||'faceted',accentColor:gift.accent_color||'#A855F7',secondaryColor:gift.secondary_color||'#22D3EE',rarity:gift.rarity,priceStars:Number(gift.price_stars),imageUrl:gift.image_url,emoji:gift.emoji_fallback,isAnonymous:anonymous,isOpened:false,attributes};
          const msg=await client.query("INSERT INTO messages (chat_id,sender_id,type,content,metadata_json) VALUES ($1,$2,'gift',$3,$4) RETURNING id,created_at",[chatId,userId,message||('Sent 3D Collectible: '+gift.name),JSON.stringify(giftMeta)]);
          msgId=Number(msg.rows[0].id);
          await client.query('UPDATE chats SET updated_at=CURRENT_TIMESTAMP::text WHERE id=$1',[chatId]);
        }
        let notification:any=null;
        if(recipientId&&recipientId!==userId){
          const notif=await client.query("INSERT INTO notifications (user_id,type,title,body,data_json) VALUES ($1,'gift','You Received a 3D Collectible Gift',$2,$3) RETURNING *",[recipientId,anonymous?'Someone sent you '+gift.name+' ('+serial+')!':String(req.authUser!.full_name)+' sent you '+gift.name+' ('+serial+')!',JSON.stringify({giftId:Number(gift.id),inventoryId,serialNumber:serial})]);
          notification=notif.rows[0];
        }
        return {kind:'ok',balance,inventoryId,serial,gift,chatId,msgId,giftMeta,notification};
      });
      if(result.kind==='duplicate')return res.status(409).json({error:'Duplicate transaction blocked.'});
      if(result.kind==='gift')return res.status(404).json({error:'Gift not found or unavailable.'});
      if(result.kind==='stock')return res.status(409).json({error:'Limited edition gift is sold out.'});
      if(result.kind==='funds')return res.status(400).json({error:'Insufficient NEX Stars balance.'});
      if(result.kind==='chat')return res.status(403).json({error:'Target chat is not available.'});
      if(result.notification)sendPostgresToUser(Number(recipientId),'notification:new',result.notification);
      if(result.chatId&&result.msgId)await sendPostgresToChatMembers(pool,Number(result.chatId),'message:new',{chatId:result.chatId,message:{id:result.msgId,chat_id:result.chatId,sender_id:userId,sender_name:req.authUser!.full_name,sender_username:req.authUser!.username,type:'gift',content:message||('Sent 3D Collectible: '+result.gift.name),metadata:result.giftMeta,reactions:[],created_at:new Date().toISOString()}});
      return res.status(201).json({success:true,balance:result.balance,inventoryId:result.inventoryId,serialNumber:result.serial,chatId:result.chatId});
    }catch(error:any){if(error?.code==='OUT_OF_STOCK')return res.status(409).json({error:'Limited edition gift is sold out.'});if(error?.code==='TARGET_CHAT_INVALID')return res.status(403).json({error:'Target chat is not available.'});return res.status(503).json({error:'Gift purchase failed.'});}
  });

  router.post('/gifts/send', async (req: AuthReq,res: Response) => {
    const userId=Number(req.authUser!.id),inventoryId=Number(req.body?.inventoryId),recipientId=Number(req.body?.recipientId);
    const message=String(req.body?.message||'').trim().slice(0,240),anonymous=Boolean(req.body?.isAnonymous);
    if(!Number.isSafeInteger(inventoryId)||inventoryId<1||!Number.isSafeInteger(recipientId)||recipientId<1||recipientId===userId)return res.status(400).json({error:'Invalid gift transfer request.'});
    try{
      const out=await withPostgresTransaction(pool,async client=>{
        const rec=await client.query("SELECT id FROM users WHERE id=$1 AND status='approved'",[recipientId]);if(!rec.rowCount)return {kind:'recipient'};
        const found=await client.query('SELECT gi.*,g.name,g.description,g.rarity,g.price_stars,g.image_url,g.emoji_fallback,g.collection_name,g.model_type,g.accent_color,g.secondary_color,g.material_finish,g.backdrop_style,g.animation_type,g.pattern_type FROM gift_inventory gi JOIN gifts g ON g.id=gi.gift_id WHERE gi.id=$1 AND gi.owner_id=$2 FOR UPDATE OF gi',[inventoryId,userId]);
        const inv=found.rows[0];if(!inv)return {kind:'missing'};
        await client.query("UPDATE gift_marketplace_listings SET status='cancelled' WHERE inventory_id=$1 AND status='active'",[inventoryId]);
        await client.query("UPDATE gift_inventory SET owner_id=$1,sender_id=$2,message=$3,is_anonymous=$4,is_opened=0,is_pinned=0,sent_at=CURRENT_TIMESTAMP::text WHERE id=$5",[recipientId,userId,message,anonymous?1:0,inventoryId]);
        await client.query("INSERT INTO gift_ownership_history (inventory_id,from_user_id,to_user_id,event_type,price_stars,note) VALUES ($1,$2,$3,'gift',0,'Transferred collectible in chat')",[inventoryId,userId,recipientId]);
        const chat=await client.query("SELECT c.id FROM chats c JOIN chat_members a ON a.chat_id=c.id AND a.user_id=$1 AND a.is_banned=0 JOIN chat_members b ON b.chat_id=c.id AND b.user_id=$2 AND b.is_banned=0 WHERE c.type='private' ORDER BY c.id LIMIT 1",[userId,recipientId]);
        let chatId=chat.rows[0]?Number(chat.rows[0].id):0;
        if(!chatId){const created=await client.query("INSERT INTO chats (type,title,created_by) VALUES ('private','',$1) RETURNING id",[userId]);chatId=Number(created.rows[0].id);await client.query("INSERT INTO chat_members (chat_id,user_id,role,can_post,can_delete) VALUES ($1,$2,'member',1,1),($1,$3,'member',1,1)",[chatId,userId,recipientId]);}
        const giftMeta={giftId:Number(inv.gift_id),inventoryId,ownerId:recipientId,serialNumber:inv.serial_number,giftName:inv.name,description:inv.description,collectionName:inv.collection_name||'Exclusive',modelType:inv.model_type||'prism',materialFinish:inv.custom_finish||inv.material_finish||'Sapphire Crystal',backdropStyle:inv.custom_backdrop||inv.backdrop_style||'violet-nebula',animationType:inv.animation_type||'spin',patternType:inv.pattern_type||'faceted',accentColor:inv.accent_color||'#A855F7',secondaryColor:inv.secondary_color||'#22D3EE',rarity:inv.rarity,priceStars:Number(inv.price_stars),imageUrl:inv.image_url,emoji:inv.emoji_fallback,isAnonymous:anonymous,isOpened:false,upgradeLevel:Number(inv.upgrade_level||0)};
        const msg=await client.query("INSERT INTO messages (chat_id,sender_id,type,content,metadata_json) VALUES ($1,$2,'gift',$3,$4) RETURNING id",[chatId,userId,message||('Sent 3D Collectible: '+inv.name),JSON.stringify(giftMeta)]);
        await client.query('UPDATE chats SET updated_at=CURRENT_TIMESTAMP::text WHERE id=$1',[chatId]);
        const notif=await client.query("INSERT INTO notifications (user_id,type,title,body,data_json) VALUES ($1,'gift','You Received a 3D Collectible Gift',$2,$3) RETURNING *",[recipientId,anonymous?'Someone sent you '+inv.name+' ('+inv.serial_number+')!':String(req.authUser!.full_name)+' sent you '+inv.name+' ('+inv.serial_number+')!',JSON.stringify({giftId:Number(inv.gift_id),inventoryId})]);
        return {kind:'ok',chatId,msgId:Number(msg.rows[0].id),giftMeta,notification:notif.rows[0],name:inv.name};
      });
      if(out.kind==='recipient')return res.status(404).json({error:'Recipient not found.'});
      if(out.kind==='missing')return res.status(404).json({error:'Gift not found in your inventory.'});
      sendPostgresToUser(recipientId,'notification:new',out.notification);
      await sendPostgresToChatMembers(pool,Number(out.chatId),'message:new',{chatId:out.chatId,message:{id:out.msgId,chat_id:out.chatId,sender_id:userId,sender_name:req.authUser!.full_name,sender_username:req.authUser!.username,type:'gift',content:message||('Sent 3D Collectible: '+out.name),metadata:out.giftMeta,reactions:[],created_at:new Date().toISOString()}});
      return res.json({success:true});
    }catch{return res.status(503).json({error:'Gift transfer failed.'});}
  });


  router.post('/telegram-orders', async (req: AuthReq,res: Response) => {
    const userId=Number(req.authUser!.id),itemType=String(req.body?.itemType||''),itemId=Number(req.body?.itemId);
    const key=String(req.body?.idempotencyKey||crypto.randomUUID()).slice(0,128),reason=String(req.body?.reason||'').trim().slice(0,500);
    if(!['stars_package','premium_plan'].includes(itemType)||!Number.isSafeInteger(itemId)||itemId<1||!key)return res.status(400).json({error:'Invalid purchase request.'});
    try{
      const result=await withPostgresTransaction(pool,async client=>{
        const table=itemType==='stars_package'?'stars_packages':'premium_plans';
        const itemResult=await client.query('SELECT * FROM '+table+' WHERE id=$1 AND is_enabled=1',[itemId]);
        const item=itemResult.rows[0];if(!item)return {kind:'missing'};
        const existing=await client.query('SELECT * FROM telegram_purchase_orders WHERE user_id=$1 AND idempotency_key=$2',[userId,key]);
        if(existing.rows[0])return {kind:'ok',order:existing.rows[0],item};
        const inserted=await client.query('INSERT INTO telegram_purchase_orders (user_id,item_type,item_id,item_name,amount_uzs,reason,idempotency_key) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *',[userId,itemType,itemId,item.name,Number(item.price_uzs),reason,key]);
        const order=inserted.rows[0],description=itemType==='stars_package'?(Number(item.stars_amount)+' NEX Stars'+(Number(item.bonus_stars)?' + '+Number(item.bonus_stars)+' bonus':'')):('NEX Premium: '+Number(item.duration_days)+' days');
        const buyer=await client.query('SELECT username FROM users WHERE id=$1',[userId]);
        const detail='#'+order.id+' · @'+(buyer.rows[0]?.username||'user')+' · '+description+' · '+Number(item.price_uzs).toLocaleString('en-US')+' UZS · Причина: '+(reason||'не указана');
        await client.query("INSERT INTO notifications (user_id,type,title,body,data_json) SELECT id,'telegram_purchase_order','Новая заявка на покупку',$1,$2 FROM users WHERE role IN ('admin','super_admin','moderator') AND status='approved'",[detail,JSON.stringify({orderId:Number(order.id),userId,itemType,itemId})]);
        return {kind:'ok',order,item};
      });
      if(result.kind==='missing')return res.status(404).json({error:'Selected package or plan not found.'});
      const description=itemType==='stars_package'?(Number(result.item.stars_amount)+' NEX Stars'+(Number(result.item.bonus_stars)?' + '+Number(result.item.bonus_stars)+' bonus':'')):('NEX Premium '+Number(result.item.duration_days)+' days');
      const buyerProfile=await pool.query('SELECT username FROM users WHERE id=$1',[userId]);
      const message='Здравствуйте! Хочу оформить заказ в NEX: '+description+'. Сумма: '+Number(result.item.price_uzs).toLocaleString('en-US')+' UZS. Заказ #'+result.order.id+'. Пользователь: @'+(buyerProfile.rows[0]?.username || 'user')+' (ID: '+userId+').';
      return res.status(201).json({success:true,orderId:Number(result.order.id),status:result.order.status,telegramUrl:'https://t.me/SkinPorts?text='+encodeURIComponent(message)});
    }catch{return res.status(503).json({error:'Purchase request could not be created.'});}
  });

  router.post('/payments/initiate', async (req: AuthReq,res: Response) => {
    const userId=Number(req.authUser!.id),provider=String(req.body?.provider||'').toLowerCase(),itemType=String(req.body?.itemType||''),itemId=Number(req.body?.itemId);
    const raw=req.body?.idempotencyKey,key=typeof raw==='string'&&raw.trim()?raw.trim():crypto.randomUUID();
    if(key.length>128)return res.status(400).json({error:'Idempotency key is too long.'});
    if(!['click','payme','paynet'].includes(provider))return res.status(400).json({error:'Unsupported payment provider.'});
    if(!['stars_package','premium_plan'].includes(itemType)||!Number.isSafeInteger(itemId)||itemId<1)return res.status(400).json({error:'Invalid payment item.'});
    try{
      const result=await withPostgresTransaction(pool,async client=>{
        const existing=await client.query('SELECT id,provider,item_type,item_id,amount_uzs,status FROM payment_transactions WHERE user_id=$1 AND idempotency_key=$2',[userId,key]);
        if(existing.rows[0]){
          const tx=existing.rows[0];
          if(tx.provider!==provider||tx.item_type!==itemType||Number(tx.item_id)!==itemId)return {kind:'conflict'};
          return {kind:'existing',tx};
        }
        const table=itemType==='stars_package'?'stars_packages':'premium_plans';
        const itemResult=await client.query('SELECT * FROM '+table+' WHERE id=$1 AND is_enabled=1',[itemId]);
        const item=itemResult.rows[0];if(!item)return {kind:'missing'};
        const config:Record<string,{configured:boolean,missing:string[],note:string}>={
          click:{configured:Boolean(process.env.CLICK_MERCHANT_ID&&process.env.CLICK_SERVICE_ID&&process.env.CLICK_SECRET_KEY),missing:['CLICK_MERCHANT_ID','CLICK_SERVICE_ID','CLICK_SECRET_KEY'],note:'Requires registered merchant contract and service approval from Click Uzbekistan.'},
          payme:{configured:Boolean(process.env.PAYME_MERCHANT_ID&&process.env.PAYME_SECRET_KEY),missing:['PAYME_MERCHANT_ID','PAYME_SECRET_KEY'],note:'Requires active Payme Business merchant ID and Subscribe/Merchant API approval.'},
          paynet:{configured:Boolean(process.env.PAYNET_MERCHANT_ID&&process.env.PAYNET_SECRET_KEY),missing:['PAYNET_MERCHANT_ID','PAYNET_SECRET_KEY'],note:'Requires active Paynet merchant onboarding and callback secret.'}
        };
        const info=config[provider],status=info.configured?'pending':'awaiting_provider_credentials',error=info.configured?'':'Merchant credentials missing ('+info.missing.join(', ')+'). '+info.note;
        const inserted=await client.query('INSERT INTO payment_transactions (user_id,provider,item_type,item_id,amount_uzs,status,idempotency_key,error_message) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id,provider,item_type,item_id,amount_uzs,status',[userId,provider,itemType,itemId,Number(item.price_uzs),status,key,error]);
        return {kind:'new',tx:inserted.rows[0],info};
      });
      if(result.kind==='conflict')return res.status(409).json({error:'Idempotency key was already used for a different order.'});
      if(result.kind==='missing')return res.status(404).json({error:'Selected package or plan not found.'});
      const tx=result.tx;
      if(result.kind==='existing')return res.status(200).json({transactionId:Number(tx.id),status:tx.status,provider:tx.provider,amountUzs:Number(tx.amount_uzs),reused:true});
      const providerInfo=(result as any).info;
      if(!providerInfo.configured)return res.status(424).json({transactionId:Number(tx.id),status:'awaiting_provider_credentials',provider,amountUzs:Number(tx.amount_uzs),missingCredentials:providerInfo.missing,error:tx.error_message});
      let checkoutUrl='';
      if(provider==='click')checkoutUrl='https://my.click.uz/services/pay?service_id='+encodeURIComponent(process.env.CLICK_SERVICE_ID!)+'&merchant_id='+encodeURIComponent(process.env.CLICK_MERCHANT_ID!)+'&amount='+Number(tx.amount_uzs)+'&transaction_param='+Number(tx.id);
      else if(provider==='payme')checkoutUrl='https://checkout.paycom.uz/'+Buffer.from('m='+process.env.PAYME_MERCHANT_ID+';ac.order_id='+Number(tx.id)+';a='+Number(tx.amount_uzs)*100).toString('base64');
      else checkoutUrl='https://app.paynet.uz/pay?merchant_id='+encodeURIComponent(process.env.PAYNET_MERCHANT_ID!)+'&order_id='+Number(tx.id)+'&amount='+Number(tx.amount_uzs);
      return res.status(201).json({transactionId:Number(tx.id),status:'pending',provider,amountUzs:Number(tx.amount_uzs),checkoutUrl});
    }catch{return res.status(503).json({error:'Payment could not be initiated.'});}
  });

  return router;
}
