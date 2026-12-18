import { AwsDynamoStore } from '../repositories/dynamo-store';
import { seedDatabase } from '../repositories/seed-data';

async function main(): Promise<void> {
  const store = new AwsDynamoStore();
  await seedDatabase(store);
  console.log('FogShield DynamoDB tables seeded successfully.');
}

main().catch((err) => {
  console.error('Seed failed:', err);
  process.exit(1);
});
