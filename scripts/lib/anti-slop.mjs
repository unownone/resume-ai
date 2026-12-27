// Automated linter enforcing unownone/portfolio's house-style/references/ai-tells.md.

const BANNED_CHARS = [
  { char: "\u2014", label: "em dash" },
  { char: "\u2013", label: "en dash" },
  { char: "\u2192", label: "unicode arrow" },
  { char: "\u21d2", label: "unicode double arrow" },
  { char: "\u201c", label: "curly open double quote" },
  { char: "\u201d", label: "curly close double quote" },
  { char: "\u2018", label: "curly open single quote" },
  { char: "\u2019", label: "curly close single quote" },
];

const STOCK_MOLDS = [
  /\bultimate guide\b/i,
  /\beverything you need to know\b/i,
  /\bunlocking the power\b/i,
  /\bmastering the art\b/i,
  /\ba deep dive into\b/i,
  /\bin today's fast-paced\b/i,
  /\bit's no secret that\b/i,
  /\bin this post,?\s+we'll cover\b/i,
  /\bgone are the days\b/i,
  /\bin conclusion\b/i,
  /\bto sum up\b/i,
  /\blet's dive in\b/i,
  /\blet's unpack\b/i,
  /\bhere's the kicker\b/i,
  /\bhere's the thing\b/i,
  /\bfeel free to reach out\b/i,
  /\bi hope this helps\b/i,
  /\bas an ai\b/i,
  /\bstudies show\b/i,
  /\bexperts say\b/i,
];

const BANNED_WORDS = [
  "delve",
  "tapestry",
  "realm",
  "synergy",
  "game-changer",
  "seamless",
  "streamline",
  "elevate",
  "unleash",
  "embark",
  "pivotal",
  "paramount",
  "ever-evolving",
  "groundbreaking",
  "cutting-edge",
  "holistic",
  "foster",
  "harness",
  "utilize",
  "moreover",
  "furthermore",
];

const bannedWordRegex = new RegExp(`\\b(${BANNED_WORDS.join("|")})\\b`, "gi");

function stripCodeBlocks(markdown) {
  return String(markdown || "").replace(/```[\s\S]*?```/g, "");
}

export function lintProseField(value, fieldLabel) {
  const issues = [];
  const text = String(value || "");
  if (!text) return issues;

  for (const { char, label } of BANNED_CHARS) {
    if (text.includes(char)) {
      issues.push(`${fieldLabel}: contains ${label} (${JSON.stringify(char)})`);
    }
  }

  for (const pattern of STOCK_MOLDS) {
    const match = text.match(pattern);
    if (match) {
      issues.push(`${fieldLabel}: contains stock AI mold "${match[0]}"`);
    }
  }

  const hits = new Set();
  for (const match of text.matchAll(bannedWordRegex)) {
    hits.add(match[0].toLowerCase());
  }
  for (const word of hits) {
    issues.push(`${fieldLabel}: contains banned buzzword "${word}"`);
  }

  return issues;
}

export function lintArticle(article) {
  const issues = [];
  const slug = article.slug || "unknown";
  const bodyNoCode = stripCodeBlocks(article.markdown || "");

  for (const field of ["title", "description", "seoTitle", "seoDescription"]) {
    if (article[field]) {
      issues.push(...lintProseField(article[field], `${slug}.${field}`));
    }
  }
  issues.push(...lintProseField(bodyNoCode, `${slug}.markdown`));

  // Horizontal rules inside article body
  const lines = bodyNoCode.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    if (/^\s*---+\s*$/.test(lines[i])) {
      issues.push(`${slug}.markdown line ${i + 1}: horizontal rule (---) not allowed in body`);
    }
  }

  // Bold-label bullet runs: 3+ consecutive list items opening with **Label:**
  let run = 0;
  for (let i = 0; i < lines.length; i++) {
    if (/^\s*[-*]\s+\*\*[^*]+:\*\*/.test(lines[i])) {
      run++;
      if (run === 3) {
        issues.push(`${slug}.markdown line ${i + 1}: bold-label bullet run (3+ consecutive items)`);
      }
    } else if (lines[i].trim() !== "") {
      run = 0;
    }
  }

  // Metadata length caps
  const effectiveTitle = (article.seoTitle || article.title || "").trim();
  const effectiveDesc = (article.seoDescription || article.description || "").trim();
  if (effectiveTitle.length > 60) {
    issues.push(`${slug}.seoTitle exceeds 60 chars (${effectiveTitle.length}): "${effectiveTitle}"`);
  }
  if (effectiveDesc.length > 155) {
    issues.push(`${slug}.seoDescription exceeds 155 chars (${effectiveDesc.length})`);
  }

  return issues;
}

export function assertCleanProse(article) {
  const issues = lintArticle(article);
  if (issues.length) {
    throw Error("Anti-slop house-style lint failed:\n- " + issues.join("\n- "));
  }
}
