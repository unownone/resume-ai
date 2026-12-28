import type { JobDescriptionSections, JobSkill, JobSkillExpectation } from "./job-sections.ts";

/** Conservative literal vocabulary, not a competency graph. Aliases denote
 * spelling only: never infer Java from JavaScript, Spring from a language,
 * ECS from AWS, or a level of proficiency from a mention. */
const terms: readonly [string, ...string[]][] = [
  ["Java"], ["JavaScript", "JS"], ["TypeScript", "TS"], ["Go", "Golang"], ["Python"], ["Rust"], ["Kotlin"], ["Swift"], ["C++", "CPP"], ["C#", "CSharp"], [".NET", "dotnet"], ["PHP"], ["Ruby"], ["Scala"], ["Bash"],
  ["Spring Boot"], ["Spring Framework"], ["Spring Web"], ["JDBC"], ["Data JPA", "Spring Data JPA"], ["JPA"], ["Hibernate"], ["Node.js", "NodeJS"], ["React", "ReactJS"], ["Angular"], ["Vue", "Vue.js"], ["Django"], ["FastAPI"], ["Flask"], ["Express.js", "ExpressJS"], ["ASP.NET"],
  ["Kafka", "Apache Kafka"], ["RabbitMQ"], ["Pub/Sub", "Google Pub/Sub"], ["SQS"], ["SNS"], ["MQTT"], ["Redis"], ["Memcached"], ["MySQL"], ["PostgreSQL", "Postgres"], ["SQL"], ["ClickHouse"], ["MongoDB"], ["Elasticsearch", "ElasticSearch"], ["DynamoDB"], ["NoSQL"], ["BigQuery"], ["Snowflake"], ["Cassandra"],
  ["REST API", "REST APIs", "RESTful API", "RESTful APIs"], ["GraphQL"], ["gRPC"], ["Webhooks", "Webhook"], ["JWT", "JSON Web Token", "JSON Web Tokens"], ["OAuth", "OAuth2", "OAuth 2.0"], ["OpenID Connect", "OIDC"],
  ["AWS", "Amazon Web Services"], ["ECS", "Amazon ECS", "AWS ECS"], ["GKE"], ["IAM"], ["STS"], ["S3", "Amazon S3"], ["IoT Core"], ["GCP", "Google Cloud", "Google Cloud Platform"], ["Azure"], ["Docker"], ["Kubernetes", "K8s"], ["Terraform"], ["Helm"], ["Istio"], ["Linux"], ["CI/CD", "CICD"], ["Git"], ["GitHub Actions"], ["Jenkins"],
  ["JUnit"], ["Mockito"], ["Testcontainers"], ["Playwright"], ["Selenium"], ["Jest"], ["Pytest"], ["Unit testing", "unit tests", "unit and integration testing", "unit and integration tests"], ["Integration testing", "integration tests"],
  ["Microservices", "microservice"], ["Distributed systems"], ["Event-driven systems", "event-driven architectures"], ["System design"], ["Concurrency"], ["Virtual threads"], ["Batching"], ["Dead-letter topics", "dead letter topics"], ["Rate limiting"], ["Idempotency"], ["Timeouts"], ["Retries"], ["Fallbacks"], ["Caching", "cache"], ["Query optimization", "optimized queries"], ["Database schemas", "database schema"], ["Performance optimization"], ["Logging"], ["Observability"], ["Monitoring"], ["PII handling", "PII-handling"], ["Security"], ["Infrastructure automation"], ["Rule engines", "rule engine"], ["Real-time event processing"], ["AI/ML", "AI / ML"],
  ["Project management"], ["Customer success"], ["Account management"], ["Financial modeling", "financial modelling"], ["Excel", "Microsoft Excel"], ["Salesforce"], ["Tableau"], ["Power BI"], ["UX research", "User research"], ["Figma"], ["Data analysis"], ["Stakeholder management"], ["Technical writing"],
];
const escaped=(s:string)=>s.replace(/[.*+?^${}()|[\]\\]/g,"\\$&");
const literal=(name:string)=>new RegExp(`(?<![\\p{L}\\p{N}+#])${escaped(name).replace(/ +/g,"\\s+")}(?![\\p{L}\\p{N}+#])`,name==="Go"?"gu":"giu");
const byName=new Map(terms.map(([name,...aliases])=>[name.toLowerCase(),[name,...aliases]]));
function namedTerms(text:string): string[]{
  const found:Array<{name:string;at:number;length:number}>=[];
  for(const [name,...aliases] of terms){
    let first:{at:number;length:number}|undefined;
    for(const alias of [name,...aliases]){const match=literal(alias).exec(text);if(match&&(!first||match.index<first.at||match.index===first.at&&match[0].length>first.length))first={at:match.index,length:match[0].length};}
    if(first)found.push({name,...first});
  }
  return found.sort((a,b)=>a.at-b.at||b.length-a.length).map(row=>row.name);
}
function clearPhrase(s:string){return s.trim().replace(/^[-*•–·]+\s*/,"").replace(/\s*(?:experience|skills?|knowledge|preferred|required)\s*$/i,"").replace(/[.;]+$/,"").trim();}
function explicitTerms(text:string):string[]{
  const named=namedTerms(text), fallback:string[]=[];
  // Unknown tools and transferable skills remain confirmable when explicitly
  // listed, but broad prose, employer names and title-case verbs are not skills.
  const list=text.match(/\b(?:experience (?:with|in)|knowledge of|familiar with|proficien(?:t|cy) (?:in|with)|expertise in|skills?:)\s+([^.;]+)/i)?.[1];
  const pieces=list?list.split(/[,;/]|\band\b|\bor\b/i):named.length?[]:[text];
  for(const raw of pieces){const phrase=clearPhrase(raw);if(!phrase||phrase.length>70||phrase.length<2||phrase.split(/\s+/).length>6||/[():!?]/.test(phrase)||/^(?:we |you |our |the |with |working |strong |experience |ability |using |building |developing |for |such |similar |including |e\.g\.)/i.test(phrase)||/\b(?:years?|team members|customers|companies|brands|company|startup|responsibilities|requirements|qualifications)\b/i.test(phrase))continue;
    if(namedTerms(phrase).length===0&&!/^(?:unit|integration|tools?|producers?|consumers?|CI|CD|API|APIs)$/i.test(phrase))fallback.push(phrase);
  }
  return [...named,...fallback];
}
type Bucket=JobSkillExpectation|"ignore";
// Exact section names, including inline colon content. Never classify a long
// ordinary sentence as a heading just because it contains "preferred".
const headingPatterns:readonly [Bucket,RegExp][]=[
  ["ignore",/^(?:about(?: the)? (?:company|role|team|us)|company overview|who we are|about us|job overview|benefits|what we offer|perks|how to apply|equal opportunity(?: statement)?|our culture)(?:\s*[:–—]\s*(.*))?$/i],
  ["good_to_have",/^(?:additional skills(?: and qualifications)?|additional qualifications|nice[ -]to[ -]haves?|good[ -]to[ -]haves?|preferred(?: skills| qualifications| requirements| experience)?|bonus(?: skills| points)?|optional(?: skills| qualifications)?|what would set you apart)(?:\s*:\s*(.*))?$/i],
  ["expected",/^(?:responsibilities|key responsibilities|job responsibilities|role responsibilities|what you(?:'|’)?ll do|what you will do|requirements|key requirements|minimum requirements|required(?: skills| qualifications| experience)?|must[ -]haves?|qualifications|minimum qualifications|what you(?:'|’)?ll bring|what you bring|what you need|who you are|skills and qualifications)(?:\s*:\s*(.*))?$/i],
];
function classify(line:string):{bucket:Bucket;rest:string}|null{const clean=line.trim().replace(/^#{1,6}\s*/,"").replace(/^\*\*|\*\*$/g,"").trim();for(const [bucket,pattern] of headingPatterns){const match=pattern.exec(clean);if(match)return {bucket,rest:match[1]?.trim()??""};}return null;}
export function parseLocalReviewCriteria(description:string):JobDescriptionSections {
  const lines=description.replace(/\r\n?/g,"\n").split("\n").map(s=>s.trim()).filter(Boolean);
  const sectioned=lines.some(line=>{const h=classify(line);return h&&h.bucket!=="ignore";});
  let bucket:Bucket=sectioned?"ignore":"expected"; const expected:string[]=[],goodToHave:string[]=[];
  const skillMap=new Map<string,JobSkill>();
  function line(text:string,mode:Bucket){if(mode==="ignore")return;const clean=text.replace(/^\s*[-*•–·]\s+/,"").replace(/\s+/g," ").trim();if(!clean)return;
    // Prefer explicit section semantics. Only a genuinely optional line, not
    // "preferably for ..." embedded inside a required criterion, changes it.
    const optional=/^(?:preferred|optional|bonus|nice to have)\s*[:–—-]/i.test(clean)||/\b(?:is |are )?(?:a plus|optional|preferred)\s*\.?$/i.test(clean);
    const expectation:JobSkillExpectation=optional?"good_to_have":mode;const target=expectation==="expected"?expected:goodToHave;
    if(!target.some(value=>value.toLowerCase()===clean.toLowerCase()))target.push(clean);
    for(const name of explicitTerms(clean)){const key=name.toLowerCase(),old=skillMap.get(key);if(!old)skillMap.set(key,{id:`sk${skillMap.size+1}`,name,expectation,proficiency:"unspecified"});else if(expectation==="expected")old.expectation="expected";}
  }
  for(const raw of lines){const h=classify(raw);if(h){bucket=h.bucket;if(h.rest)line(h.rest,bucket);}else line(raw,bucket);}
  return {expected,goodToHave,skills:[...skillMap.values()]};
}
export function mentionsLocalCriterion(text:string,name:string):boolean {const aliases=byName.get(name.toLowerCase())??[name];return aliases.some(alias=>literal(alias).test(text));}
