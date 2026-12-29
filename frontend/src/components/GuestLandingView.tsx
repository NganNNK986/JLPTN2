import {
  BookOpen,
  CheckCircle2,
  KeyRound,
  Layers,
  Lock,
  LogIn,
  ShieldCheck,
  Sparkles,
  UserPlus,
} from 'lucide-react';
import { type WatermarkIdentity } from '../utils/watermark';
import { WatermarkLayer } from './WatermarkLayer';

interface GuestLandingViewProps {
  watermark?: WatermarkIdentity;
  requireAdminApproval?: boolean;
  onOpenLogin: () => void;
  onOpenRegister: () => void;
}

const DEMO_MILESTONES = [
  {
    skill: 'Kanji N2',
    sampleCount: '0 / 1.000',
    description: '1.000 chữ Hán tự & từ ghép âm On/Kun chia theo lộ trình 8 tuần.',
  },
  {
    skill: 'Từ vựng N2',
    sampleCount: '0 / 6.000',
    description: '6.000 từ vựng trọng tâm, phó từ, từ láy và kính ngữ công sở.',
  },
  {
    skill: 'Ngữ pháp N2',
    sampleCount: '0 / 200',
    description: '200 mẫu ngữ pháp thực chiến kèm sắc thái phân biệt & Mondai 8 ★.',
  },
] as const;

const SAMPLE_PREVIEW_CARDS = [
  {
    skill: 'Kanji',
    term: '把握',
    reading: 'はあく',
    hanViet: 'BẢ ÁC',
    meaning: 'Nắm bắt, hiểu thấu tình hình',
    tip: 'Khác với 理解 (hiểu lý thuyết), 把握 nhấn mạnh nắm trọn dữ liệu hoặc bối cảnh thực tế.',
  },
  {
    skill: 'Từ vựng',
    term: 'あいにく',
    reading: 'あいにく',
    hanViet: '—',
    meaning: 'Đáng tiếc là, không may là',
    tip: 'Dùng khi từ chối lịch sự hoặc hoàn cảnh trái mong đợi; thường đi cùng せっかく.',
  },
  {
    skill: 'Ngữ pháp',
    term: '〜ざるを得ない',
    reading: '〜ざるをえない',
    hanViet: 'ĐẮC',
    meaning: 'Buộc phải..., không còn cách nào khác',
    tip: 'V-ない bỏ ない + ざるを得ない (する → せざるを得ない), diễn tả sự bất đắc dĩ.',
  },
] as const;

