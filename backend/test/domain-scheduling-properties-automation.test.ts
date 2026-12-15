import assert from "node:assert/strict";
import test from "node:test";
import { evaluateConditions } from "../src/modules/automation/service.js";
import type { RuleCondition } from "../src/modules/automation/service.js";
import { scenarioImpact } from "../src/modules/future-discovery/service.js";
import type { Property } from "../src/modules/knowledge/properties.js";
import { evaluate, properties, valueIssue } from "../src/modules/knowledge/properties.js";
import { civilInstant, expandRecurrence } from "../src/modules/scheduling/time.js";

for (const [isoInput, tz, expectedUtc] of [
  ["2026-01-15T09:00:00", "UTC", "2026-01-15T09:00:00.000Z"],
  ["2026-01-15T09:00:00", "America/New_York", "2026-01-15T14:00:00.000Z"],
  ["2026-07-15T09:00:00", "America/New_York", "2026-07-15T13:00:00.000Z"],
  ["2026-01-15T09:00:00", "Asia/Kolkata", "2026-01-15T03:30:00.000Z"],
  ["2026-06-15T09:00:00", "Asia/Tokyo", "2026-06-15T00:00:00.000Z"],
] as const) {
  test(`civilInstant maps ${isoInput} in ${tz} -> ${expectedUtc}`, () => {
    assert.equal(civilInstant(isoInput, tz), expectedUtc);
  });
}

for (const invalidCall of [
  ["2026-03-08T02:30:00", "America/New_York"],
  ["2026-11-01T01:30:00", "America/New_York"],
  ["2026-06-15T09:00:00", "Invalid/Zone_XYZ"],
  ["not-a-timestamp", "UTC"],
] as const) {
  test(`civilInstant rejects DST gap/ambiguous/invalid ${invalidCall[0]} (${invalidCall[1]})`, () => {
    assert.throws(() => civilInstant(invalidCall[0], invalidCall[1]));
  });
}

test("expandRecurrence expands daily, weekly, and monthly rules bounded <= 366 occurrences", () => {
  const daily = expandRecurrence("DTSTART:20260307T090000\nRRULE:FREQ=DAILY;COUNT=3", "America/New_York");
  assert.equal(daily.length, 3);
  assert.equal(daily[0], "2026-03-07T14:00:00.000Z");
  assert.equal(daily[1], "2026-03-08T13:00:00.000Z");
  assert.equal(daily[2], "2026-03-09T13:00:00.000Z");

  const monthly = expandRecurrence("DTSTART:20260131T100000Z\nRRULE:FREQ=MONTHLY;COUNT=3", "UTC");
  assert.equal(monthly.length, 3);
});

for (const badRrule of [
  "RRULE:FREQ=DAILY",
  "DTSTART:20260101T090000\nRRULE:FREQ=DAILY",
  "DTSTART:20260101T090000\nRRULE:FREQ=DAILY;COUNT=1001",
  "DTSTART:20260101T090000\nRRULE:FREQ=MINUTELY;COUNT=5",
]) {
  test(`expandRecurrence rejects unbounded/unsupported rule ${badRrule.replace(/\n/g, "|")}`, () => {
    assert.throws(() => expandRecurrence(badRrule, "UTC"));
  });
}

const pHours = "11111111-1111-4111-8111-111111111111";
const pRate = "22222222-2222-4222-8222-222222222222";
const pCost = "33333333-3333-4333-8333-333333333333";
const pStatus = "44444444-4444-4444-8444-444444444444";
const pFlag = "55555555-5555-4555-8555-555555555555";
const pDate = "66666666-6666-4666-8666-666666666666";

