import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import {
  DeleteCommand,
  DynamoDBDocumentClient,
  GetCommand,
  PutCommand,
  QueryCommand,
  TransactWriteCommand,
  UpdateCommand,
} from '@aws-sdk/lib-dynamodb';
import { IdempotencyConflictError, OptimisticConcurrencyError } from '../domain/errors';
import { resolveAwsRegion, resolveTableName } from '../config/deployed-runtime';

export type DynamoItem = Record<string, unknown>;

export interface QueryInput {
  readonly tableName: string;
  readonly indexName?: string;
  readonly pkName?: string;
  readonly pkValue: string;
  readonly skName?: string;
  readonly skBeginsWith?: string;
  readonly skBetween?: readonly [string, string];
  readonly skGte?: string;
  readonly scanIndexForward?: boolean;
  readonly limit?: number;
}

export interface PutCondition {
  readonly mustNotExist?: boolean;
  readonly expectedVersion?: number;
  readonly scopeForError?: string;
}

export type TransactAction =
  | {
      readonly kind: 'Put';
      readonly tableName: string;
      readonly item: DynamoItem;
      readonly condition?: PutCondition;
    }
  | {
      readonly kind: 'Update';
      readonly tableName: string;
      readonly key: Record<string, string>;
      readonly updates: Record<string, unknown>;
      readonly expectedVersion?: number;
      readonly entityName?: string;
    }
  | {
      readonly kind: 'Delete';
      readonly tableName: string;
      readonly key: Record<string, string>;
      readonly expectedVersion?: number;
      readonly entityName?: string;
    };

export interface IDynamoStore {
  get(tableName: string, key: Record<string, string>): Promise<DynamoItem | undefined>;
  put(tableName: string, item: DynamoItem, condition?: PutCondition): Promise<void>;
  updateWithVersion(
    tableName: string,
    key: Record<string, string>,
    updates: Record<string, unknown>,
    expectedVersion: number,
    entityName: string,
  ): Promise<DynamoItem>;
  delete(tableName: string, key: Record<string, string>): Promise<void>;
  query(input: QueryInput): Promise<DynamoItem[]>;
  transactWrite(actions: readonly TransactAction[]): Promise<void>;
}

/**
 * Production AWS DynamoDB DocumentClient implementation using ConditionExpressions and TransactWriteItems.
 */
export class AwsDynamoStore implements IDynamoStore {
  private readonly doc: DynamoDBDocumentClient;

  constructor(client?: DynamoDBClient) {
    const base = client ?? new DynamoDBClient({ region: resolveAwsRegion() });
    this.doc = DynamoDBDocumentClient.from(base, {
      marshallOptions: { removeUndefinedValues: true },
    });
  }

  async get(tableName: string, key: Record<string, string>): Promise<DynamoItem | undefined> {
    const out = await this.doc.send(new GetCommand({ TableName: tableName, Key: key }));
    return out.Item as DynamoItem | undefined;
  }

  async put(tableName: string, item: DynamoItem, condition?: PutCondition): Promise<void> {
    let ConditionExpression: string | undefined;
    let ExpressionAttributeNames: Record<string, string> | undefined;
    let ExpressionAttributeValues: Record<string, unknown> | undefined;

    if (condition?.mustNotExist) {
      ConditionExpression = 'attribute_not_exists(PK)';
    } else if (condition?.expectedVersion !== undefined) {
      ConditionExpression = '#v = :expectedVersion';
      ExpressionAttributeNames = { '#v': 'version' };
      ExpressionAttributeValues = { ':expectedVersion': condition.expectedVersion };
    }

    try {
      await this.doc.send(
        new PutCommand({
          TableName: tableName,
          Item: item,
          ConditionExpression,
          ExpressionAttributeNames,
          ExpressionAttributeValues,
        }),
      );
    } catch (err: unknown) {
      if ((err as { name?: string })?.name === 'ConditionalCheckFailedException') {
        if (condition?.mustNotExist) {
          throw new IdempotencyConflictError(condition.scopeForError ?? tableName, String(item.PK));
        }
        throw new OptimisticConcurrencyError(
          condition?.scopeForError ?? tableName,
          condition?.expectedVersion ?? -1,
        );
      }
      throw err;
    }
  }

