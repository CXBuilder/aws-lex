import { Annotations, Stack, Token } from 'aws-cdk-lib';
import { Construct } from 'constructs';

const DOCS = 'https://docs.aws.amazon.com/lexv2/latest/dg/global-resiliency.html';

/** The pairs Lex replicates between, by source Region. */
const REPLICA_REGIONS: Record<string, string> = {
  'us-east-1': 'us-west-2',
  'us-west-2': 'us-east-1',
  'eu-west-2': 'eu-central-1',
  'eu-central-1': 'eu-west-2',
};

/**
 * Lex takes one replica Region, and only the one paired with the source Region.
 * A source Region the docs do not list is a warning, because AWS may have added a pair.
 */
export function checkReplicaRegions(scope: Construct, botName: string, replicaRegions: string[]): void {
  if (!replicaRegions.length || Token.isUnresolved(replicaRegions)) {
    return;
  }
  if (replicaRegions.length > 1) {
    throw new Error(
      `Bot "${botName}" has ${replicaRegions.length} replicaRegions (${replicaRegions.join(', ')}), but Lex replicates a bot to one Region.`
    );
  }

  const { region } = Stack.of(scope);
  const [replicaRegion] = replicaRegions;
  if (Token.isUnresolved(region) || Token.isUnresolved(replicaRegion)) {
    return;
  }
  const paired = REPLICA_REGIONS[region];
  if (!paired) {
    Annotations.of(scope).addWarningV2(
      '@cxbuilder/aws-lex:replicaRegion',
      `The Lex documentation does not list ${region} as a Region that bots can be replicated from; see ${DOCS}`
    );
  } else if (replicaRegion !== paired) {
    throw new Error(
      `Bot "${botName}" in ${region} cannot be replicated to ${replicaRegion}, only to ${paired}; see ${DOCS}`
    );
  }
}
