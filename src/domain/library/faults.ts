import type { FaultCode } from '@/domain/types';

/** In order of importance: depth before hips. A tie between faults goes to the one listed first. */
export const FAULTS: Record<FaultCode, { label: string; cue: string }> = {
  'pushup.shallow': { label: 'depth', cue: 'Lower your chest until your elbows are well bent' },
  'pushup.hips_sag': { label: 'hip position', cue: 'Squeeze your stomach and keep one straight line' },
  'warrior2.knee_shallow': { label: 'front knee', cue: 'Bend the front knee more' },
  'warrior2.arms_low': { label: 'arm height', cue: 'Lift both arms level with your shoulders' },
  'curl.half_rep': { label: 'range', cue: 'Go all the way down, then all the way up' },
  'curl.elbow_drift': { label: 'elbow position', cue: 'Keep your elbows by your sides' },
};
