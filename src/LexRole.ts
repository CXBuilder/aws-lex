import { Stack } from 'aws-cdk-lib';
import {
  Effect,
  Policy,
  PolicyStatement,
  Role,
  ServicePrincipal,
} from 'aws-cdk-lib/aws-iam';
import { Construct } from 'constructs';

export interface LexRoleProps {
  readonly roleName?: string;

  /**
   * Limits permission to write to a single log group.
   *
   * @default - every log group in the account, so that one role can serve several bots
   */
  readonly lexLogGroupName?: string;

  /**
   * Whether the role may write to CloudWatch Logs. Set it to false for bots without a log group.
   *
   * @default true
   */
  readonly writeLogs?: boolean;

  /**
   * Replica regions for Lex Global Resiliency. Grants the role permission to
   * write to the same log group name in each replica region.
   */
  readonly replicaRegions?: string[];
}
/**
 * Standard lex role configuration
 */
export class LexRole extends Role {
  constructor(scope: Construct, id: string, props?: LexRoleProps) {
    super(scope, id, {
      ...props,
      assumedBy: new ServicePrincipal('lexv2.amazonaws.com'),
    });

    const { account, region } = Stack.of(this);

    const { lexLogGroupName = '*', writeLogs = true, replicaRegions = [] } = props ?? {};

    const logGroupRegions = [region, ...replicaRegions];

    this.attachInlinePolicy(
      new Policy(this, 'LexPolicy', {
        statements: [
          new PolicyStatement({
            effect: Effect.ALLOW,
            actions: ['polly:SynthesizeSpeech'],
            resources: ['*'],
          }),
          ...(writeLogs
            ? [
                new PolicyStatement({
                  effect: Effect.ALLOW,
                  actions: ['logs:CreateLogStream', 'logs:PutLogEvents'],
                  resources: logGroupRegions.map(
                    (r) => `arn:aws:logs:${r}:${account}:log-group:${lexLogGroupName}:log-stream:*`
                  ),
                }),
              ]
            : []),
          // Uncomment this if using Sentiment Analysis
          // new PolicyStatement({
          //   effect: Effect.ALLOW,
          //   actions: ['comprehend:DetectSentiment'],
          //   resources: ['*']
          // })
        ],
      })
    );
  }
}
