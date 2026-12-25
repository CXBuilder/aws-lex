import { Stack } from 'aws-cdk-lib';
import { Effect, PolicyStatement } from 'aws-cdk-lib/aws-iam';
import { CfnBot } from 'aws-cdk-lib/aws-lex';
import { Construct } from 'constructs';
import { Bot } from './Bot';
import { Intent } from './Intent';
import { Locale } from './Locale';
import { SpeechDetectionSensitivity, SpeechFoundationModel } from './Speech';
import { partitionOf } from './utils/partition';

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
}

export interface ConnectAgentBotProps {
  readonly name: string;
  readonly assistantArn: string;
  readonly locales: ConnectAgentBotLocale[];
  readonly connectInstanceArn: string;
}

export class ConnectAgentBot extends Bot {
  constructor(scope: Construct, id: string, props: ConnectAgentBotProps) {
    const { name, assistantArn, locales, connectInstanceArn } = props;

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
        }) =>
          new Locale({
            localeId,
            speechFoundationModelArn,
            speechDetectionSensitivity,
            voiceId,
            fallbackIntentInitialResponseSetting,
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
        resources: [`arn:${partitionOf(this)}:wisdom:${region}:${account}:session/*`],
      }),
    );
  }
}
