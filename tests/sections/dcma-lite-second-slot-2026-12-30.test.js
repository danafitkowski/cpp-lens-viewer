// @vitest-environment happy-dom
//
// DCMA Lite, #12's pin (2026-12-30). CPP's definition as changed on 29 December
// 2026 reads the completion's pin in its PRIMARY constraint slot only. P6 reads
// a Mandatory Start or Mandatory Finish in the second slot as a floor, which
// logic can push past, so only a recalculation can test that completion. Nor
// does the primary slot pin work under way (an actual start, and not complete),
// or a Mandatory Finish on work not started whose expected finish is in force
// (the CPM engine's rules SL, UW and XP, as CPP's validator reads them). This
// screen does not recalculate: such a completion reads NOT SCORED with the
// reason it gives any completion it cannot test, and only the certain cases
// FAIL. Before, the pin was read in either slot, on work under way and under an
// expected finish, and each such completion read FAIL; the twins read as they
// did.
//
// The cases follow CPP's validator tests, on the same schedule: data date
// Friday 24 April 2026, A00 -> A10 -> A20 -> A30, all Finish-to-Start, A30 the
// completion, its forecast finish Monday 11 May 08:00. #13 is not scored here
// by scope, whatever the pin.
//
// Every XER here is built inline as text and parsed with the real parser.
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseXer } from '@criticalpathpartners/lens-parser';
import { computeMetrics, NOT_SCORED } from '../../src/sections/dcma-lite.js';

const TAB = '\t';
const EIGHT = '(0||0(s|08:00|f|16:00)())';
function monFri(slot) {
  let body = '';
  for (let d = 1; d <= 7; d++) body += `(0||${d}()(${d >= 2 && d <= 6 ? slot : ''}))`;
  return `(0||CalendarData()((0||DaysOfWeek()(${body}))(0||Exceptions()())))`;
}

const PROJECT_FIELDS = ['proj_id', 'proj_short_name', 'last_recalc_date', 'plan_end_date', 'clndr_id'];
const CAL_FIELDS = ['clndr_id', 'clndr_name', 'day_hr_cnt', 'week_hr_cnt', 'default_flag', 'clndr_data'];
const TASK_FIELDS = ['task_id', 'proj_id', 'task_code', 'task_name', 'clndr_id', 'status_code', 'task_type',
  'target_drtn_hr_cnt', 'remain_drtn_hr_cnt', 'total_float_hr_cnt', 'cstr_type', 'cstr_date', 'cstr_type2',
  'cstr_date2', 'expect_end_date', 'target_start_date', 'target_end_date', 'act_start_date', 'act_end_date',
  'early_start_date', 'early_end_date'];
const REL_FIELDS = ['task_pred_id', 'task_id', 'pred_task_id', 'pred_type', 'lag_hr_cnt'];
const OPTION_FIELDS = ['schedoptions_id', 'proj_id', 'sched_use_expect_end_flag'];

const DEADLINE = '2026-05-07 16:00';        // Thursday 7 May: a working day before A30's forecast finish
const EARLY_START = '2026-04-22 08:00';     // a start date on A30's actual start
const EXPECTED = '2026-05-12 16:00';        // Tuesday 12 May: A30's expected finish
// A30 in progress: an actual start of Wednesday 22 April, before the data date, 8 hours left.
const STARTED = { task_type: 'TT_Task', status_code: 'TK_Active', act_start_date: '2026-04-22 08:00',
  remain_drtn_hr_cnt: '8', target_drtn_hr_cnt: '24' };
const NOT_STARTED = { task_type: 'TT_Task', remain_drtn_hr_cnt: '8', target_drtn_hr_cnt: '8' };

function task(task_id, task_code, extra = {}) {
  return {
    task_id: String(task_id), proj_id: '1', task_code, task_name: `Activity ${task_code}`, clndr_id: 'C8',
    status_code: 'TK_NotStart', task_type: 'TT_Task', target_drtn_hr_cnt: '40', remain_drtn_hr_cnt: '40',
    total_float_hr_cnt: '40', cstr_type: '', cstr_date: '', cstr_type2: '', cstr_date2: '', expect_end_date: '',
    target_start_date: '2026-04-27 08:00', target_end_date: '2026-05-01 16:00', act_start_date: '',
    act_end_date: '', early_start_date: '2026-04-27 08:00', early_end_date: '2026-05-01 16:00',
    ...extra
  };
}

