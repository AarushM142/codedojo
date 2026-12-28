import { useOvertaken, useUnsaved } from "../store";
import { downloadWork } from "./Recover";

/** Placed above every page. Without it, work the browser would not store is lost without a word. */
export function StorageNotice() {
  const lost = useUnsaved(), behind = useOvertaken();
  if (!lost) return null;
  return (
    <div className="compile" role="alert">
      <p><strong>Your latest work is not saved.</strong> {behind
        ? "Another tab has saved since, so this tab will not write over it. Download this tab's work, then reload."
        : "This browser's storage is full or blocked. Download your work before you close or reload this page."}</p>
      <button onClick={downloadWork}>Download my work</button>
    </div>
  );
}
