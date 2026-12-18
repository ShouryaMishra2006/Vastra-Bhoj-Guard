import { Keys } from '../domain/keys';
import type { AgeGroup, CatalogItem, ClimateProfile, DestinationReview } from '../domain/types';
import {
  buildTokenQueryPartitionKeys,
  buildTokenWritePartitionKey,
  tokenizeSearchText,
} from '../engines/keyword-tokenizer';
import { TableNames, type DynamoItem, type IDynamoStore } from './dynamo-store';

function toCatalogItem(raw: DynamoItem): CatalogItem {
  return {
    itemId: String(raw.itemId),
    skuId: String(raw.skuId),
    title: String(raw.title),
    description: String(raw.description),
    category: raw.category as CatalogItem['category'],
    fabricType: raw.fabricType as CatalogItem['fabricType'],
    climateProfile: raw.climateProfile as ClimateProfile,
    ageGroup: raw.ageGroup as AgeGroup,
    cityId: raw.cityId ? String(raw.cityId) : undefined,
    priceInr: Number(raw.priceInr),
    rentalBasePriceInr: Number(raw.rentalBasePriceInr),
    floorPriceCapInr: Number(raw.floorPriceCapInr),
    rating: Number(raw.rating),
    purchaseCount: Number(raw.purchaseCount),
    weightGrams: Number(raw.weightGrams),
    tags: (raw.tags as string[]) ?? [],
  };
}

export class CatalogRepository {
  constructor(private readonly store: IDynamoStore) {}

  async upsertCatalogItem(item: CatalogItem): Promise<void> {
    await this.store.put(TableNames.generalCatalog, {
      PK: item.climateProfile,
      SK: Keys.generalCatalogSk(item.rating, item.itemId),
      GSI1_PK: Keys.generalCatalogGsiPk(item.climateProfile, item.ageGroup),
      GSI1_SK: Keys.generalCatalogGsiSk(item.rating, item.priceInr, item.itemId),
      ...item,
    });

    if (item.cityId) {
      await this.store.put(TableNames.citySpecificCatalog, {
        PK: Keys.cityCatalogPk(item.climateProfile, item.cityId),
        SK: Keys.cityCatalogSk(item.purchaseCount, item.itemId),
        GSI1_PK: Keys.cityCatalogGsiPk(item.climateProfile, item.cityId, item.ageGroup),
        GSI1_SK: Keys.cityCatalogGsiSk(item.purchaseCount, item.priceInr, item.itemId),
        ...item,
      });
    }

    const tokens = tokenizeSearchText(`${item.title} ${item.description} ${item.tags.join(' ')}`);
    for (const token of tokens) {
      await this.store.put(TableNames.keywordSearchIndex, {
        PK: buildTokenWritePartitionKey(token, item.itemId),
        SK: Keys.generalCatalogSk(item.rating, item.itemId),
        keyword: token,
        ...item,
      });
    }
  }

  async queryGeneralCatalog(params: {
    readonly climateProfile: ClimateProfile;
    readonly ageGroup?: AgeGroup;
    readonly minPriceInr?: number;
    readonly maxPriceInr?: number;
    readonly limit?: number;
  }): Promise<CatalogItem[]> {
    const items = await this.store.query({
      tableName: TableNames.generalCatalog,
      indexName: params.ageGroup ? 'GSI1' : undefined,
      pkValue: params.ageGroup
        ? Keys.generalCatalogGsiPk(params.climateProfile, params.ageGroup)
        : params.climateProfile,
      scanIndexForward: false,
      limit: (params.limit ?? 20) * 2,
    });

    return items
      .map(toCatalogItem)
      .filter((item) => {
        if (params.minPriceInr !== undefined && item.priceInr < params.minPriceInr) return false;
        if (params.maxPriceInr !== undefined && item.priceInr > params.maxPriceInr) return false;
        return true;
      })
      .slice(0, params.limit ?? 20);
  }

