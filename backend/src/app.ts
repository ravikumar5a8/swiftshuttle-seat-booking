import express, { Request, Response, NextFunction } from 'express';
import cors from 'cors';
import helmet from 'helmet';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Database } from './db/database.js';
import { AppError } from './errors.js';
import { parseCorsOrigins } from './config.js';
import { createAuthRouter } from './routes/authRoutes.js';
import { createBookingRouter } from './routes/bookingRoutes.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export interface AppOptions {
  corsOrigins?: string[] | '*';
  defaultHoldTtlSeconds?: number;
}

export function createApp(db: Database, options: AppOptions = {}): express.Express {
  const app = express();
  const corsOrigins = options.corsOrigins ?? parseCorsOrigins(process.env.CORS_ORIGIN);

  app.use(
    helmet({
      contentSecurityPolicy: false,
    })
  );
  app.use(
    cors({
      origin: corsOrigins === '*' ? true : corsOrigins,
      exposedHeaders: ['X-Server-Time'],
    })
  );
  app.use(express.json({ limit: '100kb' }));

  app.use('/api', (_req, res, next) => {
    res.setHeader('X-Server-Time', new Date().toISOString());
    next();
  });

  app.get('/api/health', async (_req, res, next) => {
    try {
      await db.query('SELECT 1');
      res.json({
        status: 'ok',
        driver: db.driver,
        timestamp: new Date().toISOString(),
      });
    } catch (err) {
      next(err);
    }
  });

  app.use('/api/auth', createAuthRouter(db));
  app.use(
    '/api',
    createBookingRouter(db, {
      defaultTtlSeconds: options.defaultHoldTtlSeconds,
    })
  );

  // Unknown API endpoints return JSON 404
  app.use('/api', (_req, res) => {
    res.status(404).json({
      error: { code: 'NOT_FOUND', message: 'API endpoint not found' },
    });
  });

  // Serve built React frontend in production if present
  const frontendDist = path.resolve(__dirname, '../../frontend/dist');
  if (fs.existsSync(frontendDist)) {
    app.use(express.static(frontendDist));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api')) {
        next();
        return;
      }
      res.sendFile(path.join(frontendDist, 'index.html'));
    });
  }

  // Global error handler
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof AppError) {
      res.status(err.statusCode).json({
        error: { code: err.code, message: err.message },
      });
      return;
    }

    if (
      err instanceof SyntaxError &&
      'status' in err &&
      (err as { status?: number }).status === 400
    ) {
      res.status(400).json({
        error: { code: 'INVALID_JSON', message: 'Malformed JSON request body' },
      });
      return;
    }

    console.error('Unhandled server error:', err);
    res.status(500).json({
      error: {
        code: 'INTERNAL_ERROR',
        message: 'An unexpected error occurred',
      },
    });
  });

  return app;
}