  async updateWithVersion(
    tableName: string,
    key: Record<string, string>,
    updates: Record<string, unknown>,
    expectedVersion: number,
    entityName: string,
  ): Promise<DynamoItem> {
    const names: Record<string, string> = { '#v': 'version' };
    const values: Record<string, unknown> = {
      ':expectedVersion': expectedVersion,
      ':nextVersion': expectedVersion + 1,
    };
    const setClauses = ['#v = :nextVersion'];
    let idx = 0;
    for (const [k, v] of Object.entries(updates)) {
      if (k === 'version' || v === undefined) {
        continue;
      }
      const nameAlias = `#f${idx}`;
      const valAlias = `:v${idx}`;
      names[nameAlias] = k;
      values[valAlias] = v;
      setClauses.push(`${nameAlias} = ${valAlias}`);
      idx += 1;
    }

    try {
      const res = await this.doc.send(
        new UpdateCommand({
          TableName: tableName,
          Key: key,
          UpdateExpression: `SET ${setClauses.join(', ')}`,
          ConditionExpression: '#v = :expectedVersion',
          ExpressionAttributeNames: names,
          ExpressionAttributeValues: values,
          ReturnValues: 'ALL_NEW',
        }),
      );
      return (res.Attributes ?? {}) as DynamoItem;
    } catch (err: unknown) {
      if ((err as { name?: string })?.name === 'ConditionalCheckFailedException') {
        throw new OptimisticConcurrencyError(entityName, expectedVersion);
      }
      throw err;
    }
  }

  async delete(tableName: string, key: Record<string, string>): Promise<void> {
    await this.doc.send(new DeleteCommand({ TableName: tableName, Key: key }));
  }

  async query(input: QueryInput): Promise<DynamoItem[]> {
    const pkAttr =
      input.pkName ??
      (input.indexName === 'GSI1' ? 'GSI1_PK' : input.indexName === 'GSI2' ? 'GSI2_PK' : 'PK');
    const skAttr =
      input.skName ??
      (input.indexName === 'GSI1' ? 'GSI1_SK' : input.indexName === 'GSI2' ? 'GSI2_SK' : 'SK');

    const names: Record<string, string> = { '#pk': pkAttr };
    const values: Record<string, unknown> = { ':pk': input.pkValue };
    let keyExpr = '#pk = :pk';

    if (input.skBeginsWith !== undefined) {
      names['#sk'] = skAttr;
      values[':prefix'] = input.skBeginsWith;
      keyExpr += ' AND begins_with(#sk, :prefix)';
    } else if (input.skBetween !== undefined) {
      names['#sk'] = skAttr;
      values[':low'] = input.skBetween[0];
      values[':high'] = input.skBetween[1];
      keyExpr += ' AND #sk BETWEEN :low AND :high';
    } else if (input.skGte !== undefined) {
      names['#sk'] = skAttr;
      values[':low'] = input.skGte;
      keyExpr += ' AND #sk >= :low';
    }

    const out = await this.doc.send(
      new QueryCommand({
        TableName: input.tableName,
        IndexName: input.indexName,
        KeyConditionExpression: keyExpr,
        ExpressionAttributeNames: names,
        ExpressionAttributeValues: values,
        ScanIndexForward: input.scanIndexForward ?? true,
        Limit: input.limit,
      }),
    );

    return (out.Items ?? []) as DynamoItem[];
  }

  async transactWrite(actions: readonly TransactAction[]): Promise<void> {
    const TransactItems = actions.map((action) => {
      if (action.kind === 'Put') {
        const cond = action.condition;
        return {
          Put: {
            TableName: action.tableName,
            Item: action.item,
            ConditionExpression: cond?.mustNotExist
              ? 'attribute_not_exists(PK)'
              : cond?.expectedVersion !== undefined
                ? '#v = :expectedVersion'
                : undefined,
            ExpressionAttributeNames: cond?.expectedVersion !== undefined ? { '#v': 'version' } : undefined,
            ExpressionAttributeValues:
              cond?.expectedVersion !== undefined
                ? { ':expectedVersion': cond.expectedVersion }
                : undefined,
          },
        };
      }
      if (action.kind === 'Delete') {
        return {
          Delete: {
            TableName: action.tableName,
            Key: action.key,
            ConditionExpression: action.expectedVersion !== undefined ? '#v = :expectedVersion' : undefined,
            ExpressionAttributeNames: action.expectedVersion !== undefined ? { '#v': 'version' } : undefined,
            ExpressionAttributeValues:
              action.expectedVersion !== undefined
                ? { ':expectedVersion': action.expectedVersion }
                : undefined,
          },
        };
      }

      const names: Record<string, string> = {};
      const values: Record<string, unknown> = {};
      const setClauses: string[] = [];
      let idx = 0;
      for (const [k, v] of Object.entries(action.updates)) {
        if (k === 'version' || v === undefined) {
          continue;
        }
        names[`#f${idx}`] = k;
        values[`:v${idx}`] = v;
        setClauses.push(`#f${idx} = :v${idx}`);
        idx += 1;
      }
      if (action.expectedVersion !== undefined) {
        names['#v'] = 'version';
        values[':expectedVersion'] = action.expectedVersion;
        values[':nextVersion'] = action.expectedVersion + 1;
        setClauses.push('#v = :nextVersion');
      }

      return {
        Update: {
          TableName: action.tableName,
          Key: action.key,
          UpdateExpression: `SET ${setClauses.join(', ')}`,
          ConditionExpression: action.expectedVersion !== undefined ? '#v = :expectedVersion' : undefined,
          ExpressionAttributeNames: Object.keys(names).length > 0 ? names : undefined,
          ExpressionAttributeValues: Object.keys(values).length > 0 ? values : undefined,
        },
      };
    });

    try {
      await this.doc.send(new TransactWriteCommand({ TransactItems }));
    } catch (err: unknown) {
      if ((err as { name?: string })?.name === 'TransactionCanceledException') {
        throw new OptimisticConcurrencyError('Transaction', -1);
      }
      throw err;
    }
  }
}

