import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

// Maaya is a gym buddy. In the code and in stored calls her side is still called "coach", but nobody may read or hear that.

const files = (...paths: string[]) => execFileSync('git', ['ls-files', ...paths], { encoding: 'utf8' }).split('\n').filter(Boolean);
const withoutComments = (text: string) => text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
const CALLS_HER_THAT = /\b(?:the|your|an?|our|live|AI|workout|her|his) coach\b|\bcoach (?:is|calls|now|will)\b|\b(?:your|AI|workout) trainer\b/i;

it('no screen, notification or prompt calls Maaya a coach', () => {
  const paths = [
    ...files('src').filter((path) => /\.tsx?$/.test(path)),
    ...files('agents').filter((path) => /instructions\.md$|tools\.json$/.test(path)),
    'android/app/src/main/res/values/strings.xml', 'public/app.webmanifest', 'README.md', 'PROMPTS.md',
  ];
  const found = paths.flatMap((path) => withoutComments(readFileSync(path, 'utf8')).split('\n')
    .filter((line) => CALLS_HER_THAT.test(line)).map((line) => `${path}: ${line.trim().slice(0, 120)}`));
  expect(found).toEqual([]);
});

it('each voice agent knows who she is', () => {
  for (const path of files('agents/*/instructions.md')) {
    const text = readFileSync(path, 'utf8');
    expect(text, path).toContain("You are Maaya, the person's gym buddy");
    expect(text, path).toContain('You are an AI and you say so if asked.');
    expect(text, path).toContain('Never say that you trained, that you were there, or that you have a body.');
  }
});
