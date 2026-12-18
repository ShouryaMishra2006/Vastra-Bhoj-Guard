import { PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { SendMessageCommand, SQSClient } from '@aws-sdk/client-sqs';
import { BedrockRuntimeClient, InvokeModelCommand } from '@aws-sdk/client-bedrock-runtime';
import { ApiGatewayManagementApiClient, PostToConnectionCommand } from '@aws-sdk/client-apigatewaymanagementapi';
import { fetchLiveCityWeather, type DataSourceBadge } from '../live/open-meteo';
import type { DestinationWeatherContext } from '../engines/graph-rag';

export interface WeatherForecastWithSource extends DestinationWeatherContext {
  readonly dataSource: DataSourceBadge;
  readonly currentTempC: number;
  readonly cityName: string;
}

export interface IWeatherVisibilityProvider {
  getForecast(cityId: string, arrivalDateIso: string): Promise<WeatherForecastWithSource>;
}

export class WinterWeatherVisibilityAdapter implements IWeatherVisibilityProvider {
  async getForecast(cityId: string, arrivalDateIso: string): Promise<WeatherForecastWithSource> {
    const live = await fetchLiveCityWeather(cityId, arrivalDateIso);
    return {
      cityId: live.cityId,
      cityName: live.cityName,
      arrivalDateIso: live.arrivalDateIso,
      currentTempC: live.currentTempC,
      minTempC: live.minTempC,
      maxTempC: live.maxTempC,
      visibilityMeters: live.visibilityMeters,
      climateProfile: live.climateProfile,
      dataSource: live.dataSource,
    };
  }
}

/**
 * Generates S3 PUT presigned URL for garment proof photo upload (or deterministic local dev mock URL).
 */
export async function createProofPhotoUploadUrl(params: {
  readonly userSub: string;
  readonly filename: string;
  readonly contentType: string;
}): Promise<{ readonly uploadUrl: string; readonly objectKey: string; readonly isMocked: boolean }> {
  const safeName = params.filename.replace(/[^a-zA-Z0-9._-]/g, '_');
  const objectKey = `proof-photos/${params.userSub}/${Date.now()}-${safeName}`;
  const bucket = process.env.PROOF_PHOTOS_BUCKET;

  if (!bucket) {
    return {
      uploadUrl: `/api/circular/mock-s3-upload?key=${encodeURIComponent(objectKey)}`,
      objectKey,
      isMocked: true,
    };
  }

  const s3 = new S3Client({ region: process.env.AWS_REGION || 'ap-south-1' });
  const command = new PutObjectCommand({
    Bucket: bucket,
    Key: objectKey,
    ContentType: params.contentType,
  });
  const uploadUrl = await getSignedUrl(s3, command, { expiresIn: 300 });
  return { uploadUrl, objectKey, isMocked: false };
}

/**
 * Publishes async messages to SQS (falls back to in-process dispatch log when queue URL is absent locally).
 */
export async function publishSqsMessage(
  queueUrlEnvVar: string,
  payload: Record<string, unknown>,
): Promise<{ readonly messageId: string; readonly mode: 'AWS_SQS' | 'LOCAL_BUFFER' }> {
  const queueUrl = process.env[queueUrlEnvVar];
  if (!queueUrl) {
    return { messageId: `local-sqs-${Date.now()}`, mode: 'LOCAL_BUFFER' };
  }

  const sqs = new SQSClient({ region: process.env.AWS_REGION || 'ap-south-1' });
  const res = await sqs.send(
    new SendMessageCommand({
      QueueUrl: queueUrl,
      MessageBody: JSON.stringify(payload),
    }),
  );
  return { messageId: res.MessageId ?? `sqs-${Date.now()}`, mode: 'AWS_SQS' };
}

/**
 * Invokes Amazon Bedrock with grounded GraphRAG context, falling back to deterministic
 * local narrative synthesis when Bedrock credentials/endpoint are not configured.
 */
export async function invokeBedrockConcierge(
  groundedPrompt: string,
  fallbackSummary: string,
): Promise<{ readonly narrative: string; readonly provider: 'BEDROCK' | 'GROUNDED_FALLBACK' }> {
  const modelId = process.env.BEDROCK_MODEL_ID;
  if (!modelId || process.env.FOGSHIELD_USE_AWS !== 'true') {
    return { narrative: fallbackSummary, provider: 'GROUNDED_FALLBACK' };
  }

  try {
    const client = new BedrockRuntimeClient({ region: process.env.AWS_REGION || 'ap-south-1' });
    const body = JSON.stringify({
      anthropic_version: 'bedrock-2023-05-31',
      max_tokens: 450,
      temperature: 0.2,
      messages: [{ role: 'user', content: groundedPrompt }],
    });

    const resp = await client.send(
      new InvokeModelCommand({
        modelId,
        contentType: 'application/json',
        accept: 'application/json',
        body: new TextEncoder().encode(body),
      }),
    );

    const decoded = JSON.parse(new TextDecoder().decode(resp.body)) as {
      content?: Array<{ text?: string }>;
    };
    const text = decoded.content?.[0]?.text;
    return {
      narrative: text || fallbackSummary,
      provider: 'BEDROCK',
    };
  } catch {
    return { narrative: fallbackSummary, provider: 'GROUNDED_FALLBACK' };
  }
}

export async function pushWebSocketEvent(
  endpoint: string,
  connectionId: string,
  payload: unknown,
): Promise<boolean> {
  if (!endpoint) {
    return false;
  }
  const client = new ApiGatewayManagementApiClient({ endpoint });
  await client.send(
    new PostToConnectionCommand({
      ConnectionId: connectionId,
      Data: new TextEncoder().encode(JSON.stringify(payload)),
    }),
  );
  return true;
}
