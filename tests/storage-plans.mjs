import assert from "node:assert/strict";
import { planLocalProfileInitialization, planLocalScheduleInitialization } from "../js/core/local-initialization-plans.js";
import { decodeProfiles, decodeLegacyArray } from "../js/core/storage-codecs.js";

const freeze = value => { if (value && typeof value === "object") { Object.values(value).forEach(freeze); Object.freeze(value); } return value; };
const defaults = {
  createProfiles: () => ({}),
  createProfile: () => ({ rate: 60, basePriceUnitMinutes: 30, photoUrl: "/assets/fixture.jpg", demoPhotoVersion: 7 }),
  createLessonOptions: rate => [{ id: "explicit-default", duration: 30, price: rate, unknownDefault: [1] }],
  firstRink: "Explicit fallback rink",
};
let accesses = 0;
Object.defineProperty(globalThis, "localStorage", { configurable: true, get() { accesses++; throw Error("Pure plans must not access storage"); } });
try {
  const stored = JSON.stringify({ external: { rate: 60, basePriceUnitMinutes: 30, homeRink: "", servedRinks: [], lessonOptions: [], future: { keep: [2] } } });
  const profile = planLocalProfileInitialization(stored, defaults);
  assert.deepEqual(profile.profiles.external.servedRinks, ["Explicit fallback rink"]);
  assert.equal(profile.profiles.external.photoUrl, "/assets/fixture.jpg");
  assert.equal(profile.profiles.external.lessonOptions[0].price, 60);
  assert.deepEqual(profile.profiles.external.lessonOptions[0].unknownDefault, [1]);
  assert.deepEqual(profile.profiles.external.future, { keep: [2] });
  assert.deepEqual(JSON.parse(profile.writeBack), profile.profiles);
  assert.equal(planLocalProfileInitialization(profile.writeBack, defaults).writeBack, null);
  for (const raw of [null, "", "not json"]) assert.equal(planLocalProfileInitialization(raw, defaults).writeBack, null, "Historical absent/corrupt profiles do not cause writeback");
  const input = freeze({ external: { rate: 60, basePriceUnitMinutes: 30, homeRink: "Saved rink", servedRinks: ["Saved rink"], photoUrl: "data:image/png;base64,saved", demoPhotoVersion: 7, lessonOptions: [{id:"later",duration:60,price:99,future:[4]},{id:"earlier",duration:30,price:73}], future: [3] } });
  const decoded = decodeProfiles(JSON.stringify(input), defaults).profiles.external;
  assert.equal(decoded.homeRink, "Saved rink"); assert.equal(decoded.photoUrl, input.external.photoUrl);
  assert.deepEqual(decoded.lessonOptions.map(row=>row.id),["earlier","later"]);
  assert.equal(decoded.lessonOptions[0].price,73); assert.deepEqual(decoded.lessonOptions[1].future,[4]);
  assert.equal(input.external.lessonOptions[0].id,"later");
  const slot = {id:"saved",date:"2035-01-08",start:"09:07",end:"09:39",location:"Saved rink",status:"confirmed",lessonPrice:73,unknown:{keep:[5]}};
  const scheduleDefaults = { createSlots: () => [{...slot}], migrateDemoBookings: () => false };
  const plan = planLocalScheduleInitialization(JSON.stringify([slot]), scheduleDefaults);
  assert.equal(plan.writeBack,null);assert.equal(plan.slots[0].status,"Booked");assert.equal(plan.slots[0].lessonPrice,73);
  assert.equal(plan.slots[0].availabilityLocation,"Saved rink");assert.deepEqual(plan.slots[0].unknown,{keep:[5]});
  assert.deepEqual(planLocalScheduleInitialization("[]",scheduleDefaults).slots,[]);
  assert.equal(planLocalScheduleInitialization("broken",scheduleDefaults).writeBack,null);
  assert.equal(JSON.parse(planLocalScheduleInitialization(null,scheduleDefaults).writeBack).version,2);
  const fallback=freeze([{id:"fallback",unknown:[6]}]);
  for(const raw of [null,"broken","{}","null"]) assert.equal(decodeLegacyArray(raw,fallback),fallback);
  assert.deepEqual(decodeLegacyArray("[]",fallback),[]);
  assert.equal(accesses,0);
  console.log("Local initialization plans PASS: explicit defaults/photo/rink/lesson policy, malformed/absent/empty distinctions, stable prices/unknown metadata, readonly inputs and zero storage IO.");
} finally { delete globalThis.localStorage; }
