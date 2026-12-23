import * as cdk from 'aws-cdk-lib';
import { Match, Template } from 'aws-cdk-lib/assertions';
import {
  AssistedNluMode,
  AudioFillerSettings,
  AudioFillerSound,
  Bot,
  ConnectAgentBot,
  Intent,
  Locale,
  LocaleProps,
  Message,
  MessageSelection,
  Slot,
  SlotProps,
  SlotType,
} from '../src';

const makeStack = () =>
  new cdk.Stack(new cdk.App(), 'TestStack', {
    env: { account: '123456789012', region: 'us-east-1' },
  });

function localeOf(props: Partial<LocaleProps>, index = 0): any {
  const stack = makeStack();
  new Bot(stack, 'Bot', {
    name: 'bot',
    locales: [
      new Locale({
        localeId: 'en_US',
        intents: [new Intent({ name: 'Yes', utterances: ['yes'] })],
        ...props,
      }),
    ],
  });
  const [bot] = Object.values(Template.fromStack(stack).findResources('AWS::Lex::Bot'));
  return bot.Properties.BotLocales[index];
}

const slotOf = (props: Partial<SlotProps>) =>
  localeOf({
    intents: [
      new Intent({
        name: 'File',
        utterances: ['file'],
        slots: [new Slot({ name: 'policy', slotTypeName: 'AMAZON.Number', ...props })],
      }),
    ],
  }).Intents[0].Slots[0];

const intentOf = (props: object) =>
  localeOf({ intents: [new Intent({ name: 'File', utterances: ['file'], ...props })] }).Intents[0];

describe('Message', () => {
  test('text, SSML, payloads, cards and variations', () => {
    const slot = slotOf({
      messages: [
        Message.ssml('<speak>Hi</speak>').withVariations(Message.ssml('<speak>Hello</speak>')),
        Message.customPayload('{"a":1}'),
        Message.imageCard({ title: 'Pick', buttons: [{ text: 'Yes' }, { text: 'No', value: 'n' }] }),
      ],
      messageSelection: MessageSelection.ORDERED,
    });
    expect(slot.ValueElicitationSetting.PromptSpecification).toEqual({
      AllowInterrupt: true,
      MaxRetries: 3,
      MessageSelectionStrategy: 'Ordered',
      MessageGroupsList: [
        {
          Message: { SSMLMessage: { Value: '<speak>Hi</speak>' } },
          Variations: [{ SSMLMessage: { Value: '<speak>Hello</speak>' } }],
        },
        { Message: { CustomPayload: { Value: '{"a":1}' } } },
        {
          Message: {
            ImageResponseCard: {
              Title: 'Pick',
              Buttons: [
                { Text: 'Yes', Value: 'Yes' },
                { Text: 'No', Value: 'n' },
              ],
            },
          },
        },
      ],
    });
  });

  test('intents take messages for confirmation and fulfillment', () => {
    const intent = intentOf({
      confirmationMessages: [Message.text('OK?')],
      confirmationFailureMessages: [Message.text('Declined')],
      fulfillmentMessages: [Message.text('Done')],
      fulfillmentFailureMessages: [Message.text('Failed')],
      confirmationInput: { allowDtmf: false },
    });
    const text = (Value: string) => [{ Message: { PlainTextMessage: { Value } } }];
    expect(intent.IntentConfirmationSetting).toMatchObject({
      PromptSpecification: { MessageGroupsList: text('OK?') },
      DeclinationResponse: { MessageGroupsList: text('Declined') },
    });
    expect(
      intent.IntentConfirmationSetting.PromptSpecification.PromptAttemptsSpecification.Initial
        .AllowedInputTypes
    ).toEqual({ AllowAudioInput: true, AllowDTMFInput: false });
    expect(intent.FulfillmentCodeHook.PostFulfillmentStatusSpecification).toMatchObject({
      SuccessResponse: { MessageGroupsList: text('Done') },
      FailureResponse: { MessageGroupsList: text('Failed') },
    });
  });

  test.each([
    ['too long', () => Message.text('x'.repeat(1001)), /1001 characters/],
    ['empty', () => Message.ssml(''), /needs a value/],
    ['6 buttons', () => Message.imageCard({ title: 't', buttons: Array(6).fill({ text: 'a' }) }), /allows 5/],
    [
      '3 variations',
      () => Message.text('a').withVariations(Message.text('b'), Message.text('c'), Message.text('d')),
      /2 variations/,
    ],
    ['mixed variations', () => Message.text('a').withVariations(Message.ssml('b')), /one kind/],
    [
      'both forms',
      () => slotOf({ elicitationMessages: ['a'], messages: [Message.text('b')] }),
      /both elicitationMessages and messages/,
    ],
    ['6 messages', () => slotOf({ messages: Array(6).fill(Message.text('a')) }), /allows 5/],
  ])('refuses %s', (_name, make, error) => {
    expect(make).toThrow(error);
  });
});

