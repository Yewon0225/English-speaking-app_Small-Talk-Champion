import React, { useState, useEffect, useRef } from 'react';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import { Header } from './components/Header';
import { BottomNav } from './components/BottomNav';
import { LearnScreen } from './components/LearnScreen';
import { PracticeScreen } from './components/PracticeScreen';
import { ResultScreen } from './components/ResultScreen';
import { ReviewScreen } from './components/ReviewScreen';
import { ProgressScreen } from './components/ProgressScreen';
import { AuthModal } from './components/AuthModal';
import { PHRASAL_VERBS } from './data/phrasalVerbs';
import { PhrasalVerbItem, TabType, SavedSentence, UserProgress } from './types';
import { useFirebase } from './contexts/FirebaseContext';
import {
  BLUEPRINT_LIMITS,
  db,
  handleFirestoreError,
  OperationType,
  sanitizeId,
  sanitizeString,
} from './firebase';

const FRESH_PROGRESS: UserProgress = {
  activeVerbId: 1,
  completedVerbIds: [],
  verbStars: {},
  xp: 0,
  streakDays: 0,
  pronunciationScores: {},
};

function computeNextActiveVerbId(completedVerbIds: number[]): number {
  const firstUncompleted = PHRASAL_VERBS.find((v) => !completedVerbIds.includes(v.id));
  return firstUncompleted ? firstUncompleted.id : PHRASAL_VERBS[PHRASAL_VERBS.length - 1].id;
}

function sanitizeNumberMap(
  record: Record<number, number> | undefined,
  maxVal: number
): Record<string, number> {
  const result: Record<string, number> = {};
  if (!record || typeof record !== 'object') return result;
  Object.entries(record)
    .slice(0, BLUEPRINT_LIMITS.MAP_KEYS_MAX)
    .forEach(([k, v]) => {
      if (typeof v === 'number' && Number.isFinite(v)) {
        result[String(k)] = Math.min(maxVal, Math.max(0, Math.floor(v)));
      }
    });
  return result;
}

function buildUserProfilePayload(
  displayName: string | null,
  photoURL: string | null,
  progress: UserProgress
) {
  return {
    displayName: sanitizeString(displayName || 'Small Talk Learner', BLUEPRINT_LIMITS.DISPLAY_NAME_MAX),
    photoURL: sanitizeString(photoURL || '', BLUEPRINT_LIMITS.PHOTO_URL_MAX),
    activeVerbId: Math.min(100, Math.max(1, Math.floor(progress.activeVerbId || 1))),
    completedVerbIds: Array.from(
      new Set(
        (progress.completedVerbIds || []).filter(
          (id): id is number => Number.isInteger(id) && id >= 1 && id <= 100
        )
      )
    ).slice(0, BLUEPRINT_LIMITS.COMPLETED_VERBS_MAX),
    verbStars: sanitizeNumberMap(progress.verbStars, 3),
    xp: Math.min(10000000, Math.max(0, Math.floor(progress.xp || 0))),
    streakDays: Math.min(10000, Math.max(0, Math.floor(progress.streakDays || 0))),
    pronunciationScores: sanitizeNumberMap(progress.pronunciationScores, 100),
    updatedAt: serverTimestamp(),
  };
}

