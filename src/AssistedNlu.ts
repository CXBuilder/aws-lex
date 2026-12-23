/**
 * How Lex uses the LLM to understand the caller.
 *
 * @see https://docs.aws.amazon.com/lexv2/latest/dg/assisted-nlu-modes.html
 */
export enum AssistedNluMode {
  /**
   * The LLM classifies every turn and fills slot values.
   * AWS recommends it for new bots and bots with fewer than 20 sample utterances per intent.
   */
  PRIMARY = 'Primary',
  /**
   * Traditional NLU runs first; the LLM runs only when confidence is below the
   * threshold, the input routes to FallbackIntent, or a slot value is not captured.
   * Use it for an existing bot that already performs well.
   */
  FALLBACK = 'Fallback',
  /**
   * The LLM also decides the next step of the conversation: what to ask and how to respond.
   * Leave prompts out of slots and intents, because Lex plays a configured prompt word for word.
   *
   * A named alias such as `live` answers only when the account has an Amazon Connect instance
   * on Amazon Connect Customer (unlimited AI) pricing. The test alias works without it.
   *
   * @see https://docs.aws.amazon.com/lexv2/latest/dg/generative-llm-dialog-management.html
   */
  DIALOG_MANAGER = 'DialogManager',
}

/**
 * Assisted NLU settings for a locale. Assisted NLU uses an LLM, managed by Lex,
 * to pick intents and fill slots from the intent and slot names and descriptions.
 * It is included in standard Lex pricing.
 *
 * @see https://docs.aws.amazon.com/lexv2/latest/dg/assisted-nlu.html
 */
export interface AssistedNluSettings {
  /**
   * @default AssistedNluMode.PRIMARY
   */
  readonly mode?: AssistedNluMode;

  /**
   * Ask the caller a clarifying question when an utterance could match several intents
   * (intent disambiguation). Lex offers the intents' display names, or their names when
   * no display name is set.
   *
   * @default true
   */
  readonly clarifyAmbiguousIntents?: boolean;

  /**
   * The most intents (2 to 5) offered in a clarifying question.
   *
   * @default 3 (the Lex default)
   */
  readonly maxDisambiguationIntents?: number;

  /**
   * The message spoken or shown before the options in a clarifying question.
   *
   * @default the Lex default message
   */
  readonly disambiguationMessage?: string;
}
