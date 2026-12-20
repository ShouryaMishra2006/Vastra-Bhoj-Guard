import * as fs from 'node:fs';
import * as path from 'node:path';
import * as cdk from 'aws-cdk-lib';
import * as apigwv2 from 'aws-cdk-lib/aws-apigatewayv2';
import * as iam from 'aws-cdk-lib/aws-iam';
import * as lambda from 'aws-cdk-lib/aws-lambda';
import * as lambdaEvents from 'aws-cdk-lib/aws-lambda-event-sources';
import * as sfn from 'aws-cdk-lib/aws-stepfunctions';
import * as tasks from 'aws-cdk-lib/aws-stepfunctions-tasks';
import * as verifiedpermissions from 'aws-cdk-lib/aws-verifiedpermissions';
import { Construct } from 'constructs';
import { ApiBlock } from '../constructs/api-block';
import { AuthBlock } from '../constructs/auth-block';
import { DatabaseBlock } from '../constructs/database-block';
import { QueueBlock } from '../constructs/queue-block';
import { StorageBlock } from '../constructs/storage-block';
import { WebSocketBlock } from '../constructs/websocket-block';
import {
  grantScopedBedrockInvoke,
  grantScopedBucketPrefixAccess,
  grantScopedTableAccess,
  grantWebSocketManageConnections,
} from '../iam/policies';

export interface VastraBhojGuardStackProps extends cdk.StackProps {
  readonly domainPrefix: string;
  readonly allowedOrigins: readonly string[];
  readonly callbackUrls: readonly string[];
  readonly logoutUrls: readonly string[];
  readonly googleClientId?: string;
  readonly googleClientSecret?: string;
  readonly bedrockModelId?: string;
  /**
   * Deploy Amazon Verified Permissions policy store + Cedar policies.
   * Set ENABLE_AVP=false to fall back to the exact in-Lambda Cedar evaluator
   * in AWS accounts where Verified Permissions is not yet subscribed.
   */
  readonly enableVerifiedPermissions?: boolean;
}

/**
 * Splits policies/bhojguard.cedar into named static Cedar statements for AVP.
 */
