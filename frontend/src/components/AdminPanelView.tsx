import { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ClipboardList,
  Eye,
  FileJson,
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
  approveContentBatch,
  type AuthUser,
  type ContentBatchDetail,
  type ContentBatchSummary,
  createAdminUser,
  fetchAccountRequests,
  fetchAdminUsers,
  fetchContentBatchDetail,
  fetchContentBatches,
  rejectAccountRequest,
  rejectContentBatch,
  resetAdminUserPassword,
  ROLE_LABELS,
  updateAdminUserPlan,
  updateAdminUserRole,
  updateAdminUserStatus,
  type UserPlan,
  type UserRole,
} from '../utils/authClient';
import { SKILL_LABELS } from '../types/jlpt';
import { type WatermarkIdentity } from '../utils/watermark';
import { WatermarkLayer } from './WatermarkLayer';

interface AdminPanelViewProps {
  currentUser: AuthUser;
  requireAdminApproval?: boolean;
  watermark?: WatermarkIdentity;
  onPendingCountChange?: (count: number) => void;
  onBatchPublished?: () => void;
  onShowToast?: (message: string) => void;
}

export function AdminPanelView({
  currentUser,
  requireAdminApproval = false,
  watermark,
  onPendingCountChange,
  onBatchPublished,
  onShowToast,
}: AdminPanelViewProps) {
  const [activeTab, setActiveTab] = useState<'requests' | 'batches' | 'users'>('batches');
  const [statusFilter, setStatusFilter] = useState<
    'pending_admin' | 'approved' | 'rejected' | 'all'
  >('pending_admin');
  const [batchFilter, setBatchFilter] = useState<'draft' | 'approved' | 'rejected' | 'all'>('draft');
  const [requests, setRequests] = useState<AccountRequestItem[]>([]);
  const [batches, setBatches] = useState<ContentBatchSummary[]>([]);
  const [previewBatch, setPreviewBatch] = useState<ContentBatchDetail | null>(null);
  const [batchNotes, setBatchNotes] = useState<Record<string, string>>({});
  const [users, setUsers] = useState<AuthUser[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  // Per-request approval role & note
  const [approveRoles, setApproveRoles] = useState<Record<string, 'member' | 'moderator'>>({});
  const [reviewNotes, setReviewNotes] = useState<Record<string, string>>({});

  // Per-user plan expiry draft
  const [planExpiryDrafts, setPlanExpiryDrafts] = useState<Record<string, string>>({});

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
      const [reqs, batchList, userList, pendingReqs, draftBatches] = await Promise.all([
        fetchAccountRequests(statusFilter),
        fetchContentBatches(batchFilter),
        fetchAdminUsers(),
        fetchAccountRequests('pending_admin'),
        fetchContentBatches('draft'),
      ]);
      setRequests(reqs);
      setBatches(batchList);
      setUsers(userList);
      onPendingCountChange?.(pendingReqs.length + draftBatches.length);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không thể tải dữ liệu quản trị.');
    } finally {
      setLoading(false);
    }
  }, [batchFilter, onPendingCountChange, statusFilter]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleApproveRequest = async (reqItem: AccountRequestItem) => {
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

  const handleRejectRequest = async (reqItem: AccountRequestItem) => {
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

  const handlePreviewBatch = async (batchId: string) => {
    setBusyId(`preview-${batchId}`);
    setError(null);
    try {
      const detail = await fetchContentBatchDetail(batchId);
      setPreviewBatch(detail);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không thể tải chi tiết bản nháp.');
    } finally {
      setBusyId(null);
    }
  };

  const handleApproveBatch = async (batch: ContentBatchSummary) => {
    setBusyId(batch.id);
    setError(null);
    try {
      const note = batchNotes[batch.id]?.trim() || undefined;
      const res = await approveContentBatch(batch.id, note);
      if (previewBatch?.id === batch.id) {
        setPreviewBatch(null);
      }
      onShowToast?.(`Đã phê duyệt & phát hành ${res.publishedCount} mục từ "${batch.title}".`);
      onBatchPublished?.();
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không thể phê duyệt bản nháp.');
    } finally {
      setBusyId(null);
    }
  };

  const handleRejectBatch = async (batch: ContentBatchSummary) => {
    setBusyId(batch.id);
    setError(null);
    try {
      const note = batchNotes[batch.id]?.trim() || undefined;
      await rejectContentBatch(batch.id, note);
      if (previewBatch?.id === batch.id) {
        setPreviewBatch(null);
      }
      onShowToast?.(`Đã từ chối bản nháp "${batch.title}".`);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không thể từ chối bản nháp.');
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

  const handleChangePlan = async (user: AuthUser, nextPlan: UserPlan, expiryOverride?: string) => {
    setBusyId(`plan-${user.id}`);
    setError(null);
    try {
      const expiryRaw = expiryOverride ?? planExpiryDrafts[user.id] ?? user.planExpiresAt?.slice(0, 10) ?? '';
      const updated = await updateAdminUserPlan(
        user.id,
        nextPlan,
        nextPlan === 'pro' && expiryRaw ? expiryRaw : null
      );
      setUsers((prev) => prev.map((u) => (u.id === user.id ? updated : u)));
      onShowToast?.(
        `Đã cập nhật gói ${updated.email} → ${nextPlan.toUpperCase()}${
          updated.planExpiresAt ? ` (đến ${new Date(updated.planExpiresAt).toLocaleDateString('vi-VN')})` : ''
        }.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không thể cập nhật gói tài khoản.');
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
          <div className="flex flex-wrap items-center gap-2 text-xs font-medium text-indigo-jp mb-1">
            <span className="inline-flex items-center gap-1.5">
              <ShieldCheck className="w-4 h-4" />
              <span>Khu vực quản trị hệ thống (Admin)</span>
            </span>
            <span className="px-2 py-0.5 rounded-full bg-subtle border border-hairline text-[11px] text-ink-muted">
              {requireAdminApproval ? 'Chế độ B2B: Chờ Admin duyệt' : 'Chế độ B2C: Tự kích hoạt OTP'}
            </span>
          </div>
          <h1 className="text-xl sm:text-2xl font-semibold text-ink">
            Duyệt nội dung, Đăng ký & Quản lý tài khoản
          </h1>
          <p className="text-sm text-ink-muted mt-1">
            Phê duyệt bản nháp JSON từ Moderator, quản lý hàng đợi đăng ký, phân quyền 4 vai trò và
            nâng cấp gói Free/Pro.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div
            role="tablist"
            className="inline-flex items-center p-1 bg-subtle border border-hairline rounded-lg"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'batches'}
              onClick={() => setActiveTab('batches')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                activeTab === 'batches'
                  ? 'bg-paper text-ink shadow-xs'
                  : 'text-ink-muted hover:text-ink'
              }`}
            >
              <FileJson className="w-3.5 h-3.5 text-indigo-jp" />
              <span>Duyệt nhập liệu ({batches.length})</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'requests'}
              onClick={() => setActiveTab('requests')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                activeTab === 'requests'
                  ? 'bg-paper text-ink shadow-xs'
                  : 'text-ink-muted hover:text-ink'
              }`}
            >
              <ClipboardList className="w-3.5 h-3.5 text-indigo-jp" />
              <span>Đăng ký ({requests.length})</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'users'}
              onClick={() => setActiveTab('users')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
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

      {activeTab === 'batches' && (
        <section className="bg-paper border border-hairline rounded-xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-base font-semibold text-ink">
              Hàng đợi phê duyệt bản nháp JSON từ Moderator
            </h2>
            <div className="inline-flex items-center p-1 bg-subtle border border-hairline rounded-lg">
              {(
                [
                  { id: 'draft', label: 'Chờ duyệt' },
                  { id: 'approved', label: 'Đã phát hành' },
                  { id: 'rejected', label: 'Từ chối' },
                  { id: 'all', label: 'Tất cả' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setBatchFilter(tab.id)}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md cursor-pointer ${
                    batchFilter === tab.id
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
              <span>Đang tải bản nháp...</span>
            </div>
          ) : batches.length === 0 ? (
            <div className="py-10 text-center text-xs text-ink-muted">
              Không có bản nháp JSON nào trong mục này.
            </div>
          ) : (
            <div className="divide-y divide-hairline">
              {batches.map((batch) => {
                const isBusy = busyId === batch.id;
                return (
                  <div
                    key={batch.id}
                    className="py-4 first:pt-0 last:pb-0 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
                  >
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-semibold text-ink">{batch.title}</span>
                        <span className="text-xs text-indigo-jp font-medium">
                          {SKILL_LABELS[batch.defaultSkill]} · {batch.itemCount} mục
                        </span>
                        <span
                          className={`text-[11px] font-medium px-2 py-0.5 rounded-full ${
                            batch.status === 'draft'
                              ? 'bg-ochre/15 text-ochre'
                              : batch.status === 'approved'
                                ? 'bg-pine/15 text-pine'
                                : 'bg-hanko/15 text-hanko'
                          }`}
                        >
                          {batch.status === 'draft'
                            ? 'Chờ duyệt'
                            : batch.status === 'approved'
                              ? 'Đã phát hành'
                              : 'Đã từ chối'}
                        </span>
                      </div>
                      <p className="text-[11px] text-ink-muted">
                        Người gửi: {batch.submittedByEmail || batch.submittedBy} · Lúc:{' '}
                        {new Date(batch.createdAt).toLocaleString('vi-VN')}
                        {batch.reviewNote ? ` · Ghi chú: ${batch.reviewNote}` : ''}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={busyId === `preview-${batch.id}`}
                        onClick={() => void handlePreviewBatch(batch.id)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-ink bg-subtle hover:bg-surface-hover border border-hairline rounded-md cursor-pointer"
                      >
                        <Eye className="w-3.5 h-3.5 text-indigo-jp" />
                        <span>Xem trước</span>
                      </button>

                      {batch.status === 'draft' && (
                        <>
                          <input
                            type="text"
                            value={batchNotes[batch.id] ?? ''}
                            onChange={(e) =>
                              setBatchNotes((prev) => ({ ...prev, [batch.id]: e.target.value }))
                            }
                            placeholder="Ghi chú duyệt/từ chối..."
                            className="px-2.5 py-1.5 text-xs bg-subtle border border-hairline rounded-md text-ink w-44"
                          />
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleApproveBatch(batch)}
                            className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-white bg-pine hover:opacity-90 disabled:opacity-50 rounded-md cursor-pointer"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            <span>Phê duyệt & Phát hành</span>
                          </button>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleRejectBatch(batch)}
                            className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-hanko bg-hanko/10 hover:bg-hanko/20 border border-hanko/30 disabled:opacity-50 rounded-md cursor-pointer"
                          >
                            <UserX className="w-3.5 h-3.5" />
                            <span>Từ chối</span>
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {previewBatch && (
            <div className="mt-4 p-4 rounded-lg bg-subtle border border-hairline space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xs font-semibold text-ink">
                  Xem trước: {previewBatch.title} (hiển thị tối đa 15/{previewBatch.items.length} mục)
                </h3>
                <button
                  type="button"
                  onClick={() => setPreviewBatch(null)}
                  className="text-xs text-ink-muted hover:text-ink cursor-pointer"
                >
                  Đóng xem trước
                </button>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-hairline text-ink-muted">
                      <th className="py-1.5 px-2">Kỹ năng</th>
                      <th className="py-1.5 px-2">Từ gốc</th>
                      <th className="py-1.5 px-2">Cách đọc</th>
                      <th className="py-1.5 px-2">Nghĩa tiếng Việt</th>
                      <th className="py-1.5 px-2">Chủ đề</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-hairline">
                    {previewBatch.items.slice(0, 15).map((it, idx) => (
                      <tr key={`${it.skill}-${it.term}-${idx}`}>
                        <td className="py-1.5 px-2">{SKILL_LABELS[it.skill]}</td>
                        <td className="py-1.5 px-2 font-jp font-semibold text-ink">{it.term}</td>
                        <td className="py-1.5 px-2 font-jp text-indigo-jp">{it.reading}</td>
                        <td className="py-1.5 px-2 text-ink">{it.meaning}</td>
                        <td className="py-1.5 px-2 text-ink-muted">{it.topic}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </section>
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
                          onClick={() => void handleApproveRequest(item)}
                          className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-white bg-pine hover:opacity-90 disabled:opacity-50 rounded-md cursor-pointer"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>Duyệt</span>
                        </button>

                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleRejectRequest(item)}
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
            <h2 className="text-base font-semibold text-ink">
              Quản lý tài khoản, vai trò & gói Free/Pro
            </h2>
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
                  <th className="py-2.5 px-3">Gói & Hạn dùng</th>
                  <th className="py-2.5 px-3">Trạng thái</th>
                  <th className="py-2.5 px-3 text-right">Thao tác</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-hairline">
                {users.map((u) => {
                  const isSelf = u.id === currentUser.id;
                  const isBusy = busyId === u.id || busyId === `plan-${u.id}`;
                  const expiryValue =
                    planExpiryDrafts[u.id] ?? (u.planExpiresAt ? u.planExpiresAt.slice(0, 10) : '');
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
                        <div className="flex flex-wrap items-center gap-1.5">
                          <select
                            aria-label={`Gói của ${u.email}`}
                            disabled={isBusy}
                            value={u.plan}
                            onChange={(e) =>
                              void handleChangePlan(u, e.target.value as UserPlan)
                            }
                            className="px-2 py-1 text-xs bg-subtle border border-hairline rounded-md text-ink disabled:opacity-50"
                          >
                            <option value="free">FREE</option>
                            <option value="pro">PRO</option>
                          </select>
                          {u.plan === 'pro' && (
                            <input
                              type="date"
                              aria-label={`Hạn gói Pro của ${u.email}`}
                              value={expiryValue}
                              onChange={(e) => {
                                const val = e.target.value;
                                setPlanExpiryDrafts((prev) => ({ ...prev, [u.id]: val }));
                                void handleChangePlan(u, 'pro', val);
                              }}
                              className="px-2 py-1 text-[11px] font-mono bg-subtle border border-hairline rounded-md text-ink"
                            />
                          )}
                        </div>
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
