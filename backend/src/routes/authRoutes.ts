import crypto from 'node:crypto';
import { Router, Request, Response, NextFunction } from 'express';
import { Database } from '../db/database.js';
import { AppError, isPgErrorCode } from '../errors.js';
import { loginSchema, signupSchema } from '../validation.js';
import {
  AuthenticatedRequest,
  hashPassword,
  requireAuth,
  signAuthToken,
  verifyPassword,
} from '../auth.js';

function asyncHandler(
  fn: (req: Request, res: Response, next: NextFunction) => Promise<void>
) {
  return (req: Request, res: Response, next: NextFunction) => {
    fn(req, res, next).catch(next);
  };
}

export function createAuthRouter(db: Database): Router {
  const router = Router();

  router.post(
    '/signup',
    asyncHandler(async (req, res) => {
      const parsed = signupSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new AppError(
          400,
          'VALIDATION_ERROR',
          parsed.error.errors[0]?.message ?? 'Invalid signup input'
        );
      }

      const email = parsed.data.email.toLowerCase();
      const name = parsed.data.name;
      const passwordHash = await hashPassword(parsed.data.password);
      const id = crypto.randomUUID();

      try {
        await db.query(
          `
          INSERT INTO users (id, name, email, password_hash)
          VALUES ($1, $2, $3, $4)
          `,
          [id, name, email, passwordHash]
        );
      } catch (err) {
        if (isPgErrorCode(err, '23505')) {
          throw new AppError(
            409,
            'EMAIL_EXISTS',
            'An account with this email already exists'
          );
        }
        throw err;
      }

      const user = { id, name, email };
      const token = signAuthToken(user);
      res.status(201).json({ token, user });
    })
  );

  router.post(
    '/login',
    asyncHandler(async (req, res) => {
      const parsed = loginSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new AppError(
          400,
          'VALIDATION_ERROR',
          parsed.error.errors[0]?.message ?? 'Invalid login input'
        );
      }

      const email = parsed.data.email.toLowerCase();
      const userRes = await db.query<{
        id: string;
        name: string;
        email: string;
        password_hash: string;
      }>(
        'SELECT id, name, email, password_hash FROM users WHERE email = $1',
        [email]
      );

      if (userRes.rowCount === 0) {
        throw new AppError(401, 'INVALID_CREDENTIALS', 'Invalid email or password');
      }

      const row = userRes.rows[0];
      const ok = await verifyPassword(parsed.data.password, row.password_hash);
      if (!ok) {
        throw new AppError(401, 'INVALID_CREDENTIALS', 'Invalid email or password');
      }

      const user = { id: row.id, name: row.name, email: row.email };
      const token = signAuthToken(user);
      res.json({ token, user });
    })
  );

  router.get('/me', requireAuth, (req: AuthenticatedRequest, res) => {
    res.json({ user: req.user });
  });

  return router;
}
