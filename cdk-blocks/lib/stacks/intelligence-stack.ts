import * as fs from 'node:fs';
import * as path from 'node:path';
import * as cdk from 'aws-cdk-lib';
import * as apigwv2 from 'aws-cdk-lib/aws-apigatewayv2';
import * as lambda from 'aws-cdk-lib/aws-lambda';
import { Construct } from 'constructs';
import { ApiBlock } from '../constructs/api-block';
import {
  grantScopedBedrockInvoke,
  grantScopedBucketPrefixAccess,
  grantScopedTableAccess,
} from '../iam/policies';
import type { CoreInfraStack } from './core-infra-stack';

export interface IntelligenceStackProps extends cdk.StackProps {
  readonly core: CoreInfraStack;
  readonly allowedOrigins: readonly string[];
  readonly bedrockModelId?: string;
}

export class IntelligenceStack extends cdk.Stack {
  public readonly api: ApiBlock;

  constructor(scope: Construct, id: string, props: IntelligenceStackProps) {
    super(scope, id, props);

    const compiledDist = path.resolve(process.cwd(), 'dist');
    const codeAssetPath = fs.existsSync(compiledDist)
      ? compiledDist
      : path.resolve(process.cwd(), 'cdk-blocks/lambdas');
    const code = lambda.Code.fromAsset(codeAssetPath);

    const bedrockModelId = props.bedrockModelId ?? 'anthropic.claude-3-5-sonnet-20241022-v2:0';

    const commonEnv = {
      FOGSHIELD_USE_AWS: 'true',
      PROOF_PHOTOS_BUCKET: props.core.storage.proofPhotosBucket.bucketName,
      BEDROCK_MODEL_ID: bedrockModelId,
      TABLE_DEGRADATION_CASES: props.core.db.degradationCasesTable.tableName,
      TABLE_KNOWLEDGE_GRAPH: props.core.db.knowledgeGraphTable.tableName,
      TABLE_GENERAL_CATALOG: props.core.db.generalCatalogTable.tableName,
      TABLE_CITY_SPECIFIC_CATALOG: props.core.db.citySpecificCatalogTable.tableName,
      TABLE_GEAR_INVENTORY_UNITS: props.core.db.gearInventoryUnitsTable.tableName,
      TABLE_CORRIDOR_HAZARDS: props.core.db.corridorHazardsTable.tableName,
      TABLE_IDEMPOTENCY_LOCKS: props.core.db.idempotencyLocksTable.tableName,
    };

    const cbrFn = new lambda.Function(this, 'CbrValuationFn', {
      runtime: lambda.Runtime.NODEJS_20_X,
      handler: 'cdk-blocks/lambdas/cbr/handler.handler',
      code,
      timeout: cdk.Duration.seconds(15),
      memorySize: 256,
      environment: commonEnv,
    });
    grantScopedTableAccess(props.core.db.degradationCasesTable, cbrFn, ['dynamodb:Query', 'dynamodb:PutItem']);
    grantScopedTableAccess(props.core.db.idempotencyLocksTable, cbrFn, ['dynamodb:PutItem']);
    grantScopedBucketPrefixAccess(props.core.storage.proofPhotosBucket, cbrFn, 'proof-photos/', [
      's3:PutObject',
      's3:GetObject',
    ]);

    const conciergeFn = new lambda.Function(this, 'GraphRagConciergeFn', {
      runtime: lambda.Runtime.NODEJS_20_X,
      handler: 'cdk-blocks/lambdas/concierge/handler.handler',
      code,
      timeout: cdk.Duration.seconds(20),
      memorySize: 512,
      environment: commonEnv,
    });
    grantScopedTableAccess(props.core.db.knowledgeGraphTable, conciergeFn, ['dynamodb:Query', 'dynamodb:GetItem']);
    grantScopedTableAccess(props.core.db.generalCatalogTable, conciergeFn, ['dynamodb:Query']);
    grantScopedTableAccess(props.core.db.citySpecificCatalogTable, conciergeFn, ['dynamodb:Query']);
    grantScopedTableAccess(props.core.db.gearInventoryUnitsTable, conciergeFn, ['dynamodb:Query']);
    grantScopedBedrockInvoke(conciergeFn, this.region, [bedrockModelId]);

    this.api = new ApiBlock(this, 'HttpApi', {
      userPool: props.core.auth.userPool,
      userPoolClient: props.core.auth.userPoolClient,
      allowedOrigins: props.allowedOrigins,
    });

    this.api.addRoute('/cbr/evaluate', [apigwv2.HttpMethod.POST], cbrFn, true);
    this.api.addRoute('/cbr/presign', [apigwv2.HttpMethod.POST], cbrFn, true);
    this.api.addRoute('/concierge/recommend', [apigwv2.HttpMethod.POST], conciergeFn, true);

    new cdk.CfnOutput(this, 'HttpApiUrl', { value: this.api.httpApi.apiEndpoint });
  }
}
