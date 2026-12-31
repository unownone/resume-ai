import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  ArrowRight,
  ChevronRight,
  Plug,
  CirclePlay,
  Check,
  LayoutTemplate,
  PenLine,
  RotateCcw,
  X,
} from "lucide-react";
import { Button, Label, Textarea } from "@unownone/destiny";
import { readPreference, writePreference } from "./workspace-state.ts";
import "./first-run.css";

type FirstRunProps = {
  signedIn: boolean;
  importAction: ReactNode;
  agent: ReactNode;
};

const oldBullet = "Simplified the returns process for online shoppers.";
const betterBullet =
  "Redesigned returns after 14 interviews, cutting support requests by 23%.";

function SampleResume({
  bullet,
  compact,
}: {
  bullet: string;
  compact: boolean;
}) {
  return (
    <article
      className={"first-run-resume" + (compact ? " compact" : "")}
      aria-label="Fictional sample resume preview"
    >
      <header>
        <h2>Sam Rivera</h2>
        <div className="first-run-resume-role">Product Designer</div>
        <small>Portland, OR　 /　 sam@example.com</small>
      </header>
      <div className="first-run-resume-columns">
        <div>
          <h3>PROFILE</h3>
          <p>
            Product designer with six years of experience building accessible
            tools for retail teams.
          </p>
          <h3>EXPERIENCE</h3>
          <strong>Northline Studio</strong>
          <small>Senior Product Designer　·　2023 – Present</small>
          <p className="sample-bullet">{bullet}</p>
          <p>
            Built a shared library of 36 components for three product teams.
          </p>
          <strong>Fieldwork</strong>
          <small>Product Designer　·　2020 – 2023</small>
          <p>
            Led weekly usability studies with store managers and simplified
            inventory reports across eight locations.
          </p>
          <h3>SELECTED PROJECT</h3>
          <strong>Wayfinder</strong>
          <small>Volunteer designer　·　2024</small>
          <p>
            Tested transit maps with 18 riders and introduced clearer route
            labels across six stations.
          </p>
        </div>
        <div>
          <h3>EDUCATION</h3>
          <strong>West Bay College</strong>
          <small>
            BA, Interaction Design
            <br />
            2020
          </small>
          <h3>SKILLS</h3>
          <p>
            Interaction design
            <br />
            Prototyping
            <br />
            User research
            <br />
            Design systems
            <br />
            Accessibility
          </p>
          <h3>TOOLS</h3>
          <p>
            Figma
            <br />
            Framer
            <br />
            HTML &amp; CSS
          </p>
        </div>
      </div>
    </article>
  );
}

