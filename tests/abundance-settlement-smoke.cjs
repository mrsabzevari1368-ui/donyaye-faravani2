const fs = require('fs');
const vm = require('vm');
const path = require('path');
const assert = require('assert');

const serverPath = path.join(__dirname, '..', 'server', 'server.js');
const serverSource = fs.readFileSync(serverPath, 'utf8');
const start = serverSource.indexOf('async function settleAbundanceSession(');
const end = serverSource.indexOf('\nasync function settleAllAbundanceGames()', start);
assert(start >= 0 && end > start, 'Could not locate the production settlement function');

const productionFunction = serverSource.slice(start, end).trim();
const settleAbundanceSession = vm.runInNewContext('(' + productionFunction + ')', { BigInt });

function makeClient({ today, session, days, ledger, walletCredits = [] }) {
  let nextDayId = Math.max(0, ...days.map(day => Number(day.id))) + 1;
  const state = {
    today,
    session: { ...session },
    days: days.map(day => ({ ...day })),
    ledger: ledger.map(entry => ({ ...entry })),
    walletCredits: walletCredits.map(credit => ({ ...credit }))
  };

  const client = {
    async query(sql, values = []) {
      const q = String(sql).replace(/\s+/g, ' ').trim().toLowerCase();
      if (q === 'begin' || q === 'commit' || q === 'rollback') return { rows: [], rowCount: 0 };

      if (q.includes("select * from abundance_game_sessions") && q.includes("status='active'")) {
        return state.session.status === 'active'
          ? { rows: [{ ...state.session }], rowCount: 1 }
          : { rows: [], rowCount: 0 };
      }
      if (q.includes("select (now() at time zone 'asia/tehran')::date::text as today")) {
        return { rows: [{ today: state.today }], rowCount: 1 };
      }
      if (q.startsWith('select * from abundance_game_days') && q.includes('for update')) {
        const day = state.days.find(item =>
          String(item.session_id) === String(values[0]) &&
          Number(item.day_number) === Number(values[1])
        );
        return { rows: day ? [{ ...day }] : [], rowCount: day ? 1 : 0 };
      }
      if (q.startsWith('update abundance_game_days d set spent_amount=')) {
        const day = state.days.find(item => String(item.id) === String(values[0]));
        if (!day) return { rows: [], rowCount: 0 };
        day.spent_amount = state.ledger
          .filter(item => String(item.day_id) === String(day.id) && item.entry_type === 'spend')
          .reduce((sum, item) => sum + BigInt(item.amount), 0n).toString();
        return { rows: [{ spent_amount: day.spent_amount }], rowCount: 1 };
      }
      if (q.startsWith("update abundance_game_days set status='failed'")) {
        const day = state.days.find(item => String(item.id) === String(values[0]));
        if (day) day.status = 'failed';
        return { rows: [], rowCount: day ? 1 : 0 };
      }
      if (q.startsWith("update abundance_game_days set status='completed'")) {
        const day = state.days.find(item => String(item.id) === String(values[0]));
        if (day) day.status = 'completed';
        return { rows: [], rowCount: day ? 1 : 0 };
      }
      if (q.startsWith("update abundance_game_sessions set status='failed'")) {
        state.session.status = 'failed';
        return { rows: [], rowCount: 1 };
      }
      if (q.startsWith("update abundance_game_sessions set status='completed'")) {
        state.session.status = 'completed';
        return { rows: [], rowCount: 1 };
      }
      if (q.includes("select ($1::date + interval '1 day')::date::text as d")) {
        const date = new Date(String(values[0]) + 'T00:00:00Z');
        date.setUTCDate(date.getUTCDate() + 1);
        return { rows: [{ d: date.toISOString().slice(0, 10) }], rowCount: 1 };
      }
      if (q.startsWith('insert into abundance_game_days')) {
        const [sessionId, dayNumber, localDate, allocation] = values;
        let day = state.days.find(item =>
          String(item.session_id) === String(sessionId) && Number(item.day_number) === Number(dayNumber)
        );
        if (!day) {
          day = {
            id: nextDayId++, session_id: sessionId, day_number: Number(dayNumber),
            local_date: localDate, allocated_amount: String(allocation),
            spent_amount: '0', status: 'open'
          };
          state.days.push(day);
        }
        return { rows: [{ id: day.id }], rowCount: 1 };
      }
      if (q.startsWith('insert into abundance_game_ledger')) {
        const [userId, sessionId, dayId, amount, key, description] = values;
        const entryType = 'daily_credit';
        const exists = state.ledger.some(item =>
          String(item.session_id) === String(sessionId) && item.idempotency_key === key
        );
        if (!exists) state.ledger.push({
          id: state.ledger.length + 1, user_id: userId, session_id: sessionId,
          day_id: dayId, entry_type: entryType, amount: String(amount),
          idempotency_key: key, description
        });
        return { rows: [], rowCount: exists ? 0 : 1 };
      }
      if (q.startsWith('insert into abundance_wallet_credits')) {
        const [userId, sessionId, dayId, dayNumber, amount, localDate] = values;
        const exists = state.walletCredits.some(item =>
          String(item.session_id) === String(sessionId) && Number(item.day_number) === Number(dayNumber)
        );
        if (!exists) state.walletCredits.push({
          id: state.walletCredits.length + 1, user_id: userId, session_id: sessionId,
          day_id: dayId, day_number: Number(dayNumber), amount: String(amount), local_date: localDate
        });
        return { rows: [], rowCount: exists ? 0 : 1 };
      }
      if (q.startsWith('update abundance_game_sessions set current_day=')) {
        state.session.current_day = Number(values[1]);
        state.session.last_settled_local_date = values[2];
        return { rows: [], rowCount: 1 };
      }
      if (q.startsWith('select id,day_number,allocated_amount,local_date from abundance_game_days')) {
        const day = state.days.find(item =>
          String(item.session_id) === String(values[0]) && Number(item.day_number) === Number(values[1])
        );
        return { rows: day ? [{ ...day }] : [], rowCount: day ? 1 : 0 };
      }

      throw new Error('Unhandled SQL in settlement test: ' + q);
    }
  };
  return { client, state };
}