  async queryCityCatalog(params: {
    readonly climateProfile: ClimateProfile;
    readonly cityId: string;
    readonly ageGroup?: AgeGroup;
    readonly minPriceInr?: number;
    readonly maxPriceInr?: number;
    readonly limit?: number;
  }): Promise<CatalogItem[]> {
    const items = await this.store.query({
      tableName: TableNames.citySpecificCatalog,
      indexName: params.ageGroup ? 'GSI1' : undefined,
      pkValue: params.ageGroup
        ? Keys.cityCatalogGsiPk(params.climateProfile, params.cityId, params.ageGroup)
        : Keys.cityCatalogPk(params.climateProfile, params.cityId),
      scanIndexForward: false,
      limit: (params.limit ?? 20) * 2,
    });

    return items
      .map(toCatalogItem)
      .filter((item) => {
        if (params.minPriceInr !== undefined && item.priceInr < params.minPriceInr) return false;
        if (params.maxPriceInr !== undefined && item.priceInr > params.maxPriceInr) return false;
        return true;
      })
      .slice(0, params.limit ?? 20);
  }

  /**
   * O(1) Tokenized Inverted Keyword Search querying consistent-hashing shard partitions in parallel.
   */
  async searchByKeyword(
    rawQuery: string,
    options: { readonly minPriceInr?: number; readonly maxPriceInr?: number } = {},
  ): Promise<{ readonly items: CatalogItem[]; readonly queriedPartitions: string[] }> {
    const partitionKeys = buildTokenQueryPartitionKeys(rawQuery);
    if (partitionKeys.length === 0) {
      return { items: [], queriedPartitions: [] };
    }

    const shardResults = await Promise.all(
      partitionKeys.map((pk) =>
        this.store.query({
          tableName: TableNames.keywordSearchIndex,
          pkValue: pk,
          scanIndexForward: false,
          limit: 25,
        }),
      ),
    );

    const tokens = tokenizeSearchText(rawQuery);
    const deduped = new Map<string, CatalogItem>();
    for (const rows of shardResults) {
      for (const row of rows) {
        const item = toCatalogItem(row);
        if (!deduped.has(item.itemId)) {
          deduped.set(item.itemId, item);
        }
      }
    }

    const filtered = Array.from(deduped.values())
      .filter((item) => {
        if (options.minPriceInr !== undefined && item.priceInr < options.minPriceInr) return false;
        if (options.maxPriceInr !== undefined && item.priceInr > options.maxPriceInr) return false;
        if (tokens.length <= 1) return true;
        const haystack = `${item.title} ${item.description} ${item.tags.join(' ')}`.toLowerCase();
        return tokens.every((t) => haystack.includes(t));
      })
      .sort((a, b) => b.rating - a.rating);

    return { items: filtered, queriedPartitions: partitionKeys };
  }

  async addReview(review: DestinationReview, idempotencyKey: string): Promise<DestinationReview> {
    const lockExpiresAt = Math.floor(Date.now() / 1000) + 86400;
    await this.store.transactWrite([
      {
        kind: 'Put',
        tableName: TableNames.idempotencyLocks,
        item: {
          PK: Keys.idempotencyPk('CREATE_REVIEW', idempotencyKey),
          SK: 'LOCK',
          expiresAt: lockExpiresAt,
        },
        condition: { mustNotExist: true, scopeForError: 'createReviewIdempotency' },
      },
      {
        kind: 'Put',
        tableName: TableNames.destinationReviews,
        item: {
          PK: Keys.reviewCityPk(review.cityId),
          SK: Keys.reviewSk(review.createdAtMs, review.reviewId),
          GSI1_PK: Keys.reviewItemCityGsiPk(review.itemId, review.cityId),
          GSI1_SK: Keys.reviewSk(review.createdAtMs, review.reviewId),
          ...review,
        },
      },
    ]);
    return review;
  }

  async listReviews(params: {
    readonly cityId: string;
    readonly itemId?: string;
    readonly limit?: number;
  }): Promise<DestinationReview[]> {
    const items = await this.store.query({
      tableName: TableNames.destinationReviews,
      indexName: params.itemId ? 'GSI1' : undefined,
      pkValue: params.itemId
        ? Keys.reviewItemCityGsiPk(params.itemId, params.cityId)
        : Keys.reviewCityPk(params.cityId),
      scanIndexForward: false,
      limit: params.limit ?? 20,
    });

    return items.map((r) => ({
      reviewId: String(r.reviewId),
      itemId: String(r.itemId),
      cityId: String(r.cityId),
      userSub: String(r.userSub),
      authorName: String(r.authorName),
      rating: Number(r.rating),
      comment: String(r.comment),
      climateExperienced: r.climateExperienced as ClimateProfile,
      createdAtMs: Number(r.createdAtMs),
    }));
  }
}
