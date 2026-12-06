/** @type {import('tailwindcss').Config} */

// Reads an RGB-channel CSS variable and keeps Tailwind's opacity modifiers working.
const token = (name) => `rgb(var(--${name}) / <alpha-value>)`;

const sans = ['"Instrument Sans"', 'ui-sans-serif', 'system-ui', 'sans-serif'];
const display = ['"Bricolage Grotesque Variable"', ...sans];

export default {
  darkMode: 'class',
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        // Daylight tokens: switch automatically with the `.dark` class.
        day: {
          ground: token('day-ground'),
          surface: token('day-surface'),
          raised: token('day-raised'),
          line: token('day-line'),
          ink: token('day-ink'),
          muted: token('day-muted'),
          sun: token('day-sun'),
          'sun-soft': token('day-sun-soft'),
          danger: token('day-danger'),
          focus: token('day-focus'),
        },
        // Legacy aliases. `tdo-*` were light-mode values and `tdo-dark-*` dark-mode
        // values (pages pair them as `x dark:x-dark`), so each points at the fixed
        // palette of its mode. Remove once every page uses `day-*`.
        tdo: {
          bg: token('day-l-ground'),
          surface: token('day-l-raised'),
          border: token('day-l-line'),
          secondary: token('day-l-muted'),
          primary: token('day-l-ink'),
          dark: {
            bg: token('day-d-ground'),
            surface: token('day-d-surface'),
            card: token('day-d-raised'),
            border: token('day-d-line'),
            secondary: token('day-d-muted'),
            primary: token('day-d-ink'),
          },
        },
      },
      fontFamily: {
        sans,
        display,
        // No monospace in Daylight: legacy font-mono renders as UI sans with tabular figures.
        mono: sans,
      },
      // Instrument Sans is loaded at 400/500/600 only: `font-bold` uses 600 instead of a faked bold.
      fontWeight: {
        bold: '600',
      },
      // 1.25 type scale. Body is 14px.
      fontSize: {
        'day-xs': ['12px', { lineHeight: '1.5' }],
        'day-sm': ['14px', { lineHeight: '1.5' }],
        'day-md': ['16px', { lineHeight: '1.5' }],
        'day-lg': ['20px', { lineHeight: '1.15' }],
        'day-xl': ['25px', { lineHeight: '1.15', letterSpacing: '-0.02em' }],
        'day-2xl': ['31px', { lineHeight: '1.15', letterSpacing: '-0.02em' }],
        'day-3xl': ['39px', { lineHeight: '1.15', letterSpacing: '-0.02em' }],
        'day-4xl': ['49px', { lineHeight: '1.15', letterSpacing: '-0.02em' }],
      },
      // Radius by hierarchy
      borderRadius: {
        container: '16px',
        control: '10px',
      },
      // The only shadow in the system
      boxShadow: {
        modal: '0 24px 48px -12px rgb(var(--day-l-ink) / 0.25)',
      },
    },
  },
  plugins: [],
}