/**
 * In-memory DynamoDB emulator enforcing exact PK/SK ordering, GSIs, OCC version checks,
 * attribute_not_exists idempotency locks, atomic TransactWrite rollback, and TTL expiry.
 */
export class InMemoryDynamoStore implements IDynamoStore {
  private readonly tables = new Map<string, Map<string, DynamoItem>>();

  private getTable(tableName: string): Map<string, DynamoItem> {
    let table = this.tables.get(tableName);
    if (!table) {
      table = new Map<string, DynamoItem>();
      this.tables.set(tableName, table);
    }
    return table;
  }

  private compositeKey(pk: string, sk?: string): string {
    return sk !== undefined ? `${pk}\u0000${sk}` : pk;
  }

  private isExpired(item: DynamoItem): boolean {
    const ttl = item.expiresAt;
    if (typeof ttl !== 'number') {
      return false;
    }
    return Math.floor(Date.now() / 1000) >= ttl;
  }

  private snapshotTables(): Map<string, Map<string, DynamoItem>> {
    const copy = new Map<string, Map<string, DynamoItem>>();
    for (const [tName, tMap] of this.tables.entries()) {
      const cloned = new Map<string, DynamoItem>();
      for (const [k, v] of tMap.entries()) {
        cloned.set(k, structuredClone(v));
      }
      copy.set(tName, cloned);
    }
    return copy;
  }

  private restoreTables(snapshot: Map<string, Map<string, DynamoItem>>): void {
    this.tables.clear();
    for (const [k, v] of snapshot.entries()) {
      this.tables.set(k, v);
    }
  }

  async get(tableName: string, key: Record<string, string>): Promise<DynamoItem | undefined> {
    const table = this.getTable(tableName);
    const k = this.compositeKey(key.PK ?? '', key.SK);
    const found = table.get(k);
    if (!found || this.isExpired(found)) {
      return undefined;
    }
    return structuredClone(found);
  }

  async put(tableName: string, item: DynamoItem, condition?: PutCondition): Promise<void> {
    const table = this.getTable(tableName);
    const k = this.compositeKey(String(item.PK ?? ''), item.SK !== undefined ? String(item.SK) : undefined);
    const existing = table.get(k);
    const activeExisting = existing && !this.isExpired(existing) ? existing : undefined;

    if (condition?.mustNotExist && activeExisting) {
      throw new IdempotencyConflictError(condition.scopeForError ?? tableName, String(item.PK));
    }
    if (condition?.expectedVersion !== undefined) {
      if (!activeExisting || activeExisting.version !== condition.expectedVersion) {
        throw new OptimisticConcurrencyError(
          condition.scopeForError ?? tableName,
          condition.expectedVersion,
        );
      }
    }

    table.set(k, structuredClone(item));
  }

  async updateWithVersion(
    tableName: string,
    key: Record<string, string>,
    updates: Record<string, unknown>,
    expectedVersion: number,
    entityName: string,
  ): Promise<DynamoItem> {
    const table = this.getTable(tableName);
    const k = this.compositeKey(key.PK ?? '', key.SK);
    const existing = table.get(k);
    if (!existing || this.isExpired(existing) || existing.version !== expectedVersion) {
      throw new OptimisticConcurrencyError(entityName, expectedVersion);
    }
    const updated: DynamoItem = {
      ...structuredClone(existing),
      ...structuredClone(updates),
      version: expectedVersion + 1,
    };
    table.set(k, updated);
    return structuredClone(updated);
  }

  async delete(tableName: string, key: Record<string, string>): Promise<void> {
    const table = this.getTable(tableName);
    table.delete(this.compositeKey(key.PK ?? '', key.SK));
  }

