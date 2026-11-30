import fs from 'node:fs/promises';
import path from 'node:path';

import { ENV_PATH } from './paths.js';

const KEY_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;
const KEY_LINE = /^(\s*(?:export\s+)?)([A-Za-z_][A-Za-z0-9_]*)\s*=/;

/**
 * Render a value for a `.env` line.
 *
 * Simple values stay bare so the file remains readable. Anything with spaces,
 * quotes or other special characters is double quoted and escaped.
 */
export function serializeEnvValue(value) {
  const text = String(value ?? '').replace(/\r?\n/g, ' ').trimEnd();
  if (text === '') return '';
  if (/^[A-Za-z0-9_.,:/@*+-]+$/.test(text)) return text;
  return JSON.stringify(text);
}

/** Keep an inline `# comment` when replacing an unquoted value. */
function inlineComment(rawValue) {
  const value = rawValue.replace(/^\s*/, '');
  if (value.startsWith('"') || value.startsWith("'")) return '';
  const match = rawValue.match(/\s+#.*$/);
  return match ? match[0] : '';
}

/**
 * Update selected keys in a `.env` file without disturbing anything else.
 *
 * Comments, ordering, unrelated variables and secrets are preserved. Missing
 * keys are appended at the end. The file is replaced atomically.
 */
export async function updateEnvFile(updates, filePath = ENV_PATH) {
  const entries = Object.entries(updates).filter(([key]) => KEY_NAME.test(key));
  if (entries.length === 0) return {};

  let content = '';
  let mode = 0o600;
  try {
    content = await fs.readFile(filePath, 'utf8');
    mode = (await fs.stat(filePath)).mode & 0o777;
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }

  const seen = new Set();
  const lines = content === '' ? [] : content.split(/\r?\n/);

  const output = lines.map((line) => {
    const match = KEY_LINE.exec(line);
    if (!match) return line;

    const [, prefix, key] = match;
    if (!Object.prototype.hasOwnProperty.call(updates, key)) return line;

    seen.add(key);
    const rawValue = line.slice(match[0].length);
    return `${prefix}${key}=${serializeEnvValue(updates[key])}${inlineComment(rawValue)}`;
  });

  const missing = entries.filter(([key]) => !seen.has(key));
  if (missing.length > 0) {
    if (content === '') {
      output.push('# Dajyu defaults — written by the Settings menu', '');
    } else if (output.length > 0 && output[output.length - 1].trim() !== '') {
      output.push('');
    }
    for (const [key, value] of missing) {
      output.push(`${key}=${serializeEnvValue(value)}`);
    }
  }

  // Replace the file atomically and keep exactly one trailing newline.
  while (output.length > 0 && output[output.length - 1] === '') output.pop();
  const tmpPath = path.join(
    path.dirname(filePath),
    `.${path.basename(filePath)}.${process.pid}.tmp`,
  );
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  await fs.writeFile(tmpPath, `${output.join('\n')}\n`, { encoding: 'utf8', mode });
  await fs.rename(tmpPath, filePath);

  return Object.fromEntries(entries);
}
