import * as cdk from 'aws-cdk-lib';
import * as sqs from 'aws-cdk-lib/aws-sqs';
import { Construct } from 'constructs';

export interface QueueWithDlqProps {
  readonly queueNamePrefix: string;
  readonly visibilityTimeoutSeconds?: number;
  readonly maxReceiveCount?: number;
}

export class QueueWithDlq extends Construct {
  public readonly queue: sqs.Queue;
  public readonly dlq: sqs.Queue;

  constructor(scope: Construct, id: string, props: QueueWithDlqProps) {
    super(scope, id);

    this.dlq = new sqs.Queue(this, 'Dlq', {
      queueName: `${props.queueNamePrefix}-dlq`,
      retentionPeriod: cdk.Duration.days(14),
      encryption: sqs.QueueEncryption.SQS_MANAGED,
    });

    this.queue = new sqs.Queue(this, 'Queue', {
      queueName: props.queueNamePrefix,
      visibilityTimeout: cdk.Duration.seconds(props.visibilityTimeoutSeconds ?? 60),
      encryption: sqs.QueueEncryption.SQS_MANAGED,
      deadLetterQueue: {
        queue: this.dlq,
        maxReceiveCount: props.maxReceiveCount ?? 3,
      },
    });
  }
}

export class QueueBlock extends Construct {
  public readonly familyInviteQueue: QueueWithDlq;
  public readonly familyAlertQueue: QueueWithDlq;
  public readonly bhojguardClaimQueue: QueueWithDlq;

  constructor(scope: Construct, id: string) {
    super(scope, id);

    this.familyInviteQueue = new QueueWithDlq(this, 'FamilyInviteQueue', {
      queueNamePrefix: 'vastrabhoj-family-invites',
      visibilityTimeoutSeconds: 45,
    });

    this.familyAlertQueue = new QueueWithDlq(this, 'FamilyAlertQueue', {
      queueNamePrefix: 'vastrabhoj-family-alerts',
      visibilityTimeoutSeconds: 45,
    });

    this.bhojguardClaimQueue = new QueueWithDlq(this, 'BhojGuardClaimQueue', {
      queueNamePrefix: 'vastrabhoj-bhojguard-claims',
      visibilityTimeoutSeconds: 60,
    });
  }
}
