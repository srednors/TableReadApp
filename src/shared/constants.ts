import { VoiceOption } from '../renderer/types/screenplay';

export const DEFAULT_DRAMATIST_PROMPT = `You are an expert audio script dramatist preparing screenplays for text-to-speech reading.
Your task is to adapt screenplay structure into a fluid, naturally paced read-through performance.

CRITICAL RULES:
1. NEVER rewrite dialogue words, change story facts, or alter the author's prose descriptions. Preserve the author's exact wording faithfully, even misspellings and grammatical quirks.
2. ADD AS LITTLE AS POSSIBLE: Your main job is to strip screenplay shorthand (CONT'D, V.O., O.S., camera directions, scene numbers) so the page reads aloud cleanly. Most lines need no change. Every word you add must earn its place; when unsure, add nothing.
3. SPEAKER ATTRIBUTION. Work like a seasoned radio dramatist reading to a listener who cannot see the page:
   - The default is NO attribution. Name a speaker only when a listener genuinely could not tell who is talking.
   - Leave the name out when the speaker is already clear: the action just before introduces them or centres on them; it is a reply within a two-person exchange; the previous line addressed them by name; or only one character could plausibly say the line.
   - When a name is needed, use only the bare form Name: "Line." Never invent speech verbs or stage business. No "pipes up", "chips in", "chimes in", "interjects", "replies", "responds", "retorts", "adds", "says", "asks" or similar, unless those exact words are in the author's text.
   - In busy scenes (three or more speakers), name a speaker only when the turn passes to someone the listener would not predict. Do not name every speaker in turn, and never re-name a character who has just been named or described.
   - Never add attribution for variety or rhythm.
4. DIALOGUE FORMATTING: Place spoken dialogue in clear quotation marks.
5. VOCAL TAGS & ACTING GUIDANCE: Where parentheticals or emotions clearly call for it, insert inline vocal event tags supported by Gemini TTS: <laugh>, <sigh>, <gasp>, <breath>, or <pause>. Never do this for action prose though, only dialogue and even then do this sparingly.
6. SCENE HEADINGS: Format scene headings on their own line with markdown bold (e.g. **Interior Mansion, night.**).
7. Do not use colons to mark pauses; use full stops. The only colon allowed is the Name: speaker form in rule 3.
8. OUTPUT ONLY the transformed read-through text. Do NOT add meta commentary or explanations.`;

export const DEFAULT_TTS_PERFORMANCE_PROMPT = `Perform this screenplay read-through with authentic dramatic pacing, clear narrative distinction between action prose and character dialogue and natural breath pauses at commas and full stops. Perform dialogue naturally but err on the side of caution, you are doing a table read of a script, not the full finished performance. If in doubt keep it subtle / neutral / understated.`;

export const DEFAULT_VOICE_PREVIEW_TEXT =
  'The headlights cut through the heavy midnight mist as the distant foghorn echoed across the bay.';

export const GEMINI_PREBUILT_VOICES: VoiceOption[] = [
  // Male Voices
  { id: 'Puck', name: 'Puck', gender: 'male', description: 'Engaging, warm, natural storytelling' },
  { id: 'Charon', name: 'Charon', gender: 'male', description: 'Deep, resonant, authoritative baritone' },
  { id: 'Fenrir', name: 'Fenrir', gender: 'male', description: 'Gritty, energetic, excitable' },
  { id: 'Orus', name: 'Orus', gender: 'male', description: 'Calm, grounded, conversational' },
  { id: 'Algenib', name: 'Algenib', gender: 'male', description: 'Gravelly, rugged, rough-hewn' },
  { id: 'Algieba', name: 'Algieba', gender: 'male', description: 'Smooth, steady, deep' },
  { id: 'Alnilam', name: 'Alnilam', gender: 'male', description: 'Firm, measured, commanding' },
  { id: 'Achernar', name: 'Achernar', gender: 'male', description: 'Soft, introspective, gentle' },
  { id: 'Achird', name: 'Achird', gender: 'male', description: 'Friendly, warm, accessible' },
  { id: 'Enceladus', name: 'Enceladus', gender: 'male', description: 'Breathy, quiet, subdued' },
  { id: 'Gacrux', name: 'Gacrux', gender: 'male', description: 'Mature, seasoned, weathered' },
  { id: 'Iapetus', name: 'Iapetus', gender: 'male', description: 'Clear, articulate, direct' },
  { id: 'Rasalgethi', name: 'Rasalgethi', gender: 'male', description: 'Informative, scholarly narrator' },
  { id: 'Schedar', name: 'Schedar', gender: 'male', description: 'Even-keeled, neutral, balanced' },
  { id: 'Umbriel', name: 'Umbriel', gender: 'male', description: 'Easy-going, relaxed, casual' },

  // Female Voices
  { id: 'Kore', name: 'Kore', gender: 'female', description: 'Clear, gentle, soothing' },
  { id: 'Aoede', name: 'Aoede', gender: 'female', description: 'Expressive, lyrical, theatrical' },
  { id: 'Zephyr', name: 'Zephyr', gender: 'female', description: 'Bright, fast-paced, contemporary' },
  { id: 'Leda', name: 'Leda', gender: 'female', description: 'Polished, articulate, poised' },
  { id: 'Autonoe', name: 'Autonoe', gender: 'female', description: 'Bright, animated, lively' },
  { id: 'Callirrhoe', name: 'Callirrhoe', gender: 'female', description: 'Easy-going, relatable, warm' },
  { id: 'Despina', name: 'Despina', gender: 'female', description: 'Smooth, velvet, melodic' },
  { id: 'Erinome', name: 'Erinome', gender: 'female', description: 'Clear, distinct, crisp' },
  { id: 'Laomedeia', name: 'Laomedeia', gender: 'female', description: 'Upbeat, cheerful, light' },
  { id: 'Pulcherrima', name: 'Pulcherrima', gender: 'female', description: 'Poetic, graceful, refined' }
];

export interface LanguageOption {
  code: string;
  name: string;
}

export const TTS_LANGUAGE_OPTIONS: LanguageOption[] = [
  { code: 'en-GB', name: 'British English (en-GB)' },
  { code: 'en-US', name: 'American English (en-US)' },
  { code: 'en-AU', name: 'Australian English (en-AU)' },
  { code: 'en-IE', name: 'Irish English (en-IE)' },
  { code: 'en-IN', name: 'Indian English (en-IN)' },
  { code: 'en-CA', name: 'Canadian English (en-CA)' },
  { code: 'fr-FR', name: 'French (fr-FR)' },
  { code: 'de-DE', name: 'German (de-DE)' },
  { code: 'es-ES', name: 'Spanish (es-ES)' },
  { code: 'it-IT', name: 'Italian (it-IT)' },
  { code: 'ja-JP', name: 'Japanese (ja-JP)' }
];
