import { Keys } from '../../../src/server/domain/keys';
import type { CorridorHazard } from '../../../src/server/domain/types';
import { pushWebSocketEvent } from '../../../src/server/repositories/aws-clients';
import { TableNames } from '../../../src/server/repositories/dynamo-store';
import { getServerContainer } from '../../../src/server/runtime';

export interface WsApiGatewayEvent {
  readonly requestContext: {
    readonly connectionId: string;
    readonly domainName?: string;
    readonly stage?: string;
  };
  readonly queryStringParameters?: Record<string, string | undefined>;
  readonly body?: string;
}

export async function onConnect(event: WsApiGatewayEvent) {
  const container = await getServerContainer();
  const connectionId = event.requestContext.connectionId;
  const corridorId = (event.queryStringParameters?.corridorId || 'GKP-NDLS-NH27').toUpperCase();
  const userSub = event.queryStringParameters?.userSub || 'anonymous';
  const expiresAt = Math.floor(Date.now() / 1000) + 86400;

  await container.store.put(TableNames.wsConnections, {
    PK: Keys.wsConnectionPk(connectionId),
    SK: 'META',
    GSI1_PK: Keys.wsCorridorGsiPk(corridorId),
    GSI1_SK: connectionId,
    GSI2_PK: Keys.wsUserGsiPk(userSub),
    GSI2_SK: connectionId,
    connectionId,
    corridorId,
    userSub,
    expiresAt,
  });

  return { statusCode: 200, body: 'Connected' };
}

export async function onDisconnect(event: WsApiGatewayEvent) {
  const container = await getServerContainer();
  await container.store.delete(TableNames.wsConnections, {
    PK: Keys.wsConnectionPk(event.requestContext.connectionId),
    SK: 'META',
  });
  return { statusCode: 200, body: 'Disconnected' };
}

export async function onDefault(event: WsApiGatewayEvent) {
  const container = await getServerContainer();
  const payload = JSON.parse(event.body || '{}') as {
    action?: string;
    corridorId?: string;
    hazardType?: CorridorHazard['hazardType'];
    description?: string;
    visibilityMeters?: number;
    userSub?: string;
  };

  if (payload.action === 'reportHazard' && payload.corridorId) {
    const nowMs = Date.now();
    const hazard: CorridorHazard = {
      hazardId: `HAZ-${nowMs}`,
      corridorId: payload.corridorId.toUpperCase(),
      hazardType: payload.hazardType || 'DENSE_FOG_BLACKSPOT',
      severity: (payload.visibilityMeters ?? 100) < 50 ? 'CRITICAL' : 'HIGH',
      description: payload.description || 'Traveler reported dense fog hazard.',
      penaltyMin: 20,
      visibilityMeters: payload.visibilityMeters,
      reportedByUserSub: payload.userSub || 'anonymous',
      reportedAtMs: nowMs,
      expiresAt: Math.floor(nowMs / 1000) + 10800,
    };
    await container.fogRepo.reportHazard(hazard, hazard.hazardId);

    const conns = await container.store.query({
      tableName: TableNames.wsConnections,
      indexName: 'GSI1',
      pkValue: Keys.wsCorridorGsiPk(hazard.corridorId),
    });
    const endpoint =
      event.requestContext.domainName && event.requestContext.stage
        ? `https://${event.requestContext.domainName}/${event.requestContext.stage}`
        : '';

    if (endpoint) {
      await Promise.allSettled(
        conns.map((c) =>
          pushWebSocketEvent(endpoint, String(c.connectionId), {
            type: 'CORRIDOR_HAZARD_ALERT',
            hazard,
          }),
        ),
      );
    }
    return { statusCode: 200, body: JSON.stringify({ broadcastCount: conns.length, hazard }) };
  }

  return { statusCode: 200, body: 'Ack' };
}
