'use client';

import React, { createContext, useContext, useEffect, useState } from 'react';

interface SeniorModeContextValue {
  readonly seniorMode: boolean;
  readonly toggleSeniorMode: () => void;
  readonly audioEnabled: boolean;
  readonly toggleAudioEnabled: () => void;
}

const SeniorModeContext = createContext<SeniorModeContextValue>({
  seniorMode: false,
  toggleSeniorMode: () => {},
  audioEnabled: true,
  toggleAudioEnabled: () => {},
});

export function SeniorModeProvider({ children }: { children: React.ReactNode }) {
  const [seniorMode, setSeniorMode] = useState(false);
  const [audioEnabled, setAudioEnabled] = useState(true);

  useEffect(() => {
    const saved = document.cookie
      .split('; ')
      .find((c) => c.startsWith('fogshield_senior_mode='))
      ?.split('=')[1];
    if (saved === '1') {
      setSeniorMode(true);
      document.documentElement.dataset.seniorMode = 'true';
    }
  }, []);

  const toggleSeniorMode = () => {
    setSeniorMode((prev) => {
      const next = !prev;
      document.documentElement.dataset.seniorMode = next ? 'true' : 'false';
      document.cookie = `fogshield_senior_mode=${next ? '1' : '0'}; path=/; max-age=31536000; SameSite=Lax`;
      return next;
    });
  };

  const toggleAudioEnabled = () => {
    setAudioEnabled((prev) => !prev);
  };

  return (
    <SeniorModeContext.Provider
      value={{ seniorMode, toggleSeniorMode, audioEnabled, toggleAudioEnabled }}
    >
      {children}
    </SeniorModeContext.Provider>
  );
}

export function useSeniorMode(): SeniorModeContextValue {
  return useContext(SeniorModeContext);
}
