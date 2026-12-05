/**
 * Core PostgreSQL administrator endpoints: dashboard, registrations, moderation,
 * platform settings and reports. Isolated until the full admin surface is ported.
 */
import { Router, type Request, type Response } from 'express';
import type { Pool } from 'pg';
import { createPostgresRequireAdmin, createPostgresRequireSeniorAdmin } from '../postgres-security.ts';
import { withPostgresTransaction } from '../postgres.ts';
import { sendPostgresToUser } from '../postgres-realtime.ts';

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

  router.delete('/users/:id', createPostgresRequireSeniorAdmin(pool), async (req: AdminReq,res: Response) => {
    const targetId=Number(req.params.id), adminId=Number(req.authUser!.id);
    if(!Number.isInteger(targetId)||targetId<=0)return res.status(400).json({error:'Invalid user ID.'});
    if(targetId===adminId)return res.status(403).json({error:'You cannot delete your own administrator account.'});
    try {
      const result=await withPostgresTransaction(pool,async client=>{
        const target=await client.query('SELECT id,username,phone,role FROM users WHERE id=$1 FOR UPDATE',[targetId]);
        if(!target.rows[0])return 'missing';
        if(target.rows[0].role!=='user')return 'protected';
        // Keep a minimal tombstone so the still-valid device session can tell
        // the client that this account was deleted (instead of looking logged out).
        await client.query(
          `UPDATE users
           SET phone=$1, username=$2, full_name='Deleted account', bio='', avatar_url='',
               status='rejected', suspended_until=NULL, suspension_reason='deleted_by_admin',
               updated_at=NOW()::text
           WHERE id=$3`,
          [`deleted-${targetId}@invalid.nex`, `deleted_${targetId}`, targetId]
        );
        await audit(client,adminId,'user_deleted','user',targetId,{username:target.rows[0].username},req.ip||'');
        return 'ok';
      });
      if(result==='missing')return res.status(404).json({error:'User not found.'});
      if(result==='protected')return res.status(403).json({error:'Only ordinary user accounts can be deleted.'});
      sendPostgresToUser(targetId,'account:deleted',{userId:targetId});
      return res.json({success:true,accountDeleted:true});
    } catch { return res.status(503).json({error:'Account could not be deleted. Check related account data and try again.'}); }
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
      const result=await pool.query("SELECT r.*,u.full_name AS reporter_name,u.username AS reporter_username,v.username AS resolved_by_username FROM reports r JOIN users u ON u.id=r.reporter_id LEFT JOIN users v ON v.id=r.resolved_by ORDER BY CASE r.status WHEN 'open' THEN 0 WHEN 'reviewing' THEN 1 ELSE 2 END,r.created_at DESC LIMIT 100");
      const reports=await Promise.all(result.rows.map(async report=>{
        let targetPreview:any=null;
        const targetId=Number(report.target_id);
        if(report.target_type==='user'){
          const target=await pool.query('SELECT id,full_name,username,status FROM users WHERE id=$1',[targetId]);
          targetPreview=target.rows[0]||null;
        }else if(report.target_type==='message'){
          const target=await pool.query('SELECT m.id,m.content,m.type,m.created_at,u.username AS sender_username FROM messages m JOIN users u ON u.id=m.sender_id WHERE m.id=$1',[targetId]);
          targetPreview=target.rows[0]||null;
        }else if(report.target_type==='group'||report.target_type==='channel'){
          const target=await pool.query('SELECT id,title,username,type FROM chats WHERE id=$1',[targetId]);
          targetPreview=target.rows[0]||null;
        }
        return {...report,targetPreview};
      }));
      return res.json({reports});
    } catch { return res.status(503).json({error:'Reports are temporarily unavailable.'}); }
  });

  router.post('/reports/:id/resolve', async (req: AdminReq,res: Response) => {
    const id=Number(req.params.id),status=['resolved','dismissed','reviewing'].includes(req.body?.status)?req.body.status:['resolved','dismissed','reviewing'].includes(req.body?.action)?req.body.action:'resolved';
    const note=String(req.body?.note||'').trim().slice(0,400),banTargetUser=Boolean(req.body?.banTargetUser),adminId=Number(req.authUser!.id);
    if(!Number.isInteger(id)||id<=0)return res.status(400).json({error:'Invalid report ID.'});
    try {
      const result=await withPostgresTransaction(pool,async client=>{
        const reportResult=await client.query('SELECT * FROM reports WHERE id=$1 FOR UPDATE',[id]);
        const report=reportResult.rows[0];
        if(!report)return 'missing';
        if(banTargetUser&&report.target_type==='user'){
          const target=await client.query('SELECT role FROM users WHERE id=$1 FOR UPDATE',[Number(report.target_id)]);
          if(target.rows[0]?.role==='super_admin')return 'protected';
          await client.query("UPDATE users SET status='banned',updated_at=NOW()::text WHERE id=$1",[Number(report.target_id)]);
          await client.query("UPDATE sessions SET revoked_at=NOW()::text WHERE user_id=$1 AND revoked_at IS NULL",[Number(report.target_id)]);
          await client.query("INSERT INTO moderation_history (user_id,admin_id,action,reason) VALUES ($1,$2,'banned',$3)",[Number(report.target_id),adminId,note||'Banned after report review']);
        }
        await client.query('UPDATE reports SET status=$1,resolution_note=$2,resolved_by=$3,updated_at=NOW()::text WHERE id=$4',[status,note,adminId,id]);
        await audit(client,adminId,'report_'+status,'report',id,{note,banTargetUser,targetType:report.target_type,targetId:Number(report.target_id)},req.ip||'');
        return 'ok';
      });
      if(result==='missing')return res.status(404).json({error:'Report not found.'});
      if(result==='protected')return res.status(403).json({error:'Cannot ban a super administrator.'});
      return res.json({success:true,status});
    } catch { return res.status(503).json({error:'Report could not be updated.'}); }
  });


  // Teacher dashboard: student progress, study sessions and quiz events.
  router.get('/quiz/students', async (_req: AdminReq,res: Response) => {
    try {
      const result=await pool.query(
        "SELECT u.id,u.full_name,u.username,u.avatar_url,u.status,u.last_seen_at,"+
        "qp.xp,qp.completed,qp.streak,qp.unlocked_level,qp.correct,qp.total,qp.activity_json,"+
        "u.learning_language,u.quiz_onboarding_version,"+
        "qp.updated_at AS quiz_updated_at,qp.last_activity_at,"+
        "COALESCE((SELECT SUM(qs.seconds_active) FROM quiz_sessions qs WHERE qs.user_id=u.id),0)::bigint AS study_seconds,"+
        "COALESCE((SELECT SUM(qs.seconds_active) FROM quiz_sessions qs WHERE qs.user_id=u.id AND (qs.started_at::timestamptz AT TIME ZONE 'Asia/Tashkent')::date=(NOW() AT TIME ZONE 'Asia/Tashkent')::date),0)::bigint AS study_seconds_today,"+
        "(SELECT COUNT(*)::int FROM quiz_events qe WHERE qe.user_id=u.id AND qe.event_type='answer' AND (qe.created_at::timestamptz AT TIME ZONE 'Asia/Tashkent')::date=(NOW() AT TIME ZONE 'Asia/Tashkent')::date) AS answers_today,"+
        "(SELECT COUNT(*)::int FROM quiz_messages qm WHERE qm.user_id=u.id AND qm.is_read=0) AS unread_messages "+
        "FROM users u LEFT JOIN quiz_progress qp ON qp.user_id=u.id "+
        "WHERE u.status='approved' AND u.role='user' ORDER BY COALESCE(qp.updated_at,u.last_seen_at) DESC LIMIT 300");
      const today=await pool.query("SELECT COUNT(DISTINCT user_id)::int AS students,COALESCE(SUM(seconds_active),0)::bigint AS seconds,COUNT(*)::int AS sessions FROM quiz_sessions WHERE (started_at::timestamptz AT TIME ZONE 'Asia/Tashkent')::date=(NOW() AT TIME ZONE 'Asia/Tashkent')::date");
      const todayAnswers=await pool.query("SELECT COUNT(*)::int AS count FROM quiz_events WHERE event_type='answer' AND (created_at::timestamptz AT TIME ZONE 'Asia/Tashkent')::date=(NOW() AT TIME ZONE 'Asia/Tashkent')::date");
      return res.json({today:{students:Number(today.rows[0]?.students||0),minutes:Math.round(Number(today.rows[0]?.seconds||0)/60),sessions:Number(today.rows[0]?.sessions||0),answers:Number(todayAnswers.rows[0]?.count||0)},students:result.rows.map(row=>{let activity:any={};try{activity=JSON.parse(row.activity_json||'{}')}catch{};const t=Date.parse(String(row.last_activity_at||''));return {...row,id:Number(row.id),xp:Number(row.xp||0),completed:Number(row.completed||0),streak:Number(row.streak||0),unlocked_level:Number(row.unlocked_level||0),correct:Number(row.correct||0),total:Number(row.total||0),study_seconds:Number(row.study_seconds||0),study_seconds_today:Number(row.study_seconds_today||0),answers_today:Number(row.answers_today||0),unread_messages:Number(row.unread_messages||0),activity,quiz_active:Number.isFinite(t)&&Date.now()-t<45000,online:Number.isFinite(t)&&Date.now()-t<45000};})});
    } catch { return res.status(503).json({error:'Student activity is temporarily unavailable.'}); }
  });

  router.patch('/quiz/students/:id/language', async (req: AdminReq,res: Response) => {
    const studentId=Number(req.params.id);
    const language=String(req.body?.language||'');
    if(!Number.isInteger(studentId)||studentId<=0)return res.status(400).json({error:'Invalid student.'});
    if(!['en','ja','ko'].includes(language))return res.status(400).json({error:'Choose English, Japanese or Korean.'});
    try {
      const updated=await pool.query(
        "UPDATE users SET learning_language=$1,quiz_onboarding_version=COALESCE(quiz_onboarding_version,0)+1,updated_at=NOW()::text WHERE id=$2 AND status='approved' RETURNING id,role,learning_language,quiz_onboarding_version",
        [language,studentId],
      );
      if(!updated.rows[0])return res.status(404).json({error:'Student not found.'});
      await pool.query(
        "INSERT INTO admin_audit_logs (admin_id,action,target_type,target_id,details_json,ip_address) VALUES ($1,'quiz_language_changed','user',$2,$3,$4)",
        [Number((req as any).authUser.id),String(studentId),JSON.stringify({language}),String(req.ip||'')],
      );
      sendPostgresToUser(studentId,'quiz:language_changed',{language,version:Number(updated.rows[0].quiz_onboarding_version)});
      return res.json({ok:true,student:updated.rows[0]});
    } catch { return res.status(503).json({error:'Could not update the student course.'}); }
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

  router.get('/quiz/students/:id/speaking', async (req: AdminReq,res: Response) => {
    const studentId=Number(req.params.id);
    if(!Number.isInteger(studentId)||studentId<=0)return res.status(400).json({error:'Invalid student.'});
    try {
      const student=await pool.query("SELECT id FROM users WHERE id=$1 AND role='user'",[studentId]);
      if(!student.rows[0])return res.status(404).json({error:'Student not found.'});
      const result=await pool.query("SELECT id,language,level_name,question,mime_type,duration_seconds,analysis_json,created_at FROM quiz_speaking_submissions WHERE user_id=$1 ORDER BY id DESC LIMIT 30",[studentId]);
      return res.json({submissions:result.rows.map(row=>({...row,id:Number(row.id),duration_seconds:Number(row.duration_seconds||0)}))});
    } catch { return res.status(503).json({error:'Speaking recordings are temporarily unavailable.'}); }
  });

  router.get('/quiz/students/:id/speaking/:submissionId', async (req: AdminReq,res: Response) => {
    const studentId=Number(req.params.id),submissionId=Number(req.params.submissionId);
    if(!Number.isInteger(studentId)||studentId<=0||!Number.isInteger(submissionId)||submissionId<=0)return res.status(400).json({error:'Invalid speaking recording.'});
    try {
      const result=await pool.query("SELECT id,mime_type,audio_blob FROM quiz_speaking_submissions WHERE id=$1 AND user_id=$2",[submissionId,studentId]);
      const row=result.rows[0];
      if(!row)return res.status(404).json({error:'Recording not found or not shared by the student.'});
      await audit(pool,Number((req as any).authUser.id),'quiz_speaking_audio_play','user',studentId,{submissionId},String(req.ip||''));
      return res.json({id:Number(row.id),mimeType:row.mime_type,audioBase64:Buffer.from(row.audio_blob).toString('base64')});
    } catch { return res.status(503).json({error:'Speaking recording could not be loaded.'}); }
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


  // Password reset queue: only senior administrators can approve or reject.
  router.get('/password-resets', async (_req: AdminReq,res: Response) => {
    try {
      const result=await pool.query("SELECT pr.id,pr.user_id,pr.status,pr.reason,pr.created_at,u.full_name,u.username,u.phone FROM password_resets pr JOIN users u ON u.id=pr.user_id ORDER BY CASE pr.status WHEN 'pending' THEN 0 ELSE 1 END,pr.created_at DESC LIMIT 50");
      return res.json({resets:result.rows});
    } catch { return res.status(503).json({error:'Password reset requests are unavailable.'}); }
  });

  router.post('/password-resets/:id/resolve', createPostgresRequireSeniorAdmin(pool), async (req: AdminReq,res: Response) => {
    const id=Number(req.params.id),action=req.body?.action==='approve'?'approve':'reject',adminId=Number(req.authUser!.id);
    if(!Number.isInteger(id)||id<=0)return res.status(400).json({error:'Invalid reset request.'});
    try {
      const result=await withPostgresTransaction(pool,async client=>{
        const row=await client.query("SELECT * FROM password_resets WHERE id=$1 AND status='pending' FOR UPDATE",[id]);
        if(!row.rows[0])return false;
        const reset=row.rows[0];
        if(action==='approve'){
          if(!reset.new_password_hash)return 'invalid';
          await client.query('UPDATE users SET password_hash=$1,updated_at=NOW()::text WHERE id=$2',[reset.new_password_hash,Number(reset.user_id)]);
          await client.query("UPDATE sessions SET revoked_at=NOW()::text WHERE user_id=$1 AND revoked_at IS NULL",[Number(reset.user_id)]);
          await client.query("UPDATE password_resets SET status='completed',reviewed_by=$1,updated_at=NOW()::text WHERE id=$2",[adminId,id]);
        } else {
          await client.query("UPDATE password_resets SET status='rejected',reviewed_by=$1,updated_at=NOW()::text WHERE id=$2",[adminId,id]);
        }
        await audit(client,adminId,'password_reset_'+action,'user',Number(reset.user_id),{resetId:id},req.ip||'');
        return true;
      });
      if(result===false)return res.status(404).json({error:'Pending reset request not found.'});
      if(result==='invalid')return res.status(409).json({error:'Reset request has no valid password hash.'});
      return res.json({success:true});
    } catch { return res.status(503).json({error:'Password reset request could not be resolved.'}); }
  });

  router.get('/email-verifications', async (_req: AdminReq,res: Response) => {
    try {
      const result=await pool.query("SELECT ev.id,ev.user_id,ev.email,ev.status,ev.created_at,ev.updated_at,u.full_name,u.username FROM email_verifications ev JOIN users u ON u.id=ev.user_id ORDER BY CASE ev.status WHEN 'pending' THEN 0 ELSE 1 END,ev.updated_at DESC LIMIT 200");
      return res.json({requests:result.rows});
    } catch { return res.status(503).json({error:'Email verification requests are unavailable.'}); }
  });

  router.post('/email-verifications/:id/prepare', async (req: AdminReq,res: Response) => {
    const id=Number(req.params.id);
    if(!Number.isInteger(id)||id<1)return res.status(400).json({error:'Invalid request.'});
    try {
      const result=await withPostgresTransaction(pool,async client=>{
        const row=await client.query("SELECT ev.*,u.full_name FROM email_verifications ev JOIN users u ON u.id=ev.user_id WHERE ev.id=$1 FOR UPDATE",[id]);
        const item=row.rows[0];
        if(!item||item.status==='verified')return null;
        const {randomInt,createHash}=await import('node:crypto');
        const code=String(randomInt(0,1000000)).padStart(6,'0');
        const codeHash=createHash('sha256').update(code).digest('hex');
        await client.query("UPDATE email_verifications SET status='code_sent',code_hash=$1,code_expires_at=(NOW()+INTERVAL '10 minutes')::text,attempts=0,updated_at=NOW()::text WHERE id=$2",[codeHash,id]);
        await audit(client,Number(req.authUser!.id),'email_verification_code_prepared','email_verification',id,{userId:Number(item.user_id)},req.ip||'');
        const subject='Your NEX email verification code';
        const body='Hello '+item.full_name+',\n\nYour NEX verification code is: '+code+'\n\nThis code expires in 10 minutes and can only be used once.';
        return {email:item.email,gmailUrl:'https://mail.google.com/mail/?view=cm&fs=1&to='+encodeURIComponent(item.email)+'&su='+encodeURIComponent(subject)+'&body='+encodeURIComponent(body),gmailAppUrl:'googlegmail://co?to='+encodeURIComponent(item.email)+'&subject='+encodeURIComponent(subject)+'&body='+encodeURIComponent(body)};
      });
      if(!result)return res.status(404).json({error:'Pending email request not found.'});
      return res.json({success:true,...result,expiresInMinutes:10});
    } catch { return res.status(503).json({error:'Verification code could not be prepared.'}); }
  });

  router.get('/users/:id/gifts', async (req: AdminReq,res: Response) => {
    const id=Number(req.params.id);
    if(!Number.isInteger(id)||id<=0)return res.status(400).json({error:'Invalid user ID.'});
    try {
      const result=await pool.query("SELECT gi.*,g.name,g.rarity,g.price_stars,g.collection_name,g.model_type,g.accent_color,s.username AS sender_username FROM gift_inventory gi JOIN gifts g ON g.id=gi.gift_id LEFT JOIN users s ON s.id=gi.sender_id WHERE gi.owner_id=$1 ORDER BY gi.purchased_at DESC",[id]);
      return res.json({gifts:result.rows});
    } catch { return res.status(503).json({error:'User gifts are unavailable.'}); }
  });

  router.get('/gifts', async (req: AdminReq,res: Response) => {
    const q=String(req.query.q||'').trim().slice(0,100),collection=String(req.query.collection||'all'),rarity=String(req.query.rarity||'all');
    const adminOnly=req.query.adminOnly==='true'||req.query.adminOnly==='1',page=Math.max(1,Number(req.query.page)||1),limit=Math.max(10,Math.min(60,Number(req.query.limit)||30)),offset=(page-1)*limit;
    const where:string[]=['1=1'],values:any[]=[];const param=(n:number)=>String.fromCharCode(36)+n;
    if(collection!=='all'){values.push(collection);where.push('g.collection_name = '+param(values.length));}
    if(rarity!=='all'){values.push(rarity);where.push('g.rarity = '+param(values.length));}
    if(adminOnly)where.push('g.is_admin_only=1');
    if(q){values.push('%'+q+'%');const n=values.length;where.push('(g.name ILIKE '+param(n)+' OR g.collection_name ILIKE '+param(n)+' OR g.item_code ILIKE '+param(n)+')');}
    const sql=where.join(' AND ');
    try {
      const [count,gifts,collections,recent,market]=await Promise.all([
        pool.query('SELECT COUNT(*)::int AS c FROM gifts g WHERE '+sql,values),
        pool.query('SELECT g.*,(SELECT COUNT(*)::int FROM gift_inventory gi WHERE gi.gift_id=g.id) AS purchased_count FROM gifts g WHERE '+sql+' ORDER BY g.is_admin_only DESC,g.is_featured DESC,g.id DESC LIMIT '+param(values.length+1)+' OFFSET '+param(values.length+2),[...values,limit,offset]),
        pool.query('SELECT collection_name AS name,COUNT(*)::int AS count FROM gifts GROUP BY collection_name ORDER BY collection_name'),
        pool.query("SELECT gh.id,gh.event_type,gh.price_stars,gh.note,gh.created_at,gi.id AS inventory_id,gi.serial_number,g.name AS gift_name,g.collection_name,fu.username AS from_username,tu.username AS to_username FROM gift_ownership_history gh JOIN gift_inventory gi ON gi.id=gh.inventory_id JOIN gifts g ON g.id=gi.gift_id LEFT JOIN users fu ON fu.id=gh.from_user_id JOIN users tu ON tu.id=gh.to_user_id ORDER BY gh.created_at DESC,gh.id DESC LIMIT 60"),
        pool.query("SELECT ml.id AS listing_id,ml.inventory_id,ml.price_stars,ml.created_at,gi.serial_number,g.name AS gift_name,g.collection_name,g.rarity,u.username AS seller_username,u.full_name AS seller_name FROM gift_marketplace_listings ml JOIN gift_inventory gi ON gi.id=ml.inventory_id JOIN gifts g ON g.id=gi.gift_id JOIN users u ON u.id=ml.seller_id WHERE ml.status='active' ORDER BY ml.created_at DESC LIMIT 60")
      ]);
      const total=Number(count.rows[0].c);
      return res.json({gifts:gifts.rows,total,page,totalPages:Math.max(1,Math.ceil(total/limit)),collections:collections.rows,recentTransactions:recent.rows,marketplaceListings:market.rows});
    } catch { return res.status(503).json({error:'Gift catalog is temporarily unavailable.'}); }
  });

  router.post('/users/:id/gift', createPostgresRequireSeniorAdmin(pool), async (req: AdminReq,res: Response) => {
    const userId=Number(req.params.id),giftId=Number(req.body?.giftId),message=String(req.body?.message||'Granted by NEX Administration').trim().slice(0,240)||'Granted by NEX Administration',adminId=Number(req.authUser!.id);
    if(!Number.isInteger(userId)||userId<=0||!Number.isInteger(giftId)||giftId<=0)return res.status(400).json({error:'Target user and gift selection are required.'});
    try {
      const result=await withPostgresTransaction(pool,async client=>{
        const target=await client.query('SELECT id FROM users WHERE id=$1 FOR UPDATE',[userId]);if(!target.rows[0])return 'user_missing';
        const giftResult=await client.query('SELECT * FROM gifts WHERE id=$1 FOR UPDATE',[giftId]);const gift=giftResult.rows[0];if(!gift)return 'gift_missing';
        if(gift.remaining_supply!==null&&Number(gift.remaining_supply)<=0)return 'out_of_stock';
        if(gift.remaining_supply!==null)await client.query('UPDATE gifts SET remaining_supply=remaining_supply-1 WHERE id=$1 AND remaining_supply>0',[giftId]);
        const {randomBytes}=await import('node:crypto');
        const serial='NX-'+giftId+'-'+randomBytes(5).toString('hex').toUpperCase();
        const inventory=await client.query("INSERT INTO gift_inventory (gift_id,owner_id,sender_id,message,serial_number,is_opened,attributes_json,is_displayed_on_profile,is_anonymous,sent_at) VALUES ($1,$2,$3,$4,$5,0,$6,1,0,NOW()::text) RETURNING id",[giftId,userId,adminId,message,serial,JSON.stringify({collection:gift.collection_name||'Exclusive',model:gift.model_type||'prism',finish:gift.material_finish||'Official Admin Grant Edition',backdrop:gift.backdrop_style||'violet-nebula',animation:gift.animation_type||'spin',pattern:gift.pattern_type||'faceted',accentColor:gift.accent_color||'#A855F7',secondaryColor:gift.secondary_color||'#22D3EE'})]);
        const inventoryId=Number(inventory.rows[0].id);
        await client.query("INSERT INTO gift_ownership_history (inventory_id,from_user_id,to_user_id,event_type,price_stars,note) VALUES ($1,$2,$3,'admin_grant',0,$4)",[inventoryId,adminId,userId,message]);
        await client.query("INSERT INTO notifications (user_id,type,title,body,data_json) VALUES ($1,'gift','Official Gift Received',$2,$3)",[userId,'NEX Administration granted you '+gift.name+' ('+serial+')!',JSON.stringify({giftId,inventoryId,serialNumber:serial})]);
        await audit(client,adminId,'admin_gift_granted','user',userId,{giftId,giftName:gift.name,serialNumber:serial,inventoryId,reason:message},req.ip||'');
        return {inventoryId,serialNumber:serial};
      });
      if(result==='user_missing')return res.status(404).json({error:'Recipient user not found.'});
      if(result==='gift_missing')return res.status(404).json({error:'Gift not found.'});
      if(result==='out_of_stock')return res.status(409).json({error:'Gift supply exhausted.'});
      return res.status(201).json({success:true,...result});
    } catch { return res.status(503).json({error:'Failed to grant gift.'}); }
  });

  router.delete('/marketplace/:listingId', createPostgresRequireSeniorAdmin(pool), async (req: AdminReq,res: Response) => {
    const id=Number(req.params.listingId);if(!Number.isInteger(id)||id<=0)return res.status(400).json({error:'Invalid listing ID.'});
    try {
      const result=await pool.query("UPDATE gift_marketplace_listings SET status='cancelled' WHERE id=$1 AND status='active' RETURNING id",[id]);
      if(!result.rowCount)return res.status(404).json({error:'Active marketplace listing not found.'});
      await pool.query("INSERT INTO admin_audit_logs (admin_id,action,target_type,target_id,details_json,ip_address) VALUES ($1,'marketplace_listing_cancelled','marketplace',$2,'{}',$3)",[Number(req.authUser!.id),String(id),req.ip||'']);
      return res.json({success:true});
    } catch { return res.status(503).json({error:'Listing could not be cancelled.'}); }
  });

  router.get('/giveaways', async (_req: AdminReq,res: Response) => {
    try {
      const result=await pool.query("SELECT gw.*,u.username AS creator_username,u.full_name AS creator_name,g.name AS gift_name,g.rarity AS gift_rarity,g.collection_name AS gift_collection FROM giveaways gw LEFT JOIN users u ON u.id=gw.created_by LEFT JOIN gifts g ON g.id=gw.gift_id ORDER BY gw.created_at DESC,gw.id DESC LIMIT 40");
      const giveaways=await Promise.all(result.rows.map(async gw=>{
        const winners=await pool.query("SELECT ge.id,ge.user_id,ge.prize_description AS prize_summary,ge.stars_awarded,ge.gift_inventory_id,ge.created_at AS won_at,u.full_name,u.username,u.avatar_url FROM giveaway_entries ge JOIN users u ON u.id=ge.user_id WHERE ge.giveaway_id=$1 ORDER BY ge.id ASC",[Number(gw.id)]);
        return {...gw,winners:winners.rows};
      }));
      return res.json({giveaways});
    } catch { return res.status(503).json({error:'Giveaways are temporarily unavailable.'}); }
  });

  router.post('/giveaways', createPostgresRequireSeniorAdmin(pool), async (req: AdminReq,res: Response) => {
    const body=req.body||{},adminId=Number(req.authUser!.id),title=String(body.title||'').trim().slice(0,120);
    const prizeType=['stars','gift','both'].includes(body.prizeType)?body.prizeType:'stars';
    const starsAmount=prizeType==='stars'||prizeType==='both'?Math.max(0,Math.floor(Number(body.starsAmount)||0)):0;
    const giftId=prizeType==='gift'||prizeType==='both'?Number(body.giftId)||null:null;
    const eligibility=['all','premium','selected'].includes(body.eligibility)?body.eligibility:'all';
    const selectedIds=Array.isArray(body.selectedUserIds)?body.selectedUserIds.map(Number).filter((id:number)=>Number.isInteger(id)&&id>0):[];
    const quantity=Math.max(1,Math.min(100,Math.floor(Number(body.quantity)||1)));
    if(title.length<2)return res.status(400).json({error:'Giveaway title is required (min 2 characters).'});
    if((prizeType==='stars'||prizeType==='both')&&starsAmount<=0)return res.status(400).json({error:'Stars prize amount must be greater than 0.'});
    if((prizeType==='gift'||prizeType==='both')&&!giftId)return res.status(400).json({error:'Please select a collectible gift prize.'});
    try {
      const result=await withPostgresTransaction(pool,async client=>{
        const eligible=eligibility==='all'
          ? await client.query("SELECT id,full_name,username FROM users WHERE status='approved'")
          : eligibility==='premium'
            ? await client.query("SELECT id,full_name,username FROM users WHERE status='approved' AND is_premium=1")
            : await client.query("SELECT id,full_name,username FROM users WHERE status='approved' AND id=ANY($1::bigint[])",[selectedIds]);
        const candidates=eligible.rows;
        if(!candidates.length)return {error:'no_winners'} as const;
        for(let i=candidates.length-1;i>0;i--){const {randomInt}=await import('node:crypto');const j=randomInt(i+1);[candidates[i],candidates[j]]=[candidates[j],candidates[i]];}
        const winners=candidates.slice(0,Math.min(quantity,candidates.length));
        const giftResult=giftId?await client.query('SELECT * FROM gifts WHERE id=$1 FOR UPDATE',[giftId]):null;
        const gift=giftResult?.rows[0];
        if(giftId&&!gift)return {error:'gift_missing'} as const;
        if(gift&&gift.remaining_supply!==null&&Number(gift.remaining_supply)<winners.length)return {error:'insufficient_supply'} as const;
        const created=await client.query("INSERT INTO giveaways (title,prize_type,stars_amount,gift_id,eligibility,quantity,status,created_by,selected_user_ids_json) VALUES ($1,$2,$3,$4,$5,$6,'completed',$7,$8) RETURNING id",[title,prizeType,starsAmount,giftId,eligibility,winners.length,adminId,JSON.stringify(selectedIds)]);
        const giveawayId=Number(created.rows[0].id),awarded:any[]=[];
        for(const winner of winners){
          const parts:string[]=[];let inventoryId:number|null=null;
          if(starsAmount>0){
            await client.query('INSERT INTO stars_wallets (user_id,balance,total_earned,total_spent) VALUES ($1,0,0,0) ON CONFLICT (user_id) DO NOTHING',[Number(winner.id)]);
            const wallet=await client.query('SELECT balance FROM stars_wallets WHERE user_id=$1 FOR UPDATE',[Number(winner.id)]);
            const after=Number(wallet.rows[0].balance)+starsAmount;
            await client.query('UPDATE stars_wallets SET balance=balance+$1,total_earned=total_earned+$1,updated_at=NOW()::text WHERE user_id=$2',[starsAmount,Number(winner.id)]);
            await client.query("INSERT INTO stars_ledger (user_id,amount,balance_after,tx_type,reference_id,idempotency_key,description,actor_id) VALUES ($1,$2,$3,'reward',$4,$5,$6,$7)",[Number(winner.id),starsAmount,after,'giveaway:'+giveawayId,'gw_'+giveawayId+'_'+winner.id,'Giveaway: '+title,adminId]);
            parts.push(starsAmount+' Stars');
          }
          if(gift){
            if(gift.remaining_supply!==null)await client.query('UPDATE gifts SET remaining_supply=remaining_supply-1 WHERE id=$1 AND remaining_supply>0',[Number(gift.id)]);
            const {randomBytes}=await import('node:crypto');
            const serial='NX-'+gift.id+'-'+randomBytes(5).toString('hex').toUpperCase();
            const attributes={collection:gift.collection_name||'Exclusive',model:gift.model_type||'prism',finish:gift.material_finish||'Giveaway Winner Edition',backdrop:gift.backdrop_style||'violet-nebula',animation:gift.animation_type||'spin',pattern:gift.pattern_type||'faceted',accentColor:gift.accent_color||'#A855F7',secondaryColor:gift.secondary_color||'#22D3EE'};
            const inv=await client.query("INSERT INTO gift_inventory (gift_id,owner_id,sender_id,message,serial_number,is_opened,attributes_json,is_displayed_on_profile,is_anonymous,sent_at) VALUES ($1,$2,$3,$4,$5,0,$6,1,0,NOW()::text) RETURNING id",[Number(gift.id),Number(winner.id),adminId,'Won in giveaway: '+title,serial,JSON.stringify(attributes)]);
            inventoryId=Number(inv.rows[0].id);
            await client.query("INSERT INTO gift_ownership_history (inventory_id,from_user_id,to_user_id,event_type,price_stars,note) VALUES ($1,$2,$3,'admin_grant',0,$4)",[inventoryId,adminId,Number(winner.id),'Giveaway winner: '+title]);
            parts.push(gift.name+' ('+serial+')');
          }
          const prize=parts.join(' + ');
          await client.query('INSERT INTO giveaway_entries (giveaway_id,user_id,prize_description,stars_awarded,gift_inventory_id) VALUES ($1,$2,$3,$4,$5)',[giveawayId,Number(winner.id),prize,starsAmount,inventoryId]);
          await client.query("INSERT INTO notifications (user_id,type,title,body,data_json) VALUES ($1,'giveaway','Giveaway Winner!',$2,$3)",[Number(winner.id),'Congratulations! You won '+prize+' in "'+title+'".',JSON.stringify({giveawayId})]);
          awarded.push({user_id:Number(winner.id),full_name:winner.full_name,username:winner.username,prize_summary:prize});
        }
        await audit(client,adminId,'giveaway_executed','giveaway',giveawayId,{title,prizeType,starsAmount,giftId,eligibility,winnersCount:winners.length},req.ip||'');
        return {giveawayId,awarded};
      });
      if('error' in result){
        if(result.error==='no_winners')return res.status(400).json({error:'No eligible approved users match the selected criteria.'});
        if(result.error==='gift_missing')return res.status(404).json({error:'Selected gift not found.'});
        if(result.error==='insufficient_supply')return res.status(409).json({error:'Not enough remaining gift supply for all giveaway winners.'});
      }
      const created=await pool.query("SELECT gw.*,u.username AS creator_username,g.name AS gift_name FROM giveaways gw LEFT JOIN users u ON u.id=gw.created_by LEFT JOIN gifts g ON g.id=gw.gift_id WHERE gw.id=$1",[result.giveawayId]);
      return res.status(201).json({giveaway:{...created.rows[0],winners:result.awarded}});
    } catch { return res.status(503).json({error:'Failed to execute giveaway.'}); }
  });


  router.post('/gifts', createPostgresRequireSeniorAdmin(pool), async (req: AdminReq,res: Response) => {
    const b=req.body||{},adminId=Number(req.authUser!.id),name=String(b.name||'').trim().slice(0,80);
    const description=String(b.description||'').trim().slice(0,260),collection=String(b.collection_name||'Exclusive').trim().slice(0,60)||'Exclusive';
    const models=['lotus','crown','helmet','rose','prism','trophy','lantern','orb','ring','rocket','crystal_heart','phoenix'];
    const model=models.includes(b.model_type)?b.model_type:'prism',rarity=['common','rare','epic','legendary','limited'].includes(b.rarity)?b.rarity:'common';
    const price=Math.max(0,Math.floor(Number(b.price_stars)||50)),supply=b.total_supply?Math.max(1,Math.floor(Number(b.total_supply))):null;
    const safeUrl=(v:unknown)=>{const s=String(v||'').trim();if(!s)return '';if(s.startsWith('/api/media/')||s.startsWith('/src/assets/'))return s.slice(0,300);try{const u=new URL(s);return u.protocol==='https:'?s.slice(0,300):''}catch{return ''}};
    if(name.length<2)return res.status(400).json({error:'Gift name is required.'});
    const color=(v:unknown,fallback:string)=>/^#[0-9a-fA-F]{6}$/.test(String(v||''))?String(v):fallback;
    try{
      const {randomBytes}=await import('node:crypto');
      const slug=name.toLowerCase().replace(/[^a-z0-9]+/g,'-')+'-'+randomBytes(3).toString('hex');
      const itemCode='NX-'+randomBytes(2).toString('hex').toUpperCase()+'-'+String(Math.floor(100+Math.random()*900));
      const result=await pool.query("INSERT INTO gifts (slug,item_code,name,description,image_url,model_url,emoji_fallback,collection_name,model_type,accent_color,secondary_color,material_finish,backdrop_style,animation_type,pattern_type,price_stars,rarity,total_supply,remaining_supply,is_featured,is_new,is_enabled,is_admin_only,created_by) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$18,$19,1,1,$20,$21) RETURNING id,item_code",
        [slug,itemCode,name,description,safeUrl(b.image_url),safeUrl(b.model_url),String(b.emoji_fallback||'✦').slice(0,8),collection,model,color(b.accent_color,'#A855F7'),color(b.secondary_color,'#22D3EE'),String(b.material_finish||'Sapphire Crystal').slice(0,48),String(b.backdrop_style||'violet-nebula').slice(0,40),['spin','float','pulse','orbit','shimmer'].includes(b.animation_type)?b.animation_type:'spin',String(b.pattern_type||'faceted').slice(0,40),price,rarity,supply,b.is_featured?1:0,b.is_admin_only?1:0,adminId]);
      await pool.query("INSERT INTO admin_audit_logs (admin_id,action,target_type,target_id,details_json,ip_address) VALUES ($1,'gift_created','gift',$2,$3,$4)",[adminId,String(result.rows[0].id),JSON.stringify({name,collection,model,price,rarity}),req.ip||'']);
      return res.status(201).json({id:Number(result.rows[0].id),item_code:result.rows[0].item_code});
    }catch{return res.status(503).json({error:'Gift could not be created.'});}
  });

  router.patch('/gifts/:id', createPostgresRequireSeniorAdmin(pool), async (req: AdminReq,res: Response) => {
    const id=Number(req.params.id),b=req.body||{};
    if(!Number.isInteger(id)||id<=0)return res.status(400).json({error:'Invalid gift ID.'});
    const allowed:Record<string,(v:any)=>any>={
      name:v=>String(v).trim().slice(0,80),description:v=>String(v).trim().slice(0,260),
      image_url:v=>{const s=String(v||'').trim();if(s.startsWith('/api/media/')||s.startsWith('/src/assets/'))return s.slice(0,300);try{return new URL(s).protocol==='https:'?s.slice(0,300):''}catch{return ''}},
      model_url:v=>{const s=String(v||'').trim();if(s.startsWith('/api/media/')||s.startsWith('/src/assets/'))return s.slice(0,300);try{return new URL(s).protocol==='https:'?s.slice(0,300):''}catch{return ''}},
      collection_name:v=>String(v).trim().slice(0,60),model_type:v=>['lotus','crown','helmet','rose','prism','trophy','lantern','orb','ring','rocket','crystal_heart','phoenix'].includes(v)?v:'prism',
      accent_color:v=>/^#[0-9a-fA-F]{6}$/.test(String(v))?v:'#A855F7',secondary_color:v=>/^#[0-9a-fA-F]{6}$/.test(String(v))?v:'#22D3EE',
      material_finish:v=>String(v).trim().slice(0,48),backdrop_style:v=>String(v).trim().slice(0,40),
      animation_type:v=>['spin','float','pulse','orbit','shimmer'].includes(v)?v:'spin',price_stars:v=>Math.max(0,Math.floor(Number(v)||0)),
      rarity:v=>['common','rare','epic','legendary','limited'].includes(v)?v:'common',
      is_enabled:v=>v?1:0,is_featured:v=>v?1:0,is_admin_only:v=>v?1:0
    };
    const sets:string[]=[],values:any[]=[];const param=(n:number)=>String.fromCharCode(36)+n;
    for(const [key,sanitize] of Object.entries(allowed))if(Object.prototype.hasOwnProperty.call(b,key)){values.push(sanitize(b[key]));sets.push(key+'='+param(values.length));}
    if(!sets.length)return res.json({success:true});
    values.push(id);
    try{
      const result=await pool.query('UPDATE gifts SET '+sets.join(',')+' WHERE id='+param(values.length)+' RETURNING id',values);
      if(!result.rowCount)return res.status(404).json({error:'Gift not found.'});
      await pool.query("INSERT INTO admin_audit_logs (admin_id,action,target_type,target_id,details_json,ip_address) VALUES ($1,'gift_updated','gift',$2,$3,$4)",[Number(req.authUser!.id),String(id),JSON.stringify(b),req.ip||'']);
      return res.json({success:true});
    }catch{return res.status(503).json({error:'Gift could not be updated.'});}
  });

  router.get('/communities', async (_req: AdminReq,res: Response) => {
    try{
      const result=await pool.query("SELECT c.id,c.type,c.title,c.description,c.username,c.is_public,c.comments_enabled,c.created_at,u.username AS creator_username,u.full_name AS creator_name,(SELECT COUNT(*)::int FROM chat_members cm WHERE cm.chat_id=c.id AND cm.is_banned=0) AS member_count,(SELECT COUNT(*)::int FROM messages m WHERE m.chat_id=c.id AND m.deleted_for_all=0) AS message_count FROM chats c JOIN users u ON u.id=c.created_by WHERE c.type IN ('group','channel') ORDER BY c.created_at DESC LIMIT 100");
      return res.json({communities:result.rows.map(c=>({...c,is_public:Boolean(c.is_public),comments_enabled:Boolean(c.comments_enabled)}))});
    }catch{return res.status(503).json({error:'Communities are temporarily unavailable.'});}
  });

  router.patch('/communities/:id', createPostgresRequireSeniorAdmin(pool), async (req: AdminReq,res: Response) => {
    const id=Number(req.params.id),b=req.body||{};
    if(!Number.isInteger(id)||id<=0)return res.status(400).json({error:'Invalid community ID.'});
    const sets:string[]=[],values:any[]=[];const param=(n:number)=>String.fromCharCode(36)+n;
    if(typeof b.is_public==='boolean'){values.push(b.is_public?1:0);sets.push('is_public='+param(values.length));}
    if(typeof b.comments_enabled==='boolean'){values.push(b.comments_enabled?1:0);sets.push('comments_enabled='+param(values.length));}
    if(typeof b.title==='string'&&b.title.trim().length>=2){values.push(b.title.trim().slice(0,80));sets.push('title='+param(values.length));}
    if(!sets.length)return res.json({success:true});
    sets.push('updated_at=NOW()::text');values.push(id);
    try{
      const result=await pool.query("UPDATE chats SET "+sets.join(',')+" WHERE id=$"+values.length+" AND type IN ('group','channel') RETURNING id",values);
      if(!result.rowCount)return res.status(404).json({error:'Community not found.'});
      await pool.query("INSERT INTO admin_audit_logs (admin_id,action,target_type,target_id,details_json,ip_address) VALUES ($1,'community_updated','chat',$2,$3,$4)",[Number(req.authUser!.id),String(id),JSON.stringify(b),req.ip||'']);
      return res.json({success:true});
    }catch{return res.status(503).json({error:'Community could not be updated.'});}
  });

  router.delete('/communities/:id', createPostgresRequireSeniorAdmin(pool), async (req: AdminReq,res: Response) => {
    const id=Number(req.params.id);if(!Number.isInteger(id)||id<=0)return res.status(400).json({error:'Invalid community ID.'});
    try{
      const result=await pool.query("DELETE FROM chats WHERE id=$1 AND type IN ('group','channel') RETURNING id",[id]);
      if(!result.rowCount)return res.status(404).json({error:'Community not found.'});
      await pool.query("INSERT INTO admin_audit_logs (admin_id,action,target_type,target_id,details_json,ip_address) VALUES ($1,'community_deleted','chat',$2,'{}',$3)",[Number(req.authUser!.id),String(id),req.ip||'']);
      return res.json({success:true});
    }catch{return res.status(503).json({error:'Community could not be deleted.'});}
  });

  return router;
}
