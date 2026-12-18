import { createProofPhotoUploadUrl } from '../../../src/server/repositories/aws-clients';
import { evaluateCbrValuation, buildRetainedCase } from '../../../src/server/engines/cbr-degradation';
import { getServerContainer } from '../../../src/server/runtime';
import type { ClimateProfile, FabricType } from '../../../src/server/domain/types';

export interface CbrLambdaEvent {
  readonly action: 'PRESIGN' | 'EVALUATE' | 'RETAIN';
  readonly userSub?: string;
  readonly filename?: string;
  readonly contentType?: string;
  readonly fabricType?: FabricType;
  readonly monthsUsed?: number;
  readonly tripCount?: number;
  readonly climateProfile?: ClimateProfile;
  readonly s3ProofInspectionScore?: number;
  readonly originalPriceInr?: number;
  readonly inspectionId?: string;
  readonly observedDegradationRatio?: number;
  readonly proofPhotoKey?: string;
}

export async function handler(event: CbrLambdaEvent) {
  const container = await getServerContainer();

  if (event.action === 'PRESIGN') {
    const presigned = await createProofPhotoUploadUrl({
      userSub: event.userSub || 'anonymous',
      filename: event.filename || 'gear-proof.jpg',
      contentType: event.contentType || 'image/jpeg',
    });
    return { statusCode: 200, body: presigned };
  }

  if (event.action === 'RETAIN') {
    const retained = buildRetainedCase({
      inspectionId: event.inspectionId || `${Date.now()}`,
      fabricType: event.fabricType || 'DOWN_800',
      monthsUsed: event.monthsUsed ?? 12,
      tripCount: event.tripCount ?? 5,
      climateProfile: event.climateProfile || 'SUBZERO_FOG_WINDY',
      s3ProofInspectionScore: event.s3ProofInspectionScore ?? 0.75,
      observedDegradationRatio: event.observedDegradationRatio ?? 0.3,
      proofPhotoKey: event.proofPhotoKey,
      nowMs: Date.now(),
    });
    await container.cbrGraphRepo.retainCase(retained, retained.caseId);
    return { statusCode: 201, body: retained };
  }

  const fabricType = event.fabricType || 'DOWN_800';
  const cases = await container.cbrGraphRepo.listCasesByFabric(fabricType);
  const valuation = evaluateCbrValuation(
    {
      fabricType,
      monthsUsed: event.monthsUsed ?? 12,
      tripCount: event.tripCount ?? 5,
      climateProfile: event.climateProfile || 'SUBZERO_FOG_WINDY',
      s3ProofInspectionScore: event.s3ProofInspectionScore ?? 0.78,
      originalPriceInr: event.originalPriceInr ?? 2400,
    },
    cases,
  );
  return { statusCode: 200, body: valuation };
}