function loadCedarPolicies(cedarFilePath: string): Array<{ id: string; statement: string }> {
  const raw = fs.readFileSync(cedarFilePath, 'utf-8');
  const blocks = raw.split(/(?=@id\(")/g).map((b) => b.trim()).filter((b) => b.startsWith('@id("'));
  return blocks.map((block) => {
    const match = block.match(/^@id\("([^"]+)"\)\s*([\s\S]+)$/);
    if (!match) {
      throw new Error(`Invalid Cedar policy block in ${cedarFilePath}`);
    }
    return { id: match[1]!, statement: match[2]!.trim() };
  });
}

/**
 * Single unified AWS CDK stack for Vastra-Bhoj-Guard.
 * - Zero reservedConcurrentExecutions on any Lambda function
 * - Strictly private S3 buckets (presigned URLs only)
 * - BhojGuard Python Lambdas + Step Functions waitForTaskToken + AVP Cedar policies
 * - Preserved Cognito Auth, DynamoDB tables, CBR, GraphRAG, and Fog WebSocket API
 */
export class VastraBhojGuardStack extends cdk.Stack {
  public readonly auth: AuthBlock;
  public readonly db: DatabaseBlock;
  public readonly storage: StorageBlock;
  public readonly queues: QueueBlock;
  public readonly api: ApiBlock;
  public readonly webSocket: WebSocketBlock;
  public readonly bhojGuardStateMachine: sfn.StateMachine;
  public readonly ssrComputeRole: iam.Role;
  public readonly policyStore?: verifiedpermissions.CfnPolicyStore;

  constructor(scope: Construct, id: string, props: VastraBhojGuardStackProps) {
    super(scope, id, props);

    // 1. Core Data, Auth, Storage (strictly private), and Queues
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

    const bedrockModelId = props.bedrockModelId ?? 'apac.amazon.nova-lite-v1:0';

    // 1b. Amplify Hosting SSR Compute role. Officially supported role that gives
    // the managed Next.js server runtime least-privilege access to DynamoDB tables,
    // S3 presign, SQS family queues, and Bedrock (no wildcard actions or tables).
    this.ssrComputeRole = new iam.Role(this, 'AmplifySsrComputeRole', {
      assumedBy: new iam.CompositePrincipal(
        new iam.ServicePrincipal('amplify.amazonaws.com'),
        new iam.ServicePrincipal('amplifygen3.amazonaws.com'),
      ),
      description:
        'Amplify Hosting SSR Compute role for Vastra-Bhoj-Guard: least-privilege DynamoDB, S3 presign, SQS, and Bedrock',
    });

    const ssrDynamoTables = [
      this.db.userFamilyMembershipTable,
      this.db.familyMembersTable,
      this.db.generalCatalogTable,
      this.db.citySpecificCatalogTable,
      this.db.destinationReviewsTable,
      this.db.keywordSearchIndexTable,
      this.db.gearInventoryUnitsTable,
      this.db.degradationCasesTable,
      this.db.knowledgeGraphTable,
      this.db.activeZoneOrdersTable,
      this.db.corridorHazardsTable,
      this.db.webSocketConnectionsTable,
      this.db.idempotencyLocksTable,
      this.db.foodBatchesTable,
    ];
    for (const table of ssrDynamoTables) {
      grantScopedTableAccess(table, this.ssrComputeRole, [
        'dynamodb:GetItem',
        'dynamodb:PutItem',
        'dynamodb:UpdateItem',
        'dynamodb:DeleteItem',
        'dynamodb:Query',
        'dynamodb:TransactWriteItems',
      ]);
    }
    grantScopedBucketPrefixAccess(this.storage.proofPhotosBucket, this.ssrComputeRole, 'proof-photos/', [
      's3:PutObject',
    ]);
    this.queues.familyAlertQueue.queue.grantSendMessages(this.ssrComputeRole);
    this.queues.familyInviteQueue.queue.grantSendMessages(this.ssrComputeRole);
    grantScopedBedrockInvoke(this.ssrComputeRole, this.region, [bedrockModelId], this.account);

    // 2. Amazon Verified Permissions Policy Store + 4 BhojGuard Cedar Forbid Policies
    const enableAvp = props.enableVerifiedPermissions ?? true;
    if (enableAvp) {
      this.policyStore = new verifiedpermissions.CfnPolicyStore(this, 'BhojGuardPolicyStore', {
        validationSettings: { mode: 'OFF' },
        description: 'Vastra-Bhoj-Guard food-safety authorization guardrails (Cedar)',
      });

      const cedarPath = path.resolve(process.cwd(), 'policies', 'bhojguard.cedar');
      const cedarPolicies = loadCedarPolicies(cedarPath);
      for (const pol of cedarPolicies) {
        const logicalId = `CedarPolicy${pol.id
          .split(/[^a-zA-Z0-9]+/)
          .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
          .join('')}`;
        new verifiedpermissions.CfnPolicy(this, logicalId, {
          policyStoreId: this.policyStore.attrPolicyStoreId,
          definition: {
            static: {
              description: `BhojGuard Cedar policy: ${pol.id}`,
              statement: pol.statement,
            },
          },
        });
      }
    }

    // 3. BhojGuard Python 3.12 Lambdas (no reservedConcurrentExecutions)
    const pythonAssetPath = path.resolve(process.cwd(), 'services');
    const pythonCode = lambda.Code.fromAsset(pythonAssetPath);

    const bhojguardEnv: Record<string, string> = {
      FOGSHIELD_USE_AWS: 'true',
      TABLE_FOOD_BATCHES: this.db.foodBatchesTable.tableName,
      PROOF_PHOTOS_BUCKET: this.storage.proofPhotosBucket.bucketName,
      BEDROCK_MODEL_ID: bedrockModelId,
      BHOJGUARD_CLAIM_QUEUE_URL: this.queues.bhojguardClaimQueue.queue.queueUrl,
      ...(this.policyStore
        ? { VERIFIED_PERMISSIONS_POLICY_STORE_ID: this.policyStore.attrPolicyStoreId }
        : { CEDAR_EVALUATOR_MODE: 'IN_LAMBDA_PARITY' }),
    };

    const bhojguardTimeoutFn = new lambda.Function(this, 'BhojGuardTimeoutFn', {
      runtime: lambda.Runtime.PYTHON_3_12,
      handler: 'bhojguard.lambda_handler.timeout_handler',
      code: pythonCode,
      timeout: cdk.Duration.seconds(15),
      memorySize: 256,
      environment: bhojguardEnv,
    });
    grantScopedTableAccess(this.db.foodBatchesTable, bhojguardTimeoutFn, ['dynamodb:UpdateItem']);

    // 4. AWS Step Functions: waitForTaskToken with dynamic remainingSafeSeconds timeout -> COMPOST_BIOGAS
    const routeToCompostTask = new tasks.LambdaInvoke(this, 'RouteToCompostBiogas', {
      lambdaFunction: bhojguardTimeoutFn,
      outputPath: '$.Payload',
    });

    const waitForNgoClaim = new tasks.SqsSendMessage(this, 'WaitForNgoClaim', {
      queue: this.queues.bhojguardClaimQueue.queue,
      integrationPattern: sfn.IntegrationPattern.WAIT_FOR_TASK_TOKEN,
      taskTimeout: sfn.Timeout.at('$.remainingSafeSeconds'),
      messageBody: sfn.TaskInput.fromObject({
        batchId: sfn.JsonPath.stringAt('$.batchId'),
        foodClass: sfn.JsonPath.stringAt('$.foodClass'),
        remainingSafeMinutes: sfn.JsonPath.numberAt('$.remainingSafeMinutes'),
        taskToken: sfn.JsonPath.taskToken,
      }),
    });

    waitForNgoClaim.addCatch(routeToCompostTask, {
      errors: ['States.Timeout'],
      resultPath: '$.timeoutError',
    });

    const claimSucceeded = new sfn.Succeed(this, 'NgoClaimCompleted');

    this.bhojGuardStateMachine = new sfn.StateMachine(this, 'BhojGuardSafetyWindowStateMachine', {
      definitionBody: sfn.DefinitionBody.fromChainable(waitForNgoClaim.next(claimSucceeded)),
      timeout: cdk.Duration.hours(12),
    });

    const bhojguardEvaluateFn = new lambda.Function(this, 'BhojGuardEvaluateFn', {
      runtime: lambda.Runtime.PYTHON_3_12,
      handler: 'bhojguard.lambda_handler.evaluate_handler',
      code: pythonCode,
      timeout: cdk.Duration.seconds(20),
      memorySize: 256,
      environment: {
        ...bhojguardEnv,
        BHOJGUARD_STATE_MACHINE_ARN: this.bhojGuardStateMachine.stateMachineArn,
      },
    });
    grantScopedTableAccess(this.db.foodBatchesTable, bhojguardEvaluateFn, ['dynamodb:PutItem', 'dynamodb:GetItem']);
    grantScopedBedrockInvoke(bhojguardEvaluateFn, this.region, [bedrockModelId], this.account);
    grantScopedBucketPrefixAccess(this.storage.proofPhotosBucket, bhojguardEvaluateFn, 'polly-cache/', [
      's3:PutObject',
      's3:GetObject',
      's3:HeadObject',
    ]);
    bhojguardEvaluateFn.addToRolePolicy(
      new iam.PolicyStatement({
        effect: iam.Effect.ALLOW,
        actions: ['polly:SynthesizeSpeech'],
        resources: ['*'],
      }),
    );
    this.bhojGuardStateMachine.grantStartExecution(bhojguardEvaluateFn);

    // SQS consumer that persists Step Functions waitForTaskToken onto FoodBatchesTable
    const bhojguardTokenRecorderFn = new lambda.Function(this, 'BhojGuardTokenRecorderFn', {
      runtime: lambda.Runtime.PYTHON_3_12,
      handler: 'bhojguard.lambda_handler.token_recorder_handler',
      code: pythonCode,
      timeout: cdk.Duration.seconds(15),
      memorySize: 256,
      environment: bhojguardEnv,
    });
    bhojguardTokenRecorderFn.addEventSource(
      new lambdaEvents.SqsEventSource(this.queues.bhojguardClaimQueue.queue, { batchSize: 5 }),
    );
    grantScopedTableAccess(this.db.foodBatchesTable, bhojguardTokenRecorderFn, ['dynamodb:UpdateItem']);

    const bhojguardClaimFn = new lambda.Function(this, 'BhojGuardClaimFn', {
      runtime: lambda.Runtime.PYTHON_3_12,
      handler: 'bhojguard.lambda_handler.claim_handler',
      code: pythonCode,
      timeout: cdk.Duration.seconds(15),
      memorySize: 256,
      environment: {
        ...bhojguardEnv,
        BHOJGUARD_STATE_MACHINE_ARN: this.bhojGuardStateMachine.stateMachineArn,
      },
    });
    grantScopedTableAccess(this.db.foodBatchesTable, bhojguardClaimFn, ['dynamodb:GetItem', 'dynamodb:UpdateItem']);
    if (this.policyStore) {
      bhojguardClaimFn.addToRolePolicy(
        new iam.PolicyStatement({
          effect: iam.Effect.ALLOW,
          actions: ['verifiedpermissions:IsAuthorized'],
          resources: [this.policyStore.attrArn],
        }),
      );
    }
    this.bhojGuardStateMachine.grantTaskResponse(bhojguardClaimFn);

    const bhojguardStatusFn = new lambda.Function(this, 'BhojGuardStatusFn', {
      runtime: lambda.Runtime.PYTHON_3_12,
      handler: 'bhojguard.lambda_handler.get_batch_handler',
      code: pythonCode,
      timeout: cdk.Duration.seconds(10),
      memorySize: 256,
      environment: bhojguardEnv,
    });
    grantScopedTableAccess(this.db.foodBatchesTable, bhojguardStatusFn, ['dynamodb:GetItem']);

    // 5. Node.js Intelligence & Realtime Lambdas (CBR, GraphRAG, Fog WebSocket, Family Invites)
    const compiledDist = path.resolve(process.cwd(), 'dist');
    const nodeCodeAssetPath = fs.existsSync(compiledDist)
      ? compiledDist
      : path.resolve(process.cwd(), 'cdk-blocks/lambdas');
    const nodeCode = lambda.Code.fromAsset(nodeCodeAssetPath);

    const commonNodeEnv = {
      FOGSHIELD_USE_AWS: 'true',
      PROOF_PHOTOS_BUCKET: this.storage.proofPhotosBucket.bucketName,
      BEDROCK_MODEL_ID: bedrockModelId,
      TABLE_DEGRADATION_CASES: this.db.degradationCasesTable.tableName,
      TABLE_KNOWLEDGE_GRAPH: this.db.knowledgeGraphTable.tableName,
      TABLE_GENERAL_CATALOG: this.db.generalCatalogTable.tableName,
      TABLE_CITY_SPECIFIC_CATALOG: this.db.citySpecificCatalogTable.tableName,
      TABLE_GEAR_INVENTORY_UNITS: this.db.gearInventoryUnitsTable.tableName,
      TABLE_CORRIDOR_HAZARDS: this.db.corridorHazardsTable.tableName,
      TABLE_IDEMPOTENCY_LOCKS: this.db.idempotencyLocksTable.tableName,
      TABLE_FOOD_BATCHES: this.db.foodBatchesTable.tableName,
    };

    const cbrFn = new lambda.Function(this, 'CbrValuationFn', {
      runtime: lambda.Runtime.NODEJS_20_X,
      handler: 'cdk-blocks/lambdas/cbr/handler.handler',
      code: nodeCode,
      timeout: cdk.Duration.seconds(15),
      memorySize: 256,
      environment: commonNodeEnv,
    });
    grantScopedTableAccess(this.db.degradationCasesTable, cbrFn, ['dynamodb:Query', 'dynamodb:PutItem']);
    grantScopedTableAccess(this.db.idempotencyLocksTable, cbrFn, ['dynamodb:PutItem']);
    grantScopedBucketPrefixAccess(this.storage.proofPhotosBucket, cbrFn, 'proof-photos/', [
      's3:PutObject',
      's3:GetObject',
    ]);

    const conciergeFn = new lambda.Function(this, 'GraphRagConciergeFn', {
      runtime: lambda.Runtime.NODEJS_20_X,
      handler: 'cdk-blocks/lambdas/concierge/handler.handler',
      code: nodeCode,
      timeout: cdk.Duration.seconds(20),
      memorySize: 512,
      environment: commonNodeEnv,
    });
    grantScopedTableAccess(this.db.knowledgeGraphTable, conciergeFn, ['dynamodb:Query', 'dynamodb:GetItem']);
    grantScopedTableAccess(this.db.generalCatalogTable, conciergeFn, ['dynamodb:Query']);
    grantScopedTableAccess(this.db.citySpecificCatalogTable, conciergeFn, ['dynamodb:Query']);
    grantScopedTableAccess(this.db.gearInventoryUnitsTable, conciergeFn, ['dynamodb:Query']);
    grantScopedBedrockInvoke(conciergeFn, this.region, [bedrockModelId], this.account);

    // 6. Unified HTTP API
    this.api = new ApiBlock(this, 'HttpApi', {
      userPool: this.auth.userPool,
      userPoolClient: this.auth.userPoolClient,
      allowedOrigins: props.allowedOrigins,
    });

    this.api.addRoute('/bhojguard/evaluate', [apigwv2.HttpMethod.POST], bhojguardEvaluateFn, false);
    this.api.addRoute('/bhojguard/claim', [apigwv2.HttpMethod.POST], bhojguardClaimFn, false);
    this.api.addRoute('/bhojguard/batch/{batchId}', [apigwv2.HttpMethod.GET], bhojguardStatusFn, false);
    this.api.addRoute('/cbr/evaluate', [apigwv2.HttpMethod.POST], cbrFn, true);
    this.api.addRoute('/cbr/presign', [apigwv2.HttpMethod.POST], cbrFn, true);
    this.api.addRoute('/concierge/recommend', [apigwv2.HttpMethod.POST], conciergeFn, true);

    // 7. WebSocket Corridor Fog Alerts & Family Invite Worker
    const wsEnv = {
      FOGSHIELD_USE_AWS: 'true',
      TABLE_WS_CONNECTIONS: this.db.webSocketConnectionsTable.tableName,
      TABLE_CORRIDOR_HAZARDS: this.db.corridorHazardsTable.tableName,
      TABLE_IDEMPOTENCY_LOCKS: this.db.idempotencyLocksTable.tableName,
      FAMILY_ALERT_QUEUE_URL: this.queues.familyAlertQueue.queue.queueUrl,
    };

    const connectFn = new lambda.Function(this, 'WsConnectFn', {
      runtime: lambda.Runtime.NODEJS_20_X,
      handler: 'cdk-blocks/lambdas/ws/handler.onConnect',
      code: nodeCode,
      environment: wsEnv,
    });

    const disconnectFn = new lambda.Function(this, 'WsDisconnectFn', {
      runtime: lambda.Runtime.NODEJS_20_X,
      handler: 'cdk-blocks/lambdas/ws/handler.onDisconnect',
      code: nodeCode,
      environment: wsEnv,
    });

    const defaultFn = new lambda.Function(this, 'WsDefaultFn', {
      runtime: lambda.Runtime.NODEJS_20_X,
      handler: 'cdk-blocks/lambdas/ws/handler.onDefault',
      code: nodeCode,
      environment: wsEnv,
    });

    grantScopedTableAccess(this.db.webSocketConnectionsTable, connectFn, ['dynamodb:PutItem']);
    grantScopedTableAccess(this.db.webSocketConnectionsTable, disconnectFn, ['dynamodb:DeleteItem']);
    grantScopedTableAccess(this.db.webSocketConnectionsTable, defaultFn, ['dynamodb:Query']);
    grantScopedTableAccess(this.db.corridorHazardsTable, defaultFn, ['dynamodb:PutItem', 'dynamodb:Query']);
    grantScopedTableAccess(this.db.idempotencyLocksTable, defaultFn, ['dynamodb:PutItem']);
    this.queues.familyAlertQueue.queue.grantSendMessages(defaultFn);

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
      code: nodeCode,
      environment: {
        TABLE_FAMILY_MEMBERS: this.db.familyMembersTable.tableName,
      },
    });
    inviteWorkerFn.addEventSource(
      new lambdaEvents.SqsEventSource(this.queues.familyInviteQueue.queue, { batchSize: 10 }),
    );
    grantScopedTableAccess(this.db.familyMembersTable, inviteWorkerFn, ['dynamodb:Query']);

    // 8. Stack Outputs
    new cdk.CfnOutput(this, 'UserPoolId', { value: this.auth.userPool.userPoolId });
    new cdk.CfnOutput(this, 'UserPoolClientId', { value: this.auth.userPoolClient.userPoolClientId });
    new cdk.CfnOutput(this, 'ProofPhotosBucketName', { value: this.storage.proofPhotosBucket.bucketName });
    new cdk.CfnOutput(this, 'FoodBatchesTableName', { value: this.db.foodBatchesTable.tableName });
    new cdk.CfnOutput(this, 'BhojGuardPolicyStoreId', {
      value: this.policyStore ? this.policyStore.attrPolicyStoreId : 'IN_LAMBDA_CEDAR_PARITY',
    });
    new cdk.CfnOutput(this, 'BhojGuardStateMachineArn', { value: this.bhojGuardStateMachine.stateMachineArn });
    new cdk.CfnOutput(this, 'HttpApiUrl', { value: this.api.httpApi.apiEndpoint });
    new cdk.CfnOutput(this, 'FogModeWebSocketUrl', { value: this.webSocket.stage.url });
    new cdk.CfnOutput(this, 'AmplifySsrComputeRoleArn', { value: this.ssrComputeRole.roleArn });
  }
}
