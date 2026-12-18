export type ClimateProfile = 'SUBZERO_FOG_WINDY' | 'MILD_WINTER_DRY' | 'RAIN_CHILL';

export type AgeGroup = 'ALL_AGES' | 'YOUNG_ADULT' | 'FAMILY_KIDS' | 'SENIOR_60_PLUS';

export type FabricType =
  | 'DOWN_800'
  | 'SYNTHETIC_PRIMALOFT'
  | 'WOOL_MERINO'
  | 'HARDSHELL_GORE'
  | 'THERMAL_FLEECE';

export interface UserSession {
  readonly userSub: string;
  readonly email: string;
  readonly name: string;
  readonly seniorMode?: boolean;
}

export interface FamilyGroupMembership {
  readonly userSub: string;
  readonly groupId: string;
  readonly groupName: string;
  readonly role: 'OWNER' | 'MEMBER';
  readonly joinedAtMs: number;
}

export interface FamilyMemberRecord {
  readonly groupId: string;
  readonly userSub: string;
  readonly name: string;
  readonly email: string;
  readonly role: 'OWNER' | 'MEMBER';
  readonly joinedAtMs: number;
}

export interface CatalogItem {
  readonly itemId: string;
  readonly skuId: string;
  readonly title: string;
  readonly description: string;
  readonly category: 'OUTERWEAR' | 'MID_LAYER' | 'FOOTWEAR' | 'ACCESSORY' | 'NUTRITION';
  readonly fabricType: FabricType;
  readonly climateProfile: ClimateProfile;
  readonly ageGroup: AgeGroup;
  readonly cityId?: string;
  readonly priceInr: number;
  readonly rentalBasePriceInr: number;
  readonly floorPriceCapInr: number;
  readonly rating: number;
  readonly purchaseCount: number;
  readonly weightGrams: number;
  readonly tags: readonly string[];
}

export interface DestinationReview {
  readonly reviewId: string;
  readonly itemId: string;
  readonly cityId: string;
  readonly userSub: string;
  readonly authorName: string;
  readonly rating: number;
  readonly comment: string;
  readonly climateExperienced: ClimateProfile;
  readonly createdAtMs: number;
}

export type InventoryStatus = 'AVAILABLE' | 'RESERVED' | 'IN_TRANSIT' | 'RETURN_PENDING' | 'RETIRED';

export interface GearInventoryUnit {
  readonly unitId: string;
  readonly skuId: string;
  readonly title: string;
  readonly cityZone: string;
  readonly fabricType: FabricType;
  readonly status: InventoryStatus;
  readonly cycleCount: number;
  readonly originalPriceInr: number;
  readonly currentRentalPriceInr: number;
  readonly floorPriceCapInr: number;
  readonly sanitizationFeeInr: number;
  readonly reservedByUserSub?: string;
  readonly currentOrderId?: string;
  readonly version: number;
  readonly updatedAtMs: number;
}

export interface DeliverySlot {
  readonly slotStartMs: number;
  readonly slotEndMs: number;
  readonly locationName: string;
  readonly shiftedByDelayMin: number;
}

export type OrderStatus =
  | 'AWAITING_DISPATCH'
  | 'OUT_FOR_DELIVERY'
  | 'DELIVERED'
  | 'REROUTED_LOCALLY'
  | 'RETURN_SCHEDULED'
  | 'RETURNED_COMPLETED'
  | 'CANCELLED';

export interface ActiveZoneOrder {
  readonly orderId: string;
  readonly userSub: string;
  readonly cityZone: string;
  readonly skuId: string;
  readonly unitId: string;
  readonly status: OrderStatus;
  readonly paidAmountInr: number;
  readonly sanitizationFeeInr: number;
  readonly deliverySlot: DeliverySlot;
  readonly pickupSlot?: DeliverySlot;
  readonly riderName: string;
  readonly riderPhone: string;
  readonly milestones: readonly { readonly label: string; readonly timestampMs: number }[];
  readonly version: number;
  readonly updatedAtMs: number;
}

export interface CorridorHazard {
  readonly hazardId: string;
  readonly corridorId: string;
  readonly hazardType: 'DENSE_FOG_BLACKSPOT' | 'PILE_UP' | 'BLACK_ICE' | 'STALLED_TRAIN' | 'STAMPEDE_RISK';
  readonly severity: 'HIGH' | 'CRITICAL';
  readonly description: string;
  readonly penaltyMin: number;
  readonly visibilityMeters?: number;
  readonly reportedByUserSub: string;
  readonly reportedAtMs: number;
  readonly expiresAt: number; // DynamoDB TTL in epoch seconds
}
