import { useCallback } from 'react';
import { LanguageCode } from '../types';
import { useTranslation } from '../contexts/LanguageContext';
import { useAuth } from '../contexts/AuthContext';

export function useLanguageAwareAuth() {
  const { setLanguage } = useTranslation();
  const { syncLanguagePreference } = useAuth();

  const changeLanguage = useCallback(
    (lang: LanguageCode) => {
      setLanguage(lang);
      syncLanguagePreference(lang);
    },
    [setLanguage, syncLanguagePreference]
  );

  return { changeLanguage };
}
