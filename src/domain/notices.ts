// Each text names the thing it holds for: a live call, or something in the app. And each says who Sarvam is, because
// nobody knows which one a person reads first.
const SARVAM = 'Sarvam AI, the company that runs Maaya’s voice';

/** How long the voice service keeps a call. Change it only after the owner has changed the setting there. */
export const RETENTION_TEXT = 'Sarvam keeps the recordings of live calls until we delete them.';
/** Before the first call. */
export const CALLS_TEXT = `A live call goes through ${SARVAM}. It gets your name and your workouts, records the call and writes it down. ${RETENTION_TEXT} We keep only short notes.`;
/** In Settings: the two side by side, because they are not the same. */
export const TWO_KINDS_TEXT = `Live calls are recorded. ${RETENTION_TEXT} What you say in the app outside a live call goes to Sarvam too. We do not keep those recordings, and we do not know how long Sarvam keeps them.`;

/** What the coach's ideas are made from. Shown where calls are agreed to, and in Settings. */
export const CALL_IDEAS_TEXT =
  'Before a call, Sarvam also gets your workout, how it felt, the time of day and how you eat, for ideas about food and stretching. For these ideas it does not get your name or your injuries.';

/** Beside the switch for the hands-free workout. */
export const HANDS_FREE_TEXT =
  `While this is on, short sounds near your phone go to ${SARVAM}, to find these words and to notice pain. We do not keep these sounds. We do not know how long Sarvam keeps them.`;

/** Beside the note of a log. */
export const NOTE_CHECK_TEXT = `When you save, your note goes to ${SARVAM}, to check for pain or feeling faint.`;

/** Said before the first voice note. Change the last sentence when Sarvam has told the owner how long it keeps a clip. */
export const VOICE_NOTE_TEXT =
  `Your voice note goes to ${SARVAM}. It is written down there, and your words are read once more. We do not keep the recording. We do not know how long Sarvam keeps it.`;

/** Under the first words of the chat. */
export const TALK_TEXT =
  `This chat is not a live call. What you say here goes to ${SARVAM}, to be written down. Your words, your name and your workouts are read there, so that Maaya can answer. We do not keep this recording or this talk. We do not know how long Sarvam keeps them.`;

/** Said before the first photo of a page. Sarvam's own pages say 45 days and 8 days. Change it when the owner has an answer. */
export const DOCUMENT_TEXT = 'Sarvam may keep the photo for up to 45 days. We cannot delete it there sooner.';
/** Where a photo goes. */
export const DOCUMENT_WHERE_TEXT = `Your photo goes to ${SARVAM}. It also turns photos into text.`;
export const DOCUMENT_DEMO_TEXT = 'This is a demo. Please use a made-up page, not your real health papers.';

/** Beside the microphone of a form. */
export const FORM_VOICE_TEXT =
  `What you say here goes to ${SARVAM}, to be written down and read.`;
/** The paragraph after it. In one piece they are taller than a small window with large text. */
export const FORM_KEEPS_TEXT = 'We do not keep the recording. We do not know how long Sarvam keeps it.';

/** Before everything is deleted. */
export const NOT_DELETED_TEXT = `${SARVAM}, can still have recordings of your live calls, and copies of what you said in the app and of your photos. This does not delete them there.`;
