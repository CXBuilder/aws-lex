import * as cdk from 'aws-cdk-lib';
import { Annotations, Match, Template } from 'aws-cdk-lib/assertions';
import {
  AssistedNluMode,
  Bot,
  ConnectAgentBot,
  Intent,
  Locale,
  SpeechDetectionSensitivity,
  SpeechFoundationModel,
} from '../src';

const describedIntents = () => [
  new Intent({
    name: 'ChangeAddress',
    description: 'Intent to change the mailing address on an account',
    displayName: 'Change my address',
    utterances: ['I moved', 'update my address'],
  }),
  new Intent({
    name: 'CheckStatus',
    description: 'Intent to check the status of an open application',
    utterances: ['where is my application'],
  }),
];

function stack() {
  const app = new cdk.App();
  return new cdk.Stack(app, 'TestStack', {
    env: { region: 'us-east-1', account: '123456789012' },
  });
}

function localeOf(s: cdk.Stack, localeId: string) {
  const bots = Template.fromStack(s).findResources('AWS::Lex::Bot');
  const bot = Object.values(bots)[0] as any;
  return bot.Properties.BotLocales.find((l: any) => l.LocaleId === localeId);
}

describe('assisted NLU', () => {
  test('defaults to Primary mode with clarifying questions on', () => {
    const s = stack();
    new Bot(s, 'Bot', {
      name: 'nlu-bot',
      locales: [
        new Locale({ localeId: 'en_US', intents: describedIntents(), assistedNlu: {} }),
      ],
    });

    expect(localeOf(s, 'en_US').GenerativeAISettings).toEqual({
      RuntimeSettings: {
        NluImprovementSpecification: {
          Enabled: true,
          AssistedNluMode: 'Primary',
          IntentDisambiguationSettings: { Enabled: true },
        },
      },
    });
  });

  test('passes mode, intent count and message through', () => {
    const s = stack();
    new Bot(s, 'Bot', {
      name: 'nlu-bot',
      locales: [
        new Locale({
          localeId: 'en_US',
          intents: describedIntents(),
          assistedNlu: {
            mode: AssistedNluMode.FALLBACK,
            maxDisambiguationIntents: 2,
            disambiguationMessage: 'Which of these did you mean?',
          },
        }),
      ],
    });

    expect(
      localeOf(s, 'en_US').GenerativeAISettings.RuntimeSettings.NluImprovementSpecification
    ).toEqual({
      Enabled: true,
      AssistedNluMode: 'Fallback',
      IntentDisambiguationSettings: {
        Enabled: true,
        MaxDisambiguationIntents: 2,
        CustomDisambiguationMessage: 'Which of these did you mean?',
      },
    });
  });

  test('can turn clarifying questions off', () => {
    const s = stack();
    new Bot(s, 'Bot', {
      name: 'nlu-bot',
      locales: [
        new Locale({
          localeId: 'en_US',
          intents: describedIntents(),
          assistedNlu: { clarifyAmbiguousIntents: false },
        }),
      ],
    });

    const spec =
      localeOf(s, 'en_US').GenerativeAISettings.RuntimeSettings.NluImprovementSpecification;
    expect(spec.IntentDisambiguationSettings).toBeUndefined();
  });

  test('writes intent description and display name', () => {
    const s = stack();
    new Bot(s, 'Bot', {
      name: 'nlu-bot',
      locales: [new Locale({ localeId: 'en_US', intents: describedIntents(), assistedNlu: {} })],
    });

    Template.fromStack(s).hasResourceProperties('AWS::Lex::Bot', {
      BotLocales: [
        Match.objectLike({
          Intents: Match.arrayWith([
            Match.objectLike({
              Name: 'ChangeAddress',
              Description: 'Intent to change the mailing address on an account',
              DisplayName: 'Change my address',
            }),
          ]),
        }),
      ],
    });
  });

  test('leaves locales without assisted NLU unchanged', () => {
    const s = stack();
    new Bot(s, 'Bot', {
      name: 'plain-bot',
      locales: [new Locale({ localeId: 'en_US', intents: describedIntents() })],
    });

    const locale = localeOf(s, 'en_US');
    expect(locale.GenerativeAISettings).toBeUndefined();
    expect(locale.SpeechDetectionSensitivity).toBeUndefined();
  });

  test.each([1, 6])('refuses %d disambiguation intents', (count) => {
    const s = stack();
    expect(
      () =>
        new Bot(s, 'Bot', {
          name: 'nlu-bot',
          locales: [
            new Locale({
              localeId: 'en_US',
              intents: describedIntents(),
              assistedNlu: { maxDisambiguationIntents: count },
            }),
          ],
        })
    ).toThrow(/between 2 and 5/);
  });

  test('warns when an intent has no description', () => {
    const s = stack();
    new Bot(s, 'Bot', {
      name: 'nlu-bot',
      locales: [
        new Locale({
          localeId: 'en_US',
          intents: [new Intent({ name: 'Yes', utterances: ['yes'] })],
          assistedNlu: {},
        }),
      ],
    });

    Annotations.fromStack(s).hasWarning(
      '/TestStack/Bot',
      Match.stringLikeRegexp('no description.*Yes')
    );
  });

  test('warns on a locale assisted NLU does not support', () => {
    const s = stack();
    new Bot(s, 'Bot', {
      name: 'nlu-bot',
      locales: [new Locale({ localeId: 'nl_NL', intents: describedIntents(), assistedNlu: {} })],
    });

    Annotations.fromStack(s).hasWarning(
      '/TestStack/Bot',
      Match.stringLikeRegexp('not available in locale nl_NL')
    );
  });

  test('does not warn when every intent is described', () => {
    const s = stack();
    new Bot(s, 'Bot', {
      name: 'nlu-bot',
      locales: [new Locale({ localeId: 'en_US', intents: describedIntents(), assistedNlu: {} })],
    });

    Annotations.fromStack(s).hasNoWarning('*', Match.anyValue());
  });
});

