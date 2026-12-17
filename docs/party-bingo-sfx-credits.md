# Party Bingo — sound & image credits and licence notes

This document records the provenance and licence of the third-party media bundled with
the Party Bingo game. Read it before shipping or redistributing the game.

## Sound effects — BBC Sound Effects archive ("BBC Wind")

Source: <https://sound-effects.bbcrewind.co.uk/> (the BBC Sound Effects Archive).
Clips are served from `apps/web/public/party-bingo/sfx/`, trimmed, loudness-normalised
(EBU R128, I = -16 LUFS, TP = -1.5 dBTP), mono 44.1 kHz, 96 kbps MP3 one-shots.

### Licence — the BBC's "RemArc" content licence

The archive's sounds are **not** public-domain and **not** under an open licence. They are
governed by the BBC's content licence for RemArc (shown on the site at download time and at
`/licensing`). The material points relevant to this game:

- **Permitted use (section 7):** "For non-commercial, personal or research purposes" and
  "for formal education purposes". An internal office-party game with no ads and no charging
  the audience falls under the non-commercial/personal umbrella. **This is the basis on which
  the clips are used here.**
- **You must NOT (section 4):**
  - remove or alter BBC logos / copyright notices, or imply someone else made the content;
  - use the content for harmful, offensive, political-campaign or fundraising purposes;
  - make the BBC content more prominent than non-BBC content, or build a service containing
    only BBC content;
  - claim the BBC endorses, promotes, supplies or approves of you, or that you have exclusive
    access;
  - associate the content with advertising or sponsorship, or **make money from it** (you can't
    charge people to view it);
  - re-upload/share the files themselves (sharing links is OK).
- **You must (section 5):** use the latest version, display it accurately, and **add a credit**
  nearby — e.g. `bbc.co.uk – © copyright [year] BBC` — ideally hyperlinked to the original.
