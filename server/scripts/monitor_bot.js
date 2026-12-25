/**
 * Bot Telegram giám sát & điều khiển máy chủ RMX2032 (hoặc PC) từ điện thoại chính (Realme Neo7).
 * Chạy độc lập với webgis-api (không cài thêm npm package, dùng Node fetch có sẵn).
 *
 * Cấu hình trong server/.env:
 *   TELEGRAM_BOT_TOKEN=<token tu @BotFather>
 *   TELEGRAM_CHAT_ID=<chat_id cua ban>
 *
 * Chạy trên Termux (RMX2032):
 *   pm2 start ~/webgis/server/scripts/monitor_bot.js --name monitor-bot && pm2 save
 */

const path = require('path');
const os = require('os');
const { execFile } = require('child_process');
require('dotenv').config({ path: path.join(__dirname, '../.env') });

const BOT_TOKEN = (process.env.TELEGRAM_BOT_TOKEN || '').trim();
const ALLOWED_CHAT_ID = (process.env.TELEGRAM_CHAT_ID || '').trim();
const API_PORT = Number(process.env.PORT || 3001);
const API_BASE = `http://127.0.0.1:${API_PORT}`;
const ADMIN_KEY = (process.env.ADMIN_SECRET_KEY || '').trim();
const PM2_BIN = process.env.PM2_BIN || 'pm2';

if (!BOT_TOKEN || !ALLOWED_CHAT_ID) {
  console.error('[monitor-bot] Thieu TELEGRAM_BOT_TOKEN hoac TELEGRAM_CHAT_ID trong server/.env');
  process.exit(1);
}

const TG_API = `https://api.telegram.org/bot${BOT_TOKEN}`;
let updateOffset = 0;
let healthFailStreak = 0;
let alertDownSent = false;
let lastBatteryAlertMs = 0;

function runExec(cmd, args, timeoutMs = 15000) {
  return new Promise((resolve) => {
    execFile(cmd, args, { timeout: timeoutMs, maxBuffer: 512 * 1024 }, (err, stdout, stderr) => {
      resolve({ ok: !err, stdout: (stdout || '').trim(), stderr: (stderr || '').trim(), err });
    });
  });
}

