/**
 * The real-sound map for Party Bingo: which BBC Sound Effects archive clip
 * (served from /party-bingo/sfx/) backs each cue, and the per-number iconic
 * cues that get a real recording instead of synthesis.
 *
 * All clips are from the BBC Wind library (https://sound-effects.bbcrewind.co.uk),
 * trimmed + loudness-normalised to mono 44.1 kHz 96 kbps MP3 one-shots. They are
 * licensed under the BBC's RemArc terms (non-commercial / personal / educational
 * use only) - see docs/party-bingo-sfx-credits.md for the full per-clip credits
 * and the licence caveat. The synthesized cues in audio.ts remain the fallback:
 * if a file fails to load or decode, the cue silently falls back to synthesis.
 *
 * Pure data + lookup (unit-tested); playback lives in audio.ts.
 */

/** Base path the optimised clips are served from (repo convention: public/). */
export const SFX_BASE = "/party-bingo/sfx/";

/** Show cue -> clip file. Each is a one-shot; nothing loops or beds. */
export const CUE_FILES: Record<string, string> = {
  drumroll: "drumroll.mp3", // BBC 07011243 - Long drum roll and cymbal crash
  reveal: "whistle.mp3", // BBC 07045055 - Guard's whistle (the number reveal stab)
  fanfare: "bugle.mp3", // BBC 07009138 - Marine Bugle Call, 'Alert' (first bingo)
  fullHouseFanfare: "cheer.mp3", // BBC 07035071 - 100 men, single cheer (full house)
  fastSting: "sting.mp3", // BBC 07014151 - High pitched warble & sting (fastest daub)
  nope: "buzz.mp3", // BBC 07043324 - Electronic machine buzz (wrong daub)
};

/**
 * Iconic per-number cues that get a real recording. Keyed by the same
 * NicknameSfxKind values as sfx-map.ts; a kind absent here keeps its synthesized
 * cue. daubTap and columnTone stay synthesized (they fire constantly and need to
 * be instant + tiny).
 */
export const NICKNAME_FILES: Record<string, string> = {
  quack: "quack.mp3", // BBC 07042207 - Duck (Comedy Spot Effect)
  tea: "kettle.mp3", // BBC 07067043 - Whistling kettle (cup of tea)
  chime: "chime.mp3", // BBC 07027201 - Electronic chime (stairway/gateway to heaven)
  beep: "horn.mp3", // BBC 07063159 - Renault 5 car horn (here comes Herbie)
  knock: "bell.mp3", // BBC 07012087 - Desk bell ringing (knock at the door)
  click: "clicks.mp3", // BBC 07014172 - Rapid click sequence (clickety click)
  brass: "bugle.mp3", // BBC 07009138 - Marine Bugle Call, 'Alert' (trombones)
  top: "applause.mp3", // BBC 07047090 - Audience cheers and applause (top of the shop)
};

/** Resolve a show cue to its clip URL, or null when it stays synthesized. */
export function cueFileUrl(cue: string): string | null {
  const file = CUE_FILES[cue];
  return file ? SFX_BASE + file : null;
}

/** Resolve a nickname cue kind to its clip URL, or null when synthesized. */
export function nicknameFileUrl(kind: string): string | null {
  const file = NICKNAME_FILES[kind];
  return file ? SFX_BASE + file : null;
}