import * as cdk from 'aws-cdk-lib';
import { Annotations, Match, Template } from 'aws-cdk-lib/assertions';
import { Key } from 'aws-cdk-lib/aws-kms';
import { ISecret, Secret } from 'aws-cdk-lib/aws-secretsmanager';
import {
  Bot,
  ConnectAgentBot,
  Intent,
  Locale,
  SpeechFoundationModel,
  SpeechRecognition,
} from '../src';

const ENV = { region: 'us-east-1', account: '123456789012' };
const SECRET_ARN =
  'arn:aws:secretsmanager:us-east-1:123456789012:secret:deepgram-AbCdEf';
const NOVA_SONIC =
  'arn:aws:bedrock:us-east-1::foundation-model/amazon.nova-2-sonic-v1:0';

function stack(id = 'TestStack', app = new cdk.App()) {
  return new cdk.Stack(app, id, { env: ENV });
}

function bot(s: cdk.Stack, speechRecognition?: SpeechRecognition, id = 'Bot') {
  return new Bot(s, id, {
    name: `speech-${id}`,
    locales: [
      new Locale({
        localeId: 'en_US',
        voiceId: 'Joanna',
        speechRecognition,
        intents: [new Intent({ name: 'Yes', utterances: ['yes'] })],
      }),
    ],
  });
}

function agentBot(
  s: cdk.Stack,
  speech: { speechRecognition?: SpeechRecognition; speechFoundationModelArn?: string } = {}
) {
  return new ConnectAgentBot(s, 'Bot', {
    name: 'agent-bot',
    assistantArn: 'arn:aws:wisdom:us-east-1:123456789012:assistant/abc-123',
    connectInstanceArn: 'arn:aws:connect:us-east-1:123456789012:instance/xyz-456',
    locales: [{ localeId: 'en_US', ...speech }],
  });
}

function ownedSecret(s: cdk.Stack) {
  return new Secret(s, 'Token', { encryptionKey: new Key(s, 'Key') });
}

function resources(s: cdk.Stack, type: string): any[] {
  return Object.values(Template.fromStack(s).findResources(type));
}

function localeOf(s: cdk.Stack) {
  return resources(s, 'AWS::Lex::Bot')[0].Properties.BotLocales[0];
}

function versionId(build: (s: cdk.Stack) => void) {
  const s = stack();
  build(s);
  return Object.keys(Template.fromStack(s).findResources('AWS::Lex::BotVersion'))[0];
}

describe('Amazon speech recognition', () => {
  test.each([
    ['Standard', SpeechRecognition.STANDARD],
    ['Neural', SpeechRecognition.NEURAL],
    ['Advanced', SpeechRecognition.ADVANCED],
  ])('writes the %s model and keeps the Polly voice', (name, speechRecognition) => {
    const s = stack();
    bot(s, speechRecognition);

    const locale = localeOf(s);
    expect(locale.SpeechRecognitionSettings).toEqual({ SpeechModelPreference: name });
    expect(locale.VoiceSettings).toEqual({ VoiceId: 'Joanna', Engine: 'neural' });
    expect(locale.UnifiedSpeechSettings).toBeUndefined();
  });

  test('writes nothing for no preference', () => {
    const s = stack();
    bot(s, SpeechRecognition.AMAZON);
    expect(localeOf(s).SpeechRecognitionSettings).toBeUndefined();
  });
});

describe('ConnectAgentBot', () => {
  test('keeps Nova Sonic as the default', () => {
    const s = stack();
    agentBot(s);
    const locale = localeOf(s);
    expect(locale.UnifiedSpeechSettings.SpeechFoundationModel.ModelArn).toBe(NOVA_SONIC);
    expect(locale.SpeechRecognitionSettings).toBeUndefined();
  });

  test('Advanced replaces Nova Sonic', () => {
    const s = stack();
    agentBot(s, { speechRecognition: SpeechRecognition.ADVANCED });
    const locale = localeOf(s);
    expect(locale.SpeechRecognitionSettings).toEqual({ SpeechModelPreference: 'Advanced' });
    expect(locale.UnifiedSpeechSettings).toBeUndefined();
  });

  test('no preference also replaces Nova Sonic', () => {
    const s = stack();
    agentBot(s, { speechRecognition: SpeechRecognition.AMAZON });
    const locale = localeOf(s);
    expect(locale.SpeechRecognitionSettings).toBeUndefined();
    expect(locale.UnifiedSpeechSettings).toBeUndefined();
  });

  test('refuses a recognition model together with Nova Sonic', () => {
    const s = stack();
    expect(() =>
      agentBot(s, {
        speechRecognition: SpeechRecognition.ADVANCED,
        speechFoundationModelArn: SpeechFoundationModel.novaSonic(s),
      })
    ).toThrow(/en_US sets both speechRecognition and speechFoundationModelArn/);
  });
});

