import { Stack, Token } from 'aws-cdk-lib';
import { RegionInfo } from 'aws-cdk-lib/region-info';
import { Construct } from 'constructs';

/**
 * The partition of the stack's region: a literal when the region is known,
 * the AWS::Partition token otherwise.
 */
export function partitionOf(scope: Construct): string {
  const { region, partition } = Stack.of(scope);
  return Token.isUnresolved(region)
    ? partition
    : (RegionInfo.get(region).partition ?? 'aws');
}
