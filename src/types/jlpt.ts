export type SkillType = 'kanji' | 'vocab' | 'grammar' | 'reading';

export type StudySkillType = 'kanji' | 'vocab' | 'grammar';

export type MemoryStatus = 'new' | 'forgot' | 'hard' | 'mastered';

export type ReviewRating = 'forgot' | 'hard' | 'mastered';

export type AppView = 'dashboard' | 'flashcard' | 'quiz' | 'generator' | 'library';

export type QuizMode = 'mixed' | 'meaning' | 'fill_blank' | 'star_order' | 'reading';

export interface SrsRecord {
  status: MemoryStatus;
  intervalDays: number;
  easeFactor: number;
  repetitions: number;
  lapses: number;
  lastReviewedAt?: string;
  nextReviewAt?: string; // YYYY-MM-DD
}

export interface StudyItem {
  id: string;
  skill: StudySkillType;
  topic: string;
  packId: string;
  term: string;
  reading: string;
  hanViet: string;
  meaning: string;
  exampleJp: string;
  exampleReading?: string;
  exampleVi: string;
  distinctionTip: string;
  /** Optional sentence with `（　　）` blank for fill-in-the-blank quizzes */
  blankSentence?: string;
  blankAnswer?: string;
  blankDistractors?: string[];
  createdAt: string;
  source: 'starter' | 'gemini' | 'import' | 'manual';
  srs: SrsRecord;
}

export interface StarOrderQuestion {
  id: string;
  topic: string;
  packId: string;
  promptBefore: string;
  promptAfter: string;
  /** The 4 fragments in their CORRECT sequential order [0, 1, 2, 3] */
  correctSegments: [string, string, string, string];
  /** Zero-based index (0..3) of the slot marked with ★ */
  starIndex: 0 | 1 | 2 | 3;
  fullSentenceJp: string;
  translationVi: string;
  explanation: string;
  grammarPoint: string;
  source: 'starter' | 'gemini' | 'import';
}

export interface ReadingKeyVocab {
  term: string;
  reading: string;
  meaning: string;
}

export interface ReadingPassage {
  id: string;
  topic: string;
  packId: string;
  titleJp: string;
  titleVi: string;
  passageJp: string;
  passageVi: string;
  questionJp: string;
  questionVi: string;
  options: [string, string, string, string];
  correctIndex: 0 | 1 | 2 | 3;
  explanation: string;
  keyVocab: ReadingKeyVocab[];
  completed?: boolean;
  lastCorrect?: boolean;
  createdAt: string;
  source: 'starter' | 'gemini' | 'import';
}

export interface StudyPackMeta {
  id: string;
  name: string;
  skill: SkillType;
  topic: string;
  itemCount: number;
  createdAt: string;
  source: 'starter' | 'gemini' | 'import';
}

export interface DailyReviewLog {
  date: string; // YYYY-MM-DD
  reviewedCount: number;
  masteredCount: number;
  quizCorrect: number;
  quizTotal: number;
}

export type SourceExamInputType = 'search' | 'text' | 'url' | 'file';

export type SourceExamFocus = 'full_n2' | 'reading_heavy' | 'grammar_star' | 'vocab_kanji';

export interface SourceCitation {
  title: string;
  uri: string;
}

export interface GeneratedSourceExam {
  id: string;
  title: string;
  sourceType: SourceExamInputType;
  sourceLabel: string;
  sourceSummaryVi: string;
  focus: SourceExamFocus;
  citations: SourceCitation[];
  itemIds: string[];
  starQuestionIds: string[];
  readingPassageIds: string[];
  createdAt: string;
}

export interface AppState {
  version: number;
  examDate: string; // YYYY-MM-DD
  items: StudyItem[];
  starQuestions: StarOrderQuestion[];
  readingPassages: ReadingPassage[];
  packs: StudyPackMeta[];
  dailyLogs: DailyReviewLog[];
  speechRate: number;
  loadedDeckSources?: string[];
  sourceExams?: GeneratedSourceExam[];
}

export interface N2GoalTargets {
  kanji: number;
  vocab: number;
  grammar: number;
}

export const N2_TARGETS: N2GoalTargets = {
  kanji: 1000,
  vocab: 6000,
  grammar: 200,
};

export const SKILL_LABELS: Record<SkillType, string> = {
  kanji: 'Kanji',
  vocab: 'Từ vựng',
  grammar: 'Ngữ pháp',
  reading: 'Đọc hiểu',
};

