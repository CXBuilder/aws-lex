import { IFunction } from 'aws-cdk-lib/aws-lambda';
import { CfnBot } from 'aws-cdk-lib/aws-lex';
import { ServicePrincipal } from 'aws-cdk-lib/aws-iam';
import { AudioFillerSettings } from './AudioFiller';
import { VocabularyPhrase } from './CustomVocabulary';
import { Intent } from './Intent';
import { SlotType } from './SlotType';
import { Stack } from 'aws-cdk-lib';
import { Construct } from 'constructs';
import { AssistedNluSettings } from './AssistedNlu';
import { SpeechDetectionSensitivity } from './Speech';
import { assistedNluToCdk } from './utils/assistedNlu';
import { customVocabularyToCdk } from './utils/customVocabulary';

export declare type VoiceEngine =
  | 'generative'
  | 'long-form'
  | 'neural'
  | 'standard';

export interface LocaleCodeHook {
  /**
   * The lambda function that will be invoked
   */
  readonly fn: IFunction;
  /**
   * Whether to invoke the lambda for each dialog turn
   */
  readonly dialog?: boolean;
  /**
   * Whether to invoke the lambda for each intent fulfillment
   */
  readonly fulfillment?: boolean;
}

export interface LocaleProps {
  readonly localeId: string;
  readonly nluConfidenceThreshold?: number;
  readonly voiceId?: string;
  readonly description?: string;
  readonly engine?: VoiceEngine;
  readonly intents?: Intent[];
  readonly slotTypes?: SlotType[];
  readonly codeHook?: LocaleCodeHook;
  /**
   * Bedrock foundation model ARN for speech (e.g. Amazon Nova Sonic).
   * When set, voiceSettings is omitted and unifiedSpeechSettings is set instead,
   * so the model both hears and speaks for the bot.
   * Use `SpeechFoundationModel.novaSonic(scope)` for Amazon Nova 2 Sonic in the stack's region.
   * Example: 'arn:aws:bedrock:us-east-1::foundation-model/amazon.nova-2-sonic-v1:0'
   */
  readonly speechFoundationModelArn?: string;
  /**
   * Use an LLM to pick intents and fill slots (assisted NLU), and to ask a
   * clarifying question when an utterance could match several intents.
   * Give every intent a `description`: it is the LLM's main signal.
   *
   * @default assisted NLU off
   */
  readonly assistedNlu?: AssistedNluSettings;
  /**
   * How much background noise voice activity detection tolerates.
   *
   * @default the Lex default (SpeechDetectionSensitivity.DEFAULT)
   */
  readonly speechDetectionSensitivity?: SpeechDetectionSensitivity;
  /**
   * Override the initialResponseSetting on the auto-generated FallbackIntent.
   */
  readonly fallbackIntentInitialResponseSetting?: CfnBot.InitialResponseSettingProperty;
  /**
   * Phrases that speech recognition should expect, such as product names, up to 500.
   * They help while the bot listens for an intent; for slot values, set
   * `useValuesAsCustomVocabulary` on the `SlotType`.
   *
   * @default none
   * @see https://docs.aws.amazon.com/lexv2/latest/dg/vocab.html
   */
  readonly customVocabulary?: VocabularyPhrase[];
  /**
   * Sound to play while the caller waits for the bot, an AI agent or a Lambda function to respond.
   *
   * @default silence
   */
  readonly audioFiller?: AudioFillerSettings;
}

export class Locale {
  localeId: string;

  /**
   * If not provided, will default to bot default value
   */
  nluConfidenceThreshold?: number;

  voiceId?: string;

  description?: string;

  /**
   * @default LexDefaults.engine
   */
  engine?: VoiceEngine;

  /**
   * Defines an intent and its associated utterances
   */
  intents?: Intent[] = [];

  /**
   * Any non-standard slot types required
   */
  slotTypes?: SlotType[];

  /**
   * Optional dialog and fulfillment hooks
   */
  codeHook?: LocaleCodeHook;
  speechFoundationModelArn?: string;
  assistedNlu?: AssistedNluSettings;
  speechDetectionSensitivity?: SpeechDetectionSensitivity;
  fallbackIntentInitialResponseSetting?: CfnBot.InitialResponseSettingProperty;
  customVocabulary?: VocabularyPhrase[];
  audioFiller?: AudioFillerSettings;

  constructor(props: LocaleProps) {
    this.localeId = props.localeId;
    this.nluConfidenceThreshold = props.nluConfidenceThreshold;
    this.voiceId = props.voiceId;
    this.description = props.description;
    this.engine = props.engine;
    this.intents = props.intents;
    this.slotTypes = props.slotTypes;
    this.codeHook = props.codeHook;
    this.speechFoundationModelArn = props.speechFoundationModelArn;
    this.assistedNlu = props.assistedNlu;
    this.speechDetectionSensitivity = props.speechDetectionSensitivity;
    this.fallbackIntentInitialResponseSetting = props.fallbackIntentInitialResponseSetting;
    this.customVocabulary = props.customVocabulary;
    this.audioFiller = props.audioFiller;
  }

  public toCdk(botNluConfidenceThreshold: number): CfnBot.BotLocaleProperty {
    const dialogCodeHook = this.codeHook?.dialog ?? false;
    const fulfillmentCodeHook = this.codeHook?.fulfillment ?? false;

    return {
      localeId: this.localeId,
      nluConfidenceThreshold:
        this.nluConfidenceThreshold ?? botNluConfidenceThreshold,
      voiceSettings: this.voiceId && !this.speechFoundationModelArn
        ? { voiceId: this.voiceId, engine: this.engine ?? 'neural' }
        : undefined,
      unifiedSpeechSettings: this.speechFoundationModelArn
        ? {
            speechFoundationModel: {
              modelArn: this.speechFoundationModelArn,
              voiceId: this.voiceId,
            },
          }
        : undefined,
      speechDetectionSensitivity: this.speechDetectionSensitivity,
      generativeAiSettings: this.assistedNlu
        ? assistedNluToCdk(this.assistedNlu)
        : undefined,
      slotTypes: (this.slotTypes ?? []).map((s) => s.toCdk()),
      customVocabulary: this.customVocabulary?.length
        ? customVocabularyToCdk(this.localeId, this.customVocabulary)
        : undefined,
      intents: [
        ...(this.intents ?? []).map((intent) =>
          intent.toCdk(dialogCodeHook, fulfillmentCodeHook)
        ),
        {
          name: 'FallbackIntent',
          dialogCodeHook: { enabled: dialogCodeHook },
          fulfillmentCodeHook: { enabled: fulfillmentCodeHook },
          parentIntentSignature: 'AMAZON.FallbackIntent',
          initialResponseSetting: this.fallbackIntentInitialResponseSetting,
        },
      ],
      description: this.description,
    };
  }

  /**
   * Allows all bot aliases to invoke the code hook lambda.
   */
  public addPermission(scope: Construct, botId: string): void {
    const { region, account } = Stack.of(scope);
    this.codeHook?.fn.addPermission(`lex-lambda-invoke-${this.localeId}`, {
      principal: new ServicePrincipal('lexv2.amazonaws.com'),
      action: 'lambda:InvokeFunction',
      sourceArn: `arn:aws:lex:${region}:${account}:bot-alias/${botId}/*`,
    });
  }
}
