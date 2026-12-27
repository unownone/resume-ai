import test from 'node:test';
import assert from 'node:assert/strict';
import { reviewResume, roundHalfToEven } from './review-engine.ts';

const input = {
  revision: { id: 'rev-7', hash: 'sha256:fixture', blocks: [
    { id: 'b1', section: 'Experience', text: 'Built a reporting tool that reduced cycle time by 20%.', visible: true },
    { id: 'b2', section: 'Skills', text: 'TypeScript', visible: true },
  ] },
  job: { hash: 'sha256:jd', criteria: [
    { id: 'must-ts', text: 'Demonstrated TypeScript', dimension: 'mandatory_requirements', mandatory: true },
    { id: 'work-reporting', text: 'Own reporting workflows', dimension: 'core_responsibilities' },
    { id: 'pref-cloud', text: 'Cloud experience preferred', dimension: 'preferred_differentiators' },
  ] },
};
const span = { blockId: 'b1', start: 0, end: 5, quote: 'Built' };
function judge(overrides = {}) {
  const base = {
    quality: [
      { id: 'evidence_and_outcomes', rating: 3, evidence: [span] },
      { id: 'clarity_and_prioritization', rating: 4, evidence: [span] },
      { id: 'structure_and_coherence', rating: 2, evidence: [span] },
      { id: 'internal_consistency_and_completeness', rating: 3, evidence: [span] },
    ],
    match: [
      { id: 'must-ts', rating: 1, evidence: [{ blockId: 'b2', start: 0, end: 10, quote: 'TypeScript' }] },
      { id: 'work-reporting', rating: 3, evidence: [span] },
      { id: 'pref-cloud', state: 'not_applicable', rationale: 'Outside the confirmed scope', evidence: [] },
    ], ...overrides };
  return {
    evaluateQuality: async () => ({ providerId: 'fixture', modelId: 'fixture-v1', quality: base.quality }),
    evaluateMatch: async () => ({ providerId: 'fixture', modelId: 'fixture-v1', match: base.match }),
  };
}

test('scores v2 dimensions with approved weights and final half-even rounding', async () => {
  const result = await reviewResume(input, judge());
  assert.equal(result.quality.score, 76); // 35*75 + 25*100 + 20*50 + 20*75 = 76.25
  assert.equal(result.match.score, 43); // preferred is N/A; applicable dimensions renormalize: 3000/70
  assert.equal(result.criticalRequirementStatus, 'unresolved'); // low ordinary score is not itself a confirmed failure
  assert.equal(result.artifactIntegrity.status, 'unverified');
  assert.equal(result.artifactIntegrity.format, null);
  assert.equal(result.resumeRevisionHash, 'sha256:fixture');
});

test('renormalizes only explicitly not-applicable dimensions and calculates weighted job criteria', async () => {
  const result = await reviewResume(input, judge());
  assert.equal(result.match.dimensions.find(d => d.id === 'preferred_differentiators').state, 'not_applicable');
  assert.equal(result.match.dimensions.find(d => d.id === 'mandatory_requirements').rating, 1);
  assert.equal(result.match.dimensions.find(d => d.id === 'core_responsibilities').rating, 3);
});

test('ambiguous evidence carries a score interval and does not become a confirmed gap', async () => {
  const result = await reviewResume(input, judge({ match: [
    { id: 'must-ts', state: 'ambiguous', rating: 2, upperRating: 4, evidence: [span] },
    { id: 'work-reporting', rating: 3, evidence: [span] },
    { id: 'pref-cloud', state: 'not_applicable', rationale: 'Outside the confirmed scope', evidence: [] },
  ] }));
  assert.equal(result.criticalRequirementStatus, 'unresolved');
  assert.deepEqual(result.match.dimensions[0].interval, { low: 50, high: 100 });
});

test('rejects fabricated spans, missing criteria and invalid anchor values fail closed', async () => {
  await assert.rejects(reviewResume(input, judge({ quality: [
    { id: 'evidence_and_outcomes', state: 'demonstrated_below_minimum', rating: 4, evidence: [{ blockId: 'b1', start: 0, end: 5, quote: 'Other' }] },
  ] })), /provider_failed/);
  const missing = judge();
  missing.evaluateQuality = async () => ({ providerId: 'fixture', modelId: 'fixture-v1', quality: [] });
  await assert.rejects(reviewResume(input, missing), /provider_failed/);
});

