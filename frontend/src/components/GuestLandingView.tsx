import { useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  BookOpen,
  Brain,
  CheckCircle2,
  Database,
  Eye,
  EyeOff,
  FileText,
  KeyRound,
  Layers,
  Lock,
  LogIn,
  Moon,
  Newspaper,
  ShieldCheck,
  Sparkles,
  Sun,
  UserPlus,
  WifiOff,
} from 'lucide-react';
import { type WatermarkIdentity } from '../utils/watermark';
import { WatermarkLayer } from './WatermarkLayer';

interface GuestLandingViewProps {
  watermark?: WatermarkIdentity;
  requireAdminApproval?: boolean;
  isOffline?: boolean;
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
  onOpenLogin: () => void;
  onOpenRegister: () => void;
}

interface PreviewCardItem {
  id: 'kanji' | 'vocab' | 'grammar';
  tabLabel: string;
  skillLabel: string;
  term: string;
  reading: string;
  hanViet: string;
  meaning: string;
  exampleJp: string;
  exampleReading: string;
  exampleVi: string;
  tip: string;
}

const PAIN_POINTS = [
  {
    icon: AlertTriangle,
    title: 'Học vẹt mất sắc thái',
    description:
      'Nhớ nghĩa tiếng Việt chung chung nhưng vào phòng thi N2 vẫn chọn nhầm giữa các cặp gần nghĩa như 把握 với 理解, hay 〜かねない với 〜かねる.',
  },
  {
    icon: Brain,
    title: 'Ôn dàn trải dễ quên',
    description:
      'Kho 6.000 từ vựng và 1.000 Kanji quá lớn. Thiếu lịch lặp lại ngắt quãng khiến học xong tuần mới lại quên sạch tuần trước.',
  },
  {
    icon: FileText,
    title: 'Thiếu bài đọc & đề thực chiến',
    description:
      'Quen nhìn thẻ đơn lẻ nhưng lúng túng trước câu sắp xếp dấu sao ★ (Mondai 8) và đọc hiểu báo chí dài trong áp lực thời gian.',
  },
] as const;

const N2_ROADMAP_MILESTONES = [
  {
    label: 'Kanji N2',
    ratio: '0 / 1.000',
    note: '1.000 chữ Hán tự & từ ghép On/Kun chia theo 8 tuần chuẩn hóa',
  },
  {
    label: 'Từ vựng N2',
    ratio: '0 / 6.000',
    note: '6.000 từ trọng tâm theo chủ đề, phó từ, từ láy & Mimi Kara',
  },
  {
    label: 'Ngữ pháp N2',
    ratio: '0 / 200',
    note: '200 mẫu ngữ pháp thực chiến kèm sắc thái phân biệt & Mondai 8 ★',
  },
] as const;

