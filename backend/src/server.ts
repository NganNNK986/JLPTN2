import 'dotenv/config';
import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import {
  ALLOWED_SOURCE_FILE_MIMES,
  MAX_SOURCE_FILE_BYTES,
  sanitizeCitations,
  validatePublicArticleUrl,
} from './utils/sourceValidation';
import { createAdminRouter, createAuthRouter } from './auth/routes';
import { getClientIp, getUserAgent, writeAuditLog } from './auth/audit';
import { createAuthMiddleware } from './auth/middleware';
import { createByokRouter } from './byok/routes';
import { getByokMasterKey, resolveUserGeminiApiKey } from './byok/service';
import { createContentRouter } from './content/routes';
import { createDecksRouter } from './decks/routes';
import { createDefaultMailer, type Mailer } from './mail/mailer';
import {
  type DbQueryable,
  getPool,
  pingDatabase,
  sanitizeErrorMessage,
} from './db/pool';
import { createProgressRouter } from './progress/routes';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const MODEL_NAME = 'gemini-4-hydrogen';

export interface GeminiClientLike {
  models: {
    generateContent: (params: Record<string, unknown>) => Promise<{
      text?: string;
      candidates?: Array<{
        groundingMetadata?: {
          groundingChunks?: Array<{ web?: { uri?: string; title?: string } }>;
        };
      }>;
    }>;
  };
}

function createDefaultGeminiClient(apiKey: string): GeminiClientLike {
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  }) as unknown as GeminiClientLike;
}

