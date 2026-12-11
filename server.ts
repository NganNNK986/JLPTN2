import 'dotenv/config';
import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const MODEL_NAME = 'gemini-4-hydrogen';

function createGeminiClient() {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    return null;
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

async function withRetry<T>(fn: () => Promise<T>, maxRetries = 2): Promise<T> {
  let lastError: unknown;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastError = err;
      const status = (err as { status?: number })?.status;
      const retryable = status === 429 || (typeof status === 'number' && status >= 500);
      if (!retryable || attempt === maxRetries) {
        throw err;
      }
      await new Promise((resolve) => setTimeout(resolve, 600 * Math.pow(2, attempt)));
    }
  }
  throw lastError;
}

const STUDY_ITEM_PACK_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    packTitle: {
      type: Type.STRING,
      description: 'Tên gói bài học ngắn gọn bằng tiếng Việt',
    },
    items: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          term: { type: Type.STRING, description: 'Từ gốc / Hán tự / Mẫu ngữ pháp JLPT N2' },
          reading: { type: Type.STRING, description: 'Cách đọc Hiragana đầy đủ' },
          hanViet: { type: Type.STRING, description: 'Âm Hán Việt viết hoa (hoặc "—" nếu thuần Nhật/Katakana)' },
          meaning: { type: Type.STRING, description: 'Nghĩa tiếng Việt chính xác, tự nhiên' },
          exampleJp: { type: Type.STRING, description: 'Câu ví dụ tiếng Nhật tự nhiên chuẩn JLPT N2' },
          exampleReading: { type: Type.STRING, description: 'Cách đọc Hiragana của câu ví dụ' },
          exampleVi: { type: Type.STRING, description: 'Bản dịch tiếng Việt sát nghĩa của câu ví dụ' },
          distinctionTip: { type: Type.STRING, description: 'Mẹo phân biệt với từ/ngữ pháp dễ nhầm trong đề thi N2' },
          blankSentence: { type: Type.STRING, description: 'Câu điền từ có chứa đúng một chỗ trống （　　）' },
          blankAnswer: { type: Type.STRING, description: 'Từ/cụm chính xác điền vào chỗ trống' },
          blankDistractors: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
            description: '3 phương án nhiễu cùng loại từ ở trình độ N2',
          },
        },
        required: [
          'term',
          'reading',
          'hanViet',
          'meaning',
          'exampleJp',
          'exampleVi',
          'distinctionTip',
          'blankSentence',
          'blankAnswer',
          'blankDistractors',
        ],
      },
    },
    starQuestions: {
      type: Type.ARRAY,
      description: '2 câu bài tập sắp xếp câu dấu sao ★ (JLPT Mondai 8) liên quan tới chủ đề',
      items: {
        type: Type.OBJECT,
        properties: {
          promptBefore: { type: Type.STRING },
          promptAfter: { type: Type.STRING },
          correctSegments: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
            description: 'Đúng 4 mảnh câu theo thứ tự ĐÚNG từ trái sang phải',
          },
          starIndex: { type: Type.INTEGER, description: 'Vị trí dấu sao ★ từ 0 đến 3' },
          fullSentenceJp: { type: Type.STRING },
          translationVi: { type: Type.STRING },
          explanation: { type: Type.STRING },
          grammarPoint: { type: Type.STRING },
        },
        required: [
          'promptBefore',
          'promptAfter',
          'correctSegments',
          'starIndex',
          'fullSentenceJp',
          'translationVi',
          'explanation',
          'grammarPoint',
        ],
      },
    },
  },
  required: ['packTitle', 'items'],
};

const READING_PACK_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    packTitle: { type: Type.STRING },
    passages: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          titleJp: { type: Type.STRING },
          titleVi: { type: Type.STRING },
          passageJp: { type: Type.STRING, description: 'Đoạn văn tiếng Nhật chuẩn JLPT N2 dài 160-240 ký tự' },
          passageVi: { type: Type.STRING, description: 'Bản dịch tiếng Việt chuẩn xác' },
          questionJp: { type: Type.STRING },
          questionVi: { type: Type.STRING },
          options: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
            description: 'Đúng 4 đáp án tiếng Nhật chuẩn phong cách đề thi N2',
          },
          correctIndex: { type: Type.INTEGER, description: 'Chỉ số đáp án đúng (0, 1, 2, hoặc 3)' },
          explanation: {
            type: Type.STRING,
            description: 'Giải thích chi tiết bằng tiếng Việt vì sao đáp án đúng và vì sao các phương án nhiễu sai',
          },
          keyVocab: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                term: { type: Type.STRING },
                reading: { type: Type.STRING },
                meaning: { type: Type.STRING },
              },
              required: ['term', 'reading', 'meaning'],
            },
          },
        },
        required: [
          'titleJp',
          'titleVi',
          'passageJp',
          'passageVi',
          'questionJp',
          'questionVi',
          'options',
          'correctIndex',
          'explanation',
          'keyVocab',
        ],
      },
    },
  },
  required: ['packTitle', 'passages'],
};

