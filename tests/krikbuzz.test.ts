import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'http';
import os from 'os';
import path from 'path';
import fs from 'fs';
import WebSocket from 'ws';
import { createApp } from '../server.ts';
import { storage } from '../server/storage.ts';
import { wsHub } from '../server/wsHub.ts';
import { simulator } from '../server/simulator.ts';
import { pubsub } from '../server/pubsub.ts';
import {
  calculateInningsScoreboard,
  calculateRunRate,
  formatOvers,
  scorePredictionBucket,
} from '../server/scoring.ts';
import type { BallRecord } from '../server/types.ts';

async function startTestServer() {
  const tmpFile = path.join(os.tmpdir(), `krikbuzz-test-${Date.now()}-${Math.random().toString(16).slice(2)}.json`);
  await storage.resetForTests(tmpFile);
  await pubsub.init();

  const app = createApp();
  const server = http.createServer(app);
  wsHub.attach(server, '/ws');

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const addr = server.address();
  assert.ok(addr && typeof addr === 'object');
  const baseUrl = `http://127.0.0.1:${addr.port}`;
  const wsUrl = `ws://127.0.0.1:${addr.port}/ws`;

  const close = async () => {
    simulator.stop();
    wsHub.close();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    try {
      if (fs.existsSync(tmpFile)) fs.unlinkSync(tmpFile);
    } catch {
      // Ignore cleanup errors
    }
  };

  return { baseUrl, wsUrl, close };
}

test('Scoring math: overs, legal balls, wides, no-balls, byes, wickets, run rate', () => {
  assert.equal(formatOvers(0), '0.0');
  assert.equal(formatOvers(5), '0.5');
  assert.equal(formatOvers(6), '1.0');
  assert.equal(formatOvers(14), '2.2');
  assert.equal(calculateRunRate(36, 18), 12);
  assert.equal(calculateRunRate(0, 0), 0);

  const sampleBalls: BallRecord[] = [
    {
      matchId: 'demo', round: 1, innings: 1, over: 1, ball: 1, runs: 4, wickets: 0,
      extras: 0, extraType: 'none', deliveryType: 'legal', batter: 'A', nonStriker: 'B', bowler: 'X',
      commentary: 'Four', seq: 1, timestamp: new Date().toISOString(),
    },
    {
      matchId: 'demo', round: 1, innings: 1, over: 1, ball: 1, runs: 0, wickets: 0,
      extras: 1, extraType: 'wide', deliveryType: 'wide', batter: 'A', nonStriker: 'B', bowler: 'X',
      commentary: 'Wide', seq: 2, timestamp: new Date().toISOString(),
    },
    {
      matchId: 'demo', round: 1, innings: 1, over: 1, ball: 1, runs: 2, wickets: 0,
      extras: 1, extraType: 'no_ball', deliveryType: 'no_ball', batter: 'A', nonStriker: 'B', bowler: 'X',
      commentary: 'No ball + 2', seq: 3, timestamp: new Date().toISOString(),
    },
    {
      matchId: 'demo', round: 1, innings: 1, over: 1, ball: 2, runs: 0, wickets: 1, wicketKind: 'bowled',
      extras: 0, extraType: 'none', deliveryType: 'legal', batter: 'A', nonStriker: 'B', bowler: 'X',
      commentary: 'Wicket', seq: 4, timestamp: new Date().toISOString(),
    },
  ];

  const board = calculateInningsScoreboard(1, 'Team A', 'Team B', sampleBalls);
  assert.equal(board.runs, 8); // 4 + 1(wd) + (2+1nb) + 0
  assert.equal(board.wickets, 1);
  assert.equal(board.legalBalls, 2); // wide & no-ball excluded
  assert.equal(board.overs, '0.2');
  assert.equal(board.extras.total, 2);
  assert.equal(board.extras.wides, 1);
  assert.equal(board.extras.noBalls, 1);
  assert.equal(board.fours, 1);
  assert.equal(board.topScorer?.name, 'A');
  assert.equal(board.topScorer?.runs, 6);
});

test('Prediction scoring rubric: 10 exact, 3 adjacent, 0 opposite', () => {
  assert.equal(scorePredictionBucket('0-5', 3).points, 10);
  assert.equal(scorePredictionBucket('0-5', 8).points, 3);
  assert.equal(scorePredictionBucket('0-5', 14).points, 0);
  assert.equal(scorePredictionBucket('6-10', 10).points, 10);
  assert.equal(scorePredictionBucket('6-10', 12).points, 3);
  assert.equal(scorePredictionBucket('11+', 15).points, 10);
  assert.equal(scorePredictionBucket('11+', 6).points, 3);
  assert.equal(scorePredictionBucket('11+', 2).points, 0);
});

