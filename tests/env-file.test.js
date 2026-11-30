import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { serializeEnvValue, updateEnvFile } from '../src/config/envFile.js';

async function tempEnv(content) {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'dajyu-env-'));
  const file = path.join(directory, '.env');
  if (content !== undefined) await fs.writeFile(file, content, 'utf8');
  return { directory, file };
}

test('env values stay readable unless quoting is needed', () => {
  assert.equal(serializeEnvValue('bharatSati'), 'bharatSati');
  assert.equal(serializeEnvValue('800,900,1000'), '800,900,1000');
  assert.equal(serializeEnvValue('*special,interactive'), '*special,interactive');
  assert.equal(serializeEnvValue('23:00'), '23:00');
  assert.equal(serializeEnvValue('Chole_Bhature ({n}) - {date}'), '"Chole_Bhature ({n}) - {date}"');
  assert.equal(serializeEnvValue('two words'), '"two words"');
  assert.equal(serializeEnvValue(''), '');
});

test('updateEnvFile preserves comments and unrelated values', async (t) => {
  const { directory, file } = await tempEnv(
    [
      '# Dajyu defaults',
      'DAJYU_HANDLE=oldHandle',
      '# keep this comment',
      'GROQ_API_KEY=secret-value',
      'DAJYU_DURATION_MINUTES=120',
      '',
    ].join('\n'),
  );
  t.after(() => fs.rm(directory, { recursive: true, force: true }));

  await updateEnvFile(
    { DAJYU_HANDLE: 'bharatSati', DAJYU_DURATION_MINUTES: '90' },
    file,
  );

  const saved = await fs.readFile(file, 'utf8');
  assert.match(saved, /^# Dajyu defaults$/m);
  assert.match(saved, /^DAJYU_HANDLE=bharatSati$/m);
  assert.match(saved, /^# keep this comment$/m);
  assert.match(saved, /^GROQ_API_KEY=secret-value$/m);
  assert.match(saved, /^DAJYU_DURATION_MINUTES=90$/m);
  assert.equal(saved.endsWith('\n'), true);
});

test('updateEnvFile quotes values with spaces and clears empty values', async (t) => {
  const { directory, file } = await tempEnv(
    ['DAJYU_TITLE_TEMPLATE="Old title"', 'DAJYU_CHECK_CONTEST=715874', ''].join('\n'),
  );
  t.after(() => fs.rm(directory, { recursive: true, force: true }));

  await updateEnvFile(
    {
      DAJYU_TITLE_TEMPLATE: 'Chole_Bhature ({n}) - {date}',
      DAJYU_CHECK_CONTEST: '',
    },
    file,
  );

  const saved = await fs.readFile(file, 'utf8');
  assert.match(saved, /^DAJYU_TITLE_TEMPLATE="Chole_Bhature \(\{n\}\) - \{date\}"$/m);
  assert.match(saved, /^DAJYU_CHECK_CONTEST=$/m);
});

test('updateEnvFile appends missing keys to an existing file', async (t) => {
  const { directory, file } = await tempEnv('DAJYU_HANDLE=bharatSati\n');
  t.after(() => fs.rm(directory, { recursive: true, force: true }));

  await updateEnvFile({ DAJYU_DURATION_MINUTES: '120' }, file);

  const saved = await fs.readFile(file, 'utf8');
  assert.equal(saved, 'DAJYU_HANDLE=bharatSati\n\nDAJYU_DURATION_MINUTES=120\n');
});

test('updateEnvFile creates a new file with a header', async (t) => {
  const { directory, file } = await tempEnv();
  t.after(() => fs.rm(directory, { recursive: true, force: true }));

  await updateEnvFile({ DAJYU_HANDLE: 'bharatSati' }, file);

  const saved = await fs.readFile(file, 'utf8');
  assert.equal(saved, '# Dajyu defaults — written by the Settings menu\n\nDAJYU_HANDLE=bharatSati\n');
});

test('updateEnvFile keeps inline comments on unquoted values', async (t) => {
  const { directory, file } = await tempEnv('DAJYU_DURATION_MINUTES=120  # minutes\n');
  t.after(() => fs.rm(directory, { recursive: true, force: true }));

  await updateEnvFile({ DAJYU_DURATION_MINUTES: '90' }, file);

  const saved = await fs.readFile(file, 'utf8');
  assert.equal(saved, 'DAJYU_DURATION_MINUTES=90  # minutes\n');
});
