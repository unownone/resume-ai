import test from "node:test";
import assert from "node:assert/strict";
import { reviewAgainstJob, suggestReviewCriteria } from "./index.ts";

const jd = "Requirements\n- Experience with TypeScript\n- Kubernetes experience\nNice to have\n- Familiar with Kafka";
const fixture = { revision: 4, children: [
  { id: "experience", type: "section", text: "Experience", children: [
    { id: "bullet", type: "bullet", text: "Delivered **TypeScript** services with [notes](https://kubernetes.example/)" },
    { id: "hidden", type: "role", text: "hidden", hidden: true, children: [
      { id: "private-k", type: "bullet", text: "Kubernetes" },
    ] },
  ] },
  { id: "skills", type: "section", text: "Skills", children: [
    { id: "skills-line", type: "paragraph", text: "Kafka" },
  ] },
  { id: "contact", type: "contact", text: "Kubernetes" },
] };
test("uses only confirmed criteria and visible resume evidence without networking or mutation", (t) => {
  t.mock.method(globalThis, "fetch", () => assert.fail("Review contacted a network service"));
  const before = structuredClone(fixture);
  const result = reviewAgainstJob(fixture, jd, ["TypeScript", "Kubernetes", "Kafka"]);
  assert.equal(result.revision, 4);
  assert.deepEqual(result.findings.map(({ skill, evidenceLevel, blockId, excerpt }) => [skill, evidenceLevel, blockId, excerpt]), [
    ["TypeScript", "shown", "bullet", "Delivered TypeScript services with notes"],
    ["Kubernetes", "not-visible", undefined, undefined],
    ["Kafka", "mentioned", "skills-line", "Kafka"],
  ]);
  assert.equal(result.findings.at(-1).expectation, "good_to_have");
  assert.deepEqual(fixture, before);
});
test("does not report unconfirmed terms and caps the job description", () => {
  assert.deepEqual(reviewAgainstJob(fixture, jd, []).findings, []);
  assert.ok(suggestReviewCriteria(jd).some((item) => /kafka/iu.test(item.name)));
  assert.throws(() => reviewAgainstJob(fixture, "x".repeat(24_001), []), /24,000/);
});

test("sectioned job listing ignores employer marketing, keeps late requirements and optional additions, and matches literal names only",()=>{
  const listing=`About the company — FictionalCorp serves Famous Airline, Global Bank, AWS, and clients.\nWe use Azure to delight customers.\nResponsibilities:\nArchitect services with Java, Spring Boot, MySQL, ClickHouse, Apache Kafka, Redis, and distributed systems.\nRequirements:\n3–6 years building backend services in Java, preferably for a B2B platform.\nStrong knowledge of Spring Boot, JPA/Hibernate, and Kafka.\nGreat knowledge of REST APIs, webhooks and token-based authentication (JWT).\nWorking knowledge of AWS ECS, IAM/STS, S3, Docker, and CI/CD.\nExperience with JUnit, Mockito, and Testcontainers.\nAdditional Skills:\nNoSQL Elasticsearch, MongoDB, DynamoDB.\nKubernetes and Git.\nJava preferred.\nBenefits:\nFree Salesforce account and all the Azure credits you can use.`;
  const criteria=suggestReviewCriteria(listing);const required=criteria.filter(s=>s.expectation==="expected").map(s=>s.name);const optional=criteria.filter(s=>s.expectation==="good_to_have").map(s=>s.name);
  for(const name of ["Java","Spring Boot","Kafka","REST API","JWT","AWS","Docker","JUnit","Mockito","Testcontainers"])assert.ok(required.includes(name),name);
  for(const name of ["Elasticsearch","MongoDB","DynamoDB","Kubernetes"])assert.ok(optional.includes(name),name);
  assert.equal(criteria.filter(s=>s.name==="Java").length,1);assert.ok(!optional.includes("Java"));
  for(const name of ["FictionalCorp","Famous Airline","Global Bank","Azure","Salesforce"])assert.ok(!criteria.some(s=>s.name.includes(name)),name);
  const draft={revision:1,children:[{id:"exp",type:"section",text:"Experience",children:[{id:"b",type:"bullet",text:"Built JavaScript and Go APIs using Apache Kafka, RESTful APIs and Docker."}]}]};
  const findings=reviewAgainstJob(draft,listing,["Java","Spring Boot","Kafka","REST API","Docker","JWT"]);
  assert.deepEqual(Object.fromEntries(findings.findings.map(f=>[f.skill,f.evidenceLevel])),{"Java":"not-visible","Spring Boot":"not-visible","Kafka":"shown","REST API":"shown","Docker":"shown","JWT":"not-visible"});
});

test("keeps all explicit criteria beyond 40, case-dedupes, and supports non-technical role phrases",()=>{
  const many=Array.from({length:55},(_,index)=>`- Specialist capability ${index+1}`).join("\n");
  const listing=`Requirements:\n${many}\n- Experience in customer onboarding\n- stakeholder management\nAdditional Skills:\n- specialist capability 1\n- Familiar with strategic facilitation`;
  const criteria=suggestReviewCriteria(listing);
  assert.ok(criteria.length>=58);assert.equal(criteria.filter(x=>x.name.toLowerCase()==="specialist capability 1").length,1);
  assert.ok(criteria.some(x=>x.name==="Specialist capability 55"));assert.ok(criteria.some(x=>x.name==="customer onboarding"));assert.ok(criteria.some(x=>x.name==="strategic facilitation"&&x.expectation==="good_to_have"));
  assert.equal(reviewAgainstJob({revision:1,children:[]},listing,["Specialist capability 55"]).findings.length,1);
});