describe('Slot', () => {
  test('input settings apply to the first attempt and each retry', () => {
    const { PromptAttemptsSpecification } = slotOf({
      elicitationMessages: ['Number?'],
      maxRetries: 1,
      allowInterrupt: false,
      input: { dtmfMaxLength: 16, dtmfEndTimeout: cdk.Duration.seconds(3) },
    }).ValueElicitationSetting.PromptSpecification;
    expect(Object.keys(PromptAttemptsSpecification)).toEqual(['Initial', 'Retry1']);
    expect(PromptAttemptsSpecification.Retry1).toEqual({
      AllowInterrupt: false,
      AllowedInputTypes: { AllowAudioInput: true, AllowDTMFInput: true },
      AudioAndDTMFInputSpecification: {
        StartTimeoutMs: 4000,
        AudioSpecification: { EndTimeoutMs: 600, MaxLengthMs: 55000 },
        DTMFSpecification: {
          MaxLength: 16,
          EndTimeoutMs: 3000,
          EndCharacter: '#',
          DeletionCharacter: '*',
        },
      },
      TextInputSpecification: { StartTimeoutMs: 30000 },
    });
  });

  test('obfuscation and default values', () => {
    const slot = slotOf({
      elicitationMessages: ['Number?'],
      obfuscate: true,
      defaultValues: ['[policy]', '1'],
    });
    expect(slot.ObfuscationSetting).toEqual({ ObfuscationSettingType: 'DefaultObfuscation' });
    expect(slot.ValueElicitationSetting.DefaultValueSpecification).toEqual({
      DefaultValueList: [{ DefaultValue: '[policy]' }, { DefaultValue: '1' }],
    });
  });

  test('sub-slots of a composite slot', () => {
    const slot = slotOf({
      slotTypeName: 'Place',
      elicitationMessages: ['Where?'],
      subSlotExpression: 'city',
      subSlots: [
        new Slot({ name: 'city', slotTypeName: 'AMAZON.City', elicitationMessages: ['City?'] }),
      ],
    });
    expect(slot.SubSlotSetting).toEqual({
      Expression: 'city',
      SlotSpecifications: {
        city: {
          SlotTypeId: 'AMAZON.City',
          ValueElicitationSetting: {
            PromptSpecification: {
              AllowInterrupt: true,
              MaxRetries: 3,
              MessageGroupsList: [{ Message: { PlainTextMessage: { Value: 'City?' } } }],
            },
          },
        },
      },
    });
  });
});

