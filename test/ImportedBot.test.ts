import * as cdk from 'aws-cdk-lib';
import { Template } from 'aws-cdk-lib/assertions';
import { AccountRootPrincipal, Role } from 'aws-cdk-lib/aws-iam';
import { Bot, IBot, Intent, Locale } from '../src';

const aliasArn = 'arn:aws-us-gov:lex:us-gov-west-1:210987654321:bot-alias/ABCDEFGHIJ/TSTALIASID';

const makeStack = () =>
  new cdk.Stack(new cdk.App(), 'TestStack', {
    env: { account: '123456789012', region: 'us-east-1' },
  });

const grantedResource = (stack: cdk.Stack, bot: IBot) => {
  const grantee = new Role(stack, 'Caller', { assumedBy: new AccountRootPrincipal() });
  bot.grantRuntime(grantee).assertSuccess();
  const policies = Template.fromStack(stack).findResources('AWS::IAM::Policy');
  const policy = policies[Object.keys(policies).find((id) => id.startsWith('Caller'))!];
  const [statement, ...rest] = policy.Properties.PolicyDocument.Statement;
  expect(rest).toEqual([]);
  expect(statement.Action).toContain('lex:RecognizeText');
  return statement.Resource;
};

describe('Bot.fromBotAliasArn', () => {
  test('reads the parts of the ARN, and creates nothing', () => {
    const stack = makeStack();
    const bot = Bot.fromBotAliasArn(stack, 'Bot', aliasArn);
    expect(bot.botId).toBe('ABCDEFGHIJ');
    expect(bot.botAliasId).toBe('TSTALIASID');
    expect(bot.botArn).toBe('arn:aws-us-gov:lex:us-gov-west-1:210987654321:bot/ABCDEFGHIJ');
    expect(bot.botAliasArn).toBe(aliasArn);
    expect(Template.fromStack(stack).toJSON().Resources).toBeUndefined();
  });

  test('grantRuntime covers that alias', () => {
    const stack = makeStack();
    expect(grantedResource(stack, Bot.fromBotAliasArn(stack, 'Bot', aliasArn))).toBe(aliasArn);
  });

  test('takes an ARN that is known only at deployment', () => {
    const stack = makeStack();
    const arn = new cdk.CfnParameter(stack, 'AliasArn').valueAsString;
    const bot = Bot.fromBotAliasArn(stack, 'Bot', arn);
    const parts = { 'Fn::Split': ['/', { Ref: 'AliasArn' }] };
    expect(stack.resolve(bot.botId)).toEqual({ 'Fn::Select': [1, parts] });
    expect(stack.resolve(bot.botAliasId)).toEqual({ 'Fn::Select': [2, parts] });
    expect(grantedResource(stack, bot)).toEqual({ Ref: 'AliasArn' });
  });

  test.each([
    'arn:aws:lex:us-east-1:123456789012:bot/ABCDEFGHIJ',
    'arn:aws:lex:us-east-1:123456789012:bot-alias/ABCDEFGHIJ/*',
    'arn:aws:lex:us-east-1:123456789012:bot:OrderFlowers',
  ])('refuses %s', (arn) => {
    expect(() => Bot.fromBotAliasArn(makeStack(), 'Bot', arn)).toThrow(/not the ARN of a Lex V2 bot alias/);
  });
});

describe('Bot.fromBotAttributes', () => {
  const ids = { botId: 'ABCDEFGHIJ', botAliasId: 'KLMNOPQRST' };

  test("defaults to the stack's account and region", () => {
    const stack = makeStack();
    const bot = Bot.fromBotAttributes(stack, 'Bot', ids);
    expect(stack.resolve(bot.botArn)).toEqual({
      'Fn::Join': ['', ['arn:', { Ref: 'AWS::Partition' }, ':lex:us-east-1:123456789012:bot/ABCDEFGHIJ']],
    });
    expect(grantedResource(stack, bot)).toEqual({
      'Fn::Join': [
        '',
        ['arn:', { Ref: 'AWS::Partition' }, ':lex:us-east-1:123456789012:bot-alias/ABCDEFGHIJ/KLMNOPQRST'],
      ],
    });
  });

  test('takes another account and region', () => {
    const bot = Bot.fromBotAttributes(makeStack(), 'Bot', {
      ...ids,
      region: 'eu-west-2',
      account: '210987654321',
    });
    expect(bot.botAliasArn).toMatch(/:lex:eu-west-2:210987654321:bot-alias\/ABCDEFGHIJ\/KLMNOPQRST$/);
  });
});

test('a Bot is an IBot', () => {
  const stack = makeStack();
  const bot: IBot = new Bot(stack, 'Bot', {
    name: 'bot',
    locales: [
      new Locale({ localeId: 'en_US', intents: [new Intent({ name: 'Yes', utterances: ['yes'] })] }),
    ],
  });
  const [cfnBot] = Object.keys(Template.fromStack(stack).findResources('AWS::Lex::Bot'));
  expect(stack.resolve(bot.botArn)).toEqual({ 'Fn::GetAtt': [cfnBot, 'Arn'] });
});
