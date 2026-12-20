import deployedLiveEndpoints from '../../../data/deployed_live_endpoints.json';

export type DeployedTableKey =
  | 'userFamilyMembership'
  | 'familyMembers'
  | 'generalCatalog'
  | 'citySpecificCatalog'
  | 'destinationReviews'
  | 'keywordSearchIndex'
  | 'gearInventoryUnits'
  | 'degradationCases'
  | 'knowledgeGraph'
  | 'activeZoneOrders'
  | 'corridorHazards'
  | 'webSocketConnections'
  | 'idempotencyLocks'
  | 'foodBatches';

interface DeployedRuntimeShape {
  readonly region?: string;
  readonly bedrockModelId?: string;
  readonly proofPhotosBucketName?: string;
  readonly fogModeWebSocketUrl?: string;
  readonly tables?: Partial<Record<DeployedTableKey, string>>;
  readonly queues?: {
    readonly bhojguardClaim?: string;
    readonly familyAlert?: string;
    readonly familyInvite?: string;
  };
}

const deployed = deployedLiveEndpoints as unknown as DeployedRuntimeShape;

/**
 * Committed single-stack runtime configuration for the Amplify SSR deployment.
 * Amplify Hosting does not expose app/branch env vars to Next.js server code
 * unless they are written into .env.production during the build, so these
 * deployed resource names also act as deterministic runtime fallbacks.
 */
export const DEPLOYED_RUNTIME = {
  region: deployed.region || 'ap-southeast-1',
  bedrockModelId: deployed.bedrockModelId || 'apac.amazon.nova-lite-v1:0',
  proofPhotosBucket: deployed.proofPhotosBucketName || '',
  fogModeWebSocketUrl: deployed.fogModeWebSocketUrl || '',
  tables: deployed.tables ?? {},
  queues: deployed.queues ?? {},
} as const;

/**
 * When FOGSHIELD_USE_AWS is explicitly set, honour it. When it is absent
 * (Amplify SSR runtime env not injected), default to live AWS in production
 * builds so secondary features use the real DynamoDB/SQS/Bedrock resources.
 */
export function isAwsRuntimeEnabled(): boolean {
  const explicit = process.env.FOGSHIELD_USE_AWS;
  if (explicit === 'true') return true;
  if (explicit === 'false') return false;
  return process.env.NODE_ENV === 'production';
}

export function resolveAwsRegion(): string {
  return process.env.BHOJGUARD_AWS_REGION || process.env.AWS_REGION || DEPLOYED_RUNTIME.region;
}

export function resolveBedrockModelId(): string {
  return process.env.BEDROCK_MODEL_ID || DEPLOYED_RUNTIME.bedrockModelId;
}

export function resolveTableName(
  envName: string,
  deployedKey: DeployedTableKey,
  fallback: string,
): string {
  return process.env[envName] || DEPLOYED_RUNTIME.tables[deployedKey] || fallback;
}

export function resolveQueueUrl(envName: string): string | undefined {
  const fromEnv = process.env[envName];
  if (fromEnv) return fromEnv;
  if (envName === 'BHOJGUARD_CLAIM_QUEUE_URL') return DEPLOYED_RUNTIME.queues.bhojguardClaim;
  if (envName === 'FAMILY_ALERT_QUEUE_URL') return DEPLOYED_RUNTIME.queues.familyAlert;
  if (envName === 'FAMILY_INVITE_QUEUE_URL') return DEPLOYED_RUNTIME.queues.familyInvite;
  return undefined;
}

export function resolveFogWsUrl(): string | null {
  const fromEnv = process.env.NEXT_PUBLIC_FOG_WS_URL || process.env.FOG_MODE_WS_URL;
  if (fromEnv) return fromEnv;
  if (isAwsRuntimeEnabled() && DEPLOYED_RUNTIME.fogModeWebSocketUrl) {
    return DEPLOYED_RUNTIME.fogModeWebSocketUrl;
  }
  return null;
}
