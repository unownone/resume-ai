import "./attribution.css";

const githubProfile = "https://github.com/unownone";

/** Visible product credit. Real anchors — not hover-only or visually hidden. */
export function ProductAttribution({ className }: { className?: string }) {
  return (
    <span className={["product-attribution", className].filter(Boolean).join(" ")}>
      Made with love by{" "}
      <a
        className="attribution-link"
        href="https://ikr.one/"
        target="_blank"
        rel="noopener noreferrer"
      >
        ikr.one
      </a>
      {" · "}
      <a
        className="attribution-link"
        href={githubProfile}
        target="_blank"
        rel="noopener noreferrer"
      >
        GitHub
      </a>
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