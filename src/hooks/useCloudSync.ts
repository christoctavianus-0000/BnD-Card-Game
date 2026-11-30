import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import {
  clearAuthSession,
  exchangeOAuthCode,
  fetchAuthProviders,
  loadApiUrlOverride,
  loadStoredToken,
  loadStoredUser,
  loadSyncMeta,
  markLocalProfileDirty,
  putRemoteBndSave,
  reconcileBndSave,
  resolveApiBaseUrl,
  resolveBndConflict,
  saveApiUrlOverride,
  saveAuthSession,
  saveSyncMeta,
  signInWithEmail,
  signOutFromServer,
  signUpWithEmail,
  type ArcadeUser,
  type AuthProviders,
  type BndSyncConflict,
  type BndSyncMeta,
  type SyncStatus,
} from '../state/cloudSync';
import { buildBndSummary, type ExtendedPlayerProfile } from '../state/profileStore';

export function useCloudSync(
  profile: ExtendedPlayerProfile,
  onApplyCloudProfile: (nextProfile: ExtendedPlayerProfile) => void
) {
  const isNative = Capacitor.isNativePlatform();
  const [apiUrlOverride, setApiUrlOverrideState] = useState<string>(() => loadApiUrlOverride());
  const apiUrl = useMemo(
    () =>
      resolveApiBaseUrl({
        overrideUrl: apiUrlOverride,
        envUrl: import.meta.env.VITE_MINI_GAME_API_URL,
        isNativePlatform: isNative,
        hostname: typeof window !== 'undefined' ? window.location.hostname : '',
      }),
    [apiUrlOverride, isNative]
  );

  const [token, setToken] = useState<string | null>(() => loadStoredToken());
  const [user, setUser] = useState<ArcadeUser | null>(() => loadStoredUser());
  const [providers, setProviders] = useState<AuthProviders>({
    emailPassword: true,
    github: false,
    google: false,
  });
  const [status, setStatus] = useState<SyncStatus>(() => {
    if (!apiUrl) return 'unconfigured';
    return loadStoredToken() && loadStoredUser() ? 'syncing' : 'signed_out';
  });
  const [meta, setMeta] = useState<BndSyncMeta>(() => loadSyncMeta());
  const [conflict, setConflict] = useState<BndSyncConflict | null>(null);
  const [lastError, setLastError] = useState<string | null>(null);

  const profileRef = useRef(profile);
  profileRef.current = profile;
  const metaRef = useRef(meta);
  metaRef.current = meta;
  const isFirstRenderRef = useRef(true);
  const suppressNextDirtyRef = useRef(false);
  const pushTimerRef = useRef<number | null>(null);

  const applyMeta = useCallback((nextMeta: BndSyncMeta) => {
    metaRef.current = nextMeta;
    setMeta(nextMeta);
    saveSyncMeta(nextMeta);
  }, []);

  const applyCloudProfileSafely = useCallback(
    (nextProfile: ExtendedPlayerProfile) => {
      suppressNextDirtyRef.current = true;
      onApplyCloudProfile(nextProfile);
    },
    [onApplyCloudProfile]
  );

  const runReconcile = useCallback(
    async (activeToken: string | null, activeUser: ArcadeUser | null) => {
      if (!apiUrl) {
        setStatus('unconfigured');
        return;
      }
      if (!activeToken || !activeUser) {
        setStatus('signed_out');
        return;
      }

      setStatus('syncing');
      setLastError(null);
      const res = await reconcileBndSave({
        apiBaseUrl: apiUrl,
        token: activeToken,
        userId: activeUser.id,
        localProfile: profileRef.current,
        meta: metaRef.current,
      });

      if (res.outcome === 'unauthorized') {
        clearAuthSession();
        setToken(null);
        setUser(null);
        setConflict(null);
        setStatus('signed_out');
        return;
      }

      if (res.outcome === 'offline') {
        setLastError(res.error);
        setStatus('offline');
        return;
      }

      if (res.outcome === 'conflict') {
        applyMeta(res.meta);
        setConflict(res.conflict);
        setStatus('conflict');
        return;
      }

      setConflict(null);
      applyMeta(res.meta);
      if (res.action === 'pulled_cloud') {
        applyCloudProfileSafely(res.profile);
      }
      setStatus('synced');
    },
    [apiUrl, applyCloudProfileSafely, applyMeta]
  );

  const pushNow = useCallback(async () => {
    if (!apiUrl) {
      setStatus('unconfigured');
      return;
    }
    if (!token || !user) {
      setStatus('signed_out');
      return;
    }
    if (conflict) {
      setStatus('conflict');
      return;
    }

    if (metaRef.current.syncedRevision === null) {
      await runReconcile(token, user);
      return;
    }

    setStatus('syncing');
    setLastError(null);
    try {
      const pushed = await putRemoteBndSave({
        apiBaseUrl: apiUrl,
        token,
        profile: profileRef.current,
        expectedRevision: metaRef.current.syncedRevision,
      });

      if ('unauthorized' in pushed) {
        clearAuthSession();
        setToken(null);
        setUser(null);
        setStatus('signed_out');
        return;
      }

      if (!pushed.ok) {
        setConflict({
          localProfile: profileRef.current,
          localSummary: buildBndSummary(profileRef.current),
          localUpdatedAt: metaRef.current.localUpdatedAt,
          serverSave: pushed.conflict,
        });
        setStatus('conflict');
        return;
      }

      applyMeta({
        syncedRevision: pushed.revision,
        lastSyncedAt: pushed.updatedAt,
        localDirty: false,
        localUpdatedAt: pushed.updatedAt,
        userId: user.id,
      });
      setStatus('synced');
    } catch (err) {
      setLastError(err instanceof Error ? err.message : 'Unable to reach cloud save server.');
      setStatus('offline');
    }
  }, [apiUrl, applyMeta, conflict, runReconcile, token, user]);

  // Initial OAuth callback exchange (web only) + provider discovery + initial reconciliation
  useEffect(() => {
    let cancelled = false;
    async function bootstrap() {
      if (!apiUrl) {
        setStatus('unconfigured');
        return;
      }
      void fetchAuthProviders(apiUrl).then((p) => {
        if (!cancelled) setProviders(p);
      });

      let activeToken = token;
      let activeUser = user;

      if (!isNative && typeof window !== 'undefined') {
        const params = new URLSearchParams(window.location.search);
        const code = params.get('arcade_code');
        if (code) {
          const cleanUrl = new URL(window.location.href);
          cleanUrl.searchParams.delete('arcade_code');
          cleanUrl.searchParams.delete('arcade_auth_error');
          window.history.replaceState({}, '', cleanUrl.toString());

          const exchanged = await exchangeOAuthCode(apiUrl, code);
          if (!cancelled && exchanged) {
            saveAuthSession(exchanged.token, exchanged.user);
            setToken(exchanged.token);
            setUser(exchanged.user);
            activeToken = exchanged.token;
            activeUser = exchanged.user;
          }
        }
      }

      if (!cancelled) {
        await runReconcile(activeToken, activeUser);
      }
    }
    void bootstrap();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [apiUrl]);

  // Track local profile changes & debounce cloud push
  useEffect(() => {
    if (isFirstRenderRef.current) {
      isFirstRenderRef.current = false;
      return;
    }
    if (suppressNextDirtyRef.current) {
      suppressNextDirtyRef.current = false;
      return;
    }

    const updatedMeta = markLocalProfileDirty();
    metaRef.current = updatedMeta;
    setMeta(updatedMeta);

    if (!apiUrl || !token || !user || conflict) {
      return;
    }

    if (pushTimerRef.current !== null) {
      window.clearTimeout(pushTimerRef.current);
    }
    pushTimerRef.current = window.setTimeout(() => {
      pushTimerRef.current = null;
      void pushNow();
    }, 1200);

    return () => {
      if (pushTimerRef.current !== null) {
        window.clearTimeout(pushTimerRef.current);
        pushTimerRef.current = null;
      }
    };
  }, [apiUrl, conflict, profile, pushNow, token, user]);

  // Auto-sync when connectivity returns
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handleOnline = () => {
      if (apiUrl && token && user && !conflict) {
        void runReconcile(token, user);
      }
    };
    window.addEventListener('online', handleOnline);
    return () => window.removeEventListener('online', handleOnline);
  }, [apiUrl, conflict, runReconcile, token, user]);

  const signIn = useCallback(
    async (email: string, password: string) => {
      if (!apiUrl) throw new Error('Cloud Server URL is not configured.');
      const res = await signInWithEmail(apiUrl, email, password);
      saveAuthSession(res.token, res.user);
      setToken(res.token);
      setUser(res.user);
      await runReconcile(res.token, res.user);
    },
    [apiUrl, runReconcile]
  );

  const signUp = useCallback(
    async (name: string, email: string, password: string) => {
      if (!apiUrl) throw new Error('Cloud Server URL is not configured.');
      const res = await signUpWithEmail(apiUrl, name, email, password);
      saveAuthSession(res.token, res.user);
      setToken(res.token);
      setUser(res.user);
      await runReconcile(res.token, res.user);
    },
    [apiUrl, runReconcile]
  );

  const startOAuth = useCallback(
    (provider: 'github' | 'google') => {
      if (isNative || !apiUrl || typeof window === 'undefined') return;
      const redirect = window.location.href.split('#')[0];
      window.location.href = `${apiUrl}/api/oauth/start?provider=${encodeURIComponent(
        provider
      )}&redirect=${encodeURIComponent(redirect)}`;
    },
    [apiUrl, isNative]
  );

  const signOut = useCallback(async () => {
    const activeToken = token;
    clearAuthSession();
    setToken(null);
    setUser(null);
    setConflict(null);
    setLastError(null);
    applyMeta({
      ...metaRef.current,
      syncedRevision: null,
      lastSyncedAt: null,
      userId: null,
    });
    setStatus(apiUrl ? 'signed_out' : 'unconfigured');
    if (apiUrl && activeToken) {
      await signOutFromServer(apiUrl, activeToken);
    }
  }, [apiUrl, applyMeta, token]);

  const syncNow = useCallback(async () => {
    if (!apiUrl || !token || !user) return;
    if (metaRef.current.localDirty && metaRef.current.syncedRevision !== null) {
      await pushNow();
    } else {
      await runReconcile(token, user);
    }
  }, [apiUrl, pushNow, runReconcile, token, user]);

  const resolveConflictChoice = useCallback(
    async (choice: 'keep_cloud' | 'use_local') => {
      if (!apiUrl || !token || !user || !conflict) return;
      setStatus('syncing');
      const res = await resolveBndConflict({
        choice,
        apiBaseUrl: apiUrl,
        token,
        userId: user.id,
        conflict,
      });
      if (res.outcome === 'unauthorized') {
        clearAuthSession();
        setToken(null);
        setUser(null);
        setConflict(null);
        setStatus('signed_out');
        return;
      }
      if (res.outcome === 'offline') {
        setLastError(res.error);
        setStatus('offline');
        return;
      }
      if (res.outcome === 'conflict') {
        setConflict(res.conflict);
        setStatus('conflict');
        return;
      }
      setConflict(null);
      applyMeta(res.meta);
      if (res.action === 'pulled_cloud') {
        applyCloudProfileSafely(res.profile);
      }
      setStatus('synced');
    },
    [apiUrl, applyCloudProfileSafely, applyMeta, conflict, token, user]
  );

  const setApiUrlOverride = useCallback((nextUrl: string) => {
    const saved = saveApiUrlOverride(nextUrl);
    setApiUrlOverrideState(saved);
  }, []);

  return {
    user,
    status,
    lastSyncedAt: meta.lastSyncedAt,
    syncedRevision: meta.syncedRevision,
    localDirty: meta.localDirty,
    apiUrl,
    providers,
    conflict,
    lastError,
    isNative,
    signIn,
    signUp,
    startOAuth,
    signOut,
    syncNow,
    resolveConflict: resolveConflictChoice,
    setApiUrlOverride,
  };
}
