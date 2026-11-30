import os from 'node:os';
import path from 'node:path';

/** Root directory for all Dajyu state. */
export const DAJYU_DIR = path.join(os.homedir(), '.dajyu');

/** Persisted settings file. */
export const CONFIG_PATH = path.join(DAJYU_DIR, 'config.json');

/** Project-level environment file written by the Settings menu. */
export const ENV_PATH = path.join(process.cwd(), '.env');

/** Persistent Playwright profile (keeps the Codeforces login between runs). */
export const BROWSER_PROFILE_DIR = path.join(DAJYU_DIR, 'browser-profile');