describe('Deepgram', () => {
  test('writes the secret ARN and model ID', () => {
    const s = stack();
    bot(
      s,
      SpeechRecognition.deepgram({
        apiTokenSecret: Secret.fromSecretCompleteArn(s, 'Token', SECRET_ARN),
        modelId: 'nova-3',
      })
    );
    expect(localeOf(s).SpeechRecognitionSettings).toEqual({
      SpeechModelPreference: 'Deepgram',
      SpeechModelConfig: {
        DeepgramConfig: { ApiTokenSecretArn: SECRET_ARN, ModelId: 'nova-3' },
      },
    });
  });

  test('lets only this bot read the secret, before the version is built', () => {
    const s = stack();
    bot(s, SpeechRecognition.deepgram({ apiTokenSecret: ownedSecret(s) }));

    const template = Template.fromStack(s);
    const [botId] = Object.keys(template.findResources('AWS::Lex::Bot'));
    const [policyId, policy] = Object.entries(
      template.findResources('AWS::SecretsManager::ResourcePolicy')
    )[0] as [string, any];
    expect(policy.Properties.ResourcePolicy.Statement).toEqual([
      {
        Effect: 'Allow',
        Principal: { Service: 'lex.amazonaws.com' },
        Action: 'secretsmanager:GetSecretValue',
        Resource: '*',
        Condition: {
          StringEquals: { 'aws:SourceAccount': '123456789012' },
          ArnLike: {
            'aws:SourceArn': {
              'Fn::Join': [
                '',
                [
                  'arn:',
                  { Ref: 'AWS::Partition' },
                  ':lex:us-east-1:123456789012:bot-alias/',
                  { 'Fn::GetAtt': [botId, 'Id'] },
                  '/*',
                ],
              ],
            },
          },
        },
      },
    ]);
    expect(resources(s, 'AWS::Lex::BotVersion')[0].DependsOn).toContain(policyId);
    Annotations.fromStack(s).hasNoWarning('*', Match.anyValue());
  });

  test('lets Lex decrypt with the key, for secrets only', () => {
    const s = stack();
    bot(s, SpeechRecognition.deepgram({ apiTokenSecret: ownedSecret(s) }));

    const arn = (rest: string) => ({
      'Fn::Join': ['', ['arn:', { Ref: 'AWS::Partition' }, rest]],
    });
    const statements = resources(s, 'AWS::KMS::Key')[0].Properties.KeyPolicy.Statement;
    expect(
      statements.filter((x: any) => x.Principal.Service === 'lex.amazonaws.com')
    ).toEqual([
      {
        Effect: 'Allow',
        Principal: { Service: 'lex.amazonaws.com' },
        Action: 'kms:Decrypt',
        Resource: '*',
        Condition: {
          StringEquals: { 'aws:SourceAccount': '123456789012' },
          ArnLike: {
            'aws:SourceArn': arn(':lex:us-east-1:123456789012:bot-alias/*/*'),
            'kms:EncryptionContext:SecretARN': arn(
              ':secretsmanager:us-east-1:123456789012:secret:*'
            ),
          },
        },
      },
    ]);
  });

  test('adds one statement when two locales share a secret', () => {
    const s = stack();
    const speechRecognition = SpeechRecognition.deepgram({ apiTokenSecret: ownedSecret(s) });
    new Bot(s, 'Bot', {
      name: 'two-locales',
      locales: ['en_US', 'es_US'].map(
        (localeId) =>
          new Locale({
            localeId,
            speechRecognition,
            intents: [new Intent({ name: 'Yes', utterances: ['yes'] })],
          })
      ),
    });
    const [policy] = resources(s, 'AWS::SecretsManager::ResourcePolicy');
    expect(policy.Properties.ResourcePolicy.Statement).toHaveLength(1);
  });

  test('gives the bot role no access to the secret', () => {
    const s = stack();
    bot(s, SpeechRecognition.deepgram({ apiTokenSecret: ownedSecret(s) }));
    expect(JSON.stringify(resources(s, 'AWS::IAM::Policy'))).not.toMatch(
      /secretsmanager|kms/
    );
  });

  test('works with a secret in another stack', () => {
    const app = new cdk.App();
    const secrets = stack('Secrets', app);
    const bots = stack('Bots', app);
    bot(bots, SpeechRecognition.deepgram({ apiTokenSecret: ownedSecret(secrets) }));
    expect(() => app.synth()).not.toThrow();
    expect(resources(secrets, 'AWS::SecretsManager::ResourcePolicy')).toHaveLength(1);
  });

  test('warns when the secret is imported', () => {
    const s = stack();
    bot(
      s,
      SpeechRecognition.deepgram({
        apiTokenSecret: Secret.fromSecretCompleteArn(s, 'Token', SECRET_ARN),
      })
    );
    Annotations.fromStack(s).hasWarning(
      '*',
      Match.stringLikeRegexp('GetSecretValue on the secret, kms:Decrypt on its customer')
    );
  });

  test('scopes an owned key to an imported secret', () => {
    const s = stack();
    bot(
      s,
      SpeechRecognition.deepgram({
        apiTokenSecret: Secret.fromSecretAttributes(s, 'Token', {
          secretCompleteArn: SECRET_ARN,
          encryptionKey: new Key(s, 'Key'),
        }),
      })
    );
    Template.fromStack(s).hasResourceProperties('AWS::KMS::Key', {
      KeyPolicy: {
        Statement: Match.arrayWith([
          Match.objectLike({
            Action: 'kms:Decrypt',
            Condition: Match.objectLike({
              ArnLike: Match.objectLike({ 'kms:EncryptionContext:SecretARN': SECRET_ARN }),
            }),
          }),
        ]),
      },
    });
  });

  test('refuses a secret on the default KMS key', () => {
    const apiTokenSecret = new Secret(stack(), 'Token');
    expect(() => SpeechRecognition.deepgram({ apiTokenSecret })).toThrow(
      /customer managed KMS key/
    );
  });

  test('refuses a secret without its full ARN', () => {
    const apiTokenSecret = Secret.fromSecretNameV2(stack(), 'Token', 'deepgram');
    expect(() => SpeechRecognition.deepgram({ apiTokenSecret })).toThrow(/full secret ARN/);
  });

  test.each(['abc', 'x'.repeat(33), 'nova 3'])('refuses model ID "%s"', (modelId) => {
    const apiTokenSecret = Secret.fromSecretCompleteArn(stack(), 'Token', SECRET_ARN);
    expect(() => SpeechRecognition.deepgram({ apiTokenSecret, modelId })).toThrow(
      /4 to 32/
    );
  });
});

