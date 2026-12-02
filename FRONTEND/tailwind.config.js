/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx,scss}'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['Inter', 'system-ui', 'Segoe UI', 'sans-serif'],
        mono: ['JetBrains Mono', 'Cascadia Code', 'Consolas', 'monospace'],
      },
      colors: {
        panel: {
          bg: '#0b1120',
          card: '#111a2e',
          border: '#1f2a44',
          muted: '#8b98b8',
        },
      },
    },
  },
  plugins: [],
};
