export default function Logo() {
  return (
    <span className="brand-lockup">
      <svg className="brand-mark" viewBox="0 0 48 48" fill="none" aria-hidden="true">
        <path d="M11 4.5h17l10 10V40a3.5 3.5 0 0 1-3.5 3.5h-23A3.5 3.5 0 0 1 8 40V8a3.5 3.5 0 0 1 3-3.5Z" fill="var(--primary, currentColor)" />
        <path d="M28 4.5v7a3 3 0 0 0 3 3h7" fill="var(--highlight, Canvas)" />
        <path d="m15.5 26 5.2 5.2L32.7 19" stroke="var(--primary-foreground, Canvas)" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      <span className="brand-name">resume.ai</span>
    </span>
  );
}
