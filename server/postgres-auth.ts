/**
 * PostgreSQL repository for authentication and device-account persistence.
 *
 * These functions are not wired into the live router yet. They provide the
 * transactional PostgreSQL implementation that will replace the synchronous
 * SQLite helpers once the full auth flow and middleware are converted.
 */
import crypto from 'crypto';
import type { Pool } from 'pg';
import { withPostgresTransaction } from './postgres.ts';

export type RegistrationInput = {
  phone: string;
  username: string;
  fullName: string;
  avatarUrl: string;
  passwordHash: string;
};

export type SessionInput = {
  userId: number;
  tokenHash: string;
  deviceName: string;
  userAgent: string;
  ipAddress: string;
  existingVaultId?: string;
};

export async function getPostgresUserByIdentifier(
  pool: Pool,
  phone: string,
  username: string
): Promise<any | null> {
  const result = await pool.query(
    'SELECT * FROM users WHERE phone = $1 OR username = $2 LIMIT 1',
    [phone, username]
  );
  return result.rows[0] ?? null;
}

export async function registerPostgresUser(
  pool: Pool,
  input: RegistrationInput
): Promise<{ userId: number; status: 'pending' | 'approved' }> {
  return withPostgresTransaction(pool, async (client) => {
    const settings = await client.query(
      "SELECT value_json FROM platform_settings WHERE key = 'registration_approval_required'"
    );
    let approvalRequired = true;
    if (settings.rows[0]?.value_json !== undefined) {
      try {
        approvalRequired = JSON.parse(settings.rows[0].value_json) !== false;
      } catch {
        approvalRequired = settings.rows[0].value_json !== 'false';
      }
    }

    const status: 'pending' | 'approved' = approvalRequired ? 'pending' : 'approved';
    const inserted = await client.query(
      `INSERT INTO users (phone, username, full_name, avatar_url, password_hash, role, status)
       VALUES ($1, $2, $3, $4, $5, 'user', $6)
       RETURNING id`,
      [input.phone, input.username, input.fullName, input.avatarUrl, input.passwordHash, status]
    );
    const userId = Number(inserted.rows[0].id);

    // Match ensureUserBootstrap: every account gets a wallet and Saved Messages.
    await client.query(
      'INSERT INTO stars_wallets (user_id, balance, total_earned, total_spent) VALUES ($1, 0, 0, 0) ON CONFLICT (user_id) DO NOTHING',
      [userId]
    );
    const saved = await client.query(
      "SELECT id FROM chats WHERE type = 'saved' AND created_by = $1 LIMIT 1",
      [userId]
    );
    if (!saved.rows[0]) {
      const chat = await client.query(
        `INSERT INTO chats (type, title, description, created_by)
         VALUES ('saved', 'Saved Messages', 'Personal cloud notes and saved media', $1)
         RETURNING id`,
        [userId]
      );
      await client.query(
        `INSERT INTO chat_members
          (chat_id, user_id, role, can_post, can_delete, can_ban, can_invite)
         VALUES ($1, $2, 'owner', 1, 1, 0, 0)
         ON CONFLICT (chat_id, user_id) DO NOTHING`,
        [Number(chat.rows[0].id), userId]
      );
    }
    return { userId, status };
  });
}

export async function resolvePostgresVaultId(
  pool: Pool,
  cookieVaultId?: string,
  bearerTokenHash?: string
): Promise<string | undefined> {
  if (cookieVaultId) {
    const vault = await pool.query('SELECT 1 FROM device_vaults WHERE vault_id = $1', [cookieVaultId]);
    if (vault.rowCount) return cookieVaultId;
  }
  if (bearerTokenHash) {
    const result = await pool.query(
      `SELECT da.vault_id
       FROM sessions s
       JOIN device_accounts da ON da.session_id = s.id
       WHERE s.token_hash = $1 AND s.revoked_at IS NULL AND s.expires_at::timestamptz > NOW()
       LIMIT 1`,
      [bearerTokenHash]
    );
    if (result.rows[0]?.vault_id) return String(result.rows[0].vault_id);
  }
  return undefined;
}

export async function createPostgresSessionAndAttachVault(
  pool: Pool,
  input: SessionInput
): Promise<{ sessionId: number; vaultId: string }> {
  return withPostgresTransaction(pool, async (client) => {
    let vaultId = input.existingVaultId;
    if (vaultId) {
      const existing = await client.query('SELECT 1 FROM device_vaults WHERE vault_id = $1', [vaultId]);
      if (!existing.rowCount) vaultId = undefined;
    }
    if (!vaultId) {
      vaultId = crypto.randomBytes(24).toString('hex');
      await client.query('INSERT INTO device_vaults (vault_id) VALUES ($1)', [vaultId]);
    }

    const session = await client.query(
      `INSERT INTO sessions
        (user_id, token_hash, device_name, user_agent, ip_address, expires_at)
       VALUES ($1, $2, $3, $4, $5, (NOW() + INTERVAL '30 days')::text)
       RETURNING id`,
      [input.userId, input.tokenHash, input.deviceName, input.userAgent, input.ipAddress]
    );
    const sessionId = Number(session.rows[0].id);

    await client.query('UPDATE device_accounts SET is_active = 0 WHERE vault_id = $1', [vaultId]);
    await client.query(
      `INSERT INTO device_accounts (vault_id, session_id, user_id, is_active)
       VALUES ($1, $2, $3, 1)
       ON CONFLICT (vault_id, user_id)
       DO UPDATE SET session_id = EXCLUDED.session_id, is_active = 1`,
      [vaultId, sessionId, input.userId]
    );
    return { sessionId, vaultId };
  });
}

