import { resetRelateStore } from '../server/relateClient';

resetRelateStore()
  .then(({ nodeCount, relationshipCount }) => {
    console.log(
      'Seeded ' + nodeCount + ' nodes and ' + relationshipCount +
        ' relationships across 2 scenarios at ./data/ambient.rl.'
    );
  })
  .catch((error: unknown) => {
    const message = error instanceof Error ? error.message : 'Relate seeding failed';
    console.error(message);
    process.exitCode = 1;
  });
