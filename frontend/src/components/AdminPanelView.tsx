import { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ClipboardList,
  KeyRound,
  Loader2,
  RefreshCw,
  ShieldCheck,
  UserCheck,
  UserPlus,
  Users,
  UserX,
} from 'lucide-react';
import {
  type AccountRequestItem,
  approveAccountRequest,
  type AuthUser,
  createAdminUser,
  fetchAccountRequests,
  fetchAdminUsers,
  rejectAccountRequest,
  resetAdminUserPassword,
  ROLE_LABELS,
  updateAdminUserRole,
  updateAdminUserStatus,
  type UserRole,
} from '../utils/authClient';
import { type WatermarkIdentity } from '../utils/watermark';
import { WatermarkLayer } from './WatermarkLayer';

interface AdminPanelViewProps {
  currentUser: AuthUser;
  watermark?: WatermarkIdentity;
  onPendingCountChange?: (count: number) => void;
  onShowToast?: (message: string) => void;
}

export function AdminPanelView({
  currentUser,
  watermark,
  onPendingCountChange,
  onShowToast,
}: AdminPanelViewProps) {
  const [activeTab, setActiveTab] = useState<'requests' | 'users'>('requests');
  const [statusFilter, setStatusFilter] = useState<
    'pending_admin' | 'approved' | 'rejected' | 'all'
  >('pending_admin');
  const [requests, setRequests] = useState<AccountRequestItem[]>([]);
  const [users, setUsers] = useState<AuthUser[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  // Per-request approval role & note
  const [approveRoles, setApproveRoles] = useState<Record<string, 'member' | 'moderator'>>({});
  const [reviewNotes, setReviewNotes] = useState<Record<string, string>>({});

  // Create user form
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [newEmail, setNewEmail] = useState('');
  const [newDisplayName, setNewDisplayName] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [newRole, setNewRole] = useState<UserRole>('member');

  // Inline password reset
  const [resetUserId, setResetUserId] = useState<string | null>(null);
  const [resetPasswordVal, setResetPasswordVal] = useState('');

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [reqs, userList] = await Promise.all([
        fetchAccountRequests(statusFilter),
        fetchAdminUsers(),
      ]);
      setRequests(reqs);
      setUsers(userList);
      if (statusFilter === 'pending_admin') {
        onPendingCountChange?.(reqs.length);
      } else {
        onPendingCountChange?.(reqs.filter((r) => r.status === 'pending_admin').length);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không thể tải dữ liệu quản trị.');
    } finally {
      setLoading(false);
    }
  }, [onPendingCountChange, statusFilter]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleApprove = async (reqItem: AccountRequestItem) => {
    setBusyId(reqItem.id);
    setError(null);
    try {
      const role = approveRoles[reqItem.id] ?? 'member';
      const note = reviewNotes[reqItem.id]?.trim() || undefined;
      const res = await approveAccountRequest(reqItem.id, { role, note });
      onShowToast?.(
        `Đã duyệt ${reqItem.email} (${role}) và gửi mật khẩu qua ${res.delivery.channel}.`
      );
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không thể duyệt yêu cầu.');
    } finally {
      setBusyId(null);
    }
  };

  const handleReject = async (reqItem: AccountRequestItem) => {
    setBusyId(reqItem.id);
    setError(null);
    try {
      const note = reviewNotes[reqItem.id]?.trim() || undefined;
      await rejectAccountRequest(reqItem.id, note);
      onShowToast?.(`Đã từ chối yêu cầu của ${reqItem.email}.`);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không thể từ chối yêu cầu.');
    } finally {
      setBusyId(null);
    }
  };

  const handleChangeRole = async (userId: string, nextRole: UserRole) => {
    setBusyId(userId);
    setError(null);
    try {
      const updated = await updateAdminUserRole(userId, nextRole);
      setUsers((prev) => prev.map((u) => (u.id === userId ? updated : u)));
      onShowToast?.(`Đã cập nhật vai trò ${updated.email} → ${ROLE_LABELS[nextRole]}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không thể đổi vai trò.');
    } finally {
      setBusyId(null);
    }
  };

  const handleToggleStatus = async (user: AuthUser) => {
    const nextStatus = user.status === 'active' ? 'disabled' : 'active';
    setBusyId(user.id);
    setError(null);
    try {
      const updated = await updateAdminUserStatus(user.id, nextStatus);
      setUsers((prev) => prev.map((u) => (u.id === user.id ? updated : u)));
      onShowToast?.(
        nextStatus === 'disabled'
          ? `Đã khóa tài khoản ${user.email}.`
          : `Đã mở khóa tài khoản ${user.email}.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không thể cập nhật trạng thái.');
    } finally {
      setBusyId(null);
    }
  };

  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resetUserId || resetPasswordVal.length < 8) {
      setError('Mật khẩu mới cần tối thiểu 8 ký tự.');
      return;
    }
    setBusyId(resetUserId);
    setError(null);
    try {
      await resetAdminUserPassword(resetUserId, resetPasswordVal);
      setResetUserId(null);
      setResetPasswordVal('');
      onShowToast?.('Đã đặt lại mật khẩu và thu hồi các phiên đăng nhập cũ.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không thể đặt lại mật khẩu.');
    } finally {
      setBusyId(null);
    }
  };

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusyId('create-user');
    setError(null);
    try {
      const created = await createAdminUser({
        email: newEmail.trim(),
        displayName: newDisplayName.trim(),
        password: newPassword,
        role: newRole,
      });
      setUsers((prev) => [created, ...prev]);
      setNewEmail('');
      setNewDisplayName('');
      setNewPassword('');
      setNewRole('member');
      setShowCreateForm(false);
      onShowToast?.(`Đã tạo tài khoản ${created.email} (${ROLE_LABELS[created.role]}).`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không thể tạo tài khoản.');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="relative space-y-6" data-testid="admin-panel-view">
      <WatermarkLayer watermark={watermark} scopeLabel="ADMIN" />

      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div>
          <div className="inline-flex items-center gap-1.5 text-xs font-medium text-indigo-jp mb-1">
            <ShieldCheck className="w-4 h-4" />
            <span>Khu vực quản trị hệ thống (Admin)</span>
          </div>
          <h1 className="text-xl sm:text-2xl font-semibold text-ink">
            Duyệt đăng ký & Quản lý tài khoản
          </h1>
          <p className="text-sm text-ink-muted mt-1">
            Xét duyệt yêu cầu đăng ký đã xác thực OTP, phân quyền 4 vai trò và quản lý trạng thái
            người dùng.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <div
            role="tablist"
            className="inline-flex items-center p-1 bg-subtle border border-hairline rounded-lg"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'requests'}
              onClick={() => setActiveTab('requests')}
              className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                activeTab === 'requests'
                  ? 'bg-paper text-ink shadow-xs'
                  : 'text-ink-muted hover:text-ink'
              }`}
            >
              <ClipboardList className="w-3.5 h-3.5 text-indigo-jp" />
              <span>Hàng đợi duyệt ({requests.length})</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'users'}
              onClick={() => setActiveTab('users')}
              className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                activeTab === 'users'
                  ? 'bg-paper text-ink shadow-xs'
                  : 'text-ink-muted hover:text-ink'
              }`}
            >
              <Users className="w-3.5 h-3.5 text-indigo-jp" />
              <span>Người dùng ({users.length})</span>
            </button>
          </div>

          <button
            type="button"
            onClick={() => void loadData()}
            disabled={loading}
            aria-label="Làm mới dữ liệu quản trị"
            className="p-2 rounded-lg border border-hairline bg-paper hover:bg-surface-hover text-ink-muted hover:text-ink cursor-pointer"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-lg bg-hanko/10 border border-hanko/30 px-4 py-3 text-xs text-hanko"
        >
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}

      {activeTab === 'requests' && (
        <section className="bg-paper border border-hairline rounded-xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-base font-semibold text-ink">
              Danh sách yêu cầu đăng ký tài khoản
            </h2>
            <div className="inline-flex items-center p-1 bg-subtle border border-hairline rounded-lg">
              {(
                [
                  { id: 'pending_admin', label: 'Chờ duyệt' },
                  { id: 'approved', label: 'Đã duyệt' },
                  { id: 'rejected', label: 'Từ chối' },
                  { id: 'all', label: 'Tất cả' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setStatusFilter(tab.id)}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md cursor-pointer ${
                    statusFilter === tab.id
                      ? 'bg-paper text-ink shadow-xs'
                      : 'text-ink-muted hover:text-ink'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          {loading ? (
            <div className="py-10 flex items-center justify-center gap-2 text-xs text-ink-muted">
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>Đang tải yêu cầu...</span>
            </div>
          ) : requests.length === 0 ? (
            <div className="py-10 text-center text-xs text-ink-muted">
              Không có yêu cầu nào trong mục này.
            </div>
          ) : (
            <div className="divide-y divide-hairline">
              {requests.map((item) => {
                const isBusy = busyId === item.id;
                return (
                  <div
                    key={item.id}
                    className="py-4 first:pt-0 last:pb-0 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
                  >
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-semibold text-ink">{item.fullName}</span>
                        <span className="font-mono text-xs text-ink-muted">{item.email}</span>
                        {item.phone && (
                          <span className="font-mono text-xs text-ink-muted">· {item.phone}</span>
                        )}
                        <span
                          className={`text-[11px] font-medium px-2 py-0.5 rounded-full ${
                            item.status === 'pending_admin'
                              ? 'bg-ochre/15 text-ochre'
                              : item.status === 'approved'
                                ? 'bg-pine/15 text-pine'
                                : 'bg-hanko/15 text-hanko'
                          }`}
                        >
                          {item.status === 'pending_admin'
                            ? 'Chờ duyệt'
                            : item.status === 'approved'
                              ? 'Đã duyệt'
                              : 'Đã từ chối'}
                        </span>
                      </div>
                      <p className="text-[11px] text-ink-muted">
                        OTP xác thực lúc: {new Date(item.otpVerifiedAt).toLocaleString('vi-VN')}
                        {item.reviewNote ? ` · Ghi chú: ${item.reviewNote}` : ''}
                      </p>
                    </div>

                    {item.status === 'pending_admin' && (
                      <div className="flex flex-wrap items-center gap-2">
                        <select
                          aria-label={`Chọn vai trò cấp cho ${item.email}`}
                          value={approveRoles[item.id] ?? 'member'}
                          onChange={(e) =>
                            setApproveRoles((prev) => ({
                              ...prev,
                              [item.id]: e.target.value as 'member' | 'moderator',
                            }))
                          }
                          className="px-2.5 py-1.5 text-xs bg-subtle border border-hairline rounded-md text-ink"
                        >
                          <option value="member">Học viên (member)</option>
                          <option value="moderator">Biên tập viên (moderator)</option>
                        </select>

                        <input
                          type="text"
                          value={reviewNotes[item.id] ?? ''}
                          onChange={(e) =>
                            setReviewNotes((prev) => ({ ...prev, [item.id]: e.target.value }))
                          }
                          placeholder="Ghi chú duyệt/từ chối..."
                          className="px-2.5 py-1.5 text-xs bg-subtle border border-hairline rounded-md text-ink w-44"
                        />

                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleApprove(item)}
                          className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-white bg-pine hover:opacity-90 disabled:opacity-50 rounded-md cursor-pointer"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>Duyệt</span>
                        </button>

                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleReject(item)}
                          className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-hanko bg-hanko/10 hover:bg-hanko/20 border border-hanko/30 disabled:opacity-50 rounded-md cursor-pointer"
                        >
                          <UserX className="w-3.5 h-3.5" />
                          <span>Từ chối</span>
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {activeTab === 'users' && (
        <section className="bg-paper border border-hairline rounded-xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-base font-semibold text-ink">Quản lý tài khoản & phân quyền</h2>
            <button
              type="button"
              onClick={() => setShowCreateForm((prev) => !prev)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-indigo-jp hover:bg-indigo-jp-hover rounded-lg cursor-pointer"
            >
              <UserPlus className="w-3.5 h-3.5" />
              <span>Tạo tài khoản mới</span>
            </button>
          </div>

          {showCreateForm && (
            <form
              onSubmit={handleCreateUser}
              className="p-4 rounded-lg bg-subtle border border-hairline grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 items-end"
            >
              <div>
                <label className="block text-[11px] font-medium text-ink mb-1">Email *</label>
                <input
                  type="email"
                  required
                  value={newEmail}
                  onChange={(e) => setNewEmail(e.target.value)}
                  className="w-full px-2.5 py-1.5 text-xs bg-paper border border-hairline rounded-md text-ink"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-ink mb-1">Họ tên</label>
                <input
                  type="text"
                  value={newDisplayName}
                  onChange={(e) => setNewDisplayName(e.target.value)}
                  className="w-full px-2.5 py-1.5 text-xs bg-paper border border-hairline rounded-md text-ink"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-ink mb-1">
                  Mật khẩu (≥8 ký tự) *
                </label>
                <input
                  type="password"
                  required
                  minLength={8}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  className="w-full px-2.5 py-1.5 text-xs bg-paper border border-hairline rounded-md text-ink"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-ink mb-1">Vai trò</label>
                <select
                  value={newRole}
                  onChange={(e) => setNewRole(e.target.value as UserRole)}
                  className="w-full px-2.5 py-1.5 text-xs bg-paper border border-hairline rounded-md text-ink"
                >
                  <option value="member">member</option>
                  <option value="moderator">moderator</option>
                  <option value="admin">admin</option>
                </select>
              </div>
              <button
                type="submit"
                disabled={busyId === 'create-user'}
                className="px-3 py-1.5 text-xs font-medium text-white bg-indigo-jp hover:bg-indigo-jp-hover rounded-md cursor-pointer"
              >
                Lưu tài khoản
              </button>
            </form>
          )}

          {resetUserId && (
            <form
              onSubmit={handleResetPassword}
              className="p-3.5 rounded-lg bg-ochre/10 border border-ochre/30 flex flex-wrap items-center gap-2"
            >
              <KeyRound className="w-4 h-4 text-ochre" />
              <span className="text-xs text-ink">Đặt lại mật khẩu mới (≥8 ký tự):</span>
              <input
                type="password"
                required
                minLength={8}
                value={resetPasswordVal}
                onChange={(e) => setResetPasswordVal(e.target.value)}
                className="px-2.5 py-1 text-xs bg-paper border border-hairline rounded-md text-ink"
              />
              <button
                type="submit"
                className="px-3 py-1 text-xs font-medium text-white bg-indigo-jp rounded-md cursor-pointer"
              >
                Xác nhận
              </button>
              <button
                type="button"
                onClick={() => {
                  setResetUserId(null);
                  setResetPasswordVal('');
                }}
                className="px-2.5 py-1 text-xs text-ink-muted hover:text-ink cursor-pointer"
              >
                Hủy
              </button>
            </form>
          )}

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-hairline bg-subtle text-ink-muted">
                  <th className="py-2.5 px-3">Người dùng</th>
                  <th className="py-2.5 px-3">Vai trò</th>
                  <th className="py-2.5 px-3">Trạng thái</th>
                  <th className="py-2.5 px-3 text-right">Thao tác</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-hairline">
                {users.map((u) => {
                  const isSelf = u.id === currentUser.id;
                  const isBusy = busyId === u.id;
                  return (
                    <tr key={u.id}>
                      <td className="py-3 px-3">
                        <p className="font-medium text-ink">{u.displayName || u.email}</p>
                        <p className="font-mono text-[11px] text-ink-muted">{u.email}</p>
                      </td>
                      <td className="py-3 px-3">
                        <select
                          aria-label={`Vai trò của ${u.email}`}
                          disabled={isSelf || isBusy}
                          value={u.role}
                          onChange={(e) => void handleChangeRole(u.id, e.target.value as UserRole)}
                          className="px-2 py-1 text-xs bg-subtle border border-hairline rounded-md text-ink disabled:opacity-50"
                        >
                          <option value="member">member</option>
                          <option value="moderator">moderator</option>
                          <option value="admin">admin</option>
                        </select>
                      </td>
                      <td className="py-3 px-3">
                        <span
                          className={`inline-flex items-center px-2 py-0.5 rounded-full font-medium ${
                            u.status === 'active'
                              ? 'bg-pine/15 text-pine'
                              : 'bg-hanko/15 text-hanko'
                          }`}
                        >
                          {u.status === 'active' ? 'Hoạt động' : 'Đã khóa'}
                        </span>
                      </td>
                      <td className="py-3 px-3 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => {
                              setResetUserId(u.id);
                              setResetPasswordVal('');
                            }}
                            className="px-2.5 py-1 rounded border border-hairline bg-subtle hover:bg-surface-hover text-ink cursor-pointer"
                          >
                            Đặt lại MK
                          </button>
                          <button
                            type="button"
                            disabled={isSelf || isBusy}
                            onClick={() => void handleToggleStatus(u)}
                            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded border cursor-pointer disabled:opacity-40 ${
                              u.status === 'active'
                                ? 'border-hanko/30 bg-hanko/10 text-hanko'
                                : 'border-pine/30 bg-pine/10 text-pine'
                            }`}
                          >
                            {u.status === 'active' ? (
                              <>
                                <UserX className="w-3 h-3" />
                                <span>Khóa</span>
                              </>
                            ) : (
                              <>
                                <UserCheck className="w-3 h-3" />
                                <span>Mở</span>
                              </>
                            )}
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
