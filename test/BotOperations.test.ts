import { mkdtempSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import * as cdk from 'aws-cdk-lib';
import { Match, Template } from 'aws-cdk-lib/assertions';
import { AccountRootPrincipal, Role } from 'aws-cdk-lib/aws-iam';
import { Key } from 'aws-cdk-lib/aws-kms';
import { LogGroup } from 'aws-cdk-lib/aws-logs';
import { Bucket } from 'aws-cdk-lib/aws-s3';
import { Bot, BotDefinitionFile, BotProps, ConnectLexPreflight, Intent, Locale } from '../src';

const connectInstanceArn = 'arn:aws:connect:us-east-1:123456789012:instance/abc';

const makeStack = () =>
  new cdk.Stack(new cdk.App(), 'TestStack', {
    env: { account: '123456789012', region: 'us-east-1' },
  });

const locale = (localeId = 'en_US') =>
  new Locale({ localeId, intents: [new Intent({ name: 'Yes', utterances: ['yes'] })] });

const makeBot = (stack: cdk.Stack, props: Partial<BotProps> = {}) =>
  new Bot(stack, 'Bot', { name: 'bot', locales: [locale()], ...props });

const versionId = (props: Partial<BotProps>) => {
  const stack = makeStack();
  makeBot(stack, props);
  return Object.keys(Template.fromStack(stack).findResources('AWS::Lex::BotVersion'))[0];
};

describe('aliases', () => {
  test('addAlias points at the new version, logs under its own name and joins Connect', () => {
    const stack = makeStack();
    makeBot(stack).addAlias('beta', { description: 'Testers', connectInstanceArn });
    const template = Template.fromStack(stack);
    const [version] = Object.keys(template.findResources('AWS::Lex::BotVersion'));
    template.hasResourceProperties('AWS::Lex::BotAlias', {
      BotAliasName: 'beta',
      Description: 'Testers',
      BotVersion: { 'Fn::GetAtt': [version, 'BotVersion'] },
      BotAliasLocaleSettings: [Match.objectLike({ LocaleId: 'en_US' })],
      ConversationLogSettings: {
        TextLogSettings: [
          Match.objectLike({
            Destination: { CloudWatch: Match.objectLike({ LogPrefix: 'bot/beta' }) },
          }),
        ],
      },
    });
    template.resourceCountIs('AWS::Connect::IntegrationAssociation', 1);
    template.hasResourceProperties('AWS::Lex::BotAlias', { BotAliasName: 'live' });
  });

  test('a pinned version with fewer locales and no logs', () => {
    const stack = makeStack();
    const bot = makeBot(stack, { locales: [locale(), locale('es_US')], retainVersions: true });
    bot.addAlias('stable', { version: '3', localeIds: ['es_US'], conversationLogs: false });
    const template = Template.fromStack(stack);
    template.hasResourceProperties('AWS::Lex::BotAlias', {
      BotAliasName: 'stable',
      BotVersion: '3',
      BotAliasLocaleSettings: [Match.objectLike({ LocaleId: 'es_US' })],
      ConversationLogSettings: Match.absent(),
    });
    template.hasResource('AWS::Lex::BotVersion', { DeletionPolicy: 'Retain' });
  });

  test('retainVersions does not itself create a version', () => {
    expect(versionId({ retainVersions: true })).toBe(versionId({}));
    expect(versionId({ description: 'changed' })).not.toBe(versionId({}));
  });

  test('refuses a second live alias and unknown locales', () => {
    const bot = makeBot(makeStack());
    expect(() => bot.addAlias('live')).toThrow(/already has an alias/);
    expect(() => bot.addAlias('beta', { localeIds: ['fr_FR'] })).toThrow(/uses fr_FR/);
  });

  test('grantRuntime covers only the alias', () => {
    const stack = makeStack();
    const bot = makeBot(stack);
    const grantee = new Role(stack, 'Caller', { assumedBy: new AccountRootPrincipal() });
    bot.grantRuntime(grantee);
    bot.addAlias('beta').grantRuntime(grantee);
    const template = Template.fromStack(stack);
    const aliases = Object.keys(template.findResources('AWS::Lex::BotAlias'));
    const statement = (alias: string) => ({
      Effect: 'Allow',
      Action: [
        'lex:RecognizeText',
        'lex:RecognizeUtterance',
        'lex:StartConversation',
        'lex:GetSession',
        'lex:PutSession',
        'lex:DeleteSession',
      ],
      Resource: { 'Fn::GetAtt': [alias, 'Arn'] },
    });
    template.hasResourceProperties('AWS::IAM::Policy', {
      PolicyDocument: { Statement: aliases.map(statement) },
    });
  });
});

describe('conversation logs', () => {
  test('audio logs use the key, and the role can write them before the bot exists', () => {
    const stack = makeStack();
    makeBot(stack, {
      textLogs: false,
      audioBucket: new Bucket(stack, 'Audio'),
      audioKmsKey: new Key(stack, 'Key'),
    });
    const template = Template.fromStack(stack);
    template.resourceCountIs('AWS::Logs::LogGroup', 0);
    template.hasResourceProperties('AWS::Lex::BotAlias', {
      ConversationLogSettings: {
        TextLogSettings: Match.absent(),
        AudioLogSettings: [
          Match.objectLike({
            Destination: {
              S3Bucket: Match.objectLike({
                KmsKeyArn: { 'Fn::GetAtt': [Match.stringLikeRegexp('Key'), 'Arn'] },
              }),
            },
          }),
        ],
      },
    });
    const policies = template.findResources('AWS::IAM::Policy');
    const [policy] = Object.keys(policies).filter((id) => id.includes('DefaultPolicy'));
    const actions = policies[policy].Properties.PolicyDocument.Statement.map((s: any) => s.Action);
    expect(actions.flat()).toEqual(expect.arrayContaining(['s3:PutObject', 'kms:GenerateDataKey']));
    template.hasResource('AWS::Lex::Bot', { DependsOn: Match.arrayWith([policy]) });
  });

  test('refuses settings that contradict each other', () => {
    const stack = makeStack();
    const logGroup = new LogGroup(stack, 'Logs');
    expect(() => makeBot(stack, { textLogs: false, logGroup })).toThrow(/textLogs is false/);
    expect(() => makeBot(makeStack(), { audioKmsKey: new Key(stack, 'Key') })).toThrow(
      /without an audioBucket/
    );
  });
});

describe('definitionFile', () => {
  const zip = (content: string) => {
    const path = join(mkdtempSync(join(tmpdir(), 'lex-')), 'bot.zip');
    writeFileSync(path, content);
    return path;
  };
  const file = (content: string) => ({
    definitionFile: BotDefinitionFile.fromAsset(zip(content)),
    locales: [new Locale({ localeId: 'en_US' })],
  });

  test('replaces the locales, and a changed file creates a version', () => {
    const stack = makeStack();
    makeBot(stack, file('one'));
    const template = Template.fromStack(stack);
    template.hasResourceProperties('AWS::Lex::Bot', {
      BotLocales: Match.absent(),
      BotFileS3Location: { S3ObjectKey: Match.stringLikeRegexp('\\.zip$') },
    });
    template.hasResourceProperties('AWS::Lex::BotVersion', {
      BotVersionLocaleSpecification: [Match.objectLike({ LocaleId: 'en_US' })],
    });
    expect(versionId(file('one'))).toBe(versionId(file('one')));
    expect(versionId(file('one'))).not.toBe(versionId(file('two')));
  });

  test('from a bucket', () => {
    const stack = makeStack();
    const bucket = Bucket.fromBucketName(stack, 'Exports', 'exports');
    makeBot(stack, {
      definitionFile: BotDefinitionFile.fromBucket(bucket, 'bot.zip', 'v1'),
      locales: [new Locale({ localeId: 'en_US' })],
    });
    Template.fromStack(stack).hasResourceProperties('AWS::Lex::Bot', {
      BotFileS3Location: { S3Bucket: 'exports', S3ObjectKey: 'bot.zip', S3ObjectVersion: 'v1' },
    });
  });

  test('refuses intents next to the file', () => {
    expect(() => makeBot(makeStack(), { ...file('one'), locales: [locale()] })).toThrow(
      /cannot define intents/
    );
  });
});

describe('ConnectLexPreflight', () => {
  test('reports by default and holds only read permissions', () => {
    const stack = makeStack();
    new ConnectLexPreflight(stack, 'Preflight', { connectInstanceArn });
    const template = Template.fromStack(stack);
    template.hasResource('Custom::ConnectLexPreflight', {
      Properties: {
        InstanceArn: connectInstanceArn,
        FailOnProblems: 'false',
        RequireBotManagement: 'false',
      },
      DependsOn: [Match.stringLikeRegexp('RoleDefaultPolicy')],
    });
    const [policy] = Object.values(template.findResources('AWS::IAM::Policy'));
    const actions = policy.Properties.PolicyDocument.Statement.flatMap((s: any) => s.Action);
    expect(
      actions.filter((a: string) => !/^(\w+:(Get|List|Describe)|logs:)/.test(a))
    ).toEqual([]);
    template.hasOutput('*', { Value: { 'Fn::GetAtt': [Match.anyValue(), 'Problems'] } });
  });
});
