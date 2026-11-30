import chalk from 'chalk';

/**
 * Dajyu's visual language.
 *
 * A lime mono-accent on a neutral foreground keeps the interface calm and
 * technical. Amber and red are reserved for warnings and failures.
 */
export const palette = {
  brand: '#a3e635',
  brandBright: '#d9f99d',
  accent: '#84cc16',
  accentBright: '#bef264',
  tech: '#5eead4',
  techDim: '#2dd4bf',
  success: '#a3e635',
  warning: '#fbbf24',
  danger: '#fb7185',
  info: '#5eead4',
  text: '#e5e7eb',
  subtle: '#a1a1aa',
  muted: '#71717a',
  faint: '#3f3f46',
  grid: '#3f3f46',
  frame: '#52525b',
  ink: '#0a0a0a',
  selectionBg: '#1a2e05',
  selectionFg: '#ecfccb',
};

const paint = (color) => (text) => chalk.hex(color)(text);

export const style = {
  brand: paint(palette.brand),
  brandBright: paint(palette.brandBright),
  accent: paint(palette.accent),
  accentBright: paint(palette.accentBright),
  tech: paint(palette.tech),
  techDim: paint(palette.techDim),
  success: paint(palette.success),
  warning: paint(palette.warning),
  danger: paint(palette.danger),
  info: paint(palette.info),
  text: paint(palette.text),
  subtle: paint(palette.subtle),
  muted: paint(palette.muted),
  faint: paint(palette.faint),
  grid: paint(palette.grid),
  frame: paint(palette.frame),
};

export const symbols = {
  pointer: '❯',
  check: '✔',
  cross: '✖',
  warn: '▲',
  dot: '●',
  ring: '○',
  arrow: '→',
  bullet: '·',
  diamond: '◆',
  rail: '▌',
  pipe: '│',
  chip: '▰',
  node: '◈',
  spark: '✦',
};


function parseHex(value) {
  const hex = value.replace('#', '');
  return {
    r: Number.parseInt(hex.slice(0, 2), 16),
    g: Number.parseInt(hex.slice(2, 4), 16),
    b: Number.parseInt(hex.slice(4, 6), 16),
  };
}

function toHex({ r, g, b }) {
  return `#${[r, g, b].map((part) => Math.round(part).toString(16).padStart(2, '0')).join('')}`;
}

function mix(from, to, t) {
  const a = parseHex(from);
  const b = parseHex(to);
  return toHex({
    r: a.r + (b.r - a.r) * t,
    g: a.g + (b.g - a.g) * t,
    b: a.b + (b.b - a.b) * t,
  });
}

/** Paint text with a smooth left-to-right gradient across several stops. */
export function gradientText(text, stops = [palette.brandBright, palette.brand, palette.tech]) {
  const chars = [...text];
  const span = Math.max(1, chars.length - 1);
  const segments = Math.max(1, stops.length - 1);

  return chars
    .map((char, index) => {
      if (char === ' ') return char;
      const position = (index / span) * segments;
      const segment = Math.min(segments - 1, Math.floor(position));
      const color = mix(stops[segment], stops[segment + 1], position - segment);
      return chalk.hex(color)(char);
    })
    .join('');
}

/**
 * Inquirer theme shared by every prompt, so menus and inputs feel like part of
 * the same interface instead of stock Inquirer.
 */
export const promptTheme = {
  prefix: {
    idle: style.brand(`  ${symbols.rail}`),
    done: style.success(`  ${symbols.check}`),
    canceled: style.warning(`  ${symbols.cross}`),
    error: style.danger(`  ${symbols.cross}`),
  },
  spinner: {
    interval: 70,
    frames: ['⠋', '⠙', '⠹', '⠸', '⠼', '⠴', '⠦', '⠧', '⠇', '⠏'],
  },
  style: {
    answer: (text) => style.tech(`${symbols.arrow} ${text}`),
    message: (text, status) => (status === 'done' ? style.muted(text) : chalk.bold(style.text(text))),
    error: (text) => style.danger(`${symbols.cross} ${text}`),
    defaultAnswer: (text) => style.faint(`[${text}]`),
    help: (text) => style.muted(text),
    keysHelp: (text) => style.faint(text),
    highlight: (text) => chalk.bgHex(palette.selectionBg).hex(palette.selectionFg).bold(text),
    key: (text) => style.tech(`‹${text}›`),
    description: (text) => style.subtle(text),
    disabled: (text) => style.faint(text),
  },
};