/** Demo state is component-local and is reset whenever the user exits it. */
export function FirstRun({ signedIn, importAction, agent }: FirstRunProps) {
  const [guide, setGuide] = useState(
    () => readPreference("resume-first-run-guide") !== "skipped",
  );
  const [expanded, setExpanded] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const task = useRef<HTMLDivElement>(null);
  const [demo, setDemo] = useState(false);
  const [bullet, setBullet] = useState(oldBullet);
  const [compact, setCompact] = useState(false);
  const [demoTab, setDemoTab] = useState<"Content" | "Design" | "Export">(
    "Content",
  );
  const [exported, setExported] = useState(false);
  const exitDemo = () => {
    requestAnimationFrame(() => trigger.current?.focus());
    setDemo(false);
    setBullet(oldBullet);
    setCompact(false);
    setDemoTab("Content");
    setExported(false);
  };
  useEffect(() => {
    if (demo) task.current?.focus();
  }, [demo, demoTab, exported]);
  useEffect(() => {
    if (!demo) return;
    const escape = (event: KeyboardEvent) => {
      if (
        !event.defaultPrevented &&
        event.key === "Escape" &&
        !document.querySelector(".feedback-panel,dialog[open],[role=dialog]")
      )
        exitDemo();
    };
    window.addEventListener("keydown", escape);
    return () => window.removeEventListener("keydown", escape);
  }, [demo]);

  if (demo)
    return (
      <section
        className="first-run first-run-demo"
        aria-label="Fictional resume editor demo"
      >
        <div
          className="first-run-demo-tabs"
          role="group"
          aria-label="Demo steps"
        >
          {(["Content", "Design", "Export"] as const).map((item) => (
            <Button
              type="button"
              aria-pressed={demoTab === item}
              variant="ghost"
              key={item}
              onClick={() => {
                setExported(false);
                setDemoTab(item);
              }}
            >
              {item}
            </Button>
          ))}
        </div>
        <div className="first-run-demo-workspace">
          <div className="first-run-demo-task" tabIndex={-1} ref={task}>
            <div className="first-run-demo-top">
              <span>Fictional demo</span>
              <Button type="button" variant="ghost" onClick={exitDemo}>
                Exit demo <X size={15} />
              </Button>
            </div>
            {exported ? (
              <>
                <h2>Sample PDF ready</h2>
                <p>This was a preview. Nothing was saved.</p>
                <Button type="button" onClick={exitDemo}>
                  Back to resumes
                </Button>
              </>
            ) : demoTab === "Content" ? (
              <>
                <h2>Edit a bullet</h2>
                <p>See your change on the page.</p>
                <Label htmlFor="first-run-bullet">
                  Northline Studio · Experience
                </Label>
                <Textarea
                  id="first-run-bullet"
                  rows={3}
                  maxLength={240}
                  value={bullet}
                  onChange={(event) => setBullet(event.target.value)}
                />
                <Button
                  type="button"
                  variant="ghost"
                  className="first-run-ink"
                  onClick={() =>
                    setBullet(
                      bullet === betterBullet ? oldBullet : betterBullet,
                    )
                  }
                >
                  {bullet === betterBullet ? (
                    <>
                      <RotateCcw size={15} /> Undo example
                    </>
                  ) : (
                    <>
                      <PenLine size={15} /> Try a stronger bullet
                    </>
                  )}
                </Button>
                <div className="first-run-demo-next">
                  <Button type="button" onClick={() => setDemoTab("Design")}>
                    Choose a design <ArrowRight size={15} />
                  </Button>
                </div>
              </>
            ) : demoTab === "Design" ? (
              <>
                <h2>Choose a design</h2>
                <p>Same content, different layout.</p>
                <Button
                  type="button"
                  variant="outline"
                  aria-pressed={!compact}
                  onClick={() => setCompact(false)}
                >
                  <LayoutTemplate size={15} /> Double column{" "}
                  {!compact && <Check size={15} />}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  aria-pressed={compact}
                  onClick={() => setCompact(true)}
                >
                  <LayoutTemplate size={15} /> Compact{" "}
                  {compact && <Check size={15} />}
                </Button>
                <div className="first-run-demo-next">
                  <Button type="button" onClick={() => setDemoTab("Export")}>
                    Preview export <ArrowRight size={15} />
                  </Button>
                </div>
              </>
            ) : (
              <>
                <h2>Export your resume</h2>
                <p>Sam Rivera.pdf · A4 · 1 page</p>
                <Button type="button" onClick={() => setExported(true)}>
                  Simulate PDF export <ArrowRight size={15} />
                </Button>
              </>
            )}
          </div>
          <div className="first-run-demo-preview">
            <div className="first-run-demo-preview-label">
              Layout preview　 ·　 A4　 /　 1 page
            </div>
            <SampleResume bullet={bullet} compact={compact} />
          </div>
        </div>
      </section>
    );

  return (
    <section className="first-run" aria-label="Get started with Resume AI">
      <div className="first-run-main">
        <div className="first-run-intro">
          <h1>{signedIn ? "Start a resume" : "Build your resume"}</h1>
          <p>
            {signedIn
              ? "Drafts are private until you share them."
              : "Edit and export for free. Sign in to save."}
          </p>
          {guide ? (
            <div className="first-run-guide" aria-label="Step 1 of 3">
              <span className="is-current">
                <b>1</b> Start
              </span>
              <i />
              <span>
                <b>2</b> Design
              </span>
              <i />
              <span>
                <b>3</b> Export
              </span>
              <Button
                type="button"
                variant="ghost"
                onClick={() => {
                  setGuide(false);
                  writePreference("resume-first-run-guide", "skipped");
                }}
              >
                Skip
              </Button>
            </div>
          ) : (
            <Button
              type="button"
              variant="ghost"
              className="first-run-replay"
              onClick={() => {
                setGuide(true);
                writePreference("resume-first-run-guide", "shown");
              }}
            >
              <RotateCcw size={14} /> Show guide
            </Button>
          )}
          <div className="first-run-actions">
            <div className="first-run-import">{importAction}</div>
            <div className="first-run-agent">
              <Button
                type="button"
                variant="ghost"
                aria-expanded={expanded}
                onClick={() => setExpanded(!expanded)}
              >
                <Plug />
                Get your AI to start
                <ChevronRight />
              </Button>
              {expanded && agent}
            </div>
          </div>
        </div>
        {guide && (
          <aside className="first-run-example">
            <SampleResume bullet={oldBullet} compact={false} />
            <div className="first-run-example-caption">
              <span>Sample resume</span>
              <Button
                type="button"
                ref={trigger}
                variant="ghost"
                onClick={() => setDemo(true)}
              >
                <CirclePlay />
                Try the demo
              </Button>
            </div>
          </aside>
        )}
      </div>
    </section>
  );
}
