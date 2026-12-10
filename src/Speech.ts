import { Stack, Token } from 'aws-cdk-lib';
import { RegionInfo } from 'aws-cdk-lib/region-info';
import { Construct } from 'constructs';

/**
 * How much background noise voice activity detection tolerates before it
 * treats sound as the caller speaking.
 *
 * @see https://docs.aws.amazon.com/lexv2/latest/APIReference/API_BotLocaleImportSpecification.html
 */
export enum SpeechDetectionSensitivity {
  /** The Lex default. */
  DEFAULT = 'Default',
  /** For callers in noisy places, such as a car or a shop floor. */
  HIGH_NOISE_TOLERANCE = 'HighNoiseTolerance',
  /** For the noisiest environments. */
  MAXIMUM_NOISE_TOLERANCE = 'MaximumNoiseTolerance',
}

/**
 * Bedrock speech-to-speech models for a locale's `speechFoundationModelArn`.
 * With one set, Lex hears and speaks through the model (unifiedSpeechSettings)
 * instead of Amazon Polly.
 */
export class SpeechFoundationModel {
  /** Model ID of Amazon Nova 2 Sonic. */
  public static readonly NOVA_2_SONIC = 'amazon.nova-2-sonic-v1:0';

  /**
   * The foundation-model ARN for a model ID in the stack's region.
   * @param scope any construct in the stack the bot is in
   * @param modelId a Bedrock model ID, for example `SpeechFoundationModel.NOVA_2_SONIC`
   */
  public static arn(scope: Construct, modelId: string): string {
    const { region } = Stack.of(scope);
    const partition = Token.isUnresolved(region)
      ? Stack.of(scope).partition
      : (RegionInfo.get(region).partition ?? 'aws');
    return `arn:${partition}:bedrock:${region}::foundation-model/${modelId}`;
  }

  /**
   * The Amazon Nova 2 Sonic ARN in the stack's region.
   * @param scope any construct in the stack the bot is in
   */
  public static novaSonic(scope: Construct): string {
    return SpeechFoundationModel.arn(scope, SpeechFoundationModel.NOVA_2_SONIC);
  }
}
