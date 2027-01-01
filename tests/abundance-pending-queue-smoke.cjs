const fs = require('fs');
const vm = require('vm');
const path = require('path');
const assert = require('assert');

const appPath = path.join(__dirname, '..', 'app', 'src', 'main', 'assets', 'app.js');
const source = fs.readFileSync(appPath, 'utf8');
const start = source.indexOf('async function flushAbundancePending(){');
const end = source.indexOf('\nasync function editAbundanceExpense', start);
assert(start >= 0 && end > start, 'Could not locate production pending-sync function');
const productionFunction = source.slice(start, end).trim();

function setup(api) {
  let queue = [{
    id: 'local-test-0001',
    sessionId: '77',
    amount: '100',
    description: 'test purchase',
    localDate: '2027-01-01'
  }];
  const game = {
    id: '77',
    status: 'active',
    spent: '0',
    dailyAmount: '100',
    days: [{ day_number: 1, spent_amount: '0' }],
    ledger: []
  };
  const context = {
    token: 'test-token',
    currentUser: { id: 5 },
    getAbundancePending: () => queue.slice(),
    setAbundancePending: items => { queue = items.slice(); },
    getAb: () => game,
    data: { abundanceGame: game },
    store: { set: () => {} },
    api,
    toast: () => {},
    console: { warn: () => {} }
  };
  const fn = vm.runInNewContext('(' + productionFunction + ')', context);
  return { fn, game, getQueue: () => queue };
}

(async () => {
  const missingData = setup(async () => ({ data: {} }));
  assert.strictEqual(await missingData.fn(), false,
    'Missing server spend data must block day settlement');
  assert.strictEqual(missingData.getQueue().length, 1,
    'Unresolved purchase must remain queued');

  const rejected = setup(async () => {
    const error = new Error('server rejected queued purchase');
    error.status = 409;
    throw error;
  });
  assert.strictEqual(await rejected.fn(), false,
    'A rejected queued purchase must block day settlement');
  assert.strictEqual(rejected.getQueue().length, 1,
    'Rejected purchase must remain queued');

  const synced = setup(async () => ({
    data: {
      spent: '100',
      dailyBudget: '100',
      remaining: '0',
      currentDay: 1,
      ledger: { id: 9, entry_type: 'spend', amount: '100', description: 'test purchase' }
    }
  }));
  assert.strictEqual(await synced.fn(), true,
    'Fully synchronized pending purchase should allow settlement');
  assert.strictEqual(synced.getQueue().length, 0,
    'Successfully synchronized purchase must be removed from queue');
  assert.strictEqual(synced.game.spent, '100',
    'Local active game must reflect authoritative server spend');

  console.log('ABUNDANCE_PENDING_QUEUE_PASS');
})().catch(error => {
  console.error(error);
  process.exit(1);
});
