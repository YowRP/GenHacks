import test from "node:test";
import assert from "node:assert/strict";
import { DB } from "../scripts/preview-db.mjs";
import plan from "../src/demo/saturday.json" with {type: "json"};
import { computeConfirmedMeetup } from "../src/demo/engine.js";


// Use the same Worker as deployment with only the local SQLite binding.
// Assemble a fresh bundle even when node --test runs before a client build.
const worker = (await import("../scripts/assemble-worker.mjs")).default;
const app = await import("data:text/javascript;base64," + Buffer.from(await worker({})).toString("base64"));

async function post(endpoint, body, status = 200) {
  const response = await app.default.fetch(new Request("http://localhost/api/shared/" + endpoint, {
    method: "POST", body: JSON.stringify(body)
  }), { DB });
  const result = await response.json();
  assert.equal(response.status, status, endpoint + " " + (result.error ?? ""));
  return result;
}

async function create() {
  const { id, host, tokens } = await post("create", {
    labels:plan.members.slice(1).map(member=>member[0]), brief:"Art and dinner", outingDates:["2026-12-26"]
  });
  return [host,...tokens].map(token=>({id,token}));
}

test("The five-person story agrees with the planner, approvals and map sharing", async () => {
  const links = await create(), host = links[0];
  const reply = {startingArea:"one-north", availabilityStart:"18:15", availabilityEnd:"21:15", maxBudgetCents:plan.budget, preference:""};
  for (let i=1;i<links.length;i++) {
    await post("reply", {...links[i], ...reply, startingArea:plan.members[i][1], availabilityStart:plan.members[i][2],
      ...(i===1 ? { mood:"relaxed" } : i===2 ? {interests:["touch"]} : {})});
  }
  const read = () => post("outing",host);
  await post("outing-propose", {...host, mode:"original", reply, version:(await read()).version});
  const original = await read();
  assert.equal(original.proposal.total,plan.total);
  assert.equal(original.proposal.dinner.name,plan.meal);
  assert.equal(original.alternatives[0].plan.activity.name,plan.alternative);
  assert.equal(original.alternatives[0].plan.total,plan.alternateTotal);
  for (const [index,link] of links.entries()) {
    await post("outing-vote", {...link, choice:index===4?1:0, version:original.version});
  }
  await post("outing-publish-vote",{...host,choice:0,version:original.version});
  const winner = await read();
  assert.equal(winner.voteDecision.votes,4);
  await post("outing-revise",{...links[2],version:winner.version, request:"Make dinner cheaper, but keep the activity."});
  const changed = await read();
  assert.equal(changed.proposal.total,plan.revisedTotal);
  assert.equal(changed.proposal.dinner.name,plan.revisedMeal);
  assert.equal(changed.proposal.activity.name,plan.activity);
  assert.equal(changed.proposal.activity.start,plan.time);
  assert.equal(changed.myTrip.departure,plan.members[0][2]);
  await post("outing-approve",{...host,version:winner.version},409);
  for (const link of links) await post("outing-approve",{...link,version:changed.version});
  const see = async () => (await post("guest",links[1])).result;
  const result = await see();
  assert.equal(result.venue,plan.meeting);
  assert.equal(result.arrivals.length,5);
  assert.deepEqual(result.sharedOrigins,[]);
  for (const share of [true,false]) {
    await post("map-share",{...links[2],share});
    assert.equal((await see()).sharedOrigins.length,Number(share));
  }
});

test("The sample delay changes 18:58 to 18:43 and saves 15 minutes", () => {
  const participants=plan.members.map(([name,startingArea,availabilityStart],id)=>({name,id,startingArea,availabilityStart,shareLiveEta:true}));
  const journey = useBackupRoute => computeConfirmedMeetup({
    venueId:plan.venueId, meetingTime:plan.time, scenarioId:"rain_mrt_disruption", participants, useBackupRoute
  }).participantCards;
  assert.equal(journey(false)[0].eta,"18:58");
  assert.equal(journey(true)[0].eta,"18:43");
  assert.equal(journey(true)[0].backupSavesMinutes,15);
  assert.ok(journey(true).every(card=>card.eta<=plan.time));
});

test("Chat separates meetups, filters invite links and limits removal to the sender", async () => {
  const [host,guest] = await create(), [other] = await create();
  await post("chat",{...guest,message:"  "},400);
  await post("chat",{...guest,message:"https://local/#host/example/secret"},400);
  await post("chat",{...guest,message:"x".repeat(361)},400);
  await post("chat",{...guest,token:other.token},403);
  const {messages} = await post("chat",{...guest,message:"  I’m on my way! "});
  assert.equal(messages[0].mine,true);
  assert.deepEqual((await post("chat",other)).messages,[]);
  const {messages:visible} = await post("chat",{...host,remove:messages[0].id});
  assert.equal(visible[0].message,"I’m on my way!");
  assert.equal(visible[0].mine,false);
  assert.deepEqual((await post("chat",{...guest,remove:messages[0].id})).messages,[]);
});
