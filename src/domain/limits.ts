/** The day of every limit, the same for everybody. Never the time zone of the person. */
export const LIMIT_ZONE = 'Asia/Kolkata';

export const LIMITS = {
  planDays: 7,
  minutesPreCall: 3,
  minutesPostCall: 4,
  minutesAnyCall: 5,              // a live talk at any time
  anyCallsADay: 5,
  wrapUpSeconds: 20,              // the app warns this long before the cap
  dailyVoiceMinutes: 40,          // for one person
  appDayVoiceMinutes: 300,        // for everybody together, so that one day cannot use up the total [TUNE]
  liveCalls: 4,
  connectSeconds: 20,             // on a phone network [TUNE]
  ringSeconds: 60,                // then the ring counts as not answered
  retryAfterMinutes: 5,
  lateRingMinutes: 10,            // later than this, a due call is missed
  laterMinutes: 30,               // "Later" on the ringing screen
  callStaleMinutes: 6,            // in_call for longer than this has failed
  callTokenMinutes: 30,
  minLeadMinutes: 5,              // earliest new start, counted from now
  maxInMinutes: 1080,
  confirmGraceMinutes: 60,
  postCallAfterStartMinutes: 60,
  preCallLeadMinutes: 15,
  reminderGapMinutes: 10,         // no reminder this close to the call before the workout
  shiftSearchDays: 21,
  minSessionReps: 5,              // fewer counted reps never change a mistake
  minFaultyRepsToOpen: 2,
  joinedMoveWeightKg: 90,
  restSeconds: 60,                // between two sets
  restSecondsRegular: 90,
  recordSeconds: 30,
  uploadBytes: 4_000_000,
  sessionDays: 30,
} as const;
