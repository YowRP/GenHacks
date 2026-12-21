import assert from "node:assert/strict";
import test from "node:test";
import { computeQuickMeetup } from "../src/demo/engine.js";

const group = ["one-north", "Serangoon"].map((startingArea, i) => ({
  id: "guest-" + i, name: "Guest " + i, startingArea, maxBudgetCents: 3000,
  availabilityStart: "18:15", availabilityEnd: "21:00", requirements: [], preferences: [],
}));

test("quick meetups still offer the free point when restaurant search is disconnected", () => {
  const paid = computeQuickMeetup({ participants: group });
  assert.equal(paid.outcome, "paid");
  const free = computeQuickMeetup({ participants: group, freeOnly: true });
  assert.equal(free.outcome, "free");
  assert.equal(free.option.estimatedSpendCents, 0);
  assert.equal(free.option.onTimeCount, group.length);
});

test("the free point still needs a shared hour during opening hours", () => {
  for (const [availabilityStart, availabilityEnd] of [["08:00", "09:30"], ["18:15", "18:45"]]) {
    const participants = group.map((person) => ({ ...person, availabilityStart, availabilityEnd }));
    const plan = computeQuickMeetup({ participants, freeOnly: true });
    assert.equal(plan.outcome, "time");
    assert.equal(plan.option, undefined);
  }
});
