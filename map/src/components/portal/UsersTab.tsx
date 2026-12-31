import React, { useMemo, useState } from 'react';
import {
  KeyRound,
  Lock,
  Pencil,
  Plus,
  Search,
  Trash2,
  Unlock,
  Unplug,
  X
} from 'lucide-react';
import clsx from 'clsx';
import type { UserRole } from '../../types/domain';
import {
  PORTAL_ROLE_META,
  paginateItems,
  type PortalUserRecord
} from './portalTypes';
import { PortalPagination, type PortalDialogState } from './PortalDialog';

interface UsersTabProps {
  users: PortalUserRecord[];
  currentUserId: number | null;
  apiFetch: (url: string, options?: RequestInit) => Promise<{ res: Response; data: Record<string, unknown> }>;
  onRefresh: () => Promise<void>;
  onUpdateSelfName: (fullName: string) => void;
  openDialog: (opts: Omit<PortalDialogState, 'onResolve'>) => Promise<string | boolean | undefined | null>;
}

const ROLE_OPTIONS: { value: UserRole; label: string }[] = [
  { value: 'dia_chinh', label: 'Địa chính' },
  { value: 'bien_tap', label: 'Biên tập bản đồ' },
  { value: 'quan_ly', label: 'Cán bộ quản lý (Phê duyệt)' },
  { value: 'kiem_lam', label: 'Kiểm lâm' },
  { value: 'quan_tri', label: 'Quản trị' }
];

/**
 * Tab Quản lý tài khoản người dùng (chỉ Quản trị viên).
 */
