import test from 'node:test';
import assert from 'node:assert/strict';
import { cosineSimilarity, rankBySimilarity } from './vectorMath';

test('computes cosine similarity for aligned, orthogonal, and zero vectors', () => {
  assert.ok(Math.abs(cosineSimilarity([1, 0], [1, 0]) - 1) < 1e-9);
  assert.equal(cosineSimilarity([1, 0], [0, 1]), 0);
  assert.equal(cosineSimilarity([0, 0], [1, 2]), 0);
  assert.equal(cosineSimilarity([1, 2], [1]), 0);
});

test('ranks candidates in descending similarity order and respects topK', () => {
  const ranked = rankBySimilarity(
    [1, 0],
    [
      { item: 'orthogonal', vector: [0, 1] },
      { item: 'exact', vector: [0.9, 0.1] },
      { item: 'opposite', vector: [-1, 0] },
    ],
    2
  );

  assert.equal(ranked.length, 2);
  assert.equal(ranked[0].item, 'exact');
  assert.equal(ranked[1].item, 'orthogonal');
});