export const STATUS_LABELS: Record<MemoryStatus, string> = {
  new: 'Mới',
  forgot: 'Quên',
  hard: 'Khó',
  mastered: 'Đã thuộc',
};

export interface TopicPreset {
  id: string;
  label: string;
  description: string;
}

export const TOPIC_PRESETS: Record<SkillType, TopicPreset[]> = {
  kanji: [
    { id: 'kanji_compounds', label: 'Từ ghép Hán tự 2 chữ (熟語)', description: 'Các từ ghép âm On phổ biến trong phần 文字・語彙 N2' },
    { id: 'kanji_similar', label: 'Hán tự hình dáng dễ nhầm', description: 'Phân biệt bộ thủ và nét dễ viết/đọc nhầm ở trình độ N2' },
    { id: 'kanji_verbs', label: 'Động từ Hán tự âm Kun N2', description: 'Động từ đơn và ghép mang âm Kun hay xuất hiện trong đề thi' },
    { id: 'kanji_economy', label: 'Hán tự Kinh tế & Công sở', description: 'Thuật ngữ doanh nghiệp, thương mại, hợp đồng và hành chính' },
    { id: 'kanji_society', label: 'Hán tự Xã hội & Báo chí', description: 'Hán tự tần suất cao trong tin tức, môi trường và giáo dục' },
  ],
  vocab: [
    { id: 'vocab_adverbs', label: 'Phó từ N2 (副詞)', description: 'Phó từ đi kèm cấu trúc cố định và sắc thái mức độ' },
    { id: 'vocab_onomatopoeia', label: 'Từ láy tượng thanh・tượng hình', description: '擬音語・擬態語 thường xuyên gây mất điểm trong JLPT N2' },
    { id: 'vocab_keigo', label: 'Kính ngữ & Khiêm nhường ngữ (敬語)', description: 'Từ vựng giao tiếp trang trọng trong công ty và email Nhật Bản' },
    { id: 'vocab_compound_verbs', label: 'Động từ ghép N2 (複合動詞)', description: '〜出す, 〜切る, 〜込む, 〜抜く, 〜かける dễ nhầm nghĩa' },
    { id: 'vocab_synonyms', label: 'Từ đồng nghĩa & Cặp từ dễ nhầm', description: 'Các cặp từ dịch tiếng Việt giống nhau nhưng cách dùng khác nhau' },
    { id: 'vocab_katakana', label: 'Từ ngoại lai Katakana N2', description: 'Thuật ngữ công nghệ, kinh doanh và đời sống hiện đại' },
  ],
  grammar: [
    { id: 'grammar_cause', label: 'Nguyên nhân・Kết quả・Lý do', description: '〜からには, 〜上は, 〜あまり, 〜だけに, 〜ことだから' },
    { id: 'grammar_contrast', label: 'Nhượng bộ・Tương phản', description: '〜ものの, 〜つつも, 〜反面, 〜一方で, 〜にもかかわらず' },
    { id: 'grammar_time', label: 'Thời điểm・Trình tự hành động', description: '〜次第, 〜途端に, 〜最中に, 〜うちに, 〜てからでないと' },
    { id: 'grammar_judgement', label: 'Đánh giá・Phán đoán・Quan điểm', description: '〜に違いない, 〜恐れがある, 〜かねない, 〜からすると' },
    { id: 'grammar_emphasis', label: 'Nhấn mạnh・Bắt buộc・Phạm vi', description: '〜ざるを得ない, 〜わけにはいかない, 〜に限らず, 〜のみならず' },
    { id: 'grammar_formal', label: 'Văn viết trang trọng & Tin tức', description: '〜に伴い, 〜をめぐって, 〜にあたって, 〜に際して' },
  ],
  reading: [
    { id: 'reading_news', label: 'Đọc hiểu báo chí & Xã hội', description: 'Bài ngắn phân tích xu hướng xã hội, công nghệ, môi trường' },
    { id: 'reading_business', label: 'Thông báo công sở & Email nội bộ', description: 'Thư mời, thay đổi lịch trình, quy định công ty kiểu Mondai 10' },
    { id: 'reading_essay', label: 'Nghị luận & Quan điểm tác giả', description: 'Xác định ý chính (筆者の考え) và phép ẩn dụ trong văn bản N2' },
    { id: 'reading_psychology', label: 'Tâm lý học & Giao tiếp đời sống', description: 'Các đoạn văn về thói quen, giáo dục và mối quan hệ con người' },
  ],
};