function table(name, fields, rows) {
  const cells = r => fields.map(f => r[f] == null ? '' : String(r[f]));
  return [['%T', name], ['%F', ...fields], ...rows.map(r => ['%R', ...cells(r)])];
}

/**
 * The validator tests' _chain() with A30's fields set. `options`: the SCHEDOPTIONS rows, or null for no
 * table; `done`: every activity finished (an as-built).
 */
function chain(a30 = {}, { options = null, done = false } = {}) {
  const finished = (start, end) => done
    ? { status_code: 'TK_Complete', remain_drtn_hr_cnt: '0', total_float_hr_cnt: '0', act_start_date: start,
        act_end_date: end, early_start_date: '', early_end_date: '' }
    : {};
  const tasks = [
    task(1, 'A00', { task_type: 'TT_Mile', target_drtn_hr_cnt: '0', remain_drtn_hr_cnt: '0',
      target_start_date: '2026-04-27 08:00', target_end_date: '2026-04-27 08:00',
      early_start_date: '2026-04-27 08:00', early_end_date: '2026-04-27 08:00',
      ...finished('2026-04-27 08:00', '2026-04-27 08:00') }),
    task(2, 'A10', finished('2026-04-27 08:00', '2026-05-01 16:00')),
    task(3, 'A20', { target_start_date: '2026-05-04 08:00', target_end_date: '2026-05-08 16:00',
      early_start_date: '2026-05-04 08:00', early_end_date: '2026-05-08 16:00',
      ...finished('2026-05-04 08:00', '2026-05-08 16:00') }),
    task(4, 'A30', { task_type: 'TT_FinMile', target_drtn_hr_cnt: '0', remain_drtn_hr_cnt: '0',
      target_start_date: '2026-05-11 08:00', target_end_date: '2026-05-11 08:00',
      early_start_date: '2026-05-11 08:00', early_end_date: '2026-05-11 08:00',
      ...finished('2026-05-11 08:00', '2026-05-11 08:00'), ...a30 })
  ];
  const rels = [1, 2, 3].map(i => ({ task_pred_id: String(i), task_id: String(i + 1), pred_task_id: String(i),
    pred_type: 'PR_FS', lag_hr_cnt: '0' }));
  const lines = [
    ['ERMHDR', '23.12', '2026-12-30', 'Project', 'admin', 'admin', 'db', 'Project Management', 'USD'],
    ...table('PROJECT', PROJECT_FIELDS, [{ proj_id: '1', proj_short_name: 'SYN', last_recalc_date: '2026-04-24 00:00',
      plan_end_date: '2026-05-15 16:00', clndr_id: 'C8' }]),
    ...(options
      ? table('SCHEDOPTIONS', OPTION_FIELDS, options.map((o, i) => ({ schedoptions_id: String(i + 1), ...o })))
      : []),
    ...table('CALENDAR', CAL_FIELDS, [{ clndr_id: 'C8', clndr_name: 'C8', day_hr_cnt: '8', week_hr_cnt: '40',
      default_flag: 'Y', clndr_data: monFri(EIGHT) }]),
    ...table('TASK', TASK_FIELDS, tasks),
    ...table('TASKPRED', REL_FIELDS, rels),
    ['%E']
  ];
  return parseXer(lines.map(l => l.join(TAB)).join('\r\n') + '\r\n');
}

/** "Use Expected Finish Dates" filed as `flag` for the project; undefined: no SCHEDOPTIONS table. */
function flag(f) {
  return f === undefined ? null : [{ proj_id: '1', sched_use_expect_end_flag: f }];
}

function row(model, nameRe) {
  return computeMetrics(model).metrics.find(m => nameRe.test(m.name));
}

const NOT_RECALCULATED = 'the test adds a delay and recalculates the schedule, and this viewer does not recalculate.';

