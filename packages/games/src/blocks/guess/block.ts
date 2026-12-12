/**
 * Guess block, `multiple-choice`. Show a prompt/image, give options, one is
 * correct (withheld until reveal). Contributes a leaderboard of correct guesses.
 */
import { isEligible } from '@doot-games/engine'
import {
  type BlockResultsContext,
  type ResultsFragment,
  type RevealContext,
  defineBlock,
  promptText,
  z,
} from '@doot-games/sdk'
import GuessHost from './GuessHost.vue'
import GuessPlayer from './GuessPlayer.vue'
import GuessReveal from './GuessReveal.vue'

export const guessOptionSchema = z.object({
  label: z.string().default(''),
  sublabel: z
    .string()
    .optional()
    .describe('Optional small print under the answer, e.g. the series a character is from.'),
  image: z.string().optional(),
})

export const guessContentSchema = z.object({
  subject: z.string().default('').describe('Optional label shown on the big screen, e.g. a category.'),
  prompt: promptText('Who is this?'),
  image: z.string().default('').describe('Optional picture shown with the question.'),
  audio: z
    .string()
    .default('')
    .describe('Optional audio clip URL (for Name That Tune). The big screen plays it.'),
  timer: z
    .number()
    .int()
    .nonnegative()
    .nullable()
    .default(20)
    .describe('Seconds to answer. Turn off for an untimed round.'),
  hideUntilReveal: z
    .boolean()
    .default(true)
    .describe('Keep where people answered secret until you reveal, for a real reveal moment. Turn off to show a live tally as answers come in.'),
  options: z.array(guessOptionSchema).min(2).describe('At least two answers to choose from.'),
  /** Correct option index; stripped to -1 in the published content. */
  correct: z.number().int().default(0),
  optionLayout: z
    .enum(['auto', 'grid', 'list'])
    .default('auto')
    .describe('Big-screen answer layout. Auto stacks into one column when answers have pictures or long text, else a 2-up grid.'),
  showLetters: z
    .boolean()
    .default(true)
    .describe('Show the A/B/C/D letter on each answer. Turn off for a cleaner, picture-led board (the pictures get bigger).'),
  revealImage: z
    .string()
    .default('')
    .describe('Optional picture shown on the big screen at the reveal, in place of the question picture (e.g. the answer in context).'),
})
  // An index past the last option is an answer nobody can pick. -1 (the redacted
  // key) still passes. Zod 4 keeps the object def, so SchemaForm still reads it.
  .refine((c) => c.correct < c.options.length, { message: 'The correct answer must be one of the options.', path: ['correct'] })

export type GuessContent = z.infer<typeof guessContentSchema>
export interface GuessInput {
  choice: number | null
}

export const guessBlock = defineBlock<GuessContent, GuessInput>({
  kind: 'guess',
  name: 'Guess',
  scoring: 'Each correct answer scores a point.',
  contentSchema: guessContentSchema,
  defaultContent: () => ({
    subject: '',
    prompt: 'Who is this?',
    image: '',
    audio: '',
    timer: 20,
    hideUntilReveal: true,
    options: [{ label: 'Option A' }, { label: 'Option B' }, { label: 'Option C' }, { label: 'Option D' }],
    correct: 0,
    optionLayout: 'auto',
    showLetters: true,
    revealImage: '',
  }),
  defaultTimer: 20,
  timerOf: (c) => c.timer,
  emptyInput: () => ({ choice: null }),
  isComplete: (_c, input) => input.choice != null,
  PlayerInput: GuessPlayer,
  HostDisplay: GuessHost,
  PlayerReveal: GuessReveal,
  // Withhold the answer index AND the reveal picture (it can BE the answer) until
  // the reveal; the question image and the options stay (shown during play).
  redactContent: (c) => ({ ...c, correct: -1, revealImage: '' }),
  answerOf: (c) => ({ correct: c.correct }),
  // Public per-round reveal so phones can show right/wrong feedback. The correct
  // answer is only meant to be secret BEFORE reveal; publishing it now is fine.
  revealSummary: (ctx: RevealContext<GuessContent, GuessInput>) => {
    const correctIndex = (ctx.answer as { correct?: number } | undefined)?.correct ?? -1
    return {
      correctIndex,
      correctLabel: ctx.content.options[correctIndex]?.label ?? '',
      // The reveal picture is withheld from the published config; carry it here so
      // phones can show it at the reveal (this payload is published only at reveal).
      revealImage: ctx.content.revealImage ?? '',
    }
  },
  aggregate: (ctx: BlockResultsContext<GuessContent, GuessInput>): ResultsFragment => {
    const tallies = ctx.players.map((p) => ({
      id: p.id,
      name: p.name,
      joinedAtIndex: p.joinedAtIndex,
      correct: 0,
      eligible: 0,
    }))
    for (const { index } of ctx.rounds) {
      const correctIndex = (ctx.answerFor(index) as { correct?: number } | undefined)?.correct
      const inputs = ctx.inputsFor(index)
      for (const t of tallies) {
        if (!isEligible(t.joinedAtIndex, index)) continue
        t.eligible++
        const input = inputs.get(t.id)
        // Only a correct answer scores. A wrong or missing answer earns nothing.
        if (input && input.choice != null && input.choice === correctIndex) t.correct++
      }
    }
    tallies.sort((a, b) => b.correct - a.correct || a.name.localeCompare(b.name))
    return {
      leaderboard: tallies.map((t) => ({
        id: t.id,
        name: t.name,
        score: t.correct,
        detail: `${t.correct} / ${t.eligible}`,
      })),
      stats: [
        { label: 'Guess rounds', value: ctx.rounds.length },
      ],
    }
  },
})
