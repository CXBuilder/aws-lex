import { Token } from 'aws-cdk-lib';
import { CfnBot } from 'aws-cdk-lib/aws-lex';
import { VocabularyPhrase } from '../CustomVocabulary';

export function customVocabularyToCdk(
  localeId: string,
  phrases: VocabularyPhrase[]
): CfnBot.CustomVocabularyProperty {
  if (phrases.length > 500) {
    throw new Error(
      `Locale ${localeId} has ${phrases.length} custom vocabulary phrases; Lex allows 500.`
    );
  }
  for (const { phrase, weight } of phrases) {
    if (
      weight !== undefined &&
      !Token.isUnresolved(weight) &&
      !(Number.isInteger(weight) && weight >= 0 && weight <= 3)
    ) {
      throw new Error(`Custom vocabulary phrase "${phrase}" has weight ${weight}; use 0, 1, 2 or 3.`);
    }
  }
  return {
    customVocabularyItems: phrases.map(({ phrase, weight, displayAs }) => ({
      phrase,
      weight,
      displayAs,
    })),
  };
}
