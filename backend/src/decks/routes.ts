import express from 'express';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { sanitizeErrorMessage } from '../db/pool';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DEFAULT_ASSETS_DIR = process.env.DECKS_ASSETS_DIR
  ? path.resolve(process.env.DECKS_ASSETS_DIR)
  : path.resolve(__dirname, '../../data/decks');

export interface AllowedDeckDescriptor {
  id: string;
  name: string;
  filename: string;
  assetUrl: string;
}

const ALLOWED_DECKS: readonly AllowedDeckDescriptor[] = [
  {
    id: 'n2-deck-sorted',
    name: 'JLPT N2 Kanji & Skill Deck (Sorted)',
    filename: 'jlpt-n2-deck-sorted_c35ade56.json',
    assetUrl: '/assets/aistudio/jlpt-n2-deck-sorted_c35ade56.json',
  },
  {
    id: 'n2-backup-2026-12-11',
    name: 'JLPT N2 Full Backup Deck (2026-12-11)',
    filename: 'jlpt-n2-backup-2026-12-11_ae5e73e1.json',
    assetUrl: '/assets/aistudio/jlpt-n2-backup-2026-12-11_ae5e73e1.json',
  },
];

const DECK_LOOKUP = new Map<string, AllowedDeckDescriptor>();
for (const deck of ALLOWED_DECKS) {
  DECK_LOOKUP.set(deck.id, deck);
  DECK_LOOKUP.set(deck.filename, deck);
}

function resolveSafeDeckPath(assetsDir: string, filename: string): string | null {
  const baseDir = path.resolve(assetsDir);
  const candidate = path.resolve(baseDir, path.basename(filename));
  const rel = path.relative(baseDir, candidate);
  if (rel.startsWith('..') || path.isAbsolute(rel)) {
    return null;
  }
  return candidate;
}

export function createDecksRouter(options?: { assetsDir?: string }): express.Router {
  const router = express.Router();
  const assetsDir = options?.assetsDir ? path.resolve(options.assetsDir) : DEFAULT_ASSETS_DIR;

  router.get('/', async (_req, res) => {
    try {
      const decks = await Promise.all(
        ALLOWED_DECKS.map(async (deck) => {
          const filePath = resolveSafeDeckPath(assetsDir, deck.filename);
          if (!filePath) {
            return null;
          }
          try {
            const stat = await fs.stat(filePath);
            if (!stat.isFile()) {
              return null;
            }
            return {
              id: deck.id,
              name: deck.name,
              filename: deck.filename,
              assetUrl: deck.assetUrl,
              sizeBytes: stat.size,
              updatedAt: stat.mtime.toISOString(),
            };
          } catch {
            return null;
          }
        })
      );

      res.status(200).json({
        decks: decks.filter((d): d is NonNullable<typeof d> => d !== null),
      });
    } catch (err) {
      console.error('[Decks GET /api/decks Error]', sanitizeErrorMessage(err));
      res.status(500).json({ error: 'Không thể đọc danh sách bộ đề.' });
    }
  });

  router.get('/:id', async (req, res) => {
    try {
      const rawId = (req.params.id ?? '').trim();
      const deck = DECK_LOOKUP.get(rawId);
      if (!deck) {
        res.status(404).json({ error: 'Không tìm thấy bộ đề yêu cầu.' });
        return;
      }

      const filePath = resolveSafeDeckPath(assetsDir, deck.filename);
      if (!filePath) {
        res.status(404).json({ error: 'Không tìm thấy bộ đề yêu cầu.' });
        return;
      }

      const content = await fs.readFile(filePath, 'utf-8');
      res.status(200);
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.send(content);
    } catch (err) {
      const code = (err as { code?: string })?.code;
      if (code === 'ENOENT') {
        res.status(404).json({ error: 'Không tìm thấy tệp bộ đề trên máy chủ.' });
        return;
      }
      console.error('[Decks GET /api/decks/:id Error]', sanitizeErrorMessage(err));
      res.status(500).json({ error: 'Không thể đọc dữ liệu bộ đề.' });
    }
  });

  return router;
}
