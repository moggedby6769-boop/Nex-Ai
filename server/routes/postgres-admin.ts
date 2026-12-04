/**
 * Core PostgreSQL administrator endpoints: dashboard, registrations, moderation,
 * platform settings and reports. Isolated until the full admin surface is ported.
 */
import { Router, type Request, type Response } from 'express';
import type { Pool } from 'pg';
import { createPostgresRequireAdmin, createPostgresRequireSeniorAdmin } from '../postgres-security.ts';
import { withPostgresTransaction } from '../postgres.ts';

type AdminReq = Request & { authUser?: any };
function parsePlatformValue(raw: unknown) {
  try { return typeof raw === 'string' ? JSON.parse(raw) : raw; } catch { return raw; }
}
async function audit(client: any, adminId: number, action: string, targetType: string, targetId: string | number, details: unknown, ip: string) {
  await client.query(
    'INSERT INTO admin_audit_logs (admin_id,action,target_type,target_id,details_json,ip_address) VALUES ($1,$2,$3,$4,$5,$6)',
    [adminId,action,targetType,String(targetId),JSON.stringify(details ?? {}),ip || ''],
  );
}

export function createPostgresAdminRouter(pool: Pool) {
  const router = Router();
  router.use(createPostgresRequireAdmin(pool));

  router.get('/overview', async (_req: AdminReq, res: Response) => {
    try {
      const q = await Promise.all([
        pool.query("SELECT COUNT(*)::int AS total,COUNT(*) FILTER (WHERE status='approved' AND last_seen_at::timestamptz > NOW()-INTERVAL '7 days')::int AS active,COUNT(*) FILTER (WHERE status='pending')::int AS pending,COUNT(*) FILTER (WHERE status='banned')::int AS banned,COUNT(*) FILTER (WHERE status='suspended')::int AS suspended,COUNT(*) FILTER (WHERE created_at::timestamptz > NOW()-INTERVAL '1 day')::int AS new_24h,COUNT(*) FILTER (WHERE is_premium=1)::int AS premium FROM users"),
        pool.query("SELECT COUNT(*)::int AS messages FROM messages WHERE deleted_for_all=0"),
        pool.query("SELECT COUNT(*) FILTER (WHERE type='group')::int AS groups,COUNT(*) FILTER (WHERE type='channel')::int AS channels FROM chats"),
        pool.query("SELECT COUNT(*)::int AS stories FROM stories WHERE is_archived=0"),
        pool.query("SELECT COUNT(*)::int AS tx,COALESCE(SUM(GREATEST(amount,0)),0)::bigint AS granted,COALESCE(SUM(ABS(LEAST(amount,0))),0)::bigint AS spent FROM stars_ledger"),
        pool.query("SELECT COUNT(*)::int AS purchases FROM gift_inventory"),
        pool.query("SELECT COUNT(*)::int AS payments,COUNT(*) FILTER (WHERE status='verified')::int AS verified,COUNT(*) FILTER (WHERE status='pending')::int AS pending,COUNT(*) FILTER (WHERE status='refunded')::int AS refunded,COALESCE(SUM(amount_uzs) FILTER (WHERE status='verified'),0)::bigint AS revenue FROM payment_transactions"),
        pool.query("SELECT COUNT(*)::int AS open FROM reports WHERE status IN ('open','reviewing')"),
        pool.query("SELECT COUNT(*)::int AS pending FROM password_resets WHERE status='pending'"),
        pool.query("SELECT COUNT(*)::int AS catalog FROM gifts WHERE is_enabled=1"),
        pool.query("SELECT COUNT(*)::int AS listings FROM gift_marketplace_listings WHERE status='active'"),
        pool.query("SELECT COALESCE(SUM(balance),0)::bigint AS circulation FROM stars_wallets"),
        pool.query("SELECT COUNT(*)::int AS giveaways FROM giveaways"),
      ]);
      const u=q[0].rows[0], pay=q[6].rows[0], ledger=q[4].rows[0];
      return res.json({overview:{
        totalUsers:Number(u.total),activeUsers:Number(u.active),pendingRegistrations:Number(u.pending),
        bannedUsers:Number(u.banned),suspendedUsers:Number(u.suspended),newRegistrations24h:Number(u.new_24h),
        totalMessages:Number(q[1].rows[0].messages),groupsCount:Number(q[2].rows[0].groups),channelsCount:Number(q[2].rows[0].channels),
        storiesCount:Number(q[3].rows[0].stories),premiumSubscribers:Number(u.premium),
        starsTransactions:Number(ledger.tx),starsVolumeGranted:Number(ledger.granted),starsVolumeSpent:Number(ledger.spent),
        giftPurchases:Number(q[5].rows[0].purchases),giftsIssued:Number(q[5].rows[0].purchases),
        paymentsCount:Number(pay.payments),paymentStats:{totalPayments:Number(pay.payments),verifiedPayments:Number(pay.verified),pendingPayments:Number(pay.pending),refundedPayments:Number(pay.refunded),totalRevenueUzs:Number(pay.revenue)},
        openReports:Number(q[7].rows[0].open),pendingResets:Number(q[8].rows[0].pending),
        totalGiftsCatalog:Number(q[9].rows[0].catalog),activeMarketplaceListings:Number(q[10].rows[0].listings),
        starsCirculation:Number(q[11].rows[0].circulation),giveawaysCount:Number(q[12].rows[0].giveaways),
      }});
    } catch { return res.status(503).json({error:'Administrator overview is temporarily unavailable.'}); }
  });

  router.get('/registrations-history', async (_req: AdminReq,res: Response) => {
    try {
      const result=await pool.query(
        "SELECT u.id,u.phone,u.username,u.full_name,u.avatar_url,u.role,u.status,u.created_at,u.last_login_at,"+
        "(SELECT mh.action FROM moderation_history mh WHERE mh.user_id=u.id ORDER BY mh.created_at DESC,mh.id DESC LIMIT 1) AS last_action,"+
        "(SELECT mh.created_at FROM moderation_history mh WHERE mh.user_id=u.id ORDER BY mh.created_at DESC,mh.id DESC LIMIT 1) AS last_action_at,"+
        "(SELECT a.username FROM moderation_history mh LEFT JOIN users a ON a.id=mh.admin_id WHERE mh.user_id=u.id ORDER BY mh.created_at DESC,mh.id DESC LIMIT 1) AS action_by "+
        "FROM users u WHERE u.role='user' ORDER BY u.created_at DESC LIMIT 300",
      );
      return res.json({registrations:result.rows.map(row=>({...row,id:Number(row.id)}))});
    } catch { return res.status(503).json({error:'Registration history is temporarily unavailable.'}); }
  });

  router.get('/users', async (req: AdminReq,res: Response) => {
    const query=String(req.query.q||'').trim().slice(0,100);
    const status=String(req.query.status||'').trim();
    const values:any[]=[];
    let where='WHERE 1=1';
    if(['pending','approved','rejected','suspended','banned'].includes(status)){values.push(status);where+=' AND u.status=$'+values.length;}
    if(query){values.push('%'+query.replace(/^@/,'')+'%');where+=' AND (u.full_name ILIKE $'+values.length+' OR u.username ILIKE $'+values.length+' OR u.phone ILIKE $'+values.length+')';}
    try {
      const result=await pool.query(
        "SELECT u.id,u.phone,u.username,u.full_name,u.bio,u.avatar_url,u.role,u.status,u.is_verified,u.is_premium,"+
        "u.premium_expires_at,u.last_seen_at,u.last_login_at,u.suspended_until,u.suspension_reason,u.created_at,"+
        "COALESCE(sw.balance,0)::bigint AS stars_balance,(SELECT COUNT(*)::int FROM gift_inventory gi WHERE gi.owner_id=u.id) AS gifts_count "+
        "FROM users u LEFT JOIN stars_wallets sw ON sw.user_id=u.id "+where+
        " ORDER BY CASE u.status WHEN 'pending' THEN 0 ELSE 1 END,u.created_at DESC LIMIT 200",values);
      return res.json({users:result.rows.map(row=>({...row,id:Number(row.id),is_verified:Boolean(row.is_verified),is_premium:Boolean(row.is_premium),stars_balance:Number(row.stars_balance),gifts_count:Number(row.gifts_count)}))});
    } catch { return res.status(503).json({error:'User list is temporarily unavailable.'}); }
  });

  router.post('/users/:id/approve', async (req: AdminReq,res: Response) => {
    const adminId=Number(req.authUser!.id), targetId=Number(req.params.id);
    try {
      const result=await withPostgresTransaction(pool,async client=>{
        const target=await client.query('SELECT username,status FROM users WHERE id=$1 FOR UPDATE',[targetId]);
        if(!target.rows[0])return 'missing';
        if(target.rows[0].status!=='pending')return 'conflict';
        await client.query("UPDATE users SET status='approved',suspended_until=NULL,suspension_reason='',updated_at=NOW()::text WHERE id=$1",[targetId]);
        await client.query("INSERT INTO moderation_history (user_id,admin_id,action,reason) VALUES ($1,$2,'approved','Registration approved')",[targetId,adminId]);
        await audit(client,adminId,'user_approved','user',targetId,{username:target.rows[0].username},req.ip||'');
        await client.query("INSERT INTO notifications (user_id,type,title,body,data_json) VALUES ($1,'account_status','Account Approved','Your NEX registration has been approved. Welcome!','{}')",[targetId]);
        return 'ok';
      });
      if(result==='missing')return res.status(404).json({error:'User not found.'});
      if(result==='conflict')return res.status(409).json({error:'This registration request is no longer pending.'});
      return res.json({success:true});
    } catch { return res.status(503).json({error:'Registration could not be approved.'}); }
  });

  router.post('/users/:id/reject', async (req: AdminReq,res: Response) => {
    const adminId=Number(req.authUser!.id), targetId=Number(req.params.id);
    try {
      const result=await withPostgresTransaction(pool,async client=>{
        const target=await client.query('SELECT username,role,status FROM users WHERE id=$1 FOR UPDATE',[targetId]);
        if(!target.rows[0])return 'missing';
        if(target.rows[0].role==='super_admin')return 'protected';
        if(target.rows[0].status!=='pending')return 'conflict';
        await client.query("UPDATE users SET status='rejected',updated_at=NOW()::text WHERE id=$1",[targetId]);
        await client.query("INSERT INTO moderation_history (user_id,admin_id,action,reason) VALUES ($1,$2,'rejected','Registration rejected')",[targetId,adminId]);
        await audit(client,adminId,'user_rejected','user',targetId,{username:target.rows[0].username},req.ip||'');
        return 'ok';
      });
      if(result==='missing')return res.status(404).json({error:'User not found.'});
      if(result==='protected')return res.status(403).json({error:'Cannot reject super administrator.'});
      if(result==='conflict')return res.status(409).json({error:'This registration request is no longer pending.'});
      return res.json({success:true});
    } catch { return res.status(503).json({error:'Registration could not be rejected.'}); }
  });

  router.post('/users/:id/status', async (req: AdminReq,res: Response) => {
    const adminId=Number(req.authUser!.id), targetId=Number(req.params.id);
    const status=String(req.body?.status||'');
    const rawHours=Number(req.body?.durationHours);
    const reason=String(req.body?.reason||'').trim().slice(0,300);
    if(!['approved','suspended','banned'].includes(status))return res.status(400).json({error:'Invalid status.'});
    const duration=status==='suspended'&&Number.isFinite(rawHours)&&rawHours>0?Math.min(24*365,Math.round(rawHours)):null;
    const finalReason=reason||(status==='approved'?'Account restored by administrator':status==='suspended'?'Temporary suspension':'Permanent ban');
    try {
      const result=await withPostgresTransaction(pool,async client=>{
        const target=await client.query('SELECT role,username FROM users WHERE id=$1 FOR UPDATE',[targetId]);
        if(!target.rows[0])return {kind:'missing'};
        if(target.rows[0].role==='super_admin')return {kind:'protected'};
        let expiresAt:string|null=null;
        if(status==='suspended'&&duration){
          const updated=await client.query("UPDATE users SET status='suspended',suspended_until=(NOW()+($1::bigint*INTERVAL '1 hour'))::text,suspension_reason=$2,updated_at=NOW()::text WHERE id=$3 RETURNING suspended_until",[duration,finalReason,targetId]);
          expiresAt=updated.rows[0].suspended_until;
        }else if(status==='approved'){
          await client.query("UPDATE users SET status='approved',suspended_until=NULL,suspension_reason='',updated_at=NOW()::text WHERE id=$1",[targetId]);
        }else{
          await client.query('UPDATE users SET status=$1,suspended_until=NULL,suspension_reason=$2,updated_at=NOW()::text WHERE id=$3',[status,finalReason,targetId]);
        }
        if(status==='suspended'||status==='banned')await client.query('UPDATE sessions SET revoked_at=NOW()::text WHERE user_id=$1 AND revoked_at IS NULL',[targetId]);
        const action=status==='approved'?'unbanned':status==='suspended'?'suspended':'banned';
        await client.query('INSERT INTO moderation_history (user_id,admin_id,action,reason,duration_hours,expires_at) VALUES ($1,$2,$3,$4,$5,$6)',[targetId,adminId,action,finalReason,duration,expiresAt]);
        await audit(client,adminId,'user_status_'+status,'user',targetId,{username:target.rows[0].username,reason:finalReason,durationHours:duration,expiresAt},req.ip||'');
        if(status==='approved')await client.query("INSERT INTO notifications (user_id,type,title,body,data_json) VALUES ($1,'account_status','Account Restored','Your NEX account access has been restored.','{}')",[targetId]);
        return {kind:'ok',expiresAt};
      });
      if(result.kind==='missing')return res.status(404).json({error:'User not found.'});
      if(result.kind==='protected')return res.status(403).json({error:'Cannot suspend or ban super administrator.'});
      return res.json({success:true,status,suspended_until:result.expiresAt||null});
    } catch { return res.status(503).json({error:'Account status could not be updated.'}); }
  });

  router.post('/users/:id/verify', async (req: AdminReq,res: Response) => {
    const targetId=Number(req.params.id), verified=req.body?.verified!==false;
    try {
      const result=await pool.query('UPDATE users SET is_verified=$1,updated_at=NOW()::text WHERE id=$2 RETURNING id',[verified?1:0,targetId]);
      if(!result.rowCount)return res.status(404).json({error:'User not found.'});
      await pool.query('INSERT INTO admin_audit_logs (admin_id,action,target_type,target_id,details_json,ip_address) VALUES ($1,$2,$3,$4,$5,$6)',[Number(req.authUser!.id),'user_verification','user',String(targetId),JSON.stringify({verified}),req.ip||'']);
      return res.json({success:true,is_verified:verified});
    } catch { return res.status(503).json({error:'Verification status could not be changed.'}); }
  });

  router.post('/users/:id/role', createPostgresRequireSeniorAdmin(pool), async (req: AdminReq,res: Response) => {
    const targetId=Number(req.params.id), role=String(req.body?.role||'');
    if(!['user','moderator','admin'].includes(role))return res.status(400).json({error:'Invalid role.'});
    try {
      const result=await pool.query("UPDATE users SET role=$1,updated_at=NOW()::text WHERE id=$2 AND role <> 'super_admin' RETURNING id",[role,targetId]);
      if(!result.rowCount)return res.status(404).json({error:'User not found or protected.'});
      await pool.query("INSERT INTO admin_audit_logs (admin_id,action,target_type,target_id,details_json,ip_address) VALUES ($1,'user_role_changed','user',$2,$3,$4)",[Number(req.authUser!.id),String(targetId),JSON.stringify({role}),req.ip||'']);
      return res.json({success:true,role});
    } catch { return res.status(503).json({error:'Role could not be updated.'}); }
  });

  router.get('/settings', async (_req: AdminReq,res: Response) => {
    try {
      const result=await pool.query('SELECT key,value_json FROM platform_settings ORDER BY key');
      return res.json({settings:Object.fromEntries(result.rows.map(row=>[row.key,parsePlatformValue(row.value_json)]))});
    } catch { return res.status(503).json({error:'Platform settings are unavailable.'}); }
  });

  router.patch('/settings', createPostgresRequireSeniorAdmin(pool), async (req: AdminReq,res: Response) => {
    const updates=req.body?.settings;
    if(!updates||typeof updates!=='object'||Array.isArray(updates))return res.status(400).json({error:'Settings object is required.'});
    try {
      await withPostgresTransaction(pool,async client=>{
        for(const [key,value] of Object.entries(updates)){
          if(!/^[a-zA-Z0-9_.-]{1,100}$/.test(key))continue;
          await client.query('INSERT INTO platform_settings (key,value_json,updated_at) VALUES ($1,$2,NOW()::text) ON CONFLICT (key) DO UPDATE SET value_json=EXCLUDED.value_json,updated_at=NOW()::text',[key,JSON.stringify(value)]);
        }
        await audit(client,Number(req.authUser!.id),'platform_settings_updated','platform','settings',{keys:Object.keys(updates)},req.ip||'');
      });
      return res.json({success:true});
    } catch { return res.status(503).json({error:'Platform settings could not be saved.'}); }
  });

  router.get('/reports', async (_req: AdminReq,res: Response) => {
    try {
      const result=await pool.query("SELECT r.*,u.full_name AS reporter_name,u.username AS reporter_username FROM reports r JOIN users u ON u.id=r.reporter_id ORDER BY CASE r.status WHEN 'open' THEN 0 WHEN 'reviewing' THEN 1 ELSE 2 END,r.created_at DESC LIMIT 300");
      return res.json({reports:result.rows});
    } catch { return res.status(503).json({error:'Reports are temporarily unavailable.'}); }
  });

  router.post('/reports/:id/resolve', async (req: AdminReq,res: Response) => {
    const id=Number(req.params.id), action=String(req.body?.action||'resolved');
    if(!['resolved','dismissed','reviewing'].includes(action))return res.status(400).json({error:'Invalid report action.'});
    try {
      const result=await pool.query('UPDATE reports SET status=$1,resolved_by=$2,resolved_at=NOW()::text WHERE id=$3 RETURNING id',[action,Number(req.authUser!.id),id]);
      if(!result.rowCount)return res.status(404).json({error:'Report not found.'});
      return res.json({success:true,status:action});
    } catch { return res.status(503).json({error:'Report could not be updated.'}); }
  });


  // Teacher dashboard: student progress, study sessions and quiz events.
  router.get('/quiz/students', async (_req: AdminReq,res: Response) => {
    try {
      const result=await pool.query(
        "SELECT u.id,u.full_name,u.username,u.avatar_url,u.status,u.last_seen_at,"+
        "qp.xp,qp.completed,qp.streak,qp.unlocked_level,qp.correct,qp.total,qp.activity_json,"+
        "qp.updated_at AS quiz_updated_at,qp.last_activity_at,"+
        "COALESCE((SELECT SUM(qs.seconds_active) FROM quiz_sessions qs WHERE qs.user_id=u.id),0)::bigint AS study_seconds,"+
        "(SELECT COUNT(*)::int FROM quiz_messages qm WHERE qm.user_id=u.id AND qm.is_read=0) AS unread_messages "+
        "FROM users u LEFT JOIN quiz_progress qp ON qp.user_id=u.id "+
        "WHERE u.status='approved' AND u.role='user' ORDER BY COALESCE(qp.updated_at,u.last_seen_at) DESC LIMIT 300");
      return res.json({students:result.rows.map(row=>{let activity:any={};try{activity=JSON.parse(row.activity_json||'{}')}catch{};const t=Date.parse(String(row.last_activity_at||''));return {...row,id:Number(row.id),xp:Number(row.xp||0),completed:Number(row.completed||0),streak:Number(row.streak||0),unlocked_level:Number(row.unlocked_level||0),correct:Number(row.correct||0),total:Number(row.total||0),study_seconds:Number(row.study_seconds||0),unread_messages:Number(row.unread_messages||0),activity,quiz_active:Number.isFinite(t)&&Date.now()-t<45000,online:false};})});
    } catch { return res.status(503).json({error:'Student activity is temporarily unavailable.'}); }
  });

  router.get('/quiz/students/:id/activity', async (req: AdminReq,res: Response) => {
    const studentId=Number(req.params.id);
    if(!Number.isInteger(studentId)||studentId<=0)return res.status(400).json({error:'Invalid student.'});
    try {
      const student=await pool.query("SELECT id,full_name,username FROM users WHERE id=$1 AND role='user'",[studentId]);
      if(!student.rows[0])return res.status(404).json({error:'Student not found.'});
      const [sessions,events,totals,seconds]=await Promise.all([
        pool.query("SELECT id,started_at,last_seen_at,ended_at,seconds_active,(ended_at IS NULL AND last_seen_at::timestamptz>NOW()-INTERVAL '45 seconds') AS active FROM quiz_sessions WHERE user_id=$1 ORDER BY started_at DESC LIMIT 30",[studentId]),
        pool.query("SELECT id,session_id,event_type,level_name,topic,question,selected_answer,correct_answer,is_correct,detail,created_at FROM quiz_events WHERE user_id=$1 ORDER BY id DESC LIMIT 150",[studentId]),
        pool.query("SELECT COUNT(*)::int AS events,COUNT(*) FILTER (WHERE event_type='answer')::int AS answers,COUNT(*) FILTER (WHERE event_type='answer' AND is_correct=1)::int AS correct,COUNT(*) FILTER (WHERE event_type='answer' AND is_correct=0)::int AS wrong,COUNT(*) FILTER (WHERE event_type='lesson_complete')::int AS lessons FROM quiz_events WHERE user_id=$1",[studentId]),
        pool.query("SELECT COALESCE(SUM(seconds_active),0)::bigint AS seconds FROM quiz_sessions WHERE user_id=$1",[studentId]),
      ]);
      const total=totals.rows[0], sec=Number(seconds.rows[0].seconds||0);
      return res.json({student:student.rows[0],sessions:sessions.rows,events:events.rows,totals:{...total,seconds:sec,minutes:Math.round(sec/60)}});
    } catch { return res.status(503).json({error:'Student activity is temporarily unavailable.'}); }
  });

  router.post('/quiz/students/:id/message', async (req: AdminReq,res: Response) => {
    const studentId=Number(req.params.id),title=String(req.body?.title||'Message from your teacher').trim().slice(0,90)||'Message from your teacher',body=String(req.body?.body||'').trim().slice(0,1200);
    if(!Number.isInteger(studentId)||studentId<=0||!body)return res.status(400).json({error:'Choose a student and enter a message.'});
    try {
      const result=await withPostgresTransaction(pool,async client=>{
        const student=await client.query("SELECT id FROM users WHERE id=$1 AND status='approved' AND role='user'",[studentId]);
        if(!student.rows[0])return null;
        const message=await client.query('INSERT INTO quiz_messages (user_id,admin_id,title,body) VALUES ($1,$2,$3,$4) RETURNING id,created_at',[studentId,Number(req.authUser!.id),title,body]);
        const row=message.rows[0];
        const notification=await client.query("INSERT INTO notifications (user_id,type,title,body,data_json) VALUES ($1,'quiz_message',$2,$3,$4) RETURNING id,created_at",[studentId,title,body,JSON.stringify({quizMessageId:Number(row.id)})]);
        await audit(client,Number(req.authUser!.id),'quiz_teacher_message','user',studentId,{messageId:Number(row.id)},req.ip||'');
        return {message:{id:Number(row.id),title,body,created_at:row.created_at},notification:notification.rows[0]};
      });
      if(!result)return res.status(404).json({error:'Student not found.'});
      return res.json({ok:true,message:result.message});
    } catch { return res.status(503).json({error:'Teacher message could not be sent.'}); }
  });

  router.get('/moderation-history', async (_req: AdminReq,res: Response) => {
    try {
      const result=await pool.query("SELECT mh.*,u.username AS user_username,u.full_name AS user_name,u.status AS current_status,a.username AS actor_username,a.full_name AS actor_name FROM moderation_history mh JOIN users u ON u.id=mh.user_id LEFT JOIN users a ON a.id=mh.admin_id ORDER BY mh.created_at DESC,mh.id DESC LIMIT 100");
      return res.json({history:result.rows});
    } catch { return res.status(503).json({error:'Moderation history is unavailable.'}); }
  });

  router.get('/users/:id/details', async (req: AdminReq,res: Response) => {
    const targetId=Number(req.params.id);
    if(!Number.isInteger(targetId)||targetId<=0)return res.status(400).json({error:'Invalid user ID.'});
    try {
      const [user,messages,chats,stories,contacts,sessions,ledger,moderation,gifts]=await Promise.all([
        pool.query("SELECT u.id,u.phone,u.username,u.full_name,u.bio,u.avatar_url,u.role,u.status,u.is_verified,u.is_premium,u.premium_expires_at,u.last_seen_at,u.last_login_at,u.suspended_until,u.suspension_reason,u.created_at,(length(u.password_hash)>0) AS has_password,COALESCE(sw.balance,0)::bigint AS stars_balance,COALESCE(sw.total_earned,0)::bigint AS total_earned,COALESCE(sw.total_spent,0)::bigint AS total_spent FROM users u LEFT JOIN stars_wallets sw ON sw.user_id=u.id WHERE u.id=$1",[targetId]),
        pool.query("SELECT COUNT(*)::int AS c FROM messages WHERE sender_id=$1",[targetId]),
        pool.query("SELECT COUNT(*)::int AS c FROM chat_members WHERE user_id=$1 AND is_banned=0",[targetId]),
        pool.query("SELECT COUNT(*)::int AS c FROM stories WHERE user_id=$1",[targetId]),
        pool.query("SELECT COUNT(*)::int AS c FROM contacts WHERE user_id=$1",[targetId]),
        pool.query("SELECT COUNT(*)::int AS c FROM sessions WHERE user_id=$1 AND revoked_at IS NULL AND expires_at::timestamptz>NOW()",[targetId]),
        pool.query("SELECT * FROM stars_ledger WHERE user_id=$1 ORDER BY created_at DESC LIMIT 12",[targetId]),
        pool.query("SELECT mh.*,a.username AS actor_username,a.full_name AS actor_name FROM moderation_history mh LEFT JOIN users a ON a.id=mh.admin_id WHERE mh.user_id=$1 ORDER BY mh.created_at DESC,mh.id DESC LIMIT 30",[targetId]),
        pool.query("SELECT gi.*,g.name,g.rarity,g.price_stars,g.collection_name,g.model_type,g.accent_color,s.username AS sender_username FROM gift_inventory gi JOIN gifts g ON g.id=gi.gift_id LEFT JOIN users s ON s.id=gi.sender_id WHERE gi.owner_id=$1 ORDER BY gi.purchased_at DESC LIMIT 20",[targetId]),
      ]);
      if(!user.rows[0])return res.status(404).json({error:'User not found.'});
      const u=user.rows[0];
      return res.json({user:{...u,id:Number(u.id),is_verified:Boolean(u.is_verified),is_premium:Boolean(u.is_premium),hasPassword:Boolean(u.has_password),activeSessionsCount:Number(sessions.rows[0].c)},activity:{messagesCount:Number(messages.rows[0].c),chatsCount:Number(chats.rows[0].c),storiesCount:Number(stories.rows[0].c),contactsCount:Number(contacts.rows[0].c)},moderationHistory:moderation.rows,recentLedger:ledger.rows,gifts:gifts.rows});
    } catch { return res.status(503).json({error:'User details are temporarily unavailable.'}); }
  });

  router.post('/users/:id/reset-password', createPostgresRequireSeniorAdmin(pool), async (req: AdminReq,res: Response) => {
    const targetId=Number(req.params.id),newPassword=String(req.body?.newPassword||''),reason=String(req.body?.reason||'Administrator security password reset').trim().slice(0,240)||'Administrator security password reset';
    if(!Number.isInteger(targetId)||targetId<=0)return res.status(400).json({error:'Invalid user ID.'});
    if(newPassword.length<6||newPassword.length>128)return res.status(400).json({error:'New password must be 6–128 characters.'});
    try {
      const { hashPassword }=await import('../password.ts');
      const result=await withPostgresTransaction(pool,async client=>{
        const target=await client.query('SELECT id,role,username FROM users WHERE id=$1 FOR UPDATE',[targetId]);
        if(!target.rows[0])return 'missing';
        if(target.rows[0].role==='super_admin'&&targetId!==Number(req.authUser!.id))return 'protected';
        await client.query('UPDATE users SET password_hash=$1,updated_at=NOW()::text WHERE id=$2',[hashPassword(newPassword),targetId]);
        await client.query('UPDATE sessions SET revoked_at=NOW()::text WHERE user_id=$1 AND revoked_at IS NULL',[targetId]);
        await client.query("INSERT INTO moderation_history (user_id,admin_id,action,reason) VALUES ($1,$2,'password_reset',$3)",[targetId,Number(req.authUser!.id),reason]);
        await audit(client,Number(req.authUser!.id),'admin_password_reset','user',targetId,{username:target.rows[0].username,reason},req.ip||'');
        await client.query("INSERT INTO notifications (user_id,type,title,body,data_json) VALUES ($1,'security','Password Reset by Administration','Your NEX account password was reset by an administrator. Active sessions were signed out.','{}')",[targetId]);
        return 'ok';
      });
      if(result==='missing')return res.status(404).json({error:'User not found.'});
      if(result==='protected')return res.status(403).json({error:'Cannot reset another super administrator password.'});
      return res.json({success:true});
    } catch { return res.status(503).json({error:'Password could not be reset.'}); }
  });


  router.get('/audit-logs', async (_req: AdminReq,res: Response) => {
    try {
      const result=await pool.query("SELECT l.*,u.username AS admin_username,u.full_name AS admin_name FROM admin_audit_logs l LEFT JOIN users u ON u.id=l.admin_id ORDER BY l.created_at DESC,l.id DESC LIMIT 150");
      return res.json({logs:result.rows});
    } catch { return res.status(503).json({error:'Audit log is temporarily unavailable.'}); }
  });

  router.get('/sessions', async (_req: AdminReq,res: Response) => {
    try {
      const result=await pool.query("SELECT s.id,s.user_id,s.user_agent,s.ip_address,s.created_at,s.expires_at,u.username,u.full_name,u.role FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.revoked_at IS NULL AND s.expires_at::timestamptz>NOW() ORDER BY s.created_at DESC LIMIT 80");
      return res.json({sessions:result.rows});
    } catch { return res.status(503).json({error:'Active sessions are temporarily unavailable.'}); }
  });

  router.delete('/sessions/:id', createPostgresRequireSeniorAdmin(pool), async (req: AdminReq,res: Response) => {
    const sessionId=String(req.params.id||'');
    try {
      const result=await pool.query("UPDATE sessions SET revoked_at=NOW()::text WHERE id=$1 AND revoked_at IS NULL RETURNING id",[sessionId]);
      if(!result.rowCount)return res.status(404).json({error:'Active session not found.'});
      await pool.query("INSERT INTO admin_audit_logs (admin_id,action,target_type,target_id,details_json,ip_address) VALUES ($1,'session_revoked','session',$2,'{}',$3)",[Number(req.authUser!.id),sessionId,req.ip||'']);
      return res.json({success:true});
    } catch { return res.status(503).json({error:'Session could not be revoked.'}); }
  });

  router.get('/announcements', async (_req: AdminReq,res: Response) => {
    try {
      const result=await pool.query("SELECT a.*,u.username AS author_username,u.full_name AS author_name FROM announcements a JOIN users u ON u.id=a.created_by ORDER BY a.created_at DESC LIMIT 40");
      return res.json({announcements:result.rows});
    } catch { return res.status(503).json({error:'Announcements are temporarily unavailable.'}); }
  });

  router.post('/announcements', async (req: AdminReq,res: Response) => {
    const adminId=Number(req.authUser!.id),title=String(req.body?.title||'').trim().slice(0,120),body=String(req.body?.body||'').trim().slice(0,2000);
    const scope=['all','premium','selected'].includes(req.body?.targetScope)?req.body.targetScope:'all';
    const selectedIds=Array.isArray(req.body?.selectedUserIds)?req.body.selectedUserIds.map(Number).filter((id:number)=>Number.isInteger(id)&&id>0):[];
    if(!title||!body)return res.status(400).json({error:'Announcement title and body are required.'});
    try {
      const result=await withPostgresTransaction(pool,async client=>{
        const inserted=await client.query('INSERT INTO announcements (title,body,target_scope,target_user_ids_json,created_by) VALUES ($1,$2,$3,$4,$5) RETURNING id',[title,body,scope,JSON.stringify(selectedIds),adminId]);
        const recipients=scope==='all'
          ? await client.query("SELECT id FROM users WHERE status='approved'")
          : scope==='premium'
            ? await client.query("SELECT id FROM users WHERE status='approved' AND is_premium=1")
            : await client.query("SELECT id FROM users WHERE status='approved' AND id=ANY($1::bigint[])",[selectedIds]);
        const announcementId=Number(inserted.rows[0].id);
        for(const recipient of recipients.rows){
          await client.query("INSERT INTO notifications (user_id,type,title,body,data_json) VALUES ($1,'announcement',$2,$3,$4)",[Number(recipient.id),title,body,JSON.stringify({announcementId})]);
        }
        await audit(client,adminId,'announcement_sent','announcement',announcementId,{scope,recipients:recipients.rowCount||0},req.ip||'');
        return {announcementId,recipients:recipients.rowCount||0};
      });
      return res.status(201).json({success:true,recipients:result.recipients});
    } catch { return res.status(503).json({error:'Announcement could not be sent.'}); }
  });

  return router;
}