async function resolveUserGeminiClient(
  req: express.Request,
  res: express.Response,
  db: DbQueryable | null,
  geminiClientFactory: (apiKey: string) => GeminiClientLike,
  auditContext: Record<string, unknown>
): Promise<GeminiClientLike | null> {
  if (!db) {
    res.status(503).json({ error: 'Cơ sở dữ liệu tạm thời không khả dụng.' });
    return null;
  }

  const resolved = await resolveUserGeminiApiKey(db, req.user!.id, getByokMasterKey());
  if (!resolved.ok) {
    if (resolved.code === 'BYOK_NOT_CONFIGURED') {
      await writeAuditLog(db, {
        actorUserId: req.user!.id,
        targetUserId: req.user!.id,
        action: 'gemini.generate',
        outcome: 'failure',
        ipAddress: getClientIp(req),
        userAgent: getUserAgent(req),
        metadata: { ...auditContext, reason: 'byok_not_configured' },
      });
      res.status(412).json({
        error:
          'Bạn chưa cấu hình khóa Gemini BYOK cá nhân. Vui lòng nhập API key trong mục Cài đặt BYOK trước khi sử dụng tính năng AI.',
        code: 'BYOK_KEY_REQUIRED',
      });
      return null;
    }

    if (resolved.code === 'BYOK_ENCRYPTION_UNAVAILABLE') {
      res.status(503).json({
        error: 'Máy chủ chưa cấu hình BYOK_ENCRYPTION_KEY hợp lệ.',
        code: 'BYOK_ENCRYPTION_UNAVAILABLE',
      });
      return null;
    }

    await writeAuditLog(db, {
      actorUserId: req.user!.id,
      targetUserId: req.user!.id,
      action: 'gemini.generate',
      outcome: 'failure',
      ipAddress: getClientIp(req),
      userAgent: getUserAgent(req),
      metadata: { ...auditContext, reason: 'byok_decrypt_failed' },
    });
    res.status(422).json({
      error:
        'Không thể giải mã khóa Gemini BYOK hiện tại. Vui lòng cập nhật lại API key của bạn.',
      code: 'BYOK_DECRYPT_FAILED',
    });
    return null;
  }

  return geminiClientFactory(resolved.apiKey);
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

const SOURCE_EXAM_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    examTitle: {
      type: Type.STRING,
      description: 'Tên đề luyện tập JLPT N2 ngắn gọn, rõ nguồn bài báo hoặc đề thi cũ bằng tiếng Việt',
    },
    sourceSummaryVi: {
      type: Type.STRING,
      description: 'Tóm tắt ngắn 1–2 câu bằng tiếng Việt về nội dung bài báo hoặc dạng bài đề thi cũ được dùng để sinh đề',
    },
    items: {
      type: Type.ARRAY,
      description: 'Các câu hỏi từ vựng, Kanji, ngữ pháp điền khuyết trích trực tiếp từ tài liệu nguồn',
      items: {
        type: Type.OBJECT,
        properties: {
          skill: { type: Type.STRING, description: 'Một trong 3 giá trị chính xác: kanji, vocab, grammar' },
          term: { type: Type.STRING },
          reading: { type: Type.STRING },
          hanViet: { type: Type.STRING },
          meaning: { type: Type.STRING },
          exampleJp: { type: Type.STRING },
          exampleReading: { type: Type.STRING },
          exampleVi: { type: Type.STRING },
          distinctionTip: { type: Type.STRING },
          blankSentence: { type: Type.STRING, description: 'Câu điền khuyết có đúng một chỗ trống （　　） lấy ngữ cảnh từ bài báo/đề cũ' },
          blankAnswer: { type: Type.STRING },
          blankDistractors: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
            description: 'Đúng 3 phương án nhiễu cùng từ loại ở trình độ N2',
          },
        },
        required: [
          'skill',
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
      description: 'Câu hỏi sắp xếp dấu sao ★ (JLPT Mondai 8) dựng từ câu và cấu trúc ngữ pháp của bài báo/đề cũ',
      items: {
        type: Type.OBJECT,
        properties: {
          promptBefore: { type: Type.STRING },
          promptAfter: { type: Type.STRING },
          correctSegments: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
            description: 'Đúng 4 mảnh câu theo thứ tự đúng',
          },
          starIndex: { type: Type.INTEGER, description: 'Chỉ số ô dấu sao ★ từ 0 đến 3' },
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
    passages: {
      type: Type.ARRAY,
      description: 'Bài đọc hiểu (Dokkai) biên tập chuẩn JLPT N2 từ nội dung bài báo hoặc đề thi cũ',
      items: {
        type: Type.OBJECT,
        properties: {
          titleJp: { type: Type.STRING },
          titleVi: { type: Type.STRING },
          passageJp: { type: Type.STRING, description: 'Đoạn văn tiếng Nhật chuẩn N2 dài 170–280 ký tự biên tập từ nguồn' },
          passageVi: { type: Type.STRING },
          questionJp: { type: Type.STRING },
          questionVi: { type: Type.STRING },
          options: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
            description: 'Đúng 4 phương án tiếng Nhật theo phong cách đề thi thật N2',
          },
          correctIndex: { type: Type.INTEGER, description: 'Chỉ số đáp án đúng từ 0 đến 3' },
          explanation: { type: Type.STRING },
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
  required: ['examTitle', 'sourceSummaryVi', 'items', 'starQuestions', 'passages'],
};

const SKILL_PROMPT_LABELS: Record<string, string> = {
  kanji: 'Kanji (Hán tự & Từ ghép Hán tự N2)',
  vocab: 'Từ vựng JLPT N2 (語彙)',
  grammar: 'Ngữ pháp JLPT N2 (文法)',
  reading: 'Đọc hiểu đoạn văn ngắn JLPT N2 (読解 - 短文)',
};

const SOURCE_FOCUS_CONFIG: Record<
  string,
  { label: string; itemCount: number; starCount: number; passageCount: number; instruction: string }
> = {
  full_n2: {
    label: 'Đề tổng hợp N2 (Đọc hiểu + Điền khuyết + Dấu sao ★)',
    itemCount: 5,
    starCount: 2,
    passageCount: 1,
    instruction:
      'Phân bổ cân bằng giữa từ vựng/Kanji/ngữ pháp điền khuyết (5 câu), sắp xếp dấu sao ★ Mondai 8 (2 câu), và đọc hiểu chuẩn N2 (1 đoạn văn).',
  },
  reading_heavy: {
    label: 'Trọng tâm Đọc hiểu báo chí & Nghị luận (Dokkai)',
    itemCount: 4,
    starCount: 1,
    passageCount: 2,
    instruction:
      'Ưu tiên biên soạn 2 bài đọc hiểu ngắn/trung văn sắc sảo bám sát nội dung bài báo/đề cũ, kèm 4 câu từ vựng bối cảnh và 1 câu dấu sao ★.',
  },
  grammar_star: {
    label: 'Trọng tâm Ngữ pháp & Sắp xếp dấu sao ★ (Mondai 7–8)',
    itemCount: 5,
    starCount: 3,
    passageCount: 1,
    instruction:
      'Ưu tiên khai thác mẫu ngữ pháp N2 khó trong bài báo/đề cũ: tạo 5 câu điền khuyết ngữ pháp (skill="grammar"), 3 câu sắp xếp dấu sao ★ (Mondai 8) và 1 bài đọc hiểu.',
  },
  vocab_kanji: {
    label: 'Trọng tâm Từ vựng, Kanji & Cách dùng từ (Mondai 1–6)',
    itemCount: 7,
    starCount: 1,
    passageCount: 1,
    instruction:
      'Ưu tiên khai thác từ ghép Hán tự (skill="kanji") và từ vựng/phó từ N2 (skill="vocab") xuất hiện trong nguồn: tạo 7 câu hỏi điền khuyết kèm bẫy đồng nghĩa, 1 câu dấu sao ★ và 1 bài đọc hiểu.',
  },
};

function extractGroundingCitations(response: {
  candidates?: Array<{
    groundingMetadata?: {
      groundingChunks?: Array<{ web?: { uri?: string; title?: string } }>;
    };
  }>;
}) {
  const chunks = response.candidates?.[0]?.groundingMetadata?.groundingChunks ?? [];
  const raw = chunks
    .map((c) => (c?.web?.uri ? { title: c.web.title || '', uri: c.web.uri } : null))
    .filter(Boolean);
  return sanitizeCitations(raw);
}

async function handleGeneratePack(
  req: express.Request,
  res: express.Response,
  db: DbQueryable | null,
  geminiClientFactory: (apiKey: string) => GeminiClientLike
): Promise<void> {
    const body = (req.body ?? {}) as {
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

    const ai = await resolveUserGeminiClient(req, res, db, geminiClientFactory, {
      mode: 'pack',
      skill,
    });
    if (!ai) {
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
        await writeAuditLog(db, {
          actorUserId: req.user!.id,
          targetUserId: req.user!.id,
          action: 'gemini.generate',
          outcome: 'success',
          ipAddress: getClientIp(req),
          userAgent: getUserAgent(req),
          metadata: { mode: 'pack', skill: 'reading', count: targetCount },
        });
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
      await writeAuditLog(db, {
        actorUserId: req.user!.id,
        targetUserId: req.user!.id,
        action: 'gemini.generate',
        outcome: 'success',
        ipAddress: getClientIp(req),
        userAgent: getUserAgent(req),
        metadata: { mode: 'pack', skill, count: targetCount },
      });
      res.json({
        skill,
        packTitle: data.packTitle || `${SKILL_PROMPT_LABELS[skill]} — ${topic}`,
        items: Array.isArray(data.items) ? data.items : [],
        starQuestions: Array.isArray(data.starQuestions) ? data.starQuestions : [],
      });
    } catch (err) {
      console.error('[Gemini /api/gemini/generate pack error]', sanitizeErrorMessage(err));
      const status = (err as { status?: number })?.status;
      await writeAuditLog(db, {
        actorUserId: req.user!.id,
        targetUserId: req.user!.id,
        action: 'gemini.generate',
        outcome: 'failure',
        ipAddress: getClientIp(req),
        userAgent: getUserAgent(req),
        metadata: { mode: 'pack', skill, status: status ?? 500 },
      });
      if (status === 403 || status === 400) {
        res.status(status).json({
          error:
            'Khóa API Gemini BYOK của bạn không hợp lệ hoặc bị từ chối quyền truy cập. Vui lòng kiểm tra lại khóa trong phần Cài đặt BYOK.',
        });
        return;
      }
      if (status === 429) {
        res.status(429).json({
          error:
            'Khóa API Gemini của bạn đang vượt hạn mức gọi tạm thời (429). Vui lòng thử lại sau ít phút.',
        });
        return;
      }
      res.status(500).json({
        error:
          err instanceof Error
            ? `Không thể sinh gói bài học từ Gemini: ${sanitizeErrorMessage(err)}`
            : 'Đã xảy ra lỗi không xác định khi gọi Gemini API.',
      });
    }
}

async function handleGenerateExamFromSource(
  req: express.Request,
  res: express.Response,
  db: DbQueryable | null,
  geminiClientFactory: (apiKey: string) => GeminiClientLike
): Promise<void> {
    const body = (req.body ?? {}) as {
      sourceType?: string;
      focus?: string;
      sourceLabel?: string;
      query?: string;
      rawText?: string;
      sourceUrl?: string;
      fileDataBase64?: string;
      fileMimeType?: string;
      fileName?: string;
      focusNote?: string;
    };

    const sourceType = body.sourceType;
    if (!sourceType || !['search', 'text', 'url', 'file'].includes(sourceType)) {
      res.status(400).json({
        error: 'Nguồn tài liệu không hợp lệ. Vui lòng chọn Tìm báo/Đề cũ, Dán văn bản, Link bài báo hoặc Tải tệp.',
      });
      return;
    }

    const focusKey =
      body.focus && SOURCE_FOCUS_CONFIG[body.focus] ? body.focus : 'full_n2';
    const focusCfg = SOURCE_FOCUS_CONFIG[focusKey];
    const focusNote = (body.focusNote ?? '').trim().slice(0, 400);

    const ai = await resolveUserGeminiClient(req, res, db, geminiClientFactory, {
      mode: 'source_exam',
      sourceType,
      focus: focusKey,
    });
    if (!ai) {
      return;
    }

    const buildExamSynthesisPrompt = (sourceContext: string, sourceHeading: string) => `Hãy đóng vai chuyên gia khảo thí JLPT N2 biên soạn đề luyện tập thực chiến cho học viên Việt Nam.
Dựa trực tiếp vào tài liệu nguồn dưới đây (${sourceHeading}), hãy chuyển hóa thành một bộ đề luyện tập JLPT N2 hoàn chỉnh theo đúng cấu trúc:
- ${focusCfg.instruction}
- Số lượng mục tiêu: đúng ${focusCfg.itemCount} mục từ vựng/Kanji/ngữ pháp có câu điền khuyết (items), đúng ${focusCfg.starCount} câu sắp xếp dấu sao ★ Mondai 8 (starQuestions), và đúng ${focusCfg.passageCount} bài đọc hiểu chuẩn N2 (passages).${focusNote ? `\n- Ghi chú trọng tâm bổ sung từ người học: ${focusNote}` : ''}

Yêu cầu chất lượng khảo thí nghiêm ngặt:
1. Bám sát chủ đề, từ vựng, ngữ pháp và lập luận của bài báo hoặc đề thi cũ nguồn; KHÔNG chép nguyên văn vi phạm bản quyền mà biên tập tự nhiên chuẩn văn phong đề thi JLPT N2.
2. Mọi item trong "items" phải có skill ∈ {"kanji", "vocab", "grammar"}, reading Hiragana chính xác, hanViet viết hoa (hoặc "—"), blankSentence có đúng 1 chỗ trống （　　）, blankAnswer chuẩn xác và đúng 3 blankDistractors N2 dễ gây nhiễu.
3. Mọi câu trong "starQuestions" phải có đúng 4 mảnh trong correctSegments (ghép lại thành fullSentenceJp hợp lệ ngữ pháp), starIndex ∈ {0,1,2,3}, kèm dịch tiếng Việt và giải thích cấu trúc.
4. Mọi bài trong "passages" phải dài 170–280 ký tự tiếng Nhật tự nhiên, có đúng 4 đáp án phân loại tốt như đề thật Mondai 10–11, giải thích rõ căn cứ và 4 từ vựng trọng điểm (keyVocab).

=== TÀI LIỆU NGUỒN ===
${sourceContext}`;

    try {
      let citations: Array<{ title: string; uri: string }> = [];
      let synthesisContents:
        | string
        | { parts: Array<{ text?: string; inlineData?: { mimeType: string; data: string } }> };

      if (sourceType === 'search') {
        const query = (body.query ?? '').trim().slice(0, 300);
        if (!query) {
          res.status(400).json({ error: 'Vui lòng chọn chủ đề gợi ý hoặc nhập từ khóa bài báo / đề thi cũ cần tìm.' });
          return;
        }

        const groundingResp = await withRetry(() =>
          ai.models.generateContent({
            model: MODEL_NAME,
            contents: `Hãy tìm kiếm thông tin thực tế bằng Google Search về chủ đề báo chí Nhật Bản hoặc đề thi cũ JLPT N2 sau: "${query}".
Tổng hợp lại một bản tư liệu tiếng Nhật dài khoảng 450–650 ký tự gồm:
1) Tóm tắt nội dung thực tế từ các bài báo/đề thi tìm được bằng tiếng Nhật tự nhiên ở trình độ N2;
2) 6–8 từ vựng, từ ghép Kanji và cấu trúc ngữ pháp N2 tiêu biểu xuất hiện trong chủ đề đó.
Viết rõ ràng, chính xác, bám sát nguồn web thực tế.`,
            config: {
              tools: [{ googleSearch: {} }],
              thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
            },
          })
        );

        citations = extractGroundingCitations(groundingResp);
        const groundedText = (groundingResp.text ?? '').trim();
        if (!groundedText) {
          res.status(502).json({
            error: 'Không tìm được nội dung phù hợp từ nguồn tìm kiếm. Vui lòng thử từ khóa khác.',
          });
          return;
        }
        synthesisContents = buildExamSynthesisPrompt(
          groundedText,
          `Tổng hợp từ tìm kiếm thực tế: "${query}"`
        );
      } else if (sourceType === 'url') {
        const urlCheck = validatePublicArticleUrl(body.sourceUrl ?? '');
        if (!urlCheck.ok || !urlCheck.normalizedUrl) {
          res.status(400).json({ error: urlCheck.error || 'Đường link bài báo không hợp lệ.' });
          return;
        }

        const safeUrl = urlCheck.normalizedUrl;
        const urlResp = await withRetry(() =>
          ai.models.generateContent({
            model: MODEL_NAME,
            contents: `Hãy đọc và phân tích nội dung bài báo / tài liệu tiếng Nhật tại đường link sau: ${safeUrl}
Trích xuất phần nội dung chính bằng tiếng Nhật (khoảng 450–700 ký tự), các lập luận trọng tâm, và liệt kê các từ vựng, Hán tự, mẫu ngữ pháp trình độ JLPT N2 tiêu biểu trong bài.`,
            config: {
              tools: [{ urlContext: {} }],
              thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
            },
          })
        );

        const extractedCitations = extractGroundingCitations(urlResp);
        citations = sanitizeCitations([
          ...extractedCitations,
          { title: (body.sourceLabel ?? '').trim() || new URL(safeUrl).hostname, uri: safeUrl },
        ]);

        const urlText = (urlResp.text ?? '').trim();
        if (!urlText) {
          res.status(422).json({
            error:
              'Không thể đọc được nội dung từ đường link này (trang có thể chặn truy cập hoặc yêu cầu đăng nhập). Hãy thử sao chép văn bản bài báo rồi dán vào mục "Dán văn bản".',
          });
          return;
        }
        synthesisContents = buildExamSynthesisPrompt(urlText, `Bài báo từ URL: ${safeUrl}`);
      } else if (sourceType === 'text') {
        const rawText = (body.rawText ?? '').trim();
        if (rawText.length < 30) {
          res.status(400).json({
            error: 'Nội dung bài báo hoặc đề thi cũ quá ngắn (cần tối thiểu 30 ký tự để sinh đề chất lượng).',
          });
          return;
        }
        if (rawText.length > 25_000) {
          res.status(400).json({
            error: 'Văn bản vượt quá giới hạn 25.000 ký tự. Vui lòng rút gọn còn 1–3 đoạn trọng tâm.',
          });
          return;
        }
        synthesisContents = buildExamSynthesisPrompt(
          rawText,
          (body.sourceLabel ?? '').trim() || 'Văn bản bài báo / đề thi cũ do người học cung cấp'
        );
      } else {
        // sourceType === 'file'
        const mimeType = (body.fileMimeType ?? '').trim();
        const fileDataBase64 = (body.fileDataBase64 ?? '').trim();
        const fileName = (body.fileName ?? 'tai-lieu-n2').trim().slice(0, 140);

        if (!(ALLOWED_SOURCE_FILE_MIMES as readonly string[]).includes(mimeType)) {
          res.status(400).json({
            error: 'Định dạng tệp chưa hỗ trợ. Chỉ chấp nhận TXT, MD, PDF, PNG, JPG hoặc WEBP.',
          });
          return;
        }
        if (!fileDataBase64) {
          res.status(400).json({ error: 'Vui lòng chọn tệp đề thi cũ hoặc ảnh chụp bài báo trước khi sinh đề.' });
          return;
        }

        const byteLen = Buffer.byteLength(fileDataBase64, 'base64');
        if (byteLen <= 0 || byteLen > MAX_SOURCE_FILE_BYTES) {
          res.status(400).json({
            error: 'Kích thước tệp không hợp lệ hoặc vượt quá 4 MB.',
          });
          return;
        }

        if (mimeType === 'text/plain' || mimeType === 'text/markdown') {
          const decodedText = Buffer.from(fileDataBase64, 'base64').toString('utf-8').trim().slice(0, 25_000);
          if (decodedText.length < 20) {
            res.status(400).json({ error: 'Nội dung tệp văn bản quá ngắn để tạo đề luyện tập.' });
            return;
          }
          synthesisContents = buildExamSynthesisPrompt(decodedText, `Tệp văn bản: ${fileName}`);
        } else {
          synthesisContents = {
            parts: [
              {
                inlineData: {
                  mimeType,
                  data: fileDataBase64,
                },
              },
              {
                text: buildExamSynthesisPrompt(
                  `Đọc kỹ nội dung tiếng Nhật trong tệp đính kèm (${fileName}) — có thể là ảnh chụp trang báo Nhật, đề thi cũ JLPT N2 hoặc tệp PDF — rồi biên soạn trọn bộ đề luyện tập tương ứng.`,
                  `Tệp đính kèm: ${fileName}`
                ),
              },
            ],
          };
        }
      }

      const finalResponse = await withRetry(() =>
        ai.models.generateContent({
          model: MODEL_NAME,
          contents: synthesisContents,
          config: {
            systemInstruction:
              'Bạn là chuyên gia khảo thí JLPT N2 cho học viên Việt Nam. Luôn trả về JSON chính xác 100% theo responseSchema, không thêm văn bản ngoài JSON.',
            responseMimeType: 'application/json',
            responseSchema: SOURCE_EXAM_SCHEMA,
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          },
        })
      );

      const rawJson = (finalResponse.text ?? '').trim();
      const parsed = JSON.parse(rawJson) as Record<string, unknown>;

      await writeAuditLog(db, {
        actorUserId: req.user!.id,
        targetUserId: req.user!.id,
        action: 'gemini.generate',
        outcome: 'success',
        ipAddress: getClientIp(req),
        userAgent: getUserAgent(req),
        metadata: { mode: 'source_exam', sourceType, focus: focusKey },
      });

      res.json({
        examTitle: parsed.examTitle || `Đề luyện tập N2 — ${focusCfg.label}`,
        sourceSummaryVi: parsed.sourceSummaryVi || '',
        items: Array.isArray(parsed.items) ? parsed.items : [],
        starQuestions: Array.isArray(parsed.starQuestions) ? parsed.starQuestions : [],
        passages: Array.isArray(parsed.passages) ? parsed.passages : [],
        citations,
      });
    } catch (err) {
      console.error('[Gemini /api/gemini/generate source_exam error]', sanitizeErrorMessage(err));
      const status = (err as { status?: number })?.status;
      await writeAuditLog(db, {
        actorUserId: req.user!.id,
        targetUserId: req.user!.id,
        action: 'gemini.generate',
        outcome: 'failure',
        ipAddress: getClientIp(req),
        userAgent: getUserAgent(req),
        metadata: { mode: 'source_exam', sourceType, focus: focusKey, status: status ?? 500 },
      });
      if (status === 403 || status === 400) {
        res.status(status).json({
          error:
            'Khóa API Gemini BYOK của bạn không hợp lệ hoặc bị từ chối quyền truy cập. Vui lòng kiểm tra lại khóa trong phần Cài đặt BYOK.',
        });
        return;
      }
      if (status === 429) {
        res.status(429).json({
          error:
            'Khóa API Gemini của bạn đang vượt hạn mức gọi tạm thời (429). Vui lòng thử lại sau ít phút.',
        });
        return;
      }
      res.status(500).json({
        error:
          err instanceof Error
            ? `Không thể sinh đề luyện tập từ nguồn tài liệu: ${sanitizeErrorMessage(err)}`
            : 'Đã xảy ra lỗi không xác định khi phân tích tài liệu.',
      });
    }
}

export function createApp(options?: {
  getDb?: () => DbQueryable | null;
  geminiClientFactory?: (apiKey: string) => GeminiClientLike;
  decksAssetsDir?: string;
  mailer?: Mailer;
}): express.Express {
  const getDb = options?.getDb ?? (() => getPool());
  const geminiClientFactory = options?.geminiClientFactory ?? createDefaultGeminiClient;
  const mailer = options?.mailer ?? createDefaultMailer();
  const { requireAuth, requireRole } = createAuthMiddleware(getDb);
  const app = express();
  const allowedOrigins = (process.env.CORS_ORIGIN ?? 'http://localhost:5173')
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);

  app.use((req, res, next) => {
    const origin = req.headers.origin;
    if (origin && (allowedOrigins.includes('*') || allowedOrigins.includes(origin))) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Credentials', 'true');
      res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,PATCH,DELETE,OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type,Authorization');
    }
    if (req.method === 'OPTIONS') {
      res.sendStatus(204);
      return;
    }
    next();
  });

  app.use(express.json({ limit: '8mb' }));

  app.get('/api/health', async (_req, res) => {
    const hasByokEncryptionKey = Boolean(getByokMasterKey());
    try {
      const dbHealth = await pingDatabase(getDb());
      if (dbHealth.ok) {
        res.status(200).json({
          ok: true,
          db: 'up',
          latencyMs: dbHealth.latencyMs,
          hasByokEncryptionKey,
        });
        return;
      }
      res.status(503).json({
        ok: false,
        db: 'down',
        error: 'Database unavailable',
        hasByokEncryptionKey,
      });
    } catch {
      res.status(503).json({
        ok: false,
        db: 'down',
        error: 'Database unavailable',
        hasByokEncryptionKey,
      });
    }
  });

  app.use('/api/auth', createAuthRouter(getDb, { mailer }));
  app.use('/api/admin', requireAuth, requireRole('admin'), createAdminRouter(getDb, { mailer }));
  app.use('/api/byok', requireAuth, createByokRouter(getDb));
  app.use('/api/content', requireAuth, createContentRouter(getDb, requireRole));
  app.use('/api/decks', requireAuth, createDecksRouter({ assetsDir: options?.decksAssetsDir }));
  app.use('/api/progress', requireAuth, createProgressRouter(getDb));

  app.use('/api/gemini', requireAuth);
  app.post('/api/gemini/generate', async (req, res) => {
    try {
      const body = (req.body ?? {}) as { mode?: unknown; skill?: unknown; sourceType?: unknown };
      const mode =
        body.mode === 'pack' || body.mode === 'source_exam'
          ? body.mode
          : typeof body.sourceType === 'string' && body.sourceType
            ? 'source_exam'
            : typeof body.skill === 'string' && body.skill
              ? 'pack'
              : null;

      if (mode === 'pack') {
        await handleGeneratePack(req, res, getDb(), geminiClientFactory);
        return;
      }
      if (mode === 'source_exam') {
        await handleGenerateExamFromSource(req, res, getDb(), geminiClientFactory);
        return;
      }

      res.status(400).json({
        error: 'Chế độ generate không hợp lệ (cần mode="pack" hoặc mode="source_exam").',
      });
    } catch (err) {
      console.error('[Gemini /api/gemini/generate Error]', sanitizeErrorMessage(err));
      res.status(500).json({ error: 'Đã xảy ra lỗi không xác định khi gọi Gemini proxy.' });
    }
  });

  app.post('/api/gemini/generate-pack', async (req, res) => {
    try {
      await handleGeneratePack(req, res, getDb(), geminiClientFactory);
    } catch (err) {
      console.error('[Gemini /api/gemini/generate-pack Error]', sanitizeErrorMessage(err));
      res.status(500).json({ error: 'Đã xảy ra lỗi không xác định khi gọi Gemini proxy.' });
    }
  });

  app.post('/api/gemini/generate-exam-from-source', async (req, res) => {
    try {
      await handleGenerateExamFromSource(req, res, getDb(), geminiClientFactory);
    } catch (err) {
      console.error('[Gemini /api/gemini/generate-exam-from-source Error]', sanitizeErrorMessage(err));
      res.status(500).json({ error: 'Đã xảy ra lỗi không xác định khi gọi Gemini proxy.' });
    }
  });

  // Guard legacy Gemini endpoints with per-user BYOK as well
  app.post('/api/generate-pack', requireAuth, async (req, res) => {
    try {
      await handleGeneratePack(req, res, getDb(), geminiClientFactory);
    } catch (err) {
      console.error('[Gemini /api/generate-pack Error]', sanitizeErrorMessage(err));
      res.status(500).json({ error: 'Đã xảy ra lỗi không xác định khi gọi Gemini proxy.' });
    }
  });

  app.post('/api/generate-exam-from-source', requireAuth, async (req, res) => {
    try {
      await handleGenerateExamFromSource(req, res, getDb(), geminiClientFactory);
    } catch (err) {
      console.error('[Gemini /api/generate-exam-from-source Error]', sanitizeErrorMessage(err));
      res.status(500).json({ error: 'Đã xảy ra lỗi không xác định khi gọi Gemini proxy.' });
    }
  });

  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  return app;
}

async function startServer() {
  const app = createApp();

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`N2 Dojo API server running at http://localhost:${PORT}`);
  });
}

const isMain =
  Boolean(process.argv[1]) &&
  path.resolve(process.argv[1]).toLowerCase() === path.resolve(__filename).toLowerCase();

if (isMain) {
  void startServer();
}
