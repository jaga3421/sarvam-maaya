import { capitalise } from '@/domain/text';
import type { LanguageCode, PushUpVariant } from '@/domain/types';
import { EXERCISES } from './exercises';

/** How the coach says each move in the middle of a sentence. */
const SPOKEN: Record<string, string> = {
  push_up: 'push-ups', squat: 'squats', glute_bridge: 'glute bridges', plank: 'plank', reverse_lunge: 'reverse lunges',
  warrior_2: 'Warrior II', tree_pose: 'tree pose', downward_dog: 'downward dog', cat_cow: 'cat-cow',
  childs_pose: 'child\u2019s pose', curl: 'curls', shoulder_press: 'shoulder presses', bent_over_row: 'bent-over rows',
  goblet_squat: 'goblet squats', floor_press: 'floor presses', crunch: 'crunches', sit_up: 'sit-ups', leg_raise: 'leg raises',
  leg_press: 'leg presses', seated_row: 'seated rows', machine_chest_press: 'machine chest presses', lat_pulldown: 'lat pulldowns', leg_curl: 'leg curls',
};

export function spokenName(exerciseId: string, variant?: PushUpVariant): string {
  const name = SPOKEN[exerciseId] ?? exerciseId.replaceAll('_', ' ');
  return variant && variant !== 'full' ? `${variant} ${name}` : name;
}

/** The name above a move, in the workout, the plan and the log: "Knee push-up". */
export function moveName(exerciseId: string, variant?: PushUpVariant): string {
  const name = EXERCISES.find(({ id }) => id === exerciseId)?.name ?? exerciseId;
  return variant && variant !== 'full' ? capitalise(`${variant} ${name.toLowerCase()}`) : name;
}

export const LANGUAGE_NAMES: Record<LanguageCode, string> = {
  en: 'English', hi: 'Hindi', ta: 'Tamil', te: 'Telugu', bn: 'Bengali', mr: 'Marathi', gu: 'Gujarati',
  kn: 'Kannada', ml: 'Malayalam', pa: 'Punjabi', or: 'Odia', as: 'Assamese',
};

/** After the setup, so that the choice is confirmed. */
export const sayMaayaSpeaks = (code: LanguageCode): string =>
  `Maaya speaks ${LANGUAGE_NAMES[code]} with you ${code === 'en' || code === 'ta' || code === 'hi' ? 'in live calls and in the chat' : 'in the chat'}.`;

/** What works in which language, for the setup and Settings. A test compares it with what a live call speaks. */
export function sayLanguage(code: LanguageCode): string {
  const name = LANGUAGE_NAMES[code];
  if (code === 'en') return 'Calls, the chat and the screens are in English.';
  if (code === 'ta' || code === 'hi') return `Live calls, the chat and how to do a move are in ${name}. Short calls speak English. The screens, and what the chat says about pain, are in English.`;
  return `The chat and how to do a move are in ${name}, but some answers are in English. Calls and screens are in English.`;
}
