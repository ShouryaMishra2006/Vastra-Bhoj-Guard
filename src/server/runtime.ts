import { isAwsRuntimeEnabled } from './config/deployed-runtime';
import { BhojGuardRepository } from './repositories/bhojguard-repo';
import { CatalogRepository } from './repositories/catalog-repo';
import { CbrAndGraphRepository } from './repositories/cbr-graph-repo';
import { CircularEconomyRepository } from './repositories/circular-repo';
import { AwsDynamoStore, InMemoryDynamoStore, type IDynamoStore } from './repositories/dynamo-store';
import { FamilyRepository } from './repositories/family-repo';
import { FogLogisticsRepository } from './repositories/fog-logistics-repo';
import { seedDatabase } from './repositories/seed-data';

export interface ServerContainer {
  readonly store: IDynamoStore;
  readonly bhojguardRepo: BhojGuardRepository;
  readonly familyRepo: FamilyRepository;
  readonly catalogRepo: CatalogRepository;
  readonly cbrGraphRepo: CbrAndGraphRepository;
  readonly circularRepo: CircularEconomyRepository;
  readonly fogRepo: FogLogisticsRepository;
}

const globalForContainer = globalThis as unknown as {
  __fogShieldContainer?: ServerContainer;
  __fogShieldSeeded?: Promise<void>;
};

export function createContainer(customStore?: IDynamoStore): ServerContainer {
  const useAws = isAwsRuntimeEnabled();
  const store = customStore ?? (useAws ? new AwsDynamoStore() : new InMemoryDynamoStore());
  return {
    store,
    bhojguardRepo: new BhojGuardRepository(store),
    familyRepo: new FamilyRepository(store),
    catalogRepo: new CatalogRepository(store),
    cbrGraphRepo: new CbrAndGraphRepository(store),
    circularRepo: new CircularEconomyRepository(store),
    fogRepo: new FogLogisticsRepository(store),
  };
}

export async function getServerContainer(): Promise<ServerContainer> {
  if (!globalForContainer.__fogShieldContainer) {
    globalForContainer.__fogShieldContainer = createContainer();
  }
  if (!isAwsRuntimeEnabled()) {
    if (!globalForContainer.__fogShieldSeeded) {
      globalForContainer.__fogShieldSeeded = seedDatabase(globalForContainer.__fogShieldContainer.store);
    }
    await globalForContainer.__fogShieldSeeded;
  }
  return globalForContainer.__fogShieldContainer;
}