async function sendMessage(text) {
  try {
    const res = await fetch(`${TG_API}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: ALLOWED_CHAT_ID,
        text: String(text).slice(0, 3900)
      })
    });
    if (!res.ok) {
      console.error('[monitor-bot] sendMessage HTTP', res.status);
    }
  } catch (err) {
    console.error('[monitor-bot] sendMessage loi:', err.message);
  }
}

async function getBatteryInfo() {
  const res = await runExec('termux-battery-status', [], 5000);
  if (!res.ok || !res.stdout) return null;
  try {
    return JSON.parse(res.stdout);
  } catch {
    return null;
  }
}

async function getHealth() {
  try {
    const res = await fetch(`${API_BASE}/health`, { signal: AbortSignal.timeout(5000) });
    const data = await res.json().catch(() => ({}));
    return { ok: res.ok && data.status === 'ok', status: res.status, database: data.database || 'unknown' };
  } catch (err) {
    return { ok: false, status: 0, database: err.message };
  }
}

async function getPm2Summary() {
  const res = await runExec(PM2_BIN, ['jlist'], 8000);
  if (!res.ok || !res.stdout) return 'PM2: không gọi được';
  try {
    const list = JSON.parse(res.stdout);
    if (!Array.isArray(list) || list.length === 0) return 'PM2: chưa có tiến trình nào';
    return list
      .map((p) => `• ${p.name}: ${p.pm2_env?.status || '?'} (restart: ${p.pm2_env?.restart_time ?? 0})`)
      .join('\n');
  } catch {
    return 'PM2: không đọc được danh sách';
  }
}

function formatMem() {
  const total = Math.round(os.totalmem() / 1048576);
  const used = Math.max(0, total - Math.round(os.freemem() / 1048576));
  const pct = total > 0 ? Math.round((used / total) * 100) : 0;
  return `${used}/${total} MB (${pct}%)`;
}

async function buildStatusReport() {
  const [health, battery, pm2Text] = await Promise.all([
    getHealth(),
    getBatteryInfo(),
    getPm2Summary()
  ]);
  const lines = [
    `📡 WebGIS Server (${os.hostname()})`,
    `API /health: ${health.ok ? '✅ OK' : '❌ LỖI'} | DB: ${health.database}`,
    `RAM: ${formatMem()} | Load: ${os.loadavg()[0].toFixed(2)}`
  ];
  if (battery && typeof battery.percentage === 'number') {
    lines.push(`🔋 Pin: ${battery.percentage}% (${battery.status || '?'})`);
  }
  lines.push('', 'Tiến trình PM2:', pm2Text);
  return lines.join('\n');
}

async function buildUsersReport() {
  try {
    if (!ADMIN_KEY) return '❌ Thiếu ADMIN_SECRET_KEY trong server/.env để đọc /api/admin/server-status.';
    const res = await fetch(`${API_BASE}/api/admin/server-status`, {
      headers: { 'x-admin-key': ADMIN_KEY },
      signal: AbortSignal.timeout(5000)
    });
    if (!res.ok) return `❌ Không lấy được thống kê người dùng (HTTP ${res.status}).`;
    const snap = await res.json();
    const t = snap.traffic || {};
    const lines = [
      `👥 Truy cập gần đây:`,
      `• 5 phút qua: ${t.logged_in_5m ?? 0} tài khoản · ${t.guests_5m ?? 0} khách`,
      `• 1 giờ qua: ${t.logged_in_1h ?? 0} tài khoản · ${t.guests_1h ?? 0} khách`,
      `• Tổng req: ${t.total_requests ?? 0} (tile: ${t.tile_requests ?? 0})`,
      `• PostgreSQL: ${snap.database?.total_connections ?? 0} kết nối (${snap.database?.active_queries ?? 0} active)`
    ];
    const accounts = (snap.active_accounts || []).slice(0, 8);
    if (accounts.length > 0) {
      lines.push('', '🔑 Tài khoản đang/mới hoạt động:');
      for (const a of accounts) {
        const tm = new Date(a.last_seen).toLocaleTimeString('vi-VN');
        const dot = a.online_5m ? '🟢' : '⚪';
        lines.push(`${dot} ${a.ho_ten || a.user} (@${a.user}, ${a.vai_tro || '?'}) — ${a.requests_1h} req · ${tm}`);
      }
    }
    const guests = (snap.active_guests || []).slice(0, 8);
    if (guests.length > 0) {
      lines.push('', '🌐 Khách (chưa đăng nhập):');
      for (const g of guests) {
        const tm = new Date(g.last_seen).toLocaleTimeString('vi-VN');
        const dot = g.online_5m ? '🟢' : '⚪';
        lines.push(`${dot} ${g.ip} — ${g.requests_1h} req · ${tm}`);
      }
    }
    return lines.join('\n');
  } catch (err) {
    return `❌ Lỗi kết nối API nội bộ: ${err.message}`;
  }
}

async function handleCommand(rawText) {
  const cmd = rawText.trim().split(/\s+/)[0].toLowerCase().replace(/@.*$/, '');
  switch (cmd) {
    case '/start':
    case '/help':
      return sendMessage([
        'Lệnh quản lý WebGIS Server (RMX2032):',
        '/status — tình trạng API, DB, RAM, pin, PM2',
        '/users — IP & người dùng đang truy cập',
        '/logs — 20 dòng log mới nhất của webgis-api',
        '/restart — reload webgis-api qua PM2',
        '/tunnel_cf — bật Cloudflare tunnel',
        '/tunnel_ng — bật Ngrok tunnel',
        '/tunnel_stop — dừng cả 2 tunnel'
      ].join('\n'));
    case '/status':
      return sendMessage(await buildStatusReport());
    case '/users':
      return sendMessage(await buildUsersReport());
    case '/logs': {
      const res = await runExec(PM2_BIN, ['logs', 'webgis-api', '--lines', '20', '--nostream']);
      return sendMessage(res.stdout || res.stderr || 'Không có log.');
    }
    case '/restart': {
      const res = await runExec(PM2_BIN, ['reload', 'webgis-api']);
      return sendMessage(res.ok ? '✅ Đã reload webgis-api.' : `❌ Reload lỗi: ${res.stderr || res.err?.message}`);
    }
    case '/tunnel_cf': {
      const res = await runExec(PM2_BIN, ['start', 'cloudflare-tunnel']);
      return sendMessage(res.ok ? '✅ Đã bật cloudflare-tunnel.' : `❌ Lỗi: ${res.stderr || res.err?.message}`);
    }
    case '/tunnel_ng': {
      const res = await runExec(PM2_BIN, ['start', 'ngrok-tunnel']);
      return sendMessage(res.ok ? '✅ Đã bật ngrok-tunnel.' : `❌ Lỗi: ${res.stderr || res.err?.message}`);
    }
    case '/tunnel_stop': {
      await runExec(PM2_BIN, ['stop', 'cloudflare-tunnel']);
      await runExec(PM2_BIN, ['stop', 'ngrok-tunnel']);
      return sendMessage('🛑 Đã dừng cloudflare-tunnel và ngrok-tunnel.');
    }
    default:
      return sendMessage('Lệnh chưa hỗ trợ. Gõ /help để xem danh sách.');
  }
}

async function pollLoop() {
  while (true) {
    try {
      const res = await fetch(`${TG_API}/getUpdates?timeout=25&offset=${updateOffset}`, {
        signal: AbortSignal.timeout(35000)
      });
      if (res.ok) {
        const data = await res.json();
        for (const upd of data.result || []) {
          updateOffset = Math.max(updateOffset, upd.update_id + 1);
          const msg = upd.message;
          if (!msg || typeof msg.text !== 'string') continue;
          // Khóa cứng chỉ nhận lệnh từ đúng TELEGRAM_CHAT_ID của chủ máy chủ
          if (String(msg.chat?.id) !== ALLOWED_CHAT_ID) continue;
          await handleCommand(msg.text);
        }
      }
    } catch {
      await new Promise((r) => setTimeout(r, 3000));
    }
  }
}

async function monitorChecks() {
  const health = await getHealth();
  if (!health.ok) {
    healthFailStreak += 1;
    if (healthFailStreak >= 2 && !alertDownSent) {
      alertDownSent = true;
      await sendMessage(`🚨 CẢNH BÁO: WebGIS API trên ${os.hostname()} mất phản hồi!\nChi tiết: ${health.database}`);
    }
  } else {
    if (alertDownSent) {
      await sendMessage(`✅ PHỤC HỒI: WebGIS API trên ${os.hostname()} đã online trở lại.`);
    }
    healthFailStreak = 0;
    alertDownSent = false;
  }

  const battery = await getBatteryInfo();
  if (battery && typeof battery.percentage === 'number') {
    const charging = String(battery.status || '').toUpperCase() === 'CHARGING';
    const now = Date.now();
    if (!charging && battery.percentage <= 20 && now - lastBatteryAlertMs > 30 * 60 * 1000) {
      lastBatteryAlertMs = now;
      await sendMessage(`⚠️ Pin RMX2032 còn ${battery.percentage}% (${battery.status}). Hãy kiểm tra sạc!`);
    }
  }
}

console.log(`[monitor-bot] Dang lang nghe lenh Telegram (API ${API_BASE})...`);
setInterval(monitorChecks, 60 * 1000);
pollLoop();
