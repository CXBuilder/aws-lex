import { Fn, Stack, Token } from 'aws-cdk-lib';
import { Grant, IGrantable } from 'aws-cdk-lib/aws-iam';
import { Construct, IConstruct } from 'constructs';
import { grantRuntime } from './utils/grantRuntime';

/**
 * A Lex bot and the alias it is called through: one this app creates (`Bot`), or one that
 * exists already (`Bot.fromBotAliasArn`, `Bot.fromBotAttributes`).
 */
export interface IBot extends IConstruct {
  /**
   * The bot ID
   */
  readonly botId: string;

  /**
   * The ARN of the bot
   */
  readonly botArn: string;

  /**
   * The ID of the alias: `live` for a `Bot`, the imported one otherwise
   */
  readonly botAliasId: string;

  /**
   * The ARN of the alias
   */
  readonly botAliasArn: string;

  /**
   * Lets a role or function talk to the bot through this alias: text, speech, streaming and
   * session state. Amazon Connect does not need it.
   */
  grantRuntime(grantee: IGrantable): Grant;
}

/** A bot that exists already, for `Bot.fromBotAttributes`. */
export interface BotAttributes {
  readonly botId: string;

  /**
   * The ID of the alias to call the bot through, not its name.
   */
  readonly botAliasId: string;

  /**
   * @default the stack's region
   */
  readonly region?: string;

  /**
   * @default the stack's account
   */
  readonly account?: string;
}

/** @internal */
export class ImportedBot extends Construct implements IBot {
  static fromAliasArn(scope: Construct, id: string, aliasArn: string): ImportedBot {
    if (
      !Token.isUnresolved(aliasArn) &&
      !/^arn:[\w-]+:lex:[a-z0-9-]+:\d{12}:bot-alias\/[0-9a-zA-Z]+\/[0-9a-zA-Z]+$/.test(aliasArn)
    ) {
      throw new Error(
        `"${aliasArn}" is not the ARN of a Lex V2 bot alias: arn:aws:lex:<region>:<account>:bot-alias/<bot ID>/<alias ID>.`
      );
    }
    // Fn.split also takes ARNs that are known only at deployment.
    const [prefix, botId, botAliasId] = [0, 1, 2].map((i) => Fn.select(i, Fn.split('/', aliasArn)));
    const [partition, region, account] = [1, 3, 4].map((i) => Fn.select(i, Fn.split(':', prefix)));
    const botArn = `arn:${partition}:lex:${region}:${account}:bot/${botId}`;
    return new ImportedBot(scope, id, botId, botArn, botAliasId, aliasArn);
  }

  static fromAttributes(scope: Construct, id: string, attrs: BotAttributes): ImportedBot {
    const { botId, botAliasId, region, account } = attrs;
    const arn = (resource: string, resourceName: string) =>
      Stack.of(scope).formatArn({ service: 'lex', region, account, resource, resourceName });
    return new ImportedBot(
      scope,
      id,
      botId,
      arn('bot', botId),
      botAliasId,
      arn('bot-alias', `${botId}/${botAliasId}`)
    );
  }

  private constructor(
    scope: Construct,
    id: string,
    readonly botId: string,
    readonly botArn: string,
    readonly botAliasId: string,
    readonly botAliasArn: string
  ) {
    super(scope, id);
  }

  public grantRuntime(grantee: IGrantable): Grant {
    return grantRuntime(grantee, this.botAliasArn);
  }
}
