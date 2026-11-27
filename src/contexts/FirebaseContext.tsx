import React, { createContext, useContext, useEffect, useState } from 'react';
import { onAuthStateChanged, User } from 'firebase/auth';
import { auth, signInWithGoogle, signOutGoogle } from '../firebase';

interface FirebaseContextValue {
  user: User | null;
  isAuthReady: boolean;
  isSigningIn: boolean;
  authError: string | null;
  signIn: () => Promise<User | null>;
  signOut: () => Promise<void>;
  clearError: () => void;
}

const FirebaseContext = createContext<FirebaseContextValue | undefined>(undefined);

function mapAuthError(err: unknown): string {
  const code = (err as { code?: string })?.code || '';
  if (code === 'auth/popup-closed-by-user') {
    return '로그인 창이 닫혔습니다. 다시 시도해 주세요.';
  }
  if (code === 'auth/popup-blocked') {
    return '브라우저에서 팝업이 차단되었습니다. 팝업 허용 후 다시 시도해 주세요.';
  }
  if (code === 'auth/cancelled-popup-request') {
    return '이미 로그인 창이 열려 있습니다.';
  }
  if (code === 'auth/unauthorized-domain') {
    return '현재 도메인에서 Google 로그인이 아직 허용되지 않았습니다.';
  }
  if (code === 'auth/network-request-failed') {
    return '네트워크 연결을 확인한 후 다시 시도해 주세요.';
  }
  return '구글 로그인 중 오류가 발생했습니다. 잠시 후 다시 시도해 주세요.';
}

export const FirebaseProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [isAuthReady, setIsAuthReady] = useState(false);
  const [isSigningIn, setIsSigningIn] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (firebaseUser) => {
      setUser(firebaseUser);
      setIsAuthReady(true);
    });
    return () => unsubscribe();
  }, []);

  const signIn = async (): Promise<User | null> => {
    setAuthError(null);
    setIsSigningIn(true);
    try {
      const signedInUser = await signInWithGoogle();
      return signedInUser;
    } catch (err) {
      console.error('Google Sign-In error:', err);
      setAuthError(mapAuthError(err));
      return null;
    } finally {
      setIsSigningIn(false);
    }
  };

  const signOut = async (): Promise<void> => {
    setAuthError(null);
    setIsSigningIn(true);
    try {
      await signOutGoogle();
    } catch (err) {
      console.error('Google Sign-Out error:', err);
      setAuthError('로그아웃 중 오류가 발생했습니다.');
    } finally {
      setIsSigningIn(false);
    }
  };

  const clearError = () => setAuthError(null);

  return (
    <FirebaseContext.Provider
      value={{
        user,
        isAuthReady,
        isSigningIn,
        authError,
        signIn,
        signOut,
        clearError,
      }}
    >
      {children}
    </FirebaseContext.Provider>
  );
};

export function useFirebase(): FirebaseContextValue {
  const context = useContext(FirebaseContext);
  if (!context) {
    throw new Error('useFirebase must be used within a FirebaseProvider');
  }
  return context;
}
