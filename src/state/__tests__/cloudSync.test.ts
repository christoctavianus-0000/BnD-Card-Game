import { describe, expect, it, vi } from 'vitest';
import {
  createDefaultProfile,
  applyMatchOutcomeToProfile,
  isDefaultStarterProfile,
  sanitizeProfile,
} from '../profileStore';
import {
  createDefaultSyncMeta,
  reconcileBndSave,
  resolveApiBaseUrl,
  resolveBndConflict,
} from '../cloudSync';

describe('BnD Cloud Sync & Reconciliation', () => {
  it('resolves API URL safely across Web localhost, production env, override, and native Capacitor Android', () => {
    expect(
      resolveApiBaseUrl({
        isNativePlatform: false,
        hostname: 'localhost',
      })
    ).toBe('http://127.0.0.1:3001');

    // Native Capacitor Android runs on https://localhost — must NEVER hit 127.0.0.1:3001
    expect(
      resolveApiBaseUrl({
        isNativePlatform: true,
        hostname: 'localhost',
      })
    ).toBe('');

    expect(
      resolveApiBaseUrl({
        isNativePlatform: true,
        hostname: 'localhost',
        envUrl: 'https://mini-game-api.vercel.app/',
      })
    ).toBe('https://mini-game-api.vercel.app');

    expect(
      resolveApiBaseUrl({
        overrideUrl: 'https://custom-vps.example.com/',
        envUrl: 'https://mini-game-api.vercel.app/',
        isNativePlatform: false,
        hostname: 'christoctavianus-0000.github.io',
      })
    ).toBe('https://custom-vps.example.com');
  });

  it('detects untouched starter profiles and sanitizes cloud payloads via profileStore invariants', () => {
    const starter = createDefaultProfile();
    expect(isDefaultStarterProfile(starter)).toBe(true);

    const progressed = applyMatchOutcomeToProfile(starter, {
      npcId: 'shirley_savalon',
      earnedPoints: 45,
      won: true,
    });
    expect(isDefaultStarterProfile(progressed)).toBe(false);

    const sanitized = sanitizeProfile({
      points: 80,
      cumulativePoints: 220,
      ownedCounts: { '1': 1, '16': 1, '23': 1, '24': 1, '52': 1, '62': 1, '999': 5 },
      decks: [{ id: 'd1', name: 'Cloud', cards: [1, 16, 23, 24, 52, 62] }],
      activeDeckId: 'd1',
    });
    expect(sanitized.rank).toBe('B');
    expect(sanitized.ownedCounts[999]).toBeUndefined();
  });

  it('uploads local save automatically when cloud is empty', async () => {
    const localProfile = applyMatchOutcomeToProfile(createDefaultProfile(), {
      npcId: 'shirley_savalon',
      earnedPoints: 30,
      won: true,
    });

    const mockFetch = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ exists: false, gameSlug: 'bnd' }), { status: 200 })
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            gameSlug: 'bnd',
            revision: 1,
            updatedAt: '2026-11-30T12:00:00.000Z',
          }),
          { status: 200 }
        )
      );

    const res = await reconcileBndSave({
      apiBaseUrl: 'https://mini-game-api.vercel.app',
      token: 'tok-1',
      userId: 'user-1',
      localProfile,
      meta: createDefaultSyncMeta(),
      fetchImpl: mockFetch as unknown as typeof fetch,
    });

    expect(res.outcome).toBe('synced');
    if (res.outcome === 'synced') {
      expect(res.action).toBe('uploaded_initial');
      expect(res.meta.syncedRevision).toBe(1);
      expect(res.meta.localDirty).toBe(false);
    }
  });

  it('pulls cloud save automatically when local device is still at untouched starter profile', async () => {
    const cloudProfile = applyMatchOutcomeToProfile(createDefaultProfile(), {
      npcId: 'shirley_savalon',
      earnedPoints: 210,
      won: true,
    });

    const mockFetch = vi.fn().mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          exists: true,
          gameSlug: 'bnd',
          revision: 4,
          schemaVersion: 1,
          state: cloudProfile,
          updatedAt: '2026-11-30T12:10:00.000Z',
        }),
        { status: 200 }
      )
    );

    const res = await reconcileBndSave({
      apiBaseUrl: 'https://mini-game-api.vercel.app',
      token: 'tok-1',
      userId: 'user-1',
      localProfile: createDefaultProfile(),
      meta: createDefaultSyncMeta(),
      fetchImpl: mockFetch as unknown as typeof fetch,
    });

    expect(res.outcome).toBe('synced');
    if (res.outcome === 'synced') {
      expect(res.action).toBe('pulled_cloud');
      expect(res.profile.rank).toBe('B');
      expect(res.meta.syncedRevision).toBe(4);
    }
  });

  it('surfaces a conflict prompt when local and cloud progress diverged, and resolves both choices', async () => {
    const localProfile = applyMatchOutcomeToProfile(createDefaultProfile(), {
      npcId: 'shirley_savalon',
      earnedPoints: 60,
      won: true,
    });
    const cloudProfile = applyMatchOutcomeToProfile(createDefaultProfile(), {
      npcId: 'anihal_savalon',
      earnedPoints: 250,
      won: true,
    });

    const mockFetch = vi.fn().mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          exists: true,
          gameSlug: 'bnd',
          revision: 3,
          schemaVersion: 1,
          state: cloudProfile,
          updatedAt: '2026-11-30T12:15:00.000Z',
        }),
        { status: 200 }
      )
    );

    const res = await reconcileBndSave({
      apiBaseUrl: 'https://mini-game-api.vercel.app',
      token: 'tok-1',
      userId: 'user-1',
      localProfile,
      meta: { ...createDefaultSyncMeta(), syncedRevision: 1, localDirty: true, userId: 'user-1' },
      fetchImpl: mockFetch as unknown as typeof fetch,
    });

    expect(res.outcome).toBe('conflict');
    if (res.outcome !== 'conflict') return;

    expect(res.conflict.localSummary.points).toBe(85);
    expect(res.conflict.serverSave.summary.rank).toBe('B');

    // Choice 1: Keep cloud
    const keepCloud = await resolveBndConflict({
      choice: 'keep_cloud',
      apiBaseUrl: 'https://mini-game-api.vercel.app',
      token: 'tok-1',
      userId: 'user-1',
      conflict: res.conflict,
    });
    expect(keepCloud.outcome).toBe('synced');
    if (keepCloud.outcome === 'synced') {
      expect(keepCloud.action).toBe('pulled_cloud');
      expect(keepCloud.profile.rank).toBe('B');
    }

    // Choice 2: Overwrite cloud with local (force: true)
    const forceFetch = vi.fn().mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          gameSlug: 'bnd',
          revision: 4,
          updatedAt: '2026-11-30T12:20:00.000Z',
        }),
        { status: 200 }
      )
    );
    const useLocal = await resolveBndConflict({
      choice: 'use_local',
      apiBaseUrl: 'https://mini-game-api.vercel.app',
      token: 'tok-1',
      userId: 'user-1',
      conflict: res.conflict,
      fetchImpl: forceFetch as unknown as typeof fetch,
    });
    expect(useLocal.outcome).toBe('synced');
    if (useLocal.outcome === 'synced') {
      expect(useLocal.action).toBe('pushed_local');
      expect(useLocal.meta.syncedRevision).toBe(4);
    }
  });

  it('returns offline cleanly when server is unreachable', async () => {
    const mockFetch = vi.fn().mockRejectedValueOnce(new Error('Network down'));

    const res = await reconcileBndSave({
      apiBaseUrl: 'https://mini-game-api.vercel.app',
      token: 'tok-1',
      userId: 'user-1',
      localProfile: createDefaultProfile(),
      meta: createDefaultSyncMeta(),
      fetchImpl: mockFetch as unknown as typeof fetch,
    });

    expect(res.outcome).toBe('offline');
  });
});
