/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  darkMode: 'class',
  theme: {
    extend: {
      fontFamily: {
        screenplay: ['"Courier Prime"', 'Courier', 'monospace'],
        sans: ['Inter', 'system-ui', '-apple-system', 'sans-serif'],
      },
      colors: {
        script: {
          bg: '#121316',
          panel: '#1a1c23',
          card: '#222530',
          border: '#2e3240',
          text: '#e2e8f0',
          muted: '#94a3b8',
          accent: '#3b82f6',
          paper: '#fcfbf7',
          paperDark: '#191a1e'
        }
      }
    },
  },
  plugins: [],
}
