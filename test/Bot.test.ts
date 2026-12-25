import * as cdk from 'aws-cdk-lib';
import { Match, Template } from 'aws-cdk-lib/assertions';
import { Role, ServicePrincipal } from 'aws-cdk-lib/aws-iam';
import { Code, Function, IFunction, Runtime, SingletonFunction } from 'aws-cdk-lib/aws-lambda';
import { Bucket } from 'aws-cdk-lib/aws-s3';
import { Bot, BotReplica, ConnectAgentBot, Intent, Locale } from '../src';

const account = '123456789012';

const makeStack = (region = 'us-east-1') =>
  new cdk.Stack(new cdk.App(), 'TestStack', { env: { account, region } });

const makeFunction = (stack: cdk.Stack) =>
  new Function(stack, 'Fn', {
    code: Code.fromInline('exports.handler = async () => {};'),
    handler: 'index.handler',
    runtime: Runtime.NODEJS_22_X,
  });

const makeSingleton = (stack: cdk.Stack) =>
  new SingletonFunction(stack, 'Fn', {
    uuid: 'shared-hook',
    code: Code.fromInline('exports.handler = async () => {};'),
    handler: 'index.handler',
    runtime: Runtime.NODEJS_22_X,
  });

const makeLocales = (fn?: IFunction) => [
  new Locale({
    localeId: 'en_US',
    voiceId: 'Joanna',
    codeHook: fn && { fn, fulfillment: true },
    intents: [new Intent({ name: 'Yes', utterances: ['yes'] })],
  }),
];

describe('audioBucket', () => {
  test('the default role may write to the bucket', () => {
    const stack = makeStack();
    const audioBucket = new Bucket(stack, 'Audio');
    new Bot(stack, 'Bot', { name: 'MyBot', locales: makeLocales(), audioBucket });
    Template.fromStack(stack).hasResourceProperties('AWS::IAM::Policy', {
      PolicyDocument: {
        Statement: Match.arrayWith([
          Match.objectLike({ Effect: 'Allow', Action: Match.arrayWith(['s3:PutObject']) }),
        ]),
      },
      Roles: [{ Ref: Match.stringLikeRegexp('^BotRole') }],
    });
  });

  test('a role passed in by the caller is left alone', () => {
    const stack = makeStack();
    const audioBucket = new Bucket(stack, 'Audio');
    const role = new Role(stack, 'Role', {
      assumedBy: new ServicePrincipal('lexv2.amazonaws.com'),
    });
    new Bot(stack, 'Bot', { name: 'MyBot', locales: makeLocales(), audioBucket, role });
    Template.fromStack(stack).resourceCountIs('AWS::IAM::Policy', 0);
  });
});

test.each([
  ['function', makeFunction],
  ['singleton function', makeSingleton],
])('two bots can share a code hook %s', (_name, makeHook) => {
  const stack = makeStack();
  const locales = makeLocales(makeHook(stack));
  const bots = ['A', 'B'].map((id) => new Bot(stack, id, { name: id, locales }));

  const permissions = Template.fromStack(stack).findResources('AWS::Lambda::Permission');
  expect(Object.keys(permissions)).toHaveLength(2);
  const sourceArns = Object.values(permissions).map((p) => p.Properties.SourceArn);
  for (const bot of bots) {
    expect(sourceArns).toContainEqual(
      stack.resolve(`arn:aws:lex:us-east-1:${account}:bot-alias/${bot.cfnBot.ref}/*`)
    );
  }
});

describe('BotReplica log group', () => {
  test.each([
    [undefined, 1],
    [true, 1],
    [false, 0],
  ])('logGroup: %s creates %i', (logGroup, count) => {
    const stack = makeStack('us-west-2');
    new BotReplica(stack, 'Replica', {
      botName: 'MyBot',
      botId: 'BOTID',
      botAliasId: 'ALIASID',
      logGroup,
    });
    Template.fromStack(stack).resourceCountIs('AWS::Logs::LogGroup', count);
  });
});

test('ARNs use the GovCloud partition in a GovCloud region', () => {
  const stack = makeStack('us-gov-west-1');
  const fn = makeFunction(stack);
  const connectInstanceArn = `arn:aws-us-gov:connect:us-gov-west-1:${account}:instance/abc`;
  new Bot(stack, 'Bot', { name: 'MyBot', locales: makeLocales(fn) });
  new ConnectAgentBot(stack, 'Agent', {
    name: 'MyAgent',
    assistantArn: `arn:aws-us-gov:wisdom:us-gov-west-1:${account}:assistant/abc`,
    connectInstanceArn,
    locales: [{ localeId: 'en_US' }],
  });
  new BotReplica(stack, 'Replica', {
    botName: 'Replica',
    botId: 'BOTID',
    botAliasId: 'ALIASID',
    handler: fn,
    connectInstanceArn,
  });

  const template = JSON.stringify(Template.fromStack(stack).toJSON());
  for (const service of ['logs', 'lex', 'wisdom']) {
    expect(template).toContain(`arn:aws-us-gov:${service}:`);
    expect(template).not.toContain(`arn:aws:${service}:`);
  }
});
