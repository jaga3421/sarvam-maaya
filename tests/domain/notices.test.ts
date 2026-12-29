import { expect, it } from 'vitest';
import * as notices from '@/domain/notices';

/** These always stand below another one. */
const BELOW = ['CALL_IDEAS_TEXT', 'DOCUMENT_DEMO_TEXT', 'DOCUMENT_TEXT', 'FORM_KEEPS_TEXT', 'RETENTION_TEXT', 'TWO_KINDS_TEXT'];

it('every text that can be the first one says who Sarvam is', () => {
  for (const [name, text] of Object.entries(notices).filter(([one]) => !BELOW.includes(one))) expect(text, name).toContain('Sarvam AI, the company that runs Maaya’s voice');
});

it('only a text about live calls says that recordings are kept until we delete them', () => {
  const kept = Object.entries(notices).filter(([, text]) => /until we delete/.test(text)).map(([name]) => name).sort();
  expect(kept).toEqual(['CALLS_TEXT', 'RETENTION_TEXT', 'TWO_KINDS_TEXT']);
  for (const text of [notices.RETENTION_TEXT, notices.TWO_KINDS_TEXT, notices.CALLS_TEXT]) expect(text).toMatch(/live call/);
});
