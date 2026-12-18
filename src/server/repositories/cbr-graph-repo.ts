import { Keys } from '../domain/keys';
import type { FabricType } from '../domain/types';
import type { DegradationCaseRecord } from '../engines/cbr-degradation';
import type { GraphEdge, GraphNode, GraphNodeType } from '../engines/graph-rag';
import { TableNames, type IDynamoStore } from './dynamo-store';

export class CbrAndGraphRepository {
  constructor(private readonly store: IDynamoStore) {}

  async listCasesByFabric(fabricType: FabricType): Promise<DegradationCaseRecord[]> {
    const items = await this.store.query({
      tableName: TableNames.degradationCases,
      pkValue: Keys.cbrFabricPk(fabricType),
      scanIndexForward: false,
      limit: 50,
    });
    return items.map((r) => ({
      caseId: String(r.caseId),
      fabricType: r.fabricType as FabricType,
      monthsUsed: Number(r.monthsUsed),
      tripCount: Number(r.tripCount),
      climateSeverity: Number(r.climateSeverity),
      s3ProofInspectionScore: Number(r.s3ProofInspectionScore),
      observedDegradationRatio: Number(r.observedDegradationRatio),
      proofPhotoKey: r.proofPhotoKey ? String(r.proofPhotoKey) : undefined,
      createdAtMs: Number(r.createdAtMs),
    }));
  }

  async retainCase(record: DegradationCaseRecord, idempotencyKey: string): Promise<void> {
    const lockExpiresAt = Math.floor(Date.now() / 1000) + 86400;
    await this.store.transactWrite([
      {
        kind: 'Put',
        tableName: TableNames.idempotencyLocks,
        item: {
          PK: Keys.idempotencyPk('RETAIN_CBR_CASE', idempotencyKey),
          SK: 'LOCK',
          expiresAt: lockExpiresAt,
        },
        condition: { mustNotExist: true, scopeForError: 'retainCbrCaseIdempotency' },
      },
      {
        kind: 'Put',
        tableName: TableNames.degradationCases,
        item: {
          PK: Keys.cbrFabricPk(record.fabricType),
          SK: Keys.cbrCaseSk(record.s3ProofInspectionScore, record.caseId),
          ...record,
        },
      },
    ]);
  }

  async upsertNode(node: GraphNode): Promise<void> {
    await this.store.put(TableNames.knowledgeGraph, {
      PK: node.nodeKey,
      SK: Keys.graphMetaSk(),
      GSI1_PK: Keys.graphTypeGsiPk(node.type),
      GSI1_SK: node.id,
      ...node,
    });
  }

  async upsertEdge(edge: GraphEdge): Promise<void> {
    await this.store.put(TableNames.knowledgeGraph, {
      PK: edge.sourceNodeKey,
      SK: edge.edgeKey,
      ...edge,
    });
  }

  /**
   * Loads a bounded 3-hop neighborhood from DynamoDB adjacency lists without a table Scan.
   */
  async loadAdjacencyNeighborhood(
    seedNodeKeys: readonly string[],
    maxHops = 3,
  ): Promise<{
    readonly nodesByKey: Map<string, GraphNode>;
    readonly edgesBySourceKey: Map<string, GraphEdge[]>;
  }> {
    const nodesByKey = new Map<string, GraphNode>();
    const edgesBySourceKey = new Map<string, GraphEdge[]>();

    let frontier = Array.from(new Set(seedNodeKeys));
    const queried = new Set<string>();

    for (let hop = 0; hop < maxHops && frontier.length > 0; hop += 1) {
      const nextFrontier: string[] = [];
      const toQuery = frontier.filter((k) => !queried.has(k));
      for (const k of toQuery) {
        queried.add(k);
      }

      const batches = await Promise.all(
        toQuery.map((nodeKey) =>
          this.store.query({
            tableName: TableNames.knowledgeGraph,
            pkValue: nodeKey,
          }),
        ),
      );

      for (let i = 0; i < toQuery.length; i += 1) {
        const rows = batches[i] ?? [];
        const edges: GraphEdge[] = [];
        for (const row of rows) {
          const sk = String(row.SK);
          if (sk === 'META') {
            const node: GraphNode = {
              nodeKey: String(row.nodeKey),
              type: row.type as GraphNodeType,
              id: String(row.id),
              label: String(row.label),
              attributes: (row.attributes as Record<string, string | number | boolean>) ?? {},
            };
            nodesByKey.set(node.nodeKey, node);
          } else if (sk.startsWith('EDGE#')) {
            const edge: GraphEdge = {
              sourceNodeKey: String(row.sourceNodeKey),
              edgeKey: String(row.edgeKey),
              relation: row.relation as GraphEdge['relation'],
              targetNodeKey: String(row.targetNodeKey),
              targetType: row.targetType as GraphNodeType,
              targetId: String(row.targetId),
              weight: Number(row.weight),
              reason: String(row.reason),
            };
            edges.push(edge);
            if (!queried.has(edge.targetNodeKey)) {
              nextFrontier.push(edge.targetNodeKey);
            }
          }
        }
        const sourceKey = toQuery[i];
        if (sourceKey) {
          edgesBySourceKey.set(sourceKey, edges);
        }
      }

      frontier = Array.from(new Set(nextFrontier));
    }

    return { nodesByKey, edgesBySourceKey };
  }
}
