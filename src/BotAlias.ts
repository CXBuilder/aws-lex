import { Grant, IGrantable } from 'aws-cdk-lib/aws-iam';
import { CfnIntegrationAssociation } from 'aws-cdk-lib/aws-connect';
import { CfnBotAlias } from 'aws-cdk-lib/aws-lex';
import { Construct } from 'constructs';
import { grantRuntime } from './utils/grantRuntime';

/** Options for an extra alias, for `Bot.addAlias`. */
export interface BotAliasOptions {
  /** @default none */
  readonly description?: string;
  /**
   * The bot version the alias points to, for example `'3'`. The version must exist, so set
   * `retainVersions` on the bot: without it, the next change to the bot deletes the version.
   *
   * @default the version this deployment creates, as the `live` alias
   */
  readonly version?: string;
  /**
   * The locales the alias serves. Set it when an older `version` has fewer locales than the bot.
   *
   * @default all locales of the bot
   */
  readonly localeIds?: string[];
  /**
   * Write conversation logs where the bot's own aliases write them, under this alias's name.
   *
   * @default true
   */
  readonly conversationLogs?: boolean;
  /**
   * Associates the alias with this Amazon Connect instance, so its flows can use it.
   *
   * @default the alias is not associated, even when the bot is
   */
  readonly connectInstanceArn?: string;
}

/** Properties for `BotAlias`. `Bot.addAlias` fills them in. */
export interface BotAliasProps {
  readonly botId: string;
  readonly aliasName: string;
  readonly version: string;
  readonly description?: string;
  readonly localeSettings: CfnBotAlias.BotAliasLocaleSettingsItemProperty[];
  readonly conversationLogSettings?: CfnBotAlias.ConversationLogSettingsProperty;
  readonly connectInstanceArn?: string;
}

/**
 * An alias of a bot, next to the `live` alias every `Bot` has. Create it with `Bot.addAlias`.
 */
export class BotAlias extends Construct {
  readonly aliasName: string;
  readonly aliasId: string;
  readonly aliasArn: string;
  readonly cfnBotAlias: CfnBotAlias;

  constructor(scope: Construct, id: string, props: BotAliasProps) {
    super(scope, id);
    this.cfnBotAlias = new CfnBotAlias(this, 'Resource', {
      botAliasName: props.aliasName,
      botId: props.botId,
      botVersion: props.version,
      description: props.description,
      botAliasLocaleSettings: props.localeSettings,
      conversationLogSettings: props.conversationLogSettings,
    });
    this.aliasName = props.aliasName;
    this.aliasId = this.cfnBotAlias.attrBotAliasId;
    this.aliasArn = this.cfnBotAlias.attrArn;

    if (props.connectInstanceArn) {
      new CfnIntegrationAssociation(this, 'ConnectIntegration', {
        instanceId: props.connectInstanceArn,
        integrationArn: this.aliasArn,
        integrationType: 'LEX_BOT',
      });
    }
  }

  /**
   * Lets a role or function talk to the bot through this alias: text, speech, streaming and
   * session state. Amazon Connect does not need it.
   */
  public grantRuntime(grantee: IGrantable): Grant {
    return grantRuntime(grantee, this.aliasArn);
  }
}