const PREVIEW_CARDS: readonly PreviewCardItem[] = [
  {
    id: 'kanji',
    tabLabel: 'Kanji · 把握',
    skillLabel: 'Kanji N2 · Từ ghép Hán tự',
    term: '把握',
    reading: 'はあく',
    hanViet: 'BẢ ÁC',
    meaning: 'Nắm bắt, hiểu thấu tình hình',
    exampleJp: '会議の前に、最新の販売データを正確に把握しておいてください。',
    exampleReading:
      'かいぎのまえに、さいしんのはんばいでーたをせいかくにはあくしておいてください。',
    exampleVi: 'Trước cuộc họp, vui lòng nắm bắt chính xác dữ liệu bán hàng mới nhất.',
    tip: 'Khác với 理解 (hiểu kiến thức, lý thuyết), 把握 nhấn mạnh nắm trọn toàn bộ dữ liệu hoặc tình huống thực tế. Rất hay đi cùng 状況を把握する / データを把握する.',
  },
  {
    id: 'vocab',
    tabLabel: 'Từ vựng · あいにく',
    skillLabel: 'Từ vựng N2 · Phó từ (副詞)',
    term: 'あいにく',
    reading: 'あいにく',
    hanViet: '—',
    meaning: 'Đáng tiếc là, không may là (trái với mong đợi)',
    exampleJp: 'せっかくお越しいただきましたが、あいにく所長は外出しております。',
    exampleReading:
      'せっかくおこしいただきましたが、あいにくしょちょうはがいしゅつしております。',
    exampleVi: 'Quý khách đã cất công đến, nhưng rất tiếc giám đốc hiện đang ra ngoài.',
    tip: 'Dùng trong tình huống từ chối lịch sự hoặc thời tiết/hoàn cảnh cản trở đúng lúc cần thiết; thường đi cùng せっかく ở vế trước để tăng sắc thái tiếc nuối.',
  },
  {
    id: 'grammar',
    tabLabel: 'Ngữ pháp · 〜ざるを得ない',
    skillLabel: 'Ngữ pháp N2 · Bắt buộc',
    term: '〜ざるを得ない',
    reading: '〜ざるをえない',
    hanViet: 'ĐẮC',
    meaning: 'Buộc phải..., không còn cách nào khác ngoài việc...',
    exampleJp: '台風が直撃する予報が出た以上、野外コンサートは中止せざるを得ない。',
    exampleReading:
      'たいふうがちょくげきするよほうがでたいじょう、やがいこんさーとはちゅうしせざるをえない。',
    exampleVi:
      'Một khi đã có dự báo bão đổ bộ trực tiếp, chúng tôi buộc phải hủy buổi hòa nhạc ngoài trời.',
    tip: 'Kết nối V-ない bỏ ない + ざるを得ない (đặc biệt: する → せざるを得ない). Diễn tả quyết định bất đắc dĩ do hoàn cảnh khách quan, không dùng cho mong muốn chủ quan.',
  },
];

