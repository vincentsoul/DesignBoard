import { createHash, randomBytes } from 'node:crypto';
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

export const recoveryCodePattern = /^[A-Za-z0-9_-]{43}$/;
export const hashRecoveryCode = code => createHash('sha256').update(code).digest('hex');

function readOptional(file) {
  try { return JSON.parse(readFileSync(file, 'utf8')); }
  catch (error) { if (error.code === 'ENOENT') return null; throw error; }
}

function writePrivate(file, value) {
  const dir = path.dirname(file);
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const temp = path.join(dir, randomBytes(16).toString('hex') + '.tmp');
  try {
    writeFileSync(temp, JSON.stringify(value), { mode: 0o600, flag: 'wx' });
    renameSync(temp, file);
  } finally {
    rmSync(temp, { force: true });
  }
}

export function createRecoveryStore(boardsDir) {
  const dir = path.join(boardsDir, '.auth-recovery');
  const password = path.join(dir, 'password.json');
  const recovery = path.join(dir, 'code.json');
  return {
    readPassword: () => readOptional(password),
    savePassword: record => writePrivate(password, record),
    readCode: () => readOptional(recovery),
    issueCode() {
      const code = randomBytes(32).toString('base64url');
      writePrivate(recovery, { hash: hashRecoveryCode(code), expiresAt: Date.now() + 15 * 60 * 1000 });
      return code;
    },
  };
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
  const dir = process.env.CANVASROOM_BOARDS_DIR;
  if (!dir || !process.env.CANVASROOM_AUTH_FILE || process.argv[2] !== 'issue') {
    throw new Error('Run with the running DesignBoard service: node src/auth-recovery.mjs issue');
  }
  console.log(createRecoveryStore(dir).issueCode());
}
