import { Annotations, CfnTag } from 'aws-cdk-lib';
import { IRole } from 'aws-cdk-lib/aws-iam';
import { CfnBot, CfnBotAlias, CfnBotVersion } from 'aws-cdk-lib/aws-lex';
import { Construct } from 'constructs';
import { LexRole } from './LexRole';
import { hashCode } from './utils/hashCode';
import { SpeakerDiarization } from './utils/SpeakerDiarization';
import { Locale } from './Locale';
import { ILogGroup, LogGroup, RetentionDays } from 'aws-cdk-lib/aws-logs';
import { IBucket } from 'aws-cdk-lib/aws-s3';
import { RemovalPolicy } from 'aws-cdk-lib';
import { CfnIntegrationAssociation } from 'aws-cdk-lib/aws-connect';

/**
 * Used to configure resources which are not automatically replicated by Lex in replica regions.
 */

export interface BotProps {
  /**
   * A log group will be created by default.
   * Pass in ILogGroup to customize. Disable by passing in false.
   */
  readonly logGroup?: ILogGroup | false;

  /**
   * If provided, bot will record audio
   */
  readonly audioBucket?: IBucket;

  /**
   * Bot name
   */
  readonly name: string;

  /**
   * Bot description
   */
  readonly description?: string;

  readonly locales: Locale[];

  /**
   * Allows you to create a role externally.
   * Use this if all your bots use the same permissions
   */
  readonly role?: IRole;

  /**
   * @default 300
   */
  readonly idleSessionTtlInSeconds?: number;

  /**
   * @default 0.4
   */
  readonly nluConfidenceThreshold?: number;

  /**
   * Lex Global Resiliency replication region
   */
  readonly replicaRegions?: string[];

  /**
   * If provided, associates the bot with the Amazon Connect instance.
   */
  readonly connectInstanceArn?: string;

  /**
   * Tags to apply to the bot resource.
   */
  readonly botTags?: CfnTag[];
}

/**
 * Defines a simplified interface for creating an Amazon Lex Bot.
 */
export class Bot extends Construct {
  readonly role: IRole;
  readonly cfnBot: CfnBot;
  readonly cfnBotVersion: CfnBotVersion;
  readonly cfnBotAlias: CfnBotAlias;
  readonly logGroup?: ILogGroup;

  constructor(scope: Construct, id: string, private readonly props: BotProps) {
    super(scope, id);

    const {
      name,
      description,
      locales,
      idleSessionTtlInSeconds = 300,
      nluConfidenceThreshold = 0.4,
      replicaRegions = [],
    } = props;

    const botTags =
      props.connectInstanceArn &&
      !(props.botTags ?? []).some((t) => t.key === 'AmazonConnectEnabled')
        ? [...(props.botTags ?? []), { key: 'AmazonConnectEnabled', value: 'True' }]
        : props.botTags;

    if (props.logGroup !== false) {
      // Create log group if not provided
      this.logGroup =
        props.logGroup ??
        new LogGroup(this, 'LogGroup', {
          logGroupName: `/aws/lex/${name}`,
          retention: RetentionDays.SIX_MONTHS,
          removalPolicy: RemovalPolicy.DESTROY,
        });
    }

    this.role =
      props.role ??
      new LexRole(this, 'Role', {
        lexLogGroupName: this.logGroup?.logGroupName,
        replicaRegions,
      });

    const replication = replicaRegions.length
      ? {
          replicaRegions: replicaRegions,
        }
      : undefined;

    this.cfnBot = new CfnBot(this, 'Bot', {
      name: name,
      description,
      idleSessionTtlInSeconds,
      roleArn: this.role.roleArn,
      dataPrivacy: {
        ChildDirected: false,
      },
      botLocales: locales.map((l) => l.toCdk(nluConfidenceThreshold)),
      // Turned off because locale builds are kicked off when you create a bot version that depends on an unbuilt locale.
      // Source: https://docs.aws.amazon.com/AWSCloudFormation/latest/UserGuide/aws-resource-lex-bot.html#cfn-lex-bot-autobuildbotlocales
      autoBuildBotLocales: false,
      testBotAliasSettings: {
        botAliasLocaleSettings: this.botAliasLocaleSettings(),
        conversationLogSettings: this.conversationLogSettings('TestBotAlias'),
      },
      replication,
      botTags,
    });

    // A new version is created when the hash of the bot props change.
    // Old version is deleted automatically.
    this.cfnBotVersion = new CfnBotVersion(
      this,
      `Version${hashCode(this.props)}`,
      {
        botId: this.cfnBot.attrId,
        botVersionLocaleSpecification: locales.map((l) => ({
          localeId: l.localeId,
          botVersionLocaleDetails: {
            sourceBotVersion: 'DRAFT',
          },
        })),
      }
    );

    this.configureSpeakerDiarization();

    // IMPORTANT: Always use a named alias in production. $LATEST alias does not support production workloads
    this.cfnBotAlias = new CfnBotAlias(this, 'Alias', {
      botAliasName: 'live',
      botId: this.cfnBot.attrId,
      botAliasLocaleSettings: this.botAliasLocaleSettings(),
      botVersion: this.cfnBotVersion.attrBotVersion,
      conversationLogSettings: this.conversationLogSettings('live'),
    });

    this.warnOnAssistedNluGaps();

    // Allow bot alias to invoke function(s)
    props.locales.forEach((l) => l.addPermission(this, this.cfnBot.ref));

    if (props.connectInstanceArn) {
      new CfnIntegrationAssociation(this, 'ConnectIntegration', {
        instanceId: props.connectInstanceArn,
        integrationArn: this.cfnBotAlias.attrArn,
        integrationType: 'LEX_BOT',
      });
    }
  }

