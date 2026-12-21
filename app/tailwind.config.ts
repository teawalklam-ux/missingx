import type { Config } from 'tailwindcss'

export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        surface: {
          deep: '#1c1c1e',
          mid: '#2c2c2e',
          light: '#3a3a3c',
        },
        accent: {
          blue: '#0a84ff',
          green: '#30d158',
          orange: '#ff9f0a',
          red: '#ff453a',
        },
        hairline: 'rgba(255,255,255,0.10)',
      },
      fontFamily: {
        serif: ['Georgia', 'New York', 'Times New Roman', 'serif'],
        sans: ['-apple-system', 'BlinkMacSystemFont', 'Segoe UI', 'system-ui', 'sans-serif'],
        mono: ['ui-monospace', 'SFMono-Regular', 'Menlo', 'monospace'],
      },
      borderRadius: {
        card: '10px',
        panel: '14px',
        ctrl: '6px',
      },
      spacing: {
        row: '44px',
      },
    },
  },
  plugins: [],
} satisfies Config
