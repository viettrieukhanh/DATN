    const TOKEN_KEY = 'webgis_auth_token';
    const TABLE_LABELS = {
      dan_cu: 'Dân cư', hanh_chinh: 'Hành chính', kx_diem: 'KT-XH (Điểm)',
      sv_diem: 'Sơn văn', tv_diem: 'Thủy văn (Điểm)', kx_tuyen: 'KT-XH/GT (Tuyến)', tv_tuyen: 'Thủy văn (Tuyến)'
    };
    const POINT_TABLE_OPTIONS = ['dan_cu', 'hanh_chinh', 'kx_diem', 'sv_diem', 'tv_diem'];
    const LINE_TABLE_OPTIONS = ['kx_tuyen', 'tv_tuyen'];
    const ROLE_LABELS = {
      dia_chinh: 'Địa chính', bien_tap: 'Xử lý địa danh', quan_ly: 'Cán bộ quản lý',
      kiem_lam: 'Kiểm lâm', quan_tri: 'Quản trị viên', giao_vien: 'Chỉ xem'
    };
    const STATUS_META = {
      cho_xu_ly: { label: 'Chờ xử lý', cls: 'bg-amber-100 text-amber-800' },
      dang_xu_ly: { label: 'Đã tiếp thu', cls: 'bg-sky-100 text-sky-800' },
      da_xu_ly: { label: 'Đã xử lý', cls: 'bg-emerald-100 text-emerald-800' },
      cho_duyet: { label: 'Chờ duyệt', cls: 'bg-amber-100 text-amber-800' },
      da_duyet: { label: 'Đã duyệt', cls: 'bg-emerald-100 text-emerald-800' },
      tu_choi: { label: 'Từ chối', cls: 'bg-red-100 text-red-800' }
    };
    const ACTION_LABELS = { them: 'Thêm mới', sua: 'Chỉnh sửa', xoa: 'Xóa' };

    function isPersistentRole(role) {
      return role === 'quan_tri' || role === 'quan_ly';
    }
    function saveAuthToken(token, role) {
      try {
        if (isPersistentRole(role)) {
          sessionStorage.removeItem(TOKEN_KEY);
          localStorage.setItem(TOKEN_KEY, token);
        } else {
          localStorage.removeItem(TOKEN_KEY);
          sessionStorage.setItem(TOKEN_KEY, token);
        }
      } catch {}
    }
    function clearAuthToken() {
      try {
        sessionStorage.removeItem(TOKEN_KEY);
        localStorage.removeItem(TOKEN_KEY);
      } catch {}
    }
    function readStoredToken() {
      try {
        return sessionStorage.getItem(TOKEN_KEY) || localStorage.getItem(TOKEN_KEY) || '';
      } catch {
        return '';
      }
    }
    let authToken = readStoredToken();
    let inspectSeq = 0;
    let currentUser = null;
    let activeTab = 'points';
    let rawUploadedGeoJson = null;
    let currentGeoJson = null;
    let currentFileName = '';
    let lastInspectResult = null;
    const PAGE_SIZE = 10;
    let lastPoints = [];
    let lastLines = [];
    let lastHistory = [];
    let lastBatches = [];
    let lastUsers = [];
    let batchPage = 1;
    let proposalPage = 1;
    let userPage = 1;

    const loginSection = document.getElementById('login-section');
    const portalContent = document.getElementById('portal-content');
    const logoutBtn = document.getElementById('logout-btn');
    const usersSection = document.getElementById('users-section');
    const importSection = document.getElementById('import-section');
    const dbStatusSection = document.getElementById('db-status-section');
    const monitorSection = document.getElementById('monitor-section');
    let monitorTimer = null;
    let sessionWs = null;
    let sessionWsReconnectTimer = null;
    let sessionWsStopped = true;
    const importTableEl = document.getElementById('import-table');
    const importFileEl = document.getElementById('import-file');
    const importNoteEl = document.getElementById('import-note');
    const importReport = document.getElementById('import-report');
    const filterStatusEl = document.getElementById('filter-status');
    const exportCrsEl = document.getElementById('export-crs');

    function esc(val) {
      return String(val ?? '')
        .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
    }

    function fmtDateTime(val) {
      if (!val) return '—';
      const d = new Date(val);
      if (Number.isNaN(d.getTime())) return '—';
      return d.toLocaleString('vi-VN', {
        hour: '2-digit',
        minute: '2-digit',
        day: '2-digit',
        month: '2-digit',
        year: 'numeric'
      });
    }

    function authHeaders(extra = {}) {
      return { 'Content-Type': 'application/json', ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}), ...extra };
    }

    async function apiFetch(url, options = {}) {
      const headers = options.headers || (authToken ? { Authorization: `Bearer ${authToken}` } : {});
      const res = await fetch(url, { ...options, headers });
      const data = await res.json().catch(() => ({}));
      if (res.status === 401 && !url.startsWith('/api/auth/login') && authToken) {
        handleSessionEnded(data.error);
      }
      return { res, data };
    }

    function showPortal(user) {
      currentUser = user;
      loginSection.classList.add('hidden');
      portalContent.classList.remove('hidden');
      portalContent.classList.add('flex', 'flex-col', 'gap-6');
      logoutBtn.classList.remove('hidden');

      const isAdmin = user.vai_tro === 'quan_tri';
      const isManager = user.vai_tro === 'quan_ly';
      const isEditor = !isAdmin && !isManager;
      document.title = isAdmin
        ? 'Phân hệ Quản trị Hệ thống — WebGIS Thái Nguyên'
        : isManager
          ? 'Phân hệ Phê duyệt Dữ liệu — WebGIS Thái Nguyên'
          : 'Phân hệ Xử lý Địa danh — WebGIS Thái Nguyên';
      document.getElementById('portal-eyebrow').textContent = isAdmin
        ? 'Phân hệ Quản trị Hệ thống'
        : isManager
          ? 'Phân hệ Cán bộ Quản lý'
          : 'Phân hệ Xử lý Địa danh (GIS)';
      document.getElementById('portal-title').textContent = isAdmin
        ? 'Giám sát Server, CSDL & Tài khoản'
        : isManager
          ? 'Đối chiếu & Phê duyệt Cập nhật CSDL'
          : 'Yêu cầu Địa danh & Chuẩn hóa GeoJSON';
      const expectedPath = isAdmin ? '/admin/' : isManager ? '/phe-duyet/' : '/xu-ly/';
      if (location.pathname !== expectedPath) {
        window.history.replaceState({}, '', expectedPath + location.search);
      }
      document.getElementById('user-greeting').textContent = `${user.ho_ten} (${user.username})`;
      document.getElementById('user-role-desc').textContent = isAdmin
        ? 'Quyền: Quản trị viên — Quản lý tài khoản cán bộ, giám sát hệ thống và hiện trạng CSDL.'
        : isManager
          ? 'Quyền: Cán bộ quản lý — Đối chiếu 2 lớp trên bản đồ và phê duyệt / từ chối lô GeoJSON cập nhật CSDL gốc.'
          : 'Quyền: Biên tập / Xử lý địa danh — Xem trước đề xuất địa chính (Tiếp thu / Từ chối), xuất và nộp lô GeoJSON.';
      document.getElementById('import-hint-text').textContent = isAdmin
        ? 'Bạn có thể kiểm tra hệ tọa độ hoặc thay thế trực tiếp bảng gốc.'
        : 'Sau khi file đạt chuẩn EPSG:4326, bấm "Nộp lô chờ duyệt" để Cán bộ quản lý xem xét.';
      importSection.classList.toggle('hidden', isManager);
      dbStatusSection.classList.toggle('hidden', !isAdmin);
      usersSection.classList.toggle('hidden', !isAdmin);
      monitorSection.classList.toggle('hidden', !isAdmin);

      const sessionSec = document.getElementById('session-section');
      const alertSec = document.getElementById('rejected-batch-alert');
      const batchesSec = document.getElementById('batches-section');
      const proposalsSec = document.getElementById('proposals-section');
      if (isEditor) {
        if (sessionSec) sessionSec.style.order = '1';
        if (alertSec) alertSec.style.order = '2';
        if (proposalsSec) proposalsSec.style.order = '3';
        importSection.style.order = '4';
        if (batchesSec) batchesSec.style.order = '5';
      } else {
        [sessionSec, alertSec, proposalsSec, importSection, batchesSec].forEach((el) => {
          if (el) el.style.order = '';
        });
        if (alertSec) alertSec.classList.add('hidden');
      }
      if (isAdmin) startMonitorPolling();
      startSessionWs();
      loadAll();
    }

    function startMonitorPolling() {
      if (monitorTimer) clearInterval(monitorTimer);
      monitorTimer = setInterval(() => {
        if (!document.hidden && currentUser?.vai_tro === 'quan_tri') {
          refreshMonitorOnly();
        }
      }, 5000);
    }

    function stopPortalTimers() {
      if (monitorTimer) { clearInterval(monitorTimer); monitorTimer = null; }
      sessionWsStopped = true;
      if (sessionWsReconnectTimer) { clearTimeout(sessionWsReconnectTimer); sessionWsReconnectTimer = null; }
      if (sessionWs) {
        try { sessionWs.close(); } catch { /* ignore */ }
        sessionWs = null;
      }
    }

    function handleSessionEnded(msg) {
      clearAuthToken();
      authToken = '';
      currentUser = null;
      stopPortalTimers();
      document.getElementById('session-alert-msg').textContent =
        msg || 'Cảnh báo: Tài khoản của bạn vừa được đăng nhập từ thiết bị hoặc trình duyệt khác. Phiên làm việc tại đây đã kết thúc.';
      document.getElementById('session-alert-modal').classList.remove('hidden');
    }

    function startSessionWs() {
      if (!authToken || !currentUser) return;
      sessionWsStopped = false;
      if (sessionWsReconnectTimer) { clearTimeout(sessionWsReconnectTimer); sessionWsReconnectTimer = null; }
      if (sessionWs) {
        try { sessionWs.close(); } catch { /* ignore */ }
        sessionWs = null;
      }
      const wsProto = location.protocol === 'https:' ? 'wss://' : 'ws://';
      const socket = new WebSocket(`${wsProto}${location.host}/ws/session`);
      sessionWs = socket;

      socket.onopen = () => {
        if (sessionWsStopped || !authToken) {
          socket.close();
          return;
        }
        socket.send(JSON.stringify({ type: 'auth', token: authToken }));
      };

      socket.onmessage = (event) => {
        try {
          const data = JSON.parse(String(event.data));
          if (data && data.event === 'session_ended') {
            handleSessionEnded(data.message);
          }
        } catch {
          // Bỏ qua gói tin không hợp lệ
        }
      };

      socket.onclose = (event) => {
        if (sessionWs === socket) sessionWs = null;
        if (sessionWsStopped || !authToken || !currentUser || event.code === 4001) return;
        sessionWsReconnectTimer = setTimeout(startSessionWs, 3000);
      };
    }

    async function verifyActiveSession() {
      if (!authToken || !currentUser || document.hidden) return false;
      try {
        const res = await fetch('/api/auth/me', {
          headers: { Authorization: `Bearer ${authToken}` }
        });
        if (res.status === 401) {
          const data = await res.json().catch(() => ({}));
          handleSessionEnded(data.error);
          return false;
        }
        return true;
      } catch {
        // Bỏ qua lỗi mạng tạm thời
        return true;
      }
    }

    document.getElementById('session-alert-ok-btn').addEventListener('click', () => {
      window.location.href = getMapHomeUrl();
    });

    function showLogin(msg) {
      currentUser = null;
      stopPortalTimers();
      loginSection.classList.remove('hidden');
      portalContent.classList.add('hidden');
      portalContent.classList.remove('flex', 'flex-col', 'gap-6');
      logoutBtn.classList.add('hidden');
      const errEl = document.getElementById('login-err');
      if (msg) {
        errEl.textContent = msg;
        errEl.classList.remove('hidden');
      } else {
        errEl.classList.add('hidden');
      }
    }

    async function checkSession() {
      if (!authToken) return showLogin('');
      try {
        const res = await fetch('/api/auth/me', { headers: { Authorization: `Bearer ${authToken}` } });
        if (res.status === 401 || res.status === 403) {
          clearAuthToken();
          authToken = '';
          return showLogin('');
        }
        if (!res.ok) {
          return showLogin('Máy chủ tạm thời gián đoạn, vui lòng tải lại sau ít giây.');
        }
        const data = await res.json().catch(() => ({}));
        if (data.user && (data.user.vai_tro === 'quan_tri' || data.user.vai_tro === 'quan_ly' || data.user.vai_tro === 'bien_tap')) {
          saveAuthToken(authToken, data.user.vai_tro);
          return showPortal(data.user);
        }
        return showLogin('Tài khoản hiện tại không có quyền vào cổng Xử lý GIS / Quản lý / Quản trị.');
      } catch {
        return showLogin('Không kết nối được tới máy chủ API.');
      }
    }

    const forceLoginBox = document.getElementById('force-login-box');
    const loginSubmitBtn = document.getElementById('login-submit-btn');

    function setForceLoginVisible(visible) {
      forceLoginBox.classList.toggle('hidden', !visible);
      loginSubmitBtn.classList.toggle('hidden', visible);
    }

    async function submitPortalLogin(force = false) {
      const username = document.getElementById('login-username').value.trim();
      const password = document.getElementById('login-password').value;
      try {
        const res = await fetch('/api/auth/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ username, password, force })
        });
        const data = await res.json();
        if (res.status === 409 && data.code === 'SESSION_ACTIVE') {
          setForceLoginVisible(true);
          return showLogin(data.error || 'Tài khoản này đang được sử dụng ở nơi khác.');
        }
        if (!res.ok || !data.token) {
          setForceLoginVisible(false);
          return showLogin(data.error || 'Đăng nhập thất bại.');
        }
        if (data.user.vai_tro !== 'quan_tri' && data.user.vai_tro !== 'quan_ly' && data.user.vai_tro !== 'bien_tap') {
          setForceLoginVisible(false);
          return showLogin('Chỉ tài khoản Biên tập, Cán bộ quản lý hoặc Quản trị viên mới được phép truy cập trang này.');
        }
        setForceLoginVisible(false);
        authToken = data.token;
        saveAuthToken(authToken, data.user.vai_tro);
        document.getElementById('login-password').value = '';
        showPortal(data.user);
      } catch {
        showLogin('Lỗi kết nối máy chủ.');
      }
    }

    document.getElementById('login-form').addEventListener('submit', (e) => {
      e.preventDefault();
      submitPortalLogin(false);
    });
    document.getElementById('force-login-btn').addEventListener('click', () => submitPortalLogin(true));
    document.getElementById('force-cancel-btn').addEventListener('click', () => {
      setForceLoginVisible(false);
      showLogin('');
    });
    document.getElementById('login-username').addEventListener('input', () => setForceLoginVisible(false));
    document.getElementById('login-password').addEventListener('input', () => setForceLoginVisible(false));

    logoutBtn.addEventListener('click', async () => {
      const tokenToRevoke = authToken;
      clearAuthToken();
      authToken = '';
      stopPortalTimers();
      if (tokenToRevoke) {
        try {
          await fetch('/api/auth/logout', {
            method: 'POST',
            headers: { Authorization: `Bearer ${tokenToRevoke}` },
            keepalive: true
          });
        } catch {
          // Bỏ qua lỗi mạng khi đăng xuất
        }
      }
      window.location.href = getMapHomeUrl();
    });

    function getMapHomeUrl() {
      return location.port === '3001' ? `${location.protocol}//${location.hostname}:5173/` : '/';
    }

    function paginateList(items, page, size = PAGE_SIZE) {
      const totalPages = Math.max(1, Math.ceil(items.length / size));
      const safePage = Math.min(Math.max(1, page), totalPages);
      const start = (safePage - 1) * size;
      return { page: safePage, totalPages, slice: items.slice(start, start + size) };
    }

    function renderPagination(elId, total, page, size, onChange) {
      const el = document.getElementById(elId);
      if (!el) return;
      if (total <= size) {
        el.innerHTML = total > 0 ? `<span>Hiển thị ${total} / ${total} bản ghi</span>` : '';
        return;
      }
      const totalPages = Math.max(1, Math.ceil(total / size));
      const from = (page - 1) * size + 1;
      const to = Math.min(page * size, total);
      el.innerHTML = `
        <span>Hiển thị ${from}–${to} / ${total} bản ghi (Trang ${page}/${totalPages})</span>
        <div class="inline-flex items-center gap-1.5">
          <button type="button" data-pg="${page - 1}" ${page <= 1 ? 'disabled' : ''} class="px-2.5 py-1 rounded border border-surfaceHighlight bg-background hover:bg-surfaceSubtle disabled:opacity-40">Trước</button>
          <button type="button" data-pg="${page + 1}" ${page >= totalPages ? 'disabled' : ''} class="px-2.5 py-1 rounded border border-surfaceHighlight bg-background hover:bg-surfaceSubtle disabled:opacity-40">Sau</button>
        </div>
      `;
      el.querySelectorAll('[data-pg]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const next = Number(btn.dataset.pg);
          if (next >= 1 && next <= totalPages) onChange(next);
        });
      });
    }

    async function loadAll() {
      try {
        // Luôn tải đủ đề xuất đang mở để countAcceptedProposals() và cảnh báo lô không bị sai lệch theo bộ lọc
        const reqs = [
          apiFetch('/api/proposals/points'),
          apiFetch('/api/proposals/lines'),
          apiFetch('/api/proposals/history'),
          apiFetch('/api/admin/import/batches')
        ];
        if (currentUser?.vai_tro === 'quan_tri') {
          reqs.push(apiFetch('/api/system/data-status'));
          reqs.push(apiFetch('/api/admin/users'));
          reqs.push(apiFetch('/api/admin/server-status'));
        }
        const [ptsOut, linesOut, histOut, batchOut, sysOut, userOut, monOut] = await Promise.all(reqs);
        if (!authToken) return;
        if (sysOut && sysOut.res.ok) {
          const sys = sysOut.data;
          document.getElementById('db-name').textContent = sys.database || 'DATN_TN';
          document.getElementById('tables-grid').innerHTML = Object.entries(sys.tables || {}).map(([name, info]) => `
          <div class="p-2.5 rounded-lg border border-surfaceHighlight bg-background flex items-center justify-between gap-2">
            <span class="font-mono font-medium truncate">${esc(name)}</span>
            <span class="px-2 py-0.5 rounded text-[11px] font-medium shrink-0 ${info.ready ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'}">
              ${info.ready ? Number(info.count).toLocaleString('vi-VN') + ' dòng' : 'Chờ dữ liệu'}
            </span>
          </div>
        `).join('');
        }

        const pts = ptsOut.data;
        const lines = linesOut.data;
        const hist = histOut.data;
        lastPoints = pts.ready && Array.isArray(pts.data) ? pts.data : [];
        lastLines = lines.ready && Array.isArray(lines.data) ? lines.data : [];
        lastHistory = hist.ready && Array.isArray(hist.data) ? hist.data : [];
        document.getElementById('point-count').textContent = lastPoints.length;
        document.getElementById('line-count').textContent = lastLines.length;
        document.getElementById('history-count').textContent = lastHistory.length;
        renderProposals();

        const batches = batchOut.data;
        lastBatches = batches.ready && Array.isArray(batches.data) ? batches.data : [];
        renderBatches(lastBatches);
        renderRejectedBatchAlert();

        if (userOut && userOut.res.ok) {
          const users = userOut.data;
          lastUsers = users.ready && Array.isArray(users.data) ? users.data : [];
          renderUsers(lastUsers);
        }
        if (monOut && monOut.res.ok) {
          renderMonitor(monOut.data);
        }
      } catch (err) {
        console.error(err);
      }
    }

    function fmtUptime(sec) {
      const s = Math.max(0, Number(sec || 0));
      const d = Math.floor(s / 86400);
      const h = Math.floor((s % 86400) / 3600);
      const m = Math.floor((s % 3600) / 60);
      return d > 0 ? `${d}n ${h}g ${m}p` : h > 0 ? `${h}g ${m}p` : `${m}p ${s % 60}s`;
    }

    const MONITOR_ROLE_META = {
      quan_tri: { label: 'Quản trị', cls: 'bg-teal-100 text-teal-800' },
      quan_ly: { label: 'Quản lý', cls: 'bg-indigo-100 text-indigo-800' },
      bien_tap: { label: 'Xử lý GIS', cls: 'bg-sky-100 text-sky-800' },
      dia_chinh: { label: 'Địa chính', cls: 'bg-emerald-100 text-emerald-800' },
      kiem_lam: { label: 'Kiểm lâm', cls: 'bg-amber-100 text-amber-800' },
      giao_vien: { label: 'Chỉ xem', cls: 'bg-slate-100 text-slate-700' }
    };

    function renderMonitor(snap) {
      const metaEl = document.getElementById('monitor-meta');
      metaEl.textContent = `${snap.hostname || 'server'} · ${snap.platform || ''} · Node ${snap.node_version || ''} · CPU load ${snap.cpu?.load_1m ?? 0}`;

      const kpis = [
        { label: 'Uptime server', value: fmtUptime(snap.uptime_sec), sub: `Khởi động ${snap.started_at ? new Date(snap.started_at).toLocaleTimeString('vi-VN') : '—'}` },
        { label: 'RAM hệ thống', value: `${snap.memory?.sys_used_pct ?? 0}%`, sub: `${snap.memory?.sys_used_mb ?? 0} / ${snap.memory?.sys_total_mb ?? 0} MB · Node ${snap.memory?.rss_mb ?? 0} MB` },
        {
          label: 'Đang dùng (5p qua)',
          value: `${snap.traffic?.logged_in_5m ?? 0} TK · ${snap.traffic?.guests_5m ?? 0} khách`,
          sub: `1h qua: ${snap.traffic?.logged_in_1h ?? 0} TK · ${snap.traffic?.guests_1h ?? 0} khách · ${Number(snap.traffic?.total_requests ?? 0).toLocaleString('vi-VN')} req`
        },
        { label: 'PostgreSQL', value: snap.database?.connected ? `${snap.database.total_connections} kết nối` : 'Mất kết nối', sub: snap.database?.connected ? `${snap.database.active_queries} truy vấn đang chạy` : 'Kiểm tra dịch vụ DB' }
      ];
      document.getElementById('monitor-kpis').innerHTML = kpis.map((k) => `
        <div class="p-3 rounded-lg border border-surfaceHighlight bg-background">
          <div class="text-[11px] text-textSecondary">${esc(k.label)}</div>
          <div class="text-base font-bold text-textPrimary tabular-nums mt-0.5">${esc(k.value)}</div>
          <div class="text-[10.5px] text-textSecondary truncate mt-0.5">${esc(k.sub)}</div>
        </div>
      `).join('');

      const clients = Array.isArray(snap.recent_clients) ? snap.recent_clients : [];
      document.getElementById('monitor-clients').innerHTML = clients.length === 0
        ? '<tr><td colspan="3" class="py-4 text-center text-textSecondary">Chưa có kết nối nào trong 1 giờ qua.</td></tr>'
        : clients.map((c) => {
          const isGuest = Boolean(c.is_guest || !c.user);
          const roleBadge = isGuest
            ? '<span class="px-1.5 py-0.5 rounded text-[10px] font-medium bg-slate-100 text-slate-700">Khách</span>'
            : `<span class="px-1.5 py-0.5 rounded text-[10px] font-semibold ${(MONITOR_ROLE_META[c.vai_tro] || MONITOR_ROLE_META.giao_vien).cls}">${esc((MONITOR_ROLE_META[c.vai_tro] || MONITOR_ROLE_META.giao_vien).label)}</span>`;
          const dot = c.online_5m
            ? '<span class="inline-block w-1.5 h-1.5 rounded-full bg-emerald-500 mr-1" title="Hoạt động trong 5 phút qua"></span>'
            : '<span class="inline-block w-1.5 h-1.5 rounded-full bg-slate-300 mr-1" title="Gần đây (5–60 phút)"></span>';
          const title = isGuest
            ? `<span class="font-mono font-medium">${esc(c.ip)}</span>`
            : `<span class="font-semibold">${esc(c.ho_ten || c.user)}</span> <span class="font-mono text-[10.5px] text-textSecondary">@${esc(c.user)}</span>`;
          return `
            <tr>
              <td class="py-2 px-2.5">
                <div class="flex flex-wrap items-center gap-1.5 text-[11px]">${dot}${title}${roleBadge}</div>
                <div class="text-[10.5px] text-textSecondary truncate max-w-[230px]">${isGuest ? '' : `${esc(c.ip)} · `}${esc(c.last_path || '')}</div>
              </td>
              <td class="py-2 px-2 text-right font-mono tabular-nums">${esc(c.requests_1h)}</td>
              <td class="py-2 px-2.5 text-right text-[11px] text-textSecondary whitespace-nowrap">${new Date(c.last_seen).toLocaleTimeString('vi-VN')}</td>
            </tr>
          `;
        }).join('');

      const reqs = Array.isArray(snap.recent_requests) ? snap.recent_requests : [];
      document.getElementById('monitor-requests').innerHTML = reqs.length === 0
        ? '<tr><td colspan="3" class="py-4 text-center text-textSecondary">Chưa có request API mới.</td></tr>'
        : reqs.map((r) => {
          const stCls = r.status >= 500 ? 'bg-red-100 text-red-800' : r.status >= 400 ? 'bg-amber-100 text-amber-800' : 'bg-emerald-100 text-emerald-800';
          const actor = r.user ? `${esc(r.ho_ten || r.user)} (@${esc(r.user)})` : `Khách · ${esc(r.ip)}`;
          return `
            <tr>
              <td class="py-1.5 px-2.5">
                <div class="font-mono text-[11px] truncate max-w-[240px]"><strong>${esc(r.method)}</strong> ${esc(r.path)}</div>
                <div class="text-[10px] text-textSecondary">${new Date(r.time).toLocaleTimeString('vi-VN')} · ${actor}</div>
              </td>
              <td class="py-1.5 px-2 text-right"><span class="px-1.5 py-0.5 rounded font-mono text-[10.5px] ${stCls}">${esc(r.status)}</span></td>
              <td class="py-1.5 px-2.5 text-right font-mono text-[11px] text-textSecondary tabular-nums">${esc(r.ms)}</td>
            </tr>
          `;
        }).join('');
    }

    async function refreshMonitorOnly() {
      if (!authToken || currentUser?.vai_tro !== 'quan_tri') return;
      try {
        const { res, data } = await apiFetch('/api/admin/server-status');
        if (res.ok) renderMonitor(data);
      } catch {
        // Bỏ qua lỗi mạng tạm thời khi tự làm mới
      }
    }

    function showBatchNotice(msg, isError = false) {
      const el = document.getElementById('batch-notice');
      if (!el) return;
      if (!msg) { el.classList.add('hidden'); return; }
      el.textContent = msg;
      el.className = isError
        ? 'rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800 font-medium'
        : 'rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-900 font-medium';
    }

    function countAcceptedProposals(sourceTable) {
      if (!sourceTable) return 0;
      return [...lastPoints, ...lastLines].filter(
        (r) => r.source_table === sourceTable && r.trang_thai === 'dang_xu_ly'
      ).length;
    }

    function renderRejectedBatchAlert() {
      const box = document.getElementById('rejected-batch-alert');
      if (!box) return;
      if (currentUser?.vai_tro !== 'bien_tap') {
        box.classList.add('hidden');
        box.innerHTML = '';
        return;
      }
      const latestByTable = new Map();
      for (const b of lastBatches) {
        if (!latestByTable.has(b.source_table)) {
          latestByTable.set(b.source_table, b);
        }
      }
      const rejectedLatest = [...latestByTable.values()].filter((b) => b.trang_thai === 'tu_choi');
      if (rejectedLatest.length === 0) {
        box.classList.add('hidden');
        box.innerHTML = '';
        return;
      }
      box.classList.remove('hidden');
      box.innerHTML = `
        <div class="font-semibold">Cần xử lý lại — Lô bị Quản lý từ chối:</div>
        <ul class="list-disc pl-4 space-y-0.5">
          ${rejectedLatest.map((b) => {
            const accepted = countAcceptedProposals(b.source_table);
            const tblLabel = TABLE_LABELS[b.source_table] || b.source_table;
            const reason = b.ly_do_tu_choi ? `"${esc(b.ly_do_tu_choi)}"` : 'Không có lý do';
            return `<li><strong>Lô #${esc(b.id)} (${esc(tblLabel)})</strong>: ${reason} — các đề xuất vẫn giữ <strong>Đã tiếp thu</strong> (${accepted} mục), hãy sửa lại trên phần mềm rồi nộp lô mới.</li>`;
          }).join('')}
        </ul>
      `;
    }

    function renderBatches(list = lastBatches) {
      const q = (document.getElementById('batch-search')?.value || '').trim().toLowerCase();
      const tbl = document.getElementById('batch-filter-table')?.value || '';
      const stFilter = document.getElementById('batch-filter-status')?.value || '';
      const filtered = list.filter((b) => {
        if (tbl && b.source_table !== tbl) return false;
        if (stFilter && b.trang_thai !== stFilter) return false;
        if (q) {
          const hay = `${b.id} ${b.file_name || ''} ${b.nguoi_gui || ''} ${b.ghi_chu || ''} ${b.ly_do_tu_choi || ''}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      });
      document.getElementById('batch-count').textContent = filtered.length;
      const tbody = document.getElementById('batch-rows');
      const isManager = currentUser?.vai_tro === 'quan_ly';
      if (filtered.length === 0) {
        tbody.innerHTML = '<tr><td colspan="7" class="py-4 text-center text-textSecondary">Không có lô GeoJSON nào khớp bộ lọc.</td></tr>';
        renderPagination('batch-pagination', 0, 1, PAGE_SIZE, () => {});
        return;
      }
      const { page, slice } = paginateList(filtered, batchPage);
      batchPage = page;
      const batchOffset = (batchPage - 1) * PAGE_SIZE;
      tbody.innerHTML = slice.map((b, idx) => {
        const st = STATUS_META[b.trang_thai] || { label: b.trang_thai, cls: 'bg-slate-100 text-slate-800' };
        const previewLink = b.trang_thai === 'cho_duyet'
          ? `<a href="${esc(getMapHomeUrl())}?preview_batch=${encodeURIComponent(b.id)}" class="inline-block px-2.5 py-1 rounded border border-primary/40 bg-emerald-50 text-primary hover:bg-emerald-100 text-[11px] font-semibold">Đối chiếu bản đồ</a>`
          : '';
        const approveBtns = isManager && b.trang_thai === 'cho_duyet'
          ? `
            <button type="button" data-approve="${esc(b.id)}" class="px-2.5 py-1 rounded bg-primary text-white hover:opacity-90 text-[11px] font-semibold">Phê duyệt &amp; Cập nhật</button>
            <button type="button" data-reject="${esc(b.id)}" class="px-2 py-1 rounded border border-red-200 bg-red-50 text-red-800 hover:bg-red-100 text-[11px] font-medium">Từ chối</button>
          `
          : '';
        const actionHtml = previewLink || approveBtns
          ? `${previewLink} ${approveBtns}`
          : `<span class="text-[11px] text-textSecondary">${b.trang_thai === 'tu_choi' ? 'Đã xóa file tạm' : 'Đã cập nhật CSDL'}</span>`;
        const decisionTrace = (b.nguoi_duyet || b.ngay_duyet)
          ? `<div class="mt-1 text-[10px] text-textSecondary tabular-nums">${b.trang_thai === 'tu_choi' ? 'Từ chối' : 'Duyệt'}: ${esc(b.nguoi_duyet || '—')} · ${esc(fmtDateTime(b.ngay_duyet))}</div>`
          : '';
        return `
          <tr>
            <td class="py-2.5 pr-2 font-mono tabular-nums whitespace-nowrap">
              <div>${batchOffset + idx + 1}</div>
              <div class="text-[10px] text-textSecondary">Lô #${esc(b.id)}</div>
            </td>
            <td class="py-2.5 pr-2 font-mono">${esc(b.source_table)}</td>
            <td class="py-2.5 pr-2">${esc(b.file_name)}</td>
            <td class="py-2.5 pr-2 font-mono">${Number(b.so_dong_cu).toLocaleString('vi-VN')} → <strong>${Number(b.so_dong_moi).toLocaleString('vi-VN')}</strong></td>
            <td class="py-2.5 pr-2 text-[11px]">
              <div>Gửi: <strong>${esc(b.nguoi_gui)}</strong> · <span class="tabular-nums text-textSecondary">${esc(fmtDateTime(b.ngay_tao))}</span></div>
              ${b.ghi_chu ? `<div class="text-textSecondary">${esc(b.ghi_chu)}</div>` : ''}
              ${b.ly_do_tu_choi ? `<div class="text-red-700">Lý do: ${esc(b.ly_do_tu_choi)}</div>` : ''}
            </td>
            <td class="py-2.5 pr-2">
              <span class="px-2 py-0.5 rounded text-[11px] font-medium ${st.cls}">${esc(st.label)}</span>
              ${decisionTrace}
            </td>
            <td class="py-2.5 text-right whitespace-nowrap space-x-1">${actionHtml}</td>
          </tr>
        `;
      }).join('');

      renderPagination('batch-pagination', filtered.length, batchPage, PAGE_SIZE, (nextPage) => {
        batchPage = nextPage;
        renderBatches();
      });

      tbody.querySelectorAll('[data-approve]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const batch = lastBatches.find((item) => String(item.id) === String(btn.dataset.approve));
          const acceptedCount = countAcceptedProposals(batch?.source_table);
          const extraWarn = acceptedCount > 0
            ? `\n\nLưu ý: Hệ thống sẽ tự động chuyển ${acceptedCount} đề xuất "Đã tiếp thu" của lớp ${batch.source_table} sang Đã xử lý.`
            : '';
          const ok = await uiConfirm({
            title: `Phê duyệt lô #${btn.dataset.approve}`,
            message: `Xác nhận cập nhật trực tiếp dữ liệu lô #${btn.dataset.approve} vào bảng gốc?${extraWarn}`,
            confirmText: 'Phê duyệt & Cập nhật',
            tone: 'primary'
          });
          if (!ok) return;
          btn.disabled = true;
          try {
            const { res, data } = await apiFetch(`/api/admin/import/batches/${encodeURIComponent(btn.dataset.approve)}/approve`, {
              method: 'POST', headers: authHeaders()
            });
            if (!authToken) return;
            if (!res.ok) {
              showBatchNotice(data.error || 'Phê duyệt thất bại.', true);
              return;
            }
            const archivedMsg = data.archived_proposals_count > 0
              ? `; đã tự động chuyển ${data.archived_proposals_count} đề xuất sang Đã xử lý`
              : '';
            showBatchNotice(`Dữ liệu bảng ${data.target_table} đã được phê duyệt và cập nhật (${data.previous_count} → ${data.inserted_count} dòng), đã xóa file tạm${archivedMsg}.`);
            await loadAll();
          } catch {
            showBatchNotice('Lỗi kết nối máy chủ khi phê duyệt lô.', true);
          } finally {
            btn.disabled = false;
          }
        });
      });

      tbody.querySelectorAll('[data-reject]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const reason = await uiPrompt({
            title: `Từ chối lô #${btn.dataset.reject}`,
            message: 'Nhập lý do từ chối để bên xử lý địa danh nắm rõ và nộp lại:',
            label: 'Lý do từ chối',
            placeholder: 'VD: Sai vị trí 2 điểm dân cư ở xã...',
            multiline: true,
            confirmText: 'Từ chối lô',
            tone: 'danger',
            validate: (v) => (!v.trim() ? 'Vui lòng nhập lý do từ chối.' : '')
          });
          if (reason === null) return;
          btn.disabled = true;
          try {
            const { res, data } = await apiFetch(`/api/admin/import/batches/${encodeURIComponent(btn.dataset.reject)}/reject`, {
              method: 'POST', headers: authHeaders(),
              body: JSON.stringify({ ly_do_tu_choi: reason.trim() })
            });
            if (!authToken) return;
            if (!res.ok) { showBatchNotice(data.error || 'Từ chối thất bại.', true); return; }
            showBatchNotice(`Đã từ chối lô #${btn.dataset.reject} và xóa file tạm (lưu lại lý do để rà soát).`);
            await loadAll();
          } catch {
            showBatchNotice('Lỗi kết nối máy chủ khi từ chối lô.', true);
          } finally {
            btn.disabled = false;
          }
        });
      });
    }

    function summarizeDiff(row) {
      const parts = [];
      if (row.loai_thao_tac === 'them' && row.du_lieu_moi?.tendiadanh) parts.push(`Thêm: ${row.du_lieu_moi.tendiadanh}`);
      else if (row.loai_thao_tac === 'sua') {
        const oldName = row.du_lieu_cu?.tendiadanh || '';
        const newName = row.du_lieu_moi?.tendiadanh || '';
        if (newName && newName !== oldName) parts.push(`Tên: "${oldName}" → "${newName}"`);
        if (row.geom_moi) parts.push('Đề xuất dời tọa độ');
      } else if (row.loai_thao_tac === 'xoa') parts.push('Yêu cầu xóa đối tượng');
      if (row.ghi_chu) parts.push(`Ghi chú: ${row.ghi_chu}`);
      if (row.ly_do_tu_choi) parts.push(`Lý do từ chối: ${row.ly_do_tu_choi}`);
      return parts.join(' | ') || '—';
    }

    function renderProposals() {
      const isHistory = activeTab === 'history';
      const rawList = isHistory ? lastHistory : (activeTab === 'points' ? lastPoints : lastLines);
      const q = (document.getElementById('proposal-search')?.value || '').trim().toLowerCase();
      const tbl = document.getElementById('proposal-filter-table')?.value || '';
      const statusFilter = filterStatusEl.value || '';
      const histRes = document.getElementById('history-filter-result')?.value || '';

      const list = rawList.filter((row) => {
        if (tbl && row.source_table !== tbl) return false;
        if (!isHistory && statusFilter && row.trang_thai !== statusFilter) return false;
        if (isHistory && histRes && row.ket_qua !== histRes) return false;
        if (q) {
          const hay = `${row.id} ${row.proposal_id || ''} ${row.ten_hien_thi || ''} ${row.ten_xa || ''} ${row.nguoi_gui || ''} ${row.nguoi_xu_ly || ''} ${row.ghi_chu || ''} ${row.ly_do_tu_choi || ''}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      });

      const tbody = document.getElementById('proposal-rows');
      const msgEl = document.getElementById('queue-msg');
      const isEditor = currentUser?.vai_tro === 'bien_tap';

      if (list.length === 0) {
        msgEl.textContent = isHistory ? 'Chưa có bản ghi lịch sử rà soát nào khớp bộ lọc.' : 'Không có yêu cầu nào trong bộ lọc hiện tại.';
        msgEl.classList.remove('hidden');
        tbody.innerHTML = '';
        renderPagination('proposal-pagination', 0, 1, PAGE_SIZE, () => {});
        return;
      }
      msgEl.classList.add('hidden');

      const { page, slice } = paginateList(list, proposalPage);
      proposalPage = page;
      const proposalOffset = (proposalPage - 1) * PAGE_SIZE;

      if (isHistory) {
        tbody.innerHTML = slice.map((row, idx) => {
          const badge = row.ket_qua === 'da_cap_nhat'
            ? `<span class="px-2 py-0.5 rounded text-[11px] font-medium bg-emerald-100 text-emerald-800">Đã xử lý${row.batch_id ? ' (Lô #' + esc(row.batch_id) + ')' : ''}</span>`
            : `<span class="px-2 py-0.5 rounded text-[11px] font-medium bg-red-100 text-red-800">Bị từ chối</span>`;
          return `
            <tr class="align-top">
              <td class="py-2.5 pr-2 font-mono tabular-nums whitespace-nowrap">
                <div>${proposalOffset + idx + 1}</div>
                <div class="text-[10px] text-textSecondary">Mã #${esc(row.proposal_id || row.id)}</div>
              </td>
              <td class="py-2.5 pr-2 whitespace-nowrap">
                <div>${esc(TABLE_LABELS[row.source_table] || row.source_table)}</div>
                <div class="text-[10px] text-textSecondary">${row.loai_de_xuat === 'lines' ? 'Tuyến' : 'Điểm'}</div>
              </td>
              <td class="py-2.5 pr-2 whitespace-nowrap font-medium">${esc(ACTION_LABELS[row.loai_thao_tac] || row.loai_thao_tac)}</td>
              <td class="py-2.5 pr-2">
                <div class="font-semibold">${esc(row.ten_hien_thi || '(Không tên)')}</div>
                <div class="text-[11px] text-textSecondary font-mono">${esc(row.source_table)} · ${row.object_id ? '#' + esc(row.object_id) : 'Mới'}</div>
              </td>
              <td class="py-2.5 pr-2 whitespace-nowrap">${esc(row.ten_xa || row.ma_xa || '—')}</td>
              <td class="py-2.5 pr-2 max-w-xs text-[11px] text-textSecondary">
                <div>${esc(summarizeDiff(row))}</div>
                <div class="mt-0.5 text-[10px] tabular-nums">Địa chính gửi: <strong class="text-textPrimary">${esc(row.nguoi_gui)}</strong> · ${esc(fmtDateTime(row.ngay_gui))}</div>
                ${row.nguoi_xu_ly ? `<div class="mt-0.5 text-[10px] tabular-nums">Biên tập: <strong class="text-textPrimary">${esc(row.nguoi_xu_ly)}</strong> · ${esc(fmtDateTime(row.ngay_xu_ly))}</div>` : ''}
                ${row.nguoi_duyet_lo ? `<div class="mt-0.5 text-[10px] tabular-nums">Quản lý duyệt lô: <strong class="text-textPrimary">${esc(row.nguoi_duyet_lo)}</strong></div>` : ''}
              </td>
              <td class="py-2.5 pr-2 whitespace-nowrap">${badge}</td>
              <td class="py-2.5 text-right whitespace-nowrap text-[11px] text-textSecondary tabular-nums">
                Lưu trữ:<br/>${esc(fmtDateTime(row.ngay_luu_tru))}
              </td>
            </tr>
          `;
        }).join('');
      } else {
        tbody.innerHTML = slice.map((row, idx) => {
          const st = STATUS_META[row.trang_thai] || { label: row.trang_thai, cls: 'bg-slate-100 text-slate-800' };
          return `
            <tr class="align-top">
              <td class="py-2.5 pr-2 font-mono tabular-nums whitespace-nowrap">
                <div>${proposalOffset + idx + 1}</div>
                <div class="text-[10px] text-textSecondary">Mã #${esc(row.id)}</div>
              </td>
              <td class="py-2.5 pr-2 whitespace-nowrap">${esc(TABLE_LABELS[row.source_table] || row.source_table)}</td>
              <td class="py-2.5 pr-2 whitespace-nowrap font-medium">${esc(ACTION_LABELS[row.loai_thao_tac] || row.loai_thao_tac)}</td>
              <td class="py-2.5 pr-2">
                <div class="font-semibold">${esc(row.ten_hien_thi || '(Không tên)')}</div>
                <div class="text-[11px] text-textSecondary font-mono">${esc(row.source_table)} · ${row.object_id ? '#' + esc(row.object_id) : 'Mới'}</div>
              </td>
              <td class="py-2.5 pr-2 whitespace-nowrap">${esc(row.ten_xa || row.ma_xa || '—')}</td>
              <td class="py-2.5 pr-2 max-w-xs text-[11px] text-textSecondary">
                <div>${esc(summarizeDiff(row))}</div>
                <div class="mt-0.5 text-[10px] tabular-nums">Địa chính gửi: <strong class="text-textPrimary">${esc(row.nguoi_gui)}</strong> · ${esc(fmtDateTime(row.ngay_tao))}</div>
                ${row.nguoi_xu_ly
                  ? `<div class="mt-0.5 text-[10px] tabular-nums">Biên tập xử lý: <strong class="text-textPrimary">${esc(row.nguoi_xu_ly)}</strong> · ${esc(fmtDateTime(row.ngay_cap_nhat))}</div>`
                  : (row.ngay_cap_nhat && row.ngay_cap_nhat !== row.ngay_tao
                    ? `<div class="mt-0.5 text-[10px] tabular-nums">Cập nhật: ${esc(fmtDateTime(row.ngay_cap_nhat))}</div>`
                    : '')}
              </td>
              <td class="py-2.5 pr-2 whitespace-nowrap"><span class="px-2 py-0.5 rounded text-[11px] font-medium ${st.cls}">${esc(st.label)}</span></td>
              <td class="py-2.5 text-right whitespace-nowrap space-x-1">
                <a href="${esc(getMapHomeUrl())}?proposal_kind=${encodeURIComponent(activeTab)}&amp;proposal_id=${encodeURIComponent(row.id)}" class="inline-block px-2 py-1 rounded border border-primary/40 bg-emerald-50 text-primary hover:bg-emerald-100 text-[11px] font-semibold">Xem bản đồ</a>
                ${isEditor && row.trang_thai === 'cho_xu_ly' ? `
                  <button type="button" data-id="${esc(row.id)}" data-status="dang_xu_ly" class="px-2 py-1 rounded border border-sky-200 bg-sky-50 text-sky-800 hover:bg-sky-100 text-[11px] font-medium">Tiếp thu</button>
                ` : ''}
                ${isEditor ? `
                  <button type="button" data-id="${esc(row.id)}" data-status="tu_choi" class="px-2 py-1 rounded border border-red-200 bg-red-50 text-red-800 hover:bg-red-100 text-[11px] font-medium">Từ chối</button>
                ` : `<span class="text-[11px] text-textSecondary ml-1">Chỉ theo dõi</span>`}
              </td>
            </tr>
          `;
        }).join('');

        tbody.querySelectorAll('button[data-status]').forEach((btn) => {
          btn.addEventListener('click', () => updateProposalStatus(btn.dataset.id, btn.dataset.status));
        });
      }

      renderPagination('proposal-pagination', list.length, proposalPage, PAGE_SIZE, (nextPage) => {
        proposalPage = nextPage;
        renderProposals();
      });
    }

    async function updateProposalStatus(id, nextStatus) {
      let reason = null;
      if (nextStatus === 'tu_choi') {
        const input = await uiPrompt({
          title: `Từ chối đề xuất #${id}`,
          message: 'Nhập lý do từ chối để lưu lại trong lịch sử rà soát:',
          label: 'Lý do từ chối',
          placeholder: 'VD: Tọa độ gốc đã đúng...',
          multiline: true,
          confirmText: 'Từ chối',
          tone: 'danger',
          validate: (v) => (!v.trim() ? 'Vui lòng nhập lý do từ chối.' : '')
        });
        if (input === null) return;
        reason = input.trim();
      }
      const res = await fetch(`/api/proposals/${activeTab}/${encodeURIComponent(id)}`, {
        method: 'PATCH', headers: authHeaders(),
        body: JSON.stringify({ trang_thai: nextStatus, ly_do_tu_choi: reason })
      });
      const data = await res.json();
      if (!res.ok) return uiAlert(data.error || `Lỗi HTTP ${res.status}`, { title: 'Không cập nhật được', tone: 'danger' });
      try { window.localStorage.setItem('webgis_portal_sync', String(Date.now())); } catch { /* ignore */ }
      await loadAll();
    }

    function renderUsers(list = lastUsers) {
      const q = (document.getElementById('user-search')?.value || '').trim().toLowerCase();
      const roleFilter = document.getElementById('user-filter-role')?.value || '';
      const filtered = list.filter((u) => {
        if (roleFilter && u.vai_tro !== roleFilter) return false;
        if (q) {
          const hay = `${u.username || ''} ${u.ho_ten || ''}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      });
      document.getElementById('user-count').textContent = filtered.length;
      const tbody = document.getElementById('user-rows');
      if (filtered.length === 0) {
        tbody.innerHTML = '<tr><td colspan="6" class="py-4 text-center text-textSecondary">Không có tài khoản nào khớp bộ lọc.</td></tr>';
        renderPagination('user-pagination', 0, 1, PAGE_SIZE, () => {});
        return;
      }
      const { page, slice } = paginateList(filtered, userPage);
      userPage = page;
      const userOffset = (userPage - 1) * PAGE_SIZE;
      tbody.innerHTML = slice.map((u, idx) => {
        const locked = u.trang_thai === 'khoa';
        const isSelf = currentUser?.id === u.id;
        const isOnline = Boolean(u.is_online);
        const hasSession = Boolean(u.has_session);
        const sessionBadge = isOnline
          ? '<span class="px-1.5 py-0.5 rounded text-[10.5px] font-semibold bg-sky-100 text-sky-800">Online</span>'
          : (hasSession ? '<span class="px-1.5 py-0.5 rounded text-[10.5px] font-semibold bg-amber-100 text-amber-800">Chưa thoát</span>' : '');
        return `
          <tr>
            <td class="py-2 pr-2 font-mono tabular-nums">${userOffset + idx + 1}</td>
            <td class="py-2 pr-2 font-mono font-medium">${esc(u.username)}</td>
            <td class="py-2 pr-2">${esc(u.ho_ten)}</td>
            <td class="py-2 pr-2">${esc(ROLE_LABELS[u.vai_tro] || u.vai_tro)}</td>
            <td class="py-2 pr-2 whitespace-nowrap space-x-1">
              <span class="px-2 py-0.5 rounded text-[11px] font-medium ${locked ? 'bg-red-100 text-red-800' : 'bg-emerald-100 text-emerald-800'}">${locked ? 'Đã khóa' : 'Hoạt động'}</span>
              ${sessionBadge}
            </td>
            <td class="py-2 text-right whitespace-nowrap space-x-1">
              ${(isOnline || hasSession) && !isSelf ? `<button type="button" data-kick="${esc(u.id)}" data-username="${esc(u.username)}" class="px-2 py-1 rounded border border-amber-200 bg-amber-50 text-amber-800 hover:bg-amber-100 text-[11px] font-medium">Ngắt phiên</button>` : ''}
              <button type="button" data-edit="${esc(u.id)}" class="px-2 py-1 rounded border border-primary/30 bg-emerald-50 text-primary hover:bg-emerald-100 text-[11px] font-medium">Sửa</button>
              <button type="button" data-reset="${esc(u.id)}" class="px-2 py-1 rounded border border-surfaceHighlight bg-background hover:bg-surfaceSubtle text-[11px]">Đổi mật khẩu</button>
              ${!isSelf ? `<button type="button" data-toggle="${esc(u.id)}" data-next="${locked ? 'hoat_dong' : 'khoa'}" class="px-2 py-1 rounded border ${locked ? 'border-emerald-200 bg-emerald-50 text-emerald-800' : 'border-red-200 bg-red-50 text-red-800'} text-[11px]">${locked ? 'Mở khóa' : 'Khóa'}</button>` : ''}
              ${!isSelf ? `<button type="button" data-delete="${esc(u.id)}" data-username="${esc(u.username)}" class="px-2 py-1 rounded border border-red-300 bg-red-600 text-white hover:bg-red-700 text-[11px] font-medium">Xóa</button>` : ''}
            </td>
          </tr>
        `;
      }).join('');

      renderPagination('user-pagination', filtered.length, userPage, PAGE_SIZE, (nextPage) => {
        userPage = nextPage;
        renderUsers();
      });

      tbody.querySelectorAll('[data-edit]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const user = lastUsers.find((item) => String(item.id) === String(btn.dataset.edit));
          if (user) openEditUserModal(user);
        });
      });

      tbody.querySelectorAll('[data-kick]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const ok = await uiConfirm({
            title: 'Ngắt phiên đăng nhập',
            message: `Ngắt phiên hiện tại của tài khoản "@${btn.dataset.username}"?\nThiết bị đang đăng nhập sẽ bị đăng xuất ngay lập tức.`,
            confirmText: 'Ngắt phiên',
            tone: 'warning'
          });
          if (!ok) return;
          const res = await fetch(`/api/admin/users/${encodeURIComponent(btn.dataset.kick)}/kick`, {
            method: 'POST', headers: authHeaders()
          });
          const data = await res.json();
          if (!res.ok) return uiAlert(data.error || 'Ngắt phiên thất bại.', { title: 'Lỗi', tone: 'danger' });
          await loadAll();
        });
      });

      tbody.querySelectorAll('[data-reset]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const raw = await uiPrompt({
            title: 'Đổi mật khẩu tài khoản',
            message: 'Nhập mật khẩu mới (tối thiểu 6 ký tự). Phiên hiện tại của tài khoản sẽ được ngắt.',
            label: 'Mật khẩu mới',
            placeholder: '••••••',
            inputType: 'password',
            confirmText: 'Lưu mật khẩu',
            tone: 'primary',
            validate: (v) => (v.trim().length < 6 ? 'Mật khẩu phải có ít nhất 6 ký tự (không tính khoảng trắng đầu/cuối).' : '')
          });
          if (raw === null) return;
          const pw = raw.trim();
          const res = await fetch(`/api/admin/users/${encodeURIComponent(btn.dataset.reset)}`, {
            method: 'PATCH', headers: authHeaders(), body: JSON.stringify({ password: pw })
          });
          const data = await res.json();
          if (!res.ok) return uiAlert(data.error || 'Đổi mật khẩu thất bại.', { title: 'Lỗi', tone: 'danger' });
          await uiAlert('Đã cập nhật mật khẩu thành công.', { title: 'Hoàn tất', tone: 'success' });
        });
      });

      tbody.querySelectorAll('[data-toggle]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const res = await fetch(`/api/admin/users/${encodeURIComponent(btn.dataset.toggle)}`, {
            method: 'PATCH', headers: authHeaders(), body: JSON.stringify({ trang_thai: btn.dataset.next })
          });
          const data = await res.json();
          if (!res.ok) return uiAlert(data.error || 'Cập nhật thất bại.', { title: 'Lỗi', tone: 'danger' });
          await loadAll();
        });
      });

      tbody.querySelectorAll('[data-delete]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const username = btn.dataset.username || '';
          const ok = await uiConfirm({
            title: `Xóa tài khoản "@${username}"?`,
            message: 'Thao tác này sẽ xóa vĩnh viễn và không thể hoàn tác.\nĐề xuất đang mở/đã tiếp thu của tài khoản này sẽ chuyển sang Lịch sử với trạng thái Từ chối; dữ liệu đã xử lý và lô GeoJSON vẫn được giữ nguyên.',
            confirmText: 'Xóa vĩnh viễn',
            tone: 'danger'
          });
          if (!ok) return;
          btn.disabled = true;
          try {
            const res = await fetch(`/api/admin/users/${encodeURIComponent(btn.dataset.delete)}`, {
              method: 'DELETE',
              headers: authHeaders()
            });
            const data = await res.json();
            if (!res.ok) {
              await uiAlert(data.error || 'Xóa tài khoản thất bại.', { title: 'Lỗi', tone: 'danger' });
              btn.disabled = false;
              return;
            }
            await loadAll();
            if (data.archived_proposals > 0) {
              await uiAlert(
                `Đã xóa tài khoản "@${username}" và chuyển ${data.archived_proposals} đề xuất sang Lịch sử rà soát.`,
                { title: 'Hoàn tất', tone: 'success' }
              );
            }
          } catch {
            await uiAlert('Lỗi kết nối máy chủ.', { title: 'Mất kết nối', tone: 'danger' });
            btn.disabled = false;
          }
        });
      });
    }

    const appDialogModal = document.getElementById('app-dialog-modal');
    const appDialogCard = document.getElementById('app-dialog-card');
    const appDialogDot = document.getElementById('app-dialog-dot');
    const appDialogTitle = document.getElementById('app-dialog-title');
    const appDialogMessage = document.getElementById('app-dialog-message');
    const appDialogInputWrap = document.getElementById('app-dialog-input-wrap');
    const appDialogInputLabel = document.getElementById('app-dialog-input-label');
    const appDialogInput = document.getElementById('app-dialog-input');
    const appDialogTextarea = document.getElementById('app-dialog-textarea');
    const appDialogErr = document.getElementById('app-dialog-err');
    const appDialogCancelBtn = document.getElementById('app-dialog-cancel-btn');
    const appDialogOkBtn = document.getElementById('app-dialog-ok-btn');
    const appDialogCloseBtn = document.getElementById('app-dialog-close-btn');
    let activeDialogResolver = null;

    const DIALOG_TONES = {
      primary: { dot: 'bg-primary', border: 'border-surfaceHighlight', btn: 'bg-primary hover:opacity-90 text-white' },
      success: { dot: 'bg-emerald-600', border: 'border-emerald-200', btn: 'bg-emerald-600 hover:bg-emerald-700 text-white' },
      warning: { dot: 'bg-amber-500', border: 'border-amber-300', btn: 'bg-amber-600 hover:bg-amber-700 text-white' },
      danger: { dot: 'bg-red-600', border: 'border-red-200', btn: 'bg-red-600 hover:bg-red-700 text-white' },
      info: { dot: 'bg-lake', border: 'border-surfaceHighlight', btn: 'bg-primary hover:opacity-90 text-white' }
    };

    function closeAppDialog(result) {
      if (!activeDialogResolver) return;
      const done = activeDialogResolver;
      activeDialogResolver = null;
      appDialogModal.classList.add('hidden');
      appDialogOkBtn.onclick = null;
      appDialogCancelBtn.onclick = null;
      appDialogCloseBtn.onclick = null;
      appDialogInput.onkeydown = null;
      appDialogTextarea.onkeydown = null;
      done(result);
    }

    function openAppDialog({
      mode = 'alert',
      title = 'Thông báo',
      message = '',
      label = '',
      placeholder = '',
      defaultValue = '',
      inputType = 'text',
      multiline = false,
      confirmText = 'Xác nhận',
      cancelText = 'Hủy',
      tone = 'primary',
      validate = null
    }) {
      if (activeDialogResolver) closeAppDialog(mode === 'prompt' ? null : false);
      const t = DIALOG_TONES[tone] || DIALOG_TONES.primary;
      appDialogDot.className = `w-2.5 h-2.5 rounded-full shrink-0 ${t.dot}`;
      appDialogCard.className = `w-full max-w-md bg-surface border ${t.border} rounded-2xl shadow-2xl p-5 space-y-3.5 text-xs`;
      appDialogTitle.textContent = title;
      appDialogMessage.textContent = message;
      appDialogMessage.classList.toggle('hidden', !message);
      appDialogErr.classList.add('hidden');
      appDialogErr.textContent = '';

      appDialogOkBtn.textContent = confirmText;
      appDialogOkBtn.className = `h-9 px-4 rounded-lg font-semibold transition-opacity ${t.btn}`;
      appDialogCancelBtn.textContent = cancelText;
      appDialogCancelBtn.classList.toggle('hidden', mode === 'alert');

      const isPrompt = mode === 'prompt';
      appDialogInputWrap.classList.toggle('hidden', !isPrompt);
      const activeField = multiline ? appDialogTextarea : appDialogInput;
      if (isPrompt) {
        appDialogInputLabel.textContent = label;
        appDialogInputLabel.classList.toggle('hidden', !label);
        appDialogInput.classList.toggle('hidden', multiline);
        appDialogTextarea.classList.toggle('hidden', !multiline);
        appDialogInput.type = inputType;
        activeField.placeholder = placeholder;
        activeField.value = defaultValue;
      }

      appDialogModal.classList.remove('hidden');

      return new Promise((resolve) => {
        activeDialogResolver = resolve;
        const cancelResult = mode === 'prompt' ? null : (mode === 'confirm' ? false : undefined);
        const submit = () => {
          if (isPrompt) {
            const val = activeField.value;
            if (typeof validate === 'function') {
              const errMsg = validate(val);
              if (errMsg) {
                appDialogErr.textContent = errMsg;
                appDialogErr.classList.remove('hidden');
                activeField.focus();
                return;
              }
            }
            closeAppDialog(val);
          } else {
            closeAppDialog(mode === 'confirm' ? true : undefined);
          }
        };

        appDialogOkBtn.onclick = submit;
        appDialogCancelBtn.onclick = () => closeAppDialog(cancelResult);
        appDialogCloseBtn.onclick = () => closeAppDialog(cancelResult);
        if (isPrompt) {
          activeField.onkeydown = (ev) => {
            if (ev.key === 'Enter' && (!multiline || ev.ctrlKey)) {
              ev.preventDefault();
              submit();
            }
          };
          setTimeout(() => activeField.focus(), 0);
        } else {
          setTimeout(() => appDialogOkBtn.focus(), 0);
        }
      });
    }

    appDialogModal.addEventListener('click', (e) => {
      if (e.target === appDialogModal && activeDialogResolver) {
        appDialogCloseBtn.click();
      }
    });

    function uiConfirm(opts) {
      return openAppDialog({ mode: 'confirm', ...opts });
    }
    function uiPrompt(opts) {
      return openAppDialog({ mode: 'prompt', ...opts });
    }
    function uiAlert(message, opts = {}) {
      return openAppDialog({
        mode: 'alert',
        title: opts.title || 'Thông báo',
        message,
        confirmText: opts.confirmText || 'Đã hiểu',
        tone: opts.tone || 'info'
      });
    }

    const editUserModal = document.getElementById('edit-user-modal');
    const editUserForm = document.getElementById('edit-user-form');
    const editUserIdEl = document.getElementById('edit-user-id');
    const editUserFullnameEl = document.getElementById('edit-user-fullname');
    const editUserRoleEl = document.getElementById('edit-user-role');
    const editUserRoleNoteEl = document.getElementById('edit-user-role-note');
    const editUserErrEl = document.getElementById('edit-user-err');

    function openEditUserModal(user) {
      const isSelf = currentUser?.id === user.id;
      editUserIdEl.value = String(user.id);
      document.getElementById('edit-user-subtitle').textContent = `@${user.username}`;
      editUserFullnameEl.value = user.ho_ten || '';
      editUserRoleEl.value = user.vai_tro || 'giao_vien';
      editUserRoleEl.disabled = isSelf;
      editUserRoleNoteEl.textContent = isSelf
        ? 'Không thể tự đổi vai trò của tài khoản đang đăng nhập.'
        : 'Đổi vai trò sẽ ngắt phiên hiện tại. Đổi họ tên tự đồng bộ tên hiển thị trên đề xuất đang mở theo tài khoản.';
      editUserErrEl.classList.add('hidden');
      editUserErrEl.textContent = '';
      editUserModal.classList.remove('hidden');
      editUserFullnameEl.focus();
    }

    function closeEditUserModal() {
      editUserModal.classList.add('hidden');
    }

    document.getElementById('edit-user-close-btn').addEventListener('click', closeEditUserModal);
    document.getElementById('edit-user-cancel-btn').addEventListener('click', closeEditUserModal);
    editUserModal.addEventListener('click', (e) => {
      if (e.target === editUserModal) closeEditUserModal();
    });

    editUserForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const id = editUserIdEl.value;
      const hoTen = editUserFullnameEl.value.trim();
      if (!hoTen) {
        editUserErrEl.textContent = 'Họ tên không được để trống.';
        editUserErrEl.classList.remove('hidden');
        return;
      }
      const payload = { ho_ten: hoTen };
      if (!editUserRoleEl.disabled) {
        payload.vai_tro = editUserRoleEl.value;
      }
      const saveBtn = document.getElementById('edit-user-save-btn');
      saveBtn.disabled = true;
      editUserErrEl.classList.add('hidden');
      try {
        const res = await fetch(`/api/admin/users/${encodeURIComponent(id)}`, {
          method: 'PATCH',
          headers: authHeaders(),
          body: JSON.stringify(payload)
        });
        const data = await res.json();
        if (!res.ok) {
          editUserErrEl.textContent = data.error || 'Cập nhật thất bại.';
          editUserErrEl.classList.remove('hidden');
          return;
        }
        if (currentUser && String(currentUser.id) === String(id)) {
          currentUser.ho_ten = data.data.ho_ten;
          document.getElementById('user-greeting').textContent = `${data.data.ho_ten} (${data.data.username})`;
        }
        closeEditUserModal();
        await loadAll();
        const notes = [];
        if (data.session_revoked) notes.push('đã ngắt phiên cũ do đổi vai trò');
        if (data.synced_proposals > 0) notes.push(`đã đồng bộ ${data.synced_proposals} đề xuất đang mở`);
        if (notes.length > 0) {
          await uiAlert(`Đã cập nhật tài khoản "${data.data.username}" (${notes.join(', ')}).`, { title: 'Cập nhật thành công', tone: 'success' });
        }
      } catch {
        editUserErrEl.textContent = 'Lỗi kết nối máy chủ.';
        editUserErrEl.classList.remove('hidden');
      } finally {
        saveBtn.disabled = false;
      }
    });

    document.getElementById('create-user-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const pw = document.getElementById('new-password').value.trim();
      if (pw.length < 6) {
        return uiAlert('Mật khẩu phải có ít nhất 6 ký tự (không tính khoảng trắng đầu/cuối).', { title: 'Mật khẩu chưa hợp lệ', tone: 'warning' });
      }
      const res = await fetch('/api/admin/users', {
        method: 'POST', headers: authHeaders(),
        body: JSON.stringify({
          username: document.getElementById('new-username').value.trim(),
          ho_ten: document.getElementById('new-fullname').value.trim(),
          vai_tro: document.getElementById('new-role').value,
          password: pw
        })
      });
      const data = await res.json();
      if (!res.ok) return uiAlert(data.error || 'Tạo tài khoản thất bại.', { title: 'Lỗi', tone: 'danger' });
      e.target.reset();
      await loadAll();
    });

    function syncProposalTableFilterOptions(tab) {
      const sel = document.getElementById('proposal-filter-table');
      if (!sel) return;
      const prev = sel.value;
      const opts = tab === 'points'
        ? POINT_TABLE_OPTIONS
        : tab === 'lines'
          ? LINE_TABLE_OPTIONS
          : [...POINT_TABLE_OPTIONS, ...LINE_TABLE_OPTIONS];
      const allLabel = tab === 'points'
        ? 'Tất cả lớp điểm'
        : tab === 'lines'
          ? 'Tất cả lớp tuyến'
          : 'Tất cả lớp';
      sel.innerHTML = [
        `<option value="">${allLabel}</option>`,
        ...opts.map((code) => `<option value="${esc(code)}">${esc(TABLE_LABELS[code] || code)}</option>`)
      ].join('');
      sel.value = opts.includes(prev) ? prev : '';
    }

    function switchProposalTab(tab) {
      activeTab = tab;
      proposalPage = 1;
      const activeCls = 'px-3 py-1.5 whitespace-nowrap rounded-lg text-xs font-semibold bg-primary text-white';
      const idleCls = 'px-3 py-1.5 whitespace-nowrap rounded-lg text-xs font-semibold bg-surfaceSubtle text-textPrimary hover:bg-surfaceHighlight';
      document.getElementById('tab-points').className = tab === 'points' ? activeCls : idleCls;
      document.getElementById('tab-lines').className = tab === 'lines' ? activeCls : idleCls;
      document.getElementById('tab-history').className = tab === 'history' ? activeCls : idleCls;

      const isHistory = tab === 'history';
      filterStatusEl.classList.toggle('hidden', isHistory);
      document.getElementById('export-menu-wrap').classList.toggle('hidden', isHistory);
      closeExportPopover();
      document.getElementById('history-filter-result').classList.toggle('hidden', !isHistory);
      syncProposalTableFilterOptions(tab);
      renderProposals();
    }

    document.getElementById('tab-points').addEventListener('click', () => switchProposalTab('points'));
    document.getElementById('tab-lines').addEventListener('click', () => switchProposalTab('lines'));
    document.getElementById('tab-history').addEventListener('click', () => switchProposalTab('history'));
    filterStatusEl.addEventListener('change', () => { proposalPage = 1; renderProposals(); });
    document.getElementById('proposal-search').addEventListener('input', () => { proposalPage = 1; renderProposals(); });
    document.getElementById('proposal-filter-table').addEventListener('change', () => { proposalPage = 1; renderProposals(); });
    document.getElementById('history-filter-result').addEventListener('change', () => { proposalPage = 1; renderProposals(); });
    document.getElementById('batch-search').addEventListener('input', () => { batchPage = 1; renderBatches(); });
    document.getElementById('batch-filter-table').addEventListener('change', () => { batchPage = 1; renderBatches(); });
    document.getElementById('batch-filter-status').addEventListener('change', () => { batchPage = 1; renderBatches(); });
    document.getElementById('user-search').addEventListener('input', () => { userPage = 1; renderUsers(); });
    document.getElementById('user-filter-role').addEventListener('change', () => { userPage = 1; renderUsers(); });
    document.getElementById('refresh-btn').addEventListener('click', loadAll);

    const exportWrapEl = document.getElementById('export-menu-wrap');
    const exportPopoverEl = document.getElementById('export-popover');
    const exportToggleBtn = document.getElementById('export-toggle-btn');

    function closeExportPopover() {
      exportPopoverEl.classList.add('hidden');
      exportToggleBtn.setAttribute('aria-expanded', 'false');
    }

    exportToggleBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      const willOpen = exportPopoverEl.classList.contains('hidden');
      exportPopoverEl.classList.toggle('hidden', !willOpen);
      exportToggleBtn.setAttribute('aria-expanded', String(willOpen));
    });
    document.getElementById('export-close-btn').addEventListener('click', closeExportPopover);
    document.addEventListener('click', (e) => {
      if (!exportWrapEl.contains(e.target)) closeExportPopover();
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        if (activeDialogResolver) {
          appDialogCloseBtn.click();
          return;
        }
        closeExportPopover();
        closeEditUserModal();
      }
    });

    const exportShpBtn = document.getElementById('export-shp-btn');
    const exportGeoJsonBtn = document.getElementById('export-btn');

    async function triggerProposalExport(format) {
      const acceptedOnly = document.getElementById('export-accepted-only')?.checked;
      const effectiveStatus = acceptedOnly ? 'dang_xu_ly' : (filterStatusEl.value || '');
      const status = effectiveStatus ? `&trang_thai=${encodeURIComponent(effectiveStatus)}` : '';
      const tbl = document.getElementById('proposal-filter-table')?.value || '';
      const tableParam = tbl ? `&source_table=${encodeURIComponent(tbl)}` : '';
      const crs = exportCrsEl.value || 'EPSG:3405';
      const ext = format === 'shp' ? 'zip' : 'geojson';
      const label = format === 'shp' ? 'SHP (.zip)' : 'GeoJSON';

      exportShpBtn.disabled = true;
      exportGeoJsonBtn.disabled = true;
      try {
        const res = await fetch(
          `/api/proposals/export?kind=${activeTab}&format=${format}${status}${tableParam}&crs=${encodeURIComponent(crs)}`,
          { headers: authToken ? { Authorization: `Bearer ${authToken}` } : {} }
        );
        if (!res.ok) {
          const err = await res.json().catch(() => ({}));
          if (res.status === 401 && authToken) {
            handleSessionEnded(err.error);
            return;
          }
          return uiAlert(err.error || `Xuất ${label} thất bại (HTTP ${res.status})`, { title: 'Lỗi xuất file', tone: 'danger' });
        }
        const disp = res.headers.get('Content-Disposition') || '';
        const fnameMatch = disp.match(/filename="([^"]+)"/i);
        const blob = await res.blob();
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = fnameMatch ? fnameMatch[1] : `de_xuat_${activeTab}_${effectiveStatus || 'tat_ca'}_${crs.replace(/[:/]/g, '_')}.${ext}`;
        a.click();
        URL.revokeObjectURL(url);
        closeExportPopover();
      } catch {
        await uiAlert(`Không kết nối được máy chủ khi xuất ${label}.`, { title: 'Lỗi kết nối', tone: 'danger' });
      } finally {
        exportShpBtn.disabled = false;
        exportGeoJsonBtn.disabled = false;
      }
    }

    exportShpBtn.addEventListener('click', () => triggerProposalExport('shp'));
    exportGeoJsonBtn.addEventListener('click', () => triggerProposalExport('geojson'));

    // === Auto-normalize / Inspect / Submit batch / Direct apply ===
    function resetImportForm() {
      importFileEl.value = '';
      importNoteEl.value = '';
      rawUploadedGeoJson = null;
      currentGeoJson = null;
      currentFileName = '';
      lastInspectResult = null;
      importReport.classList.add('hidden');
      importReport.innerHTML = '';
    }

    document.getElementById('import-cancel-btn').addEventListener('click', resetImportForm);

    async function loadSelectedFileAndInspect() {
      const file = importFileEl.files?.[0];
      if (!file) return uiAlert('Vui lòng chọn file .geojson trước.', { title: 'Thiếu file dữ liệu', tone: 'warning' });
      currentFileName = file.name;
      try {
        rawUploadedGeoJson = JSON.parse(await file.text());
        currentGeoJson = rawUploadedGeoJson;
        await runInspect(null);
      } catch {
        rawUploadedGeoJson = null;
        currentGeoJson = null;
        importReport.classList.remove('hidden');
        importReport.innerHTML = `<p class="text-red-700 font-medium">Không đọc được file JSON/GeoJSON hợp lệ.</p>`;
      }
    }

    importFileEl.addEventListener('change', () => {
      if (importFileEl.files?.[0]) loadSelectedFileAndInspect();
    });
    document.getElementById('inspect-btn').addEventListener('click', loadSelectedFileAndInspect);

    async function runInspect(overrideSourceCrs = null) {
      if (!rawUploadedGeoJson) return;
      const mySeq = ++inspectSeq;
      importReport.classList.remove('hidden');
      importReport.innerHTML = `<p class="text-textSecondary">Đang tự động nhận diện hệ tọa độ, chuẩn hóa về EPSG:4326 và đối chiếu 92 xã Thái Nguyên...</p>`;
      try {
        const { res, data } = await apiFetch('/api/admin/import/inspect', {
          method: 'POST', headers: authHeaders(),
          body: JSON.stringify({
            target_table: importTableEl.value,
            geojson: rawUploadedGeoJson,
            auto_reproject: true,
            ...(overrideSourceCrs ? { source_crs: overrideSourceCrs } : {})
          })
        });
        if (mySeq !== inspectSeq || !authToken) return;
        if (!res.ok) {
          importReport.innerHTML = `<p class="text-red-700 font-medium">${esc(data.error || 'Kiểm tra thất bại.')}</p>`;
          return;
        }
        currentGeoJson = data.auto_reprojected && data.normalized_geojson ? data.normalized_geojson : rawUploadedGeoJson;
        lastInspectResult = data;
        renderImportReport(data);
      } catch {
        if (mySeq !== inspectSeq) return;
        importReport.innerHTML = `<p class="text-red-700 font-medium">Lỗi kết nối máy chủ khi kiểm tra file.</p>`;
      }
    }

    function renderImportReport(info) {
      const ok = info.can_apply;
      const isAdmin = currentUser?.vai_tro === 'quan_tri';
      const badgeCls = ok ? 'bg-emerald-100 text-emerald-800 border-emerald-200' : 'bg-amber-100 text-amber-900 border-amber-200';
      const geomText = Object.entries(info.geomTypes || {}).map(([k, v]) => `${k}: ${v}`).join(', ') || 'Không có';
      const origCandidates = info.original_crs_candidates || info.crs_candidates || [];

      const autoConvertedBanner = info.auto_reprojected ? `
        <div class="p-2.5 rounded-lg bg-sky-50 border border-sky-200 flex flex-col lg:flex-row lg:items-center justify-between gap-2">
          <div class="text-sky-950">
            Đã tự động chuyển từ <strong>${esc(info.source_crs_label || info.source_crs)}</strong> → <code class="font-mono font-semibold">EPSG:4326</code>.
          </div>
          <div class="flex flex-wrap items-center gap-1.5">
            <select id="override-crs-select" class="h-7 px-2 rounded border border-sky-300 bg-white text-[11px]">
              ${(origCandidates.length > 0 ? origCandidates : (info.crs_options || []).filter((o) => o.is_projected)).map((c) => `
                <option value="${esc(c.code)}" ${c.code === info.source_crs ? 'selected' : ''}>
                  ${esc(c.label)}${typeof c.match_pct === 'number' ? ` (${c.match_pct}%)` : ''}
                </option>
              `).join('')}
            </select>
            <button id="override-crs-btn" type="button" class="h-7 px-2.5 rounded border border-sky-300 bg-white hover:bg-sky-100 text-sky-900 text-[11px] font-medium">
              Đổi hệ nguồn
            </button>
          </div>
        </div>
      ` : '';

      const fallbackManualSection = !info.auto_reprojected && info.isProjected ? `
        <div class="p-3 rounded-lg bg-amber-50 border border-amber-200 space-y-2">
          <p class="font-semibold text-amber-900">Không đủ độ khớp để tự chuyển — chọn hệ nguồn để chuẩn hóa về EPSG:4326:</p>
          <div class="flex flex-col sm:flex-row gap-2">
            <select id="source-crs-select" class="flex-1 h-8 px-2.5 rounded-lg border border-amber-300 bg-white text-xs">
              ${(info.crs_candidates || []).map((c) => `
                <option value="${esc(c.code)}">${esc(c.label)} — khớp ${c.match_pct}% (${c.sample_inside}/${c.sample_total} mẫu trong tỉnh)</option>
              `).join('')}
            </select>
            <button id="reproject-btn" type="button" class="h-8 px-4 rounded-lg bg-amber-600 text-white font-semibold hover:bg-amber-700">Chuyển về EPSG:4326</button>
          </div>
        </div>
      ` : '';

      const acceptedForTable = countAcceptedProposals(info.target_table);
      const actionSection = ok ? `
        <div class="p-3 rounded-lg bg-emerald-50 border border-emerald-200 space-y-2">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <span class="text-emerald-950 font-medium">
              Sẵn sàng: thay <strong>${Number(info.current_count).toLocaleString('vi-VN')}</strong> dòng cũ → <strong>${Number(info.totalFeatures).toLocaleString('vi-VN')}</strong> dòng mới.
            </span>
            <div class="flex flex-wrap gap-2">
              <button id="submit-batch-btn" type="button" class="h-8 px-4 rounded-lg bg-lake text-white font-semibold hover:opacity-90">Nộp lô chờ duyệt</button>
              ${isAdmin ? `<button id="apply-direct-btn" type="button" class="h-8 px-4 rounded-lg bg-primary text-white font-semibold hover:opacity-90">Cập nhật trực tiếp (Admin)</button>` : ''}
              <button id="report-cancel-btn" type="button" class="h-8 px-3 rounded-lg border border-surfaceHighlight bg-white hover:bg-surfaceSubtle text-textSecondary font-medium">Hủy</button>
            </div>
          </div>
          ${acceptedForTable > 0 ? `<p class="text-[11px] text-emerald-900">Khi Quản lý phê duyệt lô này, <strong>${acceptedForTable}</strong> đề xuất "Đã tiếp thu" của lớp <code class="font-mono">${esc(info.target_table)}</code> sẽ tự động chuyển sang <strong>Đã xử lý</strong>.</p>` : ''}
        </div>
      ` : '';

      importReport.innerHTML = `
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div class="font-semibold">Kết quả chuẩn hóa bảng <code class="font-mono text-primary">${esc(info.target_table)}</code></div>
          <span class="px-2 py-0.5 rounded border text-[11px] font-semibold ${badgeCls}">${ok ? 'Đạt chuẩn' : 'Cần xử lý'}</span>
        </div>
        <p class="${ok ? 'text-emerald-800' : 'text-amber-900'} font-medium">${esc(info.message)}</p>
        <div class="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px]">
          <div class="p-2 rounded bg-surface border border-surfaceHighlight">Hiện tại: <strong>${Number(info.current_count).toLocaleString('vi-VN')}</strong></div>
          <div class="p-2 rounded bg-surface border border-surfaceHighlight">File mới: <strong>${Number(info.totalFeatures).toLocaleString('vi-VN')}</strong></div>
          <div class="p-2 rounded bg-surface border border-surfaceHighlight">Hình học: <strong>${esc(geomText)}</strong></div>
          <div class="p-2 rounded bg-surface border border-surfaceHighlight">Thiếu/lệch maxa: <strong>${Number(info.missing_or_invalid_maxa || 0).toLocaleString('vi-VN')}</strong></div>
        </div>
        ${autoConvertedBanner}
        ${fallbackManualSection}
        ${actionSection}
      `;

      const overrideBtn = document.getElementById('override-crs-btn');
      if (overrideBtn) {
        overrideBtn.addEventListener('click', () => {
          runInspect(document.getElementById('override-crs-select').value);
        });
      }

      const reprojBtn = document.getElementById('reproject-btn');
      if (reprojBtn) {
        reprojBtn.addEventListener('click', () => {
          runInspect(document.getElementById('source-crs-select').value);
        });
      }

      const submitBtn = document.getElementById('submit-batch-btn');
      if (submitBtn) {
        submitBtn.addEventListener('click', async () => {
          submitBtn.disabled = true;
          try {
            const { res, data } = await apiFetch('/api/admin/import/submit-batch', {
              method: 'POST', headers: authHeaders(),
              body: JSON.stringify({
                target_table: importTableEl.value,
                geojson: currentGeoJson,
                file_name: currentFileName,
                ghi_chu: importNoteEl.value.trim()
              })
            });
            if (!authToken) return;
            if (!res.ok) { await uiAlert(data.error || 'Nộp lô thất bại.', { title: 'Lỗi', tone: 'danger' }); return; }
            importReport.innerHTML = `<p class="text-emerald-800 font-semibold">Đã nộp lô #${esc(data.data.id)} cho bảng <code>${esc(data.data.source_table)}</code> — đang chờ Cán bộ quản lý phê duyệt.</p>`;
            importNoteEl.value = '';
            await loadAll();
          } catch {
            await uiAlert('Lỗi kết nối máy chủ khi nộp lô.', { title: 'Mất kết nối', tone: 'danger' });
          } finally {
            submitBtn.disabled = false;
          }
        });
      }

      const directBtn = document.getElementById('apply-direct-btn');
      if (directBtn) {
        directBtn.addEventListener('click', async () => {
          const ok = await uiConfirm({
            title: `Thay thế bảng ${importTableEl.value}?`,
            message: 'Thao tác sẽ ghi đè trực tiếp toàn bộ dữ liệu hiện tại của bảng gốc bằng file mới.',
            confirmText: 'Thay thế trực tiếp',
            tone: 'danger'
          });
          if (!ok) return;
          directBtn.disabled = true;
          try {
            const { res, data } = await apiFetch('/api/admin/import/apply', {
              method: 'POST', headers: authHeaders(),
              body: JSON.stringify({ target_table: importTableEl.value, geojson: currentGeoJson, confirm_replace: true })
            });
            if (!authToken) return;
            if (!res.ok) { await uiAlert(data.error || 'Cập nhật thất bại.', { title: 'Lỗi', tone: 'danger' }); return; }
            importReport.innerHTML = `<p class="text-emerald-800 font-semibold">Cập nhật trực tiếp thành công: ${data.previous_count} → ${data.inserted_count} dòng.</p>`;
            await loadAll();
          } catch {
            await uiAlert('Lỗi kết nối máy chủ khi cập nhật trực tiếp.', { title: 'Mất kết nối', tone: 'danger' });
          } finally {
            directBtn.disabled = false;
          }
        });
      }

      const reportCancelBtn = document.getElementById('report-cancel-btn');
      if (reportCancelBtn) {
        reportCancelBtn.addEventListener('click', resetImportForm);
      }
    }

    importTableEl.addEventListener('change', () => {
      if (rawUploadedGeoJson && lastInspectResult) runInspect(null);
    });

    document.getElementById('back-to-map-link').href = getMapHomeUrl();
    syncProposalTableFilterOptions(activeTab);
    window.addEventListener('storage', (e) => {
      if (e.key === 'webgis_portal_sync' && currentUser) loadAll();
    });
    window.addEventListener('pagehide', () => {
      sessionWsStopped = true;
      if (sessionWsReconnectTimer) { clearTimeout(sessionWsReconnectTimer); sessionWsReconnectTimer = null; }
      if (sessionWs) {
        try { sessionWs.close(); } catch { /* ignore */ }
        sessionWs = null;
      }
    });
    window.addEventListener('pageshow', (e) => {
      if (e.persisted && currentUser && authToken && !sessionWs) {
        startSessionWs();
        verifyActiveSession();
      }
    });
    document.addEventListener('visibilitychange', async () => {
      if (document.hidden || !currentUser || !authToken) return;
      if (!sessionWs) startSessionWs();
      const alive = await verifyActiveSession();
      if (alive && currentUser) loadAll();
    });
    checkSession();
