import { Stack } from 'aws-cdk-lib';
import { Effect, PolicyStatement } from 'aws-cdk-lib/aws-iam';
import { IKey } from 'aws-cdk-lib/aws-kms';
import { CfnBot } from 'aws-cdk-lib/aws-lex';
import { Construct } from 'constructs';
import { AudioFillerSettings } from './AudioFiller';
import { Bot } from './Bot';
import { Intent } from './Intent';
import { Locale } from './Locale';
import { SpeechDetectionSensitivity, SpeechFoundationModel } from './Speech';

export interface ConnectAgentBotLocale {
  readonly localeId: string;
  readonly voiceId?: string;
  /**
   * @default amazon.nova-2-sonic-v1:0 in the stack's region
   */
  readonly speechFoundationModelArn?: string;
  /**
   * How much background noise voice activity detection tolerates.
   *
   * @default the Lex default
   */
  readonly speechDetectionSensitivity?: SpeechDetectionSensitivity;
  /**
   * Sound to play while the caller waits for the AI agent.
   *
   * @default silence
   */
  readonly audioFiller?: AudioFillerSettings;
}

export interface ConnectAgentBotProps {
  readonly name: string;
  readonly assistantArn: string;
  /**
   * The customer managed KMS key the assistant is encrypted with. The bot role gets to use it,
   * through the assistant only. The key policy must let the account's IAM policies grant
   * access, as the default key policy does.
   *
   * @default the assistant has no customer managed key
   */
  readonly assistantKey?: IKey;
  readonly locales: ConnectAgentBotLocale[];
  readonly connectInstanceArn: string;
}

export class ConnectAgentBot extends Bot {
  constructor(scope: Construct, id: string, props: ConnectAgentBotProps) {
    const { name, assistantArn, assistantKey, locales, connectInstanceArn } = props;

    const qInConnectIntent = new Intent({
      name: 'AmazonQinConnect',
      parentIntentSignature: 'AMAZON.QInConnectIntent',
      qInConnectAssistantArn: assistantArn,
      fulfillmentPrompt: '((x-amz-lex:q-in-connect-response))',
    });

    const endConversation: CfnBot.DialogStateProperty = {
      dialogAction: { type: 'EndConversation' },
    };

    const fallbackIntentInitialResponseSetting: CfnBot.InitialResponseSettingProperty =
      {
        nextStep: { dialogAction: { type: 'InvokeDialogCodeHook' } },
        codeHook: {
          enableCodeHookInvocation: true,
          isActive: true,
          postCodeHookSpecification: {
            successNextStep: endConversation,
            failureNextStep: endConversation,
            timeoutNextStep: endConversation,
          },
        },
      };

    super(scope, id, {
      name,
      connectInstanceArn,
      locales: locales.map(
        ({
          localeId,
          voiceId,
          speechFoundationModelArn = SpeechFoundationModel.novaSonic(scope),
          speechDetectionSensitivity,
          audioFiller,
        }) =>
          new Locale({
            localeId,
            speechFoundationModelArn,
            speechDetectionSensitivity,
            voiceId,
            fallbackIntentInitialResponseSetting,
            audioFiller,
            intents: [qInConnectIntent],
          }),
      ),
    });

    const { region, account } = Stack.of(this);
    this.role.addToPrincipalPolicy(
      new PolicyStatement({
        effect: Effect.ALLOW,
        actions: ['wisdom:GetAssistant', 'wisdom:CreateSession'],
        resources: [assistantArn, `${assistantArn}/*`],
      }),
    );
    this.role.addToPrincipalPolicy(
      new PolicyStatement({
        effect: Effect.ALLOW,
        actions: ['wisdom:SendMessage', 'wisdom:GetNextMessage'],
        resources: [`arn:aws:wisdom:${region}:${account}:session/*`],
      }),
    );
    if (assistantKey) {
      this.role.addToPrincipalPolicy(
        new PolicyStatement({
          effect: Effect.ALLOW,
          actions: ['kms:Decrypt', 'kms:GenerateDataKey'],
          resources: [assistantKey.keyArn],
          conditions: {
            StringEquals: { 'kms:ViaService': `wisdom.${region}.amazonaws.com` },
          },
        }),
      );
    }
  }
}
