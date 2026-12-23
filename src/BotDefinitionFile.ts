import { FileSystem } from 'aws-cdk-lib';
import { CfnBot } from 'aws-cdk-lib/aws-lex';
import { IBucket } from 'aws-cdk-lib/aws-s3';
import { Asset } from 'aws-cdk-lib/aws-s3-assets';
import { Construct } from 'constructs';

/**
 * A bot exported from Lex as a zip in the "Lex JSON" format, for `BotProps.definitionFile`.
 * Export without a password: CloudFormation cannot pass one.
 *
 * @see https://docs.aws.amazon.com/lexv2/latest/dg/export.html
 */
export class BotDefinitionFile {
  /** A zip on disk. A change to the file creates a new bot version. */
  public static fromAsset(path: string): BotDefinitionFile {
    return new BotDefinitionFile(FileSystem.fingerprint(path), (scope) => {
      const asset = new Asset(scope, 'DefinitionFile', { path });
      return { s3Bucket: asset.s3BucketName, s3ObjectKey: asset.s3ObjectKey };
    });
  }

  /**
   * A zip in S3. Use a new key or object version for each export: CloudFormation does not
   * see a change to the object itself.
   */
  public static fromBucket(
    bucket: IBucket,
    objectKey: string,
    objectVersion?: string
  ): BotDefinitionFile {
    return new BotDefinitionFile(`${objectKey}#${objectVersion ?? ''}`, () => ({
      s3Bucket: bucket.bucketName,
      s3ObjectKey: objectKey,
      s3ObjectVersion: objectVersion,
    }));
  }

  /** `identity` is part of the hash that decides when the bot gets a new version. */
  private constructor(
    readonly identity: string,
    private readonly locate: (scope: Construct) => CfnBot.S3LocationProperty
  ) {}

  public toCdk(scope: Construct): CfnBot.S3LocationProperty {
    return this.locate(scope);
  }
}