test("properties() validates select options and formula dependency cycles", () => {
  const defs = properties([
    { id: pHours, name: "Hours", type: "number" },
    { id: pRate, name: "Rate", type: "number" },
    { id: pCost, name: "Total", type: "formula", formula: { operator: "multiply", left: pHours, right: pRate } },
    { id: pStatus, name: "Stage", type: "select", options: ["todo", "doing", "done"] },
    { id: pFlag, name: "Billable", type: "boolean" },
    { id: pDate, name: "Due", type: "date" },
  ]);
  assert.equal(defs.length, 6);

  const okEval = evaluate(defs, { [pHours]: 5, [pRate]: 120, [pStatus]: "doing", [pFlag]: true, [pDate]: "2026-12-01" });
  assert.equal(okEval.values[pCost], 600);
  assert.equal(okEval.repairs.length, 0);

  const divDefs = properties([
    { id: pHours, name: "A", type: "number" },
    { id: pRate, name: "B", type: "number" },
    { id: pCost, name: "Ratio", type: "formula", formula: { operator: "divide", left: pHours, right: pRate } },
  ]);
  const zeroEval = evaluate(divDefs, { [pHours]: 10, [pRate]: 0 });
  assert.equal(zeroEval.values[pCost], null);
  assert.equal(zeroEval.repairs.length, 1);

  assert.throws(() =>
    properties([
      { id: pHours, name: "A", type: "formula", formula: { operator: "add", left: pRate, right: pRate } },
      { id: pRate, name: "B", type: "formula", formula: { operator: "add", left: pHours, right: pHours } },
    ]),
  );
});

const badPropertyValues: Array<[Property, unknown]> = [
  [{ id: pHours, name: "N", type: "number", options: [], formula: null }, "not-num"],
  [{ id: pHours, name: "N", type: "number", options: [], formula: null }, Number.NaN],
  [{ id: pFlag, name: "B", type: "boolean", options: [], formula: null }, "true"],
  [{ id: pDate, name: "D", type: "date", options: [], formula: null }, "2026-02-30"],
  [{ id: pStatus, name: "S", type: "select", options: ["a", "b"], formula: null }, "c"],
];

for (const [propDef, badVal] of badPropertyValues) {
  test(`valueIssue flags invalid value for type=${propDef.type}`, () => {
    assert.ok(valueIssue(propDef, badVal) !== null);
  });
}

for (const [conditions, target, expectMatch] of [
  [[], { priority: "normal" }, true],
  [[{ field: "priority", operator: "equals", value: "urgent" }], { priority: "urgent" }, true],
  [[{ field: "priority", operator: "equals", value: "urgent" }], { priority: "normal" }, false],
  [[{ field: "priority", operator: "not_equals", value: "low" }], { priority: "normal" }, true],
  [[{ field: "title", operator: "contains", value: "release" }], { title: "Q4 Release Prep" }, true],
  [[{ field: "title", operator: "contains", value: "missing" }], { title: "Q4 Release Prep" }, false],
  [[{ field: "missing", operator: "equals", value: "x" }], { title: "Hi" }, false],
] as Array<[RuleCondition[], Record<string, unknown>, boolean]>) {
  test(`evaluateConditions evaluates ${JSON.stringify(conditions)} -> ${expectMatch}`, () => {
    assert.equal(evaluateConditions(conditions, target), expectMatch);
  });
}

for (const [mods, expectedFeasibility] of [
  [[], "feasible"],
  [[{ entityId: "t1", field: "deadline", baselineValue: "2026-11-01", simulatedValue: "2026-11-01" }], "feasible"],
  [[{ entityId: "t1", field: "deadline", baselineValue: "2026-11-10", simulatedValue: "2026-11-09" }], "tight"],
  [[{ entityId: "t1", field: "estimateMinutes", baselineValue: 0, simulatedValue: 600 }], "tight"],
  [[{ entityId: "t1", field: "deadline", baselineValue: "2026-11-10", simulatedValue: "2026-11-01" }], "infeasible"],
  [[{ entityId: "t1", field: "estimateMinutes", baselineValue: 60, simulatedValue: 1800 }], "infeasible"],
] as const) {
  test(`scenarioImpact predicts ${expectedFeasibility}`, () => {
    assert.equal(scenarioImpact([...mods]).feasibility, expectedFeasibility);
  });
}
