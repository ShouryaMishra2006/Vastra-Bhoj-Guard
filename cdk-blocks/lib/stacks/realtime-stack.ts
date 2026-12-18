import * as fs from 'node:fs';
import * as path from 'node:path';
import * as cdk from 'aws-cdk-lib';
import * as lambda from 'aws-cdk-lib/aws-lambda';
import * as lambdaEvents from 'aws-cdk-lib/aws-lambda-event-sources';
import { Construct } from 'constructs';
import { WebSocketBlock } from '../constructs/websocket-block';
import { grantScopedTableAccess, grantWebSocketManageConnections } from '../iam/policies';
import type { CoreInfraStack } from './core-infra-stack';

export interface RealtimeStackProps extends cdk.StackProps {
  readonly core: CoreInfraStack;
}

export class RealtimeStack extends cdk.Stack {
  public readonly webSocket: WebSocketBlock;

  constructor(scope: Construct, id: string, props: RealtimeStackProps) {
    super(scope, id, props);

    const compiledDist = path.resolve(process.cwd(), 'dist');
    const codeAssetPath = fs.existsSync(compiledDist)
      ? compiledDist
      : path.resolve(process.cwd(), 'cdk-blocks/lambdas');
    const code = lambda.Code.fromAsset(codeAssetPath);

    const wsEnv = {
      FOGSHIELD_USE_AWS: 'true',
      TABLE_WS_CONNECTIONS: props.core.db.webSocketConnectionsTable.tableName,
      TABLE_CORRIDOR_HAZARDS: props.core.db.corridorHazardsTable.tableName,
      TABLE_IDEMPOTENCY_LOCKS: props.core.db.idempotencyLocksTable.tableName,
      FAMILY_ALERT_QUEUE_URL: props.core.queues.familyAlertQueue.queue.queueUrl,
    };

    const connectFn = new lambda.Function(this, 'WsConnectFn', {
      runtime: lambda.Runtime.NODEJS_20_X,
      handler: 'cdk-blocks/lambdas/ws/handler.onConnect',
      code,
      environment: wsEnv,
    });

    const disconnectFn = new lambda.Function(this, 'WsDisconnectFn', {
      runtime: lambda.Runtime.NODEJS_20_X,
      handler: 'cdk-blocks/lambdas/ws/handler.onDisconnect',
      code,
      environment: wsEnv,
    });

    const defaultFn = new lambda.Function(this, 'WsDefaultFn', {
      runtime: lambda.Runtime.NODEJS_20_X,
      handler: 'cdk-blocks/lambdas/ws/handler.onDefault',
      code,
      environment: wsEnv,
    });

    grantScopedTableAccess(props.core.db.webSocketConnectionsTable, connectFn, ['dynamodb:PutItem']);
    grantScopedTableAccess(props.core.db.webSocketConnectionsTable, disconnectFn, ['dynamodb:DeleteItem']);
    grantScopedTableAccess(props.core.db.webSocketConnectionsTable, defaultFn, ['dynamodb:Query']);
    grantScopedTableAccess(props.core.db.corridorHazardsTable, defaultFn, ['dynamodb:PutItem', 'dynamodb:Query']);
    grantScopedTableAccess(props.core.db.idempotencyLocksTable, defaultFn, ['dynamodb:PutItem']);
    props.core.queues.familyAlertQueue.queue.grantSendMessages(defaultFn);

    this.webSocket = new WebSocketBlock(this, 'FogModeWs', {
      connectHandler: connectFn,
      disconnectHandler: disconnectFn,
      defaultHandler: defaultFn,
      stageName: 'prod',
    });

    grantWebSocketManageConnections(
      defaultFn,
      this.region,
      this.account,
      this.webSocket.webSocketApi.apiId,
      this.webSocket.stage.stageName,
    );

    const inviteWorkerFn = new lambda.Function(this, 'FamilyInviteWorkerFn', {
      runtime: lambda.Runtime.NODEJS_20_X,
      handler: 'cdk-blocks/lambdas/workers/family-invite-worker.handler',
      code,
      environment: {
        TABLE_FAMILY_MEMBERS: props.core.db.familyMembersTable.tableName,
      },
    });
    inviteWorkerFn.addEventSource(
      new lambdaEvents.SqsEventSource(props.core.queues.familyInviteQueue.queue, { batchSize: 10 }),
    );
    grantScopedTableAccess(props.core.db.familyMembersTable, inviteWorkerFn, ['dynamodb:Query']);

    new cdk.CfnOutput(this, 'FogModeWebSocketUrl', {
      value: this.webSocket.stage.url,
    });
  }
}
