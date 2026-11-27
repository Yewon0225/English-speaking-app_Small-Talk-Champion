import React from 'react';
import { X, LogOut, CloudCheck, ShieldCheck, Loader2 } from 'lucide-react';
import { User } from 'firebase/auth';
import { TotoAvatar } from './TotoAvatar';

interface AuthModalProps {
  isOpen: boolean;
  onClose: () => void;
  user: User | null;
  authLoading: boolean;
  isSigningIn: boolean;
  authError: string | null;
  onSignIn: () => Promise<void>;
  onSignOut: () => Promise<void>;
}

export const AuthModal: React.FC<AuthModalProps> = ({
  isOpen,
  onClose,
  user,
  authLoading,
  isSigningIn,
  authError,
  onSignIn,
  onSignOut,
}) => {
  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/45 backdrop-blur-[2px] flex items-center justify-center p-4 animate-in fade-in duration-200"
      onClick={onClose}
    >
      <div
        className="bg-white rounded-3xl p-6 max-w-xs w-full shadow-2xl border border-amber-200/80 text-center space-y-4 relative animate-in zoom-in-95 duration-200"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          onClick={onClose}
          className="absolute top-3.5 right-3.5 w-8 h-8 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-500 flex items-center justify-center transition-colors cursor-pointer"
          aria-label="Close"
        >
          <X className="w-4 h-4" />
        </button>

        {authLoading ? (
          <div className="py-8 flex flex-col items-center gap-3">
            <Loader2 className="w-7 h-7 text-amber-500 animate-spin" />
            <p className="text-xs font-semibold text-slate-500">계정 정보를 확인하고 있어요...</p>
          </div>
        ) : user ? (
          <>
            <div className="flex flex-col items-center space-y-2.5 pt-1">
              {user.photoURL ? (
                <img
                  src={user.photoURL}
                  alt={user.displayName || 'Google Profile'}
                  referrerPolicy="no-referrer"
                  className="w-16 h-16 rounded-full border-2 border-amber-300 shadow-sm object-cover"
                />
              ) : (
                <div className="w-16 h-16 mx-auto">
                  <TotoAvatar size="lg" />
                </div>
              )}

              <div>
                <h3 className="text-base font-extrabold text-slate-900 tracking-tight">
                  {user.displayName || 'Small Talk Learner'}
                </h3>
                <p className="text-xs font-medium text-slate-500 mt-0.5 break-all">
                  {user.email}
                </p>
              </div>
            </div>

            <div className="bg-emerald-50/80 border border-emerald-200/80 rounded-2xl p-3 text-left flex items-start gap-2.5">
              <CloudCheck className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
              <div className="text-xs text-emerald-900 leading-relaxed">
                <span className="font-extrabold block">Google 계정 연동 완료</span>
                <span className="text-[11px] text-emerald-700 font-medium">
                  학습 진도, 별, XP 및 저장한 문장이 클라우드에 자동 동기화됩니다.
                </span>
              </div>
            </div>

            {authError && (
              <div className="bg-rose-50 border border-rose-200 rounded-xl p-2.5 text-xs text-rose-700 font-semibold">
                {authError}
              </div>
            )}

            <div className="space-y-2 pt-1">
              <button
                type="button"
                onClick={onSignOut}
                disabled={isSigningIn}
                className="w-full py-2.5 px-4 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-xs font-bold flex items-center justify-center gap-1.5 transition-all active:scale-95 cursor-pointer disabled:opacity-60"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>로그아웃</span>
              </button>

              <button
                type="button"
                onClick={onClose}
                className="w-full py-2.5 px-4 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold transition-all active:scale-95 cursor-pointer"
              >
                닫기
              </button>
            </div>
          </>
        ) : (
          <>
            <div className="w-16 h-16 mx-auto">
              <TotoAvatar size="lg" iconBadge="👑" />
            </div>

            <div>
              <h3 className="text-lg font-extrabold text-slate-900 tracking-tight">
                Google 로그인
              </h3>
              <p className="text-xs text-slate-500 font-medium mt-1 leading-relaxed">
                구글 계정으로 로그인하고 학습 기록을 안전하게 저장하세요!
              </p>
            </div>

            <div className="bg-amber-50/70 border border-amber-200/70 rounded-2xl p-3 text-left space-y-1.5 text-xs text-slate-700">
              <div className="flex items-center gap-1.5 font-bold text-amber-900">
                <ShieldCheck className="w-4 h-4 text-amber-600 shrink-0" />
                <span>로그인 시 제공되는 기능</span>
              </div>
              <p className="text-[11px] leading-relaxed text-slate-600">
                • 획득한 <strong>Stars & Total XP</strong> 클라우드 자동 저장
              </p>
              <p className="text-[11px] leading-relaxed text-slate-600">
                • Review 탭의 <strong>저장한 문장</strong> 기기 간 동기화
              </p>
            </div>

            {authError && (
              <div className="bg-rose-50 border border-rose-200 rounded-xl p-2.5 text-xs text-rose-700 font-semibold">
                {authError}
              </div>
            )}

            <div className="space-y-2 pt-1">
              <button
                type="button"
                onClick={onSignIn}
                disabled={isSigningIn}
                className="w-full py-3 px-4 rounded-xl bg-white hover:bg-slate-50 text-slate-800 border border-slate-300 shadow-xs text-xs font-extrabold flex items-center justify-center gap-2.5 transition-all active:scale-95 cursor-pointer disabled:opacity-60"
              >
                {isSigningIn ? (
                  <Loader2 className="w-4 h-4 animate-spin text-amber-600" />
                ) : (
                  <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                    <path
                      fill="#4285F4"
                      d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
                    />
                    <path
                      fill="#34A853"
                      d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
                    />
                    <path
                      fill="#FBBC05"
                      d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
                    />
                    <path
                      fill="#EA4335"
                      d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
                    />
                  </svg>
                )}
                <span>{isSigningIn ? '로그인 중...' : 'Google 계정으로 로그인'}</span>
              </button>

              <button
                type="button"
                onClick={onClose}
                className="w-full py-2 px-4 rounded-xl text-slate-400 hover:text-slate-600 text-xs font-bold transition-colors cursor-pointer"
              >
                나중에 하기
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
};