async function run() {
  const fullDay = makeClient({
    today: '2027-01-02',
    session: { id: 7, user_id: 9, status: 'active', current_day: 1, duration_days: 30, base_amount: '100' },
    days: [{ id: 11, session_id: 7, day_number: 1, local_date: '2027-01-01', allocated_amount: '100', spent_amount: '0', status: 'open' }],
    ledger: [{ id: 1, user_id: 9, session_id: 7, day_id: 11, entry_type: 'spend', amount: '100', idempotency_key: 'spend:day1' }],
    walletCredits: [{ id: 1, user_id: 9, session_id: 7, day_id: 11, day_number: 1, amount: '100', local_date: '2027-01-01' }]
  });

  await settleAbundanceSession(fullDay.client, 9, true);
  assert.equal(fullDay.state.session.status, 'active');
  assert.equal(Number(fullDay.state.session.current_day), 2);
  const day2 = fullDay.state.days.find(day => Number(day.day_number) === 2);
  assert.ok(day2, 'Day 2 must be created');
  assert.equal(day2.local_date, '2027-01-02');
  assert.equal(String(day2.allocated_amount), '200', 'Day 2 allocation must be base amount × day number');
  assert.equal(String(day2.spent_amount), '0');
  assert.equal(fullDay.state.ledger.filter(item => item.idempotency_key === 'credit:2').length, 1);
  assert.equal(fullDay.state.walletCredits.filter(item => Number(item.day_number) === 2).length, 1);

  // Repeated status/scheduler calls on the same date must not duplicate day-2 credits.
  await settleAbundanceSession(fullDay.client, 9, true);
  assert.equal(fullDay.state.days.filter(day => Number(day.day_number) === 2).length, 1);
  assert.equal(fullDay.state.ledger.filter(item => item.idempotency_key === 'credit:2').length, 1);
  assert.equal(fullDay.state.walletCredits.filter(item => Number(item.day_number) === 2).length, 1);

  const deferredDay = makeClient({
    today: '2027-01-02',
    session: { id: 9, user_id: 11, status: 'active', current_day: 1, duration_days: 30, base_amount: '100' },
    days: [{ id: 31, session_id: 9, day_number: 1, local_date: '2027-01-01', allocated_amount: '100', spent_amount: '0', status: 'open' }],
    ledger: []
  });
  // The background scheduler must leave an incomplete day open for queued offline sync.
  await settleAbundanceSession(deferredDay.client, 11, true, true);
  assert.equal(deferredDay.state.session.status, 'active');
  assert.equal(deferredDay.state.days[0].status, 'open');
  assert.equal(Number(deferredDay.state.session.current_day), 1);
  deferredDay.state.ledger.push({
    id: 3, user_id: 11, session_id: 9, day_id: 31, entry_type: 'spend',
    amount: '100', idempotency_key: 'offline:pending-day1'
  });
  // The foreground status request settles after queued expenses have synced.
  await settleAbundanceSession(deferredDay.client, 11, true, false);
  assert.equal(Number(deferredDay.state.session.current_day), 2);
  assert.equal(String(deferredDay.state.days.find(day => Number(day.day_number) === 2).allocated_amount), '200');

  const spendRouteStart = serverSource.indexOf("app.post('/api/abundance/spend'");
  const spendRouteEnd = serverSource.indexOf('\n\n// Edit a purchase', spendRouteStart);
  const spendRoute = serverSource.slice(spendRouteStart, spendRouteEnd > spendRouteStart ? spendRouteEnd : spendRouteStart + 9000);
  assert.ok(spendRoute.includes('const offlinePending = Boolean(idempotencyKey && localDate);'));
  assert.ok(spendRoute.includes('if (!offlinePending) await settleAbundanceSession(client,req.user.id,true);'));
  const idempotencyIndex = spendRoute.indexOf('const prior = await client.query');
  const dayLookupIndex = spendRoute.indexOf('const dr = offlinePending');
  assert.ok(idempotencyIndex >= 0 && idempotencyIndex < dayLookupIndex,
    'Offline retries must be idempotent even after their original day is closed');
  assert.ok(spendRoute.includes("local_date=$2 AND status='open'"));
  assert.ok(serverSource.includes('settleAbundanceSession(client, row.user_id, true, true)'),
    'The background scheduler must defer incomplete-day failure');
  assert.ok(spendRoute.includes('if (requestedSessionId && String(game.id) !== requestedSessionId)'),
    'Offline expenses must remain attached to their original session');
  const appSource = fs.readFileSync(path.join(__dirname, '..', 'app', 'src', 'main', 'assets', 'app.js'), 'utf8');
  assert.ok(appSource.includes('sessionId:item.sessionId'), 'The client must send the original session ID');
  assert.ok(appSource.includes('const pendingSynced=await flushAbundancePending();'),
    'The client must flush queued expenses before loading authoritative status');

  const incompleteDay = makeClient({
    today: '2027-01-02',
    session: { id: 8, user_id: 10, status: 'active', current_day: 1, duration_days: 30, base_amount: '100' },
    days: [{ id: 21, session_id: 8, day_number: 1, local_date: '2027-01-01', allocated_amount: '100', spent_amount: '100', status: 'open' }],
    ledger: [{ id: 2, user_id: 10, session_id: 8, day_id: 21, entry_type: 'spend', amount: '99', idempotency_key: 'spend:day1' }]
  });
  await settleAbundanceSession(incompleteDay.client, 10, true);
  assert.equal(incompleteDay.state.session.status, 'failed', 'An under-spent day must fail');
  assert.equal(incompleteDay.state.days.some(day => Number(day.day_number) === 2), false, 'A failed run must not receive day-2 budget');

  console.log('ABUNDANCE_SETTLEMENT_REGRESSION_PASS');
}

run().catch(error => {
  console.error(error);
  process.exit(1);
});