- **Business / commercial use (section 8):** if the game is ever used commercially, to make a
  profit, or by a non-profit/government organisation, or for text-and-data-mining / AI training,
  you need **explicit permission** from the BBC first
  (<https://www.bbc.co.uk/usingthebbc/terms/can-i-use-bbc-content/>).
- The **metadata** is separately under the Open Government Licence v3; the licence above applies
  to the audio content itself.

**Caveat for the user:** this is fine for a private, ad-free, non-commercial office party.
If the game is ever monetised, put behind a paywall, used for marketing, or run by an
organisation, stop and get BBC permission (or swap the clips for a fully cleared library such
as the CC0 Freesound/Kenney sets) before shipping.

### Clip credits (archive ID → title → cue)

| File | BBC archive ID | Archive title | Used as cue |
| --- | --- | --- | --- |
| `drumroll.mp3` | 07011243 | Long drum roll and cymbal crash | draw drumroll |
| `whistle.mp3` | 07045055 | Guard's whistle | number reveal stab |
| `bugle.mp3` | 07009138 | Marine Bugle Call, 'Alert' | first bingo fanfare / "trombones" (76) |
| `cheer.mp3` | 07035071 | 100 men, single cheer | full-house fanfare |
| `sting.mp3` | 07014151 | High pitched warble & sting | fastest-daub sting |
| `buzz.mp3` | 07043324 | Electronic machine buzz | wrong-daub "nope" |
| `quack.mp3` | 07042207 | Duck (Comedy Spot Effect) | "one/two little ducks" (2, 22, 25, 27) |
| `kettle.mp3` | 07067043 | Whistling kettle | "cup of tea" (3, 83) |
| `chime.mp3` | 07027201 | Electronic chime | "stairway/gateway to heaven" (27, 67) |
| `horn.mp3` | 07063159 | Renault 5 – car horn | "here comes Herbie" (53) |
| `bell.mp3` | 07012087 | Desk bell ringing | "knock at the door" (4, 21, 54) |
| `clicks.mp3` | 07014172 | Rapid click sequence | "clickety click" (66) |
| `applause.mp3` | 07047090 | Audience in hall, cheers and applause | "top of the shop" (90) |

Credit line to display near the game (per RemArc section 5):
`Sound effects: BBC Sound Effects Archive — bbc.co.uk – © copyright BBC`.

Clips that stay **synthesized** (no suitable clean recording in the archive, or they fire too
often to justify a file): `daubTap`, `columnTone`, and the nickname kinds `cough` (9),
`drum` (71), `buzz` (13), `fanfare-tiny` (50). The synthesized cues in `audio.ts` are the
automatic fallback for every cue if a clip fails to load or decode.

## Clue pictures — Wikimedia Commons

Source: <https://commons.wikimedia.org/> (the Wikimedia Commons media archive). Images are
served from `apps/web/public/party-bingo/` as `<number>.jpg`.

### Licence — free licences

Every clue photograph is free-licensed on Wikimedia Commons (CC0 / Public domain / CC BY /
CC BY-SA). CC BY-SA images require attribution and share-alike for derivatives; the images
here are served unmodified at a reduced size, and per-image credits (title, author, licence)
are recorded in `apps/web/public/party-bingo/MEDIA-MANIFEST.json`.

> NOTE: Unsplash was the intended source but is not reachable programmatically from this
> environment (its API and site are gated behind an anti-bot challenge). Wikimedia Commons is
> a freely-accessible archive with clear per-image licensing, so it is used instead. The
> generated FLUX sticker PNGs that shipped previously are kept as an in-game fallback
> (`MediaSlot.fallback`), with an emoji glyph as the last resort. See `clues.ts` for the live
> mapping.

### Per-image credits

| # | File | Wikimedia title | Author | Licence |
|---|------|-----------------|--------|---------|
| 2 | `2.jpg` | Yellow rubber duck in Rishon Lezion | Chenspec | CC BY-SA 4.0 |
| 3 | `3.jpg` | A cup of black liquor tea | Billjones94 | CC BY-SA 4.0 |
| 4 | `4.jpg` | Door knocker Puerta del Perdon Seville | Jebulon | CC0 |
| 5 | `5.jpg` | High five greeting | Chakazat | CC BY-SA 4.0 |
| 7 | `7.jpg` | Four leaved clover | Kaybeesquared | CC BY-SA 4.0 |
| 8 | `8.jpg` | Children building snowman | Constance Haslewood | Public domain |
| 9 | `9.jpg` | Generic medicine pills | Subhrajyoti07 | CC BY-SA 4.0 |
| 13 | `13.jpg` | Cat November 2010-1a | Alvesgaspar | CC BY-SA 3.0 |
| 17 | `17.jpg` | Disco Ball (Billings First Congregational) | Chevsapher | CC0 |
| 22 | `22.jpg` | A Duck pond and ducks in Howrah | Billjones94 | CC BY-SA 4.0 |
| 25 | `25.jpg` | Mallard Duck | Mildeep | CC BY-SA 4.0 |
| 27 | `27.jpg` | Aix galericulata (Mandarin duck) | Michael Gäbler | CC BY 3.0 |
| 39 | `39.jpg` | Diminish and Ascend "Staircase to heaven" | Vishal Makwana | CC BY 2.0 |
| 42 | `42.jpg` | Honey Bear Honey Bottle | John M | CC BY-SA 2.0 |
| 50 | `50.jpg` | Changlimithang Archery Ground | Bernard Gagnon | CC BY-SA 4.0 |
| 53 | `53.jpg` | 1957 Volkswagen Beetle | Palauenc05 | CC BY-SA 4.0 |
| 66 | `66.jpg` | Black stiletto high heel shoes | Danÿa | CC BY 4.0 |
| 67 | `67.jpg` | Spiral staircase in the Vatican Museums | Wilfredo Rodríguez | CC0 |
| 71 | `71.jpg` | A drum kit made by Mapex Drums | Mostafameraji | CC BY 4.0 |
| 85 | `85.jpg` | Wye Student Union Disco Rope Lights | Ed1964 | CC BY-SA 4.0 |
| 90 | `90.jpg` | Shop front West Green Road Haringey London | Acabashi | CC BY-SA 4.0 |