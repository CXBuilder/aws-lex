# @cxbuilder/aws-lex

[![CI/CD Pipeline](https://github.com/cxbuilder/aws-lex/actions/workflows/ci-cd.yml/badge.svg)](https://github.com/cxbuilder/aws-lex/actions/workflows/ci-cd.yml)
[![npm version](https://badge.fury.io/js/@cxbuilder%2Faws-lex.svg)](https://badge.fury.io/js/@cxbuilder%2Faws-lex)
[![PyPI version](https://badge.fury.io/py/cxbuilder-aws-lex.svg)](https://badge.fury.io/py/cxbuilder-aws-lex)
[![View on Construct Hub](https://constructs.dev/badge?package=%40cxbuilder%2Faws-lex)](https://constructs.dev/packages/@cxbuilder/aws-lex)

## Overview

The `@cxbuilder/aws-lex` package provides higher-level (L2) constructs for AWS LexV2 bot creation using the AWS CDK. It significantly simplifies the process of building conversational interfaces with Amazon Lex by abstracting away the complexity of the AWS LexV2 L1 constructs.

## Why Use This Library?

AWS LexV2 L1 constructs are notoriously difficult to understand and use correctly. They require deep knowledge of the underlying CloudFormation resources and complex property structures. This library addresses these challenges by:

- **Simplifying the API**: Providing an intuitive, object-oriented interface for defining bots, intents, slots, and locales
- **Automating best practices**: Handling versioning and alias management automatically
- **Reducing boilerplate**: Eliminating repetitive code for common bot configurations
- **Improving maintainability**: Using classes with encapsulated transformation logic instead of complex nested objects

## Key Features

- **Automatic versioning**: Creates a bot version and associates it with the `live` alias when input changes
- **Simplified intent creation**: Define intents with utterances and slots using a clean, declarative syntax
- **Multi-locale support**: Easily create bots that support multiple languages
- **Lambda integration**: Streamlined setup for dialog and fulfillment Lambda hooks
- **Extensible design**: For complex use cases, you can always drop down to L1 constructs or fork the repository

## Installation

### Node.js

```bash
npm install @cxbuilder/aws-lex
```

### Python

```bash
pip install cxbuilder-aws-lex
```

## Quick Start

Create a simple yes/no bot with multi-language support:

### TypeScript

```typescript
import { App, Stack } from 'aws-cdk-lib';
import { Bot, Intent, Locale } from '@cxbuilder/aws-lex';

const app = new App();
const stack = new Stack(app, 'MyLexStack');

new Bot(stack, 'YesNoBot', {
  name: 'my-yes-no-bot',
  locales: [
    new Locale({
      localeId: 'en_US',
      voiceId: 'Joanna',
      intents: [
        new Intent({
          name: 'Yes',
          utterances: ['yes', 'yeah', 'yep', 'absolutely', 'of course'],
        }),
        new Intent({
          name: 'No',
          utterances: ['no', 'nope', 'never', 'absolutely not', 'no way'],
        }),
      ],
    }),
    new Locale({
      localeId: 'es_US',
      voiceId: 'Lupe',
      intents: [
        new Intent({
          name: 'Yes',
          utterances: ['sí', 'claro', 'por supuesto', 'correcto', 'exacto'],
        }),
        new Intent({
          name: 'No',
          utterances: ['no', 'para nada', 'negativo', 'jamás', 'en absoluto'],
        }),
      ],
    }),
  ],
});
```

## Advanced Example: Bot with Slots and Lambda Integration

```typescript
import { NodejsFunction } from 'aws-cdk-lib/aws-lambda-nodejs';
import { Bot, Intent, Locale, Slot } from '@cxbuilder/aws-lex';

const fulfillmentLambda = new NodejsFunction(stack, 'Handler', {
  entry: './src/bot-handler.ts',
});

new Bot(stack, 'BookingBot', {
  name: 'hotel-booking-bot',
  locales: [
    new Locale({
      localeId: 'en_US',
      voiceId: 'Joanna',
      codeHook: {
        fn: fulfillmentLambda,
        fulfillment: true,
      },
      intents: [
        new Intent({
          name: 'BookHotel',
          utterances: [
            'I want to book a room',
            'Book a hotel for {checkInDate}',
            'I need a room in {city}',
          ],
          slots: [
            new Slot({
              name: 'city',
              slotTypeName: 'AMAZON.City',
              elicitationMessages: ['Which city would you like to visit?'],
              required: true,
            }),
            new Slot({
              name: 'checkInDate',
              slotTypeName: 'AMAZON.Date',
              elicitationMessages: ['What date would you like to check in?'],
              required: true,
            }),
          ],
        }),
      ],
    }),
  ],
});
```

## LLM-based NLU (assisted NLU)

Lex can use an LLM, managed by Lex, to pick the intent and fill slots on each turn, instead of matching sample utterances. It handles typos, odd phrasing and several values in one sentence, and it is included in standard Lex pricing. Turn it on per locale with `assistedNlu`:

```typescript
import { AssistedNluMode, Bot, Intent, Locale } from '@cxbuilder/aws-lex';

new Bot(stack, 'ServiceBot', {
  name: 'service-bot',
  locales: [
    new Locale({
      localeId: 'en_US',
      voiceId: 'Joanna',
      assistedNlu: {
        mode: AssistedNluMode.PRIMARY, // the default
        maxDisambiguationIntents: 3,
        disambiguationMessage: 'I can help with a few things. Which did you mean?',
      },
      intents: [
        new Intent({
          name: 'ChangeAddress',
          description: 'Intent to change the mailing address on an account',
          displayName: 'Change my address',
          utterances: ['I moved', 'update my address'],
        }),
        new Intent({
          name: 'CheckStatus',
          description: 'Intent to check the status of an open application',
          displayName: 'Check my application',
          utterances: ['where is my application'],
        }),
      ],
    }),
  ],
});
```

- **Mode.** `PRIMARY` sends every turn to the LLM; AWS recommends it for new bots and bots with fewer than 20 sample utterances per intent. `FALLBACK` runs traditional NLU first and calls the LLM only when confidence is low, the input would hit `FallbackIntent`, or a slot is not captured; use it for a bot that already performs well.
- **Clarifying questions.** With `assistedNlu` set, the bot asks a clarifying question when an utterance could match several intents (intent disambiguation), offering up to `maxDisambiguationIntents` (2 to 5, default 3) intents by their `displayName`. Set `clarifyAmbiguousIntents: false` to turn it off.
- **Descriptions are the prompt.** The LLM reads intent and slot names and `description`s, not just utterances. Start each intent description with "Intent to", keep one action per intent, and avoid overlap between intents. `Bot` warns at synth when an assisted-NLU locale has an intent with no description, or a locale assisted NLU does not support.
- **Dialog Manager.** With `AssistedNluMode.DIALOG_MANAGER` the LLM also decides the next step: what to ask and how to respond. Leave out slot and intent prompts, because Lex plays a configured prompt word for word. The `live` alias answers only when the account has a Connect instance on Amazon Connect Customer (unlimited AI) pricing; without it Lex returns an error. The test alias works without it. See [Dialog Manager mode](https://docs.aws.amazon.com/lexv2/latest/dg/generative-llm-dialog-management.html).

See [Assisted NLU](https://docs.aws.amazon.com/lexv2/latest/dg/assisted-nlu.html) and [Intent Disambiguation](https://docs.aws.amazon.com/lexv2/latest/dg/generative-intent-disambiguation.html).

## Agentic voice (Amazon Nova Sonic)

Set `speechFoundationModelArn` on a locale to have a Bedrock speech-to-speech model hear and speak for the bot instead of Amazon Polly. `SpeechFoundationModel.novaSonic(scope)` gives the Amazon Nova 2 Sonic ARN in the stack's region and partition. `speechDetectionSensitivity` tunes how much background noise voice activity detection tolerates. Both combine with `assistedNlu`.

```typescript
import { SpeechDetectionSensitivity, SpeechFoundationModel } from '@cxbuilder/aws-lex';

new Locale({
  localeId: 'en_US',
  voiceId: 'matthew',
  speechFoundationModelArn: SpeechFoundationModel.novaSonic(stack),
  speechDetectionSensitivity: SpeechDetectionSensitivity.HIGH_NOISE_TOLERANCE,
  assistedNlu: {},
  intents: [/* ... */],
});
```

## Messages: SSML, cards, variations and keypad input

`elicitationMessages`, `confirmationPrompt` and the other prompt properties take plain text. For anything else, use their `messages` form:

```typescript
import { Duration } from 'aws-cdk-lib';
import { Intent, Message, Slot } from '@cxbuilder/aws-lex';

new Intent({
  name: 'PayBill',
  utterances: ['pay my bill'],
  slots: [
    new Slot({
      name: 'cardNumber',
      slotTypeName: 'AMAZON.Number',
      required: true,
      obfuscate: true, // conversation logs show {cardNumber}
      messages: [
        Message.text('What is your card number?').withVariations(
          Message.text('Please say or key in your card number.')
        ),
      ],
      input: { dtmfMaxLength: 16, startTimeout: Duration.seconds(10) },
    }),
  ],
  confirmationMessages: [
    Message.text('Pay it now?'),
    Message.imageCard({ title: 'Pay now?', buttons: [{ text: 'Yes' }, { text: 'No' }] }),
  ],
  fulfillmentMessages: [Message.ssml('<speak>Paid. <break time="300ms"/> Thank you.</speak>')],
});
```

- Lex sends every message in a list, in order. Of a message and its variations it sends one; all must be of the same kind.
- `Message.customPayload` carries text in your own format, such as JSON for your chat client.
- `obfuscate` hides the value in text logs. Use it for card numbers, dates of birth and other personal data. Your Lambda function still gets the value, and audio logs still contain it.
- `defaultValues` fills a slot from a session attribute (`[name]`), a request attribute (`<name>`), a context (`#context.slot`) or a fixed value, so the bot does not ask.

## Slot types: patterns, composite slots and catalogs

```typescript
import { Slot, SlotType } from '@cxbuilder/aws-lex';

const slotTypes = [
  // Letters and digits that match a pattern
  SlotType.regex({ name: 'PolicyNumber', pattern: '[A-Z]{2}[0-9]{6}' }),

  // Several values in one answer, such as "Austin, Texas"
  SlotType.composite({
    name: 'Place',
    subSlots: [
      { name: 'city', slotTypeName: 'AMAZON.City' },
      { name: 'state', slotTypeName: 'AMAZON.State' },
    ],
  }),

  // A catalog that speech recognition should listen for
  new SlotType({
    name: 'Product',
    values: [{ sampleValue: 'Cognito', synonyms: ['sign-in service'] }],
    resolutionStrategy: 'TOP_RESOLUTION',
    useValuesAsCustomVocabulary: true,
  }),
];

new Slot({
  name: 'place',
  slotTypeName: 'Place',
  required: true,
  elicitationMessages: ['Which city and state?'],
  subSlotExpression: 'city AND state',
  subSlots: [
    new Slot({ name: 'city', slotTypeName: 'AMAZON.City', elicitationMessages: ['Which city?'] }),
    new Slot({ name: 'state', slotTypeName: 'AMAZON.State', elicitationMessages: ['Which state?'] }),
  ],
});
```

Composite types are available in en_US, and in [locales with limited feature support](https://docs.aws.amazon.com/lexv2/latest/dg/how-languages.html#limited-feature-locales).

A mistake in a slot type may not fail the deployment. CloudFormation can finish while the locale has not built; check its status in the Lex console after the first deployment.

## Custom vocabulary and audio filler

```typescript
import { AudioFillerSound, Locale } from '@cxbuilder/aws-lex';

new Locale({
  localeId: 'en_US',
  voiceId: 'Joanna',
  // Words speech recognition gets wrong. Weight 0 to 3
  customVocabulary: [{ phrase: 'solvency', weight: 3 }, { phrase: 'A. W. S.', displayAs: 'AWS' }],
  // Played while a Lambda function or an AI agent works on the answer
  audioFiller: { sound: AudioFillerSound.TYPING_QUIET_QWERTY },
  intents: [/* ... */],
});
```

`ConnectAgentBot` locales take `audioFiller` too.

## Architecture

The library uses a class-based approach with the following main components:

- **Bot**: The main construct that creates the Lex bot resource
- **Locale**: Configures language-specific settings and resources
- **Intent**: Defines conversational intents with utterances and slots
- **Slot**: Defines input parameters for intents
- **SlotType**: Defines custom slot types with enumeration values

## Advanced Usage

While this library simplifies common use cases, you can still leverage the full power of AWS LexV2 for complex scenarios:

- **Rich responses**: For bots that use cards and complex response types
- **Custom dialog management**: For sophisticated conversation flows
- **Advanced slot validation**: For complex input validation requirements

In these cases, you can either extend the library classes or drop down to the L1 constructs as needed.

## Aliases and versions

Every bot has a `live` alias on its newest version. Add more with `addAlias`:

```typescript
const bot = new Bot(stack, 'Bot', { name: 'service-bot', retainVersions: true, locales });

// For testers, on the newest version, with its own logs and Connect association
const beta = bot.addAlias('beta', { connectInstanceArn });

// Stays on version 3 when the bot changes
bot.addAlias('stable', { version: '3' });
```

By default a change to the bot replaces its version. Set `retainVersions` to keep old ones, and deploy it before you pin an alias. Lex keeps up to 100 versions of a bot.

## Calling the bot from your own code

`bot.grantRuntime(fn)` lets a Lambda function or role send text and speech to the `live` alias and read or change its sessions. `alias.grantRuntime(fn)` does the same for another alias. Amazon Connect does not need it: associating the alias with the instance is enough.

## Using a bot that exists already

Refer to a bot from another stack, or one built in the console, by the ARN of one of its aliases or by its IDs. `Bot` and imported bots are both an `IBot`, so your own constructs can take either:

```typescript
const bot = Bot.fromBotAliasArn(
  stack,
  'Bot',
  'arn:aws:lex:us-east-1:123456789012:bot-alias/ABCDEFGHIJ/KLMNOPQRST'
);
const same = Bot.fromBotAttributes(stack, 'SameBot', {
  botId: 'ABCDEFGHIJ',
  botAliasId: 'KLMNOPQRST',
});

bot.grantRuntime(fn); // that alias only
```

An import needs an alias because a bot is always called through one. The ARN of a bot alone (`:bot/...`) is refused.

## Conversation logs

Text logs go to `/aws/lex/<bot name>` unless you pass `logGroup`, or turn them off with `textLogs: false`. To record audio, pass `audioBucket`, and `audioKmsKey` to encrypt the recordings with your own key. The bot role gets the access it needs to both. If you pass an imported `role`, check that it has them.

[Selective logging](https://docs.aws.amazon.com/lexv2/latest/dg/monitoring-selective-logging.html) is not in CloudFormation, so this library cannot set it.

## A bot exported from the console

Bring a bot that was built in the Lex console or the Connect admin website into code: export it as Lex JSON without a password, and deploy the zip.

```typescript
import { Bot, BotDefinitionFile, Locale } from '@cxbuilder/aws-lex';

new Bot(stack, 'Imported', {
  name: 'service-bot-v2',
  definitionFile: BotDefinitionFile.fromAsset('./exports/service-bot.zip'),
  locales: [new Locale({ localeId: 'en_US', codeHook: { fn: handler } })],
});
```

This creates a new bot; it does not take over the one you exported. List each locale of the file. The file sets intents, slots, voice and prompts; an export has no Lambda functions or aliases, so set those here. A changed file creates a new version.

## Checking a Connect instance for AI agents

Two gaps on an Amazon Connect instance do not show until a customer is on the line. `ConnectLexPreflight` finds them during deployment. It only reads.

```typescript
import { ConnectLexPreflight } from '@cxbuilder/aws-lex';

const preflight = new ConnectLexPreflight(stack, 'Preflight', {
  connectInstanceArn,
  failOnProblems: true, // default false: report in the stack output and the log
});
preflight.node.addDependency(bot);
```

- **Lex Bot Management.** Saving this switch in the console also writes IAM policies that let bots built in the Connect admin website use the instance's AI agents and their encryption key. The API and CloudFormation set only the switch. A stack cannot write these policies, because they are on a role that AWS owns: save the switch in the console again. Bots from this library have their own role and do not need them. If your assistant is encrypted with your own KMS key, pass it to `ConnectAgentBot` as `assistantKey`.
- **Message streaming.** To stream chat answers, an alias must let Connect call `lex:RecognizeMessageAsync`. Connect allows it when it associates an alias, but aliases associated before may lack it. The report gives the command that adds it.

The check runs when it is created and when a property changes. Change `runId` to run it again. Do not add an `AWS::Lex::ResourcePolicy` to an alias that Connect uses: it replaces the statement Connect wrote.

## Bot Replication

When Lex replication is enabled, the Lex service automatically replicates the bot configuration to the replica region. However, the following resources are **not** automatically replicated:

- Lambda handler permissions
- Amazon Connect instance associations
- Conversation log group configurations

The `BotReplica` construct handles creating these resources in the replica region.

Lex replicates a bot to one region, and only within [these pairs](https://docs.aws.amazon.com/lexv2/latest/dg/global-resiliency.html), in either direction: `us-east-1` with `us-west-2`, and `eu-west-2` with `eu-central-1`. `Bot` refuses other values of `replicaRegions` at synth when the stack's region is known, and warns when the source region is not in the list.

### Example: Multi-Region Bot Setup

```typescript
import { App, Stack } from 'aws-cdk-lib';
import { NodejsFunction } from 'aws-cdk-lib/aws-lambda-nodejs';
import { Bot, BotReplica, Intent, Locale } from '@cxbuilder/aws-lex';

const app = new App();

// Primary region (us-east-1)
class EastStack extends Stack {
  public readonly bot: Bot;
  public readonly botHandler: NodejsFunction;

  constructor(scope: App, id: string) {
    super(scope, id, { env: { region: 'us-east-1' } });

    this.botHandler = new NodejsFunction(this, 'BotHandler', {
      entry: './src/bot-handler.ts',
    });

    this.bot = new Bot(this, 'MyBot', {
      name: 'customer-service-bot',
      handler: this.botHandler,
      replicaRegions: ['us-west-2'],
      connectInstanceArn:
        'arn:aws:connect:us-east-1:123456789012:instance/abc123',
      locales: [
        new Locale({
          localeId: 'en_US',
          voiceId: 'Joanna',
          intents: [
            new Intent({
              name: 'GetHelp',
              utterances: ['I need help', 'Can you help me'],
            }),
          ],
        }),
      ],
    });
  }
}

// Replica region (us-west-2)
class WestStack extends Stack {
  public readonly botHandler: NodejsFunction;
  public readonly botReplica: BotReplica;

  constructor(scope: App, id: string, eastStack: EastStack) {
    super(scope, id, { env: { region: 'us-west-2' } });

    this.botHandler = new NodejsFunction(this, 'BotHandler', {
      entry: './src/bot-handler.ts',
    });

    this.botReplica = new BotReplica(this, 'MyBotReplica', {
      botName: eastStack.bot.botName,
      botId: eastStack.bot.botId,
      botAliasId: eastStack.bot.botAliasId,
      handler: this.botHandler,
      connectInstanceArn:
        'arn:aws:connect:us-west-2:123456789012:instance/abc123',
    });
  }
}

const eastStack = new EastStack(app, 'EastStack');
const westStack = new WestStack(app, 'WestStack', eastStack);
```

### BotReplica Properties

- `botName` (required): The name of the bot from the primary region
- `botId` (required): The bot ID from the primary region
- `botAliasId` (required): The bot alias ID from the primary region
- `handler` (optional): Lambda function to use as the bot handler in the replica region
- `connectInstanceArn` (optional): ARN of the Amazon Connect instance to associate with the bot
- `logGroup` (optional): Set to `false` to disable automatic log group creation (default: `true`)

## ConnectAgentBot

`ConnectAgentBot` is a purpose-built construct that wires an Amazon Lex bot to **Amazon Q in Connect** (formerly Amazon Wisdom). It configures the `AMAZON.QInConnectIntent` automatically and grants the bot role the IAM permissions required to create and query Q in Connect sessions — so you only need to supply your assistant ARN and locale settings.

### When to use

Use `ConnectAgentBot` when you want an Amazon Connect contact flow to hand off to Q in Connect for generative AI-assisted responses. The bot acts as the bridge: Connect invokes the Lex bot, the bot triggers `QInConnectIntent`, and Q in Connect returns an AI-generated response via `((x-amz-lex:q-in-connect-response))`.

### Example

```typescript
import { App, Stack } from 'aws-cdk-lib';
import { ConnectAgentBot } from '@cxbuilder/aws-lex';

const app = new App();
const stack = new Stack(app, 'AgentBotStack');

new ConnectAgentBot(stack, 'AgentBot', {
  name: 'my-agent-bot',
  assistantArn: 'arn:aws:wisdom:us-east-1:123456789012:assistant/abc-123',
  connectInstanceArn: 'arn:aws:connect:us-east-1:123456789012:instance/xyz-456',
  locales: [
    { localeId: 'en_US', voiceId: 'Joanna' },
  ],
});
```

### ConnectAgentBot Properties

- `name` (required): Name of the Lex bot
- `assistantArn` (required): ARN of the Amazon Q in Connect assistant
- `assistantKey` (optional): The customer managed KMS key the assistant is encrypted with. Without it, the bot cannot use an assistant that has one
- `connectInstanceArn` (required): ARN of the Amazon Connect instance to associate with the bot
- `locales` (required): Array of locale configurations

### ConnectAgentBotLocale Properties

- `localeId` (required): Lex locale identifier (e.g. `en_US`)
- `voiceId` (optional): Amazon Polly voice ID
- `speechFoundationModelArn` (optional): Bedrock foundation model ARN for speech. Defaults to `amazon.nova-2-sonic-v1:0` in the stack's region
- `speechDetectionSensitivity` (optional): `SpeechDetectionSensitivity` for noisy callers. Defaults to the Lex default
- `audioFiller` (optional): Sound to play while the caller waits for the AI agent. Defaults to silence

### What it configures automatically

- A single `AmazonQinConnect` intent backed by `AMAZON.QInConnectIntent`
- Fulfillment response set to `((x-amz-lex:q-in-connect-response))`
- Fallback intent routed through a dialog code hook that ends the conversation on success, failure, or timeout
- Bot role policies for `wisdom:GetAssistant`, `wisdom:CreateSession`, `wisdom:SendMessage`, and `wisdom:GetNextMessage`
- With `assistantKey`, `kms:Decrypt` and `kms:GenerateDataKey` on that key, through the assistant only

## Utilities

### throttleDeploy

Deploying multiple Lex bots in parallel can hit AWS Lex API limits, causing deployment failures. This function solves that by controlling deployment concurrency through dependency chains, organizing bots into batches where each batch deploys sequentially while different batches can still deploy in parallel.

## About

Built and maintained by [CXBuilder](https://cxbuilder.ai), an AWS Advanced Tier partner that designs, builds and operates Amazon Connect contact centers on AWS.

## License

MIT
