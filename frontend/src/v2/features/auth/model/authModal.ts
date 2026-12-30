import { createContext, useContext } from 'react';
import type { AuthModalContextValue } from '../types';

export const AuthModalContext = createContext<AuthModalContextValue | null>(
  null,
);

export function useAuthModal(): AuthModalContextValue {
  const ctx = useContext(AuthModalContext);
  if (!ctx)
    throw new Error('useAuthModal must be used within AuthModalProvider');
  return ctx;
}
