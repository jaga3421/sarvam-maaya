import type { FaultCode } from '@/domain/types';

export interface Fault {
  exerciseId: string; label: string; cue: string;
  /** What went wrong, for the coach to say. No full stop. */
  point: (faulty: number, total: number) => string;
}

/** In order of importance: depth before hips. A tie between faults goes to the one listed first. */
export const FAULTS: Record<FaultCode, Fault> = {
  'pushup.shallow': {
    exerciseId: 'push_up', label: 'depth', cue: 'Lower your chest until your elbows are well bent',
    point: (faulty, total) => `${faulty} of ${total} push-ups ${faulty === 1 ? 'was' : 'were'} not deep enough`,
  },
  'pushup.hips_sag': {
    exerciseId: 'push_up', label: 'hip position', cue: 'Squeeze your stomach and keep one straight line',
    point: (faulty, total) => `Your hips dropped in ${faulty} of ${total} push-ups`,
  },
  'warrior2.knee_shallow': {
    exerciseId: 'warrior_2', label: 'front knee', cue: 'Bend the front knee more',
    point: (faulty, total) => `Your front knee was not bent enough for ${faulty} of ${total} seconds`,
  },
  'warrior2.arms_low': {
    exerciseId: 'warrior_2', label: 'arm height', cue: 'Lift both arms level with your shoulders',
    point: (faulty, total) => `Your arms were too low for ${faulty} of ${total} seconds`,
  },
  'curl.half_rep': {
    exerciseId: 'curl', label: 'range', cue: 'Go all the way down, then all the way up',
    point: (faulty, total) => `${faulty} of ${total} curls did not go all the way`,
  },
  'curl.elbow_drift': {
    exerciseId: 'curl', label: 'elbow position', cue: 'Keep your elbows by your sides',
    point: (faulty, total) => `Your elbows moved in ${faulty} of ${total} curls`,
  },
};

export const FAULT_ORDER = Object.keys(FAULTS) as FaultCode[];
