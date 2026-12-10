import { Token } from 'aws-cdk-lib';
import { CfnBot } from 'aws-cdk-lib/aws-lex';
import { AssistedNluMode, AssistedNluSettings } from '../AssistedNlu';

/**
 * Turns assisted NLU settings into the locale's generativeAiSettings.
 */
export function assistedNluToCdk(
  settings: AssistedNluSettings
): CfnBot.GenerativeAISettingsProperty {
  const {
    mode = AssistedNluMode.PRIMARY,
    clarifyAmbiguousIntents = true,
    maxDisambiguationIntents,
    disambiguationMessage,
  } = settings;

  if (
    maxDisambiguationIntents !== undefined &&
    !Token.isUnresolved(maxDisambiguationIntents) &&
    (maxDisambiguationIntents < 2 || maxDisambiguationIntents > 5)
  ) {
    throw new Error(
      `maxDisambiguationIntents must be between 2 and 5, got ${maxDisambiguationIntents}.`
    );
  }

  return {
    runtimeSettings: {
      nluImprovementSpecification: {
        enabled: true,
        assistedNluMode: mode,
        intentDisambiguationSettings: clarifyAmbiguousIntents
          ? {
              enabled: true,
              maxDisambiguationIntents,
              customDisambiguationMessage: disambiguationMessage,
            }
          : undefined,
      },
    },
  };
}
