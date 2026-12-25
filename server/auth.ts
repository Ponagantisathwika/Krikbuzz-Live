import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import type { Request, Response, NextFunction } from 'express';
import { storage } from './storage.ts';
import type { PublicUser, UserRecord } from './types.ts';

// Reads JWT_SECRET from environment; falls back to an ephemeral cryptographic secret if unset
const JWT_SECRET = process.env.JWT_SECRET?.trim() || crypto.randomBytes(32).toString('hex');
const BCRYPT_ROUNDS = 10;

export interface JwtPayload {
  sub: string;
  email: string;
  name: string;
  role: 'fan' | 'admin';
  iat?: number;
  exp?: number;
}

export interface AuthenticatedRequest extends Request {
  user?: JwtPayload;
}

export async function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, BCRYPT_ROUNDS);
}

export async function verifyPassword(password: string, hash: string): Promise<boolean> {
  return bcrypt.compare(password, hash);
}

export function signToken(user: Pick<UserRecord, 'id' | 'email' | 'name' | 'role'>): string {
  const payload: JwtPayload = {
    sub: user.id,
    email: user.email,
    name: user.name,
    role: user.role,
  };
  return jwt.sign(payload, JWT_SECRET, { algorithm: 'HS256', expiresIn: '24h' });
}

export function verifyToken(token: string): JwtPayload | null {
  try {
    const decoded = jwt.verify(token, JWT_SECRET, { algorithms: ['HS256'] });
    if (typeof decoded === 'object' && decoded && typeof decoded.sub === 'string') {
      return decoded as JwtPayload;
    }
    return null;
  } catch {
    return null;
  }
}

export function sanitizeUser(user: UserRecord): PublicUser {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    role: user.role,
    createdAt: user.createdAt,
  };
}

export function extractBearerToken(req: Request): string | null {
  const auth = req.headers.authorization;
  if (!auth || typeof auth !== 'string') return null;
  const parts = auth.split(' ');
  if (parts.length !== 2 || parts[0].toLowerCase() !== 'bearer') return null;
  return parts[1].trim() || null;
}

export function requireAuth(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  const token = extractBearerToken(req);
  if (!token) {
    res.status(401).json({ error: 'Authentication required. Please sign in.' });
    return;
  }
  const payload = verifyToken(token);
  if (!payload) {
    res.status(401).json({ error: 'Invalid or expired authentication token.' });
    return;
  }
  req.user = payload;
  next();
}

export function requireAdmin(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  requireAuth(req, res, () => {
    void (async () => {
      try {
        // Re-verify account existence and role directly from the database so revoked/deleted admins are blocked immediately
        const dbUser = await storage.findUserById(req.user!.sub);
        if (!dbUser || dbUser.role !== 'admin') {
          res.status(403).json({ error: 'Admin privileges are required for this action.' });
          return;
        }
        req.user = { ...req.user!, role: dbUser.role, name: dbUser.name, email: dbUser.email };
        next();
      } catch (err) {
        console.error('[Auth] Failed to verify admin role:', err);
        res.status(503).json({ error: 'Unable to verify administrator privileges right now.' });
      }
    })();
  });
}

export function verifyAdminPasscode(passcode: string): boolean {
  const expected = process.env.ADMIN_PASSCODE?.trim();
  if (!expected) return false;
  const a = Buffer.from(passcode);
  const b = Buffer.from(expected);
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}
