import chalk from 'chalk';
import ora from 'ora';

import { gradientText, palette, symbols, style } from './theme.js';

const ANSI_PATTERN = /\x1b\[[0-9;]*m/g;
const SPINNER_FRAMES = ['⣾', '⣽', '⣻', '⢿', '⡿', '⣟', '⣯', '⣷'];
const INDENT = '  ';

/** Remove ANSI escape sequences. */
export function stripAnsi(text) {
  return String(text).replace(ANSI_PATTERN, '');
}

function codePointWidth(codePoint) {
  if (codePoint === 0x200d) return 0;
  if (
    (codePoint >= 0x0300 && codePoint <= 0x036f) ||
    (codePoint >= 0xfe00 && codePoint <= 0xfe0f) ||
    (codePoint >= 0x20d0 && codePoint <= 0x20ff)
  ) {
    return 0;
  }
  if (
    codePoint >= 0x1100 &&
    (codePoint <= 0x115f ||
      codePoint === 0x2329 ||
      codePoint === 0x232a ||
      (codePoint >= 0x2e80 && codePoint <= 0xa4cf && codePoint !== 0x303f) ||
      (codePoint >= 0xac00 && codePoint <= 0xd7a3) ||
      (codePoint >= 0xf900 && codePoint <= 0xfaff) ||
      (codePoint >= 0xfe10 && codePoint <= 0xfe19) ||
      (codePoint >= 0xfe30 && codePoint <= 0xfe6f) ||
      (codePoint >= 0xff00 && codePoint <= 0xff60) ||
      (codePoint >= 0xffe0 && codePoint <= 0xffe6) ||
      (codePoint >= 0x1f300 && codePoint <= 0x1f64f) ||
      (codePoint >= 0x1f900 && codePoint <= 0x1f9ff) ||
      (codePoint >= 0x20000 && codePoint <= 0x3fffd))
  ) {
    return 2;
  }
  return 1;
}

/** Visible width of a string, ignoring ANSI escapes and counting wide glyphs. */
export function visibleWidth(text) {
  let width = 0;
  for (const char of stripAnsi(text)) {
    width += codePointWidth(char.codePointAt(0));
  }
  return width;
}

function terminalWidth() {
  const columns = process.stdout.columns;
  if (!columns || Number.isNaN(columns)) return 96;
  return Math.max(56, Math.min(110, columns));
}

function truncate(text, max) {
  if (max <= 0) return '';
  if (visibleWidth(text) <= max) return text;

  let output = '';
  let width = 0;
  let index = 0;
  const limit = max - 1;

  while (index < text.length) {
    if (text[index] === '\x1b') {
      const match = /^\x1b\[[0-9;]*m/.exec(text.slice(index));
      if (match) {
        output += match[0];
        index += match[0].length;
        continue;
      }
    }

    const codePoint = text.codePointAt(index);
    const char = String.fromCodePoint(codePoint);
    const charWidth = codePointWidth(codePoint);
    if (width + charWidth > limit) break;
    output += char;
    width += charWidth;
    index += char.length;
  }

  return `${output}…\x1b[0m`;
}

function padAnsi(text, width) {
  const value = truncate(text, width);
  return value + ' '.repeat(Math.max(0, width - visibleWidth(value)));
}

function padPlain(text, width) {
  const value = String(text);
  return value + ' '.repeat(Math.max(0, width - visibleWidth(value)));
}

function tone(toneName) {
  return style[toneName] ?? style.brand;
}

function rule(width) {
  return style.faint('─'.repeat(Math.max(4, width)));
}

/** Wrap plain text to a visible width, collapsing whitespace. */
function wrapPlain(text, width) {
  const words = String(text).trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [''];

  const lines = [];
  let current = '';

  for (const word of words) {
    if (!current) {
      let rest = word;
      while (visibleWidth(rest) > width) {
        let chunk = '';
        for (const char of rest) {
          if (visibleWidth(chunk + char) > width) break;
          chunk += char;
        }
        lines.push(chunk);
        rest = rest.slice(chunk.length);
      }
      current = rest;
      continue;
    }

    if (visibleWidth(current) + 1 + visibleWidth(word) <= width) {
      current += ` ${word}`;
    } else {
      lines.push(current);
      current = word;
    }
  }

  if (current) lines.push(current);
  return lines;
}

/** A lime gradient wordmark and a single-line tagline. */
export function showBanner() {
  const art = [
    '██████╗  █████╗      ██╗██╗   ██╗██╗   ██╗',
    '██╔══██╗██╔══██╗     ██║╚██╗ ██╔╝██║   ██║',
    '██║  ██║███████║     ██║ ╚████╔╝ ██║   ██║',
    '██║  ██║██╔══██║██   ██║  ╚██╔╝  ██║   ██║',
    '██████╔╝██║  ██║╚█████╔╝   ██║   ╚██████╔╝',
    '╚═════╝ ╚═╝  ╚═╝ ╚════╝    ╚═╝    ╚═════╝',
  ];

  const width = Math.min(
    Math.max(...art.map((line) => visibleWidth(line))),
    terminalWidth() - INDENT.length - 2,
  );

  console.log();
  for (const line of art) {
    console.log(INDENT + gradientText(line.trimEnd()));
  }
  console.log(INDENT + rule(width));
  console.log(
    INDENT +
      style.muted('codeforces mashup manager') +
      style.faint(`  ${symbols.bullet}  `) +
      style.brand('fair by construction'),
  );
  console.log();
}

/** One-line account / group status. */
export function showContext({ handle, groupName, groupCode, browser }) {
  const group = groupName
    ? `${style.subtle(groupName)}${groupCode ? style.faint(` (${groupCode})`) : ''}`
    : style.subtle(groupCode || 'group');

  const parts = [
    `${style.success(symbols.dot)} ${chalk.bold(handle)}`,
    group,
    style.faint(String(browser || '').split(' — ')[0]),
  ].filter(Boolean);

  console.log(INDENT + parts.join(style.faint(`   ${symbols.bullet}   `)));
}

/** A light section heading with no full-width rule. */
export function showSection(title, subtitle = '') {
  console.log();
  console.log(
    INDENT +
      style.brand(symbols.diamond) +
      ' ' +
      chalk.bold(String(title).toUpperCase()) +
      (subtitle ? `  ${style.muted(subtitle)}` : ''),
  );
}

/** Aligned label/value lines, without indentation. */
export function kv(pairs) {
  const width = Math.max(...pairs.map(([label]) => visibleWidth(label)));
  return pairs.map(([label, value]) => `${style.muted(label.padEnd(width))}  ${value}`);
}

/** Print aligned label/value lines. */
export function showKeyValue(pairs) {
  for (const line of kv(pairs)) {
    console.log(INDENT + line);
  }
}

/** A compact status line instead of a row of cards. */
export function showStats(items) {
  if (items.length === 0) return;
  const parts = items.map(
    (item) =>
      `${chalk.bold(tone(item.tone)(String(item.value)))} ${style.muted(String(item.label).toLowerCase())}`,
  );
  console.log(INDENT + style.brand(symbols.dot) + '  ' + parts.join(style.faint('   ·   ')));
}

/**
 * A minimal plan table: no box, no row separators, one header rule.
 * Returns `{ keep, replace, remove, fill }` counts.
 */
export function showPlan(plan) {
  const keep = plan.keep.length;
  const replace = plan.replace.length;
  const remove = plan.remove?.length ?? 0;
  const fill = plan.fill.length;

  const total = Math.min(terminalWidth() - INDENT.length, 100);
  const actionWidth = 9;
  const slotWidth = 4;
  const ratingWidth = 6;
  const gap = 2;
  const nameWidth = Math.max(20, total - actionWidth - slotWidth - ratingWidth - gap * 3);

  const header = [
    padPlain('ACTION', actionWidth),
    padPlain('SLOT', slotWidth),
    padPlain('PROBLEM', nameWidth),
    padPlain('RATING', ratingWidth),
  ].join('  ');

  console.log(INDENT + style.muted(header));
  console.log(INDENT + rule(visibleWidth(header)));

  const row = (actionText, actionColor, slot, problem, rating) => {
    const action =
      actionColor(actionText) +
      ' '.repeat(Math.max(0, actionWidth - visibleWidth(actionText)));
    const slotCell = style.muted(padPlain(slot, slotWidth));
    const problemCell = padAnsi(problem, nameWidth);
    const ratingCell = style.muted(padPlain(String(rating), ratingWidth));
    console.log(`${INDENT}${action}  ${slotCell}  ${problemCell}  ${ratingCell}`);
  };

  for (const problem of plan.keep) {
    row(`${symbols.check} KEEP`, style.success, problem.index, style.text(problem.name), problem.rating);
  }

  for (const entry of plan.replace) {
    const problem = `${style.muted(entry.old.name)} ${style.warning(symbols.arrow)} ${style.text(
      entry.new.name,
    )}`;
    row('↻ REPLACE', style.warning, entry.old.index, problem, entry.new.rating);
  }

  for (const problem of plan.remove ?? []) {
    row(`${symbols.cross} REMOVE`, style.danger, problem.index, style.text(problem.name), problem.rating);
  }

  for (const problem of plan.fill) {
    row('+ ADD', style.brand, '—', style.text(problem.name), problem.rating);
  }

  const parts = [
    `${style.success(String(keep))} ${style.muted('kept')}`,
    `${replace > 0 ? style.warning(String(replace)) : style.muted(String(replace))} ${style.muted('replaced')}`,
    `${remove > 0 ? style.danger(String(remove)) : style.muted(String(remove))} ${style.muted('removed')}`,
    `${fill > 0 ? style.brand(String(fill)) : style.muted(String(fill))} ${style.muted('added')}`,
  ];
  console.log();
  console.log(INDENT + parts.join(style.faint(`   ${symbols.bullet}   `)));

  return { keep, replace, remove, fill };
}

/** A left-bar result block, used for success, warnings, and errors. */
function showBlock({ toneName = 'success', icon = symbols.check, heading, lines = [] }) {
  const color = tone(toneName);

  console.log();
  console.log(`${INDENT}${color('▍')} ${color(icon)}  ${chalk.bold(heading)}`);
  for (const line of lines) {
    console.log(line === '' ? `${INDENT}${color('▍')}` : `${INDENT}${color('▍')}    ${line}`);
  }
}

/** The success result block shown at the end of a run. */
export function showSuccessPanel({ heading, detail = [], url }) {
  const lines = [...detail];

  if (url) {
    if (lines.length > 0) lines.push('');
    lines.push(`${style.muted('Link')}  ${style.accentBright(chalk.underline(url))}`);
  }

  showBlock({ toneName: 'success', icon: symbols.check, heading, lines });
}

/** A red error block. */
export function showErrorPanel(heading, lines = []) {
  const width = Math.max(40, Math.min(terminalWidth() - 8, 80));
  const body = lines.flatMap((line) => wrapPlain(line, width));

  showBlock({
    toneName: 'danger',
    icon: symbols.cross,
    heading,
    lines: body.map((line) => style.muted(line)),
  });
}

/** A warning block for notices and cancellations. */
export function showNotice(heading, text) {
  showBlock({
    toneName: 'warning',
    icon: symbols.warn,
    heading,
    lines: [style.muted(text)],
  });
}

export function createSpinner(text) {
  return ora({
    text: style.muted(text),
    stream: process.stderr,
    color: 'green',
    prefixText: INDENT,
    spinner: { interval: 80, frames: SPINNER_FRAMES },
  });
}

export function success(message) {
  console.log(`${INDENT}${style.success(symbols.check)} ${message}`);
}

export function warn(message) {
  const width = Math.max(32, terminalWidth() - INDENT.length - 2);
  const lines = String(message)
    .split('\n')
    .flatMap((line) => wrapPlain(line, width));

  console.log(`${INDENT}${style.warning(symbols.warn)} ${style.warning(lines[0] ?? '')}`);
  for (const line of lines.slice(1)) {
    console.log(`${INDENT}  ${style.warning(line)}`);
  }
}

export function fail(message) {
  const [first, ...rest] = String(message).split('\n');
  console.log(`${INDENT}${style.danger(symbols.cross)} ${style.danger(first)}`);
  for (const line of rest) {
    console.log(`${INDENT}  ${style.muted(line)}`);
  }
}

export function info(message) {
  const [first, ...rest] = String(message).split('\n');
  console.log(`${INDENT}${style.muted(first)}`);
  for (const line of rest) {
    console.log(`${INDENT}${style.muted(line)}`);
  }
}
