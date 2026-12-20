import * as cdk from 'aws-cdk-lib';
import * as s3 from 'aws-cdk-lib/aws-s3';
import { Construct } from 'constructs';

export interface StorageBlockProps {
  readonly allowedOrigins: readonly string[];
}

export class StorageBlock extends Construct {
  public readonly proofPhotosBucket: s3.Bucket;

  constructor(scope: Construct, id: string, props: StorageBlockProps) {
    super(scope, id);

    this.proofPhotosBucket = new s3.Bucket(this, 'ProofPhotosBucket', {
      blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL,
      encryption: s3.BucketEncryption.S3_MANAGED,
      enforceSSL: true,
      versioned: true,
      removalPolicy: cdk.RemovalPolicy.RETAIN,
      cors: [
        {
          allowedMethods: [s3.HttpMethods.PUT, s3.HttpMethods.GET, s3.HttpMethods.HEAD],
          allowedOrigins: [...props.allowedOrigins],
          allowedHeaders: ['*'],
          exposedHeaders: ['ETag'],
          maxAge: 3000,
        },
      ],
      lifecycleRules: [
        {
          id: 'ExpireTempUploads',
          prefix: 'temp-uploads/',
          expiration: cdk.Duration.days(7),
        },
      ],
    });
  }
}
