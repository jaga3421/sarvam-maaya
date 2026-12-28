import { expect, it } from 'vitest';
import { painIn } from '@/domain/pain-denied';

it.each([
  'Tired, but good', 'No pain at all', 'Nothing hurts', 'No aches', 'It does not hurt', 'It doesn’t hurt', 'Pain free', 'I feel good, no pain', 'No pain, just tired',
  'No pain, just a bit tired', 'No knee pain today', 'No pain in my knee', 'My knee does not hurt', 'Nothing hurts and I feel great', 'I don\'t have any pain',
  'Three sets of leg raises and planks then crunches. No pain, all good', 'leg raises ten and ten, no pain', 'without any pain',
  'koi dard nahi hai', 'कहीं दर्द नहीं है', 'vali edhuvum illa', 'வலி இல்ல', 'No dizziness, no pain', 'I don\'t have any injuries',
])('goes on after: %s', (text) => expect(painIn(text)).toBe('none'));

it.each([
  'My back hurts', 'No pain in my knee but my back hurts', 'No pain, only in my knee', 'No pain but a little in my shoulder', 'No pain until the last set',
  'Nothing hurts except my wrist', 'It does not hurt much', 'It does not hurt any more', 'It does not hurt when I rest', 'Almost pain free', 'Not pain free',
  'No pain before, now it is painful', 'I can\'t say it does not hurt', 'No, pain in the elbow', 'No pain killers yet', 'Nothing hurts more than my hip',
  'My knee feels odd, no pain', 'No pain. Well, a bit in the back', 'My knee hurts, nothing else hurts', 'I hope it does not hurt',
  'Out of breath but good', 'I am a bit breathless', 'Out of breath, no pain',
  'dard nahi jaa raha', 'dard nahi hai par ghutna dukh raha hai', 'दर्द नहीं है, सिर्फ घुटने में', 'vali illa, konjam muttila', 'vali illama nadakka mudiyala',
])('asks about pain after: %s', (text) => expect(painIn(text)).toBe('ask'));

it.each([
  'I have chest pain', 'I cannot catch my breath', 'I feel faint', 'I feel dizzy', 'No pain but I feel faint', 'Nothing hurts but my chest is tight', 'Pain in my chest, nothing else',
  'Out of breath and my chest hurts', 'Out of breath and dizzy', 'Still out of breath', 'Out of breath even when sitting', 'Out of breath, I can\'t breathe', 'No knee pain but chest pain',
  'Out of breath and my heart feels odd', 'No pain, I nearly fainted', 'breathless for ten minutes',
])('is urgent: %s', (text) => expect(painIn(text)).toBe('urgent'));