export const UsersTab: React.FC<UsersTabProps> = ({
  users,
  currentUserId,
  apiFetch,
  onRefresh,
  onUpdateSelfName,
  openDialog
}) => {
  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState('');
  const [page, setPage] = useState(1);

  // Form tạo mới
  const [newUsername, setNewUsername] = useState('');
  const [newFullname, setNewFullname] = useState('');
  const [newRole, setNewRole] = useState<UserRole>('dia_chinh');
  const [newPassword, setNewPassword] = useState('');
  const [creating, setCreating] = useState(false);

  // Modal sửa user
  const [editingUser, setEditingUser] = useState<PortalUserRecord | null>(null);
  const [editFullname, setEditFullname] = useState('');
  const [editRole, setEditRole] = useState<UserRole>('dia_chinh');
  const [editErr, setEditErr] = useState('');
  const [savingEdit, setSavingEdit] = useState(false);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return users.filter((u) => {
      if (roleFilter && u.vai_tro !== roleFilter) return false;
      if (q && !`${u.username} ${u.ho_ten}`.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [users, search, roleFilter]);

  const paged = paginateItems(filtered, page);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    const pw = newPassword.trim();
    if (pw.length < 6) {
      await openDialog({
        mode: 'alert',
        title: 'Mật khẩu chưa hợp lệ',
        message: 'Mật khẩu phải có ít nhất 6 ký tự (không tính khoảng trắng đầu/cuối).',
        confirmText: 'Đã hiểu',
        tone: 'warning'
      });
      return;
    }
    setCreating(true);
    try {
      const { res, data } = await apiFetch('/api/admin/users', {
        method: 'POST',
        body: JSON.stringify({
          username: newUsername.trim(),
          ho_ten: newFullname.trim(),
          vai_tro: newRole,
          password: pw
        })
      });
      if (!res.ok) {
        await openDialog({
          mode: 'alert',
          title: 'Lỗi',
          message: String(data.error || 'Tạo tài khoản thất bại.'),
          confirmText: 'Đã hiểu',
          tone: 'danger'
        });
        return;
      }
      setNewUsername('');
      setNewFullname('');
      setNewPassword('');
      setNewRole('dia_chinh');
      await onRefresh();
    } finally {
      setCreating(false);
    }
  };

  const openEdit = (u: PortalUserRecord) => {
    setEditingUser(u);
    setEditFullname(u.ho_ten || '');
    setEditRole(u.vai_tro);
    setEditErr('');
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingUser) return;
    const hoTen = editFullname.trim();
    if (!hoTen) {
      setEditErr('Họ tên không được để trống.');
      return;
    }
    const isSelf = currentUserId === editingUser.id;
    const payload: Record<string, string> = { ho_ten: hoTen };
    if (!isSelf) payload.vai_tro = editRole;
    setSavingEdit(true);
    setEditErr('');
    try {
      const { res, data } = await apiFetch(`/api/admin/users/${encodeURIComponent(editingUser.id)}`, {
        method: 'PATCH',
        body: JSON.stringify(payload)
      });
      if (!res.ok) {
        setEditErr(String(data.error || 'Cập nhật thất bại.'));
        return;
      }
      const updated = data.data as PortalUserRecord | undefined;
      if (isSelf && updated?.ho_ten) {
        onUpdateSelfName(updated.ho_ten);
      }
      setEditingUser(null);
      await onRefresh();
      const notes: string[] = [];
      if (data.session_revoked) notes.push('đã ngắt phiên cũ do đổi vai trò');
      if (Number(data.synced_proposals) > 0) notes.push(`đã đồng bộ ${data.synced_proposals} đề xuất đang mở`);
      if (notes.length > 0 && updated) {
        await openDialog({
          mode: 'alert',
          title: 'Cập nhật thành công',
          message: `Đã cập nhật tài khoản "${updated.username}" (${notes.join(', ')}).`,
          confirmText: 'Đã hiểu',
          tone: 'success'
        });
      }
    } catch {
      setEditErr('Lỗi kết nối máy chủ.');
    } finally {
      setSavingEdit(false);
    }
  };

  const handleKick = async (u: PortalUserRecord) => {
    const ok = await openDialog({
      mode: 'confirm',
      title: 'Ngắt phiên đăng nhập',
      message: `Ngắt phiên hiện tại của tài khoản "@${u.username}"?\nThiết bị đang đăng nhập sẽ bị đăng xuất ngay lập tức.`,
      confirmText: 'Ngắt phiên',
      tone: 'warning'
    });
    if (!ok) return;
    const { res, data } = await apiFetch(`/api/admin/users/${encodeURIComponent(u.id)}/kick`, { method: 'POST' });
    if (!res.ok) {
      await openDialog({
        mode: 'alert',
        title: 'Lỗi',
        message: String(data.error || 'Ngắt phiên thất bại.'),
        confirmText: 'Đã hiểu',
        tone: 'danger'
      });
      return;
    }
    await onRefresh();
  };

  const handleResetPw = async (u: PortalUserRecord) => {
    const raw = await openDialog({
      mode: 'prompt',
      title: `Đổi mật khẩu "@${u.username}"`,
      message: 'Nhập mật khẩu mới (tối thiểu 6 ký tự). Phiên hiện tại của tài khoản sẽ được ngắt.',
      label: 'Mật khẩu mới',
      placeholder: '••••••',
      inputType: 'password',
      confirmText: 'Lưu mật khẩu',
      tone: 'primary',
      validate: (v) =>
        v.trim().length < 6
          ? 'Mật khẩu phải có ít nhất 6 ký tự (không tính khoảng trắng đầu/cuối).'
          : ''
    });
    if (typeof raw !== 'string') return;
    const { res, data } = await apiFetch(`/api/admin/users/${encodeURIComponent(u.id)}`, {
      method: 'PATCH',
      body: JSON.stringify({ password: raw.trim() })
    });
    if (!res.ok) {
      await openDialog({
        mode: 'alert',
        title: 'Lỗi',
        message: String(data.error || 'Đổi mật khẩu thất bại.'),
        confirmText: 'Đã hiểu',
        tone: 'danger'
      });
      return;
    }
    await openDialog({
      mode: 'alert',
      title: 'Hoàn tất',
      message: 'Đã cập nhật mật khẩu thành công.',
      confirmText: 'Đã hiểu',
      tone: 'success'
    });
  };

  const handleToggleLock = async (u: PortalUserRecord) => {
    const next = u.trang_thai === 'khoa' ? 'hoat_dong' : 'khoa';
    const { res, data } = await apiFetch(`/api/admin/users/${encodeURIComponent(u.id)}`, {
      method: 'PATCH',
      body: JSON.stringify({ trang_thai: next })
    });
    if (!res.ok) {
      await openDialog({
        mode: 'alert',
        title: 'Lỗi',
        message: String(data.error || 'Cập nhật thất bại.'),
        confirmText: 'Đã hiểu',
        tone: 'danger'
      });
      return;
    }
    await onRefresh();
  };

  const handleDelete = async (u: PortalUserRecord) => {
    const ok = await openDialog({
      mode: 'confirm',
      title: `Xóa tài khoản "@${u.username}"?`,
      message:
        'Thao tác này sẽ xóa vĩnh viễn và không thể hoàn tác.\nĐề xuất đang mở/đã tiếp thu của tài khoản này sẽ chuyển sang Lịch sử với trạng thái Từ chối; dữ liệu đã xử lý và lô GeoJSON vẫn được giữ nguyên.',
      confirmText: 'Xóa vĩnh viễn',
      tone: 'danger'
    });
    if (!ok) return;
    const { res, data } = await apiFetch(`/api/admin/users/${encodeURIComponent(u.id)}`, { method: 'DELETE' });
    if (!res.ok) {
      await openDialog({
        mode: 'alert',
        title: 'Lỗi',
        message: String(data.error || 'Xóa tài khoản thất bại.'),
        confirmText: 'Đã hiểu',
        tone: 'danger'
      });
      return;
    }
    await onRefresh();
    if (Number(data.archived_proposals) > 0) {
      await openDialog({
        mode: 'alert',
        title: 'Hoàn tất',
        message: `Đã xóa tài khoản "@${u.username}" và chuyển ${data.archived_proposals} đề xuất sang Lịch sử rà soát.`,
        confirmText: 'Đã hiểu',
        tone: 'success'
      });
    }
  };

  return (
    <div className="space-y-4">
      {/* Form tạo tài khoản */}
      <section className="bg-white border border-[#e6ebf1] rounded-2xl p-4 shadow-xs space-y-3">
        <div>
          <h2 className="text-sm font-semibold text-[#1e293b]">Tạo tài khoản cán bộ mới</h2>
          <p className="text-xs text-[#475569] mt-0.5">
            Hệ thống không có đăng ký công khai. Tạo, khóa/mở hoặc đặt lại mật khẩu tại đây.
          </p>
        </div>
        <form onSubmit={handleCreate} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5 items-end text-xs">
          <div>
            <label className="block text-[#334155] font-medium mb-1">Username</label>
            <input
              type="text"
              required
              value={newUsername}
              onChange={(e) => setNewUsername(e.target.value)}
              placeholder="vd: diachinh_x1"
              className="w-full h-9 px-3 rounded-lg border border-[#e6ebf1] bg-[#f8fafc] focus:bg-white focus:outline-none focus:border-[#047857]"
            />
          </div>
          <div>
            <label className="block text-[#334155] font-medium mb-1">Họ tên</label>
            <input
              type="text"
              required
              value={newFullname}
              onChange={(e) => setNewFullname(e.target.value)}
              placeholder="Nguyễn Văn A"
              className="w-full h-9 px-3 rounded-lg border border-[#e6ebf1] bg-[#f8fafc] focus:bg-white focus:outline-none focus:border-[#047857]"
            />
          </div>
          <div>
            <label className="block text-[#334155] font-medium mb-1">Vai trò</label>
            <select
              value={newRole}
              onChange={(e) => setNewRole(e.target.value as UserRole)}
              className="w-full h-9 px-2.5 rounded-lg border border-[#e6ebf1] bg-[#f8fafc] focus:bg-white focus:outline-none focus:border-[#047857]"
            >
              {ROLE_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>{opt.label}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-[#334155] font-medium mb-1">Mật khẩu (≥6 ký tự)</label>
            <input
              type="password"
              required
              minLength={6}
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              className="w-full h-9 px-3 rounded-lg border border-[#e6ebf1] bg-[#f8fafc] focus:bg-white focus:outline-none focus:border-[#047857]"
            />
          </div>
          <button
            type="submit"
            disabled={creating}
            className="h-9 px-3 rounded-lg bg-[#047857] hover:bg-[#065f46] text-white font-semibold inline-flex items-center justify-center gap-1.5 disabled:opacity-50"
          >
            <Plus className="w-4 h-4" />
            Tạo tài khoản
          </button>
        </form>
      </section>

      {/* Danh sách tài khoản */}
      <section className="bg-white border border-[#e6ebf1] rounded-2xl p-4 shadow-xs space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="text-sm font-semibold text-[#1e293b]">
            Danh sách tài khoản <span className="text-[#475569] font-normal">({filtered.length})</span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-[#475569] absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="search"
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPage(1);
                }}
                placeholder="Tìm username, họ tên..."
                className="h-8 w-52 pl-8 pr-2.5 rounded-lg border border-[#e6ebf1] bg-[#f8fafc] focus:bg-white focus:outline-none focus:border-[#047857] text-xs"
              />
            </div>
            <select
              value={roleFilter}
              onChange={(e) => {
                setRoleFilter(e.target.value);
                setPage(1);
              }}
              className="h-8 px-2.5 rounded-lg border border-[#e6ebf1] bg-[#f8fafc] text-xs"
            >
              <option value="">Tất cả vai trò</option>
              {ROLE_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>{opt.label.split(' (')[0]}</option>
              ))}
            </select>
          </div>
        </div>

        <div className="overflow-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead className="bg-[#f8fafc] text-[#334155] border-y border-[#f1f5f9]">
              <tr>
                <th className="py-2.5 px-2.5 w-12">STT</th>
                <th className="py-2.5 px-2.5">Username</th>
                <th className="py-2.5 px-2.5">Họ tên</th>
                <th className="py-2.5 px-2.5">Vai trò</th>
                <th className="py-2.5 px-2.5">Trạng thái</th>
                <th className="py-2.5 px-2.5 text-right">Thao tác</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#f1f5f9]">
              {paged.slice.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-[#475569]">
                    Không có tài khoản nào khớp bộ lọc.
                  </td>
                </tr>
              ) : (
                paged.slice.map((u, idx) => {
                  const locked = u.trang_thai === 'khoa';
                  const isSelf = currentUserId === u.id;
                  const roleMeta = PORTAL_ROLE_META[u.vai_tro] || PORTAL_ROLE_META.khach;
                  return (
                    <tr key={u.id} className="hover:bg-[#f8fafc] transition-colors duration-150">
                      <td className="py-2.5 px-2.5 font-mono tabular-nums text-[#475569]">
                        {paged.from + idx}
                      </td>
                      <td className="py-2.5 px-2.5 font-mono font-medium text-[#1e293b]">
                        {u.username}
                      </td>
                      <td className="py-2.5 px-2.5 text-[#1e293b]">{u.ho_ten}</td>
                      <td className="py-2.5 px-2.5">
                        <span className={clsx('px-2 py-0.5 rounded-md border text-[11px] font-medium whitespace-nowrap', roleMeta.badgeCls)}>
                          {roleMeta.label}
                        </span>
                      </td>
                      <td className="py-2.5 px-2.5 whitespace-nowrap space-x-1">
                        <span
                          className={clsx(
                            'px-2 py-0.5 rounded-md text-[11px] font-medium',
                            locked ? 'bg-red-100 text-red-800' : 'bg-emerald-100 text-emerald-800'
                          )}
                        >
                          {locked ? 'Đã khóa' : 'Hoạt động'}
                        </span>
                        {u.is_online ? (
                          <span className="px-1.5 py-0.5 rounded-md text-[11px] font-medium bg-sky-100 text-sky-800">
                            Online
                          </span>
                        ) : u.has_session ? (
                          <span className="px-1.5 py-0.5 rounded-md text-[11px] font-medium bg-amber-100 text-amber-800">
                            Chưa thoát
                          </span>
                        ) : null}
                      </td>
                      <td className="py-2.5 px-2.5 text-right whitespace-nowrap space-x-1">
                        {(u.is_online || u.has_session) && !isSelf && (
                          <button
                            type="button"
                            onClick={() => handleKick(u)}
                            className="px-2 py-1 rounded-md border border-amber-200 bg-amber-50 hover:bg-amber-100 text-amber-800 text-[11px] font-medium inline-flex items-center gap-1"
                          >
                            <Unplug className="w-3 h-3" />
                            Ngắt
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => openEdit(u)}
                          className="px-2 py-1 rounded-md border border-[#047857]/30 bg-emerald-50 hover:bg-emerald-100 text-[#059669] text-[11px] font-medium inline-flex items-center gap-1"
                        >
                          <Pencil className="w-3 h-3" />
                          Sửa
                        </button>
                        <button
                          type="button"
                          onClick={() => handleResetPw(u)}
                          className="px-2 py-1 rounded-md border border-[#e6ebf1] bg-white hover:bg-[#f1f5f9] text-[#1e293b] text-[11px] inline-flex items-center gap-1"
                        >
                          <KeyRound className="w-3 h-3" />
                          Mật khẩu
                        </button>
                        {!isSelf && (
                          <>
                            <button
                              type="button"
                              onClick={() => handleToggleLock(u)}
                              className={clsx(
                                'px-2 py-1 rounded-md border text-[11px] inline-flex items-center gap-1',
                                locked
                                  ? 'border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-800'
                                  : 'border-red-200 bg-red-50 hover:bg-red-100 text-red-800'
                              )}
                            >
                              {locked ? <Unlock className="w-3 h-3" /> : <Lock className="w-3 h-3" />}
                              {locked ? 'Mở' : 'Khóa'}
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDelete(u)}
                              title="Xóa vĩnh viễn"
                              className="px-2 py-1 rounded-md border border-red-300 bg-red-600 hover:bg-red-700 text-white text-[11px] font-medium inline-flex items-center gap-1"
                            >
                              <Trash2 className="w-3 h-3" />
                              Xóa
                            </button>
                          </>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        <PortalPagination
          total={filtered.length}
          page={paged.page}
          totalPages={paged.totalPages}
          from={paged.from}
          to={paged.to}
          onChange={setPage}
        />
      </section>

      {/* Modal cập nhật tài khoản */}
      {editingUser && (
        <div
          className="ui-fade-in fixed inset-0 z-[60] bg-slate-900/50 backdrop-blur-[2px] flex items-center justify-center p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setEditingUser(null);
          }}
        >
          <div className="ui-pop-in w-full max-w-md bg-white border border-[#e6ebf1] rounded-2xl shadow-2xl p-5 space-y-4 text-xs">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-[#1e293b]">Cập nhật tài khoản</h3>
                <p className="text-[11px] text-[#475569] font-mono mt-0.5">@{editingUser.username}</p>
              </div>
              <button
                type="button"
                aria-label="Đóng"
                onClick={() => setEditingUser(null)}
                className="p-1 rounded-md hover:bg-[#f1f5f9] text-[#334155]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveEdit} className="space-y-3">
              <div>
                <label className="block font-medium text-[#334155] mb-1">Họ tên</label>
                <input
                  type="text"
                  required
                  maxLength={120}
                  autoFocus
                  value={editFullname}
                  onChange={(e) => setEditFullname(e.target.value)}
                  className="w-full h-9 px-3 rounded-lg border border-[#e6ebf1] bg-[#f8fafc] focus:bg-white focus:outline-none focus:border-[#047857]"
                />
              </div>
              <div>
                <label className="block font-medium text-[#334155] mb-1">Vai trò</label>
                <select
                  value={editRole}
                  disabled={currentUserId === editingUser.id}
                  onChange={(e) => setEditRole(e.target.value as UserRole)}
                  className="w-full h-9 px-2.5 rounded-lg border border-[#e6ebf1] bg-[#f8fafc] focus:bg-white focus:outline-none focus:border-[#047857] disabled:opacity-60"
                >
                  {ROLE_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>{opt.label}</option>
                  ))}
                </select>
                <p className="mt-1 text-[11px] text-[#475569]">
                  {currentUserId === editingUser.id
                    ? 'Không thể tự đổi vai trò của tài khoản đang đăng nhập.'
                    : 'Đổi vai trò sẽ ngắt phiên hiện tại. Đổi họ tên tự đồng bộ tên hiển thị trên đề xuất đang mở theo tài khoản.'}
                </p>
              </div>
              {editErr && (
                <p className="text-red-700 bg-red-50 border border-red-200 rounded-lg px-2.5 py-1.5">
                  {editErr}
                </p>
              )}
              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setEditingUser(null)}
                  className="h-9 px-3.5 rounded-lg border border-[#e6ebf1] bg-white hover:bg-[#f1f5f9] text-[#334155] font-medium"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  disabled={savingEdit}
                  className="h-9 px-4 rounded-lg bg-[#047857] hover:bg-[#065f46] text-white font-semibold disabled:opacity-50"
                >
                  Lưu thay đổi
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
