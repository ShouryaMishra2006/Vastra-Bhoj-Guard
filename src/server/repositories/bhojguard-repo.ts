import { OptimisticConcurrencyError } from '../domain/errors';
import { Keys } from '../domain/keys';
import type { FoodAssessmentResult, FoodClass, FoodVerdict } from '../engines/bhojguard';
import { TableNames, type IDynamoStore } from './dynamo-store';

export type FoodBatchStatus = 'OPEN' | 'CLAIMED' | 'COMPOST_BIOGAS' | 'CONTROLLED_REHEAT';

export interface FoodBatchRecord {
  readonly batchId: string;
  readonly eventTitle: string;
  readonly cityId: string;
  readonly foodClass: FoodClass;
  readonly servingsCount: number;
  readonly status: FoodBatchStatus;
  readonly verdict: FoodVerdict;
  readonly remainingSafeMinutes: number;
  readonly claimedByOrgId?: string;
  readonly claimedByOrgName?: string;
  readonly workflowState:
    | 'WAITING_FOR_NGO_CLAIM'
    | 'NGO_CLAIM_COMPLETED'
    | 'TIMED_OUT_TO_COMPOST'
    | 'DIRECT_COMPOST';
  readonly assessment: FoodAssessmentResult;
  readonly version: number;
  readonly updatedAtMs: number;
}

export class BhojGuardRepository {
  constructor(private readonly store: IDynamoStore) {}

  async saveBatch(batch: FoodBatchRecord): Promise<FoodBatchRecord> {
    await this.store.put(TableNames.foodBatches, {
      PK: Keys.foodBatchPk(batch.batchId),
      SK: Keys.foodBatchMetaSk(),
      GSI1_PK: Keys.foodBatchStatusGsiPk(batch.status),
      GSI1_SK: Keys.foodBatchStatusGsiSk(batch.updatedAtMs, batch.batchId),
      ...batch,
    });
    return batch;
  }

  async getBatch(batchId: string): Promise<FoodBatchRecord | null> {
    const item = await this.store.get(TableNames.foodBatches, {
      PK: Keys.foodBatchPk(batchId),
      SK: Keys.foodBatchMetaSk(),
    });
    if (!item) return null;
    return item as unknown as FoodBatchRecord;
  }

  async listBatchesByStatus(status: FoodBatchStatus, limit = 15): Promise<FoodBatchRecord[]> {
    const rows = await this.store.query({
      tableName: TableNames.foodBatches,
      indexName: 'GSI1',
      pkName: 'GSI1_PK',
      pkValue: Keys.foodBatchStatusGsiPk(status),
      scanIndexForward: false,
      limit,
    });
    return rows as unknown as FoodBatchRecord[];
  }

  async listRecentBatches(): Promise<FoodBatchRecord[]> {
    const [open, claimed, compost] = await Promise.all([
      this.listBatchesByStatus('OPEN', 10),
      this.listBatchesByStatus('CLAIMED', 10),
      this.listBatchesByStatus('COMPOST_BIOGAS', 10),
    ]);
    return [...open, ...claimed, ...compost].sort((a, b) => b.updatedAtMs - a.updatedAtMs);
  }

  /**
   * Conditional Claim: ensures two NGOs can never claim the same batch simultaneously.
   * Uses OCC version guard + status/claimedByOrgId check (mirrors DynamoDB ConditionExpression:
   * attribute_not_exists(claimedByOrgId) AND #status = :open).
   */
  async claimBatchConditionally(params: {
    batchId: string;
    orgId: string;
    orgName: string;
    nowMs?: number;
  }): Promise<FoodBatchRecord> {
    const nowMs = params.nowMs ?? Date.now();
    const existing = await this.getBatch(params.batchId);
    if (!existing) {
      throw new Error(`Batch ${params.batchId} not found.`);
    }
    if (existing.claimedByOrgId || existing.status !== 'OPEN') {
      throw new OptimisticConcurrencyError(`FoodBatch(${params.batchId})`, existing.version ?? 1);
    }

    const nextVersion = (existing.version ?? 1) + 1;
    const updated: FoodBatchRecord = {
      ...existing,
      status: 'CLAIMED',
      claimedByOrgId: params.orgId,
      claimedByOrgName: params.orgName,
      workflowState: 'NGO_CLAIM_COMPLETED',
      version: nextVersion,
      updatedAtMs: nowMs,
    };

    await this.store.transactWrite([
      {
        kind: 'Update',
        tableName: TableNames.foodBatches,
        key: { PK: Keys.foodBatchPk(params.batchId), SK: Keys.foodBatchMetaSk() },
        expectedVersion: existing.version ?? 1,
        entityName: `FoodBatch(${params.batchId})`,
        updates: {
          claimedByOrgId: params.orgId,
          claimedByOrgName: params.orgName,
          status: 'CLAIMED',
          workflowState: 'NGO_CLAIM_COMPLETED',
          GSI1_PK: Keys.foodBatchStatusGsiPk('CLAIMED'),
          GSI1_SK: Keys.foodBatchStatusGsiSk(nowMs, params.batchId),
          version: nextVersion,
          updatedAtMs: nowMs,
        },
      },
    ]);

    return updated;
  }

  /**
   * Mirrors Step Functions Catch(States.Timeout):
   * auto-routes an unclaimed batch to COMPOST_BIOGAS when remainingSafeMinutes hits 0.
   */
  async timeoutBatchToCompost(batchId: string, nowMs = Date.now()): Promise<FoodBatchRecord> {
    const existing = await this.getBatch(batchId);
    if (!existing) {
      throw new Error(`Batch ${batchId} not found.`);
    }
    if (existing.claimedByOrgId) {
      return existing;
    }
    const updated: FoodBatchRecord = {
      ...existing,
      status: 'COMPOST_BIOGAS',
      verdict: 'COMPOST_ONLY',
      remainingSafeMinutes: 0,
      workflowState: 'TIMED_OUT_TO_COMPOST',
      version: (existing.version ?? 1) + 1,
      updatedAtMs: nowMs,
    };
    await this.saveBatch(updated);
    return updated;
  }
}