test('positive ratings require exact visible spans; mandatory criteria cannot be marked not applicable', async () => {
  const noEvidence = judge();
  noEvidence.evaluateQuality = async () => ({ providerId: 'fixture', modelId: 'fixture-v1', quality: [
    { id: 'evidence_and_outcomes', rating: 4, evidence: [] },
    { id: 'clarity_and_prioritization', rating: 4, evidence: [span] },
    { id: 'structure_and_coherence', rating: 4, evidence: [span] },
    { id: 'internal_consistency_and_completeness', rating: 4, evidence: [span] },
  ] });
  await assert.rejects(reviewResume(input, noEvidence), /provider_failed/);
  const mandatoryNA = judge({ match: [
    { id: 'must-ts', state: 'not_applicable', rationale: 'Outside the confirmed scope', evidence: [] },
    { id: 'work-reporting', rating: 3, evidence: [span] },
    { id: 'pref-cloud', state: 'not_applicable', rationale: 'Outside the confirmed scope', evidence: [] },
  ] });
  await assert.rejects(reviewResume(input, mandatoryNA), /provider_failed/);
});

test('contradiction remains unresolved and an explicitly below-minimum mandatory result is a gap', async () => {
  const contradictory = judge({ match: [
    { id: 'must-ts', state: 'contradictory', rating: 4, evidence: [span] },
    { id: 'work-reporting', rating: 3, evidence: [span] },
    { id: 'pref-cloud', state: 'not_applicable', rationale: 'Outside the confirmed scope', evidence: [] },
  ] });
  const unresolved = await reviewResume(input, contradictory);
  assert.equal(unresolved.criticalRequirementStatus, 'unresolved');
  assert.equal(unresolved.match.score, null); // preserve the conflict; do not average it into a score
  const below = judge({ match: [
    { id: 'must-ts', state: 'demonstrated_below_minimum', rating: 2, evidence: [span] },
    { id: 'work-reporting', rating: 3, evidence: [span] },
    { id: 'pref-cloud', state: 'not_applicable', rationale: 'Outside the confirmed scope', evidence: [] },
  ] });
  assert.equal((await reviewResume(input, below)).criticalRequirementStatus, 'gap');
});

test('input-incomplete evidence makes the affected official score null', async () => {
  const result = await reviewResume(input, judge({ quality: [
    { id: 'evidence_and_outcomes', state: 'input_incomplete', evidence: [] },
    { id: 'clarity_and_prioritization', rating: 4, evidence: [span] },
    { id: 'structure_and_coherence', rating: 4, evidence: [span] },
    { id: 'internal_consistency_and_completeness', rating: 4, evidence: [span] },
  ] }));
  assert.equal(result.quality.score, null);
  assert.equal(result.status, 'incomplete');
});

test('rounding helper uses ties to even', () => {
  assert.equal(roundHalfToEven(2.5), 2);
  assert.equal(roundHalfToEven(3.5), 4);
  assert.equal(roundHalfToEven(3.49), 3);
});

test('coverage distinguishes evaluated absence from evidence and rejects hidden provider fields', async () => {
  const response = await judge().evaluateMatch();
  response.match[0] = { id: 'must-ts', state: 'not_evidenced', rating: 0, evidence: [] };
  const result = await reviewResume(input, judge(response));
  assert.equal(result.match.weightedProcessCoverage, 1);
  assert.equal(result.match.supportedEvidenceCoverage, 25 / 70);
  assert.equal(result.match.perDimensionEntropyAndVariance, null);
  response.match[0].unexpected = 'private provider data';
  await assert.rejects(reviewResume(input, judge(response)), /provider_failed/);
  delete response.match[0].unexpected;
  delete response.match[2].rationale;
  await assert.rejects(reviewResume(input, judge(response)), /provider_failed/);
});