describe('bot version', () => {
  const imported = (s: cdk.Stack, arn: string): ISecret =>
    Secret.fromSecretCompleteArn(s, 'Token', arn);
  const deepgram = (arn: string, modelId?: string) =>
    versionId((s) =>
      bot(s, SpeechRecognition.deepgram({ apiTokenSecret: imported(s, arn), modelId }))
    );

  test('changes with every speech setting', () => {
    const ids = [
      versionId((s) => bot(s)),
      versionId((s) => bot(s, SpeechRecognition.STANDARD)),
      versionId((s) => bot(s, SpeechRecognition.NEURAL)),
      versionId((s) => bot(s, SpeechRecognition.ADVANCED)),
      deepgram(SECRET_ARN),
      deepgram(SECRET_ARN, 'nova-3'),
      deepgram(SECRET_ARN.replace('AbCdEf', 'GhIjKl')),
    ];
    expect(new Set(ids).size).toBe(ids.length);
  });

  test('changes when a ConnectAgentBot leaves Nova Sonic', () => {
    const ids = [
      versionId((s) => agentBot(s)),
      versionId((s) => agentBot(s, { speechRecognition: SpeechRecognition.AMAZON })),
      versionId((s) => agentBot(s, { speechRecognition: SpeechRecognition.ADVANCED })),
    ];
    expect(new Set(ids).size).toBe(ids.length);
  });

  test('is stable across synths', () => {
    const build = (s: cdk.Stack) =>
      bot(s, SpeechRecognition.deepgram({ apiTokenSecret: ownedSecret(s) }));
    expect(versionId(build)).toBe(versionId(build));
  });
});
