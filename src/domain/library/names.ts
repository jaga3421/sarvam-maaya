import type { LanguageCode, PushUpVariant } from '@/domain/types';

/** How the coach says each move in the middle of a sentence. */
const SPOKEN: Record<string, string> = {
  push_up: 'push-ups', squat: 'squats', glute_bridge: 'glute bridges', plank: 'plank', reverse_lunge: 'reverse lunges',
  warrior_2: 'Warrior II', tree_pose: 'tree pose', downward_dog: 'downward dog', cat_cow: 'cat-cow',
  childs_pose: 'child\u2019s pose', curl: 'curls', shoulder_press: 'shoulder presses', bent_over_row: 'bent-over rows',
  goblet_squat: 'goblet squats', floor_press: 'floor presses', crunch: 'crunches', sit_up: 'sit-ups', leg_raise: 'leg raises',
};

export function spokenName(exerciseId: string, variant?: PushUpVariant): string {
  const name = SPOKEN[exerciseId] ?? exerciseId.replaceAll('_', ' ');
  return variant && variant !== 'full' ? `${variant} ${name}` : name;
}

export const LANGUAGE_NAMES: Record<LanguageCode, string> = {
  en: 'English', hi: 'Hindi', ta: 'Tamil', te: 'Telugu', bn: 'Bengali', mr: 'Marathi', gu: 'Gujarati',
  kn: 'Kannada', ml: 'Malayalam', pa: 'Punjabi', or: 'Odia', as: 'Assamese',
};
