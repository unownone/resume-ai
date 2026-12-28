// Development-only synthetic fixture used by the browser regression suite.
import "@unownone/destiny/style.css";
import { Button } from "@unownone/destiny";
import { useMemo, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { ReviewHistory } from "./ReviewHistory.tsx";
import type { ReviewTransport } from "./hosted-review-api.ts";

function Fixture() {
  const [owner, setOwner] = useState("owner-a");
  const [id, setId] = useState("draft-a");
  const [revision, setRevision] = useState(1);
  const [transportVersion, setTransportVersion] = useState(1);
  const [pending, setPending] = useState(false);
  const [delivered, setDelivered] = useState(false);
  const release = useRef<(() => void) | undefined>(undefined);
  const initial = owner === "owner-a" && id === "draft-a" && revision === 1 && transportVersion === 1;
  const transport = useMemo<ReviewTransport>(() => async (action, body) => {
    if (action !== "history") throw Error("Unexpected fixture action");
    const item = (n: number, score: number) => ({
      jobId: "rj_00000000-0000-4000-8000-00000000000" + n,
      createdAt: n,
      revisionId: id + ":" + revision,
      revisionHash: "a".repeat(64), lensHash: null,
      rubric: "2.0.0-draft", parser: "editor-tree/1", prompt: "synthetic",
      model: "jev-1.16.0", qualityScore: score, matchScore: null,
    });
    if (Object.hasOwn(body, "before")) {
      return new Promise(resolve => {
        release.current = () => {
          resolve({ items: [item(2, 17)], next: { createdAt: 2, jobId: item(2, 17).jobId } });
          setPending(false);
          // Observe after the response has been delivered and React has committed.
          requestAnimationFrame(() => requestAnimationFrame(() => setDelivered(true)));
        };
        setPending(true);
      });
    }
    return initial
      ? { items: [item(3, 72)], next: { createdAt: 3, jobId: item(3, 72).jobId } }
      : { items: [item(4, 90)] };
  }, [owner, id, revision, transportVersion, initial]);
  const draft = useMemo(() => ({ id, revision, children: [], name: "Synthetic draft", folderId: "fixture", design: {} }), [id, revision]);
  return <main className="destiny"><h1>Synthetic history scope fixture</h1>
    <Button onClick={() => setOwner("owner-b")}>Switch owner</Button>
    <Button onClick={() => setId("draft-b")}>Switch draft</Button>
    <Button onClick={() => setRevision(2)}>Switch revision</Button>
    <Button onClick={() => setTransportVersion(2)}>Switch transport</Button>
    <Button disabled={!pending} onClick={() => release.current?.()}>Deliver delayed page</Button>
    {delivered && <p>Delayed page delivered</p>}
    <ReviewHistory draft={draft} owner={owner} transport={transport} dirty={false} selectBlock={() => {}} />
  </main>;
}
createRoot(document.getElementById("fixture")!).render(<Fixture />);
