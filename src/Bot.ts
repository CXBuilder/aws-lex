import { Annotations, CfnTag } from 'aws-cdk-lib';
import { Grant, IGrantable, IRole } from 'aws-cdk-lib/aws-iam';
import { IKey } from 'aws-cdk-lib/aws-kms';
import { CfnBot, CfnBotAlias, CfnBotVersion } from 'aws-cdk-lib/aws-lex';
import { Construct } from 'constructs';
import { BotAlias, BotAliasOptions } from './BotAlias';
import { BotDefinitionFile } from './BotDefinitionFile';
import { BotAttributes, IBot, ImportedBot } from './IBot';
import { LexRole } from './LexRole';
import { audioFillerToCfn } from './utils/audioFiller';
import { checkReplicaRegions } from './utils/checkReplicaRegions';
import { grantRuntime } from './utils/grantRuntime';
import { hashCode } from './utils/hashCode';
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
   * Pass in ILogGroup to customize. To turn text logs off, prefer `textLogs: false`;
   * passing `false` here does the same.
   */
  readonly logGroup?: ILogGroup | false;

  /**
   * Write the text of conversations to CloudWatch Logs.
   *
   * @default true
   */
  readonly textLogs?: boolean;

  /**
   * If provided, bot will record audio. The bot role gets write access to the bucket.
   */
  readonly audioBucket?: IBucket;

  /**
   * KMS key that encrypts the audio recordings. The bot role may use it to encrypt.
   *
   * @default the bucket's own encryption
   */
  readonly audioKmsKey?: IKey;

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
   * Take the locales, intents and slots from a bot exported from Lex, for example to manage a
   * bot built in the console as code. List each locale of the file in `locales` with its
   * `localeId`, and `codeHook` if it uses Lambda; the file sets everything else.
   *
   * @default the bot is defined by `locales`
   */
  readonly definitionFile?: BotDefinitionFile;

  /**
   * Keep old bot versions when the bot changes, so that an alias can stay on one
   * (`addAlias` with `version`) or go back to one. Lex keeps up to 100 versions of a bot.
   * It protects versions from the deployment that turns it on.
   *
   * @default false; a new version replaces the old one
   */
  readonly retainVersions?: boolean;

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
   * Lex Global Resiliency replication region. Lex takes one, the pair of the stack's region:
   * us-east-1 with us-west-2, or eu-west-2 with eu-central-1, in either direction.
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
export class Bot extends Construct implements IBot {
  /**
   * Refers to a bot that exists already, by the ARN of one of its aliases. The ARN may be known
   * only at deployment, for example from an SSM parameter or another stack.
   *
   * @param botAliasArn `arn:aws:lex:<region>:<account>:bot-alias/<bot ID>/<alias ID>`
   */
  public static fromBotAliasArn(scope: Construct, id: string, botAliasArn: string): IBot {
    return ImportedBot.fromAliasArn(scope, id, botAliasArn);
  }

  /**
   * Refers to a bot that exists already, by its ID and the ID of one of its aliases.
   */
  public static fromBotAttributes(scope: Construct, id: string, attrs: BotAttributes): IBot {
    return ImportedBot.fromAttributes(scope, id, attrs);
  }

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

    if (props.textLogs === false && props.logGroup) {
      throw new Error(`Bot "${name}" sets a logGroup, but textLogs is false.`);
    }
    if (props.audioKmsKey && !props.audioBucket) {
      throw new Error(`Bot "${name}" sets audioKmsKey without an audioBucket.`);
    }

    checkReplicaRegions(this, name, replicaRegions);

