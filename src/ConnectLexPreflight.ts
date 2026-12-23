import { join } from 'path';
import { CfnOutput, CustomResource, Duration, RemovalPolicy, Stack } from 'aws-cdk-lib';
import { PolicyStatement, Role, ServicePrincipal } from 'aws-cdk-lib/aws-iam';
import { Code, Function as LambdaFunction, Runtime } from 'aws-cdk-lib/aws-lambda';
import { ILogGroup, LogGroup, RetentionDays } from 'aws-cdk-lib/aws-logs';
import { Construct } from 'constructs';

export interface ConnectLexPreflightProps {
  /**
   * The Amazon Connect instance to check. It must be in the stack's account and region.
   */
  readonly connectInstanceArn: string;

  /**
   * Fail the deployment when there is a problem.
   *
   * @default false; problems go to the stack output and the function log
   */
  readonly failOnProblems?: boolean;

  /**
   * Report it as a problem when Lex Bot Management is off. Set it when people build bots in
   * the Connect admin website.
   *
   * @default false
   */
  readonly requireBotManagement?: boolean;

  /**
   * The check runs when the stack is created and when a property changes. Change this value to
   * run it again, for example after you fix a problem.
   *
   * @default none
   */
  readonly runId?: string;
}

/**
 * Checks, without changing anything, that an Amazon Connect instance is ready for bots that use
 * AI agents. These two gaps do not show until a customer is on the line:
 *
 * - **Lex Bot Management.** The console switch also writes IAM policies that let bots built in
 *   the admin website use the instance's AI agents. The API sets only the switch.
 *   Only AWS can write these policies, so the fix is to save the switch in the console.
 *   Bots from `Bot` and `ConnectAgentBot` have their own role and do not need them.
 * - **Message streaming.** Each associated bot alias must allow `lex:RecognizeMessageAsync`.
 *   Connect adds it to new associations, but not to ones made before streaming was turned on.
 *
 * To check bots or associations of the same app, make the preflight depend on them:
 * `preflight.node.addDependency(bot)`.
 */
export class ConnectLexPreflight extends Construct {
  /** The problems found, each with its fix, or `None`. Long text is cut; the log has all of it. */
  readonly problems: string;
  readonly logGroup: ILogGroup;

  constructor(scope: Construct, id: string, props: ConnectLexPreflightProps) {
    super(scope, id);
    const stack = Stack.of(this);
    const { connectInstanceArn } = props;

    this.logGroup = new LogGroup(this, 'Logs', {
      retention: RetentionDays.ONE_MONTH,
      removalPolicy: RemovalPolicy.DESTROY,
    });
    const role = new Role(this, 'Role', {
      assumedBy: new ServicePrincipal('lambda.amazonaws.com'),
      description: 'Checks an Amazon Connect instance for Lex bots. Read only',
    });
    this.logGroup.grantWrite(role);
    const statements = [
      new PolicyStatement({
        actions: [
          'connect:ListInstanceAttributes',
          'connect:ListIntegrationAssociations',
          'connect:ListBots',
        ],
        resources: [connectInstanceArn],
      }),
      new PolicyStatement({
        actions: ['iam:ListRolePolicies', 'iam:GetRolePolicy'],
        resources: [
          stack.formatArn({
            service: 'iam',
            region: '',
            resource: 'role',
            resourceName: `aws-service-role/lexv2.amazonaws.com/AWSServiceRoleForLexV2Bots_AmazonConnect_${stack.account}`,
          }),
        ],
      }),
      new PolicyStatement({
        actions: ['lex:DescribeResourcePolicy', 'lex:DescribeBotAlias'],
        resources: [stack.formatArn({ service: 'lex', resource: 'bot-alias', resourceName: '*' })],
      }),
      new PolicyStatement({
        actions: ['wisdom:GetAssistant'],
        resources: [stack.formatArn({ service: 'wisdom', resource: 'assistant', resourceName: '*' })],
      }),
    ];
    statements.forEach((s) => role.addToPolicy(s));

    const handler = new LambdaFunction(this, 'Handler', {
      runtime: Runtime.NODEJS_22_X,
      handler: 'index.handler',
      // From dist/ in the published package and from src/ in tests.
      code: Code.fromAsset(join(__dirname, '..', 'src', 'handlers', 'connect-lex-preflight')),
      timeout: Duration.minutes(5),
      memorySize: 256,
      description: 'Checks an Amazon Connect instance for Lex bots. Read only',
      logGroup: this.logGroup,
      role,
    });

    const resource = new CustomResource(this, 'Resource', {
      serviceToken: handler.functionArn,
      resourceType: 'Custom::ConnectLexPreflight',
      properties: {
        InstanceArn: connectInstanceArn,
        FailOnProblems: String(props.failOnProblems ?? false),
        RequireBotManagement: String(props.requireBotManagement ?? false),
        RunId: props.runId,
      },
    });
    // Else the function can run before it has its permissions.
    const policy = role.node.tryFindChild('DefaultPolicy');
    if (policy) {
      resource.node.addDependency(policy);
    }

    this.problems = resource.getAttString('Problems');
    new CfnOutput(this, 'Problems', {
      description: 'Problems with Lex bots on the Amazon Connect instance',
      value: this.problems,
    });
  }
}