const SKILL_PROMPT_LABELS: Record<string, string> = {
  kanji: 'Kanji (Hán tự & Từ ghép Hán tự N2)',
  vocab: 'Từ vựng JLPT N2 (語彙)',
  grammar: 'Ngữ pháp JLPT N2 (文法)',
  reading: 'Đọc hiểu đoạn văn ngắn JLPT N2 (読解 - 短文)',
};

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '2mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      hasGeminiKey: Boolean(process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY !== 'MY_GEMINI_API_KEY'),
    });
  });

  app.post('/api/generate-pack', async (req, res) => {
    const body = req.body as {
      skill?: string;
      topic?: string;
      count?: number;
      focusNote?: string;
      excludeTerms?: string[];
    };

    const skill = body.skill;
    const topic = (body.topic ?? '').trim();
    const focusNote = (body.focusNote ?? '').trim();
    const excludeTerms = Array.isArray(body.excludeTerms) ? body.excludeTerms.slice(0, 60) : [];

    if (!skill || !['kanji', 'vocab', 'grammar', 'reading'].includes(skill)) {
      res.status(400).json({ error: 'Kỹ năng không hợp lệ. Vui lòng chọn Kanji, Từ vựng, Ngữ pháp hoặc Đọc hiểu.' });
      return;
    }

    if (!topic) {
      res.status(400).json({ error: 'Vui lòng chọn hoặc nhập chủ đề bài học trước khi tạo.' });
      return;
    }

    const ai = createGeminiClient();
    if (!ai) {
      res.status(503).json({
        error:
          'Chưa tìm thấy khóa GEMINI_API_KEY trong môi trường máy chủ. Vui lòng cấu hình trong mục Settings > Secrets của AI Studio.',
      });
      return;
    }

    const isReading = skill === 'reading';
    const targetCount = isReading
      ? Math.min(5, Math.max(2, Number(body.count) || 3))
      : Math.min(30, Math.max(10, Number(body.count) || 20));

    const excludeInstruction =
      excludeTerms.length > 0
        ? `\nTránh lặp lại các mục đã có sau đây: ${excludeTerms.join(', ')}.`
        : '';

    const focusInstruction = focusNote ? `\nYêu cầu trọng tâm bổ sung: ${focusNote}` : '';

    try {
      if (isReading) {
        const prompt = `Hãy đóng vai chuyên gia luyện thi JLPT N2 (giảng viên tiếng Nhật chuẩn bản xứ cho học viên Việt Nam).
Tạo đúng ${targetCount} bài đọc hiểu ngắn chuẩn đề thi thật JLPT N2 (Mondai 10 - 短文理解) thuộc chủ đề: "${topic}".${focusInstruction}${excludeInstruction}

Yêu cầu chất lượng nghiêm ngặt:
- Mỗi đoạn văn dài 170–240 ký tự tiếng Nhật tự nhiên, dùng từ vựng và ngữ pháp đúng chuẩn N2.
- 4 phương án trả lời tiếng Nhật có tính phân loại cao như đề thi thật (có bẫy suy diễn quá mức hoặc sai đối tượng).
- Phần giải thích bằng tiếng Việt chỉ rõ căn cứ trong đoạn văn cho đáp án đúng và lý do loại 3 phương án nhiễu.
- Kèm 4 từ vựng N2 quan trọng rút ra từ mỗi bài đọc.`;

        const response = await withRetry(() =>
          ai.models.generateContent({
            model: MODEL_NAME,
            contents: prompt,
            config: {
              systemInstruction:
                'Bạn là chuyên gia biên soạn đề thi JLPT N2 cho người Việt. Luôn trả về JSON hợp lệ theo schema được chỉ định, không thêm văn bản ngoài JSON.',
              responseMimeType: 'application/json',
              responseSchema: READING_PACK_SCHEMA,
              thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
            },
          })
        );

        const rawText = (response.text ?? '').trim();
        const data = JSON.parse(rawText);
        res.json({
          skill: 'reading',
          packTitle: data.packTitle || `Đọc hiểu N2: ${topic}`,
          passages: Array.isArray(data.passages) ? data.passages : [],
        });
        return;
      }

      const prompt = `Hãy đóng vai chuyên gia luyện thi JLPT N2 (giảng viên tiếng Nhật cho học viên Việt Nam).
Tạo đúng ${targetCount} mục kiến thức chuẩn JLPT N2 cho kỹ năng: ${SKILL_PROMPT_LABELS[skill]}, chủ đề: "${topic}".${focusInstruction}${excludeInstruction}

Yêu cầu chất lượng nghiêm ngặt:
- Tất cả ${targetCount} mục phải là kiến thức thực tế, tần suất cao trong kỳ thi JLPT N2 (không lặp mục, không đưa từ N5/N4 quá sơ cấp).
- Mỗi mục PHẢI có đầy đủ:
  1. term: Từ gốc / từ ghép Hán tự / mẫu ngữ pháp chuẩn N2.
  2. reading: Cách đọc Hiragana chính xác 100%.
  3. hanViet: Âm Hán Việt chuẩn viết IN HOA (nếu là từ thuần Nhật/Katakana không có Hán tự thì ghi "—").
  4. meaning: Nghĩa tiếng Việt rõ ràng, chính xác.
  5. exampleJp + exampleReading + exampleVi: Câu ví dụ thực tế chuẩn ngữ cảnh N2 kèm bản dịch tiếng Việt tự nhiên.
  6. distinctionTip: Mẹo phân biệt sắc thái hoặc cách kết hợp với từ/mẫu dễ nhầm trong phòng thi N2.
  7. blankSentence, blankAnswer, blankDistractors (đúng 3 phương án nhiễu N2 cùng từ loại) để dùng ngay cho bài tập điền chỗ trống.
- Kèm thêm 2 câu bài tập sắp xếp câu dấu sao ★ (starQuestions) liên quan đến chủ đề này với đúng 4 mảnh câu (correctSegments) theo thứ tự đúng.`;

      const response = await withRetry(() =>
        ai.models.generateContent({
          model: MODEL_NAME,
          contents: prompt,
          config: {
            systemInstruction:
              'Bạn là chuyên gia đào tạo tiếng Nhật JLPT N2 hàng đầu cho học viên Việt Nam. Luôn trả về JSON chính xác, giàu giá trị học thuật và tuân thủ chặt schema.',
            responseMimeType: 'application/json',
            responseSchema: STUDY_ITEM_PACK_SCHEMA,
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          },
        })
      );

      const rawText = (response.text ?? '').trim();
      const data = JSON.parse(rawText);
      res.json({
        skill,
        packTitle: data.packTitle || `${SKILL_PROMPT_LABELS[skill]} — ${topic}`,
        items: Array.isArray(data.items) ? data.items : [],
        starQuestions: Array.isArray(data.starQuestions) ? data.starQuestions : [],
      });
    } catch (err) {
      console.error('[Gemini /api/generate-pack error]', err);
      const status = (err as { status?: number })?.status;
      if (status === 403 || status === 400) {
        res.status(status).json({
          error:
            'Khóa API Gemini không hợp lệ hoặc bị từ chối quyền truy cập. Vui lòng kiểm tra khóa trong mục Settings > Secrets.',
        });
        return;
      }
      if (status === 429) {
        res.status(429).json({
          error:
            'Hệ thống Gemini đang vượt hạn mức gọi tạm thời (429). Vui lòng thử lại sau ít phút hoặc chọn khóa API có hạn mức cao hơn trong Settings > Secrets.',
        });
        return;
      }
      res.status(500).json({
        error:
          err instanceof Error
            ? `Không thể sinh gói bài học từ Gemini: ${err.message}`
            : 'Đã xảy ra lỗi không xác định khi gọi Gemini API.',
      });
    }
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('/{*splat}', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`N2 Dojo server running at http://localhost:${PORT}`);
  });
}

startServer();
