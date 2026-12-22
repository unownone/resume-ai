import "./attribution.css";

const githubProfile = "https://github.com/unownone";

const relatedSites = [
  { href: "https://jobs.ikr.one/", label: "jobOS" },
  { href: "https://resume.ikr.one/", label: "Prosume" },
  { href: "https://hire-a-cat.com/", label: "Hire a Cat" },
] as const;

function AttributionLink({ href, children }: { href: string; children: string }) {
  return (
    <a
      className="attribution-link"
      href={href}
      target="_blank"
      rel="noopener noreferrer"
    >
      {children}
    </a>
  );
}

/** Visible product credit. Real anchors — not hover-only or visually hidden. */
export function ProductAttribution({ className }: { className?: string }) {
  return (
    <span className={["product-attribution", className].filter(Boolean).join(" ")}>
      Made with love by{" "}
      <AttributionLink href="https://ikr.one/">ikr.one</AttributionLink>
      {" · "}
      <AttributionLink href={githubProfile}>GitHub</AttributionLink>
      <span className="related-sites">
        {relatedSites.map((site) => (
          <span key={site.href}>
            {" · "}
            <AttributionLink href={site.href}>{site.label}</AttributionLink>
          </span>
        ))}
      </span>
    </span>
  );
}

/** Quiet footer for the workspace shell (guest and signed-in). */
export function ShellAttribution() {
  return (
    <footer className="shell-attribution">
      <ProductAttribution />
    </footer>
  );
}

/** Credit line inside centered gate cards (sign-in, errors, OAuth). */
export function GateAttribution() {
  return (
    <p className="gate-attribution">
      <ProductAttribution />
    </p>
  );
}

/** Footer on published and error states in the public resume reader. */
export function PublicReaderFooter() {
  return (
    <footer className="reader-footer">
      <p>
        Build your own at{" "}
        <a href="https://resumes.ikr.one/" rel="noopener noreferrer">
          resumes.ikr.one
        </a>
      </p>
      <p>
        <ProductAttribution />
      </p>
    </footer>
  );
}
