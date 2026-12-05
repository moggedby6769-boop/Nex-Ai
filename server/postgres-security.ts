/**
 * Async PostgreSQL authentication middleware.
 *
 * Kept separate from security.ts so the live SQLite middleware is unchanged
 * until the complete request path is migrated and integration-tested.
 */
import type { Request, Response, NextFunction, RequestHandler } from 'express';
import type { Pool } from 'pg';
import {
  hashToken,
  parseCookies,
  VAULT_COOKIE_NAME,
  setVaultCookie,
  verifyCsrfForCookieMutation,
} from './auth-shared.ts';
import type { AuthenticatedRequest } from './security.ts';
import { resolvePostgresSession } from './postgres-auth.ts';

export function createPostgresRequireAuth(pool: Pool): RequestHandler {
  return async (req: Request, res: Response, next: NextFunction) => {
    if (!verifyCsrfForCookieMutation(req)) {
      return res.status(403).json({ error: 'CSRF validation failed for session request.' });
    }

    try {
      const authHeader = req.headers.authorization;
      const bearerToken = authHeader?.startsWith('Bearer ')
        ? authHeader.slice(7).trim()
        : '';
      const cookies = parseCookies(req.headers.cookie);
      const vaultId = cookies[VAULT_COOKIE_NAME];
      const resolved = await resolvePostgresSession(pool, {
        bearerTokenHash: bearerToken ? hashToken(bearerToken) : undefined,
        vaultId: vaultId || undefined,
      });

      if (!resolved) {
        return res.status(401).json({ error: 'Authentication required.' });
      }

      if (resolved.vaultId) setVaultCookie(req, res, resolved.vaultId);
      const authenticated = req as AuthenticatedRequest;
      authenticated.authUser = resolved.user as any;
      authenticated.authSessionId = resolved.sessionId;
      authenticated.vaultId = resolved.vaultId;
      return next();
    } catch (error) {
      console.error('NEX PostgreSQL authentication middleware failed.');
      return res.status(503).json({ error: 'Authentication service temporarily unavailable.' });
    }
  };
}

export function createPostgresRequireAdmin(pool: Pool): RequestHandler {
  const requireAuth = createPostgresRequireAuth(pool);
  return (req: Request, res: Response, next: NextFunction) => {
    return requireAuth(req, res, () => {
      const role = (req as AuthenticatedRequest).authUser?.role;
      if (role !== 'moderator' && role !== 'admin' && role !== 'super_admin') {
        return res.status(403).json({ error: 'Administrator privileges required.' });
      }
      return next();
    });
  };
}

export function createPostgresRequireSeniorAdmin(pool: Pool): RequestHandler {
  const requireAuth = createPostgresRequireAuth(pool);
  return (req: Request, res: Response, next: NextFunction) => {
    return requireAuth(req, res, () => {
      const role = (req as AuthenticatedRequest).authUser?.role;
      if (role !== 'admin' && role !== 'super_admin') {
        return res.status(403).json({ error: 'Senior administrator privileges required.' });
      }
      return next();
    });
  };
}