/** #12 read NOT SCORED with the reason any completion this screen cannot test gives, and #13 not scored by scope. */
function notTested(model) {
  const twelve = row(model, /^Critical Path Test/);
  expect(twelve.status, twelve.result).toBe(NOT_SCORED);
  expect(twelve.result).toContain(NOT_RECALCULATED);
  expect(twelve.result).not.toMatch(/held by|Fails/);
  expect([twelve.num, twelve.den]).toEqual([null, null]);
  const thirteen = row(model, /^CPLI/);
  expect(thirteen.status).toBe(NOT_SCORED);
  expect(thirteen.result).toContain('which this viewer does not calculate');
}

function held(model, name) {
  const twelve = row(model, /^Critical Path Test/);
  expect(twelve.status, twelve.result).toBe('FAIL');
  expect(twelve.result).toContain(`the completion activity A30 is held by a ${name} constraint`);
  expect(row(model, /^CPLI/).status).toBe(NOT_SCORED);
}

// -----------------------------------------------------------------------------
// 1. The second slot is a floor, not a pin
// -----------------------------------------------------------------------------
describe('1. a Mandatory in the completion\'s second slot is a floor, not a pin', () => {
  it('a dated Mandatory Finish in the second slot, a working day before its logic finish: NOT SCORED', () => {
    notTested(chain({ cstr_type2: 'CS_MANDFIN', cstr_date2: DEADLINE }));
  });

  it('a Mandatory Start in the second slot: NOT SCORED', () => {
    notTested(chain({ cstr_type2: 'CS_MANDSTART', cstr_date2: DEADLINE }));
  });

  it('a finished completion with a Mandatory Finish in the second slot: NOT SCORED, the reason of any other', () => {
    const model = chain({ cstr_type2: 'CS_MANDFIN', cstr_date2: DEADLINE }, { done: true });
    const twelve = row(model, /^Critical Path Test/);
    expect(twelve.status, twelve.result).toBe(NOT_SCORED);
    expect(twelve.result).toContain(NOT_RECALCULATED);
    expect(twelve.result).not.toContain('no longer applies');
  });

  it('twin, unchanged: a Mandatory Finish in the PRIMARY slot still FAILS', () => {
    held(chain({ cstr_type: 'CS_MANDFIN', cstr_date: DEADLINE }), 'Mandatory Finish');
  });

  it('twin, unchanged: #5 still counts a Mandatory in either slot', () => {
    const second = row(chain({ ...NOT_STARTED, cstr_type2: 'CS_MANDFIN', cstr_date2: DEADLINE }), /^Hard Constraints/);
    const first = row(chain({ ...NOT_STARTED, cstr_type: 'CS_MANDFIN', cstr_date: DEADLINE }), /^Hard Constraints/);
    for (const r of [second, first]) {
      expect(r.count).toContain('1 of 3 incomplete activities');
      expect([r.num, r.den]).toEqual([1, 3]);
    }
  });
});

// -----------------------------------------------------------------------------
// 2. Rule UW: a Mandatory in the primary slot of work under way does not pin
// -----------------------------------------------------------------------------
describe('2. rule UW: a primary Mandatory on work under way does not pin the completion', () => {
  const UW_FIRST_SLOT = {
    'a Mandatory Start, then Finish On or Before': { cstr_type: 'CS_MANDSTART', cstr_date: EARLY_START,
      cstr_type2: 'CS_MEOB', cstr_date2: DEADLINE },
    'a Mandatory Finish, then Finish On or Before': { cstr_type: 'CS_MANDFIN', cstr_date: '2026-05-12 16:00',
      cstr_type2: 'CS_MEOB', cstr_date2: DEADLINE },
    'a Mandatory Finish alone': { cstr_type: 'CS_MANDFIN', cstr_date: DEADLINE }
  };
  for (const [name, slots] of Object.entries(UW_FIRST_SLOT)) {
    it(`A30 started, ${name}: NOT SCORED`, () => {
      notTested(chain({ ...STARTED, ...slots }));
    });
  }

  it('the same with an expected finish filed and the option on: rule UW, NOT SCORED', () => {
    notTested(chain({ ...STARTED, cstr_type: 'CS_MANDFIN', cstr_date: DEADLINE, expect_end_date: EXPECTED },
      { options: flag('Y') }));
  });

  it('twin, unchanged: a finished completion keeps the words that its pin no longer applies', () => {
    const twelve = row(chain({ cstr_type: 'CS_MANDFIN', cstr_date: DEADLINE }, { done: true }), /^Critical Path Test/);
    expect(twelve.status, twelve.result).toBe(NOT_SCORED);
    expect(twelve.result).toContain('the completion activity A30 is complete');
    expect(twelve.result).toContain('its Mandatory Finish constraint no longer applies');
  });
});

