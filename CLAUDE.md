# CLAUDE.md

`@cxbuilder/aws-lex`: L2 AWS CDK constructs for Amazon Lex V2 bots. It is a jsii library, published to npm and to PyPI (`cxbuilder-aws-lex`). This repository is public.

## Commands

```bash
npm ci
npm run build     # clean, then jsii: type-checks and compiles src/ to dist/
npm test          # jest: assertions and template snapshots, no AWS access needed
npx jest test/Intent.test.ts   # one file
npx jest -u       # accept snapshot changes, after reading the diff
npm run package   # jsii-pacmak: npm and Python packages into packages/ (needs Python)
```

`npm run deploy` deploys the sample stack in `bin/index.ts` to a real account. The Connect instance and assistant ARNs in that file are samples: replace them with your own first.

There is no linter or formatter in this repo.

## Layout

- `src/Bot.ts`: the main construct. Creates the bot, a version, the `live` alias, the log group, the role and the optional Connect association.
- `src/Locale.ts`, `Intent.ts`, `Slot.ts`, `SlotType.ts`: plain classes, not constructs. `toCdk()` turns each into `CfnBot` properties.
- `src/ConnectAgentBot.ts`: a `Bot` preset that hands the conversation to a Connect AI agent with `AMAZON.QInConnectIntent`.
- `src/AssistedNlu.ts`, `Speech.ts`: settings for LLM-based NLU and for speech models.
- `src/BotReplica.ts`: per-region resources that Lex does not replicate itself.
- `src/utils/throttleDeploy.ts`: chains constructs with dependencies so that fewer bots deploy at once.
- `test/YesNoBot.ts`, `test/AddressChangeBot/`: sample bots, used by the tests and by `bin/index.ts`.

## Things that go wrong easily

- **The bot version's logical ID is a hash of the `Bot` props** (`Version${hashCode(this.props)}`). That is how a change gets a new version behind the `live` alias. Changing the fields on `Locale`, `Intent` or `Slot`, or the hash itself, gives every existing bot a new version on its next deploy.
- `autoBuildBotLocales` is `false` on purpose: creating the version starts the locale build.
- An `Intent` needs at least one utterance or a `parentIntentSignature`. The constructor throws otherwise, because Lex would only fail later, at build time.
- With `speechFoundationModelArn` set, `Locale` writes `unifiedSpeechSettings` and leaves out `voiceSettings`.
- Problems that do not stop a deployment are synth warnings (`Annotations.addWarningV2`), as in `Bot.warnOnAssistedNluGaps`. Input that Lex cannot build is an error.
- `*.js` and `*.d.ts` are gitignored except `jest.config.js` and `scripts/`, so a new plain JavaScript file elsewhere is silently not committed.

## Public API

jsii must be able to translate everything exported from `src/index.ts` to Python: props are interfaces with `readonly` members, and exported signatures use no unions of types or generics beyond what jsii allows. `npm run build` reports violations; `tsc` alone does not.

## Releases

Every merge to `main` that brings a new version is released: CI publishes to npm and PyPI, tags `vX.Y.Z` and creates the GitHub release.

- Raise `version` in `package.json` in the pull request. CI runs `npm run check-version` and fails when that version is already on npm.
- Add a matching `## X.Y.Z (YYYY-MM-DD)` section to the top of `CHANGELOG.md`. `scripts/extract-changelog.js` takes the release notes from it.
