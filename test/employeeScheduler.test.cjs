const assert = require("node:assert/strict");
const path = require("node:path");
const root = path.resolve(__dirname, "../src");
const stub = (relative, exports) => {
  const filename = require.resolve(path.join(root, relative));
  require.cache[filename] = { id: filename, filename, loaded: true, exports };
};
const fresh = () => {
  delete require.cache[require.resolve("../src/services/employeeScheduler")];
  return require("../src/services/employeeScheduler");
};
const clone = obj => structuredClone(obj);
const WEEKLY = { timezone: "Asia/Kolkata", time: "10:00", workingDays: ["sun","mon","tue","wed","thu","fri","sat"] };
const start = new Date("2026-12-31T18:30:00Z");
const end = new Date("2027-01-29T18:30:00Z");
const employee = { _id:"mock", userId:"user", name:"QA", status:"ACTIVE", updatedAt:new Date("2026-12-30"), schedule: { triggerMode:"AUTOMATIC", startDate:start, endDate:end, weekly:WEEKLY, exceptions:[], lastTriggeredSlot:null } };
const records = new Map([[employee._id, clone(employee)]]);
const calls = [];
const mockDb = {
  find: filter => ({
    select(){return this;},
    async lean(){return [...records.values()].filter(r => filter.status.$in.includes(r.status) && r.schedule.triggerMode === filter["schedule.triggerMode"]).map(clone);}
  }),
  async findOneAndUpdate(filter, update) {
    // Mongo's synchronous predicate-and-update semantics are simulated here:
    // all reads/changes occur before returning the settled promise.
    const r = records.get(filter._id);
    if (!r || r.userId !== filter.userId || !filter.status.$in.includes(r.status) ||
        filter["schedule.triggerMode"] !== r.schedule.triggerMode ||
        (filter.updatedAt && +filter.updatedAt !== +r.updatedAt)) return null;
    const last = r.schedule.lastTriggeredSlot;
    assert.equal(filter.$or[0]["schedule.lastTriggeredSlot"], null);
    const boundary = filter.$or[1]["schedule.lastTriggeredSlot"].$lt;
    if (last != null && last >= boundary) return null;
    r.schedule.lastTriggeredSlot = update.$set["schedule.lastTriggeredSlot"];
    r.updatedAt = new Date(r.updatedAt.getTime() + 1);
    return clone(r);
  },
};
stub("models/Employee", mockDb);
stub("engine/employeeEngine", {runEmployee: async (...args) => { calls.push(args); return {executionId:"mock-"+calls.length,status:"running"}; }});
const fixedTime = day => new Date(Date.UTC(2027, 0, day, 4,30,0));
const cloneEmployee = patch => ({...clone(employee), ...patch});
(async () => {
  let scheduler = fresh();
  assert.equal(scheduler.shouldEmployeeRunNow(employee, fixedTime(0)), false, "before start");
  assert.equal(scheduler.shouldEmployeeRunNow(employee, fixedTime(1)), true, "first day inclusive");
  assert.equal(scheduler.shouldEmployeeRunNow(employee, fixedTime(30)), true, "final day inclusive");
  assert.equal(scheduler.shouldEmployeeRunNow(employee, fixedTime(31)), false, "after end");
  assert.equal(scheduler.shouldEmployeeRunNow(employee, new Date(Date.UTC(2027,0,1,4,29))), false, "early");
  assert.equal(scheduler.shouldEmployeeRunNow(employee, new Date(Date.UTC(2027,0,1,4,31))), false, "late");
  assert.equal(scheduler.shouldEmployeeRunNow(cloneEmployee({status:"PAUSED"}),fixedTime(1)),false);
  assert.equal(scheduler.shouldEmployeeRunNow(cloneEmployee({status:"PAYMENT_REQUIRED"}),fixedTime(1)),false);
  assert.equal(scheduler.shouldEmployeeRunNow(cloneEmployee({status:"TRIAL"}),fixedTime(1)),true);
  assert.equal(scheduler.shouldEmployeeRunNow(cloneEmployee({schedule:{...employee.schedule,triggerMode:"MANUAL"}}),fixedTime(1)),false);
  assert.equal(scheduler.shouldEmployeeRunNow(cloneEmployee({schedule:{...employee.schedule,weekly:{...WEEKLY,timezone:"Invalid/Zone"}}}),fixedTime(1)),false);
  assert.equal(scheduler.shouldEmployeeRunNow(cloneEmployee({schedule:{...employee.schedule,startDate:"2027-02-30"}}),fixedTime(30)),false);
  assert.equal(scheduler.shouldEmployeeRunNow(cloneEmployee({schedule:{...employee.schedule,exceptions:[{type:"HOLIDAY",date:new Date("2026-12-31T18:30:00Z")}]}}),fixedTime(1)),false);
  assert.equal(scheduler.shouldEmployeeRunNow(cloneEmployee({schedule:{...employee.schedule,weekly:{...WEEKLY,workingDays:["mon"]},exceptions:[{type:"WORK",date:"2027-01-01"}]}}),fixedTime(1)),true);
  assert.equal(scheduler.shouldEmployeeRunNow(cloneEmployee({schedule:{...employee.schedule,exceptions:[{type:"WORK",date:"2027-01-31"}]}}),fixedTime(31)),false);
  // Western timezone date-only schedule is not converted to the day before.
  const pacific = cloneEmployee({schedule:{...employee.schedule,startDate:"2027-01-01",endDate:"2027-01-01",weekly:{...WEEKLY,timezone:"America/Los_Angeles"}}});
  assert.equal(scheduler.shouldEmployeeRunNow(pacific,new Date("2026-12-31T18:00:00Z")),false);
  assert.equal(scheduler.shouldEmployeeRunNow(pacific,new Date("2027-01-01T18:00:00Z")),true);
  assert.equal(scheduler.shouldEmployeeRunNow(pacific,new Date("2027-01-02T18:00:00Z")),false);
  // Simulate 30 dates (both 30s ticks; duplicate scan; independent worker;
  // restart every day with persistent employee claim; no network requests).
  await scheduler.checkScheduledEmployees(fixedTime(0));
  for(let d=1;d<=30;d++){
    const due = fixedTime(d);
    assert.equal(+due % 60000,0);
    const otherWorker = fresh();
    await Promise.all([scheduler.checkScheduledEmployees(due),otherWorker.checkScheduledEmployees(due)]);
    scheduler = fresh();
    await scheduler.checkScheduledEmployees(new Date(+due+30000));
    assert.equal(calls.length,d,"exactly one job for each eligible local date");
  }
  await scheduler.checkScheduledEmployees(fixedTime(31));
  assert.equal(calls.length,30);
  assert.equal(new Set(calls.map(a=>a[2].scheduledSlot)).size,30);
  assert.ok(calls.every(a=>a[0]==="mock"&&a[1]==="user"&&a[2].source==="scheduler"&&a[2].scheduledSlot.endsWith("_10:00")&&a[3].background===true));
  // Rescheduling the time after a run on the same day is not a second daily post.
  records.get("mock").schedule.weekly.time="11:00";
  await scheduler.checkScheduledEmployees(new Date("2027-01-30T05:30:00Z"));
  assert.equal(calls.length,30);
  assert.equal(records.get("mock").schedule.lastTriggeredSlot,"2027-01-30_10:00");
  // Delayed old scans can't regress a stored claim and execute again.
  records.get("mock").schedule.weekly.time="10:00";
  await scheduler.checkScheduledEmployees(fixedTime(29));
  assert.equal(calls.length,30);
  // Exactly 25 distinct work dates, five nonconsecutive skipped days.
  const skipped = new Set([2, 7, 13, 19, 28]);
  const expected = Array.from({length:30}, (_,i)=>i+1).filter(d=>!skipped.has(d));
  const key = d => "2027-01-" + String(d).padStart(2,"0");
  for (const calendarOnly of [false,true]) {
    const exceptions = (calendarOnly ? expected : [...skipped]).map(d=>({
      type:calendarOnly ? "WORK" : "HOLIDAY", date:new Date(key(d))
    }));
    records.set("mock", cloneEmployee({schedule:{...employee.schedule,
      startDate:new Date("2027-01-01"),endDate:new Date("2027-01-30"),
      weekly:{...WEEKLY,workingDays:calendarOnly?[]:WEEKLY.workingDays},exceptions,lastTriggeredSlot:null}}));
    const prior = calls.length;
    for(let d=0;d<=31;d++){
      await scheduler.checkScheduledEmployees(fixedTime(d));
      await scheduler.checkScheduledEmployees(new Date(+fixedTime(d)+30000));
    }
    assert.deepEqual(calls.slice(prior).map(a=>a[2].scheduledSlot),expected.map(d=>key(d)+"_10:00"));
  }
  const storedPacific = cloneEmployee({schedule:{...employee.schedule,startDate:new Date("2027-01-01"),endDate:new Date("2027-01-03"),weekly:{...WEEKLY,timezone:"America/Los_Angeles"},exceptions:[{type:"HOLIDAY",date:new Date("2027-01-02")}] }});
  assert.equal(scheduler.shouldEmployeeRunNow(storedPacific,new Date("2027-01-01T18:00:00Z")),true);
  assert.equal(scheduler.shouldEmployeeRunNow(storedPacific,new Date("2027-01-02T18:00:00Z")),false);
  assert.equal(scheduler.shouldEmployeeRunNow(storedPacific,new Date("2027-01-03T18:00:00Z")),true);
  console.log("PASS: exactly 25 selected dates, five skipped days, calendar-only and weekly override modes, saved dates across timezones.");
  console.log("PASS scheduler: exactly 30 unique daily dispatches, date bounds, timezone, holiday/work exceptions, manual/paused exclusion, and durable duplicate protection under simulated concurrent workers/restarts.");
})().catch(error => {console.error(error);process.exitCode=1;});