  async query(input: QueryInput): Promise<DynamoItem[]> {
    const table = this.getTable(input.tableName);
    const pkAttr =
      input.pkName ??
      (input.indexName === 'GSI1' ? 'GSI1_PK' : input.indexName === 'GSI2' ? 'GSI2_PK' : 'PK');
    const skAttr =
      input.skName ??
      (input.indexName === 'GSI1' ? 'GSI1_SK' : input.indexName === 'GSI2' ? 'GSI2_SK' : 'SK');

    const matches: DynamoItem[] = [];
    for (const item of table.values()) {
      if (this.isExpired(item)) {
        continue;
      }
      if (item[pkAttr] !== input.pkValue) {
        continue;
      }
      const skVal = item[skAttr] !== undefined ? String(item[skAttr]) : '';
      if (input.skBeginsWith !== undefined && !skVal.startsWith(input.skBeginsWith)) {
        continue;
      }
      if (input.skBetween !== undefined && (skVal < input.skBetween[0] || skVal > input.skBetween[1])) {
        continue;
      }
      if (input.skGte !== undefined && skVal < input.skGte) {
        continue;
      }
      matches.push(structuredClone(item));
    }

    const forward = input.scanIndexForward ?? true;
    matches.sort((a, b) => {
      const sa = String(a[skAttr] ?? '');
      const sb = String(b[skAttr] ?? '');
      return forward ? sa.localeCompare(sb) : sb.localeCompare(sa);
    });

    return input.limit !== undefined ? matches.slice(0, input.limit) : matches;
  }

  async transactWrite(actions: readonly TransactAction[]): Promise<void> {
    const snapshot = this.snapshotTables();
    try {
      for (const action of actions) {
        if (action.kind === 'Put') {
          await this.put(action.tableName, action.item, action.condition);
        } else if (action.kind === 'Delete') {
          if (action.expectedVersion !== undefined) {
            const existing = await this.get(action.tableName, action.key);
            if (!existing || existing.version !== action.expectedVersion) {
              throw new OptimisticConcurrencyError(
                action.entityName ?? action.tableName,
                action.expectedVersion,
              );
            }
          }
          await this.delete(action.tableName, action.key);
        } else {
          if (action.expectedVersion !== undefined) {
            await this.updateWithVersion(
              action.tableName,
              action.key,
              action.updates,
              action.expectedVersion,
              action.entityName ?? action.tableName,
            );
          } else {
            const table = this.getTable(action.tableName);
            const k = this.compositeKey(action.key.PK ?? '', action.key.SK);
            const existing = table.get(k);
            if (!existing) {
              throw new OptimisticConcurrencyError(action.entityName ?? action.tableName, -1);
            }
            table.set(k, { ...structuredClone(existing), ...structuredClone(action.updates) });
          }
        }
      }
    } catch (err) {
      this.restoreTables(snapshot);
      throw err;
    }
  }
}

export const TableNames = {
  userFamilyMembership: resolveTableName(
    'TABLE_USER_FAMILY_MEMBERSHIP',
    'userFamilyMembership',
    'UserFamilyMembershipTable',
  ),
  familyMembers: resolveTableName('TABLE_FAMILY_MEMBERS', 'familyMembers', 'FamilyMembersTable'),
  generalCatalog: resolveTableName('TABLE_GENERAL_CATALOG', 'generalCatalog', 'GeneralCatalogTable'),
  citySpecificCatalog: resolveTableName(
    'TABLE_CITY_SPECIFIC_CATALOG',
    'citySpecificCatalog',
    'CitySpecificCatalogTable',
  ),
  destinationReviews: resolveTableName(
    'TABLE_DESTINATION_REVIEWS',
    'destinationReviews',
    'DestinationReviewsTable',
  ),
  keywordSearchIndex: resolveTableName(
    'TABLE_KEYWORD_SEARCH_INDEX',
    'keywordSearchIndex',
    'KeywordSearchIndexTable',
  ),
  gearInventoryUnits: resolveTableName(
    'TABLE_GEAR_INVENTORY_UNITS',
    'gearInventoryUnits',
    'GearInventoryUnitsTable',
  ),
  degradationCases: resolveTableName('TABLE_DEGRADATION_CASES', 'degradationCases', 'DegradationCasesTable'),
  knowledgeGraph: resolveTableName('TABLE_KNOWLEDGE_GRAPH', 'knowledgeGraph', 'KnowledgeGraphTable'),
  activeZoneOrders: resolveTableName('TABLE_ACTIVE_ZONE_ORDERS', 'activeZoneOrders', 'ActiveZoneOrdersTable'),
  corridorHazards: resolveTableName('TABLE_CORRIDOR_HAZARDS', 'corridorHazards', 'CorridorHazardsTable'),
  wsConnections: resolveTableName('TABLE_WS_CONNECTIONS', 'webSocketConnections', 'WebSocketConnectionsTable'),
  idempotencyLocks: resolveTableName('TABLE_IDEMPOTENCY_LOCKS', 'idempotencyLocks', 'IdempotencyLocksTable'),
  foodBatches: resolveTableName('TABLE_FOOD_BATCHES', 'foodBatches', 'FoodBatchesTable'),
} as const;
