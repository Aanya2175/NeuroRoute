/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        bg: '#0a0b0e',
        panel: '#111318',
        panel2: '#161920',
        line: '#23262f',
        accent: { DEFAULT: '#6ee7b7', dim: '#34d399', soft: 'rgba(110,231,183,0.12)' },
        ink: { DEFAULT: '#e6e8ee', dim: '#9aa0ad', mute: '#646b79' },
      },
      fontFamily: {
        sans: ['Inter', 'ui-sans-serif', 'system-ui', 'Segoe UI', 'sans-serif'],
        mono: ['JetBrains Mono', 'ui-monospace', 'SFMono-Regular', 'Consolas', 'monospace'],
      },
    },
  },
  plugins: [],
}