export function GuestLandingView({
  watermark,
  requireAdminApproval = false,
  onOpenLogin,
  onOpenRegister,
}: GuestLandingViewProps) {
  return (
    <div className="relative space-y-10" data-testid="guest-landing-view">
      <WatermarkLayer
        watermark={watermark}
        scopeLabel="GUEST-PREVIEW"
        config={{ opacity: 0.04 }}
      />

      {/* Hero Section */}
      <section className="bg-paper border border-hairline rounded-xl p-6 sm:p-10">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
          <div className="lg:col-span-7 space-y-5">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-subtle border border-hairline text-xs font-medium text-indigo-jp">
              <ShieldCheck className="w-3.5 h-3.5" />
              <span>Hệ thống ôn thi JLPT N2 nội bộ · N2 道場</span>
            </div>

            <h1 className="text-3xl sm:text-4xl font-semibold tracking-tight text-ink leading-tight">
              Chinh phục JLPT N2 bài bản với SRS thông minh, luyện đề thực chiến & AI BYOK
            </h1>

            <p className="text-sm sm:text-base text-ink-muted leading-relaxed max-w-2xl">
              N2 道場 là không gian luyện thi JLPT N2 khép kín dành cho học viên đã được xét duyệt:
              học theo thuật toán lặp lại ngắt quãng SM-2, luyện đủ 4 dạng bài thi thật và tạo bộ
              đề từ báo Nhật bằng khóa Gemini cá nhân mã hóa AES-256-GCM.
            </p>

            <div className="flex flex-wrap items-center gap-3 pt-1">
              <button
                type="button"
                data-testid="guest-login-cta"
                onClick={onOpenLogin}
                className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium text-white bg-indigo-jp hover:bg-indigo-jp-hover rounded-lg transition-colors cursor-pointer"
              >
                <LogIn className="w-4 h-4" />
                <span>Đăng nhập</span>
              </button>

              <button
                type="button"
                data-testid="guest-register-cta"
                onClick={onOpenRegister}
                className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium text-ink bg-subtle hover:bg-surface-hover border border-hairline rounded-lg transition-colors cursor-pointer"
              >
                <UserPlus className="w-4 h-4 text-indigo-jp" />
                <span>Đăng ký tài khoản</span>
              </button>
            </div>

            <p className="text-xs text-ink-muted flex items-center gap-1.5">
              <Lock className="w-3.5 h-3.5 shrink-0" />
              <span>
                Các chức năng học tập (Flashcard, Luyện thi, Tạo bài AI, Kho từ) sẽ mở khóa ngay
                sau khi bạn đăng nhập tài khoản được duyệt.
              </span>
            </p>
          </div>

          {/* Right: Registration Workflow Summary (B2C instant vs B2B approval) */}
          <div className="lg:col-span-5 bg-subtle/70 border border-hairline rounded-xl p-5 sm:p-6 space-y-4">
            <h2 className="text-sm font-semibold text-ink">
              {requireAdminApproval
                ? 'Quy trình cấp tài khoản thành viên (3 bước)'
                : 'Bắt đầu học miễn phí trong 3 bước'}
            </h2>
            {requireAdminApproval ? (
              <ol className="space-y-3 text-xs text-ink-muted">
                <li className="flex items-start gap-2.5">
                  <span className="w-5 h-5 rounded-full bg-indigo-jp text-white font-mono text-[11px] flex items-center justify-center shrink-0 mt-0.5">
                    1
                  </span>
                  <span>
                    <strong className="text-ink">Đăng ký & xác thực OTP email:</strong> Nhập email, họ
                    tên (và SĐT tùy chọn), sau đó xác nhận mã OTP 6 chữ số gửi tới hộp thư.
                  </span>
                </li>
                <li className="flex items-start gap-2.5">
                  <span className="w-5 h-5 rounded-full bg-indigo-jp text-white font-mono text-[11px] flex items-center justify-center shrink-0 mt-0.5">
                    2
                  </span>
                  <span>
                    <strong className="text-ink">Quản trị viên xét duyệt:</strong> Yêu cầu được đưa
                    vào hàng đợi <code className="font-mono">pending_admin</code> để Admin phê duyệt.
                  </span>
                </li>
                <li className="flex items-start gap-2.5">
                  <span className="w-5 h-5 rounded-full bg-indigo-jp text-white font-mono text-[11px] flex items-center justify-center shrink-0 mt-0.5">
                    3
                  </span>
                  <span>
                    <strong className="text-ink">Nhận mật khẩu & bắt đầu học:</strong> Hệ thống gửi
                    mật khẩu tạm thời qua email. Bạn đăng nhập, đổi mật khẩu cá nhân và mở khóa toàn
                    bộ lộ trình N2.
                  </span>
                </li>
              </ol>
            ) : (
              <ol className="space-y-3 text-xs text-ink-muted">
                <li className="flex items-start gap-2.5">
                  <span className="w-5 h-5 rounded-full bg-indigo-jp text-white font-mono text-[11px] flex items-center justify-center shrink-0 mt-0.5">
                    1
                  </span>
                  <span>
                    <strong className="text-ink">Đăng ký Email & mật khẩu:</strong> Nhập email, họ
                    tên, mật khẩu cá nhân (và SĐT tùy chọn).
                  </span>
                </li>
                <li className="flex items-start gap-2.5">
                  <span className="w-5 h-5 rounded-full bg-indigo-jp text-white font-mono text-[11px] flex items-center justify-center shrink-0 mt-0.5">
                    2
                  </span>
                  <span>
                    <strong className="text-ink">Xác thực OTP 6 chữ số qua email:</strong> Nhập mã
                    OTP gửi tới hộp thư để xác minh chính chủ.
                  </span>
                </li>
                <li className="flex items-start gap-2.5">
                  <span className="w-5 h-5 rounded-full bg-indigo-jp text-white font-mono text-[11px] flex items-center justify-center shrink-0 mt-0.5">
                    3
                  </span>
                  <span>
                    <strong className="text-ink">Kích hoạt ngay tài khoản Free:</strong> Tự động
                    đăng nhập vào Dashboard JLPT N2 (0/1.000 Kanji · 0/6.000 Từ vựng · 0/200 Ngữ
                    pháp) và bắt đầu ôn tập ngay lập tức.
                  </span>
                </li>
              </ol>
            )}
          </div>
        </div>
      </section>

      {/* Static Demo Overview (Explicitly Labeled "Mẫu") */}
      <section aria-labelledby="guest-demo-heading" className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <h2 id="guest-demo-heading" className="text-lg font-semibold text-ink">
              Tổng quan lộ trình chuẩn JLPT N2
            </h2>
            <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-semibold bg-ochre/15 text-ochre border border-ochre/30">
              Mẫu
            </span>
          </div>
          <p className="text-xs text-ink-muted">
            Số liệu minh họa cấu trúc lộ trình N2 (không dùng tiến độ cá nhân)
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
          {DEMO_MILESTONES.map((item) => (
            <div
              key={item.skill}
              className="bg-paper border border-hairline rounded-xl p-6 space-y-3"
            >
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-base font-semibold text-ink">{item.skill}</h3>
                <span className="text-[10px] font-semibold uppercase tracking-wide px-2 py-0.5 rounded bg-subtle text-ink-muted border border-hairline">
                  Mẫu
                </span>
              </div>
              <p className="font-mono text-2xl font-medium text-indigo-jp tabular-nums">
                {item.sampleCount}
              </p>
              <div className="h-1.5 w-full bg-subtle rounded-full overflow-hidden">
                <div className="h-full w-0 bg-indigo-jp rounded-full" />
              </div>
              <p className="text-xs text-ink-muted leading-relaxed">{item.description}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Short Static Card Preview (Explicitly Labeled "Mẫu") */}
      <section aria-labelledby="guest-preview-heading" className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <h2 id="guest-preview-heading" className="text-lg font-semibold text-ink">
              Xem trước cấu trúc thẻ học N2
            </h2>
            <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-semibold bg-ochre/15 text-ochre border border-ochre/30">
              Thẻ mẫu
            </span>
          </div>
          <p className="text-xs text-ink-muted">
            Mỗi thẻ gồm Hiragana, âm Hán Việt, nghĩa tiếng Việt và mẹo phân biệt phòng thi
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
          {SAMPLE_PREVIEW_CARDS.map((card) => (
            <article
              key={card.term}
              className="bg-paper border border-hairline rounded-xl p-5 flex flex-col justify-between gap-3"
            >
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-medium text-indigo-jp">{card.skill}</span>
                  <span className="text-[10px] font-medium px-1.5 py-0.5 rounded bg-subtle text-ink-muted border border-hairline">
                    Mẫu
                  </span>
                </div>
                <div className="flex items-baseline gap-2">
                  <span className="font-jp text-2xl font-bold text-ink">{card.term}</span>
                  <span className="font-jp text-xs text-indigo-jp">{card.reading}</span>
                </div>
                {card.hanViet !== '—' && (
                  <p className="font-mono text-[11px] text-ink-muted">[{card.hanViet}]</p>
                )}
                <p className="text-sm font-medium text-ink">{card.meaning}</p>
              </div>
              <p className="text-xs text-ink-muted pt-2 border-t border-hairline leading-relaxed">
                {card.tip}
              </p>
            </article>
          ))}
        </div>
      </section>

      {/* Core Value Pillars */}
      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {[
          {
            icon: Layers,
            title: 'Flashcard SM-2 SRS',
            desc: 'Tự động lên lịch ôn tập theo mức Quên / Khó / Thuộc, đồng bộ tiến độ trên PostgreSQL.',
          },
          {
            icon: BookOpen,
            title: 'Luyện thi 4 dạng bài N2',
            desc: 'Chọn nghĩa, điền chỗ trống, sắp xếp dấu sao ★ (Mondai 8) và đọc hiểu ngắn.',
          },
          {
            icon: Sparkles,
            title: 'Tạo đề AI từ báo Nhật',
            desc: 'Chuyển hóa bài báo NHK, văn bản hoặc đề thi cũ thành bộ câu hỏi N2 hoàn chỉnh.',
          },
          {
            icon: KeyRound,
            title: 'BYOK mã hóa AES-256-GCM',
            desc: 'Khóa Gemini cá nhân mã hóa tại backend, không bao giờ lộ raw key về trình duyệt.',
          },
        ].map((feature) => {
          const Icon = feature.icon;
          return (
            <div
              key={feature.title}
              className="bg-paper border border-hairline rounded-xl p-5 space-y-2.5"
            >
              <Icon className="w-5 h-5 text-indigo-jp" />
              <h3 className="text-sm font-semibold text-ink">{feature.title}</h3>
              <p className="text-xs text-ink-muted leading-relaxed">{feature.desc}</p>
            </div>
          );
        })}
      </section>

      {/* Bottom CTA Banner */}
      <section className="bg-paper border border-hairline rounded-xl p-6 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-sm font-semibold text-ink">
            <CheckCircle2 className="w-4 h-4 text-pine" />
            <span>Sẵn sàng bắt đầu lộ trình JLPT N2?</span>
          </div>
          <p className="text-xs text-ink-muted">
            Đăng nhập ngay nếu bạn đã có tài khoản, hoặc gửi yêu cầu đăng ký chờ quản trị viên phê
            duyệt.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={onOpenLogin}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-indigo-jp hover:bg-indigo-jp-hover rounded-lg transition-colors cursor-pointer"
          >
            <LogIn className="w-3.5 h-3.5" />
            <span>Đăng nhập</span>
          </button>
          <button
            type="button"
            onClick={onOpenRegister}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-ink bg-subtle hover:bg-surface-hover border border-hairline rounded-lg transition-colors cursor-pointer"
          >
            <UserPlus className="w-3.5 h-3.5 text-indigo-jp" />
            <span>Đăng ký tài khoản</span>
          </button>
        </div>
      </section>
    </div>
  );
}