  /**
   * The name of the bot
   */
  get botName(): string {
    return this.props.name;
  }

  /**
   * The bot ID
   */
  get botId(): string {
    return this.cfnBot.attrId;
  }

  /**
   * The bot alias ID
   */
  get botAliasId(): string {
    return this.cfnBotAlias.attrBotAliasId;
  }

  /**
   * Sets speaker diarization on the locales that choose it, after CloudFormation updates the bot
   * and before it creates the bot version.
   */
  private configureSpeakerDiarization(): void {
    const localeIds = (enabled: boolean) =>
      this.props.locales
        .filter((l) => l.speakerDiarization === enabled)
        .map((l) => l.localeId);
    const enabledLocales = localeIds(true);
    const disabledLocales = localeIds(false);
    if (!enabledLocales.length && !disabledLocales.length) {
      return;
    }

    for (const locale of this.props.locales) {
      if (locale.speakerDiarization && locale.speechFoundationModelArn) {
        Annotations.of(this).addWarningV2(
          '@cxbuilder/aws-lex:speakerDiarizationSpeechToSpeech',
          `Locale ${locale.localeId} turns on speaker diarization, but it has no effect with a speech-to-speech model such as Nova Sonic, which listens to the caller itself.`
        );
      }
    }

    this.cfnBotVersion.node.addDependency(
      new SpeakerDiarization(this, 'SpeakerDiarization', {
        botId: this.cfnBot.attrId,
        enabledLocales,
        disabledLocales,
        revision: `${hashCode(this.props)}`,
      })
    );
  }

  /**
   * Assisted NLU reads intent descriptions as its prompt and runs only in some locales.
   * Neither gap fails a deploy, so warn at synth.
   */
  private warnOnAssistedNluGaps(): void {
    const supported = /^(en_|es_|pt_|ca_|fr_|it_|de_|zh_|ja_JP$|ko_KR$)/;
    for (const locale of this.props.locales) {
      if (!locale.assistedNlu) {
        continue;
      }
      if (!supported.test(locale.localeId)) {
        Annotations.of(this).addWarningV2(
          '@cxbuilder/aws-lex:assistedNluLocale',
          `Assisted NLU is not available in locale ${locale.localeId}; see https://docs.aws.amazon.com/lexv2/latest/dg/assisted-nlu.html`
        );
      }
      const undescribed = (locale.intents ?? [])
        .filter((i) => !i.parentIntentSignature && !i.description)
        .map((i) => i.name);
      if (undescribed.length) {
        Annotations.of(this).addWarningV2(
          '@cxbuilder/aws-lex:assistedNluDescription',
          `Locale ${locale.localeId} uses assisted NLU, but these intents have no description, which is the LLM's main signal: ${undescribed.join(', ')}`
        );
      }
    }
  }

  private botAliasLocaleSettings(): CfnBotAlias.BotAliasLocaleSettingsItemProperty[] {
    return this.props.locales.map((l) => ({
      botAliasLocaleSetting: {
        enabled: true,
        // Add code hook if lambda is provided
        codeHookSpecification: l.codeHook?.fn && {
          lambdaCodeHook: {
            codeHookInterfaceVersion: '1.0',
            lambdaArn: l.codeHook.fn.functionArn,
          },
        },
      },
      localeId: l.localeId,
    }));
  }

  private conversationLogSettings(
    aliasName: string
  ): CfnBotAlias.ConversationLogSettingsProperty | undefined {
    const { audioBucket, name } = this.props;
    if (!this.logGroup && !audioBucket) {
      return;
    }

    return {
      textLogSettings: this.logGroup
        ? [
            {
              enabled: true,
              destination: {
                cloudWatch: {
                  cloudWatchLogGroupArn: this.logGroup.logGroupArn,
                  logPrefix: `${name}/${aliasName}`,
                },
              },
            },
          ]
        : undefined,
      audioLogSettings: audioBucket
        ? [
            {
              enabled: true,
              destination: {
                s3Bucket: {
                  s3BucketArn: audioBucket.bucketArn,
                  logPrefix: `${name}/${aliasName}`,
                  // kmsKeyArn: 'todo'
                },
              },
            },
          ]
        : undefined,
    };
  }
}
