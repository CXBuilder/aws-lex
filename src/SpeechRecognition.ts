import { Annotations, ArnFormat, CfnResource, Stack, Token } from 'aws-cdk-lib';
import { PolicyStatement, ServicePrincipal } from 'aws-cdk-lib/aws-iam';
import { CfnBot } from 'aws-cdk-lib/aws-lex';
import { ISecret } from 'aws-cdk-lib/aws-secretsmanager';
import { Construct } from 'constructs';

/**
 * Deepgram settings for `SpeechRecognition.deepgram()`.
 *
 * @see https://docs.aws.amazon.com/lexv2/latest/dg/customizing-speech-deepgram-setup.html
 */
export interface DeepgramSpeechRecognitionProps {
  /**
   * The secret that holds the Deepgram API token, as JSON with one key:
   * `{"apiToken": "..."}`. It must be encrypted with a customer managed KMS key;
   * Lex cannot use the default `aws/secretsmanager` key.
   *
   * For a secret (and key) created in your CDK app, the bot adds the resource
   * policies that let Lex read it. CDK cannot change the policies of an imported
   * secret or key, so the bot warns at synth and you add them yourself.
   */
  readonly apiTokenSecret: ISecret;

  /**
   * A Deepgram model ID, 4 to 32 characters, for example `nova-3`.
   *
   * @default Deepgram's default model
   */
  readonly modelId?: string;
}

/**
 * The speech-to-text model that hears the caller. Set it as `speechRecognition` on a locale.
 *
 * @see https://docs.aws.amazon.com/lexv2/latest/dg/customizing-speech-model-preferences.html
 */
export class SpeechRecognition {
  /** Amazon speech recognition with no model preference. Lex uses its default, the Standard model. */
  public static readonly AMAZON = new SpeechRecognition();

  /** The Amazon Standard model. */
  public static readonly STANDARD = new SpeechRecognition('Standard');

  /** The Amazon Neural model: better with accents, natural speech and background noise. */
  public static readonly NEURAL = new SpeechRecognition('Neural');

  /**
   * The model Amazon Connect agentic voice requires. The account needs Amazon Connect
   * Customer (unlimited AI): without it the bot deploys, but Lex returns an error when a
   * caller speaks. Choose the voice in the flow's Set voice block.
   */
  public static readonly ADVANCED = new SpeechRecognition('Advanced');

  /**
   * Deepgram, a third-party service that needs your own Deepgram account and API token.
   */
  public static deepgram(props: DeepgramSpeechRecognitionProps): SpeechRecognition {
    const { apiTokenSecret, modelId } = props;

    if (
      modelId !== undefined &&
      !Token.isUnresolved(modelId) &&
      !/^[A-Za-z0-9_-]{4,32}$/.test(modelId)
    ) {
      throw new Error(
        `Deepgram modelId must be 4 to 32 letters, digits, hyphens or underscores, got '${modelId}'.`
      );
    }
    if (!apiTokenSecret.secretFullArn) {
      throw new Error(
        'Deepgram apiTokenSecret needs the full secret ARN, including the 6-character suffix. Import it with Secret.fromSecretCompleteArn or Secret.fromSecretAttributes.'
      );
    }
    const cfnSecret = apiTokenSecret.node.defaultChild;
    if (
      cfnSecret &&
      CfnResource.isCfnResource(cfnSecret) &&
      cfnSecret.cfnResourceType === 'AWS::SecretsManager::Secret' &&
      !apiTokenSecret.encryptionKey &&
      !(cfnSecret as unknown as { kmsKeyId?: string }).kmsKeyId
    ) {
      throw new Error(
        'Deepgram apiTokenSecret must be encrypted with a customer managed KMS key: Lex cannot use the default aws/secretsmanager key. Set encryptionKey on the secret.'
      );
    }

    return new SpeechRecognition('Deepgram', apiTokenSecret, modelId);
  }

  // The bot version hash serializes this object, but only the ID of a construct and
  // no unresolved ARN, so keep what tells two secrets apart as plain text.
  private readonly secretArn?: string;
  private readonly secretPath?: string;

  private constructor(
    private readonly speechModelPreference?: string,
    private readonly secret?: ISecret,
    private readonly modelId?: string
  ) {
    this.secretArn = secret?.secretFullArn;
    this.secretPath = secret?.node.path;
  }

  /**
   * The locale's speechRecognitionSettings.
   * @internal
   */
  public _toCdk(): CfnBot.SpeechRecognitionSettingsProperty | undefined {
    if (!this.speechModelPreference) {
      return undefined;
    }
    return {
      speechModelPreference: this.speechModelPreference,
      speechModelConfig: this.secretArn
        ? {
            deepgramConfig: {
              apiTokenSecretArn: this.secretArn,
              modelId: this.modelId,
            },
          }
        : undefined,
    };
  }

  /**
   * Lets Lex read the Deepgram secret. Lex reads it as the service principal
   * lex.amazonaws.com, not as the bot role, so access goes on the secret and its key.
   *
   * @param bot the bot construct
   * @param botId the ID of the bot
   * @param botVersion waits for the access to exist
   * @internal
   */
  public _allowLexToReadSecret(bot: Construct, botId: string, botVersion: Construct): void {
    const { secret } = this;
    if (!secret) {
      return;
    }
    const stack = Stack.of(bot);
    const statement = (action: string, botPattern: string, conditions = {}) =>
      new PolicyStatement({
        principals: [new ServicePrincipal('lex.amazonaws.com')],
        actions: [action],
        resources: ['*'],
        conditions: {
          StringEquals: { 'aws:SourceAccount': stack.account },
          ArnLike: {
            'aws:SourceArn': stack.formatArn({
              service: 'lex',
              resource: 'bot-alias',
              resourceName: `${botPattern}/*`,
            }),
            ...conditions,
          },
        },
      });

    // A secret in another stack cannot name this bot without a circular reference.
    const secretGrant = secret.addToResourcePolicy(
      statement('secretsmanager:GetSecretValue', Stack.of(secret) === stack ? botId : '*')
    );
    if (secretGrant.policyDependable) {
      botVersion.node.addDependency(secretGrant.policyDependable);
    }

    // The key policy is part of the key, and the secret and bot depend on the key,
    // so it cannot name either of them if they are created in the same app.
    const keyGrant = secret.encryptionKey?.addToResourcePolicy(
      statement('kms:Decrypt', '*', {
        'kms:EncryptionContext:SecretARN': Token.isUnresolved(this.secretArn)
          ? Stack.of(secret).formatArn({
              service: 'secretsmanager',
              resource: 'secret',
              resourceName: '*',
              arnFormat: ArnFormat.COLON_RESOURCE_NAME,
            })
          : this.secretArn,
      })
    );

    const missing = [
      ...(secretGrant.statementAdded ? [] : ['secretsmanager:GetSecretValue on the secret']),
      ...(keyGrant?.statementAdded ? [] : ['kms:Decrypt on its customer managed KMS key']),
    ];
    if (missing.length) {
      Annotations.of(bot).addWarningV2(
        '@cxbuilder/aws-lex:deepgramSecretAccess',
        `CDK cannot give Lex access to the Deepgram secret ${this.secretPath}. Make sure its resource policies allow lex.amazonaws.com: ${missing.join(', ')}. See https://docs.aws.amazon.com/lexv2/latest/dg/customizing-speech-deepgram-setup.html`
      );
    }
  }
}