    if (props.logGroup !== false && props.textLogs !== false) {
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
      ...(props.definitionFile
        ? { botFileS3Location: this.bindDefinitionFile(props.definitionFile) }
        : { botLocales: locales.map((l) => l.toCdk(nluConfidenceThreshold)) }),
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

    if (!props.definitionFile) {
      locales.forEach((l, index) => {
        if (l.audioFiller) {
          this.cfnBot.addPropertyOverride(
            `BotLocales.${index}.AudioFillerSettings`,
            audioFillerToCfn(l.audioFiller)
          );
        }
      });
    }
    this.grantAudioLogs();

    // A new version is created when the hash of the bot props change.
    // Old version is deleted automatically.
    this.cfnBotVersion = new CfnBotVersion(
      this,
      `Version${hashCode({ ...this.props, retainVersions: undefined })}`,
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

    // IMPORTANT: Always use a named alias in production. $LATEST alias does not support production workloads
    this.cfnBotAlias = new CfnBotAlias(this, 'Alias', {
      botAliasName: 'live',
      botId: this.cfnBot.attrId,
      botAliasLocaleSettings: this.botAliasLocaleSettings(),
      botVersion: this.cfnBotVersion.attrBotVersion,
      conversationLogSettings: this.conversationLogSettings('live'),
    });

    if (props.retainVersions) {
      this.cfnBotVersion.applyRemovalPolicy(RemovalPolicy.RETAIN);
    }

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
   * The ARN of the bot
   */
  get botArn(): string {
    return this.cfnBot.attrArn;
  }

  /**
   * The bot alias ID
   */
  get botAliasId(): string {
    return this.cfnBotAlias.attrBotAliasId;
  }

  /**
   * The ARN of the `live` alias
   */
  get botAliasArn(): string {
    return this.cfnBotAlias.attrArn;
  }

  /**
   * Adds another alias, for example `beta` for testers, or one that stays on an older version.
   * The bot always keeps its `live` alias.
   *
   * @param aliasName letters, digits, `-` and `_`; also the construct ID
   */
  public addAlias(aliasName: string, options: BotAliasOptions = {}): BotAlias {
    if (aliasName === 'live') {
      throw new Error(`Bot "${this.props.name}" already has an alias named live.`);
    }
    const { localeIds } = options;
    const known = this.props.locales.map((l) => l.localeId);
    const unknown = (localeIds ?? []).filter((id) => !known.includes(id));
    if (unknown.length) {
      throw new Error(
        `Alias "${aliasName}" uses ${unknown.join(', ')}, but bot "${this.props.name}" has ${known.join(', ')}.`
      );
    }
    return new BotAlias(this, `Alias-${aliasName}`, {
      botId: this.cfnBot.attrId,
      aliasName,
      description: options.description,
      version: options.version ?? this.cfnBotVersion.attrBotVersion,
      localeSettings: this.botAliasLocaleSettings(localeIds),
      conversationLogSettings:
        options.conversationLogs === false ? undefined : this.conversationLogSettings(aliasName),
      connectInstanceArn: options.connectInstanceArn,
    });
  }

  /**
   * Lets a role or function talk to the bot through the `live` alias: text, speech, streaming
   * and session state. Amazon Connect does not need it.
   */
  public grantRuntime(grantee: IGrantable): Grant {
    return grantRuntime(grantee, this.botAliasArn);
  }

  private bindDefinitionFile(file: BotDefinitionFile): CfnBot.S3LocationProperty {
    for (const l of this.props.locales) {
      if (l.intents?.length || l.slotTypes?.length) {
        throw new Error(
          `Bot "${this.props.name}" has a definitionFile, so locale ${l.localeId} cannot define intents or slotTypes.`
        );
      }
    }
    return file.toCdk(this);
  }

  /** Lex writes audio logs as the bot role, so the access must exist before the bot uses it. */
  private grantAudioLogs(): void {
    const { audioBucket, audioKmsKey, name } = this.props;
    audioBucket?.grantPut(this.role, `${name}/*`).applyBefore(this.cfnBot);
    audioKmsKey?.grant(this.role, 'kms:GenerateDataKey').applyBefore(this.cfnBot);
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

  private botAliasLocaleSettings(
    localeIds?: string[]
  ): CfnBotAlias.BotAliasLocaleSettingsItemProperty[] {
    const locales = this.props.locales.filter(
      (l) => !localeIds || localeIds.includes(l.localeId)
    );
    return locales.map((l) => ({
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
    const { audioBucket, audioKmsKey, name } = this.props;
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
                  kmsKeyArn: audioKmsKey?.keyArn,
                },
              },
            },
          ]
        : undefined,
    };
  }
}
