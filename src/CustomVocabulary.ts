/** A phrase speech recognition should expect. */
export interface VocabularyPhrase {
  /**
   * The phrase as people say it, up to 100 characters. Write letters that are said one by one
   * with a period and a space, for example "J. P. Morgan".
   */
  readonly phrase: string;
  /**
   * How strongly to favor the phrase, 0 to 3. Use a higher weight for rare words and words
   * that are hard to pronounce.
   *
   * @default the Lex default
   */
  readonly weight?: number;
  /**
   * How to write the phrase in the transcript, up to 100 characters.
   *
   * @default the phrase
   */
  readonly displayAs?: string;
}