export default function App() {
  const { user, isAuthReady, isSigningIn, authError, signIn, signOut, clearError } = useFirebase();

  const [currentTab, setCurrentTab] = useState<TabType>('learn');
  const [activeVerbId, setActiveVerbId] = useState<number>(1);
  const [isResultView, setIsResultView] = useState<boolean>(false);
  const [soundEnabled, setSoundEnabled] = useState<boolean>(true);
  const [isAuthModalOpen, setIsAuthModalOpen] = useState<boolean>(false);

  // Track whether the signed-in user's parent profile doc is ready in Firestore
  const cloudReadyRef = useRef<boolean>(false);
  const cloudInitPromiseRef = useRef<Promise<void> | null>(null);
  const hasSyncedInitialVerbRef = useRef<boolean>(false);

  // Always start fresh from the beginning when not logged in
  const [progress, setProgress] = useState<UserProgress>(FRESH_PROGRESS);
  const [savedSentences, setSavedSentences] = useState<SavedSentence[]>([]);

  // Keep latest in-session progress/savedSentences in refs for first-time login migration
  const progressRef = useRef<UserProgress>(progress);
  const savedSentencesRef = useRef<SavedSentence[]>(savedSentences);
  useEffect(() => {
    progressRef.current = progress;
  }, [progress]);
  useEffect(() => {
    savedSentencesRef.current = savedSentences;
  }, [savedSentences]);

  // Clear legacy localStorage keys once so unauthenticated sessions always start clean
  useEffect(() => {
    try {
      localStorage.removeItem('stc_progress');
      localStorage.removeItem('stc_saved_sentences');
    } catch (_) {}
  }, []);

  // Last completed session stats for Result screen
  const [lastSessionStats, setLastSessionStats] = useState<{
    accuracyPct: number;
    xpEarned: number;
  }>({
    accuracyPct: 98,
    xpEarned: 50,
  });

  // Cloud Sync: Reset to fresh progress when logged out, or load & sync learner's Firestore progress when logged in
  useEffect(() => {
    if (!isAuthReady) return;

    if (!user) {
      cloudReadyRef.current = false;
      cloudInitPromiseRef.current = null;
      hasSyncedInitialVerbRef.current = false;
      setProgress(FRESH_PROGRESS);
      setSavedSentences([]);
      setActiveVerbId(1);
      setIsResultView(false);
      return;
    }

    let isCancelled = false;
    let unsubProfile: (() => void) | null = null;
    let unsubSentences: (() => void) | null = null;
    hasSyncedInitialVerbRef.current = false;

    const userDocPath = `users/${user.uid}`;
    const userDocRef = doc(db, 'users', user.uid);
    const sentencesColPath = `users/${user.uid}/savedSentences`;
    const sentencesQuery = query(
      collection(db, 'users', user.uid, 'savedSentences'),
      where('uid', '==', user.uid)
    );

    const initAndSubscribe = async () => {
      try {
        const snap = await getDoc(userDocRef);
        if (isCancelled) return;

        if (!snap.exists()) {
          // First-time sign-in: bootstrap user profile in Firestore (starts at 0 or migrates current session progress)
          const initialProgress = progressRef.current;
          const basePayload = buildUserProfilePayload(
            user.displayName,
            user.photoURL,
            initialProgress
          );
          try {
            await setDoc(userDocRef, {
              uid: user.uid,
              ...basePayload,
              createdAt: serverTimestamp(),
            });
          } catch (createErr) {
            handleFirestoreError(createErr, OperationType.CREATE, userDocPath);
          }

          // Migrate any sentences saved during the current session before signing in
          const localSaved = savedSentencesRef.current;
          for (const item of localSaved) {
            const safeId = sanitizeId(item.id);
            const sentPath = `${sentencesColPath}/${safeId}`;
            try {
              await setDoc(doc(db, 'users', user.uid, 'savedSentences', safeId), {
                uid: user.uid,
                verbId: Math.min(100, Math.max(1, Math.floor(item.verbId || 1))),
                verb: sanitizeString(item.verb, BLUEPRINT_LIMITS.VERB_MAX) || 'verb',
                type:
                  item.type === 'dialogue' || item.type === 'example' || item.type === 'challenge'
                    ? item.type
                    : 'example',
                english: sanitizeString(item.english, BLUEPRINT_LIMITS.ENGLISH_MAX) || '-',
                korean: sanitizeString(item.korean, BLUEPRINT_LIMITS.KOREAN_MAX) || '-',
                savedAt: Math.max(0, Math.floor(item.savedAt || Date.now())),
                createdAt: serverTimestamp(),
              });
            } catch (sentErr) {
              handleFirestoreError(sentErr, OperationType.CREATE, sentPath);
            }
          }
        }

        if (isCancelled) return;
        cloudReadyRef.current = true;

        // Subscribe to real-time profile updates for this learner
        unsubProfile = onSnapshot(
          userDocRef,
          (docSnap) => {
            if (!docSnap.exists()) return;
            const data = docSnap.data();
            const loadedCompleted = Array.isArray(data.completedVerbIds)
              ? data.completedVerbIds.filter((id: unknown): id is number => typeof id === 'number')
              : [];
            const rawActiveVerbId =
              typeof data.activeVerbId === 'number'
                ? data.activeVerbId
                : computeNextActiveVerbId(loadedCompleted);
            const loadedActiveVerbId = Math.min(
              PHRASAL_VERBS.length,
              Math.max(1, Math.floor(rawActiveVerbId))
            );

            setProgress({
              activeVerbId: loadedActiveVerbId,
              completedVerbIds: loadedCompleted,
              verbStars: data.verbStars && typeof data.verbStars === 'object' ? data.verbStars : {},
              xp: typeof data.xp === 'number' ? data.xp : 0,
              streakDays: typeof data.streakDays === 'number' ? data.streakDays : 0,
              pronunciationScores:
                data.pronunciationScores && typeof data.pronunciationScores === 'object'
                  ? data.pronunciationScores
                  : {},
            });

            // Sync the practice screen's active unit to this learner's saved progress on login
            if (!hasSyncedInitialVerbRef.current) {
              hasSyncedInitialVerbRef.current = true;
              setActiveVerbId(loadedActiveVerbId);
            }
          },
          (error) => {
            handleFirestoreError(error, OperationType.GET, userDocPath);
          }
        );

        // Subscribe to real-time saved sentences subcollection (sorted client-side to avoid composite index requirement)
        unsubSentences = onSnapshot(
          sentencesQuery,
          (querySnap) => {
            const loaded: SavedSentence[] = querySnap.docs
              .map((d) => {
                const data = d.data();
                return {
                  id: d.id,
                  verbId: typeof data.verbId === 'number' ? data.verbId : 1,
                  verb: typeof data.verb === 'string' ? data.verb : '',
                  type:
                    data.type === 'dialogue' || data.type === 'example' || data.type === 'challenge'
                      ? data.type
                      : 'example',
                  english: typeof data.english === 'string' ? data.english : '',
                  korean: typeof data.korean === 'string' ? data.korean : '',
                  savedAt: typeof data.savedAt === 'number' ? data.savedAt : 0,
                };
              })
              .sort((a, b) => b.savedAt - a.savedAt);
            setSavedSentences(loaded);
          },
          (error) => {
            handleFirestoreError(error, OperationType.LIST, sentencesColPath);
          }
        );
      } catch (err) {
        console.error('Failed to sync with Firestore:', err);
      }
    };

    cloudInitPromiseRef.current = initAndSubscribe();

    return () => {
      isCancelled = true;
      cloudReadyRef.current = false;
      cloudInitPromiseRef.current = null;
      if (unsubProfile) unsubProfile();
      if (unsubSentences) unsubSentences();
    };
  }, [isAuthReady, user]);

  // Helper to sync updated progress to Firestore when signed in
  const syncProgressToCloud = async (nextProgress: UserProgress) => {
    if (!user) return;
    if (!cloudReadyRef.current && cloudInitPromiseRef.current) {
      await cloudInitPromiseRef.current;
    }
    if (!cloudReadyRef.current) return;
    const userDocPath = `users/${user.uid}`;
    try {
      await updateDoc(
        doc(db, 'users', user.uid),
        buildUserProfilePayload(user.displayName, user.photoURL, nextProgress)
      );
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, userDocPath);
    }
  };

  const activeVerb = PHRASAL_VERBS.find((v) => v.id === activeVerbId) || PHRASAL_VERBS[0];

  // Save / Bookmark toggle
  const handleToggleSave = (sentence: Omit<SavedSentence, 'id' | 'savedAt'>) => {
    const existingItem = savedSentences.find((s) => s.english === sentence.english);
    if (existingItem) {
      setSavedSentences((prev) => prev.filter((s) => s.english !== sentence.english));
      if (user) {
        const currentUid = user.uid;
        const sentPath = `users/${currentUid}/savedSentences/${existingItem.id}`;
        void (async () => {
          if (!cloudReadyRef.current && cloudInitPromiseRef.current) {
            await cloudInitPromiseRef.current;
          }
          if (!cloudReadyRef.current) return;
          try {
            await deleteDoc(doc(db, 'users', currentUid, 'savedSentences', existingItem.id));
          } catch (error) {
            handleFirestoreError(error, OperationType.DELETE, sentPath);
          }
        })();
      }
    } else {
      const newId = sanitizeId(`saved-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`);
      const savedAt = Date.now();
      const newSentence: SavedSentence = {
        ...sentence,
        id: newId,
        savedAt,
      };
      setSavedSentences((prev) => [newSentence, ...prev]);

      if (user) {
        const currentUid = user.uid;
        const sentPath = `users/${currentUid}/savedSentences/${newId}`;
        void (async () => {
          if (!cloudReadyRef.current && cloudInitPromiseRef.current) {
            await cloudInitPromiseRef.current;
          }
          if (!cloudReadyRef.current) return;
          try {
            await setDoc(doc(db, 'users', currentUid, 'savedSentences', newId), {
              uid: currentUid,
              verbId: Math.min(100, Math.max(1, Math.floor(sentence.verbId || 1))),
              verb: sanitizeString(sentence.verb, BLUEPRINT_LIMITS.VERB_MAX) || 'verb',
              type:
                sentence.type === 'dialogue' ||
                sentence.type === 'example' ||
                sentence.type === 'challenge'
                  ? sentence.type
                  : 'example',
              english: sanitizeString(sentence.english, BLUEPRINT_LIMITS.ENGLISH_MAX) || '-',
              korean: sanitizeString(sentence.korean, BLUEPRINT_LIMITS.KOREAN_MAX) || '-',
              savedAt: Math.max(0, Math.floor(savedAt)),
              createdAt: serverTimestamp(),
            });
          } catch (error) {
            handleFirestoreError(error, OperationType.CREATE, sentPath);
          }
        })();
      }
    }
  };

  const isSaved = (english: string) => {
    return savedSentences.some((s) => s.english === english);
  };

  const handleRemoveSaved = (english: string) => {
    const existingItem = savedSentences.find((s) => s.english === english);
    setSavedSentences((prev) => prev.filter((s) => s.english !== english));
    if (existingItem && user) {
      const currentUid = user.uid;
      const sentPath = `users/${currentUid}/savedSentences/${existingItem.id}`;
      void (async () => {
        if (!cloudReadyRef.current && cloudInitPromiseRef.current) {
          await cloudInitPromiseRef.current;
        }
        if (!cloudReadyRef.current) return;
        try {
          await deleteDoc(doc(db, 'users', currentUid, 'savedSentences', existingItem.id));
        } catch (error) {
          handleFirestoreError(error, OperationType.DELETE, sentPath);
        }
      })();
    }
  };

  // Start practice for a verb
  const handleSelectVerb = (verb: PhrasalVerbItem) => {
    setActiveVerbId(verb.id);
    setIsResultView(false);
    setCurrentTab('practice');
  };

  // Complete a session -> show Result screen
  const handleFinishSession = (stats: {
    verbId: number;
    accuracyPct: number;
    attemptCount: number;
    exampleCompleted: boolean;
    dialogueCompleted: boolean;
  }) => {
    const xpReward = 50;
    setLastSessionStats({
      accuracyPct: Math.max(90, stats.accuracyPct),
      xpEarned: xpReward,
    });

    const prev = progressRef.current;
    const completed = Array.from(new Set([...prev.completedVerbIds, stats.verbId]));
    const nextActiveId = computeNextActiveVerbId(completed);

    const updated: UserProgress = {
      ...prev,
      completedVerbIds: completed,
      activeVerbId: nextActiveId,
      xp: prev.xp + xpReward,
      verbStars: {
        ...prev.verbStars,
        [stats.verbId]: 3, // ⭐⭐⭐ Reward completion
      },
      pronunciationScores: {
        ...prev.pronunciationScores,
        [stats.verbId]: stats.accuracyPct,
      },
    };

    setProgress(updated);
    void syncProgressToCloud(updated);
    setIsResultView(true);
  };

  // Next unit from Result screen
  const handleNextUnit = () => {
    const nextId = activeVerbId < PHRASAL_VERBS.length ? activeVerbId + 1 : 1;
    setActiveVerbId(nextId);
    setIsResultView(false);
    setCurrentTab('practice');
  };

  const handleRestart = () => {
    setIsResultView(false);
    setCurrentTab('practice');
  };

  const handleHome = () => {
    setActiveVerbId(progressRef.current.activeVerbId);
    setIsResultView(false);
    setCurrentTab('learn');
  };

  const handleGoogleSignIn = async () => {
    const signedInUser = await signIn();
    if (signedInUser) {
      setIsAuthModalOpen(false);
    }
  };

  const handleGoogleSignOut = async () => {
    await signOut();
    setIsAuthModalOpen(false);
  };

  return (
    <div className="min-h-screen bg-[#FDFBF7] text-slate-900 flex justify-center">
      {/* Smartphone Responsive Viewport Container (as specified in PRD Section 3 & 4) */}
      <div className="w-full max-w-md min-h-screen bg-[#FDFBF7] flex flex-col relative shadow-xl shadow-amber-900/5">
        {/* Top Navigation Bar */}
        <Header
          currentTab={currentTab}
          screenTitle={isResultView ? 'Session Result' : undefined}
          showBack={isResultView || (currentTab === 'practice' && !isResultView)}
          onBack={() => {
            if (isResultView) {
              setActiveVerbId(progressRef.current.activeVerbId);
              setIsResultView(false);
              setCurrentTab('learn');
            } else if (currentTab === 'practice') {
              setCurrentTab('learn');
            }
          }}
          soundEnabled={soundEnabled}
          onToggleSound={() => setSoundEnabled((prev) => !prev)}
          user={user}
          onAvatarClick={() => {
            clearError();
            setIsAuthModalOpen(true);
          }}
        />

        {/* Main Content Area */}
        <main className="flex-1 px-4 py-3">
          {isResultView ? (
            <ResultScreen
              verbItem={activeVerb}
              accuracyPct={lastSessionStats.accuracyPct}
              xpEarned={lastSessionStats.xpEarned}
              onHome={handleHome}
              onRestart={handleRestart}
              onNextUnit={handleNextUnit}
              onToggleSave={handleToggleSave}
              isSaved={isSaved}
              soundEnabled={soundEnabled}
            />
          ) : currentTab === 'learn' ? (
            <LearnScreen
              phrasalVerbs={PHRASAL_VERBS}
              progress={progress}
              onSelectVerb={handleSelectVerb}
              onStartPractice={() => {
                setActiveVerbId(progress.activeVerbId);
                setIsResultView(false);
                setCurrentTab('practice');
              }}
              onGoToReview={() => setCurrentTab('review')}
              soundEnabled={soundEnabled}
            />
          ) : currentTab === 'practice' ? (
            <PracticeScreen
              verbItem={activeVerb}
              unitNumber={activeVerb.id}
              totalUnits={PHRASAL_VERBS.length}
              onFinishSession={handleFinishSession}
              onBack={() => setCurrentTab('learn')}
              onToggleSave={handleToggleSave}
              isSaved={isSaved}
              soundEnabled={soundEnabled}
            />
          ) : currentTab === 'review' ? (
            <ReviewScreen
              savedSentences={savedSentences}
              phrasalVerbs={PHRASAL_VERBS}
              onRemoveSaved={handleRemoveSaved}
              onPracticeVerb={(verbId) => {
                setActiveVerbId(verbId);
                setIsResultView(false);
                setCurrentTab('practice');
              }}
              soundEnabled={soundEnabled}
            />
          ) : (
            <ProgressScreen
              progress={progress}
              phrasalVerbs={PHRASAL_VERBS}
              onStartVerb={handleSelectVerb}
              user={user}
              isSigningIn={isSigningIn}
              onGoogleSignIn={handleGoogleSignIn}
              onGoogleSignOut={handleGoogleSignOut}
            />
          )}
        </main>

        {/* Bottom Navigation Tab Bar (Hidden during result view if preferred, or always available) */}
        {!isResultView && (
          <BottomNav
            activeTab={currentTab}
            onChangeTab={(tab) => {
              setIsResultView(false);
              setCurrentTab(tab);
            }}
            savedCount={savedSentences.length}
          />
        )}

        {/* Google Login / Account Modal */}
        <AuthModal
          isOpen={isAuthModalOpen}
          onClose={() => {
            clearError();
            setIsAuthModalOpen(false);
          }}
          user={user}
          authLoading={!isAuthReady}
          isSigningIn={isSigningIn}
          authError={authError}
          onSignIn={handleGoogleSignIn}
          onSignOut={handleGoogleSignOut}
        />
      </div>
    </div>
  );
}
