/**
 * Integration test setup: drops and recreates the test database, then applies all migrations.
 * Needs DATABASE_ADMIN_URL (a superuser) because roles and pgvector need one.
 */
import { bootstrap } from "../packages/db/src/bootstrap";
import { migrateDeploy } from "../packages/db/src/migrate";

export default async function setup(): Promise<void> {
  await bootstrap({ test: true, recreateTest: true });
  migrateDeploy("test");
}
