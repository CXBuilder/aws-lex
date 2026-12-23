import * as cdk from 'aws-cdk-lib';
import { Annotations, Match, Template } from 'aws-cdk-lib/assertions';
import { Bot, Intent, Locale } from '../src';

const makeBot = (region: string | undefined, replicaRegions: string[]) => {
  const stack = new cdk.Stack(new cdk.App(), 'TestStack', {
    env: region ? { account: '123456789012', region } : undefined,
  });
  new Bot(stack, 'Bot', {
    name: 'bot',
    replicaRegions,
    locales: [
      new Locale({ localeId: 'en_US', intents: [new Intent({ name: 'Yes', utterances: ['yes'] })] }),
    ],
  });
  return stack;
};

const warnings = (stack: cdk.Stack) =>
  Annotations.fromStack(stack).findWarning('*', Match.stringLikeRegexp('replicated from'));

test.each([
  ['us-east-1', 'us-west-2'],
  ['us-west-2', 'us-east-1'],
  ['eu-west-2', 'eu-central-1'],
  ['eu-central-1', 'eu-west-2'],
])('%s replicates to %s', (region, replica) => {
  const stack = makeBot(region, [replica]);
  expect(warnings(stack)).toEqual([]);
  Template.fromStack(stack).hasResourceProperties('AWS::Lex::Bot', {
    Replication: { ReplicaRegions: [replica] },
  });
});

test.each([
  ['us-east-1', 'eu-central-1'],
  ['us-east-1', 'us-east-1'],
])('%s does not replicate to %s', (region, replica) => {
  expect(() => makeBot(region, [replica])).toThrow(/only to us-west-2/);
});

test('refuses more than one region, also when the source is unknown', () => {
  expect(() => makeBot('us-east-1', ['us-west-2', 'eu-central-1'])).toThrow(/to one Region/);
  expect(() => makeBot(undefined, ['us-west-2', 'eu-central-1'])).toThrow(/to one Region/);
});

test('warns about a source region the docs do not list', () => {
  expect(warnings(makeBot('ap-northeast-1', ['ap-northeast-3']))).toHaveLength(1);
});

test('does not check the pair when a region is known only at deployment', () => {
  expect(warnings(makeBot(undefined, ['eu-west-1']))).toEqual([]);
  expect(warnings(makeBot('us-east-1', [cdk.Fn.importValue('Replica')]))).toEqual([]);
});

test('an empty list means no replication', () => {
  Template.fromStack(makeBot('ap-northeast-1', [])).hasResourceProperties('AWS::Lex::Bot', {
    Replication: Match.absent(),
  });
});