describe('SlotType', () => {
  const typeOf = (type: SlotType) => localeOf({ slotTypes: [type] }).SlotTypes[0];

  test('regex', () => {
    expect(typeOf(SlotType.regex({ name: 'Policy', pattern: '[A-Z]{2}' }))).toEqual({
      Name: 'Policy',
      Description: '',
      ParentSlotTypeSignature: 'AMAZON.AlphaNumeric',
      ValueSelectionSetting: {
        ResolutionStrategy: 'ORIGINAL_VALUE',
        RegexFilter: { Pattern: '[A-Z]{2}' },
      },
    });
  });

  test('composite', () => {
    const subSlots = [
      { name: 'city', slotTypeName: 'AMAZON.City' },
      { name: 'site', slotTypeName: 'Site' },
    ];
    expect(typeOf(SlotType.composite({ name: 'Place', subSlots }))).toEqual({
      Name: 'Place',
      Description: '',
      CompositeSlotTypeSetting: {
        SubSlots: [
          { Name: 'city', SlotTypeId: 'AMAZON.City' },
          { Name: 'site', SlotTypeName: 'Site' },
        ],
      },
      ValueSelectionSetting: { ResolutionStrategy: 'CONCATENATION' },
    });
    expect(() => SlotType.composite({ name: 'Place', subSlots: [] })).toThrow(/1 to 6/);
  });

  test('values as custom vocabulary', () => {
    const type = new SlotType({
      name: 'Product',
      values: [{ sampleValue: 'Cognito' }],
      useValuesAsCustomVocabulary: true,
    });
    expect(typeOf(type).ValueSelectionSetting.AdvancedRecognitionSetting).toEqual({
      AudioRecognitionStrategy: 'UseSlotValuesAsCustomVocabulary',
    });
  });
});

describe('Locale', () => {
  test('custom vocabulary', () => {
    expect(
      localeOf({ customVocabulary: [{ phrase: 'solvency', weight: 3 }, { phrase: 'x', displayAs: 'y' }] })
        .CustomVocabulary
    ).toEqual({
      CustomVocabularyItems: [
        { Phrase: 'solvency', Weight: 3 },
        { Phrase: 'x', DisplayAs: 'y' },
      ],
    });
    expect(() => localeOf({ customVocabulary: [{ phrase: 'x', weight: 4 }] })).toThrow(/weight 4/);
    expect(() => localeOf({ customVocabulary: Array(501).fill({ phrase: 'x' }) })).toThrow(/501/);
  });

  test('audio filler', () => {
    const filler = (audioFiller: AudioFillerSettings) => localeOf({ audioFiller }).AudioFillerSettings;
    expect(
      filler({ sound: AudioFillerSound.TYPING_QUIET_QWERTY, startDelay: cdk.Duration.millis(700) })
    ).toEqual({ Enabled: true, AudioType: 'TYPING_QUIET_QWERTY', StartDelayInMilliseconds: 700 });
    expect(() =>
      filler({ sound: AudioFillerSound.TYPING_QUIET_QWERTY, responseDelay: cdk.Duration.seconds(2) })
    ).toThrow(/responseDelay must be 200 to 1000/);
  });

  test('audio filler on ConnectAgentBot, on the right locale', () => {
    const stack = makeStack();
    new ConnectAgentBot(stack, 'Bot', {
      name: 'agent',
      assistantArn: 'arn:aws:wisdom:us-east-1:123456789012:assistant/a',
      connectInstanceArn: 'arn:aws:connect:us-east-1:123456789012:instance/i',
      locales: [
        { localeId: 'en_US' },
        { localeId: 'es_US', audioFiller: { sound: AudioFillerSound.MELODY_PATIENT_PING } },
      ],
    });
    Template.fromStack(stack).hasResourceProperties('AWS::Lex::Bot', {
      BotLocales: [
        Match.objectLike({ LocaleId: 'en_US', AudioFillerSettings: Match.absent() }),
        Match.objectLike({
          LocaleId: 'es_US',
          AudioFillerSettings: { Enabled: true, AudioType: 'MELODY_PATIENT_PING' },
        }),
      ],
    });
  });

  test('Dialog Manager with a required slot that has no prompt', () => {
    const locale = localeOf({
      assistedNlu: { mode: AssistedNluMode.DIALOG_MANAGER },
      intents: [
        new Intent({
          name: 'Book',
          description: 'Intent to book',
          utterances: ['book'],
          slots: [new Slot({ name: 'city', slotTypeName: 'AMAZON.City', required: true })],
        }),
      ],
    });
    expect(
      locale.GenerativeAISettings.RuntimeSettings.NluImprovementSpecification.AssistedNluMode
    ).toBe('DialogManager');
    expect(locale.Intents[0].Slots[0].ValueElicitationSetting).toEqual({
      SlotConstraint: 'Required',
    });
  });
});