test('End-to-end API, Auth, RBAC, Predictions, Chat, AI, and WebSocket replay', async () => {
  const { baseUrl, wsUrl, close } = await startTestServer();
  try {
    // 1. Health contract
    const healthRes = await fetch(`${baseUrl}/api/health`);
    assert.equal(healthRes.status, 200);
    assert.deepEqual(await healthRes.json(), { status: 'ok' });

    // 2. Auth signup (must enforce fan role even if role:"admin" is sent)
    const signupRes = await fetch(`${baseUrl}/api/auth/signup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Test Fan',
        email: 'fan@krikbuzz.test',
        password: 'password123',
        role: 'admin',
      }),
    });
    assert.equal(signupRes.status, 201);
    const fanAuth: any = await signupRes.json();
    assert.equal(fanAuth.user.role, 'fan');
    assert.equal('passwordHash' in fanAuth.user, false);
    assert.ok(fanAuth.token);

    // Verify password is stored as a bcrypt hash, never plaintext
    const storedFan = await storage.findUserByEmail('fan@krikbuzz.test');
    assert.ok(storedFan);
    assert.ok(storedFan.passwordHash.startsWith('$2'));
    assert.notEqual(storedFan.passwordHash, 'password123');

    // Duplicate email (case-insensitive) must be rejected (409)
    const dupEmailRes = await fetch(`${baseUrl}/api/auth/signup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Dup Fan', email: 'FAN@KRIKBUZZ.TEST', password: 'password123' }),
    });
    assert.equal(dupEmailRes.status, 409);

    // NoSQL operator injection payload must be rejected (400)
    const injectionRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: { $ne: '' }, password: { $ne: '' } }),
    });
    assert.equal(injectionRes.status, 400);

    // Invalid login
    const badLogin = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'fan@krikbuzz.test', password: 'wrong' }),
    });
    assert.equal(badLogin.status, 401);

    // Valid login
    const okLogin = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'fan@krikbuzz.test', password: 'password123' }),
    });
    assert.equal(okLogin.status, 200);
    const loginBody: any = await okLogin.json();
    assert.equal('passwordHash' in loginBody.user, false);

    // Protected routes reject missing & forged tokens (401)
    assert.equal((await fetch(`${baseUrl}/api/auth/me`)).status, 401);
    assert.equal(
      (await fetch(`${baseUrl}/api/auth/me`, { headers: { Authorization: 'Bearer not-a-valid-jwt' } })).status,
      401
    );
    assert.equal((await fetch(`${baseUrl}/api/admin/overview`)).status, 401);

    // Fan MUST be denied admin endpoints (403)
    const fanSim = await fetch(`${baseUrl}/api/matches/demo/simulate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${fanAuth.token}` },
      body: JSON.stringify({ action: 'step' }),
    });
    assert.equal(fanSim.status, 403);
    const fanOverview = await fetch(`${baseUrl}/api/admin/overview`, {
      headers: { Authorization: `Bearer ${fanAuth.token}` },
    });
    assert.equal(fanOverview.status, 403);

    // Bootstrap first admin
    const adminClaim = await fetch(`${baseUrl}/api/auth/claim-admin`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Admin User', email: 'admin@krikbuzz.test', password: 'adminpassword123' }),
    });
    assert.equal(adminClaim.status, 201);
    const adminAuth: any = await adminClaim.json();
    assert.equal(adminAuth.user.role, 'admin');

    // Authorized admin CAN access /api/admin/overview
    const adminOverview = await fetch(`${baseUrl}/api/admin/overview`, {
      headers: { Authorization: `Bearer ${adminAuth.token}` },
    });
    assert.equal(adminOverview.status, 200);

    // Second claim must be blocked (403)
    const secondClaim = await fetch(`${baseUrl}/api/auth/claim-admin`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Rogue', email: 'rogue@krikbuzz.test', password: 'adminpassword123' }),
    });
    assert.equal(secondClaim.status, 403);

    // 3. Prediction before Over 1 starts
    const pred1 = await fetch(`${baseUrl}/api/matches/demo/predictions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${fanAuth.token}` },
      body: JSON.stringify({ innings: 1, over: 1, bucket: '11+' }),
    });
    assert.equal(pred1.status, 201);

    // Duplicate prediction for same user/over rejected (409)
    const dupPred = await fetch(`${baseUrl}/api/matches/demo/predictions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${fanAuth.token}` },
      body: JSON.stringify({ innings: 1, over: 1, bucket: '0-5' }),
    });
    assert.equal(dupPred.status, 409);

    // 4. WebSocket multi-client live broadcast test
    const receivedA: number[] = [];
    const receivedB: number[] = [];

    const openClient = (since: number, bucket: number[]) =>
      new Promise<WebSocket>((resolve) => {
        const ws = new WebSocket(`${wsUrl}?matchId=demo&since=${since}`);
        ws.on('message', (data) => {
          const parsed = JSON.parse(data.toString());
          if (parsed.type === 'ball') {
            bucket.push(parsed.seq);
          }
        });
        ws.on('open', () => resolve(ws));
      });

    const wsA = await openClient(0, receivedA);
    const wsB = await openClient(0, receivedB);

    // Admin triggers 6 legal deliveries (sixes/fours) to finish Over 1
    for (let i = 0; i < 6; i++) {
      const simRes = await fetch(`${baseUrl}/api/matches/demo/simulate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminAuth.token}` },
        body: JSON.stringify({ action: 'step', outcome: i % 2 === 0 ? 'four' : 'dot' }),
      });
      assert.equal(simRes.status, 200);
    }

    await new Promise((r) => setTimeout(r, 250));
    assert.deepEqual(receivedA, [1, 2, 3, 4, 5, 6]);
    assert.deepEqual(receivedB, [1, 2, 3, 4, 5, 6]);
    wsA.close();
    wsB.close();

    // Prediction for Over 1 MUST now be locked (409)
    const lockedPred = await fetch(`${baseUrl}/api/matches/demo/predictions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminAuth.token}` },
      body: JSON.stringify({ innings: 1, over: 1, bucket: '11+' }),
    });
    assert.equal(lockedPred.status, 409);

    // Leaderboard settled: 3 fours + 3 dots = 12 runs -> "11+" -> fan earned 10 points!
    const lbRes = await fetch(`${baseUrl}/api/matches/demo/leaderboard`);
    const lbData: any = await lbRes.json();
    assert.equal(lbData.leaderboard.length, 1);
    assert.equal(lbData.leaderboard[0].totalPoints, 10);
    assert.equal(lbData.leaderboard[0].correctPredictions, 1);

    // Calling settleOverPredictions again MUST be a no-op (prevents duplicate point awards)
    const duplicateSettleCount = await storage.settleOverPredictions('demo', 1, 1, 1, 12);
    assert.equal(duplicateSettleCount, 0);
    const lbAfterRes = await (await fetch(`${baseUrl}/api/matches/demo/leaderboard`)).json();
    assert.equal(lbAfterRes.leaderboard[0].totalPoints, 10);

    // Reconnect replay test: connect with since=2, expect EXACTLY [3, 4, 5, 6]
    const replayed: number[] = [];
    const wsReplay = await openClient(2, replayed);
    await new Promise((r) => setTimeout(r, 250));
    assert.deepEqual(replayed, [3, 4, 5, 6]);
    wsReplay.close();

    // HTTP ball history contract
    const ballsRes = await fetch(`${baseUrl}/api/matches/demo/balls?since=3`);
    const ballsData: any = await ballsRes.json();
    assert.deepEqual(ballsData.balls.map((b: any) => b.seq), [4, 5, 6]);

    // 5. Chat rate limiting check (exact 5 allowed in 10s, 6th returns 429)
    const burstStatuses = await Promise.all(
      [1, 2, 3, 4, 5, 6].map((i) =>
        fetch(`${baseUrl}/api/matches/demo/chat`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${fanAuth.token}` },
          body: JSON.stringify({ text: `Awesome boundary number ${i}!` }),
        }).then((r) => r.status)
      )
    );
    assert.equal(burstStatuses.filter((s) => s === 201).length, 5, `Expected 5 accepted messages, got: ${burstStatuses}`);
    assert.equal(burstStatuses.filter((s) => s === 429).length, 1, `Expected 1 rate-limited message, got: ${burstStatuses}`);

    // Chat AI moderation check (HTTP 422 on abusive content, never stored in accepted chat)
    const blockedChat = await fetch(`${baseUrl}/api/matches/demo/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminAuth.token}` },
      body: JSON.stringify({ text: 'You are such an idiot player!' }),
    });
    assert.equal(blockedChat.status, 422);
    const chatList: any = await (await fetch(`${baseUrl}/api/matches/demo/chat`)).json();
    assert.ok(!chatList.messages.some((m: any) => m.text.includes('idiot')), 'Blocked message must not be stored');

    // 6. Ask the Match AI contract (score + out-of-scope grounding)
    const askRes = await fetch(`${baseUrl}/api/matches/demo/ask`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ question: 'How many runs have been scored?' }),
    });
    assert.equal(askRes.status, 200);
    const askData: any = await askRes.json();
    assert.ok(typeof askData.answer === 'string' && askData.answer.length > 0);
    assert.ok(askData.answer.includes('12'), `Expected answer to include 12 runs, got: ${askData.answer}`);

    const oosRes = await fetch(`${baseUrl}/api/matches/demo/ask`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ question: 'What is the ticket revenue and weather forecast?' }),
    });
    assert.equal(oosRes.status, 200);
    const oosData: any = await oosRes.json();
    assert.ok(oosData.answer.toLowerCase().includes('not available') || oosData.answer.toLowerCase().includes('unavailable'));

    // 7. Bounded balls limit & Match Analysis
    const limitedRes = await fetch(`${baseUrl}/api/matches/demo/balls?since=0&limit=3`);
    assert.equal(limitedRes.status, 200);
    const limitedData: any = await limitedRes.json();
    assert.deepEqual(limitedData.balls.map((b: any) => b.seq), [4, 5, 6]);

    const analysisRes = await fetch(`${baseUrl}/api/matches/demo/analysis`);
    assert.equal(analysisRes.status, 200);
    const analysisData: any = await analysisRes.json();
    assert.equal(analysisData.phases.length, 3);
    assert.ok(analysisData.topBatters.length >= 1);
    assert.ok(analysisData.topBowlers.length >= 1);

    // 8. Live Fan Poll voting (auth required, idempotent vote switch per user)
    assert.equal(
      (await fetch(`${baseUrl}/api/matches/demo/poll/vote`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ option: 'teamA' }),
      })).status,
      401
    );
    const voteRes = await fetch(`${baseUrl}/api/matches/demo/poll/vote`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${fanAuth.token}` },
      body: JSON.stringify({ option: 'teamA' }),
    });
    assert.equal(voteRes.status, 200);
    const voteData: any = await voteRes.json();
    assert.equal(voteData.poll.totalVotes, 1);
    assert.equal(voteData.poll.userVote, 'teamA');

    // 9. Admin User Management, self-demotion guard & Match Details edit
    assert.equal((await fetch(`${baseUrl}/api/admin/users`)).status, 401);
    assert.equal(
      (await fetch(`${baseUrl}/api/admin/users`, { headers: { Authorization: `Bearer ${fanAuth.token}` } })).status,
      403
    );
    const usersRes = await fetch(`${baseUrl}/api/admin/users`, {
      headers: { Authorization: `Bearer ${adminAuth.token}` },
    });
    assert.equal(usersRes.status, 200);
    const usersData: any = await usersRes.json();
    assert.equal(usersData.users.length, 2);
    assert.ok(usersData.users.every((u: any) => !('passwordHash' in u)));

    const selfDemoteRes = await fetch(`${baseUrl}/api/admin/users/${adminAuth.user.id}/role`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminAuth.token}` },
      body: JSON.stringify({ role: 'fan' }),
    });
    assert.equal(selfDemoteRes.status, 400);

    const editMatchRes = await fetch(`${baseUrl}/api/admin/matches/demo`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminAuth.token}` },
      body: JSON.stringify({ title: 'Champions T20 Demo', venue: 'Chinnaswamy Stadium' }),
    });
    assert.equal(editMatchRes.status, 200);
    const editMatchData: any = await editMatchRes.json();
    assert.equal(editMatchData.match.title, 'Champions T20 Demo');

    // 10. Logout & unknown API 404
    const logoutRes = await fetch(`${baseUrl}/api/auth/logout`, { method: 'POST' });
    assert.equal(logoutRes.status, 200);
    assert.deepEqual(await logoutRes.json(), { ok: true });

    const notFoundRes = await fetch(`${baseUrl}/api/unknown-endpoint`);
    assert.equal(notFoundRes.status, 404);
    assert.deepEqual(await notFoundRes.json(), { error: 'API endpoint not found' });
  } finally {
    await close();
  }
});
