# Change Log

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## 1.7.0 (2026-12-23)

- sam.frederick
  - Added `IBot`, and `Bot.fromBotAliasArn` and `Bot.fromBotAttributes` to refer to a bot that exists already. Added `Bot.botArn`.
  - Added `assistantKey` on `ConnectAgentBot`, for an assistant encrypted with a customer managed KMS key.
  - `Bot` now checks `replicaRegions` at synth: one region, and the pair Lex supports for the stack's region.

## 1.6.0 (2026-12-23)

- sam.frederick
  - Added `ConnectLexPreflight`, a read-only check that an Amazon Connect instance is ready for bots that use AI agents: the IAM policies behind Lex Bot Management, and `lex:RecognizeMessageAsync` on each bot alias when message streaming is on.
  - Added `Bot.grantRuntime`, `Bot.addAlias` (more aliases, pinned versions) and `retainVersions`.
  - Added `Message` for SSML, image cards, custom payloads and variations, and `PromptInput` for keypad input and timeouts, on slots and intents.
  - Added `SlotType.regex`, `SlotType.composite` and `useValuesAsCustomVocabulary`; on `Slot`, `obfuscate`, `defaultValues` and `subSlots`.
  - Added `customVocabulary` and `audioFiller` on `Locale`; `audioFiller` on `ConnectAgentBot` locales.
  - Added `AssistedNluMode.DIALOG_MANAGER`.
  - Added `textLogs` and `audioKmsKey` on `Bot`. With `audioBucket`, the bot role now gets write access to the bucket.
  - Added `BotDefinitionFile` to create a bot from a Lex export.

## 1.5.0 (2026-12-10)

- sam.frederick
  - Added `assistedNlu` on `Locale`: LLM-based intent classification and slot filling (Primary or Fallback mode), with clarifying questions when an utterance matches several intents. `Bot` warns at synth about intents with no description and unsupported locales.
  - Added `description` and `displayName` on `Intent`; Lex's LLM reads the description, and clarifying questions use the display name.
  - Added `speechDetectionSensitivity` on `Locale` and `ConnectAgentBot` locales, and `SpeechFoundationModel.novaSonic(scope)` for the Amazon Nova 2 Sonic ARN in the stack's region and partition.

## 1.4.4 (2026-11-02)

- sam.frederick
  - Package homepage and README now link to https://cxbuilder.ai.

## 1.4.3 (2026-09-08)

- ivan.bliskavka
  - Fixed bug. `Intent` now throws a synth-time error when no sample utterances are provided and no `parentIntentSignature` is set, instead of deploying a bot that fails to build in Lex.

## 1.4.2 (2026-06-12)

- ivan.bliskavka
  - Downgrade aws-cdk-lib peer dependency to ^2.255.0

## 1.4.1 (2026-05-28)

- alice.green
  - Added bot replica regions to IAM role policy so that logs can be written to log groups in replica regions

## 1.4.0 (2026-05-21)

- ivan.bliskavka
  - Added `ConnectAgentBot`

## 1.3.1 (2026-03-16)

- ivan.bliskavka
  - Added `parentIntentSignature`

## 1.3.0 (2025-12-16)

- ivan.bliskavka
  - Added `connectInstanceArn` to BotProps to simplify Amazon Connect association
  - Added `BotReplica` to simplify bot configuration in the replica region
  - Updated CI/CD process to automatically create releases

## 1.2.1 (2025-09-26)

- ivan.bliskavka
  - Fixed bug. Conversation log was not configured if LogGroup parameter was not passed in.

## 1.2.0 (2025-08-22)

- ivan.bliskavka
  - Create a bot log group by default. Pass `false` to disable.
  - Add `throttleDeploy` function to handle Lex API throttling issues when deploying multiple bots.

## 1.1.1 (2025-07-28)

- ivan.bliskavka
  - Expose `replicaRegions` props for Global Resiliency

## 1.1.0 (2025-07-10)

- ivan.bliskavka
  - Added Intent `confirmationFailurePrompt` and `fulfillmentFailurePrompt`
  - Automatically allow all aliases to call the codehook lambda

## 1.0.2 (2025-06-06)

- ivan.bliskavka
  - Python example in readme is redundant. ConstructHub automatically makes the conversion

## 1.0.1 (2025-06-06)

- ivan.bliskavka
  - Enhanced README with comprehensive examples and installation instructions
  - Added TypeScript and Python quick start examples with concise utterances
  - Included advanced example demonstrating slots and Lambda integration
  - Improved documentation for ConstructHub and npm package visibility
  - Added comprehensive test suites for YesNoBot and AddressChangeBot constructs
  - Configured GitHub Actions CI/CD pipeline for automated publishing

## 1.0.0 (2025-06-03)

- ivan.bliskavka
  - Create a Lex L2 construct to simplify bot deployment with CDK
