import http from 'node:http';
import { afterEach, describe, expect, it } from 'vitest';
import {
  createKtApiMiddleware,
  type KtApiMiddlewareInstance,
  type KtApiMiddlewareOptions,
  type ServerProfileRecord,
} from '../apiMiddleware.ts';

interface RunningServer {
  baseUrl: string;
  api: KtApiMiddlewareInstance;
  close: () => Promise<void>;
}

const activeServers: RunningServer[] = [];

async function startServer(options?: KtApiMiddlewareOptions): Promise<RunningServer> {
  const api = createKtApiMiddleware(options);
  const server = http.createServer((req, res) => {
    void api.handler(req, res, () => {
      res.statusCode = 404;
      res.end('NOT_FOUND');
    });
  });

  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve());
  });

  const addr = server.address();
  if (!addr || typeof addr === 'string') {
    throw new Error('Failed to bind ephemeral port');
  }

  const entry: RunningServer = {
    baseUrl: `http://127.0.0.1:${addr.port}`,
    api,
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.close((err) => (err ? reject(err) : resolve()));
      }),
  };
  activeServers.push(entry);
  return entry;
}

async function reqJson<T = Record<string, unknown>>(
  baseUrl: string,
  method: string,
  urlPath: string,
  body?: unknown,
  token?: string
): Promise<{ status: number; data: T }> {
  const headers: Record<string, string> = {};
  if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  const res = await fetch(`${baseUrl}${urlPath}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const data = (await res.json()) as T;
  return { status: res.status, data };
}

afterEach(async () => {
  while (activeServers.length > 0) {
    const srv = activeServers.pop();
    if (srv) {
      await srv.close();
    }
  }
});

describe('Wave 5 — Dual-End API Concurrency, TTL Pruning & Security Stress Suite', () => {
  it('handles 50 concurrent 4-digit Room PvP lifecycles without code collisions or dropped updates and prunes >2h TTL rooms', async () => {
    let fakeNow = 1_735_000_000_000;
    const { baseUrl, api } = await startServer({ now: () => fakeNow });

    // 1. Run 50 concurrent full room lifecycles (create -> join -> 4 rapid state updates -> get)
    const lifecycles = Array.from({ length: 50 }, (_, idx) => async () => {
      const created = await reqJson<{ ok: boolean; room: { code: string; status: string } }>(
        baseUrl,
        'POST',
        '/api/rooms/create',
        { hostMeta: { hostIdx: idx, rosterId: 'sw_wolf_scouts' } }
      );
      expect(created.status).toBe(200);
      expect(created.data.ok).toBe(true);
      const code = created.data.room.code;
      expect(code).toMatch(/^\d{4}$/);

      const joined = await reqJson<{
        ok: boolean;
        room: { code: string; status: string; guestMeta?: { guestIdx: number } };
      }>(baseUrl, 'POST', `/api/rooms/${code}/join`, {
        guestMeta: { guestIdx: idx, rosterId: 'ork_kommandos' },
      });
      expect(joined.status).toBe(200);
      expect(joined.data.room.status).toBe('playing');
      expect(joined.data.room.guestMeta?.guestIdx).toBe(idx);

      for (let step = 1; step <= 4; step += 1) {
        const statePush = await reqJson<{
          ok: boolean;
          room: {
            gameState?: {
              roomIdx: number;
              stateVersion: number;
              turningPoint: number;
            };
          };
        }>(baseUrl, 'POST', `/api/rooms/${code}/state`, {
          gameState: {
            roomIdx: idx,
            stateVersion: step,
            turningPoint: Math.min(4, step),
          },
        });
        expect(statePush.status).toBe(200);
        expect(statePush.data.ok).toBe(true);
        expect(statePush.data.room.gameState?.stateVersion).toBe(step);
      }

      const fetched = await reqJson<{
        ok: boolean;
        room: {
          code: string;
          status: string;
          hostMeta?: { hostIdx: number };
          guestMeta?: { guestIdx: number };
          gameState?: { roomIdx: number; stateVersion: number; turningPoint: number };
        };
      }>(baseUrl, 'GET', `/api/rooms/${code}?_t=${idx}`);
      expect(fetched.status).toBe(200);
      expect(fetched.data.room.code).toBe(code);
      expect(fetched.data.room.hostMeta?.hostIdx).toBe(idx);
      expect(fetched.data.room.guestMeta?.guestIdx).toBe(idx);
      expect(fetched.data.room.gameState).toEqual({
        roomIdx: idx,
        stateVersion: 4,
        turningPoint: 4,
      });

      return code;
    });

    const codes = await Promise.all(lifecycles.map((run) => run()));
    const uniqueCodes = new Set(codes);
    expect(uniqueCodes.size).toBe(50);
    expect(api.getRoomCount()).toBe(50);

    // 2. Create 100 additional synthetic rooms at t0 (total 150 rooms at t0)
    const extraOldCodes = await Promise.all(
      Array.from({ length: 100 }, (_, i) =>
        reqJson<{ ok: boolean; room: { code: string } }>(baseUrl, 'POST', '/api/rooms/create', {
          hostMeta: { syntheticBatch: i },
        }).then((r) => {
          expect(r.status).toBe(200);
          return r.data.room.code;
        })
      )
    );
    expect(new Set([...codes, ...extraOldCodes]).size).toBe(150);
    expect(api.getRoomCount()).toBe(150);

    // 3. Advance clock by 1 hour and create 15 fresh rooms at t0 + 1h
    fakeNow += 60 * 60 * 1000;
    const freshCodes = await Promise.all(
      Array.from({ length: 15 }, (_, i) =>
        reqJson<{ ok: boolean; room: { code: string } }>(baseUrl, 'POST', '/api/rooms/create', {
          hostMeta: { freshBatch: i },
        }).then((r) => {
          expect(r.status).toBe(200);
          return r.data.room.code;
        })
      )
    );
    expect(api.getRoomCount()).toBe(165);

    // 4. Advance clock by another 1h + 5s -> original 150 rooms are >2h old, 15 fresh rooms are ~1h old
    fakeNow += 60 * 60 * 1000 + 5_000;
    const probeExpired = await reqJson<{ ok: boolean; error: string }>(
      baseUrl,
      'GET',
      `/api/rooms/${codes[0]}`
    );
    expect(probeExpired.status).toBe(404);
    expect(api.getRoomCount()).toBe(15);

    // Spot-check expired rooms return 404 and all 15 fresh rooms remain live
    const expiredChecks = await Promise.all(
      [codes[49], extraOldCodes[0], extraOldCodes[99]].map((c) =>
        reqJson<{ ok: boolean }>(baseUrl, 'GET', `/api/rooms/${c}`)
      )
    );
    for (const res of expiredChecks) {
      expect(res.status).toBe(404);
    }

    const freshChecks = await Promise.all(
      freshCodes.map((c) => reqJson<{ ok: boolean; room: { code: string } }>(baseUrl, 'GET', `/api/rooms/${c}`))
    );
    for (let i = 0; i < freshChecks.length; i += 1) {
      expect(freshChecks[i].status).toBe(200);
      expect(freshChecks[i].data.room.code).toBe(freshCodes[i]);
    }
  });

  it('preserves 100% of monotonic union unlocks across 20 concurrent cloud profile sync/merge requests', async () => {
    const fakeNow = 1_735_050_000_000;
    const { baseUrl } = await startServer({ now: () => fakeNow });

    const reg = await reqJson<{
      ok: boolean;
      uid: string;
      token: string;
      profile: ServerProfileRecord;
    }>(baseUrl, 'POST', '/api/auth/login', {
      handle: 'concurrent_wolf',
      passcode: 'fenris-sync-2026',
      localProfile: {
        uid: 'guest_seed',
        level: 1,
        xp: 10,
        gold: 200,
        unlockedRosterIds: ['aod_intercession', 'sw_wolf_scouts', 'ork_kommandos'],
        ownedCosmeticIds: ['skin_default', 'pedestal_tactical_glass'],
        bootcampCompletedStages: [],
        clearedPuzzles: [],
        updatedAt: fakeNow - 1000,
      },
    });
    expect(reg.status).toBe(200);
    const { uid, token } = reg.data;

    // Fire 20 concurrent profile sync/PUT requests with disjoint unlocks & increasing level/gold
    const expectedRosters: string[] = [];
    const expectedCosmetics: string[] = [];
    const expectedBootcamp: string[] = [];
    const expectedPuzzles: string[] = [];

    const syncPromises = Array.from({ length: 20 }, (_, i) => {
      const rosterTag = `roster_concurrent_${i}`;
      const cosmeticTag = `cosmetic_concurrent_${i}`;
      const stageTag = `bootcamp_stage_${i % 3}`;
      const puzzleTag = `puzzle_concurrent_${i}`;
      expectedRosters.push(rosterTag);
      expectedCosmetics.push(cosmeticTag);
      expectedBootcamp.push(stageTag);
      expectedPuzzles.push(puzzleTag);

      const usePut = i % 2 === 1;
      const endpoint = usePut ? `/api/profile/${uid}` : '/api/profile/sync';
      const method = usePut ? 'PUT' : 'POST';

      return reqJson<{ ok: boolean; profile: ServerProfileRecord }>(
        baseUrl,
        method,
        endpoint,
        {
          profile: {
            uid,
            authMode: 'web_account',
            level: 2 + i,
            xp: 15 * i,
            gold: 300 + i * 50,
            unlockedRosterIds: ['aod_intercession', 'sw_wolf_scouts', 'ork_kommandos', rosterTag],
            ownedCosmeticIds: ['skin_default', cosmeticTag],
            bootcampCompletedStages: [stageTag],
            clearedPuzzles: [puzzleTag],
            updatedAt: fakeNow + 1000 + i * 100,
          },
        },
        token
      );
    });

    const responses = await Promise.all(syncPromises);
    for (const resp of responses) {
      expect(resp.status).toBe(200);
      expect(resp.data.ok).toBe(true);
    }

    const finalFetch = await reqJson<{ ok: boolean; profile: ServerProfileRecord }>(
      baseUrl,
      'GET',
      `/api/profile/${uid}`,
      undefined,
      token
    );
    expect(finalFetch.status).toBe(200);
    const finalProfile = finalFetch.data.profile;

    expect(finalProfile.level).toBe(21); // max(2 + 19)
    expect(finalProfile.gold).toBe(300 + 19 * 50); // 1250
    for (const r of expectedRosters) {
      expect(finalProfile.unlockedRosterIds).toContain(r);
    }
    for (const c of expectedCosmetics) {
      expect(finalProfile.ownedCosmeticIds).toContain(c);
    }
    for (const b of ['bootcamp_stage_0', 'bootcamp_stage_1', 'bootcamp_stage_2']) {
      expect(finalProfile.bootcampCompletedStages).toContain(b);
    }
    for (const p of expectedPuzzles) {
      expect(finalProfile.clearedPuzzles).toContain(p);
    }
  });

  it('blocks wxTicket concurrent double-spend replay, expired tickets, passcode brute-force, malformed/oversized payloads, and cross-UID access', async () => {
    let fakeNow = 1_735_100_000_000;
    const { baseUrl } = await startServer({ now: () => fakeNow });

    // 1. Concurrent wxTicket double-spend replay attack: 5 simultaneous exchanges -> strictly 1 succeeds, 4 fail 401
    const wxLogin = await reqJson<{ ok: boolean; wxTicket: string; uid: string }>(
      baseUrl,
      'POST',
      '/api/auth/wx-login',
      { code: 'wx_concurrent_replay_code' }
    );
    expect(wxLogin.status).toBe(200);
    expect(wxLogin.data.wxTicket).toMatch(/^wxt_/);

    const replayRace = await Promise.all(
      Array.from({ length: 5 }, () =>
        reqJson<{ ok: boolean; token?: string; error?: string }>(
          baseUrl,
          'POST',
          '/api/auth/wx-ticket-exchange',
          { wxTicket: wxLogin.data.wxTicket }
        )
      )
    );
    const winners = replayRace.filter((r) => r.status === 200 && r.data.ok);
    const rejected = replayRace.filter((r) => r.status === 401 && !r.data.ok);
    expect(winners).toHaveLength(1);
    expect(rejected).toHaveLength(4);

    // 2. Expired wxTicket (> 60s) must fail 401
    const wxLogin2 = await reqJson<{ ok: boolean; wxTicket: string }>(
      baseUrl,
      'POST',
      '/api/auth/wx-login',
      { code: 'wx_expiry_code' }
    );
    expect(wxLogin2.status).toBe(200);
    fakeNow += 60_001;
    const expiredExchange = await reqJson<{ ok: boolean; error: string }>(
      baseUrl,
      'POST',
      '/api/auth/wx-ticket-exchange',
      { wxTicket: wxLogin2.data.wxTicket }
    );
    expect(expiredExchange.status).toBe(401);
    expect(expiredExchange.data.ok).toBe(false);

    // 3. Wrong passcode brute-force rejection (10 concurrent bad attempts -> all 401)
    const accA = await reqJson<{ ok: boolean; uid: string; token: string }>(
      baseUrl,
      'POST',
      '/api/auth/login',
      { handle: 'commander_alpha', passcode: 'correct-horse-40k' }
    );
    const accB = await reqJson<{ ok: boolean; uid: string; token: string }>(
      baseUrl,
      'POST',
      '/api/auth/login',
      { handle: 'commander_beta', passcode: 'beta-secret-40k' }
    );
    expect(accA.status).toBe(200);
    expect(accB.status).toBe(200);

    const bruteResults = await Promise.all(
      Array.from({ length: 10 }, (_, idx) =>
        reqJson<{ ok: boolean }>(baseUrl, 'POST', '/api/auth/login', {
          handle: 'commander_alpha',
          passcode: `wrong-guess-${idx}`,
        })
      )
    );
    for (const r of bruteResults) {
      expect(r.status).toBe(401);
      expect(r.data.ok).toBe(false);
    }

    // 4. Malformed JSON, non-object JSON array, and oversized (> 2 MB) payload handling
    const malformedRes = await fetch(`${baseUrl}/api/rooms/create`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{"broken_json": ',
    });
    expect(malformedRes.status).toBe(400);

    const arrayBodyRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '[1, 2, 3]',
    });
    expect(arrayBodyRes.status).toBe(400);

    const oversizedPayload = JSON.stringify({ pad: 'A'.repeat(2 * 1024 * 1024 + 8192) });
    const oversizedRes = await fetch(`${baseUrl}/api/rooms/create`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: oversizedPayload,
    });
    expect(oversizedRes.status).toBe(400);
    const oversizedJson = (await oversizedRes.json()) as { ok: boolean; error: string };
    expect(oversizedJson.ok).toBe(false);

    // 5. Cross-UID token mismatch & unauthorized protected profile access
    const crossGet = await reqJson<{ ok: boolean }>(
      baseUrl,
      'GET',
      `/api/profile/${accB.data.uid}`,
      undefined,
      accA.data.token
    );
    expect(crossGet.status).toBe(403);
    expect(crossGet.data.ok).toBe(false);

    const crossPut = await reqJson<{ ok: boolean }>(
      baseUrl,
      'PUT',
      `/api/profile/${accB.data.uid}`,
      { profile: { uid: accB.data.uid, gold: 999999 } },
      accA.data.token
    );
    expect(crossPut.status).toBe(403);
    expect(crossPut.data.ok).toBe(false);

    const noTokenSync = await reqJson<{ ok: boolean }>(
      baseUrl,
      'POST',
      '/api/profile/sync',
      { profile: { uid: accB.data.uid, gold: 999999 } }
    );
    expect(noTokenSync.status).toBe(401);

    const forgedTokenGet = await reqJson<{ ok: boolean }>(
      baseUrl,
      'GET',
      `/api/profile/${accA.data.uid}`,
      undefined,
      'kt_tok_forged_invalid_token'
    );
    expect(forgedTokenGet.status).toBe(401);

    // Server remains healthy after negative fuzzing
    const healthyGet = await reqJson<{ ok: boolean; profile: ServerProfileRecord }>(
      baseUrl,
      'GET',
      `/api/profile/${accA.data.uid}`,
      undefined,
      accA.data.token
    );
    expect(healthyGet.status).toBe(200);
    expect(healthyGet.data.profile.uid).toBe(accA.data.uid);
  });
});
