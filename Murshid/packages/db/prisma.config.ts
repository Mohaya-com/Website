import { defineConfig } from "prisma/config";
import { databaseUrls } from "./src/urls";

const urls = databaseUrls();

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: { path: "prisma/migrations" },
  datasource: { url: urls.owner, shadowDatabaseUrl: urls.shadowOwner },
});
