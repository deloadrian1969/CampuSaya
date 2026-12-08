import { closeDatabase, isDatabaseConfigured, runMigrations } from './index.ts';

async function main() {
  if (!isDatabaseConfigured()) {
    console.error('[PostgreSQL] DATABASE_URL is not set in environment or .env file.');
    console.error('Example: DATABASE_URL="postgresql://postgres:postgres@localhost:5432/campusaya"');
    process.exit(1);
  }

  try {
    const { applied, skipped } = await runMigrations();
    console.log(`[PostgreSQL] Migration complete. Applied: ${applied.length}, Skipped: ${skipped.length}`);
    if (applied.length > 0) {
      console.log('  Applied files:', applied.join(', '));
    }
  } catch (err: any) {
    console.error('[PostgreSQL] Migration failed:', err?.message || err);
    process.exitCode = 1;
  } finally {
    await closeDatabase();
  }
}

main();