// -----------------------------------------------------------------------------
// 3. Rule XP: a primary Mandatory Finish under an expected finish in force
// -----------------------------------------------------------------------------
describe('3. rule XP: a primary Mandatory Finish under an expected finish in force does not pin', () => {
  const xp = (f, extra = {}) => chain({ ...NOT_STARTED, cstr_type: 'CS_MANDFIN', cstr_date: DEADLINE,
    expect_end_date: EXPECTED, ...extra }, { options: flag(f) });

  for (const [name, f] of [['the option on', 'Y'], ['the flag blank', ''], ['no SCHEDOPTIONS table', undefined]]) {
    it(`a task, ${name}: NOT SCORED`, () => {
      notTested(xp(f));
    });
  }

  it('a finish milestone too: NOT SCORED', () => {
    notTested(chain({ cstr_type: 'CS_MANDFIN', cstr_date: DEADLINE, expect_end_date: EXPECTED },
      { options: flag('Y') }));
  });

  const KEEPS_THE_PIN = {
    'the option off': ['Mandatory Finish', xp('N')],
    'the option off, filed in lower case': ['Mandatory Finish', xp('n')],
    'no expected finish': ['Mandatory Finish', xp('Y', { expect_end_date: '' })],
    'an expected finish that is not a date': ['Mandatory Finish', xp('Y', { expect_end_date: 'soon' })],
    'As Late As Possible in the second slot': ['Mandatory Finish', xp('Y', { cstr_type2: 'CS_ALAP' })],
    'a start milestone': ['Mandatory Finish', xp('Y', { task_type: 'TT_Mile' })],
    'a Mandatory Start': ['Mandatory Start', xp('Y', { cstr_type: 'CS_MANDSTART', cstr_date: '2026-05-08 08:00' })]
  };
  for (const [name, [pin, model]] of Object.entries(KEEPS_THE_PIN)) {
    it(`twin, unchanged: ${name} still FAILS`, () => {
      held(model, pin);
    });
  }

  it("the option is read from the scored project's SCHEDOPTIONS row, else the table's first", () => {
    const rows = (mine, other) => [{ proj_id: '2', sched_use_expect_end_flag: other },
      { proj_id: '1', sched_use_expect_end_flag: mine }];
    const at = options => chain({ ...NOT_STARTED, cstr_type: 'CS_MANDFIN', cstr_date: DEADLINE,
      expect_end_date: EXPECTED }, { options });
    notTested(at(rows('Y', 'N')));
    held(at(rows('N', 'Y')), 'Mandatory Finish');
    held(at([{ proj_id: '9', sched_use_expect_end_flag: 'N' }, { proj_id: '8', sched_use_expect_end_flag: 'Y' }]),
      'Mandatory Finish');
  });
});

// -----------------------------------------------------------------------------
// 4. The shared parity fixtures
// -----------------------------------------------------------------------------
describe('4. the parity fixtures', () => {
  const FIX = join(dirname(fileURLToPath(import.meta.url)), '..', 'fixtures', 'dcma_parity');
  const load = name => parseXer(readFileSync(join(FIX, name), 'utf-8'), { filename: name });

  it("p30_second_slot_mandatory: the second-slot Mandatory Finish is a floor, so #12 reads NOT SCORED", () => {
    notTested(load('p30_second_slot_mandatory.xer'));
  });

  it('twin, unchanged: p5_mandatory, a primary Mandatory Finish, still FAILS', () => {
    const twelve = row(load('p5_mandatory.xer'), /^Critical Path Test/);
    expect(twelve.status, twelve.result).toBe('FAIL');
    expect(twelve.result).toContain('is held by a Mandatory Finish constraint');
  });
});
