import { CustomResource, Duration, RemovalPolicy, Stack } from 'aws-cdk-lib';
import { PolicyStatement } from 'aws-cdk-lib/aws-iam';
import { Code, Function as LambdaFunction, Runtime } from 'aws-cdk-lib/aws-lambda';
import { LogGroup, RetentionDays } from 'aws-cdk-lib/aws-logs';
import { Construct } from 'constructs';
import { SPEAKER_DIARIZATION_HANDLER } from './speakerDiarizationHandler';

export interface SpeakerDiarizationProps {
  readonly botId: string;
  readonly enabledLocales: string[];
  readonly disabledLocales: string[];
  /**
   * Changes whenever the bot does. CloudFormation turns diarization off each time it updates a
   * locale, so it has to be set again before every new bot version.
   */
  readonly revision: string;
}

/**
 * Sets speaker diarization on the DRAFT locales of a bot. It is in the Lex API but not in
 * AWS::Lex::Bot; delete this once CloudFormation has it.
 *
 * Each bot has its own function, so that its role can change only that bot, and so that bots
 * deployed in sequence (throttleDeploy) do not depend on each other in a circle.
 */
export class SpeakerDiarization extends Construct {
  constructor(scope: Construct, id: string, props: SpeakerDiarizationProps) {
    super(scope, id);

    const handler = new LambdaFunction(this, 'Handler', {
      description: 'Sets speaker diarization on a Lex bot during deployment',
      runtime: Runtime.PYTHON_3_13,
      handler: 'index.handler',
      code: Code.fromInline(SPEAKER_DIARIZATION_HANDLER),
      memorySize: 256,
      timeout: Duration.minutes(10),
      logGroup: new LogGroup(this, 'Logs', {
        retention: RetentionDays.ONE_MONTH,
        removalPolicy: RemovalPolicy.DESTROY,
      }),
    });
    handler.addToRolePolicy(
      new PolicyStatement({
        actions: ['lex:BuildBotLocale', 'lex:DescribeBotLocale', 'lex:UpdateBotLocale'],
        resources: [
          Stack.of(this).formatArn({ service: 'lex', resource: 'bot', resourceName: props.botId }),
        ],
      })
    );

    const resource = new CustomResource(this, 'Resource', {
      serviceToken: handler.functionArn,
      resourceType: 'Custom::LexSpeakerDiarization',
      serviceTimeout: Duration.minutes(12),
      properties: {
        BotId: props.botId,
        EnabledLocales: props.enabledLocales,
        DisabledLocales: props.disabledLocales,
        Revision: props.revision,
      },
    });
    resource.node.addDependency(handler);
  }
}
