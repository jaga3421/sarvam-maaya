import { CM_PER_INCH } from '../units';

// What a tape measure and a few fitness tests can say about a body, besides height and weight. All of it is optional.

export type SizeField = 'neckCm' | 'shoulderCm' | 'chestCm' | 'leftArmCm' | 'rightArmCm' | 'waistCm' | 'hipCm' | 'leftThighCm' | 'rightThighCm' | 'leftCalfCm' | 'rightCalfCm';
export type TestField = 'squats' | 'pushUps' | 'plankSeconds' | 'rightLegSeconds' | 'leftLegSeconds';
export type ExtraField = SizeField | TestField;

interface Extra<F> { field: F; /** The name on a form. */ name: string; /** Its name when a page is read. */ key: string; /** What a page can call it. */ about: string; range: readonly [least: number, most: number] }

/** In cm, with one decimal. */
export const SIZES: Extra<SizeField>[] = [
  { field: 'neckCm', name: 'Neck', key: 'neck', about: 'Neck size.', range: [20, 80] },
  { field: 'shoulderCm', name: 'Shoulders', key: 'shoulder', about: 'Shoulder size.', range: [25, 200] },
  { field: 'chestCm', name: 'Chest', key: 'chest', about: 'Chest size.', range: [50, 200] },
  { field: 'leftArmCm', name: 'Left arm', key: 'left_arm', about: 'Size of the left arm.', range: [12, 80] },
  { field: 'rightArmCm', name: 'Right arm', key: 'right_arm', about: 'Size of the right arm.', range: [12, 80] },
  { field: 'waistCm', name: 'Waist', key: 'waist', about: 'Waist size.', range: [40, 200] },
  { field: 'hipCm', name: 'Hips', key: 'hip', about: 'Hip size.', range: [50, 200] },
  { field: 'leftThighCm', name: 'Left thigh', key: 'left_thigh', about: 'Size of the left thigh.', range: [25, 120] },
  { field: 'rightThighCm', name: 'Right thigh', key: 'right_thigh', about: 'Size of the right thigh.', range: [25, 120] },
  { field: 'leftCalfCm', name: 'Left calf', key: 'left_calf', about: 'Size of the left calf.', range: [15, 80] },
  { field: 'rightCalfCm', name: 'Right calf', key: 'right_calf', about: 'Size of the right calf.', range: [15, 80] },
];
/** Whole numbers: how many, or how many seconds. */
export const TESTS: Extra<TestField>[] = [
  { field: 'squats', name: 'Squats', key: 'squats', about: 'How many squats in the fitness test.', range: [0, 500] },
  { field: 'pushUps', name: 'Push-ups', key: 'push_ups', about: 'How many push-ups in the fitness test.', range: [0, 500] },
  { field: 'plankSeconds', name: 'Plank, in seconds', key: 'plank', about: 'How long the plank was held.', range: [0, 3600] },
  { field: 'rightLegSeconds', name: 'Balance on the right leg, in seconds', key: 'right_leg', about: 'How long the balance on the right leg was held.', range: [0, 3600] },
  { field: 'leftLegSeconds', name: 'Balance on the left leg, in seconds', key: 'left_leg', about: 'How long the balance on the left leg was held.', range: [0, 3600] },
];
export const EXTRA_FIELDS: ExtraField[] = [...SIZES, ...TESTS].map(({ field }) => field);

const oneDecimal = (value: number): number => Math.round(value * 10) / 10;
export const inchesOf = (cm: number): number => oneDecimal(cm / CM_PER_INCH);
export const cmFrom = (inches: number): number => oneDecimal(inches * CM_PER_INCH);
