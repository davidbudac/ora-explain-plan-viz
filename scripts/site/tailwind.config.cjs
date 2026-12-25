// Tailwind v3 config for the static showcase pages (site/*.html).
// Compiled into site/assets/site.css by `npm run build:site-css` (run from the repo root).
module.exports = {
  content: ['./site/*.html'],
  theme: {
    extend: {
      // The app's default "graphite" neutrals (src/index.css), with 400-600 lifted a step for text contrast.
      colors: {
        slate: {
          50: '#f7f6f3', 100: '#edebe7', 200: '#dedad3', 300: '#c9c4bb', 400: '#aea89f', 500: '#8b857d',
          600: '#57534e', 700: '#3a363d', 800: '#29262d', 900: '#1b191e', 950: '#141216',
        },
      },
      fontFamily: {
        mono: ['JetBrains Mono', 'ui-monospace', 'SFMono-Regular', 'Menlo', 'Consolas', 'monospace'],
        sans: ['Archivo', 'system-ui', '-apple-system', 'Segoe UI', 'Roboto', 'Helvetica', 'Arial', 'sans-serif'],
      },
    },
  },
};