export function GuestLandingView({
  watermark,
  requireAdminApproval = false,
  isOffline = false,
  theme,
  onToggleTheme,
  onOpenLogin,
  onOpenRegister,
}: GuestLandingViewProps) {
  const [activeCardId, setActiveCardId] = useState<PreviewCardItem['id']>('kanji');
  const [hideAnswer, setHideAnswer] = useState(false);

  const activeCard = PREVIEW_CARDS.find((c) => c.id === activeCardId) ?? PREVIEW_CARDS[0];

  // Single source of truth for account registration flow copy (Hero + Final CTA stay 100% consistent)
  const accountFlow = requireAdminApproval
    ? {
        eyebrow: 'Quy trình tài khoản 3 bước (xét duyệt)',
        summary:
          'Đăng ký email → Xác thực OTP 6 chữ số → Quản trị viên duyệt & gửi mật khẩu đăng nhập qua email.',
        steps: [
          '1. Đăng ký email, họ tên & xác thực OTP 6 chữ số',
          '2. Quản trị viên phê duyệt yêu cầu',
          '3. Nhận mật khẩu qua email & mở khóa toàn bộ kho N2',
        ],
        ctaSubcopy:
          'Gửi yêu cầu đăng ký và xác thực OTP email. Ngay khi quản trị viên phê duyệt, mật khẩu sẽ được gửi tới hộp thư của bạn.',
      }
    : {
        eyebrow: 'Đăng ký miễn phí trong 3 bước',
        summary:
          'Tạo tài khoản bằng email & mật khẩu → Xác thực OTP 6 chữ số → Kích hoạt ngay gói Free để bắt đầu ôn thi N2.',
        steps: [
          '1. Nhập email, họ tên & mật khẩu cá nhân',
          '2. Xác thực mã OTP 6 chữ số gửi tới email',
          '3. Kích hoạt ngay gói Free & vào thẳng Dashboard 0/6.000',
        ],
        ctaSubcopy:
          'Tạo tài khoản miễn phí trong chưa đầy 1 phút, xác thực OTP qua email và bắt đầu luyện thi JLPT N2 ngay lập tức.',
      };

  const scrollToPreview = () => {
    const el = document.getElementById('guest-preview-section');
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  return (
    <div className="relative flex flex-col" data-testid="guest-landing-view">
      <WatermarkLayer
        watermark={watermark}
        scopeLabel="GUEST-PREVIEW"
        config={{ opacity: 0.04 }}
      />

      {/* Main Single-Column Container (max-w-[1200px], spacious 80-112px section gaps) */}
      <div className="max-w-[1200px] w-full mx-auto px-4 sm:px-6 pt-10 sm:pt-16 pb-20 sm:pb-28 space-y-20 sm:space-y-28">
        {/* SECTION 1: HERO (Text Left / Bee Mascot Right) */}
        <section className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-center">
          <div className="lg:col-span-7 space-y-6">
            <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-[12px] bg-paper border-2 border-hairline text-xs font-bold uppercase tracking-[0.053em] text-indigo-jp">
              <Sparkles className="w-4 h-4 shrink-0" />
              <span>{accountFlow.eyebrow}</span>
            </div>

            <h1 className="text-3xl sm:text-5xl font-bold tracking-[-0.02em] leading-[1.16] text-ink">
              Học N2 không còn{' '}
              <span className="text-indigo-jp">học trước quên sau</span>. Luyện đúng trọng tâm để đỗ
              JLPT N2.
            </h1>

            <p className="text-base sm:text-[17px] text-ink-muted leading-relaxed max-w-xl">
              N2 道場 kết hợp Flashcard lặp lại ngắt quãng SM-2 đồng bộ PostgreSQL, đủ 4 dạng bài
              thi thật và công cụ sinh đề từ báo Nhật bằng khóa Gemini BYOK cá nhân.
            </p>

            {/* Primary & Secondary Outlined Sticker CTAs */}
            <div className="flex flex-wrap items-center gap-3 pt-1">
              <button
                type="button"
                data-testid="guest-register-cta"
                onClick={onOpenRegister}
                className="inline-flex items-center justify-center gap-2 px-6 py-3.5 text-sm font-bold uppercase tracking-[0.053em] text-white bg-indigo-jp hover:bg-indigo-jp-hover border-2 border-indigo-jp rounded-[12px] transition-colors cursor-pointer"
              >
                <UserPlus className="w-4 h-4" />
                <span>Đăng ký tài khoản</span>
              </button>

              <button
                type="button"
                data-testid="guest-login-cta"
                onClick={onOpenLogin}
                className="inline-flex items-center justify-center gap-2 px-5 py-3.5 text-sm font-bold uppercase tracking-[0.053em] text-indigo-jp bg-paper hover:bg-subtle border-2 border-hairline hover:border-indigo-jp rounded-[12px] transition-colors cursor-pointer"
              >
                <LogIn className="w-4 h-4" />
                <span>Đăng nhập</span>
              </button>

              <button
                type="button"
                onClick={scrollToPreview}
                className="inline-flex items-center justify-center gap-1.5 px-4 py-3.5 text-sm font-bold text-ink-muted hover:text-indigo-jp bg-transparent border-2 border-hairline hover:border-indigo-jp rounded-[12px] transition-colors cursor-pointer"
              >
                <span>Xem thử</span>
                <ArrowDown className="w-4 h-4" />
              </button>
            </div>

            <p className="text-xs sm:text-sm text-ink-muted leading-relaxed pt-1">
              {accountFlow.summary}
            </p>
          </div>

          {/* Right: Flat Bee Mascot Sticker Card */}
          <div className="lg:col-span-5 flex flex-col items-center">
            <div className="w-full max-w-[380px] rounded-[12px] border-2 border-hairline bg-paper p-6 sm:p-8 flex flex-col items-center gap-6">
              <div className="w-full rounded-[12px] bg-white border-2 border-hairline p-5 flex items-center justify-center">
                <img
                  src="/assets/n2-dojo-logo.png"
                  alt="Linh vật ong N2 道場"
                  className="w-52 h-52 sm:w-60 sm:h-60 object-contain"
                />
              </div>

              <div className="w-full grid grid-cols-3 gap-2.5 text-center">
                <div className="rounded-[12px] border-2 border-hairline bg-subtle px-2 py-2.5">
                  <p className="font-mono text-sm font-bold text-indigo-jp tabular-nums">1.000</p>
                  <p className="text-[11px] font-bold text-ink-muted uppercase tracking-[0.04em]">
                    Kanji
                  </p>
                </div>
                <div className="rounded-[12px] border-2 border-hairline bg-subtle px-2 py-2.5">
                  <p className="font-mono text-sm font-bold text-indigo-jp tabular-nums">6.000</p>
                  <p className="text-[11px] font-bold text-ink-muted uppercase tracking-[0.04em]">
                    Từ vựng
                  </p>
                </div>
                <div className="rounded-[12px] border-2 border-hairline bg-subtle px-2 py-2.5">
                  <p className="font-mono text-sm font-bold text-indigo-jp tabular-nums">200</p>
                  <p className="text-[11px] font-bold text-ink-muted uppercase tracking-[0.04em]">
                    Ngữ pháp
                  </p>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* SECTION 2: KHÓ KHĂN KHI TIẾP CẬN JLPT N2 (3 Flat Sticker Blocks) */}
        <section aria-labelledby="pain-points-heading" className="space-y-8">
          <div className="max-w-2xl space-y-3">
            <p className="text-xs font-bold uppercase tracking-[0.053em] text-ink-muted">
              Thực tế khi tự ôn N2
            </p>
            <h2
              id="pain-points-heading"
              className="text-2xl sm:text-4xl font-bold tracking-[-0.02em] leading-[1.2] text-indigo-jp"
            >
              Vì sao nhiều người học chăm nhưng vẫn kẹt ở ngưỡng N2?
            </h2>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
            {PAIN_POINTS.map((item) => {
              const Icon = item.icon;
              return (
                <article
                  key={item.title}
                  className="rounded-[12px] border-2 border-hairline bg-paper p-6 space-y-4"
                >
                  <div className="w-11 h-11 rounded-[12px] border-2 border-hairline bg-subtle flex items-center justify-center text-indigo-jp">
                    <Icon className="w-5 h-5" />
                  </div>
                  <h3 className="text-lg font-bold text-ink">{item.title}</h3>
                  <p className="text-sm sm:text-[15px] text-ink-muted leading-relaxed">
                    {item.description}
                  </p>
                </article>
              );
            })}
          </div>
        </section>

        {/* SECTION 3: VÌ SAO CHỌN N2 道場 (Alternating Left/Right Editorial Rows) */}
        <section aria-labelledby="why-n2dojo-heading" className="space-y-16 sm:space-y-20">
          {/* Row A: Text Left / Sticker Stack Right */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-center">
            <div className="lg:col-span-6 space-y-4">
              <p className="text-xs font-bold uppercase tracking-[0.053em] text-ink-muted">
                Vì sao chọn N2 道場
              </p>
              <h2
                id="why-n2dojo-heading"
                className="text-2xl sm:text-4xl font-bold tracking-[-0.02em] leading-[1.2] text-indigo-jp"
              >
                Ôn đúng nhịp nhớ, luyện sát đề thi thật mỗi ngày
              </h2>
              <p className="text-base sm:text-[17px] text-ink-muted leading-relaxed">
                Không chỉ lật thẻ thuộc lòng: mọi lần đánh giá Quên, Khó hay Thuộc đều cập nhật
                lịch ôn SM-2 trên PostgreSQL và kết nối trực tiếp với bài tập điền khuyết, dấu sao
                ★ và đọc hiểu báo chí.
              </p>
            </div>

            <div className="lg:col-span-6 space-y-3.5">
              {[
                {
                  icon: Database,
                  title: 'SRS SM-2 đồng bộ PostgreSQL',
                  desc: 'Tự động tính chu kỳ ôn tập tối ưu, lưu tiến độ riêng theo tài khoản và sẵn sàng dự phòng cục bộ.',
                },
                {
                  icon: BookOpen,
                  title: 'Luyện đủ 4 dạng bài chuẩn JLPT N2',
                  desc: 'Chọn nghĩa, điền khuyết ngữ cảnh, sắp xếp câu dấu sao ★ (Mondai 8) và đọc hiểu ngắn (Dokkai).',
                },
                {
                  icon: Newspaper,
                  title: 'Tạo đề thực chiến từ báo Nhật & đề cũ',
                  desc: 'Chuyển hóa bài báo NHK, link bài viết, văn bản hoặc tệp đề thi cũ N2 thành bộ câu hỏi & thẻ SRS.',
                },
              ].map((feat) => {
                const Icon = feat.icon;
                return (
                  <div
                    key={feat.title}
                    className="rounded-[12px] border-2 border-hairline bg-paper p-5 flex items-start gap-4"
                  >
                    <div className="w-10 h-10 rounded-[12px] border-2 border-hairline bg-subtle flex items-center justify-center text-indigo-jp shrink-0">
                      <Icon className="w-5 h-5" />
                    </div>
                    <div className="space-y-1">
                      <h3 className="text-base font-bold text-ink">{feat.title}</h3>
                      <p className="text-sm text-ink-muted leading-relaxed">{feat.desc}</p>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Row B: Static Zero-Baseline Roadmap Left / Text Right */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-center">
            <div className="lg:col-span-6 order-2 lg:order-1 space-y-3.5">
              {N2_ROADMAP_MILESTONES.map((m) => (
                <div
                  key={m.label}
                  className="rounded-[12px] border-2 border-hairline bg-paper p-5 space-y-2.5"
                >
                  <div className="flex items-baseline justify-between gap-3">
                    <span className="text-base font-bold text-ink">{m.label}</span>
                    <span className="font-mono text-lg font-bold text-indigo-jp tabular-nums">
                      {m.ratio}
                    </span>
                  </div>
                  <div className="h-2.5 w-full rounded-full bg-subtle border border-hairline overflow-hidden">
                    <div className="h-full w-0 bg-indigo-jp rounded-full" />
                  </div>
                  <p className="text-xs sm:text-sm text-ink-muted">{m.note}</p>
                </div>
              ))}
            </div>

            <div className="lg:col-span-6 order-1 lg:order-2 space-y-4">
              <p className="text-xs font-bold uppercase tracking-[0.053em] text-ink-muted">
                Lộ trình minh bạch từ vạch xuất phát
              </p>
              <h2 className="text-2xl sm:text-4xl font-bold tracking-[-0.02em] leading-[1.2] text-ink">
                Đích đến rõ ràng:{' '}
                <span className="text-indigo-jp">1.000 Kanji · 6.000 Từ · 200 Ngữ pháp</span>
              </h2>
              <p className="text-base sm:text-[17px] text-ink-muted leading-relaxed">
                Tài khoản mới luôn bắt đầu sạch từ <strong className="text-ink">0/1.000</strong>,{' '}
                <strong className="text-ink">0/6.000</strong> và{' '}
                <strong className="text-ink">0/200</strong> — không dùng tiến độ giả. Hệ thống tự
                tính số thẻ cần học mỗi ngày theo ngày thi JLPT mục tiêu của riêng bạn.
              </p>
              <div className="inline-flex items-center gap-2 rounded-[12px] border-2 border-hairline bg-subtle px-4 py-2.5 text-xs sm:text-sm font-medium text-ink">
                <Layers className="w-4 h-4 text-indigo-jp shrink-0" />
                <span>Kho học liệu chia gói sẵn theo tuần và chủ đề, sẵn sàng mở khóa sau đăng nhập.</span>
              </div>
            </div>
          </div>
        </section>

        {/* SECTION 4: INTERACTIVE PREVIEW TABS FOR 3 SAMPLE CARDS (Max 1 "Demo" badge in header) */}
        <section
          id="guest-preview-section"
          aria-labelledby="interactive-preview-heading"
          className="space-y-6 scroll-mt-24"
        >
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="space-y-2">
              <div className="flex flex-wrap items-center gap-3">
                <h2
                  id="interactive-preview-heading"
                  className="text-2xl sm:text-4xl font-bold tracking-[-0.02em] text-indigo-jp"
                >
                  Trải nghiệm cấu trúc thẻ học N2
                </h2>
                <span className="inline-flex items-center px-3 py-1 rounded-[12px] border-2 border-indigo-jp/40 bg-subtle text-xs font-bold uppercase tracking-[0.053em] text-indigo-jp">
                  Demo
                </span>
              </div>
              <p className="text-sm sm:text-base text-ink-muted">
                Chuyển giữa 3 kỹ năng cốt lõi để xem cách N2 道場 trình bày furigana, ví dụ ngữ cảnh
                và mẹo phân biệt bẫy đề thi.
              </p>
            </div>

            <button
              type="button"
              onClick={() => setHideAnswer((prev) => !prev)}
              className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-bold uppercase tracking-[0.04em] text-indigo-jp bg-paper hover:bg-subtle border-2 border-hairline hover:border-indigo-jp rounded-[12px] transition-colors cursor-pointer"
            >
              {hideAnswer ? <Eye className="w-4 h-4" /> : <EyeOff className="w-4 h-4" />}
              <span>{hideAnswer ? 'Hiện nghĩa & sắc thái' : 'Thử che đáp án'}</span>
            </button>
          </div>

          {/* 3 Interactive Sticker Tabs */}
          <div
            role="tablist"
            aria-label="Chọn thẻ xem trước"
            className="grid grid-cols-1 sm:grid-cols-3 gap-3"
          >
            {PREVIEW_CARDS.map((card) => {
              const selected = card.id === activeCard.id;
              return (
                <button
                  key={card.id}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  onClick={() => {
                    setActiveCardId(card.id);
                    setHideAnswer(false);
                  }}
                  className={`px-4 py-3.5 text-sm font-bold rounded-[12px] border-2 transition-colors cursor-pointer text-left flex items-center justify-between gap-2 ${
                    selected
                      ? 'bg-indigo-jp text-white border-indigo-jp'
                      : 'bg-paper text-ink border-hairline hover:border-indigo-jp'
                  }`}
                >
                  <span className="font-jp">{card.tabLabel}</span>
                  <span
                    className={`text-xs font-mono ${
                      selected ? 'text-white/85' : 'text-ink-muted'
                    }`}
                  >
                    {card.id.toUpperCase()}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Interactive Single Card Showcase (No repeated "Mẫu" badge on card) */}
          <article
            role="tabpanel"
            className="rounded-[12px] border-2 border-hairline bg-paper p-6 sm:p-8 space-y-6"
          >
            <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b-2 border-hairline">
              <span className="text-xs font-bold uppercase tracking-[0.053em] text-indigo-jp">
                {activeCard.skillLabel}
              </span>
              {activeCard.hanViet !== '—' && (
                <span className="font-mono text-sm font-bold text-ink bg-subtle border-2 border-hairline rounded-[12px] px-3 py-1">
                  Hán Việt: {activeCard.hanViet}
                </span>
              )}
            </div>

            {/* High-Contrast Term + Larger Furigana */}
            <div className="space-y-2">
              <p className="font-jp text-xl sm:text-2xl font-semibold text-indigo-jp tracking-wide">
                {activeCard.reading}
              </p>
              <h3 className="font-jp text-4xl sm:text-5xl font-bold text-ink leading-tight">
                {activeCard.term}
              </h3>
            </div>

            {hideAnswer ? (
              <div className="rounded-[12px] border-2 border-dashed border-hairline bg-subtle p-6 text-center space-y-3">
                <p className="text-sm sm:text-base font-medium text-ink-muted">
                  Bạn có nhớ nghĩa tiếng Việt và cách phân biệt của{' '}
                  <strong className="font-jp text-ink">{activeCard.term}</strong> không?
                </p>
                <button
                  type="button"
                  onClick={() => setHideAnswer(false)}
                  className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-bold uppercase tracking-[0.053em] text-white bg-indigo-jp hover:bg-indigo-jp-hover border-2 border-indigo-jp rounded-[12px] cursor-pointer"
                >
                  <Eye className="w-4 h-4" />
                  <span>Lật xem đáp án</span>
                </button>
              </div>
            ) : (
              <div className="space-y-5">
                <p className="text-xl sm:text-2xl font-bold text-ink">{activeCard.meaning}</p>

                {/* Example Sentence */}
                <div className="rounded-[12px] border-2 border-hairline bg-washi p-4 sm:p-5 space-y-2">
                  <p className="text-xs font-bold uppercase tracking-[0.053em] text-ink-muted">
                    Ví dụ ngữ cảnh JLPT N2
                  </p>
                  <p className="font-jp text-base sm:text-lg font-semibold text-ink leading-relaxed">
                    {activeCard.exampleJp}
                  </p>
                  <p className="font-jp text-sm text-indigo-jp leading-relaxed">
                    {activeCard.exampleReading}
                  </p>
                  <p className="text-sm sm:text-base text-ink-muted leading-relaxed">
                    {activeCard.exampleVi}
                  </p>
                </div>

                {/* High-Contrast Nuance / Distinction Tip */}
                <div className="rounded-[12px] border-2 border-indigo-jp/40 bg-subtle p-4 sm:p-5 space-y-1.5">
                  <p className="text-xs font-bold uppercase tracking-[0.053em] text-indigo-jp">
                    Mẹo phân biệt sắc thái phòng thi
                  </p>
                  <p className="text-sm sm:text-base font-medium text-ink leading-relaxed">
                    {activeCard.tip}
                  </p>
                </div>
              </div>
            )}
          </article>
        </section>

        {/* SECTION 5: BYOK AES-256-GCM TRUST BLOCK + UNIFIED FINAL CTA */}
        <section
          aria-labelledby="byok-trust-heading"
          className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch"
        >
          {/* Left: BYOK Security Trust Card */}
          <div className="lg:col-span-7 rounded-[12px] border-2 border-hairline bg-paper p-6 sm:p-8 flex flex-col justify-between gap-6">
            <div className="space-y-4">
              <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-[12px] border-2 border-hairline bg-subtle text-xs font-bold uppercase tracking-[0.053em] text-indigo-jp">
                <KeyRound className="w-4 h-4" />
                <span>Bảo mật BYOK · AES-256-GCM</span>
              </div>

              <h2
                id="byok-trust-heading"
                className="text-2xl sm:text-3xl font-bold tracking-[-0.02em] leading-[1.2] text-ink"
              >
                Khóa Gemini cá nhân được mã hóa an toàn tuyệt đối ở backend
              </h2>

              <p className="text-sm sm:text-base text-ink-muted leading-relaxed">
                Bạn toàn quyền chủ động hạn mức AI bằng khóa API riêng của mình. Hệ thống chỉ dùng
                khóa khi bạn bấm tạo gói bài học hoặc sinh đề từ báo Nhật.
              </p>
            </div>

            <ul className="space-y-2.5 text-sm text-ink">
              <li className="flex items-start gap-2.5">
                <ShieldCheck className="w-4 h-4 text-pine shrink-0 mt-0.5" />
                <span>Mã hóa AES-256-GCM với IV ngẫu nhiên riêng biệt trong PostgreSQL.</span>
              </li>
              <li className="flex items-start gap-2.5">
                <Lock className="w-4 h-4 text-pine shrink-0 mt-0.5" />
                <span>Không bao giờ trả raw API key về trình duyệt hay lộ vào bundle JS.</span>
              </li>
              <li className="flex items-start gap-2.5">
                <CheckCircle2 className="w-4 h-4 text-pine shrink-0 mt-0.5" />
                <span>Có thể cập nhật hoặc xóa khóa bất kỳ lúc nào chỉ với một bấm.</span>
              </li>
            </ul>
          </div>

          {/* Right: Unified Account-Flow Final CTA Card */}
          <div className="lg:col-span-5 rounded-[12px] border-2 border-indigo-jp bg-paper p-6 sm:p-8 flex flex-col justify-between gap-6">
            <div className="space-y-4">
              <h2 className="text-xl sm:text-2xl font-bold tracking-[-0.02em] text-indigo-jp">
                Sẵn sàng chinh phục JLPT N2?
              </h2>
              <p className="text-sm text-ink-muted leading-relaxed">{accountFlow.ctaSubcopy}</p>

              <ol className="space-y-2 pt-1 text-xs sm:text-sm font-medium text-ink">
                {accountFlow.steps.map((step) => (
                  <li
                    key={step}
                    className="rounded-[12px] border-2 border-hairline bg-subtle px-3.5 py-2.5"
                  >
                    {step}
                  </li>
                ))}
              </ol>
            </div>

            <div className="flex flex-col gap-2.5 pt-1">
              <button
                type="button"
                onClick={onOpenRegister}
                className="w-full inline-flex items-center justify-center gap-2 px-5 py-3 text-sm font-bold uppercase tracking-[0.053em] text-white bg-indigo-jp hover:bg-indigo-jp-hover border-2 border-indigo-jp rounded-[12px] transition-colors cursor-pointer"
              >
                <UserPlus className="w-4 h-4" />
                <span>Đăng ký tài khoản</span>
              </button>
              <button
                type="button"
                onClick={onOpenLogin}
                className="w-full inline-flex items-center justify-center gap-2 px-5 py-3 text-sm font-bold uppercase tracking-[0.053em] text-indigo-jp bg-paper hover:bg-subtle border-2 border-hairline hover:border-indigo-jp rounded-[12px] transition-colors cursor-pointer"
              >
                <LogIn className="w-4 h-4" />
                <span>Đăng nhập</span>
              </button>
            </div>
          </div>
        </section>
      </div>

      {/* FULL-BLEED FOOTER BAND (Primary Navy/Indigo Color System) */}
      <footer className="no-print w-full bg-indigo-jp text-white py-12">
        <div className="max-w-[1200px] mx-auto px-4 sm:px-6 space-y-8">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-6 pb-8 border-b border-white/20">
            <div className="flex items-center gap-3.5">
              <img
                src="/assets/n2-dojo-logo.png"
                alt="Logo N2 道場"
                className="w-12 h-12 rounded-[12px] object-contain bg-white p-1 border-2 border-white shrink-0"
              />
              <div>
                <p className="font-jp text-xl font-bold tracking-tight text-white">N2 道場</p>
                <p className="text-xs sm:text-sm text-white/80">
                  Lộ trình ôn thi JLPT N2 · 1.000 Kanji · 6.000 Từ vựng · 200 Ngữ pháp
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[12px] border-2 border-white/30 bg-white/10 text-xs font-bold text-white">
                {isOffline ? (
                  <>
                    <WifiOff className="w-3.5 h-3.5" />
                    <span>Offline · Sẵn sàng cục bộ</span>
                  </>
                ) : (
                  <>
                    <Database className="w-3.5 h-3.5" />
                    <span>Local ready · Đồng bộ PostgreSQL</span>
                  </>
                )}
              </span>

              <button
                type="button"
                data-testid="theme-toggle"
                onClick={onToggleTheme}
                aria-label={
                  theme === 'dark' ? 'Chuyển sang giao diện sáng' : 'Chuyển sang giao diện tối'
                }
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-bold text-white bg-white/10 hover:bg-white/20 border-2 border-white/40 hover:border-white rounded-[12px] transition-colors cursor-pointer"
              >
                {theme === 'dark' ? (
                  <>
                    <Sun className="w-3.5 h-3.5" />
                    <span>Giao diện sáng</span>
                  </>
                ) : (
                  <>
                    <Moon className="w-3.5 h-3.5" />
                    <span>Giao diện tối</span>
                  </>
                )}
              </button>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-white/80">
            <span>Lưu cục bộ · Xuất/nhập JSON & CSV (Moderator/Admin) · BYOK AES-256-GCM</span>
            <span>{accountFlow.eyebrow}</span>
          </div>
        </div>
      </footer>
    </div>
  );
}
