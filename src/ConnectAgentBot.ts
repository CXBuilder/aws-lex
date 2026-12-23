import { Stack } from 'aws-cdk-lib';
import { Effect, PolicyStatement } from 'aws-cdk-lib/aws-iam';
import { CfnBot } from 'aws-cdk-lib/aws-lex';
import { Construct } from 'constructs';
import { Bot } from './Bot';
import { Intent } from './Intent';
import { Locale } from './Locale';
import { SpeechDetectionSensitivity, SpeechFoundationModel } from './Speech';
import { SpeechRecognition } from './SpeechRecognition';

export interface ConnectAgentBotLocale {
  readonly localeId: string;
  readonly voiceId?: string;
  /**
   * Speech-to-speech model that both hears and speaks for the bot.
   *
   * @default amazon.nova-2-sonic-v1:0 in the stack's region, unless `speechRecognition` is set
   */
  readonly speechFoundationModelArn?: string;
  /**
   * The speech-to-text model that hears the caller, instead of a speech-to-speech model.
   * Use `SpeechRecognition.ADVANCED` for Amazon Connect agentic voice.
   *
   * @default speech-to-speech with `speechFoundationModelArn`
   */
  readonly speechRecognition?: SpeechRecognition;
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
          speechRecognition,
          speechFoundationModelArn = speechRecognition
            ? undefined
            : SpeechFoundationModel.novaSonic(scope),
          speechDetectionSensitivity,
        }) =>
          new Locale({
            localeId,
            speechFoundationModelArn,
            speechRecognition,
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
        resources: [`arn:aws:wisdom:${region}:${account}:session/*`],
      }),
    );
  }
}
