import { randomBytes, scrypt, timingSafeEqual, createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { promisify } from 'node:util';
import { hashRecoveryCode, recoveryCodePattern } from './auth-recovery.mjs';

const derive = promisify(scrypt);
const digest = (value) => createHash('sha256').update(value).digest();
const COOKIE = 'canvasroom_session';
const TTL = 12 * 60 * 60 * 1000;
const WINDOW = 15 * 60 * 1000;

const validPasswordRecord = record => typeof record?.salt === 'string' && /^[a-f0-9]{64}$/.test(record.salt) &&
  typeof record.passwordHash === 'string' && /^[a-f0-9]{128}$/.test(record.passwordHash);

export function loadAuthConfig() {
  const file = process.env.CANVASROOM_AUTH_FILE;
  if (!file) {
    if (process.env.CANVASROOM_REQUIRE_AUTH === '1') throw new Error('Authentication configuration is required');
    return null;
  }
  const config = JSON.parse(readFileSync(file, 'utf8'));
  if (typeof config.username !== 'string' || !config.username || !validPasswordRecord(config)) {
    throw new Error('Invalid authentication configuration');
  }
  return config;
}

export function createAuth(config, { secure = true, trustProxy = false, recoveryStore } = {}) {
  if (!config) return null;
  let password = recoveryStore?.readPassword() ?? config;
  if (!validPasswordRecord(password)) throw new Error('Invalid stored password');
  let resetting = false;
  const sessions = new Map();
  const attempts = new Map();
  function token(req) {
    const value = req.headers.cookie?.split(';').map((part) => part.trim()).find((part) => part.startsWith(`${COOKIE}=`))?.slice(COOKIE.length + 1);
    return value && /^[A-Za-z0-9_-]{43}$/.test(value) ? digest(value).toString('hex') : null;
  }
  function cookie(value) {
    return `${COOKIE}=${value}; Path=/; HttpOnly; SameSite=Strict${secure ? '; Secure' : ''}${value ? '' : '; Max-Age=0'}`;
  }
  function user(req) {
    const key = token(req);
    const expiry = key && sessions.get(key);
    if (!expiry || expiry <= Date.now()) { if (key) sessions.delete(key); return null; }
    return config.username;
  }
  return {
    user,
    async login(req, res, body) {
      const now = Date.now();
      const ip = (trustProxy && req.headers['x-forwarded-for']?.split(',').at(-1)?.trim()) || req.socket.remoteAddress;
      for (const [key, value] of attempts) if (value.until <= now) attempts.delete(key);
      if (!attempts.has(ip) && attempts.size >= 10000) return { status: 429, error: '登录请求过多，请稍后重试' };
      const attempt = attempts.get(ip) || { count: 0, until: now + WINDOW };
      if (attempt.count >= 5) {
        res.setHeader('Retry-After', Math.ceil((attempt.until - now) / 1000));
        return { status: 429, error: '尝试次数过多，请 15 分钟后重试' };
      }
      attempt.count += 1;
      attempts.set(ip, attempt);
      if (!body || typeof body.username !== 'string' || typeof body.password !== 'string' || body.password.length > 256 || body.username.length > 128) {
        return { status: 400, error: '请输入用户名和密码' };
      }
      const credential = password;
      const actual = await derive(body.password, credential.salt, 64);
      if (credential !== password || !timingSafeEqual(actual, Buffer.from(credential.passwordHash, 'hex')) || !timingSafeEqual(digest(body.username), digest(config.username))) {
        return { status: 401, error: '用户名或密码不正确' };
      }
      attempts.delete(ip);
      const old = token(req);
      if (old) sessions.delete(old);
      for (const [key, expiry] of sessions) if (expiry <= now) sessions.delete(key);
      if (sessions.size >= 1000) sessions.delete(sessions.keys().next().value);
      const value = randomBytes(32).toString('base64url');
      sessions.set(digest(value).toString('hex'), now + TTL);
      res.setHeader('Set-Cookie', cookie(value));
      return { status: 200, username: config.username };
    },
    recoveryStatus() {
      return { remaining: password.recoveryHashes?.length ?? 0 };
    },
    issueRecoveryCodes() {
      if (resetting) return { status: 409, error: '密码正在重置，请稍后重试' };
      const codes = Array.from({ length: 8 }, () => randomBytes(32).toString('base64url'));
      const record = {
        salt: password.salt, passwordHash: password.passwordHash, usedCodeHash: password.usedCodeHash,
        recoveryHashes: codes.map(hashRecoveryCode),
      };
      recoveryStore.savePassword(record);
      password = record;
      return { status: 200, codes };
    },
    async reset(res, body) {
      if (!recoveryStore) return { status: 404, error: '密码恢复未启用' };
      if (typeof body?.code !== 'string' || !recoveryCodePattern.test(body.code) ||
          typeof body.password !== 'string' || body.password.length < 8 || body.password.length > 256 || !body.password.trim()) {
        return { status: 400, error: '请输入有效的恢复码和 8–256 字符的新密码' };
      }
      if (resetting) return { status: 409, error: '另一条重置请求正在处理，请稍后重试' };
      const hash = hashRecoveryCode(body.code);
      const invalidCode = { status: 401, error: '恢复码无效、已过期或已使用' };
      const match = () => {
        if (password.recoveryHashes?.includes(hash)) return 'saved';
        const code = recoveryStore.readCode();
        if (code && typeof code.hash === 'string' && /^[a-f0-9]{64}$/.test(code.hash) &&
            Number.isSafeInteger(code.expiresAt) && code.expiresAt > Date.now() && password.usedCodeHash !== hash &&
            timingSafeEqual(Buffer.from(hash, 'hex'), Buffer.from(code.hash, 'hex'))) return 'temporary';
        return null;
      };
      if (!match()) return invalidCode;
      resetting = true;
      try {
        const salt = randomBytes(32).toString('hex');
        const passwordHash = (await derive(body.password, salt, 64)).toString('hex');
        const kind = match();
        if (!kind) return invalidCode;
        const record = {
          salt, passwordHash,
          usedCodeHash: kind === 'temporary' ? hash : password.usedCodeHash,
          recoveryHashes: (password.recoveryHashes ?? []).filter(value => value !== hash),
        };
        recoveryStore.savePassword(record);
        password = record;
        sessions.clear();
        attempts.clear();
        res.setHeader('Set-Cookie', cookie(''));
        return { status: 200, reset: true };
      } finally {
        resetting = false;
      }
    },
    logout(req, res) {
      const key = token(req);
      if (key) sessions.delete(key);
      res.setHeader('Set-Cookie', cookie(''));
    },
  };
}
