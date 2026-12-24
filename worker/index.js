// Fails on purpose: "npm run worker" must not look like it is running while it does nothing.
console.error('The worker has no jobs yet. Nothing was started.');
process.exitCode = 1;
