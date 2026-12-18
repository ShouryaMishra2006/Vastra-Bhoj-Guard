import * as cdk from 'aws-cdk-lib';
import * as dynamodb from 'aws-cdk-lib/aws-dynamodb';
import { Construct } from 'constructs';

export class DatabaseBlock extends Construct {
  public readonly userFamilyMembershipTable: dynamodb.Table;
  public readonly familyMembersTable: dynamodb.Table;
  public readonly generalCatalogTable: dynamodb.Table;
  public readonly citySpecificCatalogTable: dynamodb.Table;
  public readonly destinationReviewsTable: dynamodb.Table;
  public readonly keywordSearchIndexTable: dynamodb.Table;
  public readonly gearInventoryUnitsTable: dynamodb.Table;
  public readonly degradationCasesTable: dynamodb.Table;
  public readonly knowledgeGraphTable: dynamodb.Table;
  public readonly activeZoneOrdersTable: dynamodb.Table;
  public readonly corridorHazardsTable: dynamodb.Table;
  public readonly webSocketConnectionsTable: dynamodb.Table;
  public readonly idempotencyLocksTable: dynamodb.Table;
  public readonly foodBatchesTable: dynamodb.Table;

  constructor(scope: Construct, id: string) {
    super(scope, id);

    const baseProps = {
      billingMode: dynamodb.BillingMode.PAY_PER_REQUEST,
      pointInTimeRecoverySpecification: { pointInTimeRecoveryEnabled: true },
      removalPolicy: cdk.RemovalPolicy.RETAIN,
    };

    // 1. Bidirectional Multi-Family Groups
    this.userFamilyMembershipTable = new dynamodb.Table(this, 'UserFamilyMembershipTable', {
      ...baseProps,
      partitionKey: { name: 'PK', type: dynamodb.AttributeType.STRING }, // userSub
      sortKey: { name: 'SK', type: dynamodb.AttributeType.STRING }, // GROUP#<groupId>
    });

    this.familyMembersTable = new dynamodb.Table(this, 'FamilyMembersTable', {
      ...baseProps,
      partitionKey: { name: 'PK', type: dynamodb.AttributeType.STRING }, // GROUP#<groupId>
      sortKey: { name: 'SK', type: dynamodb.AttributeType.STRING }, // MEMBER#<userSub>
    });

    // 2. General Catalog (Climate-Broad Recommendations)
    this.generalCatalogTable = new dynamodb.Table(this, 'GeneralCatalogTable', {
      ...baseProps,
      partitionKey: { name: 'PK', type: dynamodb.AttributeType.STRING }, // <climateProfile>
      sortKey: { name: 'SK', type: dynamodb.AttributeType.STRING }, // <zeroPadRating>#<itemId>
    });
    this.generalCatalogTable.addGlobalSecondaryIndex({
      indexName: 'GSI1',
      partitionKey: { name: 'GSI1_PK', type: dynamodb.AttributeType.STRING }, // <climateProfile>#<ageGroup>
      sortKey: { name: 'GSI1_SK', type: dynamodb.AttributeType.STRING }, // <zeroPadRating>#<zeroPadPrice>#<itemId>
      projectionType: dynamodb.ProjectionType.ALL,
    });

    // 4. City-Specific Catalog (Destination Popularity)
    this.citySpecificCatalogTable = new dynamodb.Table(this, 'CitySpecificCatalogTable', {
      ...baseProps,
      partitionKey: { name: 'PK', type: dynamodb.AttributeType.STRING }, // <climateProfile>#<cityId>
      sortKey: { name: 'SK', type: dynamodb.AttributeType.STRING }, // <zeroPadPurchaseCount>#<itemId>
    });
    this.citySpecificCatalogTable.addGlobalSecondaryIndex({
      indexName: 'GSI1',
      partitionKey: { name: 'GSI1_PK', type: dynamodb.AttributeType.STRING }, // <climateProfile>#<cityId>#<ageGroup>
      sortKey: { name: 'GSI1_SK', type: dynamodb.AttributeType.STRING }, // <zeroPadPurchaseCount>#<zeroPadPrice>#<itemId>
      projectionType: dynamodb.ProjectionType.ALL,
    });

    // 5. Destination Visitor Reviews
    this.destinationReviewsTable = new dynamodb.Table(this, 'DestinationReviewsTable', {
      ...baseProps,
      partitionKey: { name: 'PK', type: dynamodb.AttributeType.STRING }, // CITY#<cityId>
      sortKey: { name: 'SK', type: dynamodb.AttributeType.STRING }, // <zeroPadCreatedAt>#<reviewId>
    });
    this.destinationReviewsTable.addGlobalSecondaryIndex({
      indexName: 'GSI1',
      partitionKey: { name: 'GSI1_PK', type: dynamodb.AttributeType.STRING }, // ITEM#<itemId>#CITY#<cityId>
      sortKey: { name: 'GSI1_SK', type: dynamodb.AttributeType.STRING }, // <zeroPadCreatedAt>#<reviewId>
      projectionType: dynamodb.ProjectionType.ALL,
    });

    // 6. Tokenized Inverted Search Index with Consistent-Hash Shards
    this.keywordSearchIndexTable = new dynamodb.Table(this, 'KeywordSearchIndexTable', {
      ...baseProps,
      partitionKey: { name: 'PK', type: dynamodb.AttributeType.STRING }, // TOKEN#<keyword>#<shard>
      sortKey: { name: 'SK', type: dynamodb.AttributeType.STRING }, // <zeroPadRating>#<itemId>
    });

    // 7. Circular Gear Inventory Units (OCC via version attribute)
    this.gearInventoryUnitsTable = new dynamodb.Table(this, 'GearInventoryUnitsTable', {
      ...baseProps,
      partitionKey: { name: 'PK', type: dynamodb.AttributeType.STRING }, // STORE#<cityZone>#SKU#<skuId>
      sortKey: { name: 'SK', type: dynamodb.AttributeType.STRING }, // UNIT#<zeroPadCycle>#<unitId>
    });
    this.gearInventoryUnitsTable.addGlobalSecondaryIndex({
      indexName: 'GSI1',
      partitionKey: { name: 'GSI1_PK', type: dynamodb.AttributeType.STRING }, // STATUS#<state>#<cityZone>
      sortKey: { name: 'GSI1_SK', type: dynamodb.AttributeType.STRING }, // <zeroPadFloorPrice>#<unitId>
      projectionType: dynamodb.ProjectionType.ALL,
    });

    // 8. CBR Degradation Cases Library
    this.degradationCasesTable = new dynamodb.Table(this, 'DegradationCasesTable', {
      ...baseProps,
      partitionKey: { name: 'PK', type: dynamodb.AttributeType.STRING }, // FABRIC#<fabricType>
      sortKey: { name: 'SK', type: dynamodb.AttributeType.STRING }, // CASE#<zeroPadScore>#<caseId>
    });

    // 9. GraphRAG Adjacency Knowledge Graph
    this.knowledgeGraphTable = new dynamodb.Table(this, 'KnowledgeGraphTable', {
      ...baseProps,
      partitionKey: { name: 'PK', type: dynamodb.AttributeType.STRING }, // NODE#<type>#<id>
      sortKey: { name: 'SK', type: dynamodb.AttributeType.STRING }, // META | EDGE#<relation>#<targetType>#<targetId>
    });
    this.knowledgeGraphTable.addGlobalSecondaryIndex({
      indexName: 'GSI1',
      partitionKey: { name: 'GSI1_PK', type: dynamodb.AttributeType.STRING }, // TYPE#<type>
      sortKey: { name: 'GSI1_SK', type: dynamodb.AttributeType.STRING }, // <id>
      projectionType: dynamodb.ProjectionType.ALL,
    });

    // 10. Active Zone Orders (Atomic Return-to-Order Re-Routing Bridge)
    this.activeZoneOrdersTable = new dynamodb.Table(this, 'ActiveZoneOrdersTable', {
      ...baseProps,
      partitionKey: { name: 'PK', type: dynamodb.AttributeType.STRING }, // ZONE#<cityZone>#SKU#<skuId>
      sortKey: { name: 'SK', type: dynamodb.AttributeType.STRING }, // AWAITING_DISPATCH#<orderId>
    });
    this.activeZoneOrdersTable.addGlobalSecondaryIndex({
      indexName: 'GSI1',
      partitionKey: { name: 'GSI1_PK', type: dynamodb.AttributeType.STRING }, // USER#<userSub>
      sortKey: { name: 'GSI1_SK', type: dynamodb.AttributeType.STRING }, // <zeroPadUpdatedAt>#<orderId>
      projectionType: dynamodb.ProjectionType.ALL,
    });

    // 11. Corridor Hazards (TTL auto-expiry)
    this.corridorHazardsTable = new dynamodb.Table(this, 'CorridorHazardsTable', {
      ...baseProps,
      partitionKey: { name: 'PK', type: dynamodb.AttributeType.STRING }, // CORRIDOR#<corridorId>
      sortKey: { name: 'SK', type: dynamodb.AttributeType.STRING }, // <zeroPadTimestamp>#<hazardId>
      timeToLiveAttribute: 'expiresAt',
    });

    // 12. WebSocket Connections (TTL auto-expiry)
    this.webSocketConnectionsTable = new dynamodb.Table(this, 'WebSocketConnectionsTable', {
      ...baseProps,
      partitionKey: { name: 'PK', type: dynamodb.AttributeType.STRING }, // CONNECTION#<connectionId>
      sortKey: { name: 'SK', type: dynamodb.AttributeType.STRING }, // META
      timeToLiveAttribute: 'expiresAt',
    });
    this.webSocketConnectionsTable.addGlobalSecondaryIndex({
      indexName: 'GSI1',
      partitionKey: { name: 'GSI1_PK', type: dynamodb.AttributeType.STRING }, // CORRIDOR#<corridorId>
      sortKey: { name: 'GSI1_SK', type: dynamodb.AttributeType.STRING }, // <connectionId>
      projectionType: dynamodb.ProjectionType.ALL,
    });
    this.webSocketConnectionsTable.addGlobalSecondaryIndex({
      indexName: 'GSI2',
      partitionKey: { name: 'GSI2_PK', type: dynamodb.AttributeType.STRING }, // USER#<userSub>
      sortKey: { name: 'GSI2_SK', type: dynamodb.AttributeType.STRING }, // <connectionId>
      projectionType: dynamodb.ProjectionType.ALL,
    });

    // 12. Distributed Idempotency Locks (TTL auto-expiry)
    this.idempotencyLocksTable = new dynamodb.Table(this, 'IdempotencyLocksTable', {
      ...baseProps,
      partitionKey: { name: 'PK', type: dynamodb.AttributeType.STRING }, // IDEMP#<scope>#<key>
      sortKey: { name: 'SK', type: dynamodb.AttributeType.STRING }, // LOCK
      timeToLiveAttribute: 'expiresAt',
    });

    // 13. BhojGuard Food Safety Batches (Conditional Claims & Step Functions Task Tokens)
    this.foodBatchesTable = new dynamodb.Table(this, 'FoodBatchesTable', {
      ...baseProps,
      partitionKey: { name: 'PK', type: dynamodb.AttributeType.STRING }, // BATCH#<batchId>
      sortKey: { name: 'SK', type: dynamodb.AttributeType.STRING }, // META
    });
    this.foodBatchesTable.addGlobalSecondaryIndex({
      indexName: 'GSI1',
      partitionKey: { name: 'GSI1_PK', type: dynamodb.AttributeType.STRING }, // STATUS#<status>
      sortKey: { name: 'GSI1_SK', type: dynamodb.AttributeType.STRING }, // <zeroPadUpdatedAt>#<batchId>
      projectionType: dynamodb.ProjectionType.ALL,
    });
  }
}
