// Fails on purpose: "npm run db:migrate" must not look like it worked while there is no database.
console.error('There are no migrations yet. Nothing was changed.');
process.exitCode = 1;
