const path = require('path');
const { Pool, Client } = require('pg');

// Nạp biến môi trường từ server/.env hoặc thư mục gốc (chế độ yên lặng, không in log thừa)
require('dotenv').config({ path: path.resolve(__dirname, '../.env'), quiet: true });
require('dotenv').config({ path: path.resolve(__dirname, '../../.env'), quiet: true });

if (!process.env.DB_PASSWORD) {
  console.error('Lỗi: Thiếu cấu hình biến môi trường DB_PASSWORD trong file .env');
  process.exit(1);
}

const dbConfig = {
  user: process.env.DB_USER || 'postgres',
  password: process.env.DB_PASSWORD,
  host: process.env.DB_HOST || 'localhost',
  port: Number(process.env.DB_PORT) || 5432,
  database: process.env.DB_NAME || 'DATN_TN'
};

function createPool(overrides = {}) {
  const poolInstance = new Pool({
    ...dbConfig,
    max: 20,
    idleTimeoutMillis: 30000,
    ...overrides
  });

  poolInstance.on('error', (err) => {
    console.error('Lỗi bất ngờ trên client PostgreSQL kết nối rảnh:', err);
  });

  return poolInstance;
}

function createClient(overrides = {}) {
  return new Client({
    ...dbConfig,
    ...overrides
  });
}

module.exports = {
  dbConfig,
  createPool,
  createClient
};

