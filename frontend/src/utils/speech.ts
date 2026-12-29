export interface SpeechSupportInfo {
  supported: boolean;
  hasJapaneseVoice: boolean;
  voiceName?: string;
}

function findBestJapaneseVoice(voices: SpeechSynthesisVoice[]): SpeechSynthesisVoice | undefined {
  const jaVoices = voices.filter((v) => v.lang.toLowerCase().startsWith('ja'));
  if (jaVoices.length === 0) return undefined;

  // Prefer natural Japanese voices (Google / Kyoko / Otoya / Haruka / Nanami)
  const preferred = jaVoices.find((v) =>
    /google|kyoko|nanami|haruka|otoya|natural/i.test(v.name)
  );
  return preferred ?? jaVoices[0];
}

export function getJapaneseSpeechSupport(): SpeechSupportInfo {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
    return { supported: false, hasJapaneseVoice: false };
  }
  const voices = window.speechSynthesis.getVoices();
  const jaVoice = findBestJapaneseVoice(voices);
  return {
    supported: true,
    hasJapaneseVoice: Boolean(jaVoice),
    voiceName: jaVoice?.name,
  };
}

export function speakJapanese(
  text: string,
  rate = 0.95,
  onStart?: () => void,
  onEnd?: () => void
): boolean {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
    onEnd?.();
    return false;
  }

  const cleaned = text
    .replace(/[（(][^）)]*[）)]/g, '')
    .replace(/[〜～]/g, '')
    .replace(/（　　）/g, '、')
    .trim();
  if (!cleaned) {
    onEnd?.();
    return false;
  }

  try {
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(cleaned);
    utterance.lang = 'ja-JP';
    utterance.rate = Math.min(1.5, Math.max(0.6, rate));
    utterance.pitch = 1.0;

    const voices = window.speechSynthesis.getVoices();
    const jaVoice = findBestJapaneseVoice(voices);
    if (jaVoice) {
      utterance.voice = jaVoice;
    }

    utterance.onstart = () => onStart?.();
    utterance.onend = () => onEnd?.();
    utterance.onerror = () => onEnd?.();

    window.speechSynthesis.speak(utterance);
    return true;
  } catch {
    onEnd?.();
    return false;
  }
}

export function stopJapaneseSpeech(): void {
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    window.speechSynthesis.cancel();
  }
}
