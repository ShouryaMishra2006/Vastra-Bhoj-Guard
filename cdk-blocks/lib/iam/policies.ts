import * as iam from 'aws-cdk-lib/aws-iam';
import * as dynamodb from 'aws-cdk-lib/aws-dynamodb';
import * as s3 from 'aws-cdk-lib/aws-s3';

export type DynamoAction =
  | 'dynamodb:GetItem'
  | 'dynamodb:PutItem'
  | 'dynamodb:UpdateItem'
  | 'dynamodb:DeleteItem'
  | 'dynamodb:Query'
  | 'dynamodb:TransactWriteItems'
  | 'dynamodb:BatchGetItem'
  | 'dynamodb:BatchWriteItem'
  | 'dynamodb:ConditionCheckItem';

/**
 * Grants least-privilege DynamoDB access scoped strictly to the target table and its GSIs.
 * Never grants dynamodb:Scan or wildcard table permissions.
 */
export function grantScopedTableAccess(
  table: dynamodb.ITable,
  grantee: iam.IGrantable,
  actions: readonly DynamoAction[],
  includeIndexes = true,
): void {
  const resources = includeIndexes ? [table.tableArn, `${table.tableArn}/index/*`] : [table.tableArn];
  grantee.grantPrincipal.addToPrincipalPolicy(
    new iam.PolicyStatement({
      effect: iam.Effect.ALLOW,
      actions: [...actions],
      resources,
    }),
  );
}

/**
 * Grants least-privilege S3 object access scoped to a single key prefix (e.g., `proof-photos/`).
 */
export function grantScopedBucketPrefixAccess(
  bucket: s3.IBucket,
  grantee: iam.IGrantable,
  prefix: string,
  actions: readonly ('s3:GetObject' | 's3:PutObject' | 's3:HeadObject')[],
): void {
  const normalizedPrefix = prefix.replace(/^\/+/, '');
  grantee.grantPrincipal.addToPrincipalPolicy(
    new iam.PolicyStatement({
      effect: iam.Effect.ALLOW,
      actions: [...actions],
      resources: [`${bucket.bucketArn}/${normalizedPrefix}*`],
    }),
  );
}

/**
 * Grants least-privilege Amazon Bedrock model invocation scoped to explicit
 * foundation model IDs or cross-region inference profile IDs (e.g. apac.amazon.nova-lite-v1:0).
 */
export function grantScopedBedrockInvoke(
  grantee: iam.IGrantable,
  region: string,
  modelIds: readonly string[],
  account?: string,
): void {
  const resources = new Set<string>();
  for (const id of modelIds) {
    const profileMatch = id.match(/^(?:us|eu|apac)\.(.+)$/);
    if (profileMatch) {
      if (account) {
        resources.add(`arn:aws:bedrock:${region}:${account}:inference-profile/${id}`);
      }
      resources.add(`arn:aws:bedrock:*::foundation-model/${profileMatch[1]}`);
    } else {
      resources.add(`arn:aws:bedrock:${region}::foundation-model/${id}`);
    }
  }
  if (resources.size === 0) {
    return;
  }
  grantee.grantPrincipal.addToPrincipalPolicy(
    new iam.PolicyStatement({
      effect: iam.Effect.ALLOW,
      actions: ['bedrock:InvokeModel'],
      resources: Array.from(resources),
    }),
  );
}

/**
 * Grants execute-api:ManageConnections scoped to a specific WebSocket API stage.
 */
export function grantWebSocketManageConnections(
  grantee: iam.IGrantable,
  region: string,
  account: string,
  apiId: string,
  stageName: string,
): void {
  grantee.grantPrincipal.addToPrincipalPolicy(
    new iam.PolicyStatement({
      effect: iam.Effect.ALLOW,
      actions: ['execute-api:ManageConnections'],
      resources: [
        `arn:aws:execute-api:${region}:${account}:${apiId}/${stageName}/POST/@connections/*`,
      ],
    }),
  );
}