describe('agentic voice settings', () => {
  test('sets speech detection sensitivity with Nova Sonic', () => {
    const s = stack();
    new Bot(s, 'Bot', {
      name: 'voice-bot',
      locales: [
        new Locale({
          localeId: 'en_US',
          voiceId: 'Matthew',
          speechFoundationModelArn: SpeechFoundationModel.novaSonic(s),
          speechDetectionSensitivity: SpeechDetectionSensitivity.HIGH_NOISE_TOLERANCE,
          intents: describedIntents(),
          assistedNlu: {},
        }),
      ],
    });

    const locale = localeOf(s, 'en_US');
    expect(locale.SpeechDetectionSensitivity).toBe('HighNoiseTolerance');
    expect(locale.VoiceSettings).toBeUndefined();
    expect(locale.UnifiedSpeechSettings).toEqual({
      SpeechFoundationModel: {
        ModelArn: 'arn:aws:bedrock:us-east-1::foundation-model/amazon.nova-2-sonic-v1:0',
        VoiceId: 'Matthew',
      },
    });
  });

  test('builds the model ARN in the GovCloud partition', () => {
    const app = new cdk.App();
    const s = new cdk.Stack(app, 'Gov', { env: { region: 'us-gov-west-1' } });
    expect(SpeechFoundationModel.novaSonic(s)).toBe(
      'arn:aws-us-gov:bedrock:us-gov-west-1::foundation-model/amazon.nova-2-sonic-v1:0'
    );
  });

  test('ConnectAgentBot passes speech detection sensitivity through', () => {
    const s = stack();
    new ConnectAgentBot(s, 'Bot', {
      name: 'agent-bot',
      assistantArn: 'arn:aws:wisdom:us-east-1:123456789012:assistant/abc',
      connectInstanceArn: 'arn:aws:connect:us-east-1:123456789012:instance/xyz',
      locales: [
        {
          localeId: 'en_US',
          voiceId: 'Matthew',
          speechDetectionSensitivity: SpeechDetectionSensitivity.MAXIMUM_NOISE_TOLERANCE,
        },
      ],
    });

    expect(localeOf(s, 'en_US').SpeechDetectionSensitivity).toBe('MaximumNoiseTolerance');
  });
});
