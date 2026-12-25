import { Stack } from 'aws-cdk-lib';
import {
  Effect,
  Policy,
  PolicyStatement,
  Role,
  ServicePrincipal,
} from 'aws-cdk-lib/aws-iam';
import { Construct } from 'constructs';
import { partitionOf } from './utils/partition';

export interface LexRoleProps {
  readonly roleName?: string;

  /**
   * Limits permission to write to a single log group
   */
  readonly lexLogGroupName?: string;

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
    const partition = partitionOf(this);

    const { lexLogGroupName = '*', replicaRegions = [] } = props ?? {};

    const logGroupRegions = [region, ...replicaRegions];

    this.attachInlinePolicy(
      new Policy(this, 'LexPolicy', {
        statements: [
          new PolicyStatement({
            effect: Effect.ALLOW,
            actions: ['polly:SynthesizeSpeech'],
            resources: ['*'],
          }),
          new PolicyStatement({
            effect: Effect.ALLOW,
            actions: ['logs:CreateLogStream', 'logs:PutLogEvents'],
            resources: logGroupRegions.map(
              (r) => `arn:${partition}:logs:${r}:${account}:log-group:${lexLogGroupName}:log-stream:*`
            ),
          }),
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
