const Employee = require("../models/Employee");
const { runEmployee } = require("../engine/employeeEngine");

const SCHEDULER_INTERVAL = 30 * 1000;
const ELIGIBLE_STATUSES = ["TRIAL", "ACTIVE"];
const WEEK_DAYS = { Sun: "sun", Mon: "mon", Tue: "tue", Wed: "wed", Thu: "thu", Fri: "fri", Sat: "sat" };
let schedulerInterval = null;
let schedulerRunning = false;

/** Calendar dates and times must be compared in the schedule's timezone. */
const getLocalParts = (date, timezone = "Asia/Kolkata") => {
  const value = new Date(date);
  if (Number.isNaN(value.getTime())) return null;
  try {
    const parts = Object.fromEntries(
      new Intl.DateTimeFormat("en-US", {
        timeZone: timezone, weekday: "short", year: "numeric", month: "2-digit",
        day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
      }).formatToParts(value).map(part => [part.type, part.value])
    );
    return {
      day: WEEK_DAYS[parts.weekday],
      date: `${parts.year}-${parts.month}-${parts.day}`,
      time: `${parts.hour}:${parts.minute}`,
    };
  } catch {
    // Invalid/unknown IANA timezone: never publish at an unintended local time.
    return null;
  }
};

const getCalendarDate = (value, timezone) => {
  if (value == null || value === "") return null;
  // Explicit date-only strings are calendar dates, not midnight UTC instants.
  if (typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const date = new Date(value + "T00:00:00Z");
    return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value
      ? value : null;
  }
  // Mongoose casts date-only calendar keys to UTC midnight Date objects.
  const instant = new Date(value);
  if (!Number.isNaN(instant.getTime()) &&
      instant.getUTCHours() === 0 && instant.getUTCMinutes() === 0 &&
      instant.getUTCSeconds() === 0 && instant.getUTCMilliseconds() === 0) {
    return instant.toISOString().slice(0, 10);
  }
  return getLocalParts(value, timezone)?.date || null;
};

/**
 * A due slot is a single local-date/time occurrence, never a catch-up
 * after the selected minute. Date-window start and end are both inclusive.
 */
const getDueSlot = (employee, now) => {
  const schedule = employee?.schedule;
  if (!ELIGIBLE_STATUSES.includes(employee?.status) || schedule?.triggerMode !== "AUTOMATIC") return null;
  const weekly = schedule.weekly || {};
  const timezone = weekly.timezone || "Asia/Kolkata";
  const local = getLocalParts(now, timezone);
  if (!local) return null;
  if (schedule.startDate != null) {
    const startDate = getCalendarDate(schedule.startDate, timezone);
    if (!startDate || local.date < startDate) return null;
  }
  if (schedule.endDate != null) {
    const endDate = getCalendarDate(schedule.endDate, timezone);
    if (!endDate || local.date > endDate) return null;
  }
  const scheduledTime = weekly.time || "10:00";
  if (!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(scheduledTime) || local.time !== scheduledTime) return null;

  // The date, not just the minute, is the claim boundary. Editing the time
  // after a run or falling back to a repeated DST hour cannot schedule twice.
  if (schedule.lastTriggeredSlot && String(schedule.lastTriggeredSlot).slice(0, 10) >= local.date) return null;
  const exceptions = Array.isArray(schedule.exceptions) ? schedule.exceptions : [];
  const exception = [...exceptions].reverse().find(item =>
    getCalendarDate(item?.date, timezone) === local.date
  );
  if (exception?.type === "HOLIDAY") return null;
  if (exception?.type !== "WORK" &&
      !(Array.isArray(weekly.workingDays) && weekly.workingDays.includes(local.day))) return null;
  return { ...local, slot: `${local.date}_${scheduledTime}`, timezone };
};

const shouldEmployeeRunNow = (employee, now) => Boolean(getDueSlot(employee, now));

/**
 * Atomic, durable claim before invoking the employee. Concurrent workers
 * and server restarts share this MongoDB value, so a due day is claimed once.
 */
const claimScheduledSlot = async (employee, due) => {
  const filter = {
    _id: employee._id,
    userId: employee.userId,
    status: { $in: ELIGIBLE_STATUSES },
    "schedule.triggerMode": "AUTOMATIC",
    $or: [
      { "schedule.lastTriggeredSlot": null },
      { "schedule.lastTriggeredSlot": { $lt: `${due.date}_00:00` } },
    ],
  };
  // A schedule changed since the scan is not eligible using stale settings.
  if (employee.updatedAt != null) filter.updatedAt = employee.updatedAt;
  return Employee.findOneAndUpdate(
    filter,
    { $set: { "schedule.lastTriggeredSlot": due.slot } },
    { returnDocument: "after" }
  );
};

const processEmployee = async (employee, now) => {
  try {
    const due = getDueSlot(employee, now);
    if (!due) return null;
    const claimedEmployee = await claimScheduledSlot(employee, due);
    if (!claimedEmployee) return null;

    console.log(`[SCHEDULER] Starting employee: ${employee.name}; ${due.date} ${due.time} ${due.timezone}`);
    const execution = await runEmployee(
      claimedEmployee._id.toString(),
      claimedEmployee.userId.toString(),
      {
        source: "scheduler",
        scheduledAt: now.toISOString(),
        scheduledSlot: due.slot,
      },
      { background: true }
    );
    console.log(`[SCHEDULER] Employee execution accepted: ${employee.name}`);
    return execution;
  } catch (error) {
    // Do not release a claimed day after an ambiguous failure; a retry may
    // duplicate a publication. Operators can inspect execution history.
    console.error(`[SCHEDULER] Employee failed: ${employee.name}`, error);
    return null;
  }
};

const checkScheduledEmployees = async (now = new Date()) => {
  if (schedulerRunning) return;
  schedulerRunning = true;
  try {
    const employees = await Employee.find({
      status: { $in: ELIGIBLE_STATUSES },
      "schedule.triggerMode": "AUTOMATIC",
    }).select("_id userId name status schedule updatedAt").lean();
    for (const employee of employees || []) {
      await processEmployee(employee, now);
    }
  } catch (error) {
    console.error("[SCHEDULER] Employee scheduler error:", error);
  } finally {
    schedulerRunning = false;
  }
};

const startEmployeeScheduler = () => {
  if (schedulerInterval) return;
  console.log("[SCHEDULER] Employee scheduler started");
  checkScheduledEmployees();
  schedulerInterval = setInterval(checkScheduledEmployees, SCHEDULER_INTERVAL);
};

const stopEmployeeScheduler = () => {
  if (!schedulerInterval) return;
  clearInterval(schedulerInterval);
  schedulerInterval = null;
  console.log("[SCHEDULER] Employee scheduler stopped");
};

module.exports = {
  startEmployeeScheduler, stopEmployeeScheduler, checkScheduledEmployees,
  shouldEmployeeRunNow, getDueSlot,
};
