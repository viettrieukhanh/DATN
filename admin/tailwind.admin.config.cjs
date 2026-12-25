const path = require('path');

module.exports = {
  content: [path.join(__dirname, 'index.html'), path.join(__dirname, 'admin.js')],
  theme: {
    extend: {
      colors: {
        background: '#f4f8f7',
        surface: '#ffffff',
        surfaceSubtle: '#edf4f2',
        surfaceHighlight: '#d8e4e0',
        primary: '#0f766e',
        lake: '#0284c7',
        textPrimary: '#0f241f',
        textSecondary: '#475e58'
      }
    }
  }
};
