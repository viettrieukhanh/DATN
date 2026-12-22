/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        background: '#f4f8f7', // Sương sớm dịu (Light Executive)
        surface: '#ffffff', // Trắng sứ
        surfaceSubtle: '#edf4f2', // Ô phụ trà xanh nhạt
        surfaceHighlight: '#d8e4e0', // Viền & hover mảnh
        primary: '#0f766e', // Xanh Ngọc Trà (Chè Thái Nguyên)
        lake: '#0284c7', // Xanh Hồ Ba Bể
        textPrimary: '#0f241f', // Than ngọc đậm
        textSecondary: '#475e58', // Xám ngọc
      },
      fontFamily: {
        sans: ['Roboto', 'ui-sans-serif', 'system-ui', '-apple-system', 'BlinkMacSystemFont', 'Segoe UI', 'Helvetica Neue', 'Arial', 'sans-serif'],
      }
    },
  },
  plugins: [],
}
