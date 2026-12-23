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
- Lex's newer **Dialog Manager** mode (the LLM also decides the next step) is not in CloudFormation yet, so this library cannot set it.

See [Assisted NLU](https://docs.aws.amazon.com/lexv2/latest/dg/assisted-nlu.html) and [Intent Disambiguation](https://docs.aws.amazon.com/lexv2/latest/dg/generative-intent-disambiguation.html).

## Speech recognition

Choose how a locale hears the caller with `speechRecognition`:

| Setting | What it does |
| --- | --- |
| not set, or `SpeechRecognition.AMAZON` | Amazon speech recognition with no preference. Lex uses its default, which is Standard today. |
| `SpeechRecognition.STANDARD` | The Amazon Standard model. |
| `SpeechRecognition.NEURAL` | The Amazon Neural model. Better with accents, natural speech and background noise. |
| `SpeechRecognition.ADVANCED` | The model Amazon Connect agentic voice requires. |
| `SpeechRecognition.deepgram({...})` | Deepgram, using your own Deepgram account. |

To have one model both hear and speak, set `speechFoundationModelArn` instead (see [Speech-to-speech](#speech-to-speech-amazon-nova-sonic)). Lex rejects a locale with both, so this library throws an error at synth.

Changing the setting creates a new bot version and moves the `live` alias to it.

### TypeScript

```typescript
import { ConnectAgentBot, Locale, SpeechRecognition } from '@cxbuilder/aws-lex';

new Locale({
  localeId: 'en_US',
  voiceId: 'Joanna',
  speechRecognition: SpeechRecognition.NEURAL,
  intents: [/* ... */],
});

// An AI agent that uses Amazon Connect agentic voice
new ConnectAgentBot(stack, 'AgentBot', {
  name: 'my-agent-bot',
  assistantArn,
  connectInstanceArn,
  locales: [{ localeId: 'en_US', speechRecognition: SpeechRecognition.ADVANCED }],
});
```

### Python

```python
from cxbuilder_aws_lex import (
    ConnectAgentBot,
    ConnectAgentBotLocale,
    Locale,
    SpeechRecognition,
)

Locale(
    locale_id="en_US",
    voice_id="Joanna",
    speech_recognition=SpeechRecognition.NEURAL,
    intents=[...],
)

# An AI agent that uses Amazon Connect agentic voice
ConnectAgentBot(
    self,
    "AgentBot",
    name="my-agent-bot",
    assistant_arn=assistant_arn,
    connect_instance_arn=connect_instance_arn,
    locales=[
        ConnectAgentBotLocale(
            locale_id="en_US",
            speech_recognition=SpeechRecognition.ADVANCED,
        )
    ],
)
```

### Agentic voice

`ADVANCED` sets only what the bot hears. Choose the agentic voice in the flow's **Set voice** block. Your account must have Amazon Connect Customer (unlimited AI) enabled. Without it the bot still deploys, but Lex returns an error when a caller speaks. See the [agentic voice configuration guide](https://docs.aws.amazon.com/connect/latest/adminguide/agentic-voice-configuration-guide.html).

### Deepgram

Store the API token in Secrets Manager as `{"apiToken": "..."}`, encrypted with your own KMS key. Lex cannot use the default `aws/secretsmanager` key.

```typescript
import { Key } from 'aws-cdk-lib/aws-kms';
import { Secret } from 'aws-cdk-lib/aws-secretsmanager';

// Put the token in the secret after you deploy it
const apiTokenSecret = new Secret(stack, 'DeepgramToken', {
  encryptionKey: new Key(stack, 'DeepgramKey'),
});

new Locale({
  localeId: 'en_US',
  voiceId: 'Joanna',
  speechRecognition: SpeechRecognition.deepgram({
    apiTokenSecret,
    modelId: 'nova-3', // optional
  }),
  intents: [/* ... */],
});
```

```python
from aws_cdk import aws_kms as kms, aws_secretsmanager as secretsmanager

# Put the token in the secret after you deploy it
api_token_secret = secretsmanager.Secret(
    self, "DeepgramToken", encryption_key=kms.Key(self, "DeepgramKey")
)

Locale(
    locale_id="en_US",
    voice_id="Joanna",
    speech_recognition=SpeechRecognition.deepgram(
        api_token_secret=api_token_secret,
        model_id="nova-3",  # optional
    ),
    intents=[...],
)
```

Lex reads the secret as the service `lex.amazonaws.com`, not as the bot role. For a secret and key created in your CDK app, the bot adds the permissions to their resource policies. CDK cannot change the policies of an imported secret or key, so you get a warning at synth. Add these permissions yourself for `lex.amazonaws.com`: `secretsmanager:GetSecretValue` on the secret and `kms:Decrypt` on its key. AWS shows an example policy in [Setting up Deepgram](https://docs.aws.amazon.com/lexv2/latest/dg/customizing-speech-deepgram-setup.html).

Import a secret by its full ARN (`Secret.fromSecretCompleteArn`), because Lex needs the 6-character suffix.

## Speech-to-speech (Amazon Nova Sonic)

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

## Bot Replication

When Lex replication is enabled, the Lex service automatically replicates the bot configuration to the replica region. However, the following resources are **not** automatically replicated:

- Lambda handler permissions
- Amazon Connect instance associations
- Conversation log group configurations

The `BotReplica` construct handles creating these resources in the replica region.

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
- `connectInstanceArn` (required): ARN of the Amazon Connect instance to associate with the bot
- `locales` (required): Array of locale configurations

### ConnectAgentBotLocale Properties

- `localeId` (required): Lex locale identifier (e.g. `en_US`)
- `voiceId` (optional): Amazon Polly voice ID
- `speechFoundationModelArn` (optional): Bedrock foundation model ARN for speech. Defaults to `amazon.nova-2-sonic-v1:0` in the stack's region, unless `speechRecognition` is set
- `speechRecognition` (optional): `SpeechRecognition` model that hears the caller, in place of speech-to-speech. Use `SpeechRecognition.ADVANCED` for Amazon Connect agentic voice
- `speechDetectionSensitivity` (optional): `SpeechDetectionSensitivity` for noisy callers. Defaults to the Lex default

### What it configures automatically

- A single `AmazonQinConnect` intent backed by `AMAZON.QInConnectIntent`
- Fulfillment response set to `((x-amz-lex:q-in-connect-response))`
- Fallback intent routed through a dialog code hook that ends the conversation on success, failure, or timeout
- Bot role policies for `wisdom:GetAssistant`, `wisdom:CreateSession`, `wisdom:SendMessage`, and `wisdom:GetNextMessage`

## Utilities

### throttleDeploy

Deploying multiple Lex bots in parallel can hit AWS Lex API limits, causing deployment failures. This function solves that by controlling deployment concurrency through dependency chains, organizing bots into batches where each batch deploys sequentially while different batches can still deploy in parallel.

## About

Built and maintained by [CXBuilder](https://cxbuilder.ai), an AWS Advanced Tier partner that designs, builds and operates Amazon Connect contact centers on AWS.

## License

MIT