export async function getPostgresVaultAccounts(pool: Pool, vaultId?: string): Promise<any[]> {
  if (!vaultId) return [];
  const result = await pool.query(
    `SELECT da.user_id, da.is_active, u.full_name, u.username, u.avatar_url, u.role,
            u.is_premium, u.is_verified,
            (SELECT COUNT(*) FROM notifications n WHERE n.user_id = u.id AND n.is_read = 0) AS unread_notifications
     FROM device_accounts da
     JOIN sessions s ON s.id = da.session_id
     JOIN users u ON u.id = da.user_id
     WHERE da.vault_id = $1 AND s.revoked_at IS NULL AND s.expires_at::timestamptz > NOW()
       AND u.status = 'approved'
     ORDER BY da.added_at ASC`,
    [vaultId]
  );
  return result.rows.map((row) => ({
    id: Number(row.user_id),
    full_name: row.full_name,
    username: row.username,
    avatar_url: row.avatar_url || '',
    role: row.role,
    is_premium: Boolean(row.is_premium),
    is_verified: Boolean(row.is_verified),
    is_active: Boolean(row.is_active),
    unread_notifications: Number(row.unread_notifications || 0),
  }));
}


export async function getPostgresSessionByToken(pool: Pool, tokenHash: string): Promise<any | null> {
  const result = await pool.query(
    `SELECT s.id AS session_id, da.vault_id, u.*
     FROM sessions s
     JOIN users u ON u.id = s.user_id
     LEFT JOIN device_accounts da ON da.session_id = s.id
     WHERE s.token_hash = $1 AND s.revoked_at IS NULL AND s.expires_at::timestamptz > NOW()
     LIMIT 1`,
    [tokenHash]
  );
  return result.rows[0] ?? null;
}

export async function getPostgresActiveVaultSession(pool: Pool, vaultId: string): Promise<any | null> {
  const result = await pool.query(
    `SELECT s.id AS session_id, da.vault_id, u.*
     FROM device_accounts da
     JOIN sessions s ON s.id = da.session_id
     JOIN users u ON u.id = da.user_id
     WHERE da.vault_id = $1 AND da.is_active = 1
       AND s.revoked_at IS NULL AND s.expires_at::timestamptz > NOW()
     LIMIT 1`,
    [vaultId]
  );
  return result.rows[0] ?? null;
}

export async function touchPostgresSession(
  pool: Pool,
  sessionId: number,
  userId: number
): Promise<void> {
  await withPostgresTransaction(pool, async (client) => {
    await client.query(
      "UPDATE sessions SET last_active_at = NOW()::text, expires_at = (NOW() + INTERVAL '30 days')::text WHERE id = $1",
      [sessionId]
    );
    await client.query('UPDATE users SET last_seen_at = NOW()::text WHERE id = $1', [userId]);
  });
}

export async function rotatePostgresSessionToken(
  pool: Pool,
  sessionId: number,
  newTokenHash: string
): Promise<boolean> {
  const result = await pool.query(
    'UPDATE sessions SET token_hash = $1, last_active_at = NOW()::text WHERE id = $2 AND revoked_at IS NULL AND expires_at::timestamptz > NOW()',
    [newTokenHash, sessionId]
  );
  return (result.rowCount ?? 0) > 0;
}

export async function revokePostgresSession(
  pool: Pool,
  sessionId: number,
  userId?: number
): Promise<boolean> {
  return withPostgresTransaction(pool, async (client) => {
    const result = userId === undefined
      ? await client.query(
          'UPDATE sessions SET revoked_at = NOW()::text WHERE id = $1 AND revoked_at IS NULL',
          [sessionId]
        )
      : await client.query(
          'UPDATE sessions SET revoked_at = NOW()::text WHERE id = $1 AND user_id = $2 AND revoked_at IS NULL',
          [sessionId, userId]
        );
    if ((result.rowCount ?? 0) > 0) {
      await client.query('DELETE FROM device_accounts WHERE session_id = $1', [sessionId]);
      return true;
    }
    return false;
  });
}


export type ResolvedPostgresSession = {
  user: Record<string, any>;
  sessionId: number;
  vaultId?: string;
};

