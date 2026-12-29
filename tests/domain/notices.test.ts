import { expect, it } from 'vitest';
import * as notices from '@/domain/notices';

const { PRIVACY_TEXTS, ...screens } = notices;

it('who works for us stands in one place, and the screens speak as Maaya', () => {
  expect(PRIVACY_TEXTS.join(' ')).toContain('run on Sarvam AI');
  for (const [name, text] of Object.entries(screens)) expect(text, name).not.toMatch(/Sarvam/);
});

it('what somebody must know stands where they decide', () => {
  expect(notices.CALLS_TEXT).toContain('Calls are recorded');
  expect(notices.MORE_TEXT).toContain('Settings has more about your privacy');
  expect(notices.DOCUMENT_TEXT).toContain('45 days');
  expect(notices.NOT_DELETED_TEXT).toContain('This does not delete them there.');
  expect(PRIVACY_TEXTS.join(' ')).toMatch(/recordings stay at Sarvam until we delete them/);
});
