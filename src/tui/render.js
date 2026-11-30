import chalk from 'chalk';
import ora from 'ora';

import { gradientText, palette, symbols, style } from './theme.js';

const ANSI_PATTERN = /\x1b\[[0-9;]*m/g;
const SPINNER_FRAMES = ['⠋', '⠙', '⠹', '⠸', '⠼', '⠴', '⠦', '⠧', '⠇', '⠏'];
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

function repeat(char, count) {
  return count > 0 ? char.repeat(count) : '';
}

/**
 * Draw a bordered HUD panel around already-styled lines. `width` is a minimum
 * content width; the widest line wins so aligned tables remain aligned.
 */
function frameLines(lines, { title = '', toneName = 'brand', width = 0 } = {}) {
  const color = tone(toneName);
  const contentWidth = Math.max(
    width,
    ...lines.map((line) => visibleWidth(line)),
    title ? visibleWidth(title) + 2 : 0,
  );
  const inner = contentWidth + 2;
  const titleText = title ? ` ${title} ` : '';
  const fill = Math.max(0, inner - (title ? visibleWidth(titleText) + 1 : 0));

  const top =
    style.frame('╭') +
    (title ? color('─') + color(titleText) : '') +
    style.frame(repeat('─', fill)) +
    style.frame('╮');
  const bottom = style.frame(`╰${repeat('─', inner)}╯`);
  const body = lines.map(
    (line) => `${style.frame('│')} ${padAnsi(line, contentWidth)} ${style.frame('│')}`,
  );

  return [top, ...body, bottom];
}

function printFrame(lines, options) {
  for (const line of frameLines(lines, options)) console.log(INDENT + line);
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

/** A gradient wordmark inside a HUD frame, plus a status strip. */
export function showBanner() {
  const art = [
    '██████╗  █████╗      ██╗██╗   ██╗██╗   ██╗',
    '██╔══██╗██╔══██╗     ██║╚██╗ ██╔╝██║   ██║',
    '██║  ██║███████║     ██║ ╚████╔╝ ██║   ██║',
    '██║  ██║██╔══██║██   ██║  ╚██╔╝  ██║   ██║',
    '██████╔╝██║  ██║╚█████╔╝   ██║   ╚██████╔╝',
    '╚═════╝ ╚═╝  ╚═╝ ╚════╝    ╚═╝    ╚═════╝',
  ];

  const lines = [
    '',
    ...art.map((line) => ` ${gradientText(line.trimEnd())}`),
    '',
    ` ${style.tech(symbols.chip.repeat(10))}  ${style.tech('SYS')} ${style.faint(
      symbols.pipe,
    )} ${style.muted('ONLINE')}  ${style.faint(symbols.bullet)}  ${style.muted(
      'codeforces mashup manager',
    )}`,
    ` ${style.muted('fair by construction')}  ${style.faint(symbols.bullet)}  ${style.tech(
      'terminal HUD',
    )}`,
    '',
  ];

  console.log();
  printFrame(lines, { title: `${symbols.diamond} DAJYU`, toneName: 'brand' });
  console.log();
}

/** One-line account / group status, rendered as a HUD rail. */
export function showContext({ handle, groupName, groupCode, browser }) {
  const group = groupName
    ? `${style.subtle(groupName)}${groupCode ? style.faint(` (${groupCode})`) : ''}`
    : style.subtle(groupCode || 'group');
  const browserLabel = style.faint(String(browser || '').split(' — ')[0]);

  const parts = [
    `${style.success(symbols.dot)} ${chalk.bold(handle)}`,
    `${style.tech(symbols.node)} ${group}`,
    browserLabel ? `${style.faint(symbols.chip)} ${browserLabel}` : '',
  ].filter(Boolean);

  console.log(
    INDENT + style.brand(symbols.rail) + ' ' + parts.join(style.faint(`   ${symbols.bullet}   `)),
  );
}

/** A bracketed HUD section heading. */
export function showSection(title, subtitle = '') {
  const label = String(title).toUpperCase();
  const heading =
    style.brand(symbols.rail) +
    ' ' +
    style.tech(symbols.node) +
    ' ' +
    style.tech('[') +
    chalk.bold(style.brandBright(label)) +
    style.tech(']') +
    (subtitle ? `  ${style.faint(symbols.bullet)}  ${style.muted(subtitle)}` : '');

  console.log();
  console.log(INDENT + heading);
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

/** A row of HUD chips, one per stat. */
export function showStats(items) {
  if (items.length === 0) return;
  const parts = items.map((item) => {
    const color = tone(item.tone);
    return (
      `${color(symbols.node)} ` +
      `${chalk.bold(color(String(item.value)))} ` +
      `${style.muted(String(item.label).toLowerCase())}`
    );
  });
  console.log(INDENT + parts.join(style.faint(`   ${symbols.bullet}   `)));
}

/**
 * A boxed plan table. Returns `{ keep, replace, remove, fill }` counts.
 */
export function showPlan(plan) {
  const keep = plan.keep.length;
  const replace = plan.replace.length;
  const remove = plan.remove?.length ?? 0;
  const fill = plan.fill.length;

  const total = Math.min(terminalWidth() - INDENT.length - 4, 100);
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

  const rows = [];
  rows.push(style.muted(header));
  rows.push(style.faint('─'.repeat(visibleWidth(header))));

  const row = (actionText, actionColor, slot, problem, rating) => {
    const action =
      actionColor(actionText) +
      ' '.repeat(Math.max(0, actionWidth - visibleWidth(actionText)));
    const slotCell = style.muted(padPlain(slot, slotWidth));
    const problemCell = padAnsi(problem, nameWidth);
    const ratingCell = style.muted(padPlain(String(rating), ratingWidth));
    rows.push(`${action}  ${slotCell}  ${problemCell}  ${ratingCell}`);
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

  rows.push('');
  rows.push(parts.join(style.faint(`   ${symbols.bullet}   `)));

  console.log();
  printFrame(rows, { title: `${symbols.node} DIFF`, toneName: 'brand' });

  return { keep, replace, remove, fill };
}

/** A framed result block, used for success, warnings, and errors. */
function showBlock({ toneName = 'success', icon = symbols.check, heading, lines = [] }) {
  const color = tone(toneName);

  const body = [
    `${color(icon)} ${style.tech('STATUS')} ${style.faint('//')} ${chalk.bold(heading)}`,
  ];
  if (lines.length > 0) body.push('');
  body.push(...lines);

  console.log();
  printFrame(body, { toneName });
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
    prefixText: `${INDENT}${style.brand(symbols.rail)} `,
    spinner: { interval: 70, frames: SPINNER_FRAMES },
  });
}

export function success(message) {
  console.log(`${INDENT}${style.success(symbols.rail)} ${style.success(symbols.check)} ${message}`);
}

export function warn(message) {
  const width = Math.max(32, terminalWidth() - INDENT.length - 4);
  const lines = String(message)
    .split('\n')
    .flatMap((line) => wrapPlain(line, width));

  console.log(`${INDENT}${style.warning(symbols.rail)} ${style.warning(symbols.warn)} ${style.warning(lines[0] ?? '')}`);
  for (const line of lines.slice(1)) {
    console.log(`${INDENT}${style.warning(symbols.rail)}   ${style.warning(line)}`);
  }
}

export function fail(message) {
  const [first, ...rest] = String(message).split('\n');
  console.log(`${INDENT}${style.danger(symbols.rail)} ${style.danger(symbols.cross)} ${style.danger(first)}`);
  for (const line of rest) {
    console.log(`${INDENT}${style.danger(symbols.rail)}   ${style.muted(line)}`);
  }
}

export function info(message) {
  const [first, ...rest] = String(message).split('\n');
  console.log(`${INDENT}${style.tech(symbols.rail)} ${style.tech(symbols.bullet)} ${style.muted(first)}`);
  for (const line of rest) {
    console.log(`${INDENT}${style.tech(symbols.rail)}   ${style.muted(line)}`);
  }
}
