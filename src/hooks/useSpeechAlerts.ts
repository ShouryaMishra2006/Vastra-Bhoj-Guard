'use client';

import { useCallback, useState } from 'react';
import { useSeniorMode } from './useSeniorMode';

interface SpeechRecognitionAlternativeLike {
  readonly transcript: string;
}

interface SpeechRecognitionResultLike {
  readonly 0: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike {
  readonly results: { readonly 0: SpeechRecognitionResultLike };
}

interface SpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start: () => void;
}

export function useSpeechAlerts() {
  const { seniorMode, audioEnabled } = useSeniorMode();
  const [listening, setListening] = useState(false);
  const [lastSpokenAlert, setLastSpokenAlert] = useState<string | null>(null);

  const speakAlert = useCallback(
    (message: string, urgent = false) => {
      setLastSpokenAlert(message);
      if (!audioEnabled || typeof window === 'undefined' || !('speechSynthesis' in window)) {
        return;
      }
      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(
        urgent ? `Safety Alert. ${message}` : message,
      );
      utterance.lang = 'en-IN';
      utterance.rate = seniorMode ? 0.88 : 0.98;
      utterance.pitch = urgent ? 1.08 : 1.0;
      window.speechSynthesis.speak(utterance);
    },
    [audioEnabled, seniorMode],
  );

  const startVoiceInput = useCallback((onTranscript: (text: string) => void) => {
    if (typeof window === 'undefined') {
      return false;
    }
    const win = window as unknown as {
      SpeechRecognition?: new () => SpeechRecognitionLike;
      webkitSpeechRecognition?: new () => SpeechRecognitionLike;
    };
    const Recognition = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!Recognition) {
      return false;
    }
    const rec = new Recognition();
    rec.lang = 'en-IN';
    rec.interimResults = false;
    rec.maxAlternatives = 1;
    setListening(true);
    rec.onresult = (event) => {
      const transcript = event.results[0]?.[0]?.transcript ?? '';
      if (transcript) {
        onTranscript(transcript);
      }
    };
    rec.onerror = () => setListening(false);
    rec.onend = () => setListening(false);
    rec.start();
    return true;
  }, []);

  return {
    speakAlert,
    startVoiceInput,
    listening,
    lastSpokenAlert,
  };
}