async function resolvePostgresSessionRow(
  pool: Pool,
  tokenHash?: string,
  vaultId?: string
): Promise<any | null> {
  if (tokenHash) {
    const byToken = await pool.query(
      `SELECT s.id AS session_id, da.vault_id, u.*
       FROM sessions s
       JOIN users u ON u.id = s.user_id
       LEFT JOIN device_accounts da ON da.session_id = s.id
       WHERE s.token_hash = $1 AND s.revoked_at IS NULL AND s.expires_at::timestamptz > NOW()
       LIMIT 1`,
      [tokenHash]
    );
    if (byToken.rows[0]) return byToken.rows[0];
  }
  if (vaultId) {
    const byVault = await pool.query(
      `SELECT s.id AS session_id, da.vault_id, u.*
       FROM device_accounts da
       JOIN sessions s ON s.id = da.session_id
       JOIN users u ON u.id = da.user_id
       WHERE da.vault_id = $1 AND da.is_active = 1
         AND s.revoked_at IS NULL AND s.expires_at::timestamptz > NOW()
       LIMIT 1`,
      [vaultId]
    );
    if (byVault.rows[0]) return byVault.rows[0];
  }
  return null;
}

/**
 * Resolve a bearer token or active device-vault session and refresh activity.
 * Returns only approved accounts, matching the current SQLite middleware.
 */
export async function resolvePostgresSession(
  pool: Pool,
  options: { bearerTokenHash?: string; vaultId?: string }
): Promise<ResolvedPostgresSession | null> {
  const row = await resolvePostgresSessionRow(pool, options.bearerTokenHash, options.vaultId);
  if (!row) return null;

  if (row.status === 'suspended' && row.suspended_until) {
    const expiry = Date.parse(String(row.suspended_until));
    if (!Number.isNaN(expiry) && expiry <= Date.now()) {
      await pool.query(
        "UPDATE users SET status = 'approved', suspended_until = NULL, suspension_reason = '' WHERE id = $1",
        [row.id]
      );
      row.status = 'approved';
      row.suspended_until = null;
      row.suspension_reason = '';
    }
  }
  if (row.status !== 'approved') return null;

  await touchPostgresSession(pool, Number(row.session_id), Number(row.id));
  if (row.is_premium && row.premium_expires_at) {
    const premiumExpiry = Date.parse(String(row.premium_expires_at));
    if (!Number.isNaN(premiumExpiry) && premiumExpiry < Date.now()) {
      await pool.query('UPDATE users SET is_premium = 0 WHERE id = $1', [row.id]);
      row.is_premium = 0;
    }
  }

  const { session_id, vault_id, ...user } = row;
  return {
    user,
    sessionId: Number(session_id),
    vaultId: vault_id ? String(vault_id) : undefined,
  };
}

export async function isPostgresAdminClaimNeeded(
  pool: Pool,
  superAdminPhone: string
): Promise<boolean> {
  if ((process.env.NEX_ADMIN_PASSWORD || '').trim()) return false;
  const result = await pool.query(
    'SELECT password_hash FROM users WHERE phone = $1 LIMIT 1',
    [superAdminPhone]
  );
  return !result.rows[0]?.password_hash;
}


export function verifyPostgresPassword(password: string, storedHash: string): boolean {
  if (!storedHash || !storedHash.includes(':')) return false;
  const [salt, keyHex] = storedHash.split(':');
  if (!salt || !keyHex) return false;
  try {
    const expected = Buffer.from(keyHex, 'hex');
    const actual = crypto.scryptSync(password, salt, 64);
    return expected.length === actual.length && crypto.timingSafeEqual(expected, actual);
  } catch {
    return false;
  }
}

export async function getPostgresUserForLogin(
  pool: Pool,
  identifier: string,
  normalizedPhone: string | null,
  normalizedUsername: string | null
): Promise<any | null> {
  const phone = normalizedPhone || identifier;
  const username = normalizedUsername || identifier.toLowerCase();
  const result = await pool.query(
    'SELECT * FROM users WHERE phone = $1 OR username = $2 LIMIT 1',
    [phone, username]
  );
  return result.rows[0] ?? null;
}

export async function getPostgresRegistrationApprovalRequired(pool: Pool): Promise<boolean> {
  const result = await pool.query(
    "SELECT value_json FROM platform_settings WHERE key = 'registration_approval_required' LIMIT 1"
  );
  if (!result.rows[0]) return true;
  const raw = result.rows[0].value_json;
  try {
    return JSON.parse(raw) !== false;
  } catch {
    return raw !== 'false';
  }
}

export async function markPostgresUserLogin(pool: Pool, userId: number): Promise<any | null> {
  return withPostgresTransaction(pool, async (client) => {
    await client.query(
      'UPDATE users SET last_login_at = NOW()::text, last_seen_at = NOW()::text, updated_at = NOW()::text WHERE id = $1',
      [userId]
    );
    const result = await client.query('SELECT * FROM users WHERE id = $1 LIMIT 1', [userId]);
    return result.rows[0] ?? null;
  });
}
