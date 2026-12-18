import * as cdk from 'aws-cdk-lib';
import { Construct } from 'constructs';
import { AuthBlock } from '../constructs/auth-block';
import { DatabaseBlock } from '../constructs/database-block';
import { QueueBlock } from '../constructs/queue-block';
import { StorageBlock } from '../constructs/storage-block';

export interface CoreInfraStackProps extends cdk.StackProps {
  readonly domainPrefix: string;
  readonly allowedOrigins: readonly string[];
  readonly callbackUrls: readonly string[];
  readonly logoutUrls: readonly string[];
  readonly googleClientId?: string;
  readonly googleClientSecret?: string;
}

export class CoreInfraStack extends cdk.Stack {
  public readonly auth: AuthBlock;
  public readonly db: DatabaseBlock;
  public readonly storage: StorageBlock;
  public readonly queues: QueueBlock;

  constructor(scope: Construct, id: string, props: CoreInfraStackProps) {
    super(scope, id, props);

    this.auth = new AuthBlock(this, 'Auth', {
      domainPrefix: props.domainPrefix,
      callbackUrls: props.callbackUrls,
      logoutUrls: props.logoutUrls,
      googleClientId: props.googleClientId,
      googleClientSecret: props.googleClientSecret,
    });

    this.db = new DatabaseBlock(this, 'Database');
    this.storage = new StorageBlock(this, 'Storage', {
      allowedOrigins: props.allowedOrigins,
    });
    this.queues = new QueueBlock(this, 'Queues');

    new cdk.CfnOutput(this, 'UserPoolId', { value: this.auth.userPool.userPoolId });
    new cdk.CfnOutput(this, 'UserPoolClientId', { value: this.auth.userPoolClient.userPoolClientId });
    new cdk.CfnOutput(this, 'ProofPhotosBucketName', { value: this.storage.proofPhotosBucket.bucketName });
  }
}
